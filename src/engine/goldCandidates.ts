import { character, configSchema, resolve, type Config, type Member } from './model'
import { allocateCones, coneConflicts } from './coneAllocation'
import { pointLimit } from './capacity'
import { goldPackages } from './goldMenu'
import { goldRules } from './goldRules'
import { planFor, rolePlans } from './relicPlans'
import { gearCritCap, grades, type Grade } from './relicTypes'
import { profileGear, savedKit } from './relics'
import type { GoldRequest, GoldRule, GoldSpend } from './goldTypes'

export type GoldPair = { free: number; paid: number }
export type GoldPath = {
  spend: GoldSpend[]
  rules: (GoldRule & { lost: boolean })[]
  pairs: GoldPair[]
}

const roleKey = (key: string) => key.split('@')[0]
function qualifies(m: Member, rule: GoldRule) {
  const gate = rule.unlock
  return 'eidolon' in gate
    ? (m.eidolon ?? 0) >= gate.eidolon
    : m.mode === 'gear' && m.cone === gate.cone && m.rank >= (gate.rank ?? 1)
}

export function triggeredRules(before: Member[], after: Member[]) {
  return goldRules
    .filter((rule) => {
      const i = before.findIndex((m) => m.id === rule.id)
      if (i < 0 || qualifies(before[i], rule) === qualifies(after[i], rule)) return false
      if (rule.allies?.length && !before.some((m) => rule.allies!.includes(m.id))) return false
      const target = before.find((m) => m.id === (rule.target ?? rule.id))
      return (
        !!target &&
        [...rule.before, ...rule.after].some((x) => roleKey(x) === (target.relicRole ?? 'main'))
      )
    })
    .map((rule) => ({
      ...rule,
      lost: qualifies(
        before.find((m) => m.id === rule.id)!,
        rule,
      ),
    }))
}

// 不调用换档、对齐星魂等自动装配入口。原装试验的遗器数值逐字段保持不变。
export function buy(team: Member[], spend: GoldSpend[]) {
  const result = team.slice()
  for (const { item, count } of spend) {
    const member = result[item.slot]
    const level = item.original + count
    result[item.slot] =
      item.kind === 'eidolon'
        ? { ...member, eidolon: level }
        : { ...member, cone: item.cone!, rank: level }
  }
  return result
}

// 同配置只跑一次。省去存档标记以及生成这组数值的来源，保留实际战斗使用的所有主副属性。
function fingerprint(m: Member) {
  const { relicFit, relicRole, manualFields, conePinned, eidolonPinned, ...attributes } = m
  return JSON.stringify(attributes)
}

function outfits(original: Member, raw: Member, keys: Set<string>, warn: (reason: string) => void) {
  const out = [original]
  const label = character(original.id).name
  const grade = original.relicFit?.grade
  if (!keys.size) return out
  if (
    original.mode !== 'gear' ||
    !grade ||
    grade === '自定义' ||
    grade === '作弊' ||
    !savedKit(original)
  ) {
    warn(label + '无法使用同档标准期望，保留当前遗器。')
    return out
  }
  const seen = new Set([fingerprint(original)])
  function add(m: Member) {
    const key = fingerprint(m)
    if (!seen.has(key)) {
      out.push(m)
      seen.add(key)
    }
  }
  for (const spec of keys) {
    const [key, name] = spec.split('@')
    if (!rolePlans[original.id]?.some((p) => p.key === key)) {
      warn(label + '的部分配装尚无完整期望表，已跳过这些配装。')
      continue
    }
    const profile = (name ?? grade) as Grade
    if (!grades.includes(profile)) throw Error('关键金配置的词条取向无效。')
    const candidate = profileGear(original, key, profile, true)
    if (!candidate) {
      warn(label + '的配装缺少本档期望值，已跳过。')
      continue
    }
    add(candidate)
    // 同一件暴击衣在换锥后可能溢出，必须把另一件衣也放到零金一侧测量。
    if (
      candidate.relicFit!.mains[0] === 'crit' &&
      Math.max(
        resolve(candidate).crit,
        resolve({ ...candidate, cone: raw.cone, rank: raw.rank, eidolon: raw.eidolon }).crit,
      ) >
        gearCritCap + 1e-8
    ) {
      const alt = profileGear(original, key, profile, false)
      if (alt) add(alt)
    }
  }
  return out
}

