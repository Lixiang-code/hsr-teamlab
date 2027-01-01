import type { FarmPlan } from '../engine/boxPlan'
import type { FarmGroup } from './useBoxFarm'
import { character, type Member } from '../engine/model'
import { planFor } from '../engine/relicPlans'
import { mainKeyList, statNames, subKeys, type MainKey, type SubKey } from '../engine/relicTypes'
import type { SeasonTarget } from '../engine/seasonTargets'
import { gearFocus } from './gearFocus'
import { sharePieces } from './boxRelicSharing'

type Mode = SeasonTarget['mode']
export type Wear = { group: string; mode: Mode; member: Member }
type Use = {
  id: string
  role: string
  modes: Set<Mode>
  groups: Set<string>
  count: number
  partner?: string
  picked?: number[]
  mains: { key: MainKey; label: string; slot: number }[]
  weights: Partial<Record<SubKey, number>>
}
type SlotUsers = {
  slot: number
  main: MainKey
  label: string
  users: Use[]
}
export type Need = SlotUsers &
  ReturnType<typeof sharePieces> & {
    peak: number
    subs: SubKey[]
  }
export type Demand = {
  id: string
  kind: 'cavern' | 'planar'
  modes: Set<Mode>
  heroes: string[]
  uses: Use[]
  peak: number
  minimum: number
  recommended: number
  independent: number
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

// 混搭的两套必须选互补的部位。优先利用已安排的件数，再减少各自配装的件数。
function arrangePairs(all: Map<string, Map<string, Use>>, pairs: Map<Use, Use>) {
  if (!pairs.size) return
  const placed = new Map<string, Use[]>()
  const key = (set: string, user: Use, slot: number) => [set, slot, user.mains[slot].label].join('/')
  function place(set: string, user: Use, slot: number) {
    const token = key(set, user, slot)
    placed.set(token, [...(placed.get(token) ?? []), user])
  }
  for (const [set, uses] of all)
    for (const user of uses.values())
      if (!user.partner && user.count === 4) for (const { slot } of user.mains) place(set, user, slot)

  function cost(set: string, user: Use, slot: number) {
    const prev = placed.get(key(set, user, slot)) ?? []
    const next = [...prev, user]
    const main = user.mains[slot].key
    const extra = peak(next, false) - peak(prev, false)
    // 同等主属性件数下优先复用副属性相近的部位，再考虑不借用时的总量。
    const separate = sharing(next, main).pieces.length - sharing(prev, main).pieces.length
    return extra * 25 + separate * 5 + Number(!prev.some((u) => u.id === user.id))
  }
  for (const [a, b] of [...pairs].sort(([x], [y]) => y.groups.size - x.groups.size)) {
    const aId = b.partner!,
      bId = a.partner!
    // 每个部位独立计数，取相对另一个套装增量最小的两个部位即可。
    const delta = [0, 1, 2, 3].map((slot) => cost(aId, a, slot) - cost(bId, b, slot))
    const order = [0, 1, 2, 3].sort((i, j) => delta[i] - delta[j])
    a.picked = order.slice(0, 2)
    b.picked = order.slice(2)
    for (const slot of a.picked) place(aId, a, slot)
    for (const slot of b.picked) place(bId, b, slot)
  }
}

const selected = (user: Use, slot: number) => !user.partner || !!user.picked?.includes(slot)

function sharing(users: Use[], main: MainKey) {
  return sharePieces(
    users.map((u) => ({
      id: u.id,
      groups: u.groups,
      subs: focusSubs([u], main),
    })),
  )
}

function planNeed(row: SlotUsers): Need {
  const users = row.users.filter((u) => selected(u, row.slot))
  return {
    ...row,
    // 固定需求不含混搭。最低保留量按上面分配的那一套混搭方案统计。
    peak: peak(
      row.users.filter((u) => !u.partner),
      false,
    ),
    subs: focusSubs(users.length ? users : row.users, row.main),
    ...sharing(users, row.main),
  }
}

// 定位或其他部位不同，但本部位要留的词条相同，就合并为同一条。
export function wearerAdvice(need: Need) {
  const byRole = new Map<string, { user: Use; subs: SubKey[]; groups: Set<string>; picked: boolean }>()
  for (const user of need.users) {
    const subs = focusSubs([user], need.main)
    const picked = selected(user, need.slot)
    const key = JSON.stringify([user.id, user.partner, subs, picked])
    const advice = byRole.get(key) ?? { user, subs, groups: new Set<string>(), picked }
    for (const group of user.groups) advice.groups.add(group)
    byRole.set(key, advice)
  }
  return [...byRole.values()]
}

export function relicDemand(worn: Wear[]): Demand[] {
  const all = new Map<string, Map<string, Use>>()
  const pairs = new Map<Use, Use>()
  for (const { member: m, mode, group } of worn) {
    const fit = m.relicFit
    if (!fit) continue
    const plan = planFor(m.id, m.relicRole, fit.profileGrade ?? fit.grade)
    const element = character(m.id).element
    const keys = mainKeyList(fit.mains)
    let first: Use | undefined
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
      if (partner) {
        if (!first) first = use
        else if (id < partner) pairs.set(use, first)
        else pairs.set(first, use)
      }
      map.set(token, use)
      all.set(id, map)
    }
  }
  arrangePairs(all, pairs)
  const sets: Demand[] = []
  for (const [id, map] of all) {
    const uses = [...map.values()].sort((a, b) => b.modes.size - a.modes.size || b.count - a.count)
    const bySlot = new Map<string, SlotUsers>()
    for (const user of uses)
      for (const { key, slot, label } of user.mains) {
        const token = slot + '/' + label
        const need: SlotUsers = bySlot.get(token) ?? { main: key, slot, label, users: [] }
        need.users.push(user)
        bySlot.set(token, need)
      }
    const needs = [...bySlot.values()].map(planNeed)
    sets.push({
      id,
      kind: uses[0].mains[0].slot === 4 ? 'planar' : 'cavern',
      modes: new Set(uses.flatMap((u) => [...u.modes])),
      heroes: [...new Set(uses.map((u) => u.id))],
      peak: peak(uses, true),
      uses,
      minimum: needs.reduce((n, r) => n + r.minimum, 0),
      recommended: needs.reduce((n, r) => n + r.pieces.length, 0),
      independent: needs.reduce((n, r) => n + r.independent, 0),
      needs: needs.sort(
        (a, b) =>
          a.slot - b.slot || b.pieces.length - a.pieces.length || b.users.length - a.users.length,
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

// 在安排混搭和计算共用之前筛选，避免未选队友影响件数和词条排序。
export function planDemand(
  sources: { group: FarmGroup; plan: Pick<FarmPlan, 'rows'> }[],
  selected?: ReadonlySet<string>,
) {
  const worn: Wear[] = []
  for (const { group, plan } of sources)
    for (const row of plan.rows)
      for (const member of row.config.team)
        if (!selected || selected.has(member.id))
          worn.push({ member, group: group.id, mode: group.nodes[0].mode })
  return relicDemand(worn)
}
