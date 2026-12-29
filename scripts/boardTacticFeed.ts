import { limitedCones } from '../src/engine/stock'
import type { SeasonIndex } from '../src/engine/benchWinners'
import { invested, sameOutfit, type Outfit } from '../src/engine/benchKits'
import { seasonOrder, type SeasonRow, type StageRecord } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { benchGrades, benchSamples, boardTiers } from '../src/engine/teamBench'
import { outfitPaidCone, outfitStars } from '../src/engine/teamBudget'
import { tacticSchema as policySchema } from '../src/engine/tactic'
import { better, orderBest, orderPriority } from './boardOrder'
import { seasonResult } from './boardOrderFeed'
import {
  tacticKey,
  tacticRunLimit,
  tacticSchema,
  type TacticCache,
  type TacticTask,
} from './boardTactic'
import { rosterKey } from './scoutGroups'
import type { Spec, Shot } from './boardRound'

// 深搜投入线独立于及格、退役与整队推荐线。只比较同节点的真实结果。
// 从顶到高、高到中、中到低。分数越高越好，实际行动值越小越好。
export const depthRules = {
  as: { line: [3800, 3700, 3600], gap: [150, 200, 250] },
  pf: { line: [40000, 38000, 36000], gap: [2500, 4000, 6000] },
  moc: { line: [150, 250, 350], gap: [100, 150, 200] },
  king: { line: [200, 300, 450], gap: [100, 150, 200] },
} as const
function ready(r: SeasonRow) {
  return (
    !r.pending &&
    !r.budgetPending &&
    (r.samples ?? benchSamples) === benchSamples &&
    Number.isInteger(r.sample) &&
    r.sample >= 0 &&
    r.sample < benchSamples
  )
}
export function depth(t: SeasonTarget, g: number, r: SeasonRow, higher?: SeasonRow) {
  if (!ready(r)) return 'wait'
  const i = boardTiers.length - 2 - boardTiers.findIndex((tier) => tier === g)
  if (i < 0) return 'usual'
  if (!higher || !ready(higher)) return 'wait'
  const rule = depthRules[t.mode],
    line = rule.line[i],
    gap = rule.gap[i]
  if (t.mode === 'pf' || t.mode === 'as') {
    if (t.mode === 'as' && higher.bestAV === null) return 'defer'
    if (higher.score == null || r.score == null) return 'wait'
    if (higher.score < line) return 'defer'
    return higher.score - r.score > gap ? 'deep' : 'close'
  }
  if (higher.bestAV === null || higher.bestAV > line) return 'defer'
  if (t.mode === 'moc' && (higher.bestTurn ?? Infinity) > (i === 2 ? 1 : 0)) return 'defer'
  if (t.mode === 'king' && (higher.score ?? 0) < Math.min(t.maxScore ?? 3, i === 2 ? 2 : 3))
    return 'defer'
  return r.bestAV === null || r.bestAV - higher.bestAV > gap ? 'deep' : 'close'
}
// 只决定已入选项的先后。同节点、同档位内比较，优先救未通关，随后比较
// 超出差距门槛的倍数及上档余量。未通关没有用时，计时关只按上档余量区分。
export function urgency(t: SeasonTarget, g: number, r: SeasonRow, upper: SeasonRow) {
  const i = boardTiers.length - 2 - boardTiers.findIndex((tier) => tier === g)
  const { line, gap } = depthRules[t.mode]
  const timed = t.mode === 'moc' || t.mode === 'king'
  const headroom = timed ? line[i] - upper.bestAV! : upper.score! - line[i]
  const difference = timed
    ? r.bestAV === null
      ? gap[i]
      : r.bestAV - upper.bestAV!
    : upper.score! - r.score!
  return [
    Number(t.mode !== 'pf' && r.bestAV === null),
    (difference - gap[i]) / gap[i],
    headroom / gap[i],
  ]
}

