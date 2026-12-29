import { createHash } from 'node:crypto'
import type { SeasonRow } from '../src/engine/seasonRanking'
import { benchGrades, benchSamples, type Trial } from '../src/engine/teamBench'
import { baseStages, benchRow, pilotCount, real, runRound, type Log, type Spec } from './boardRound'

export type Selector = { teams?: string[]; heroes?: string[]; tiers?: number[]; nodes?: string[] }
export type Control = {
  schema: string
  kind: 'full' | 'incremental'
  selector: Selector
  startedAt: number
  jobId: string
  screen?: boolean
}
type ScopeArgs = Partial<Record<keyof Selector, string>>
export type Job = { index: number; round: number; kit: number }
export type Reply = {
  runs: number
  probes?: number
  changed?: boolean
  error?: string
  rebuiltBench?: boolean
}
export type WorkLog = Log & {
  // 与入选器共用原子日志。只有同一次增量任务的恢复才允许跳过失效处理。
  boardJob?: string
  preservedCore?: Log['core']
  // 仅跨靶迁移时存在。新靶滚动计算期间，仍沿用已完成的实关全样本。
  preservedPressure?: { slots: number[]; trials: Trial[][]; rows: SeasonRow[] }
}

export function halfToken(s: Spec, half: number, k: number, trial: Trial) {
  const key = createHash('sha256')
    .update(JSON.stringify([trial, s.options[k]]))
    .digest('hex')
    .slice(0, 12)
  return [s.line.id, s.g, half, k, key].join('-')
}

export function parseSelector(args: ScopeArgs): Selector {
  const filters: Selector = {}
  for (const key of ['teams', 'heroes', 'nodes', 'tiers'] as const) {
    const value = args[key]
    if (value == null) continue
    const ids = [...new Set(value.split(',').map((id) => id.trim()))]
    if (ids.includes('')) throw Error('--' + key + ' 不能包含空值')
    if (key === 'tiers') {
      if (ids.some((id) => !benchGrades.some((_, i) => String(i) === id)))
        throw Error('档位编号为 0 低配、3 中配、1 高配、2 顶配')
      filters.tiers = ids.map(Number)
    } else filters[key] = ids
  }
  return filters
}

export function selectSpecs(list: Spec[], control: Control) {
  const { teams, heroes, tiers, nodes } = control.selector
  if (control.kind === 'incremental' && ![teams, heroes, tiers, nodes].some((ids) => ids?.length))
    throw Error('增量任务需要 --teams、--heroes、--tiers 或 --nodes 指定范围')
  const allowed = new Set(['bench', ...baseStages, ...real.map((t) => t.id)])
  for (const id of nodes ?? []) if (!allowed.has(id)) throw Error('当前未登记节点 ' + id)
  for (const id of teams ?? [])
    if (!list.some(({ line }) => line.id === id)) throw Error('未登记队伍 ' + id)
  for (const id of heroes ?? [])
    if (!list.some(({ line }) => line.team.includes(id))) throw Error('未登记角色 ' + id)
  const selected = list.filter(
    ({ line, g }) =>
      (!teams || teams.includes(line.id)) &&
      (!heroes || line.team.some((id) => heroes.includes(id))) &&
      (!tiers || tiers.includes(g)),
  )
  if (!selected.length) throw Error('没有同时满足条件的队伍和档位')
  return selected
}

export function* waves(selected: Spec[], nodes?: string[]) {
  const bench = !nodes || nodes.some((id) => id === 'bench' || baseStages.includes(id))
  // 一次建立各配装序号的参与名单，后续样本轮沿用同一广度次序。
  const jobs: Spec[][] = []
  for (const s of selected) {
    const count = s.options.length
    for (let k = 0; k < count; k++) (jobs[k] ??= []).push(s)
  }
  for (let round = 0; round < benchSamples; round++) {
    // 本期节点在初筛后只跑选中的配装，runRound 将这个操作放在 k=0。
    const end = bench || round < pilotCount ? jobs.length : Math.min(1, jobs.length)
    for (let kit = 0; kit < end; kit++) yield { round, kit, jobs: jobs[kit] }
  }
}

