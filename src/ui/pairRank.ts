import type { PairCell, PairResult } from '../engine/analysis'

export type PairGoal = 'damage300' | 'turns' | 'stage' | 'order'

const distance = (cell: PairCell) => Math.abs(cell.ix) + Math.abs(cell.iy)

// 关卡的星数、击杀率等沿用引擎排序。其余目标使用已计算的同号样本，不再次推演。
export function preferredPair(result: PairResult, goal: PairGoal) {
  if (goal === 'stage') return result.best
  const { cells, current } = result
  if (!cells[current]) return -1
  if (goal === 'order' && cells.every((c) => c.orderRate === null)) return current
  const primary = (c: PairCell) =>
    goal === 'order' ? (c.orderRate ?? -1) : goal === 'turns' ? c.turnsX : c.damage300
  let best = current
  for (const [i, cell] of cells.entries()) {
    const prior = cells[best]
    const diff =
      primary(cell) - primary(prior) ||
      cell.damage300 - prior.damage300 ||
      distance(prior) - distance(cell)
    if (diff > 0) best = i
  }
  return best
}
