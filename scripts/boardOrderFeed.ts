// 只读原始分项。先按目标建立计划，再把已完成的六场复核叠加到这次发布的副本。
// 不改正式日志、选装顺序或评分锚点，也不让新胜者触发下一轮递归调速。
import { sameOutfit, validOrderFields, invested, type Outfit } from '../src/engine/benchKits'
import {
  benchGrades,
  benchModes,
  benchSamples,
  sprintModes,
  pressureStages,
  buildParty,
  type TierMark,
} from '../src/engine/teamBench'
import type { SeasonIndex } from '../src/engine/benchWinners'
import { seasonOrder, type SeasonRow } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { validRoleSample } from '../src/engine/roleMeter'
import type { OrderPlan } from '../src/engine/lineups'
import { outputStats, race, sprintTrial, trialSeries } from './boardAggregate'
import type { WinningRoles } from './boardRoleFeed'
import type { KitGroups } from './boardVariants'
import type { Spec, Shot } from './boardRound'
import {
  better,
  orderSchema,
  orderKey,
  orderPriority,
  orderBest,
  resultPriority,
  orderRunLimit,
  type OrderCache,
  type OrderRecord,
  type OrderTask,
} from './boardOrder'

export type Values = ((number | null)[] | null)[]
export type BoardPart = Pick<TierMark, 'modes' | 'pressure'> & {
  groups?: KitGroups
  roles?: WinningRoles
  picks: number[]
  values: Values
  tested: number
  candidates: number
  pending: boolean
}
type Target = { t: SeasonTarget; rows: SeasonRow[][] }
type Winner = NonNullable<OrderRecord['winner']>
type Part = Pick<BoardPart, 'modes' | 'pressure' | 'picks'>
const stages = [...benchModes, ...sprintModes]
function benchGoal(p: Part, j: number) {
  const mode = p.modes[j % benchModes.length]
  if (j < benchModes.length) return { sample: 0, priority: [mode.front] }
  const { sample, bestAV, progress, limit } = mode.sprint
  if (sample == null || bestAV === 0 || (bestAV === null && (!limit || progress === undefined))) return
  return {
    sample,
    priority: orderPriority(stages[j], { bestAV, progress, bestTurn: null, score: null, damage300: 0 }),
  }
}
function applyBench(p: Part, j: number, k: number, shots: Shot[]) {
  const i = j % benchModes.length
  p.modes[i] = {
    ...p.modes[i],
    ...(j < benchModes.length ? outputStats(shots) : { sprint: sprintTrial(shots) }),
  }
  p.picks[j] = k
}

export function seasonResult(t: SeasonTarget, prior: SeasonRow, winner: Winner) {
  const { shots, roles, optimistic } = winner
  const best = orderBest(t.id, shots)
  const { sample, bestTurn, bestAV, score, damage300 } = best
  const clear = shots.filter((r) => r.bestAV !== null)
  const row: SeasonRow = {
    ...prior,
    roles,
    sample,
    bestAV,
    bestTurn,
    score,
    damage300,
    clear: clear.length,
    zero: clear.filter((r) => r.bestTurn === 0).length,
    flawless: clear.filter((r) => r.intact).length,
    ...trialSeries(shots),
  }
  delete row.optimistic
  delete row.optimisticBelow
  delete row.optimisticSample
  if (optimistic) {
    const r = optimistic
    row.optimistic = {
      id: row.id,
      roles,
      choice: row.choice,
      candidates: row.candidates,
      samples: 1,
      sample: 0,
      optimisticSample: sample,
      bestAV: r.bestAV,
      bestTurn: r.bestTurn,
      score: r.score,
      damage300: r.damage300,
      clear: Number(r.bestAV !== null),
      zero: Number(r.bestTurn === 0),
      flawless: Number(r.bestAV !== null && r.intact),
      trials: [[r.score, r.bestTurn, r.bestAV, r.intact ? 1 : 0]],
      optimisticBelow: seasonOrder(t, r, best) > 0,
    }
  }
  return row
}

