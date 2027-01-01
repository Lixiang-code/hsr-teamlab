// 准入规则升级时才截取旧名单。补测不占用常规队列中的提名和轮询位置。
import type { Discovery } from '../src/engine/discoveries'
import { teamOutfits } from '../src/engine/benchKits'
import type { Lineup } from '../src/engine/lineups'
import { chars, identity } from '../src/engine/model'
import { retained } from '../src/engine/seasonLife'
import { seasonChoices, seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import type { Frontier } from './board-discover'
import { shot } from './boardRound'
import { discoveryScope } from './discoveryQueue'
import { discoveryRunLimit } from './discoveryVerify'
import { propose, rosterKey, type Quartet } from './scoutGroups'
import { verifyCount, verifyPreview } from './scoutSearch'

// 调整入选标准时升级此版本。不得借此复用另一任务或战斗规则下的成绩。
export const admissionVersion = 'competition-600-peak-v2'
export type HistoryHint = {
  scope: string
  team: Quartet
  source: 'admitted' | 'qualified' | 'archive'
}
type Entry = {
  scope: string
  team: Quartet
  source?: HistoryHint['source']
  previewed?: boolean
  // 未在本任务试过的归档候选随时让位于新完成的常规试算。
  imported?: boolean
}
export type HistoryQueue = {
  version: string
  pending: Entry[]
  regularWindows: number
  regularRuns: number
  windows: number
  runs: number
  screened: number
  verified: number
  accepted: number
  skipped: number
  failed?: Entry[]
}

const keyOf = (scope: string, team: Quartet) => scope + '/' + rosterKey(team)
const cells = new Map(
  seasonTargets.flatMap((target) =>
    benchGrades.map((_, tier) => [discoveryScope(target, tier), { target, tier }] as const),
  ),
)
const ids = new Set(chars.map((c) => c.id))

export function completeFinding({ row, line }: Discovery) {
  return (
    row.trials?.length === benchSamples &&
    !row.pending &&
    !row.screened &&
    row.optimisticSample == null &&
    !row.budgetPending &&
    row.id === line.id &&
    (row.samples ?? benchSamples) === benchSamples
  )
}

function exclusions(state: Frontier, registered: Lineup[]) {
  const known = new Set(registered.map((l) => rosterKey(l.team)))
  const covered = new Set<string>()
  for (const d of [...state.feed.items, ...(state.declined ?? [])]) {
    const target = seasonTargets.find((t) => t.id === d.node)
    if (target && completeFinding(d)) covered.add(keyOf(discoveryScope(target, d.tier), d.line.team))
  }
  for (const [scope, q] of Object.entries(state.queues))
    for (const item of [...q.nominated, ...q.pending]) covered.add(keyOf(scope, item.team))
  return (e: Entry) => known.has(rosterKey(e.team)) || covered.has(keyOf(e.scope, e.team))
}

// 私有归档只提供候选和原站位。历史得分、试打样本和配装不能从外部带入。
export function planHistory(
  state: Frontier,
  registered: Lineup[],
  hints: HistoryHint[] = [],
  skip?: string,
): HistoryQueue {
  const pending = new Map<string, Entry>()
  const excluded = exclusions(state, registered)
  function add(e: Entry) {
    const cell = cells.get(e.scope)
    if (
      !cell ||
      cell.target.id === skip ||
      e.team.length !== 4 ||
      e.team.some((id) => !ids.has(id)) ||
      new Set(e.team.map(identity)).size !== 4 ||
      excluded(e)
    )
      return
    const token = keyOf(e.scope, e.team)
    if (!pending.has(token)) {
      if (!state.checked[e.scope]?.includes(rosterKey(e.team))) e.imported = true
      pending.set(token, e)
    }
  }
  const sources = [...hints, ...(state.history?.pending ?? []), ...(state.history?.failed ?? [])]
  for (const { scope, team, source } of sources)
    if (source === 'admitted' || source === 'qualified') add({ scope, team, source })
  for (const [scope, keys] of Object.entries(state.checked)) {
    const cell = cells.get(scope)
    if (!cell) continue
    const leads = [...(state.leads[cell.target.id + '/' + cell.tier] ?? [])].reverse()
    for (const key of keys) {
      const team = key.split('-')
      const lead = leads.find((id) => team.includes(id))
      if (lead) team.unshift(...team.splice(team.indexOf(lead), 1))
      add({ scope, team: team as Quartet })
    }
  }
  for (const e of sources)
    if (e.source === 'archive') add({ scope: e.scope, team: e.team, source: e.source })
  return {
    version: admissionVersion,
    pending: [...pending.values()],
    regularWindows: 0,
    regularRuns: 0,
    windows: 0,
    runs: 0,
    screened: 0,
    verified: 0,
    accepted: 0,
    skipped: 0,
  }
}

export function creditHistory(state: Frontier, runs: number) {
  const q = state.history
  if (q?.pending.length && runs > 0) {
    q.regularWindows++
    q.regularRuns += runs
  }
}

type Window = {
  budget: number
  top: number
  skip?: string
  stop: () => boolean
  verify: (
    target: SeasonTarget,
    tier: number,
    line: Lineup,
    why: string,
    simulate: typeof shot,
  ) => boolean
}

export function historyWindow(state: Frontier, registered: Lineup[], options: Window, simulate = shot) {
  const q = state.history
  // 每四个有实际消耗的常规窗口，最多运行一窗。追测不产生额度，历史消耗也不能反过来积攒额度。
  if (!q?.pending.length || state.regularDue || q.regularWindows < 4 || options.stop()) return
  const credit = Math.floor(q.regularRuns / 4) - q.runs
  if (credit < verifyCount || options.budget < verifyCount) return
  const excluded = exclusions(state, registered)
  const seen = new Map(state.feed.items.map((d) => [rosterKey(d.line.team), d.line.team]))
  const priority = (e: Entry) =>
    e.previewed
      ? 0
      : e.source === 'admitted' || e.source === 'qualified'
        ? 1
        : seen.has(rosterKey(e.team))
          ? 2
          : e.source === 'archive'
            ? 4
            : 3
  const before = q.pending.length
  q.pending = q.pending.filter((e) => {
    if (excluded(e)) return false
    // 早期任务补入的候选不能抢在本期常规探索之前重复试跑。
    return !e.imported || !state.checked[e.scope]?.includes(rosterKey(e.team))
  })
  q.skipped += before - q.pending.length
  q.pending.sort((a, b) => priority(a) - priority(b))
  let runs = 0,
    verified = 0,
    screened = 0
  const measured: typeof shot = (...args) => {
    runs++
    return simulate(...args)
  }
  const accepted: string[] = []
  let error: string | undefined
  const limit = Math.min(options.budget, credit)
  while (q.pending.length && verified < options.top && runs < limit && !options.stop()) {
    const e = q.pending[0]
    const cell = cells.get(e.scope)
    if (!cell || cell.target.id === options.skip) {
      q.pending.shift()
      q.skipped++
      continue
    }
    const { target, tier } = cell
    try {
      const key = rosterKey(e.team)
      const known = seen.get(key)
      const line = propose(priority(e) === 2 && known ? known : e.team)
      if (priority(e) >= 2) {
        if (runs + verifyCount > limit) break
        const roles = teamOutfits(line, benchGrades[tier])[0]
        const choice = seasonChoices(target, line)[0]
        const probe = verifyPreview({ line, roles, choice }, target, tier, measured)
        if (!probe) throw Error('历史候选没有合法配装')
        screened++
        if (
          !probe.qualified &&
          !retained(target, probe.best) &&
          !(target.mode === 'pf' && (probe.best.score ?? 0) >= (target.goal ?? 30000) * 0.9)
        ) {
          q.pending.shift()
          continue
        }
        e.previewed = true
        e.team = line.team
        if (options.stop()) break
      }
      // 正式复核不可拆分。仅窗口首队允许超过单批初筛预算，仍须先攒够整个复核的场数。
      const cost = discoveryRunLimit(line, tier, target)
      if (runs + cost > credit || (runs > 0 && runs + cost > limit)) break
      const why =
        e.source === 'admitted'
          ? '曾经入选'
          : e.source === 'qualified'
            ? '曾经达标'
            : known
              ? '其他关卡或档位入选'
              : '历史初筛'
      const kept = options.verify(target, tier, line, '历史补测 · ' + why, measured)
      verified++
      if (kept) accepted.push(keyOf(e.scope, e.team))
      const done = (state.checked[e.scope] ??= [])
      if (!done.includes(key)) {
        done.push(key)
        state.feed.checked++
      }
      q.pending.shift()
    } catch (cause) {
      // 某个旧阵容失效时，隔离该条并保留已用场次，不能卡住整个创意探索调度。
      ;(q.failed ??= []).push(e)
      q.pending.shift()
      error = keyOf(e.scope, e.team) + ' ' + (cause instanceof Error ? cause.message : String(cause))
      break
    }
  }
  if (!runs && !error) return
  q.regularWindows = 0
  q.windows++
  q.runs += runs
  q.verified += verified
  q.screened += screened
  q.accepted += accepted.length
  state.feed.runs += runs
  state.feed.verified += verified
  state.feed.updatedAt = Date.now()
  return {
    version: q.version,
    error,
    screened,
    verified,
    accepted,
    runs,
    remaining: q.pending.length,
    historyRuns: q.runs,
    regularRuns: q.regularRuns,
  }
}
