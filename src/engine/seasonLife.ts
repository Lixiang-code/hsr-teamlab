import type { SeasonRow, SeasonSnapshot, StageRecord } from './seasonRanking'
import { recommendSeason } from './seasonPlans'
import type { SeasonTarget } from './seasonTargets'
import { benchGrades, benchSamples } from './teamBench'
import type { Lineup } from './lineups'

type Mode = SeasonTarget['mode']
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
}
export type LifeSummary = (Pick<LifeEntry, 'id' | 'mode' | 'tier'> & {
  misses: number
  review?: boolean
  last: LifeRecord
  recent?: LifeRecord[]
})[]
export function lifeKey(id: string, tier: number, mode: Mode) {
  return [mode, tier, id].join('/')
}
export function misses(entry: LifeEntry) {
  let count = 0
  for (const event of [...entry.history].reverse()) {
    if (event.result !== 'miss') break
    count++
  }
  return count
}
export function summarizeLife(entries: LifeEntry[]): LifeSummary {
  return entries.flatMap((entry) => {
    const streak = misses(entry)
    const last = entry.history.at(-1)
    return streak >= 2 && last
      ? [
          {
            id: entry.id,
            tier: entry.tier,
            mode: entry.mode,
            misses: streak,
            last,
            recent: entry.history.slice(-3),
            review: entry.review,
          },
        ]
      : []
  })
}
export function recordSeason(entry: LifeEntry, event: LifeRecord): LifeEntry {
  if (entry.review && misses(entry) >= 3 && event.result === 'unknown')
    return { ...entry, review: undefined }
  const history = [...entry.history]
  const i = history.findIndex((r) => r.period === event.period)
  if (i < 0) history.push(event)
  else if (event.result !== 'unknown' || history[i].result === 'unknown') history[i] = event
  return { ...entry, history, review: event.result === 'unknown' && entry.review ? true : undefined }
}
export function meets(target: SeasonTarget, row: StageRecord) {
  if (target.mode === 'moc') return row.bestAV !== null && row.bestTurn !== null && row.bestTurn <= 5
  return (
    (target.mode === 'pf' || row.bestAV !== null) &&
    row.score !== null &&
    row.score >= (target.goal ?? 1)
  )
}
function value(target: SeasonTarget, row: SeasonRow) {
  return target.mode === 'moc' ? row.bestTurn : row.score
}
export function seasonVerdict(
  targets: SeasonTarget[],
  rows: (SeasonRow | undefined)[],
  protectedTeam: boolean,
): LifeRecord {
  const period = targets.map((t) => t.id).join('|')
  const ready = (r: SeasonRow | undefined): r is SeasonRow =>
    !!r &&
    !r.pending &&
    !r.screened &&
    r.tested === undefined &&
    (r.samples ?? benchSamples) >= benchSamples
  const index = targets.findIndex((t, i) => rows[i] && !rows[i].pending && meets(t, rows[i]!))
  if (index >= 0)
    return {
      period,
      result: 'pass',
      node: targets[index].id,
      best: value(targets[index], rows[index]!) ?? undefined,
    }
  if (protectedTeam) return { period, result: 'needed' }
  if (!targets.length || rows.length !== targets.length || !rows.every(ready))
    return { period, result: 'unknown' }
  const bestIndex = rows.reduce<number>((k, r, i) => {
    if (!r) return k
    const v = value(targets[i], r)
    const current = rows[k] && value(targets[k], rows[k]!)
    if (v == null) return k
    return current == null || (targets[i].mode === 'moc' ? v < current : v > current) ? i : k
  }, 0)
  return {
    period,
    result: 'miss',
    node: targets[bestIndex].id,
    best: value(targets[bestIndex], rows[bestIndex]!) ?? undefined,
  }
}

// 各模式按一整期结算。即使单关未达到平摊线，能帮助整队通关的阵容也会保留。
export function settleSeason(
  entries: LifeEntry[],
  roster: Lineup[],
  targets: SeasonTarget[],
  snapshots: SeasonSnapshot[],
) {
  if (
    !targets.length ||
    targets.some((t, i) => t.mode !== targets[0].mode || !snapshots[i] || snapshots[i].id !== t.id)
  )
    throw Error('赛期或节点不一致')
  const mode = targets[0].mode
  const current = snapshots.map((s) => ({
    ...s,
    rows: s.rows.map((rows) => rows.filter((r) => !r.pending)),
  }))
  const byKey = new Map(entries.map((e) => [lifeKey(e.id, e.tier, e.mode), e]))
  for (const [tier] of benchGrades.entries()) {
    const protectedIds = new Set<string>()
    const groups = mode === 'king' ? [3] : [2, 3]
    for (const count of groups)
      for (const bias of ['steady', 'rush'] as const) {
        const plan = recommendSeason(targets.slice(0, count), current.slice(0, count), tier, bias)
        if (!plan?.summary?.wins) continue
        for (const pick of plan.picks) {
          protectedIds.add(pick.line.id)
          // 让出整支队再选一次。替补即便单关不达平摊线，也可能是唯一能解开角色与装备冲突的选择。
          const reserve = current
            .slice(0, count)
            .map((snapshot) => ({
              ...snapshot,
              rows: snapshot.rows.map((rows, g) =>
                g === tier ? rows.filter((r) => r.id !== pick.line.id) : rows,
              ),
            }))
          const alternate = recommendSeason(targets.slice(0, count), reserve, tier, bias)
          if (alternate?.summary?.wins)
            for (const patch of alternate.picks) protectedIds.add(patch.line.id)
        }
      }
    const nodes = snapshots.map(
      (s) => new Map(s.rows[tier]?.map((r) => [r.id, { ...r, samples: r.samples ?? s.samples }])),
    )
    for (const { id } of roster) {
      const key = lifeKey(id, tier, mode)
      const entry = byKey.get(key) ?? { id, tier, mode, history: [] }
      if (misses(entry) >= 3 && !entry.review) continue
      const result = seasonVerdict(
        targets,
        nodes.map((node) => node.get(id)),
        protectedIds.has(id),
      )
      byKey.set(key, recordSeason(entry, result))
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
  const waiting = entries.filter((e) => misses(e) >= 3 && !e.review)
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
