import { adjustBoxCrit } from './boxCrit'
import type { BoxConeTable } from './boxConeScores'
import { guideKey, scopes, type Draft, type GuideGrade, type Source, type TestRow } from './boxGuide'
import { matchBoxLoadout } from './boxMatch'
import { reviewGuideCones, runGuide, simulateGuide, type GuideProgress } from './boxSearch'
import { virtualBox, type WarpPick } from './boxWarp'
import type { Config } from './model'
import type { PersonalBox } from './personalBox'
import { newMember } from './relics'
import type { SeasonTarget } from './seasonTargets'
import { farmPlan, isPlight, type FarmPlan } from './boxPlan'
import { outlook } from './optimistic'

export type WarpDepth = 'quick' | 'wide'
export type GuideBaseline = 'wide' | 'full'
export type WarpInputs = {
  depth?: WarpDepth
  box: PersonalBox
  grade: GuideGrade
  picks: WarpPick[]
  nodes: SeasonTarget[]
  plightAfterOnly?: boolean
  beforeLists: Source[][]
  afterLists: Source[][]
  scores?: BoxConeTable
}
export type WarpTotals = { guide: number; cached: number; baseline: number; changed: number }
export type WarpProgress = WarpTotals & { phase: string; done: number; total: number }
export type WarpSamples = Pick<TestRow, 'trials' | 'damage'> & {
  retry?: boolean
  line?: string
  name?: string
}
export type WarpHistory = Map<string, WarpSamples>
const slots = (c: Config) => c.team.map((m) => ({ ...m, eidolon: m.eidolon ?? 0 }))
const fits = (box: PersonalBox, c: Config) => matchBoxLoadout(box, slots(c)).exact
// 原攻略 key 在同一份 BOX 内唯一。跨库存还须区分实际星魂、奇缘、秘技和种子。
// 仅用于标准个人试算，定位、站位、光锥与叠影、节点和增益已包含在 guideKey 中。
export function warpKey(draft: Draft, grade: GuideGrade, probe?: boolean) {
  const c = draft.config
  return JSON.stringify([
    draft.stage,
    grade,
    draft.key,
    c.seed,
    c.encounter?.techniques,
    c.team.map((m) => [m.eidolon ?? 0, !!m.exRank, m.training]),
    ...(probe == null ? [] : [probe ? 'rush' : 'regular']),
  ])
}

type Side = 'baseline' | 'changed'
function commonPlan(box: PersonalBox, nodes: SeasonTarget[], rows: TestRow[], count: number) {
  return farmPlan(
    box,
    nodes,
    rows
      .filter((r) => r.trials.length >= count)
      .map((r) =>
        r.trials.length === count
          ? r
          : { ...r, trials: r.trials.slice(0, count), damage: r.damage.slice(0, count) },
      ),
  )
}

