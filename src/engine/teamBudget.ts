import type { Outfit } from './benchKits'
import { midConeChoices } from './coneAllocation'
import { conesFor, recommendedCone } from './conePlans'
import { shardCones, singleCopy } from './coneTypes'
import { goldRules } from './goldRules'
import { goldSignatures } from './goldSignatures'
import { gradeStars, standardIds, starGroup } from './gradeStars'
import type { Lineup } from './lineups'
import { character, cones } from './model'
import { profiles } from './profiles'
import type { Grade } from './relicTypes'

export function budgetCap(grade: Grade): number | undefined {
  return grade === '低' ? 4 : grade === '中' ? 8 : grade === '高' ? 16 : undefined
}

// 费用包含本体。开拓者、四星和常驻沿用固定星魂，相邀或兑换限定只免本体的一金。
function baseCost(id: string) {
  const group = starGroup(id)
  if (group === '其他限定五星') return 1
  if (group === '相邀或兑换限定') return 0
}

function validLevel(grade: Grade, key: string) {
  return /^[012]$/.test(key) || (grade === '高' && key === '6')
}

export function outfitStars(id: string, grade: Grade, roles: Outfit = {}): number {
  const old = gradeStars(id, grade)
  const key = roles['#' + id]
  if (key === undefined || budgetCap(grade) === undefined || baseCost(id) === undefined) return old
  if (!validLevel(grade, key))
    throw Error(grade === '高' ? '高配限定角色只比较 0、1、2、6 魂' : '低中配限定角色只比较 0 至 2 魂')
  return Number(key)
}

// 榜单生成和手动修改保护共用升档口径。参数只传自动分配的星魂与光锥。
export function fundedRelicGrade(id: string, grade: Grade, stars?: number, cone?: string): Grade {
  if (budgetCap(grade) === undefined) return grade
  const raised = stars !== undefined && stars > gradeStars(id, grade)
  if (grade === '高') return raised && stars === 6 ? '极高' : grade
  if (raised || (cone && isPaidCone(cone))) return grade === '低' ? '中' : '高'
  return grade
}

export function outfitRelicGrade(id: string, grade: Grade, roles?: Outfit): Grade {
  if (!roles) return grade
  const stars = roles['#' + id] === undefined ? undefined : outfitStars(id, grade, roles)
  return fundedRelicGrade(id, grade, stars, roles['!' + id])
}

// 常驻兑换和聚灵铸星都在 shardCones。图鉴仅在调用时读取，避免模块初始化循环。
const paidTypes = new Map<string, boolean>()
export function isPaidCone(coneId: string): boolean {
  const known = paidTypes.get(coneId)
  if (known !== undefined) return known
  const item = cones.find((c) => c.id === coneId)
  if (!item) return false
  const paid = item.rarity === 5 && !singleCopy(coneId) && !shardCones.has(coneId)
  paidTypes.set(coneId, paid)
  return paid
}

// 兑换只减免叠影 1 的整件限定光锥。升至 2～5 时按完整叠影数收费。
const standardCones = new Set(standardIds.map((id) => goldSignatures[id]))
export const exchangeLimited = (id: string) => shardCones.has(id) && !standardCones.has(id)
export function coneGold(id: string, rank: number) {
  return isPaidCone(id) || (rank > 1 && exchangeLimited(id)) ? rank : 0
}

// 高配原始光锥隐含在定位中。仅显式换成免费的 @ 备选后才退回该金。
export function outfitPaidCone(id: string, grade: Grade, roles: Outfit = {}): string | undefined {
  if (roles['@' + id] !== undefined) return
  const cone = roles['!' + id] ?? (grade === '高' ? conesFor(id, roles[id]).high : undefined)
  if (cone && isPaidCone(cone)) return cone
}