export function prepareGold(req: GoldRequest, joint = false) {
  const original = configSchema.parse(req.input)
  const input = { ...original, team: allocateCones(original.team) }
  const conflicts = coneConflicts(input.team)
  if (conflicts.length) throw Error(conflicts.join('。') + '。请调整固定的光锥。')
  if (req.coins !== 1 && req.coins !== 2) throw Error('请选择增加一金或两金。')
  const packages = goldPackages({ ...req, input })
  // 联合求解同时比较更低成本的终点。没有投入资格的队伍仍须参加零金比较。
  if (joint && req.coins === 2) packages.unshift(...goldPackages({ ...req, input, coins: 1 }))
  const configs: Config[] = []
  const paths: GoldPath[] = []
  const warnings = new Set<string>()
  if (input.team !== original.team) warnings.add('单份光锥已按站位分配，零金和加金共用同一份起始配置。')
  const seen = new Map<string, number>()
  const keys = new WeakMap<Member, string>()
  const memberKey = (m: Member) => {
    if (!keys.has(m)) keys.set(m, fingerprint(m))
    return keys.get(m)!
  }
  function add(team: Member[]) {
    const key = team.map(memberKey).join('|')
    const hit = seen.get(key)
    if (hit !== undefined) return hit
    const index = configs.length
    configs.push({ ...input, team })
    seen.set(key, index)
    return index
  }
  add(input.team)
  const cache = new Map<string, Member[]>()
  const allFree = new Set([0])
  for (const spend of packages) {
    const raw = buy(input.team, spend)
    if (pointLimit(raw) < input.sp) {
      warnings.add('已排除无法容纳当前初始战技点的换锥方案。')
      continue
    }
    const rules = triggeredRules(input.team, raw)
    const path: GoldPath = { spend, rules, pairs: [] }
    // 笛卡尔积仅限这笔投入触发的同职责分支，不枚举全角色的全部遗器。
    let teams = [input.team]
    if (req.refit) {
      for (const [slot, member] of input.team.entries()) {
        const specs = new Set<string>()
        for (const rule of rules) {
          if ((rule.target ?? rule.id) !== member.id) continue
          for (const k of [...rule.before, ...rule.after]) specs.add(k)
        }
        const paid = raw[slot]
        if (
          paid !== member &&
          member.mode === 'gear' &&
          member.relicFit &&
          (paid.cone !== member.cone || paid.rank !== member.rank)
        ) {
          const role = member.relicRole ?? 'main'
          const grade = member.relicFit.profileGrade ?? member.relicFit.grade
          if (
            planFor(member.id, role, grade).mains[0] === 'crit' &&
            (resolve(paid).crit > gearCritCap || member.relicFit.mains[0] === 'cd')
          )
            specs.add(role + (member.relicFit.profileGrade ? '@' + grade : ''))
        }
        if (!specs.size) continue
        const key = JSON.stringify([slot, paid.eidolon, paid.cone, paid.rank, ...specs])
        let options = cache.get(key)
        if (!options) {
          options = outfits(member, paid, specs, (text) => warnings.add(text))
          cache.set(key, options)
        }
        if (options.length > 1)
          teams = teams.flatMap((team) =>
            options.map((m) => {
              if (m === member) return team
              const changed = team.slice()
              changed[slot] = m
              return changed
            }),
          )
      }
    }
    for (const team of teams) {
      const free = add(team)
      allFree.add(free)
      path.pairs.push({ free, paid: add(buy(team, spend)) })
    }
    paths.push(path)
  }
  if (!joint && !paths.length)
    throw Error('没有符合本次预算和初始战技点的方案。请调整可投入项目或金数。')
  // 在所有投入上共用同一组零金参照。每个付费配置都可回到对应的零金配置。
  function share(indices: number[]) {
    for (const path of paths) {
      const linked = new Set(path.pairs.map((x) => x.free))
      for (const free of indices) {
        if (!allFree.has(free) || linked.has(free)) continue
        path.pairs.push({ free, paid: add(buy(configs[free].team, path.spend)) })
        linked.add(free)
      }
    }
  }
  return { input, configs, paths, allFree: [...allFree], warnings: [...warnings], share }
}
export type GoldMatrix = ReturnType<typeof prepareGold>