function failAt(label: string, fn: () => number) {
  try {
    return fn()
  } catch (e) {
    throw Error(label + ' · ' + (e instanceof Error ? e.message : String(e)))
  }
}

export function boardTask(control: Control) {
  const { nodes } = control.selector
  const allBench = !nodes || nodes.includes('bench')
  const partial = new Set(allBench ? [] : nodes!.filter((id) => baseStages.includes(id)))
  const selected = real.filter((t) => !nodes || nodes.includes(t.id)).map((t) => t.id)
  const include = ['bench', ...selected].map((id) => ({ id, filter: new Set([id]) }))
  if (!allBench) include.shift()
  function reset(s: Spec, log: WorkLog) {
    if (control.kind === 'full' || log.boardJob === control.jobId) return false
    delete log.preservedPressure
    const fallback = partial.size > 0 && Object.keys(log.ready).length > 0
    if (allBench || partial.size) {
      // 单列增量也会改变常规榜入围者，缺失的其他列按真实规则补跑。
      const pilots = log.screen?.bench?.pilots
      if (log.screen) delete log.screen.bench
      // 仅有老聚合值的配装无法分解。缺少逐场记录的列按原编号补跑，其余列直接复用。
      // 暂缓配装的前两场是真实样本。单列重算只刷新指定列，其他列逐场复用。
      // 不引用 forecasts。整组重算仍按调用方要求全部失效。
      const old = log.core
      if (partial.size && pilots) {
        for (const [k, records] of pilots.entries()) {
          if (!records?.length || old[k]?.length) continue
          if (
            records.length <= pilotCount &&
            records.every(
              (row, r) =>
                row?.length === baseStages.length &&
                row.every((x) => x?.sample === r && !x.survivalDebt && x.bossLeft === undefined),
            )
          )
            old[k] = records
        }
      }
      if (partial.size && old.length) log.preservedCore = old
      else delete log.preservedCore
      log.core = []
      log.ready = {}
    }
    for (const id of selected) {
      if (s.paused?.includes(id)) continue
      delete log.nodes[id]
      if (log.screen) delete log.screen[id]
    }
    if (log.screen && !Object.keys(log.screen).length) delete log.screen
    log.boardJob = control.jobId
    return fallback
  }

  return (s: Spec, log: WorkLog, round: number, kit: number): Reply => {
    if (log.id !== s.line.id || log.tier !== s.g) throw Error('队伍或档位与原始文件不符')
    const oldJob = log.boardJob
    const rebuiltBench = reset(s, log)
    let runs = 0
    let probes = 0
    const probe = control.screen
      ? () => {
          probes++
        }
      : undefined
    if (partial.size) {
      // 迁移后同一批首次发布要能载入混沌上下半的胜出配装。对应配装轮到时按长度跳过。
      const warm = round === 0 && kit === 0 && log.preservedPressure
      const kits = warm ? new Set([kit, ...warm.slots]) : [kit]
      for (const k of kits) {
        const rows = (log.core[k] ??= [])
        if (rows.length !== round) continue
        const before = log.preservedCore?.[k]?.[round]
        const row = benchRow(s, k, round, before, partial)
        rows.push(row.rows)
        runs += row.runs
        if (round === benchSamples - 1 && k === s.options.length - 1) {
          delete log.preservedCore
          delete log.preservedPressure
        }
      }
    }
    for (const { id, filter } of include) {
      if (id !== 'bench' && round >= pilotCount && kit !== 0) continue
      runs += failAt(id, () => runRound(s, log, round, kit, filter, probe))
    }
    return {
      runs,
      rebuiltBench,
      ...(probes ? { probes } : {}),
      ...(!runs && log.boardJob !== oldJob ? { changed: true } : {}),
    }
  }
}