function approved(s: Spec, task: OrderTask, record: OrderRecord, bench: boolean) {
  const win = record.winner
  if (
    !win ||
    record.runs > orderRunLimit ||
    record.runs < benchSamples ||
    !validOrderFields(s.line, win.roles)
  )
    return
  const { $order, ...rest } = win.roles
  const shots = win.shots
  if (
    !sameOutfit(s.line.team, rest, task.roles) ||
    shots.length !== benchSamples ||
    shots.some(
      (r, i) =>
        !r ||
        r.sample !== i ||
        r.survivalDebt ||
        r.bossLeft !== undefined ||
        !Number.isFinite(r.damage300) ||
        typeof r.intact !== 'boolean' ||
        !orderPriority(task.stage, r).every(Number.isFinite) ||
        (bench &&
          (!validRoleSample(r.role) ||
            r.role[8] !== Math.round(r.damage300) ||
            r.role[9] !== r.bestAV)),
    )
  )
    return
  if (task.replay && win.optimistic?.sample !== orderBest(task.stage, shots).sample) return
  if (!better(resultPriority(task.stage, shots), task.priority!)) return
  return win
}

export function tuneBoard(
  jobId: string,
  list: Spec[],
  parts: Map<string, BoardPart[]>,
  targets: Target[],
  replays: SeasonIndex['replays'],
  cache: OrderCache,
) {
  const orders: OrderPlan[] = []
  const buckets = new Map<string, OrderTask[]>()
  const tasks = new Map<string, OrderTask>()
  let done = 0,
    wins = 0
  const lookup = new Map(list.map((s) => [s.line.id + '/' + s.g, s]))
  function consider(
    s: Spec,
    p: BoardPart,
    stage: string,
    roles: Outfit,
    sample: number,
    priority: number[],
    secondary: boolean,
    bench: boolean,
    choice?: string,
  ) {
    const replay = replays?.[stage]
    if (
      roles.$order ||
      (replay && !replay.complete) ||
      s.paused?.includes(stage) ||
      !priority.every(Number.isFinite) ||
      !Number.isInteger(sample) ||
      sample < 0 ||
      sample >= benchSamples
    )
      return
    const data = {
      id: s.line.id,
      tier: s.g,
      stage,
      roles,
      sample,
      priority,
      choice,
      replay: replay?.engine,
    }
    const key = orderKey(s.line, data)
    if (tasks.has(key)) return
    const task = { ...data, key, rank: 0 }
    tasks.set(key, task)
    const group = stage + '/' + s.g + '/' + Number(secondary)
    let bucket = buckets.get(group)
    if (!bucket) buckets.set(group, (bucket = []))
    bucket.push(task)
    const record = cache.schema === orderSchema ? cache.records[key] : undefined
    if (!record) return
    done++
    const winner = approved(s, task, record, bench)
    if (!winner) return
    let k = s.options.findIndex((o) => sameOutfit(s.line.team, o, winner.roles))
    if (k < 0) {
      // 校验换速的实际预算。没有对应角色、超出档差或词条付不出时拒绝该条。
      try {
        buildParty({ ...s.line, roles: winner.roles }, stage, benchGrades[s.g])
      } catch {
        return
      }
      k = s.options.push(winner.roles) - 1
      p.values[k] = Array(benchModes.length + sprintModes.length + 2 * pressureStages.length).fill(null)
      orders.push({ id: s.line.id, grade: benchGrades[s.g], roles: winner.roles })
    }
    wins++
    return { k, winner }
  }
  for (const s of list) {
    const p = parts.get(s.line.id)?.[s.g]
    if (!p || p.pending || !p.tested) continue
    for (const [j, stage] of stages.entries()) {
      const main = p.picks[j]
      for (const group of p.groups ? [p.groups.base, p.groups.gold] : [p]) {
        const origin = group.picks[j],
          goal = benchGoal(group, j)
        if (!goal) continue
        const found = consider(
          s,
          p,
          stage,
          s.options[origin],
          goal.sample,
          goal.priority,
          origin !== main,
          true,
        )
        if (!found) continue
        const {
          k,
          winner: { shots },
        } = found
        applyBench(group, j, k, shots)
        if (group !== p && better(resultPriority(stage, shots), benchGoal(p, j)?.priority ?? []))
          applyBench(p, j, k, shots)
        const mode = group.modes[j % benchModes.length]
        p.values[k]![j] = j < benchModes.length ? mode.front : mode.sprint.bestAV
        ;(p.roles ??= new Map()).set(
          k * stages.length + j,
          shots.map((r) => r.role!),
        )
      }
    }
  }
  for (const { t, rows } of targets) {
    const half = pressureStages.findIndex((id) => id === t.id)
    for (const [g, bucket] of rows.entries())
      for (const [i, raw] of bucket.entries()) {
        const s = lookup.get(raw.id + '/' + g),
          p = parts.get(raw.id)?.[g]
        if (!s || !p || p.pending || raw.pending || raw.budgetPending) continue
        function update(row: SeasonRow, secondary: boolean) {
          if (
            row.pending ||
            row.budgetPending ||
            row.bestAV === 0 ||
            (row.samples ?? benchSamples) !== benchSamples ||
            !s!.options.some((o) => sameOutfit(s!.line.team, o, row.roles))
          )
            return row
          const found = consider(
            s!,
            p!,
            t.id,
            row.roles,
            row.sample,
            orderPriority(t.id, row),
            secondary,
            false,
            row.choice,
          )
          if (!found) return row
          const { winner, k } = found
          if (half >= 0) {
            const trial = race(winner.shots, true)
            const col = stages.length + 2 * half
            p!.values[k]![col] = trial.bestTurn ?? null
            p!.values[k]![col + 1] = trial.turnAV ?? -(trial.bestDamage ?? 0)
            const group = p!.groups?.[invested(row.roles) ? 'gold' : 'base']
            for (const part of group ? [p!, group] : [p!]) {
              const old = part.pressure[half]
              if (
                better(
                  resultPriority(t.id, winner.shots),
                  orderPriority(t.id, {
                    bestTurn: old.bestTurn ?? null,
                    bestAV: old.turnAV ?? null,
                    score: null,
                    damage300: old.bestDamage ?? 0,
                  }),
                )
              ) {
                part.pressure[half] = trial
                part.picks[stages.length + half] = k
              }
            }
          }
          return seasonResult(t, row, winner)
        }
        const top = update(raw, false)
        if (!raw.paired) {
          bucket[i] = top
          continue
        }
        const paired = update(raw.paired, true)
        if ((paired.samples ?? benchSamples) === benchSamples && seasonOrder(t, paired, top) <= 0) {
          const { variant, ...base } = paired
          bucket[i] = { ...base, candidates: raw.candidates, alternatives: raw.alternatives }
        } else bucket[i] = { ...top, paired }
      }
  }
  // 每个关卡和档位分开排名。同一轮先处理攻略，再轮到评分靶和速通靶；次选分金晚八轮。
  const rounds: OrderTask[][] = []
  for (const [name, bucket] of buckets) {
    bucket.sort((a, b) =>
      better(a.priority!, b.priority!) ? -1 : better(b.priority!, a.priority!) ? 1 : 0,
    )
    const offset = name.endsWith('/1') ? 8 : 0
    for (const [i, task] of bucket.entries()) {
      task.rank = i + 1
      ;(rounds[i + offset] ??= []).push(task)
    }
  }
  const plan = {
    jobId,
    schema: orderSchema,
    tasks: rounds.flatMap((round) =>
      round.sort(
        (a, b) =>
          Number(stages.includes(a.stage as (typeof stages)[number])) -
          Number(stages.includes(b.stage as (typeof stages)[number])),
      ),
    ),
  }
  return { plan, orders, progress: { orderTotal: tasks.size, orderDone: done, orderWins: wins } }
}