// 只按跃迁归属和命途筛选。中配兑换锥只走档内选项，低配仍然只能免费使用原四星池。
const paidCache = new Map<string, string[]>()
export function paidCones(id: string, grade: Grade, role?: string) {
  if (budgetCap(grade) === undefined) return []
  const key = [id, grade, role].join('/')
  const hit = paidCache.get(key)
  if (hit) return hit
  const high = conesFor(id, role).high
  // 高配只让金，不另购光锥。支持显式记录原本穿戴的同一件。
  if (grade === '高') {
    const original = isPaidCone(high) ? [high] : []
    paidCache.set(key, original)
    return original
  }
  const choices = [...new Set([goldSignatures[id], high])].filter((cone) => {
    if (!cone || !isPaidCone(cone)) return false
    const owner = Object.keys(goldSignatures).find((k) => goldSignatures[k] === cone)
    if (!owner || standardIds.includes(owner)) return false
    const weapon = cones.find((c) => c.id === cone)
    return weapon?.rarity === 5 && weapon.path === character(id).path
  })
  paidCache.set(key, choices)
  return choices
}

// 超预算仍返回实际费用，非法配装返回 Infinity，便于候选层统一过滤。
export function outfitCost(ids: string[], grade: Grade, roles: Outfit = {}): number {
  if (budgetCap(grade) === undefined)
    return ids.reduce((sum, id) => {
      const price = baseCost(id)
      const { cone, rank } = recommendedCone(id, grade, roles[id])
      return sum + (price == null ? 0 : price + gradeStars(id, grade)) + coneGold(cone, rank)
    }, 0)
  let value = 0
  let singles: Set<string> | undefined
  for (const id of ids) {
    const price = baseCost(id)
    const star = roles['#' + id]
    const paid = roles['!' + id],
      free = roles['@' + id]
    if (
      star !== undefined &&
      (price === undefined ? star !== String(gradeStars(id, grade)) : !validLevel(grade, star))
    )
      return Infinity
    if (price !== undefined) value += price + outfitStars(id, grade, roles)
    if (grade === '高') {
      const high = conesFor(id, roles[id]).high
      if (paid !== undefined && (free !== undefined || paid !== high || !isPaidCone(paid)))
        return Infinity
      if (
        free !== undefined &&
        (isPaidCone(free) || !midConeChoices({ id, relicRole: roles[id] }).includes(free))
      )
        return Infinity
      const cone = free ?? high
      if (singleCopy(cone)) {
        if (singles?.has(cone)) return Infinity
        singles ??= new Set()
        singles.add(cone)
      }
      value += coneGold(cone, 1)
    } else if (paid !== undefined) {
      if (free !== undefined || !paidCones(id, grade, roles[id]).includes(paid)) return Infinity
      value++
    } else if (free !== undefined) {
      const item = cones.find((c) => c.id === free)
      if (
        !item ||
        item.path !== character(id).path ||
        (item.rarity === 5 && !(grade === '中' && (singleCopy(free) || shardCones.has(free))))
      )
        return Infinity
    }
  }
  return value
}

const priority = new Set(['1213', '1506', '1510'])
type Option = { level: number; cone?: string; cost: number; weight: number }
type Plan = { weight: number; team: Option[] }
const cache = new WeakMap<Lineup, Map<Grade, Outfit[]>>()

