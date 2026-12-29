import type { SeasonRow, SeasonSnapshot, StageRecord } from './seasonRanking'
import { recommendSeason } from './seasonPlans'
import type { SeasonTarget } from './seasonTargets'
import { benchSamples, boardTiers } from './teamBench'
import type { Lineup } from './lineups'

type Mode = SeasonTarget['mode']
export const retention = { moc: 6, pf: 30000, as: 3000, king: 1 } as const
export const retireAfter = 2
export const descendingTiers: number[] = [...boardTiers].reverse()
export type LifeRecord = {
  period: string
  result: 'pass' | 'needed' | 'miss' | 'unknown'
  node?: string
  best?: number
}
export type LifeEntry = {
  id: string
  mode: Mode
  tier: number
  history: LifeRecord[]
  review?: boolean
  // 未结束的赛期只留一份可替换的判断。综合退役和跟随退役都不伪造连续失败。
  preview?: LifeRecord
  pause?: { last: LifeRecord; comprehensive?: boolean; inheritedFrom?: number }
}
export type LifeSummary = (Pick<LifeEntry, 'id' | 'mode' | 'tier'> & {
  misses: number
  review?: boolean
  comprehensive?: boolean
  inheritedFrom?: number
  last: LifeRecord
  recent?: LifeRecord[]
})[]
export function lifeKey(id: string, tier: number, mode: Mode) {
  return [mode, tier, id].join('/')
}
export function misses(entry: LifeEntry) {
  let count = 0
  for (let i = entry.history.length - 1; i >= 0 && entry.history[i].result === 'miss'; i--) count++
  return count
}
export function isRetired(entry: LifeEntry | LifeSummary[number]) {
  if (entry.review) return false
  return 'history' in entry
    ? !!entry.pause || misses(entry) >= retireAfter
    : !!entry.comprehensive || entry.inheritedFrom !== undefined || entry.misses >= retireAfter
}
export function summarizeLife(entries: LifeEntry[]): LifeSummary {
  return entries.flatMap((entry) => {
    const streak = misses(entry)
    const last = entry.pause?.last ?? entry.history.at(-1)
    if (!last || (!entry.pause && !streak)) return []
    return [
      {
        id: entry.id,
        tier: entry.tier,
        mode: entry.mode,
        misses: streak,
        review: entry.review,
        last,
        recent: entry.history.slice(-3),
        ...entry.pause,
      },
    ]
  })
}
export function recordSeason(entry: LifeEntry, event: LifeRecord): LifeEntry {
  if (entry.review && isRetired({ ...entry, review: false }) && event.result === 'unknown')
    return { ...entry, review: undefined }
  const history = [...entry.history]
  const i = history.findIndex((r) => r.period === event.period)
  if (i < 0) history.push(event)
  else if (event.result !== 'unknown' || history[i].result === 'unknown') history[i] = event
  const next = {
    ...entry,
    history,
    review: event.result === 'unknown' && entry.review ? true : undefined,
  }
  if (event.result === 'pass' || event.result === 'needed') delete next.pause
  if (next.preview?.period === event.period) delete next.preview
  return next
}

// 晋升、探索和生存换装仍沿用实关目标。退役单独使用保留线。
export function meets(target: SeasonTarget, row: StageRecord) {
  if (target.mode === 'moc') return row.bestAV !== null && row.bestTurn !== null && row.bestTurn <= 5
  return (
    (target.mode === 'pf' || row.bestAV !== null) &&
    row.score !== null &&
    row.score >= (target.goal ?? 1)
  )
}
export function retained({ mode }: SeasonTarget, row: StageRecord) {
  if (mode === 'moc') return row.bestAV != null && row.bestTurn != null && row.bestTurn <= retention.moc
  return (mode === 'pf' || row.bestAV != null) && row.score != null && row.score >= retention[mode]
}
export function survivesOverall(mode: Mode, row: StageRecord) {
  if (mode === 'pf') return row.score != null && row.score >= 20000
  return row.bestAV != null && (mode !== 'as' || (row.score != null && row.score >= 2600))
}
export function outfits(row: SeasonRow) {
  if (row.pending) return []
  const winners = row.paired && !row.paired.pending ? [row, row.paired] : [row]
  return winners.flatMap((r) => [r, ...(r.alternatives ?? []).filter((a) => !a.pending)])
}

function complete(mode: Mode, row: SeasonRow | undefined) {
  return (
    !!row &&
    !row.pending &&
    !row.budgetPending &&
    !row.screened &&
    row.tested === undefined &&
    (row.samples ?? benchSamples) === benchSamples &&
    (!row.trials || row.trials.length === benchSamples) &&
    (mode === 'moc' ? row.bestAV == null || row.bestTurn != null : row.score != null)
  )
}
export function seasonVerdict(
  targets: SeasonTarget[],
  rows: (SeasonRow | undefined)[],
  protectedTeam: boolean,
): LifeRecord {
  const period = targets.map((t) => t.id).join('|')
  let best: number | undefined, node: string | undefined
  let pass = false
  for (const [i, target] of targets.entries()) {
    const row = rows[i]
    if (!row) continue
    for (const r of outfits(row)) {
      const ok = retained(target, r)
      const value = target.mode === 'moc' ? r.bestTurn : r.score
      if (value == null || (pass && !ok)) continue
      if (
        (!pass && ok) ||
        best === undefined ||
        (target.mode === 'moc' ? value < best : value > best)
      ) {
        best = value
        node = target.id
        pass = ok
      }
    }
  }
  if (pass) return { period, result: 'pass', node, best }
  if (protectedTeam) return { period, result: 'needed' }
  if (
    !targets.length ||
    rows.length !== targets.length ||
    !targets.every((t, i) => complete(t.mode, rows[i]))
  )
    return { period, result: 'unknown' }
  return { period, result: 'miss', node, best }
}

