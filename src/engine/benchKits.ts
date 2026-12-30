import type { Lineup } from './lineups'
import type { Grade } from './relicTypes'
import { rolePlans } from './relicPlans'
import { allocations, budgetCap, outfitCost, outfitPaidCone, outfitStars } from './teamBudget'
import { goldRules } from './goldRules'
import { gradeStars } from './gradeStars'
import { character } from './model'
import { coneOptions, coneSlot, type ConeOverrides } from './coneAllocation'

// 数字键是遗器方案，@ 免费光锥，! 付费叠一，# 实际星魂（包括显式 0），$order 是等预算调速。
export type Outfit = Record<string, string>
export function outfitCones(roles: Outfit = {}): ConeOverrides {
  const result: ConeOverrides = {}
  for (const key in roles) if (key.startsWith('@')) result[key.slice(1)] = roles[key]
  return result
}
export function sameOutfit(ids: string[], a: Outfit, b: Outfit) {
  return (
    a.$survival === b.$survival &&
    a.$order === b.$order &&
    ids.every(
      (id) =>
        (a[id] ?? 'main') === (b[id] ?? 'main') &&
        a['@' + id] === b['@' + id] &&
        a['#' + id] === b['#' + id] &&
        a['!' + id] === b['!' + id],
    )
  )
}

