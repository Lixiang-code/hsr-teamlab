import { conePlans1 } from './conePlans1'
import { conePlans23 } from './conePlans23'
import { conePlans4 } from './conePlans4'
import { shardCones, type ConePlan } from './coneTypes'
import { roleFor } from './relicPlans'
import type { Member } from './model'
import type { BudgetGrade, Grade } from './relicTypes'

const defaults: Record<string, ConePlan> = { ...conePlans1, ...conePlans23, ...conePlans4 }
export function conesFor(id: string, key?: string) {
  return roleFor(id, key).cones ?? defaults[id]
}
export const conePlans: Record<string, ConePlan> = Object.fromEntries(
  Object.keys(defaults).map((id) => [id, conesFor(id)]),
)
export const tiers = ['low', 'mid', 'high'] as const
export const tierNames = { low: '低配', mid: '中配', high: '高配' } as const

// 这是按获取成本约定的装备档位。三档光锥和五档养成预算分别维护。
export function recommendedCone(id: string, grade: Grade, key?: string) {
  const p = conesFor(id, key)
  if (!p) throw Error('此形态没有光锥推荐 ' + id)
  const tier = grade === '低' ? 'low' : grade === '中' ? 'mid' : 'high'
  const cone = p[tier]
  const rank = grade === '高' || (grade === '中' && shardCones.has(cone)) ? 1 : 5
  return { cone, rank, tier } as const
}
export function withGradeCone(m: Member, grade: BudgetGrade, keep = false): Member {
  if (grade === '自定义' || keep || m.conePinned) return m
  const { cone, rank } = recommendedCone(m.id, grade, m.relicRole)
  return { ...m, cone, rank }
}