function generate(line: Lineup, grade: Grade, cap: number): Outfit[] {
  const ids = line.team
  const old = ids.map((id) => gradeStars(id, grade))
  const price = ids.map(baseCost)
  const spare = cap - price.reduce<number>((n, v) => n + (v ?? 0), 0)
  if (spare === 0) return [{}]
  const slots = ids.map((id, i) => {
    const main = i === 0 || priority.has(id)
    const focus = main ? 12 : profiles[id].role === '生存' ? 0 : 6
    const rules = goldRules.filter(
      (r) =>
        r.id === id &&
        (!r.target || ids.includes(r.target)) &&
        (!r.allies?.length || r.allies.some((ally) => ids.includes(ally))),
    )
    const star = (n: number) => rules.some((r) => 'eidolon' in r.unlock && r.unlock.eidolon === n)
    const paid = paidCones(id, grade, line.roles?.[id])
    const high = conesFor(id, line.roles?.[id]).high
    const levels = price[i] === undefined ? [old[i]] : [0, 1, 2]
    const choices: Option[] = []
    for (const level of levels)
      for (const cone of [undefined, ...paid]) {
        const cost = (price[i] === undefined ? 0 : level) + Number(!!cone)
        if (cost > spare) continue
        // 这些分数只在固定一人节点后决定其余三人的预算优先顺序。最终胜负交给实战。
        let weight = 0
        if (price[i] !== undefined) {
          if (level >= 1) weight += 25 + focus + (star(1) ? 12 : 0)
          if (level >= 2) weight += 16 + focus + (star(2) ? 20 : 0) + (priority.has(id) ? 16 : 0)
        }
        if (cone)
          weight +=
            17 +
            focus +
            (cone === high ? 5 : 0) +
            (rules.some(
              (r) => 'cone' in r.unlock && r.unlock.cone === cone && (r.unlock.rank ?? 1) === 1,
            )
              ? 12
              : 0)
        choices.push({ level, cone, cost, weight })
      }
    return { choices, paid }
  })

  // 按剩余金数做小型背包。锁定一人的精确节点时复用其余三人的最优填法。
  const memo = new Map<number, (Plan | undefined)[]>()
  function companions(skip: number, keep?: 'stars' | 'cones') {
    const known = !keep && memo.get(skip)
    if (known) return known
    let best: (Plan | undefined)[] = [{ weight: 0, team: [] }]
    for (const [i, slot] of slots.entries()) {
      if (i === skip) continue
      const next: (Plan | undefined)[] = []
      for (const choice of slot.choices) {
        // -2 用于第一套，维持原分档的最低星魂，有余量才继续投资。
        if (skip === -2 && choice.level < old[i]) continue
        best.forEach((plan, cost) => {
          const n = cost + choice.cost
          if (!plan || n > spare) return
          // 同预算只保留一个最优填法。高配额外各留保星魂、保光锥的极端解。
          const bonus =
            keep === 'stars'
              ? price[i] === undefined
                ? 0
                : choice.level
              : keep === 'cones'
                ? Number(!!choice.cone)
                : 0
          const weight = plan.weight + choice.weight + 64 * bonus
          if (next[n] && next[n]!.weight >= weight) return
          const team = plan.team.slice()
          team[i] = choice
          next[n] = { weight, team }
        })
      }
      best = next
    }
    for (let n = 1; n <= spare; n++) {
      const prev = best[n - 1]
      if (prev && (!best[n] || prev.weight > best[n]!.weight)) best[n] = prev
    }
    if (!keep) memo.set(skip, best)
    return best
  }
  if (grade === '高') {
    // 沿用原配和现有站位。只锁定六魂接收人，其余三人复用上面的 0/1/2 魂背包。
    const out: Outfit[] = [{}]
    const recipients = ids.map((_, i) => i).filter((i) => price[i] !== undefined)
    const focus = (i: number) =>
      i === 0
        ? 4
        : priority.has(ids[i]) || profiles[ids[i]].role === '输出'
          ? 3
          : profiles[ids[i]].role === '生存'
            ? 1
            : 2
    recipients.sort((a, b) => focus(b) - focus(a))
    const room = cap - outfitCost(ids, grade, line.roles)
    if (room >= 4) {
      // 免费角色、兑换光锥已腾出足够金数时，无需降低任何队友的投入。
      for (const i of recipients) out.push({ ['#' + ids[i]]: '6' })
      if (room >= 8)
        for (const [k, i] of recipients.entries())
          for (const j of recipients.slice(k + 1))
            out.push({ ['#' + ids[i]]: '6', ['#' + ids[j]]: '6' })
      return out.slice(0, 8)
    }

    const originals = ids.map((id) => conesFor(id, line.roles?.[id]).high)
    const free = ids.map((id) =>
      midConeChoices({ id, relicRole: line.roles?.[id] }).filter((cone) => !isPaidCone(cone)),
    )
    const seen = new Set<string>()
    const addSix = (i: number, keep?: 'stars' | 'cones') => {
      if (out.length >= 8) return
      // 保留六魂本人的原配光锥。队友只可沿用原件或换成实际可穿的免费备选。
      const others = companions(i, keep)[spare - 6 - slots[i].paid.length]
      if (!others) return
      const roles: Outfit = { ['#' + ids[i]]: '6' }
      const reserved = new Set(originals.filter(singleCopy))
      for (const [j, id] of ids.entries()) {
        if (i === j) continue
        const item = others.team[j]
        if (item.level !== old[j]) roles['#' + id] = String(item.level)
        if (!item.cone && slots[j].paid.length) {
          const replacement = free[j].find((cone) => !reserved.has(cone))
          if (!replacement) return
          roles['@' + id] = replacement
          if (singleCopy(replacement)) reserved.add(replacement)
        }
      }
      const key = JSON.stringify(roles)
      if (seen.has(key) || outfitCost(ids, grade, { ...line.roles, ...roles }) > cap) return
      seen.add(key)
      out.push(roles)
    }
    for (const i of recipients) addSix(i)
    for (const i of recipients) {
      addSix(i, 'stars')
      addSix(i, 'cones')
    }
    return out
  }

  const out: Outfit[] = []
  const seen = new Set<string>()
  function add(team?: Option[]) {
    if (!team || out.length >= 12) return
    const roles: Outfit = {}
    for (const [i, id] of ids.entries()) {
      if (team[i].level !== old[i]) roles['#' + id] = String(team[i].level)
      if (team[i].cone) roles['!' + id] = team[i].cone!
    }
    const key = JSON.stringify(roles)
    if (!seen.has(key)) {
      seen.add(key)
      out.push(roles)
    }
  }
  const ranked: Plan[] = []
  function force(i: number, level: number, cone?: string) {
    const item = slots[i].choices.find((c) => c.level === level && c.cone === cone)
    if (!item) return
    const others = companions(i)[spare - item.cost]
    if (!others) return
    const team = others.team.slice()
    team[i] = item
    add(team)
  }
  add(companions(-2)[spare]?.team)
  add(companions(-1)[spare]?.team)
  const actors = ids.map((_, i) => i)
  const heads = actors.filter((i) => priority.has(ids[i]))
  if (!heads.includes(0)) heads.push(0)
  for (const i of heads) {
    if (price[i] !== undefined) force(i, 2)
    const signature = slots[i].paid[0]
    if (signature && price[i] !== undefined) {
      force(i, 1, signature)
      force(i, 2, signature)
    }
  }
  // 饮月的专光与艾莲光锥有不同的充能条件，分别保留两种一叠试穿。
  for (const i of heads)
    for (const other of slots[i].paid.slice(1)) {
      force(i, 2, other)
      force(i, 1, other)
    }
  add(old.map((level) => ({ level, cost: 0, weight: 0 })))
  for (const i of actors) {
    for (const item of slots[i].choices) {
      const others = companions(i)[spare - item.cost]
      if (!others) continue
      const team = others.team.slice()
      team[i] = item
      ranked.push({ team, weight: item.weight + others.weight })
    }
  }
  // 每位队员各保留一套星魂和一套光锥竞争者，避免所有候选都只围着主输出加金。
  for (const i of actors.slice(1)) {
    if (price[i] !== undefined) force(i, Math.min(2, spare))
    if (slots[i].paid.length) force(i, price[i] === undefined ? old[i] : 0, slots[i].paid[0])
  }
  ranked.sort((a, b) => b.weight - a.weight)
  for (const p of ranked) add(p.team)
  return out
}

export function allocations(line: Lineup, grade: Grade): Outfit[] {
  const cap = budgetCap(grade)
  if (cap === undefined) return [{}]
  let byGrade = cache.get(line)
  if (!byGrade) cache.set(line, (byGrade = new Map()))
  let result = byGrade.get(grade)
  if (!result) {
    result = generate(line, grade, cap)
    byGrade.set(grade, result)
  }
  return result
}