// 任一真实分支达到综合保留线即可排除。乐观反例只挡住直接淘汰，不作为正式达标成绩。
export function severe(mode: Mode, rows: (SeasonRow | undefined)[]) {
  return (
    rows.length > 0 &&
    rows.every(
      (r) =>
        r &&
        complete(mode, r) &&
        outfits(r).every(
          (option) =>
            !survivesOverall(mode, option) &&
            (!option.optimistic || !survivesOverall(mode, option.optimistic)),
        ),
    )
  )
}

export function seasonEvidence(targets: SeasonTarget[], snapshots: SeasonSnapshot[], tier: number) {
  if (
    !targets.length ||
    snapshots.length !== targets.length ||
    targets.some((t, i) => t.mode !== targets[0].mode || snapshots[i]?.id !== t.id)
  )
    throw Error('赛期或节点不一致')
  const mode = targets[0].mode
  const current = snapshots.map((s) => ({
    ...s,
    rows: s.rows.map((rows, g) =>
      g !== tier
        ? []
        : rows.filter((r) => !r.pending).map((r) => ({ ...r, alternatives: outfits(r).slice(1) })),
    ),
  }))
  const protectedIds = new Set<string>()
  const groups = mode === 'king' ? [3] : [2, 3]
  for (const count of groups)
    for (const bias of ['steady', 'rush'] as const) {
      const plan = recommendSeason(targets.slice(0, count), current.slice(0, count), tier, bias)
      if (!plan?.summary?.wins) continue
      for (const pick of plan.picks) {
        protectedIds.add(pick.line.id)
        // 让出整支队再选一次，保护能解开角色与装备冲突的替补。
        const reserve = current.slice(0, count).map((snapshot) => ({
          ...snapshot,
          rows: snapshot.rows.map((rows) => rows.filter((r) => r.id !== pick.line.id)),
        }))
        const alternate = recommendSeason(targets.slice(0, count), reserve, tier, bias)
        if (alternate?.summary?.wins)
          for (const patch of alternate.picks) protectedIds.add(patch.line.id)
      }
    }
  const nodes = snapshots.map(
    (s) => new Map(s.rows[tier].map((r) => [r.id, { ...r, samples: r.samples ?? s.samples }])),
  )
  return (id: string) => {
    const rows = nodes.map((node) => node.get(id))
    const result = seasonVerdict(targets, rows, protectedIds.has(id))
    return { targets, rows, result, severe: result.result === 'miss' && severe(mode, rows) }
  }
}

export type LifeMap = Map<string, LifeEntry>
export function applyEntry(byKey: LifeMap, entry: LifeEntry) {
  const { id, tier, mode } = entry
  byKey.set(lifeKey(id, tier, mode), entry)
  if (!isRetired(entry) || entry.pause?.inheritedFrom !== undefined) return
  const last = entry.pause?.last ?? entry.history.at(-1)!
  for (const lower of descendingTiers.slice(descendingTiers.indexOf(tier) + 1)) {
    const key = lifeKey(id, lower, mode)
    const prior = byKey.get(key) ?? { id, tier: lower, mode, history: [] }
    if (isRetired(prior) && !entry.pause?.comprehensive) continue
    byKey.set(key, {
      ...prior,
      preview: undefined,
      review: undefined,
      pause: { last, inheritedFrom: tier, comprehensive: entry.pause?.comprehensive },
    })
  }
}

export function settleSeason(
  entries: LifeEntry[],
  roster: Lineup[],
  targets: SeasonTarget[],
  snapshots: SeasonSnapshot[],
) {
  const byKey = new Map(entries.map((e) => [lifeKey(e.id, e.tier, e.mode), e]))
  for (const tier of descendingTiers) {
    const evidence = seasonEvidence(targets, snapshots, tier)
    const mode = targets[0].mode
    for (const { id } of roster) {
      const entry = byKey.get(lifeKey(id, tier, mode)) ?? { id, tier, mode, history: [] }
      if (!isRetired(entry)) applyEntry(byKey, recordSeason(entry, evidence(id).result))
      else applyEntry(byKey, entry)
    }
  }
  return [...byKey.values()]
}
export function reviewQueue(
  entries: LifeEntry[],
  roster: Lineup[],
  cursor: number,
  limit: number,
  heroes: string[] = [],
) {
  const waiting = entries.filter(isRetired)
  const priority = waiting.filter((e) =>
    roster.some((l) => l.id === e.id && l.team.some((id) => heroes.includes(id))),
  )
  const rest = waiting.filter((e) => !priority.includes(e))
  const start = cursor % Math.max(1, rest.length)
  const lead = cursor % Math.max(1, priority.length)
  const boosted = [...priority.slice(lead), ...priority.slice(0, lead)]
  const rotate = [...rest.slice(start), ...rest.slice(0, start)]
  // 复查限额大于一支时，给无版本提示的退役队留下轮转机会。
  const maxPriority = rotate.length && limit > 1 ? limit - 1 : limit
  return [...boosted.slice(0, maxPriority), ...rotate, ...boosted.slice(maxPriority)].slice(0, limit)
}
