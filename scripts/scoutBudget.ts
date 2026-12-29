import type { Lineup } from '../src/engine/lineups'
import type { Outfit } from '../src/engine/benchKits'
import {
  budgetCap,
  outfitCost,
  outfitPaidCone,
  outfitRelicGrade,
  outfitStars,
} from '../src/engine/teamBudget'
import { benchGrades } from '../src/engine/teamBench'
import { planFor } from '../src/engine/relicPlans'

// 预算仍按整队档位计。预筛所读的主属性要与实装一致，例如双智识那刻夏升档后会换绳。
export function scoutPlan(id: string, tier: number, roles: Outfit) {
  return planFor(id, roles[id], outfitRelicGrade(id, benchGrades[tier], roles))
}

// 先区分购买方案。只换免费光锥、鞋、绳或生存部件不会产生新的购买方案。
export function investmentKey(line: Lineup, tier: number, roles: Outfit) {
  const grade = benchGrades[tier]
  return line.team
    .map((id) => outfitStars(id, grade, roles) + '/' + (outfitPaidCone(id, grade, roles) ?? ''))
    .join('|')
}

export function checkInvestment(line: Lineup, tier: number, roles: Outfit) {
  const grade = benchGrades[tier]
  const cap = budgetCap(grade)
  for (const k in roles)
    if (k.startsWith('#') || k.startsWith('!') || (grade === '高' && k.startsWith('@'))) {
      if (cap === undefined || !line.team.includes(k.slice(1)) || typeof roles[k] !== 'string')
        throw Error('队伍预算出现无效角色或档位 ' + k)
    }
  if (cap === undefined) return
  const cost = outfitCost(line.team, grade, roles)
  if (!Number.isSafeInteger(cost) || cost < 0 || cost > cap)
    throw Error(line.id + ' 配装超过整队预算 ' + cost + '/' + cap)
}

// 按目录优先级选择不同的整队分配。再为主输出保留星魂集中、专光、关键星魂搭专光的对照。
export function investmentPilots(line: Lineup, tier: number, all: Outfit[]) {
  const grade = benchGrades[tier]
  if (budgetCap(grade) === undefined) return [all[0]]
  const lead = line.team[0]
  const groups = new Map<string, Outfit>()
  for (const o of all) {
    checkInvestment(line, tier, o)
    const k = investmentKey(line, tier, o)
    if (!groups.has(k)) groups.set(k, o)
  }
  const list = [...groups.values()]
  if (grade === '高') {
    // 先覆盖所有可升六魂的队员。同一人有多种让金方式时只用第一套探路，
    // 再给主输出保留一套不同付费光锥分配，避免把预算花在大批相似的辅助降档上。
    const pilots = new Set([all[0]])
    const raised = (id: string, o: Outfit) =>
      outfitStars(id, grade, o) === 6 && outfitStars(id, grade, all[0]) < 6
    for (const id of line.team) {
      const pick = list.find((o) => raised(id, o))
      if (pick) pilots.add(pick)
    }
    const more = list.filter((o) => !pilots.has(o) && raised(lead, o))
    const first = list.find((o) => raised(lead, o))
    if (first && more.length) {
      const alternative = more.find((o) =>
        line.team.some((id) => outfitPaidCone(id, grade, o) !== outfitPaidCone(id, grade, first)),
      )
      pilots.add(alternative ?? more[0])
    }
    return [...pilots]
  }
  const chosen = new Set(list.slice(0, 4))
  const stars = (o: Outfit) => outfitStars(lead, grade, o)
  const ordered = [...list].sort((a, b) => stars(b) - stars(a))
  const add = (o?: Outfit) => {
    if (o) chosen.add(o)
  }
  add(ordered.find((o) => !o['!' + lead]))
  add(ordered.find((o) => o['!' + lead]))
  // 不同专光可能改变充能和起手，特别是饮月自身专光与艾莲光锥。
  const signatures = new Set<string>()
  for (const o of list) {
    const cone = o['!' + lead]
    const tag = stars(o) + '/' + cone
    if (cone && stars(o) > 0 && !signatures.has(tag)) {
      signatures.add(tag)
      add(o)
    }
  }
  add(
    list.find((o) =>
      line.team
        .slice(1)
        .some((id) => o['!' + id] || outfitStars(id, grade, o) > outfitStars(id, grade, all[0])),
    ),
  )
  return [...chosen]
}
