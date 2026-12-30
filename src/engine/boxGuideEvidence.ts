import { sameOutfit } from './benchKits'
import type { Lineup } from './lineups'
import { version } from './model'
import { meets, retained } from './seasonLife'
import { seasonOrder, type SeasonRow, type SeasonSnapshot, type SeasonTrial } from './seasonRanking'
import type { SeasonTarget } from './seasonTargets'
import { depth, ready, urgency } from './tacticDepth'
import { benchSamples, boardTiers } from './teamBench'

export type GuideEvidence = {
  depth?: number
  optimisticBelow?: boolean
  optimisticPass?: boolean
}

// 单路过线只用于选择复测对象。整套是否达标仍由同号多队成绩决定。
export function trialStatus(target: SeasonTarget, [score, bestTurn, bestAV]: SeasonTrial) {
  const row = { score, bestTurn, bestAV, sample: 0, damage300: 0 }
  if (meets(target, row)) return 'pass'
  if (target.mode === 'pf')
    return score != null && score >= 0.9 * (target.goal ?? 30000) ? 'near' : 'miss'
  if (target.mode === 'king')
    return bestAV != null && score != null && score >= Math.max(1, (target.goal ?? 3) - 1)
      ? 'near'
      : 'miss'
  return retained(target, row) ? 'near' : 'miss'
}

// 参考榜只传递正向信号。按星魂选中的那一行作本档，对比同节点、同四种形态的紧邻上档最佳行。
export function guideEvidence(target: SeasonTarget, data: SeasonSnapshot) {
  if (
    data.id !== target.id ||
    data.version !== version ||
    data.samples !== benchSamples ||
    (data.replay && !data.replay.complete)
  )
    return
  const best = new Map<string, SeasonRow>()
  const chosen = new Map<string, { tier: number; row: SeasonRow }>()
  const key = (line: Lineup, tier: number) => tier + '/' + [...line.team].sort().join('/')
  function collect(line: Lineup, tier: number, row: SeasonRow, selected: boolean) {
    if (selected) chosen.set(line.id, { tier, row })
    if (!ready(row)) return
    const k = key(line, tier)
    const old = best.get(k)
    if (!old || seasonOrder(target, row, old) < 0) best.set(k, row)
  }
  function get(line: Lineup): GuideEvidence | undefined {
    const ref = chosen.get(line.id)
    if (!ref || !ready(ref.row)) return
    const { tier, row } = ref
    const next = boardTiers[boardTiers.findIndex((t) => t === tier) + 1]
    const higher = next == null ? undefined : best.get(key(line, next))
    const hint: GuideEvidence = {}
    if (higher && depth(target, tier, row, higher) === 'deep') {
      const [miss, excess, margin] = urgency(target, tier, row, higher)
      // 未通关优先。计时关未通关时没有耗时差，改用上档的达线余量。
      const gap = excess || margin
      hint.depth = 1 + miss + gap / (1 + gap)
    }
    const other = row.optimistic
    if (
      other &&
      !other.pending &&
      !row.screened &&
      (row.tested ?? row.candidates) >= row.candidates &&
      other.samples === 1 &&
      other.optimisticSample === row.sample &&
      other.id === line.id &&
      other.choice === row.choice &&
      other.roles &&
      sameOutfit(line.team, row.roles, other.roles)
    ) {
      if (seasonOrder(target, other, row) > 0) hint.optimisticBelow = true
      if (!meets(target, row) && meets(target, other)) hint.optimisticPass = true
    }
    return hint.depth || hint.optimisticBelow || hint.optimisticPass ? hint : undefined
  }
  return { collect, get }
}
