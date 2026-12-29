import { seasonStamp } from '../engine/benchWinners'
import { seasonTargets, outgoingTargets, type SeasonTarget } from '../engine/seasonTargets'
import { getStage, modes } from '../engine/stages'
import guide from './seasonGuide.json'

// 仲裁随版本开放。按期号登记国服更新日，骑士、王棋和绝境共享本期日期。
// https://hsr.hoyoverse.com/zh-cn/news/168353
const arbitration: Record<number, string> = { 12: '2026-12-23' }
function openedOn(t: SeasonTarget) {
  if (t.mode === 'king') return arbitration[getStage(t.id)?.peak?.period ?? -1] ?? ''
  const id = t.id.split('-')[1]
  return guide[t.mode].find((row) => row.id === id)?.dates.slice(0, 10) ?? ''
}

// 只对玩法入口排序。成绩数组、链接中的模式编号、每期内部节点顺序保持原义。
export function orderSeasons(targets: SeasonTarget[]) {
  return modes
    .flatMap((mode, index) => {
      const first = targets.find((t) => t.mode === mode)
      return first ? [{ mode, index, first, date: openedOn(first) }] : []
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.index - b.index)
}
const current = orderSeasons(seasonTargets)
const previous = orderSeasons(outgoingTargets)
// 使用已发布的赛期。跨期时，两套快照的最新玩法可能不同。
const prior = outgoingTargets.filter((t) => !seasonTargets.some((n) => n.id === t.id))
export const activeList = () => (prior.some((t) => seasonStamp(t.id)) ? outgoingTargets : seasonTargets)
export const activeSeasons = () => (activeList() === outgoingTargets ? previous : current)
