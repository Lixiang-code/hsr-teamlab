import { virtualBox } from '../engine/boxWarp'
import { farmPlan, isPlight } from '../engine/boxPlan'
import { matchBoxLoadout } from '../engine/boxMatch'
import { lineups } from '../engine/lineups'
import type { GuideGrade, TestRow } from '../engine/boxGuide'
import type { GuideHint } from '../engine/boxSearch'
import type { PersonalBox } from '../engine/personalBox'
import type { SeasonTarget } from '../engine/seasonTargets'
import { warpKey, type WarpHistory, type WarpInputs } from '../engine/warpSearch'
import { unpackGuideRow } from './boxGuideBackup'
import { saveGuide } from './boxGuideCache'
import { readWarp } from './boxWarpCache'

type History = { rows: TestRow[]; hints: Record<string, boolean> }
type Options = { box: PersonalBox; grade: GuideGrade; nodes: SeasonTarget[] }

// 旧抽卡缓存只有配置键与逐场数字。先按当前库存还原攻略配置，再逐项核对原始抽卡键。
// 同一关卡可能存有多份虚拟库存的记录，不能仅凭攻略键相同就合并。
export function* matchingWarpRows(
  { box, grade, nodes }: Options,
  history: History,
  cache: WarpHistory,
) {
  const stages = new Set(nodes.map((t) => t.id))
  const byKey = new Map(history.rows.map((r) => [r.key, r]))
  const byTeam = new Map(lineups.map((l) => [l.team.join('/'), l]))
  for (const [stamp, sample] of cache) {
    try {
      if (!sample.trials?.length || sample.retry != null) continue
      const [stage, tier, key, , , stars, probe] = JSON.parse(stamp)
      if (grade !== tier || !stages.has(stage) || probe != null) continue
      const old = byKey.get(key)
      if (old && old.trials.length >= sample.trials.length && history.hints[key] != null) continue
      const slots: unknown[][] = JSON.parse(key)[2]
      if (
        slots.length !== 4 ||
        !slots.every(
          ([id], i) =>
            typeof id === 'string' &&
            box.heroes[id]?.eidolon === stars[i][0] &&
            !!box.heroes[id]?.exRank === stars[i][1],
        )
      )
        continue
      const team = slots.map((s) => s[0]).join('/')
      const preset = byTeam.get(team)
      const line = old?.line ?? sample.line ?? preset?.id ?? 'box-' + team
      const name = old?.name ?? sample.name ?? preset?.name ?? '本机实测队伍'
      const extend = !old || old.trials.length < sample.trials.length
      const row = extend
        ? unpackGuideRow({ key, line, name, trials: sample.trials, damage: sample.damage }, box, grade)
            .row
        : old
      if (warpKey(row, grade) !== stamp) continue
      const probeKey = warpKey(row, grade, preset?.style === 'rush')
      const retry = history.hints[key] == null ? cache.get(probeKey)?.retry : undefined
      if (extend || typeof retry === 'boolean')
        yield { row, extend, retry, added: Math.max(0, row.trials.length - (old?.trials.length ?? 0)) }
    } catch {
      // 库存缺少某件装备或本机单条旧记录不合法时，其余记录仍可用。
      continue
    }
  }
}

// 不创建或替换攻略任务的进度。按关卡分批提交，始终沿用攻略的整行择长规则。
export async function syncWarpRows(
  space: string,
  options: Options,
  history: History,
  cache?: WarpHistory,
) {
  const source = cache ?? (await readWarp(options))
  if (!source.size) return 0
  const batch: TestRow[] = []
  const hints: GuideHint[] = []
  const rows = new Map(history.rows.map((r) => [r.key, r]))
  let total = 0
  async function commit() {
    if (!batch.length && !hints.length) return
    await saveGuide(space, options.grade, batch, hints)
    for (const row of batch) rows.set(row.key, row)
    for (const h of hints) history.hints[h.key] = h.retry
    batch.length = hints.length = 0
  }
  for (const { row, extend, retry, added } of matchingWarpRows(options, history, source)) {
    if (extend) batch.push(row)
    if (typeof retry === 'boolean') hints.push({ key: row.key, stage: row.stage, retry })
    total += added
    if (batch.length + hints.length >= 80) await commit()
  }
  await commit()
  if (total) history.rows = [...rows.values()]
  return total
}

// 早期版本没有保存完整的选项历史。仅从本机有效样本重组，并明确标注来源。
// 未记录的编号不补跑，不把没有抽前数据的分组记为「新凑齐」。
export function recoverWarp(input: WarpInputs, history: History, cache: WarpHistory) {
  const { box, picks, nodes } = input
  const afterOnly = !!input.plightAfterOnly && nodes.length === 1 && isPlight(nodes[0])
  const afterBox = virtualBox(box, picks).after
  const right = history.rows.filter(
    (r) =>
      matchBoxLoadout(
        afterBox,
        r.config.team.map((m) => ({ ...m, eidolon: m.eidolon ?? 0 })),
      ).exact,
  )
  const candidates = new Map(right.map((r) => [r.key, r]))
  const existing = new Set(right)
  for (const { row } of matchingWarpRows(
    { ...input, box: afterBox },
    { rows: right, hints: {} },
    cache,
  ))
    candidates.set(row.key, row)
  const rows = [...candidates.values()]
  // 目标锥可能只在首轮试穿过。单场可证明这个选项曾被测过，
  // 最佳队仍由 farmPlan 按共同的六场或两场实测选取。
  const covered = picks.every((p) =>
    rows.some(
      (r) =>
        r.trials.length > 0 &&
        r.config.team.some((m) =>
          p.kind === 'hero' ? m.id === p.id && m.eidolon === p.to : m.cone === p.id && m.rank === p.to,
        ),
    ),
  )
  if (!covered) return
  const before = afterOnly ? undefined : farmPlan(box, nodes, history.rows)
  const after = farmPlan(afterBox, nodes, rows)
  if (!after || (!afterOnly && (!before || before.count !== after.count))) return
  const stats = {
    guide: afterOnly ? 0 : history.rows.reduce((s, r) => s + r.trials.length, 0),
    cached: rows.filter((r) => !existing.has(r)).reduce((s, r) => s + r.trials.length, 0),
    baseline: 0,
    changed: 0,
  }
  return {
    before,
    after,
    fixed: undefined,
    stats,
    fromGuide: !!before,
    afterOnly,
    recovered: true,
    depth: input.depth ?? 'wide',
    baselineDepth: undefined,
  }
}
