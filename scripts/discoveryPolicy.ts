// 单关发现和正式排名共用同一成绩顺序。只冻结比较用的数字，不复制配装、战报或整个节点。
import { lineupById, type Lineup } from '../src/engine/lineups'
import type { Discovery } from '../src/engine/discoveries'
import type { ClassifiedDiscovery } from './discoveryAlternatives'
import { meets } from '../src/engine/seasonLife'
import {
  seasonOrder,
  type SeasonRow,
  type SeasonSnapshot,
  type StageRecord,
} from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { benchSamples } from '../src/engine/teamBench'
import { rosterKey } from './scoutGroups'

export const softLimit = 600
export function threshold(size: number) {
  return Math.min(800, Math.max(600, 700 + size - softLimit)) / 1000
}

export function rosterSize(lines: Lineup[], items: Discovery[]) {
  return new Set([...lines.map((l) => rosterKey(l.team)), ...items.map((d) => rosterKey(d.line.team))])
    .size
}

export function official(r: SeasonRow, samples: number) {
  return (
    !r.pending &&
    !r.screened &&
    r.optimisticSample == null &&
    (r.budgetPending || (r.tested ?? r.candidates) >= r.candidates) &&
    (!r.trials || r.trials.length === benchSamples) &&
    (r.samples ?? samples) === benchSamples
  )
}

export type Benchmark = Record<string, (StageRecord & { id: string })[][]>
export function freezeNode(history: SeasonSnapshot): Benchmark[string] {
  return history.rows.map((rows) =>
    rows
      .filter((r) => official(r, history.samples) && r.trials?.length === benchSamples)
      .map(({ id, score, bestAV, bestTurn, damage300, sample }) => ({
        id,
        score,
        bestAV,
        bestTurn,
        damage300,
        sample,
      })),
  )
}

// 两个集合都给平局半分。peerPoints 与 points 以半分为单位保存，避免四舍五入影响准入。
export type Comparison = { peers: number; peerPoints: number; total: number; points: number }
export type Evidence = Comparison & { size: number; keeping: boolean }
export type Finding = ClassifiedDiscovery & { competition?: Evidence }
export type Policy = { size: number; benchmark?: Benchmark; keeping?: boolean; comparison?: Comparison }

export function compareField(
  line: Lineup,
  target: SeasonTarget,
  row: StageRecord,
  field: Benchmark[string][number],
): Comparison {
  let peers = 0,
    peerPoints = 0,
    total = 0,
    points = 0
  const key = rosterKey(line.team)
  for (const other of field) {
    const ref = lineupById.get(other.id)
    if (!ref || ref.id === line.id || key === rosterKey(ref.team)) continue
    const order = seasonOrder(target, row, other)
    const earned = order < 0 ? 2 : order === 0 ? 1 : 0
    total++
    points += earned
    if (ref.team[0] === line.team[0] || ref.team.filter((id) => line.team.includes(id)).length >= 2) {
      peers++
      peerPoints += earned
    }
  }
  return { peers, peerPoints, total, points }
}

export function percentile({ peers, peerPoints, total, points }: Comparison) {
  if (
    ![peers, peerPoints, total, points].every((x) => Number.isSafeInteger(x) && x >= 0) ||
    peers > total ||
    peerPoints > peers * 2 ||
    points < peerPoints ||
    points - peerPoints > (total - peers) * 2
  )
    throw Error('竞争力对照样本无效')
  return total ? (peerPoints * total + 10 * points) / (2 * total * (peers + 10)) : 0
}

export function rating(
  line: Lineup,
  target: SeasonTarget,
  tier: number,
  row: SeasonRow,
  history: SeasonSnapshot,
  policy: Policy,
) {
  if (!official(row, history.samples) || row.trials?.length !== benchSamples || !meets(target, row))
    return
  const hits = row.trials.filter(([score, bestTurn, bestAV], sample) =>
    meets(target, { score, bestTurn, bestAV, sample, damage300: 0 }),
  ).length
  const comparison =
    policy.comparison ??
    compareField(line, target, row, policy.benchmark?.[target.id]?.[tier] ?? freezeNode(history)[tier])
  const value = percentile(comparison)
  const keeping = !!policy.keeping
  const limit = threshold(policy.size) - (keeping ? 0.1 : 0)
  if (!comparison.total || value + 1e-12 < limit) return
  const competition: Evidence = { ...comparison, size: policy.size, keeping }
  return {
    competition,
    reason: '竞争力 · 综合百分位 ' + (100 * value).toFixed(1) + '% · 达标 ' + hits + '/' + benchSamples,
  }
}