type Scheduled = { task: TacticTask; weight: number; urgency: number[] }
// 各节点、档位独立取队首。每四个计划项按原名册取一个，避免新高分持续插队。
function fairOrder(bucket: Scheduled[]) {
  const scored = bucket
    .slice()
    .sort(
      (a, b) =>
        a.weight - b.weight ||
        (better(a.urgency, b.urgency) ? -1 : better(b.urgency, a.urgency) ? 1 : 0) ||
        (better(a.task.priority!, b.task.priority!)
          ? -1
          : better(b.task.priority!, a.task.priority!)
            ? 1
            : 0),
    )
  const used = new Set<Scheduled>()
  const output: Scheduled[] = []
  let head = 0,
    fifo = 0
  for (let n = 0; n < bucket.length; n++) {
    while (used.has(scored[head])) head++
    while (used.has(bucket[fifo])) fifo++
    const item = n % 4 === 3 ? bucket[fifo] : scored[head]
    used.add(item)
    output.push(item)
  }
  return output
}
function keepStock(t: SeasonTarget, s: Spec, old: SeasonRow, next: SeasonRow) {
  if (sameOutfit(s.line.team, old.roles, next.roles)) return next
  const inventory = (r: SeasonRow) => limitedCones(s.line, s.g, r.roles).join('/')
  const used = inventory(next)
  const byCone = new Map<string, SeasonRow>()
  for (const entry of [old, ...(old.alternatives ?? []), ...(next.paired ? [next.paired] : [])]) {
    const key = inventory(entry)
    if (key === used) continue
    const prev = byCone.get(key)
    if (!prev || seasonOrder(t, entry, prev) < 0) {
      const { paired, alternatives, variant, ...item } = entry
      byCone.set(key, item)
    }
  }
  return { ...next, alternatives: byCone.size ? [...byCone.values()] : undefined }
}

// 优先选能继承上档关键星魂、光锥的合法分配。未通关时给已登记的保命装优先权。
function transfer(s: Spec, base: SeasonRow, high: SeasonRow, higher: number) {
  const ids = s.line.team,
    grade = benchGrades[s.g],
    hi = benchGrades[higher]
  const goal = ids.map((id) => ({
    e: outfitStars(id, hi, high.roles),
    cone: outfitPaidCone(id, hi, high.roles),
  }))
  const score = (o: Outfit) =>
    ids.reduce(
      (a, id, i) => {
        const keep = Math.min(goal[i].e, outfitStars(id, grade, o))
        return (
          a +
          (i === 0 ? 2 : 1) *
            (keep +
              Number(!!goal[i].cone && goal[i].cone === outfitPaidCone(id, grade, o)) +
              0.25 * Number(!!o[id] && o[id] === high.roles[id]))
        )
      },
      Number(!!o.$survival && base.bestAV === null) * 3,
    )
  let value = score(base.roles),
    best: Outfit | undefined
  for (const o of s.options) {
    if (o.$order || (!invested(o) && invested(base.roles)) || sameOutfit(ids, o, base.roles)) continue
    const v = score(o)
    if (v > value) {
      best = o
      value = v
    }
  }
  return best
}

