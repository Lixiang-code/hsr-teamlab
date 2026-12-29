import type { Member } from '../engine/model'
import { isPaidCone } from '../engine/teamBudget'

// “+”后只计付费五星光锥。商店等免费光锥的实际叠影仍单列在光锥名称旁。
export const gearCode = (stars: number, cone: string, rank: number) =>
  stars + '+' + (isPaidCone(cone) ? rank : 0)

export const memberCode = (m: Member) =>
  m.mode === 'panel' ? (m.eidolon ?? 0) + '魂' : gearCode(m.eidolon ?? 0, m.cone, m.rank)
