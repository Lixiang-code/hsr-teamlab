import type { SeasonRow } from './seasonRanking'
import type { SeasonTarget } from './seasonTargets'
import { benchSamples, boardTiers } from './teamBench'

// 深搜投入线独立于及格、退役与整队推荐线。只比较同节点的真实结果。
// 从顶到高、高到中、中到低。分数越高越好，实际行动值越小越好。
export const depthRules = {
  as: { line: [3800, 3700, 3600], gap: [150, 200, 250] },
  pf: { line: [40000, 38000, 36000], gap: [2500, 4000, 6000] },
  moc: { line: [150, 250, 350], gap: [100, 150, 200] },
  king: { line: [200, 300, 450], gap: [100, 150, 200] },
} as const
export function ready(r: SeasonRow) {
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
