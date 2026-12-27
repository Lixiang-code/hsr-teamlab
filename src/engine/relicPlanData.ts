// 原始定位保证顺序和默认项稳定。属性分支只指向同一角色已经声明的方案。
import { rolePlans1 } from './rolePlans1'
import { rolePlans23 } from './rolePlans23'
import { rolePlans4 } from './rolePlans4'
import { attributePlan } from './attributePlans'
import { attributePlans1 } from './attributePlans1'
import { attributePlans2 } from './attributePlans2'
import { attributePlans3 } from './attributePlans3'
import { attributePlans4 } from './attributePlans4'
import type { BudgetGrade, RolePlan } from './relicTypes'

export const baseRoles: Record<string, RolePlan[]> = { ...rolePlans1, ...rolePlans23, ...rolePlans4 }
export const planCatalog = { ...baseRoles }
for (const batch of [attributePlans1, attributePlans2, attributePlans3, attributePlans4]) {
  for (const [id, additions] of Object.entries(batch)) {
    const plans = [...planCatalog[id]]
    for (const change of additions) {
      const parent = plans.find((p) => p.key === (change.from ?? 'main'))
      if (!parent || plans.some((p) => p.key === change.key))
        throw new Error('请检查配装参照与方案键 ' + id + ' / ' + change.key)
      plans.push(attributePlan(parent, change))
    }
    planCatalog[id] = plans
  }
}

function override(plan: RolePlan, grade: BudgetGrade) {
  if (grade === '自定义') return
  if (grade === '作弊' && !plan.byGrade?.['作弊']) return plan.byGrade?.['极高']
  return plan.byGrade?.[grade]
}
export function gradedPlan(plan: RolePlan, grade: BudgetGrade): RolePlan {
  const specific = override(plan, grade)
  return specific ? { ...plan, ...specific } : plan
}
export function gradeAddress(id: string, plan: RolePlan, grade: BudgetGrade) {
  return id + (plan.key === 'main' ? '' : '@' + plan.key) + (override(plan, grade) ? '/' + grade : '')
}
