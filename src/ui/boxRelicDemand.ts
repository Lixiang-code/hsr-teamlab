import { character, type Member } from '../engine/model'
import { planFor } from '../engine/relicPlans'
import { mainKeyList, statNames, subKeys, type MainKey, type SubKey } from '../engine/relicTypes'
import type { SeasonTarget } from '../engine/seasonTargets'
import { gearFocus } from './gearFocus'

type Mode = SeasonTarget['mode']
export type Wear = { group: string; mode: Mode; member: Member }
type Use = {
  id: string
  role: string
  modes: Set<Mode>
  groups: Set<string>
  count: number
  partner?: string
  mains: { key: MainKey; label: string; slot: number }[]
  weights: Partial<Record<SubKey, number>>
}
export type Need = {
  slot: number
  main: MainKey
  label: string
  peak: number
  users: Use[]
  subs: SubKey[]
}
export type Demand = {
  id: string
  kind: 'cavern' | 'planar'
  modes: Set<Mode>
  heroes: string[]
  uses: Use[]
  peak: number
  needs: Need[]
}
export function attrName(key: MainKey | SubKey, element?: string) {
  if (key === 'bonus') return element + '属性增伤'
  return statNames[key] + (key.endsWith('Pct') ? '%' : '')
}
// 同组一起上场，不同组可以转交。同角色同需求多次出场只占一个名额。
function peak(uses: Use[], pieces: boolean) {
  const groups = new Map<string, Map<string, number>>()
  for (const use of uses)
    for (const group of use.groups) {
      const people = groups.get(group) ?? new Map<string, number>()
      people.set(use.id, pieces ? use.count : 1)
      groups.set(group, people)
    }
  return Math.max(
    0,
    ...Array.from(groups.values(), (people) => Array.from(people.values()).reduce((a, b) => a + b, 0)),
  )
}

// 用配装面板的副词条重点。剔除该件主属性后重新选重点，避免速度鞋推荐速度。
// 同一个角色即使在四个玩法出场也只为同一词条计一次。
export function focusSubs(users: Use[], main: MainKey) {
  const votes = new Map<SubKey, Map<string, number>>()
  for (const use of users) {
    const weights = { ...use.weights }
    if (main in weights) delete weights[main as SubKey]
    const focus = gearFocus({ weights, mains: [] }, true)
    for (const key of subKeys) {
      if (!focus.high.has(key)) continue
      const map = votes.get(key) ?? new Map<string, number>()
      map.set(use.id, Math.max(map.get(use.id) ?? 0, weights[key] ?? 0))
      votes.set(key, map)
    }
  }
  const sum = (map: Map<string, number>) => [...map.values()].reduce((a, b) => a + b, 0)
  return [...votes].sort(([, a], [, b]) => b.size - a.size || sum(b) - sum(a)).map(([key]) => key)
}

// 定位或其他部位不同，但本部位要留的词条相同，就合并为同一条。
export function wearerAdvice(need: Need) {
  const byRole = new Map<string, { user: Use; subs: SubKey[]; modes: Set<Mode> }>()
  for (const user of need.users) {
    const subs = focusSubs([user], need.main)
    const key = JSON.stringify([user.id, user.partner, subs])
    const advice = byRole.get(key) ?? { user, subs, modes: new Set<Mode>() }
    for (const mode of user.modes) advice.modes.add(mode)
    byRole.set(key, advice)
  }
  return [...byRole.values()]
}

export function relicDemand(worn: Wear[]): Demand[] {
  const all = new Map<string, Map<string, Use>>()
  for (const { member: m, mode, group } of worn) {
    const fit = m.relicFit
    if (!fit) continue
    const plan = planFor(m.id, m.relicRole, fit.profileGrade ?? fit.grade)
    const element = character(m.id).element
    const keys = mainKeyList(fit.mains)
    for (const id of new Set([m.set1, m.set2, m.planar])) {
      if (!id) continue
      const outer = id !== m.planar
      const partner = outer && m.set1 !== m.set2 ? (id === m.set1 ? m.set2 : m.set1) : undefined
      const mains = keys.flatMap((key, slot) =>
        (outer ? slot < 4 : slot >= 4) ? [{ key, slot, label: attrName(key, element) }] : [],
      )
      // 分开实际主属性不同的同名方案（含按持有光锥自动调整的暴伤衣）。
      const token = JSON.stringify([m.id, plan.key, partner, mains.map((x) => x.label)])
      const map = all.get(id) ?? new Map<string, Use>()
      const use: Use = map.get(token) ?? {
        id: m.id,
        role: plan.title,
        partner,
        count: outer && !partner ? 4 : 2,
        modes: new Set(),
        groups: new Set(),
        mains,
        weights: plan.weights,
      }
      use.groups.add(group)
      use.modes.add(mode)
      map.set(token, use)
      all.set(id, map)
    }
  }
  const sets: Demand[] = []
  for (const [id, map] of all) {
    const uses = [...map.values()].sort((a, b) => b.modes.size - a.modes.size || b.count - a.count)
    const bySlot = new Map<string, Need>()
    for (const user of uses)
      for (const { key, slot, label } of user.mains) {
        const token = slot + '/' + label
        const need: Need = bySlot.get(token) ?? { main: key, slot, label, users: [], peak: 0, subs: [] }
        need.users.push(user)
        bySlot.set(token, need)
      }
    for (const need of bySlot.values()) {
      // 2+2 的四个部位均可选，不把它们当作四个硬需求。
      need.peak = peak(
        need.users.filter((u) => !u.partner),
        false,
      )
      need.subs = focusSubs(need.users, need.main)
    }
    sets.push({
      id,
      kind: uses[0].mains[0].slot === 4 ? 'planar' : 'cavern',
      modes: new Set(uses.flatMap((u) => [...u.modes])),
      heroes: [...new Set(uses.map((u) => u.id))],
      peak: peak(uses, true),
      uses,
      needs: [...bySlot.values()].sort(
        (a, b) => a.slot - b.slot || b.peak - a.peak || b.users.length - a.users.length,
      ),
    })
  }
  return sets.sort(
    (a, b) =>
      b.modes.size - a.modes.size ||
      b.heroes.length - a.heroes.length ||
      b.peak - a.peak ||
      Number(a.id) - Number(b.id),
  )
}