export function validOrderFields(line: Lineup, roles: Outfit) {
  return (
    !!roles &&
    !Array.isArray(roles) &&
    typeof roles.$order === 'string' &&
    Object.entries(roles).every(
      ([k, v]) =>
        typeof v === 'string' &&
        !!v &&
        (k === '$order' || k === '$survival' || line.team.includes(k.replace(/^[@#!]/, ''))),
    )
  )
}

export function assertPublishedOrder(line: Lineup, grade: Grade, roles: Outfit) {
  if (roles.$order === undefined) return
  if (!validOrderFields(line, roles)) throw Error('调速配装字段无效')
  if (
    !line.orders?.some(
      (fit) =>
        fit.grade === grade &&
        fit.id === line.id.replace(/~(base|gold)$/, '') &&
        sameOutfit(line.team, fit.roles, roles),
    )
  )
    throw Error('调速配装与当前榜单不匹配')
}

// 只在有施展条件的队里比较对应定位。原配不经筛选，始终参与。
export function baseOutfits(line: Lineup, grade: Grade, stars?: Record<string, number>): Outfit[] {
  const ids = line.team
  const has = (...group: string[]) => group.some((id) => ids.includes(id))
  const rank = (id: string) => stars?.[id] ?? gradeStars(id, grade)
  const lead = ids[0]
  const pull = has('1101', '1306', '1313', '1512', '8007', '1415', '1412')
  const energy = has('1202', '1217', '1313', '1512', '8007', '1401', '1413', '1508')
  const breaking = has('1321', '1225', '8005', '1317', '1315', '1310')
  const extraErudition = ids.filter((id) => character(id).path === '智识').length > 1
  const dot = has('1005', '1307', '1410')
  function eligible(id: string, key: string) {
    if (key === 'opening-dps')
      return id === lead && (!!line.style || pull || has('1502', '1511', '1309'))
    if (key === 'e1-attack') return rank(id) >= 1
    if (key === 'assisted') return pull || has('1309', '1224', '1504', '1112', '1223')
    if (key === 'damage-pull') return has('1512') && has('1414')
    if (key === 'lead-atk')
      return !has('1506') && ['1501', '8009', '1505', '1508', '1514'].includes(lead)
    if (key === 'break' || key === 'superbreak' || key === 'break-rope') return breaking
    if (key === 'dot' && id !== '1005') return dot
    if (key === 'battery' && id === '1401') return energy
    if (id === '1508' && key.startsWith('battery')) return has('1015')
    if (id === '1508' && has('1015') && id !== lead && key === 'energy') return false
    if (id === '1004' && key === 'main' && id === lead && line.roles?.[id] === 'damage') return false
    if (id === '1405') {
      if (key === 'support') return extraErudition
      if (key.startsWith('solo-') && extraErudition) return false
    }
    if (id === '1413' && key.startsWith('carry')) return lead === id
    if (id === '1413' && key === 'swift' && lead === id) return false
    if (id === '1204' && key === 'lord-pull') return has('1313')
    if (id === '1213' && key === 'supply') return energy || !!line.ex?.includes('1213')
    if (id === '1505' && key === 'slow') return has('1502', '1511', '8009')
    if (id === '1501' && key === 'main') return pull
    if (id === '1507' && key === 'slow') return pull
    if (id === '1504' && key === 'support') return id !== lead || has('1513', '1507', '1220')
    if (id === '1306' && key === 'tuned')
      return has('1102', '1213', '1506', '1402', '1014', '1408', '1514', '1501')
    if (['pull', 'advance', 'assisted', 'solo-pull', 'slow'].includes(key)) return pull
    return true
  }
  const original = line.roles ?? {}
  const plans: Outfit[] = []
  const seen = new Set<string>()
  function add(patch: Outfit) {
    const roles: Outfit = {}
    for (const id of ids) {
      const value = patch[id] ?? original[id] ?? 'main'
      if (value !== 'main') roles[id] = value
    }
    const sig = ids.map((id) => roles[id] ?? 'main').join('/')
    if (!seen.has(sig)) {
      plans.push(roles)
      seen.add(sig)
    }
  }
  add({})
  for (const id of ids) for (const { key } of rolePlans[id]) if (eligible(id, key)) add({ [id]: key })

  // 有明确联动的两人一起改。单人结果差不能提前淘汰双人方案。
  function pair(a: string, x: string, b: string, y: string) {
    if (has(a) && has(b) && eligible(a, x) && eligible(b, y)) add({ [a]: x, [b]: y })
  }
  pair('1504', 'support', '1507', 'support')
  pair('1504', 'support', '1513', 'diviner')
  pair('1504', 'support', '1414', 'shield-atk')
  pair('1504', 'support', '1409', 'life')
  pair('1504', 'hybrid-eagle', '1220', 'eagle')
  // 无生存飞霄队同时试貊泽补标与不死途高频追击，保留两种绳子对照。
  if (lead === '1220' && line.style) {
    pair('1223', 'refresh', '1504', 'support')
    pair('1223', 'refresh-energy', '1504', 'support')
  }
  pair('1407', 'savior-tempo', '1413', 'swift')
  pair('1407', 'savior-fast', '1413', 'swift')
  pair('1407', 'savior', '1409', 'life')
  pair('1402', 'e1-attack', '1313', 'tuned')
  pair('1204', 'lord-pull', '1313', 'main')
  pair('1308', 'eagle-active', '1507', 'support')
  pair('1213', 'active', '1306', 'tuned')
  pair('1501', 'fast', '1306', 'eagle')
  pair('1506', 'rush', '1503', 'eagle')
  pair('1015', 'volley-energy', '1508', 'battery-eagle')
  pair('1401', 'energy', '1405', 'support')
  pair('1317', 'eagle', '1225', 'regen')
  // 装备试穿的自定义档已有固定光锥。榜单补充原队的资源备选，避免全体分支做笛卡尔积。
  if (!stars && (grade === '中' || grade === '低')) {
    const members = ids.map((id) => coneSlot(id, grade, original[id]))
    const [, ...choices] = coneOptions(members)
    for (const choice of choices) {
      const next = { ...plans[0] }
      for (const id of ids) next['@' + id] = choice[id]
      plans.push(next)
    }
  }
  if (!stars)
    for (const fit of line.defense ?? []) {
      if (
        !fit.afterBudget &&
        fit.grade === grade &&
        fit.roles.$survival &&
        !plans.some((item) => sameOutfit(ids, item, fit.roles))
      )
        plans.push(fit.roles)
    }
  return plans
}

export function invested(o: Outfit) {
  return Object.keys(o).some((k) => k.startsWith('#') || k.startsWith('!'))
}

// 原配永远在前，数字编号和分享链接可复用。个人遗器升档在组队时生效，不增加候选编号。
export function teamOutfits(line: Lineup, grade: Grade, stars?: Record<string, number>): Outfit[] {
  const plans = baseOutfits(line, grade, stars)
  if (stars) return plans
  const ids = line.team,
    cap = budgetCap(grade)
  const fits: Outfit[] = []
  if (cap !== undefined) {
    const base = plans[0]
    const add = (o: Outfit, to: Outfit[]) => {
      if (outfitCost(ids, grade, o) > cap) return
      if (!plans.some((p) => sameOutfit(ids, p, o)) && !to.some((p) => sameOutfit(ids, p, o)))
        to.push(o)
    }
    for (const allocation of allocations(line, grade)) {
      if (!invested(allocation)) continue
      const original = { ...base, ...allocation }
      // 一魂专用方案降至零魂后要换回常规定位。
      for (const id of ids)
        if (original[id] === 'e1-attack' && !outfitStars(id, grade, original)) delete original[id]
      add(original, plans)
      const options: Outfit[] = []
      const variant = (id: string, key: string) => {
        if (!rolePlans[id].some((r) => r.key === key)) return
        if (key === 'e1-attack' && !outfitStars(id, grade, original)) return
        const o = { ...original }
        if (key === 'main') delete o[id]
        else o[id] = key
        // 为六魂换装备不能把让出的光锥买回来，也不新增其他付费光锥。
        if (
          grade === '高' &&
          outfitPaidCone(id, grade, o) &&
          outfitPaidCone(id, grade, original) !== outfitPaidCone(id, grade, o)
        )
          return
        add(o, options)
      }
      for (const rule of goldRules) {
        const id = rule.id,
          target = rule.target ?? id
        if (!ids.includes(id) || !ids.includes(target) || rule.allies?.some((a) => !ids.includes(a)))
          continue
        const gate = rule.unlock
        const paid = outfitPaidCone(id, grade, original)
        const active =
          'eidolon' in gate
            ? outfitStars(id, grade, original) >= gate.eidolon
            : paid === gate.cone && (gate.rank ?? 1) <= 1
        if (grade === '高') {
          const previous =
            'eidolon' in gate
              ? gradeStars(id, grade) >= gate.eidolon
              : outfitPaidCone(id, grade, base) === gate.cone && (gate.rank ?? 1) <= 1
          if (previous === active) continue
        } else if ('eidolon' in gate ? allocation['#' + id] === undefined : !active) continue
        for (const key of active ? rule.after : rule.before) variant(target, key.split('@')[0])
      }
      const lead = ids[0]
      if (allocation['#' + lead] !== undefined || allocation['!' + lead]) {
        if (lead === '1510') for (const k of ['energy', 'active']) variant(lead, k)
        if (lead === '1213') for (const k of ['supply', 'main']) variant(lead, k)
        if (lead === '1506') for (const k of ['diviner', 'rush']) variant(lead, k)
      }
      // 同预算下专光、开大与配速可同时变化。先给各金数分配一个名额，再补联动。
      // 高配只给不同的六魂分配各保留一次联动，全队最多补两套。
      if (grade !== '高') fits.push(...options.slice(0, 2))
      else if (fits.length < 2 && options.length) fits.push(options[0])
    }
    for (const o of fits) add(o, plans)
  }
  for (const fit of line.defense ?? []) {
    if (
      fit.afterBudget &&
      fit.grade === grade &&
      fit.roles.$survival &&
      !plans.some((o) => sameOutfit(ids, o, fit.roles))
    )
      plans.push(fit.roles)
  }
  // 追加在分金、保命等已有编号之后。正式候选目录和星魂试穿不接收榜单的调速结果。
  for (const fit of line.orders ?? []) {
    if (
      fit.id === line.id.replace(/~(base|gold)$/, '') &&
      fit.grade === grade &&
      fit.roles.$order &&
      !plans.some((o) => sameOutfit(ids, o, fit.roles))
    )
      plans.push(fit.roles)
  }
  return plans
}
