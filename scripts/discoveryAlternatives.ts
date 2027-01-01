// 发现的展示和后续探索共用这一层。它不改变正式准入、选队、配装或退役判定。
import type { Discovery } from '../src/engine/discoveries'
import { starGroup } from '../src/engine/gradeStars'
import { lineupById, type Lineup } from '../src/engine/lineups'
import { identity } from '../src/engine/model'
import { meets } from '../src/engine/seasonLife'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { limitedCones } from '../src/engine/stock'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { outfitCost } from '../src/engine/teamBudget'
import { official } from './discoveryPolicy'

type Peer = { line: Lineup; row: SeasonRow }
type Comparison = Pick<SeasonRow, 'id' | 'score' | 'bestTurn' | 'bestAV' | 'clear'> & {
  shared: 2 | 3
  hits: number
}
export type Alternative = {
  reason: 'rank' | 'overlap' | 'peer'
  ahead: number
  total: number
  comparison?: Comparison
}
export type ClassifiedDiscovery = Discovery & { alternative?: Alternative | null }
export const featured = (d: ClassifiedDiscovery) => !d.alternative

// 共用成员按具体形态匹配，比较空出的角色时才合并身份。热门让位只保护接近的成绩。
function freesPopular(target: SeasonTarget, front: Peer[], team: Peer, other: Peer) {
  const use = new Map<string, number>()
  for (const p of front) for (const id of p.line.team.map(identity)) use.set(id, (use.get(id) ?? 0) + 1)
  const demand = (a: string[], b: string[]) =>
    Math.max(0, ...a.filter((id) => !b.includes(id)).map((id) => use.get(id) ?? 0))
  const occupied = team.line.team.map(identity)
  const previous = other.line.team.map(identity)
  const freed = demand(previous, occupied)
  if (freed < Math.max(2, Math.ceil(front.length / 4)) || freed <= demand(occupied, previous))
    return false
  const a = team.row,
    b = other.row
  if (target.mode === 'pf' || target.mode === 'as')
    return b.score! - a.score! <= (target.mode === 'pf' ? 1000 : 80)
  return (
    (target.mode === 'moc' ? b.bestTurn === a.bestTurn : b.score === a.score) &&
    b.bestAV !== null &&
    a.bestAV !== null &&
    a.bestAV - b.bestAV <= Math.max(10, b.bestAV * 0.1)
  )
}

// 同关同档只读正式快照，不把别的临时发现、未结算配装或乐观试算当作淘汰依据。
export function alternativeFor(
  target: SeasonTarget,
  history: SeasonSnapshot,
  team: Pick<Discovery, 'line' | 'tier' | 'row' | 'reference'>,
): Alternative | undefined {
  const { line, tier, row } = team
  const complete = (r: SeasonRow) =>
    !r.budgetPending && official(r, history.samples) && r.trials?.length === benchSamples
  if (history.id !== target.id || history.samples !== benchSamples || !complete(row)) return
  // 部分旧批次的仲裁只按行动值比较。三颗星的节点先比星数，不能让低星速通淘汰高星。
  const order = (a: SeasonRow, b: SeasonRow) =>
    (target.mode === 'king' && target.maxScore === 3 ? (b.score ?? 0) - (a.score ?? 0) : 0) ||
    seasonOrder(target, a, b)
  const pool = history.rows[tier]
    .flatMap((r) => {
      if (r.id === line.id || !complete(r) || !meets(target, r)) return []
      const other = lineupById.get(r.id)
      return other ? [{ line: other, row: r }] : []
    })
    .sort((a, b) => order(a.row, b.row) || a.line.id.localeCompare(b.line.id))
  const passed = (r: SeasonRow) =>
    r.trials!.filter(([score, bestTurn, bestAV], sample) =>
      meets(target, { score, bestTurn, bestAV, sample, damage300: 0 }),
    ).length
  const total = pool.length
  const ahead = pool.filter((p) => order(p.row, row) < 0).length
  const rank = { ahead, total }
  if (!total) return
  const price = (p: Peer) => outfitCost(p.line.team, benchGrades[tier], p.row.roles)
  const limited = (p: Peer) => p.line.team.filter((id) => starGroup(id) === '其他限定五星').length
  const gold = price(team)
  const cones = limitedCones(line, tier, row.roles)
  const rare = limited(team)
  const competitive = (p: Peer) => {
    return (
      Number.isFinite(gold) &&
      price(p) <= gold &&
      limited(p) <= rare &&
      limitedCones(p.line, tier, p.row.roles).every((id) => cones.includes(id)) &&
      !freesPopular(target, pool.slice(0, 20), team, p)
    )
  }
  function compare({ row: r }: Peer, shared: 2 | 3): Comparison {
    const { id, score, bestTurn, bestAV, clear } = r
    return { id, score, bestTurn, bestAV, clear, hits: passed(r), shared }
  }
  // 并列成绩共享名次。分母为其余达标代表队数，分界向上取整，至少保护第一名。
  const outside = ahead * 4 >= total
  const original = team.reference && lineupById.get(team.reference.id)
  let near: Comparison | undefined
  let pair: Comparison | undefined
  for (const p of pool) {
    if (order(p.row, row) > 0) break
    const shared = p.line.team.filter((id) => line.team.includes(id)).length
    if (shared === 3) {
      near ??= compare(p, 3)
      if (competitive(p)) return { ...rank, reason: 'overlap', comparison: compare(p, 3) }
    }
    // 两人重合只为已落在前四分之一之外的队提供参照，不能据此降级。
    if (
      outside &&
      !pair &&
      shared === 2 &&
      order(p.row, row) < 0 &&
      p.line.team.filter((id) => line.team.includes(id)).every((id) => original?.team.includes(id)) &&
      competitive(p)
    )
      pair = compare(p, 2)
  }
  if (outside) {
    const comparison = near ?? pair
    return comparison ? { ...rank, reason: 'rank', comparison } : { ...rank, reason: 'rank' }
  }
  if (near && ahead * 10 >= total) return { ...rank, reason: 'peer', comparison: near }
}
