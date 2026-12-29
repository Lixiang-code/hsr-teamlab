import { coneLoadout, singleCopy } from './coneAllocation'
import { recommendedCone } from './conePlans'
import { budgetCap } from './teamBudget'
import { benchGrades } from './teamBench'
import type { Lineup } from './lineups'
import { outfitCones, type Outfit } from './benchKits'

type Wear = { id: string; cone: string; rank: number }
type Stock = { members: Wear[]; limited: string[] }

// 随阵容对象释放缓存。跨模式复用相同档位下的静态分配，不构造关卡、遗器或战斗对象。
const usage = new WeakMap<Lineup, Map<string, Stock>>()
function loadout(line: Lineup, tier: number, roles: Outfit) {
  let memo = usage.get(line)
  if (!memo) usage.set(line, (memo = new Map()))
  const key = tier + '/' + JSON.stringify(roles)
  const known = memo.get(key)
  if (known) return known
  const grade = benchGrades[tier]
  const slots = line.team.map((id) => {
    const paid = budgetCap(grade) !== undefined ? roles['!' + id] : undefined
    const { cone, rank } = paid ? { cone: paid, rank: 1 } : recommendedCone(id, grade, roles[id])
    return { id, cone, rank, mode: 'gear' as const, buildGrade: grade, relicRole: roles[id] }
  })
  const members = coneLoadout(slots, outfitCones(roles))
  const stock = {
    members,
    limited: members
      .map((m) => m.cone)
      .filter(singleCopy)
      .sort(),
  }
  memo.set(key, stock)
  return stock
}
export function teamCones(line: Lineup, tier: number, roles: Outfit): Wear[] {
  return loadout(line, tier, roles).members
}
export function limitedCones(line: Lineup, tier: number, roles: Outfit): string[] {
  return loadout(line, tier, roles).limited
}