export function compareWarp(
  input: WarpInputs,
  history: TestRow[],
  cache: WarpHistory,
  progress: (p: WarpProgress) => void,
  simulate = simulateGuide,
  onSample?: (key: string, samples: WarpSamples) => void,
  guideHints: Record<string, boolean> = {},
  completedGuide?: GuideBaseline,
) {
  const { box, grade, nodes, picks, scores, beforeLists, afterLists } = input
  const { after } = virtualBox(box, picks)
  const depth = input.depth ?? 'wide'
  const quick = depth === 'quick'
  const afterOnly = input.plightAfterOnly === true && nodes.length === 1 && isPlight(nodes[0])
  const stats: WarpTotals = { guide: 0, cached: 0, baseline: 0, changed: 0 }
  const updates: WarpHistory = new Map()
  const selected = new Set(nodes.map((n) => n.id))
  const original = history.filter(
    (r) =>
      selected.has(r.stage) &&
      r.trials.length > 0 &&
      r.trials.length === r.damage.length &&
      fits(afterOnly ? after : box, r.config) &&
      !outlook(r.config),
  )
  const byConfig = new Map(original.map((r) => [warpKey(r, grade), r]))
  const guideBest = afterOnly ? undefined : farmPlan(box, nodes, original)
  const fromGuide = !!guideBest
  // 只认同一库存、关卡组、档位下的已完成搜索。单队六场不足以证明跑过广搜。
  const baselineDepth = quick && guideBest ? completedGuide : undefined
  if (!quick || baselineDepth) stats.guide = original.reduce((n, r) => n + r.trials.length, 0)
  function save(k: string, v: WarpSamples) {
    cache.set(k, v)
    updates.set(k, v)
    onSample?.(k, v)
  }
  const trace = (side: Side, p: GuideProgress) => {
    progress({
      ...stats,
      phase: (side === 'baseline' ? '抽前' : '抽后') + scopes[depth].name + ' · ' + p.phase,
      done: p.done,
      total: p.total,
    })
  }
  // 仅复用求解器实际请求的编号区间。不能把抽前入围名单直接交给抽后，
  // 也不能让缓存中额外的第 3 至 6 场改变第一轮的去留。
  function measure(side: Side, rows: Map<string, TestRow>) {
    return (d: Draft, start: number, count: number) => {
      if (outlook(d.config)) {
        stats[side] += count
        return simulate(d, start, count)
      }
      const key = warpKey(d, grade)
      const guide = byConfig.get(key)
      const stored = cache.get(key)
      const saved = guide && guide.trials.length >= (stored?.trials.length ?? 0) ? guide : stored
      const use =
        saved && saved.trials.length === saved.damage.length
          ? Math.min(count, Math.max(0, saved.trials.length - start))
          : 0
      const trials = saved?.trials.slice(start, start + use) ?? []
      const damage = saved?.damage.slice(start, start + use) ?? []
      if (saved !== guide) stats.cached += use
      else if (quick && !baselineDepth) stats.guide += use
      if (use < count) {
        const next = simulate(d, start + use, count - use)
        trials.push(...next.trials)
        damage.push(...next.damage)
        stats[side] += count - use
        const old = rows.get(d.key)
        if (start && (!old || old.trials.length < start)) throw Error('试算编号不连续，请重新比较。')
        save(key, {
          line: d.line,
          name: d.name,
          trials: [...(old?.trials.slice(0, start) ?? []), ...trials],
          damage: [...(old?.damage.slice(0, start) ?? []), ...damage],
        })
      }
      return { trials, damage }
    }
  }
  // 与「我的攻略」共用筛选与复测。只有智能广搜会再按整套占用复核光锥。
  function search(side: Side, inventory: PersonalBox, lists: Source[][]) {
    const rows = new Map<string, TestRow>()
    const hints: Record<string, boolean> = {}
    const local = side === 'baseline' ? original : original.filter((r) => fits(inventory, r.config))
    for (const r of local) {
      if (guideHints[r.key] != null) hints[r.key] = guideHints[r.key]
    }
    if (!lists.some((l) => l.length)) return new Map(local.map((r) => [r.key, r]))
    const update = (p: GuideProgress, r?: TestRow) => {
      if (r) {
        const old = rows.get(r.key)
        rows.set(
          r.key,
          old ? { ...r, trials: old.trials.concat(r.trials), damage: old.damage.concat(r.damage) } : r,
        )
      }
      trace(side, p)
    }
    const play = measure(side, rows)
    const hintKey = (r: Draft, rush: boolean) => warpKey(r, grade, rush)
    const previous = runGuide(
      {
        depth,
        box: inventory,
        grade,
        lists,
        scores,
        known: {},
        hints,
      },
      update,
      play,
      {
        read: (row, rush) => {
          const retry = cache.get(hintKey(row, rush))?.retry
          if (retry != null) stats.cached++
          return retry
        },
        write: (row, rush, retry) => save(hintKey(row, rush), { trials: [], damage: [], retry }),
      },
    )
    if (!quick && nodes.length > 1) {
      const entries = [...rows.values()]
      reviewGuideCones(
        {
          box: inventory,
          grade,
          scores,
          targets: nodes,
          previous,
          lists: nodes.map((t) => entries.filter((r) => r.stage === t.id)),
          known: Object.fromEntries(entries.map((r) => [r.key, r.trials.length])),
        },
        update,
        play,
      )
    }
    // 快速试算只比较本轮入围队。缓存可免去相同战斗，但不能把其它搜索的候选带入抽后。
    if (quick) return rows
    // 历史最优也参加最终选队。过早把它塞进入围池会挤掉本次广搜的整套换锥机会，
    // 同样的库存仅因打开过攻略就可能错过更快的阵容。
    for (const r of local)
      if ((rows.get(r.key)?.trials.length ?? 0) < r.trials.length) rows.set(r.key, r)
    return rows
  }
  if (baselineDepth)
    progress({ ...stats, phase: '抽前沿用我的攻略 · ' + scopes[baselineDepth].name, done: 1, total: 1 })
  const oldRows = afterOnly
    ? []
    : baselineDepth
      ? original
      : [...search('baseline', box, beforeLists).values()]
  const right = search('changed', after, afterLists)
  const newRows = [...right.values()]
  let before = afterOnly ? undefined : baselineDepth ? guideBest : farmPlan(box, nodes, oldRows)
  let next = farmPlan(after, nodes, newRows)
  if (before && next && before.count !== next.count) {
    const count = Math.min(before.count, next.count)
    before = commonPlan(box, nodes, oldRows, count)
    next = commonPlan(after, nodes, newRows, count)
  }
  // 不改变两侧的候选与排名。仅在原队实际包含升魂角色时附上固定队对照。
  let fixed: FarmPlan | undefined
  if (
    before &&
    picks.every((p) => p.kind === 'hero' && box.heroes[p.id]) &&
    before.rows.some((r) => r.config.team.some((m) => picks.some((p) => p.id === m.id)))
  ) {
    const count = before.count
    const play = measure('changed', right)
    const same = before.rows.flatMap((r) => {
      if (fits(after, r.config)) return r
      const team = r.config.team.map((m) => ({
        ...newMember(m.id, grade, m.relicRole, after.heroes[m.id].eidolon),
        ...after.heroes[m.id],
        cone: m.cone,
        rank: m.rank,
        conePinned: true,
        eidolonPinned: true,
      }))
      const config = { ...r.config, team: team.map((m) => adjustBoxCrit(m, team)) }
      const key = guideKey(r.stage, config)
      const old = right.get(key)
      if (old && old.trials.length >= count) return old
      // 快算严格遵循攻略的复测名额，固定队对照不触发额外战斗。
      if (quick) return []
      const draft = { stage: r.stage, key, config, line: r.line, name: r.name }
      return { ...draft, ...play(draft, 0, count) }
    })
    if (same.length === nodes.length) fixed = commonPlan(after, nodes, same, count)
  }
  return { before, after: next, fixed, stats, updates, fromGuide, afterOnly, depth, baselineDepth }
}