function verified(t: SeasonTarget, task: TacticTask, s: Spec, row: SeasonRow, cache: TacticCache) {
  const record = cache.records[task.key],
    win = record?.winner
  if (
    !win ||
    !Number.isSafeInteger(record.runs) ||
    record.runs > tacticRunLimit ||
    record.runs < benchSamples + 2
  )
    return
  const parsed = policySchema.safeParse(win.tactic)
  if (
    !parsed.success ||
    parsed.data.stage !== t.id ||
    parsed.data.choice !== row.choice ||
    parsed.data.team.some((id, i) => id !== s.line.team[i])
  )
    return
  const valid = (r: Shot, i: number) =>
    !!r &&
    r.sample === i &&
    r.survivalDebt === undefined &&
    r.bossLeft === undefined &&
    typeof r.intact === 'boolean' &&
    Number.isFinite(r.damage300) &&
    r.damage300 >= 0 &&
    [r.bestAV, r.bestTurn, r.score].every((n) => n === null || (Number.isFinite(n) && n >= 0)) &&
    (t.mode === 'moc' ? r.bestAV === null || r.bestTurn !== null : r.score !== null)
  if (!Array.isArray(win.shots) || win.shots.length !== benchSamples || !win.shots.every(valid)) return
  const best = orderBest(t.id, win.shots)
  if (!valid(win.optimistic, best.sample) || seasonOrder(t, best, row) >= 0) return
  const roles = task.substitute ?? row.roles
  const result = seasonResult(t, row, { roles, shots: win.shots, optimistic: win.optimistic })
  const { bestTurn, bestAV, sample, score, damage300 } = row
  result.beforeTactic = { bestTurn, bestAV, sample, score, damage300 }
  result.tactic = parsed.data
  if (result.optimistic) result.optimistic.tactic = parsed.data
  return result
}
type Target = { t: SeasonTarget; rows: SeasonRow[][] }
export function planTactics(
  jobId: string,
  list: Spec[],
  targets: Target[],
  replays: SeasonIndex['replays'],
  cache: TacticCache,
) {
  const specs = new Map(list.map((s) => [s.line.id + '/' + s.g, s]))
  const groups = new Map<string, Scheduled[]>()
  let done = 0,
    wins = 0,
    mismatch = 0,
    close = 0,
    deferred = 0,
    waiting = 0,
    deep = 0
  for (const { t, rows } of targets) {
    const replay = replays?.[t.id]
    if (replay && !replay.complete) continue
    const results = new Map<string, SeasonRow>()
    // 高配先计算，使用同代已验证的操作胜者判断中配，随后判断低配。下档的传递资格只取决于本档最佳成绩。
    for (const g of [...boardTiers].reverse()) {
      const higher = boardTiers[boardTiers.findIndex((tier) => tier === g) + 1]
      for (const [i, row] of (rows[g] ?? []).entries()) {
        const s = specs.get(row.id + '/' + g)
        if (!s || s.paused?.includes(t.id) || !ready(row)) continue
        const team = rosterKey(s.line.team)
        const upper = results.get(team + '/' + higher)
        const level = depth(t, g, row, upper)
        function apply(r: SeasonRow, secondary = false, substitute?: Outfit) {
          if (!ready(r) || !s!.options.some((o) => sameOutfit(s!.line.team, o, r.roles))) return r
          function queue(b: StageRecord, alternate?: Outfit) {
            const data = {
              stage: t.id,
              id: r.id,
              tier: g,
              sample: b.sample,
              choice: r.choice,
              roles: r.roles,
              priority: orderPriority(t.id, b),
              replay: replay?.engine,
              substitute: alternate,
            }
            const task = { ...data, key: tacticKey(s!.line, data), rank: 0 }
            const k = t.id + '/' + g
            let items = groups.get(k)
            if (!items) groups.set(k, (items = []))
            items.push({
              task,
              urgency: level === 'deep' && upper ? urgency(t, g, row, upper) : [0, 0, 0],
              weight: secondary ? 3 : alternate ? 2 : level === 'deep' ? 0 : 1,
            })
            const record = cache.schema === tacticSchema ? cache.records[task.key] : undefined
            if (record) done++
            return { task, record }
          }
          if (!orderPriority(t.id, r).every(Number.isFinite)) return r
          const { task, record } = queue(r)
          if (!record) return r
          let active = task
          const corrected = record.corrected
          if (corrected) {
            mismatch++
            if (
              !Number.isInteger(corrected.sample) ||
              corrected.sample < 0 ||
              corrected.sample >= benchSamples ||
              !orderPriority(t.id, corrected).every(Number.isFinite)
            )
              return r
            active = queue(corrected).task
          }
          let result = verified(t, active, s!, r, cache) ?? r
          // 同一份原始六场基线复用于备选；上界严格胜出才替换。
          if (substitute) {
            const standby = queue(corrected ?? r, substitute)
            const alt = verified(t, standby.task, s!, r, cache)
            if (alt && seasonOrder(t, alt, result) < 0) {
              if (invested(substitute) && !invested(r.roles))
                result = {
                  ...alt,
                  variant: 'gold',
                  paired: { ...result, alternatives: undefined, variant: 'base' },
                }
              else result = alt
            }
          }
          if (result.tactic && corrected) {
            if (seasonOrder(t, result, corrected) >= 0) return r
            const { bestTurn, bestAV, sample, score, damage300 } = corrected
            result.beforeTactic = { bestTurn, bestAV, sample, score, damage300 }
          }
          return result
        }
        let chosen = row
        if (level === 'wait') waiting++
        else if (level === 'defer') deferred++
        else if (level === 'close' || row.bestAV === 0) close++
        else {
          if (level === 'deep') deep++
          const reserve = level === 'deep' && upper ? transfer(s, row, upper, higher) : undefined
          chosen = apply(row, false, reserve)
          if (row.paired) {
            const paired = apply(row.paired, true)
            if (seasonOrder(t, paired, chosen) <= 0) {
              const { variant, ...base } = paired
              chosen = { ...base, candidates: row.candidates, alternatives: row.alternatives }
            } else chosen = { ...chosen, paired }
          }
          wins += Number(!!chosen.tactic) + Number(!!chosen.paired?.tactic)
          rows[g][i] = keepStock(t, s, row, chosen)
        }
        const k = team + '/' + g,
          old = results.get(k)
        if (!old || seasonOrder(t, chosen, old) < 0) results.set(k, chosen)
      }
    }
  }
  const rounds: TacticTask[][] = []
  for (const bucket of groups.values()) {
    for (const [i, { task }] of fairOrder(bucket).entries()) {
      task.rank = i + 1
      ;(rounds[i] ??= []).push(task)
    }
  }
  const tasks = rounds.flat()
  return {
    plan: { jobId, schema: tacticSchema, tasks },
    progress: {
      tacticTotal: tasks.length,
      tacticDone: done,
      tacticWins: wins,
      tacticClose: close,
      tacticDeep: deep,
      tacticDeferred: deferred,
      tacticWaiting: waiting,
      tacticMismatch: mismatch,
    },
    eligibility: { deep, deferred, waiting, close },
  }
}
