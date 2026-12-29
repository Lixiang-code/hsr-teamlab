import type { Member } from '../engine/model'
import { coneGold, exchangeLimited, isPaidCone } from '../engine/teamBudget'

// 获取途径和叠影分开。进入兑换池的限定光锥仍显示实际叠影，常驻与黑塔锥仍显示 +0。
export const displayRank = (cone: string, rank: number) =>
  isPaidCone(cone) || exchangeLimited(cone) ? rank : 0
export const coneSuffix = (id: string, rank: number) =>
  isPaidCone(id)
    ? ' · 付费'
    : exchangeLimited(id)
      ? coneGold(id, rank)
        ? ' · 兑换款计 ' + rank + ' 金'
        : ' · 兑换免金'
      : ''
export const gearCode = (stars: number, cone: string, rank: number) =>
  stars + '+' + displayRank(cone, rank)

export const memberCode = (m: Member) =>
  m.mode === 'panel' ? (m.eidolon ?? 0) + '魂' : gearCode(m.eidolon ?? 0, m.cone, m.rank)
