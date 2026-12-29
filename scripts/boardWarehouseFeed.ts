// 基础榜、分金、配速和操作完成后，按实际胜出的整套输入复核，原始日志不回写。
import type { SeasonIndex } from '../src/engine/benchWinners'
import type { Lineup } from '../src/engine/lineups'
import { validRoleSample } from '../src/engine/roleMeter'
import { retained } from '../src/engine/seasonLife'
import type { SeasonRow } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import {
  benchGrades,
  benchModes,
  benchSamples,
  pressureStages,
  sprintModes,
} from '../src/engine/teamBench'
import { extraWarehouseSchema, topWarehouseSchema } from '../src/engine/warehouse'
import { outputStats, race, sprintTrial } from './boardAggregate'
import { orderBest } from './boardOrder'
import { seasonResult, type BoardPart } from './boardOrderFeed'
import type { Shot, Spec } from './boardRound'
import {
  warehouseVersion,
  warehouseTask,
  type PassiveInput,
  type WarehouseTask,
  type WarehousePlan,
  type WarehouseRecord,
  type getWarehouseCache,
} from './boardWarehouse'

const stages = [...benchModes, ...sprintModes]
type Winner = NonNullable<WarehouseRecord['winner']>
const top = benchGrades.indexOf('极高')
function valid(w: Winner, stage: string) {
  const bench = stages.some((s) => s === stage)
  const good = (s: Shot) =>
    s &&
    typeof s.intact === 'boolean' &&
    !s.survivalDebt &&
    Number.isFinite(s.damage300) &&
    (!bench ||
      (validRoleSample(s.role) && s.role[8] === Math.round(s.damage300) && s.role[9] === s.bestAV))
  return (
    topWarehouseSchema.safeParse(w.choice).success &&
    w.shots?.length === benchSamples &&
    w.shots.every((s, i) => good(s) && s.sample === i) &&
    good(w.optimistic) &&
    w.optimistic.sample ===
      (benchModes.some((id) => id === stage) ? 0 : orderBest(stage, w.shots).sample)
  )
}

export function needsExtra(t: SeasonTarget, row: SeasonRow) {
  const other = row.optimistic
  return (
    !!other &&
    !row.pending &&
    !row.budgetPending &&
    (row.samples ?? benchSamples) === benchSamples &&
    other.id === row.id &&
    other.choice === row.choice &&
    other.samples === 1 &&
    other.optimisticSample === row.sample &&
    !retained(t, row) &&
    retained(t, other)
  )
}

export function warehouseFeed(
  jobId: string,
  index: SeasonIndex,
  cache: ReturnType<typeof getWarehouseCache>,
) {
  const buckets = new Map<string, WarehouseTask[]>()
  const queued = new Set<string>()
  const forecasts = new Map<string, Shot>()
  let done = 0,
    stale = 0
  function select(line: Lineup, input: Omit<PassiveInput, 'line'>) {
    const { id, team, ex } = line
    const task = warehouseTask({ ...input, line: { id, team, ex } })
    const record = cache.schema === warehouseVersion ? cache.records[task.key] : undefined
    if (!queued.has(task.key)) {
      queued.add(task.key)
      const group = input.stage + '/' + input.g
      if (!buckets.has(group)) buckets.set(group, [])
      buckets.get(group)!.push(task)
      if (record) done++
      if (record?.skipped === 'stale') stale++
    }
    const w = record?.winner
    if (input.g === top && w && valid(w, input.stage)) {
      const options = (index.warehouse ??= {})
      ;(options[input.stage] ??= {})[line.id] = w.choice
      return { winner: w }
    }
    return { extra: record?.extra }
  }
  function bench(s: Spec, p: BoardPart) {
    if (s.g !== top || p.pending || !p.tested) return
    for (const [j, stage] of stages.entries()) {
      const k = p.picks[j]
      const { winner } = select(s.line, { stage, g: top, roles: s.options[k] })
      if (!winner) continue
      const { shots } = winner
      const i = j % benchModes.length
      const summary = j < benchModes.length ? outputStats(shots) : { sprint: sprintTrial(shots) }
      p.modes[i] = { ...p.modes[i], ...summary }
      if (p.values[k]) p.values[k]![j] = 'front' in summary ? summary.front : summary.sprint.bestAV
      ;(p.roles ??= new Map()).set(
        k * stages.length + j,
        shots.map((r) => r.role!),
      )
      forecasts.set(s.line.id + '/' + stage, winner.optimistic)
    }
  }
  function node(t: SeasonTarget, line: Lineup, g: number, row: SeasonRow, p?: BoardPart) {
    const replay = index.replays?.[t.id]
    delete row.warehouseExtras
    if (
      row.pending ||
      row.budgetPending ||
      (replay && !replay.complete) ||
      (row.samples ?? benchSamples) !== benchSamples ||
      (g !== top && !needsExtra(t, row))
    )
      return
    const { sample, score, damage300, bestTurn, bestAV } = row
    const { winner, extra } = select(line, {
      stage: t.id,
      g,
      roles: row.roles,
      choice: row.choice,
      tactic: row.tactic,
      engine: replay?.engine,
      base: g !== top ? { sample, score, damage300, bestTurn, bestAV } : undefined,
    })
    if (g !== top) {
      if (extra?.length && extraWarehouseSchema.safeParse(extra).success) row.warehouseExtras = extra
      return
    }
    if (!winner) return
    const result = seasonResult(t, row, { ...winner, roles: row.roles })
    result.warehouse = winner.choice
    result.optimistic!.warehouse = winner.choice
    // 原操作对照不含仓库技，不可用它宣称本次操作的提升。
    delete result.beforeTactic
    delete row.beforeTactic
    Object.assign(row, result)
    const half = pressureStages.findIndex((stage) => stage === t.id)
    if (half >= 0 && p) {
      const trial = race(winner.shots, true)
      p.pressure[half] = trial
      const values = p.values[p.picks[stages.length + half]]
      const col = stages.length + half * 2
      if (values && !row.tactic) {
        values[col] = trial.bestTurn ?? null
        values[col + 1] = trial.turnAV ?? -(trial.bestDamage ?? 0)
      }
    }
  }
  function plan(): WarehousePlan {
    // 每档、每节点独立轮转，先让各玩法有覆盖，补测也无需等所有顶配跑完。
    const groups = [...buckets.values()]
    const tasks: WarehouseTask[] = []
    for (let i = 0; i < Math.max(0, ...groups.map((list) => list.length)); i++)
      for (const list of groups) if (list[i]) tasks.push(list[i])
    return { schema: warehouseVersion, jobId, tasks }
  }
  return {
    bench,
    node,
    plan,
    forecasts,
    progress: () => ({
      warehouseDone: done,
      warehouseTotal: queued.size,
      warehouseStale: stale,
    }),
  }
}
