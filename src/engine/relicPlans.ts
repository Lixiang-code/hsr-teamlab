import type { BudgetGrade, RolePlan } from './relicTypes'
import { baseRoles, gradeAddress, gradedPlan, planCatalog } from './relicPlanData'
import expected from './relicExpected.json'

// 制表使用完整资料目录，客户端只开放四档均有期望值的分支。
// 暴击率超上限时装备逻辑会尝试暴伤衣，因此也要有对应的备用表。
function available(id: string, plan: RolePlan) {
  if (!plan.variantOf) return true
  const has = (key: string) => Object.hasOwn(expected.lookup, key)
  for (const grade of ['低', '中', '高', '极高'] as const) {
    const key = gradeAddress(id, plan, grade)
    if (!has(key) || (gradedPlan(plan, grade).mains[0] === 'crit' && !has(key + ':cd'))) return false
  }
  return true
}

export { baseRoles }
export const rolePlans: Record<string, RolePlan[]> = Object.fromEntries(
  Object.entries(planCatalog).map(([id, plans]) => [id, plans.filter((p) => available(id, p))]),
)
// 未指定定位的旧输入继续按原始数值计算，只有请求重新装配才采用当前首选路线。
export function roleFor(id: string, key = 'main'): RolePlan {
  const plan = rolePlans[id]?.find((x) => x.key === key)
  if (!plan) throw new Error('角色没有这个配装方案 ' + id + ' / ' + key)
  return plan
}
export function planFor(id: string, key = 'main', grade: BudgetGrade = '中'): RolePlan {
  return gradedPlan(roleFor(id, key), grade)
}
export function planAddress(id: string, key = 'main', grade: BudgetGrade = '中') {
  return gradeAddress(id, roleFor(id, key), grade)
}
export const relicPlans: Record<string, RolePlan> = Object.fromEntries(
  Object.keys(rolePlans).map((id) => [id, planFor(id)]),
)
