import type { SeasonTarget } from '../engine/seasonTargets'
import type { StageRecord } from '../engine/seasonRanking'

type Result = {
  at: number
  target: SeasonTarget
  row: Pick<StageRecord, 'bestAV' | 'bestTurn' | 'score'>
}

// 跨玩法只比较自己的正式成绩或当前所看的乐观试算。混沌达标的 0 至 5 轮依次对应 6/6 至 1/6。
function fraction({ target, row }: Result) {
  if (target.mode === 'moc')
    return row.bestAV === null || row.bestTurn === null ? -1 : (6 - row.bestTurn) / 6
  return row.score === null || !target.maxScore ? -1 : row.score / target.maxScore
}

export const newestFirst = (a: Result, b: Result) => b.at - a.at
export function byAchievement(a: Result, b: Result) {
  return (
    fraction(b) - fraction(a) ||
    (a.row.bestAV ?? Infinity) - (b.row.bestAV ?? Infinity) ||
    newestFirst(a, b)
  )
}
