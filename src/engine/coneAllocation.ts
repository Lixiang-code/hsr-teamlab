import { conesFor, recommendedCone } from './conePlans'
import { gearCritCap, type Grade } from './relicTypes'
import { duplicateCones, singleCopy, shardCones } from './coneTypes'
import { buildGrade } from './gradeStars'
import { character, cones, type Member } from './model'
import { changeEquipment, equipGrade } from './relics'

// 只记录相对于一支队伍的选装，叠影由原件或角色的投入档位决定。
export type ConeOverrides = Record<string, string>
type Slot = Pick<
  Member,
  | 'id'
  | 'mode'
  | 'relicFit'
  | 'buildGrade'
  | 'relicRole'
  | 'manualFields'
  | 'conePinned'
  | 'cone'
  | 'rank'
>
const catalog = new Map(cones.map((c) => [c.id, c]))
export { singleCopy }

// 榜单列出候选和查询占用时只需这些字段，无需生成遗器和完整战斗面板。
export function coneSlot(id: string, grade: Grade, relicRole?: string, paid?: string): Slot {
  const { cone, rank } = paid ? { cone: paid, rank: 1 } : recommendedCone(id, grade, relicRole)
  return { id, cone, rank, mode: 'gear', buildGrade: grade, relicRole }
}

export function coneConflicts(team: Member[]): string[] {
  return duplicateCones(team).map((cone) => {
    const names = team.filter((m) => m.cone === cone).map((m) => character(m.id).name)
    return '「' + catalog.get(cone)!.name + '」仅 1 件，' + names.join('、') + ' 同时装备'
  })
}

const mushroom = '21064'
const alternates: Record<string, string[]> = {
  '8007': ['21050'], // 记忆主同时让出活动锥和黑塔锥时仍可给忆灵增伤
  '1504': ['21010'], // 不死途连续追击同一目标
  '1505': [mushroom],
  '1513': [mushroom],
}

// 为单份光锥提供不占用同类资源的替代，按同一定位复用已有的四星推荐。
export function midConeChoices(m: Pick<Member, 'id' | 'relicRole'>) {
  const p = conesFor(m.id, m.relicRole)
  return [...new Set([p.mid, p.low, ...(alternates[m.id] ?? [])])]
}
export function fixedCone(m: Slot) {
  return m.conePinned || m.manualFields?.includes('cone') || !buildGrade(m)
}
function choices(m: Slot) {
  if (fixedCone(m)) return [m.cone]
  const grade = buildGrade(m)
  const plan = conesFor(m.id, m.relicRole)
  if (grade === '中' || grade === '高') return [...new Set([m.cone, ...midConeChoices(m)])]
  if (grade === '低' || singleCopy(m.cone))
    return [...new Set([m.cone, plan.low, ...(alternates[m.id] ?? [])])]
  return [m.cone]
}

// 优先预留锁定项和显式分配，剩余碰撞按站位选第一个可用备选。
function assign(team: Slot[], requested: ConeOverrides, blocked = new Set<string>()) {
  const used = new Set(blocked)
  const result: ConeOverrides = {}
  function put(m: Slot, cone: string) {
    result[m.id] = cone
    if (singleCopy(cone)) used.add(cone)
  }
  for (const m of team) if (fixedCone(m)) put(m, m.cone)
  for (const m of team) {
    if (Object.hasOwn(result, m.id)) continue
    const id = requested[m.id]
    if (id && !used.has(id) && choices(m).includes(id)) put(m, id)
  }
  for (const m of team) {
    if (Object.hasOwn(result, m.id)) continue
    const id = used.has(m.cone) ? choices(m).find((c) => !used.has(c)) : m.cone
    put(m, id ?? m.cone)
  }
  return result
}

const newRank = (cone: string) => (shardCones.has(cone) ? 1 : 5)

// 榜单列表只关心光锥占用，不生成四套遗器。这里和实际穿戴共用同一个分配过程。
export function coneLoadout(team: Slot[], overrides: ConeOverrides) {
  const applied = assign(team, overrides)
  return team.map((m) => {
    const cone = applied[m.id]
    return { id: m.id, cone, rank: cone === m.cone ? m.rank : newRank(cone) }
  })
}

export function allocateCones(
  team: Member[],
  overrides: ConeOverrides = {},
  critCap: number = gearCritCap,
): Member[] {
  if (!Object.keys(overrides).length && !duplicateCones(team).length) return team
  const applied = assign(team, overrides)
  return team.map((m) => {
    const cone = applied[m.id]
    if (cone === m.cone || fixedCone(m)) return m
    const rank = newRank(cone)
    // 明确记录自动来源，防止重新打开方案时将系统为解决冲突而换的光锥当成手改。
    const selected = changeEquipment(m, { cone, rank, manualFields: m.manualFields ?? [] })
    const fit = m.relicFit
    if (
      fit &&
      fit.grade !== '自定义' &&
      fit.grade !== '作弊' &&
      !fit.manualMains &&
      !fit.packed &&
      !m.manualFields?.length
    ) {
      return equipGrade(selected, fit.grade, true, critCap)
    }
    return selected
  })
}

// 只用于玩家的「全队配装」预览和应用，匹配 docs/elation-cones.json 的站位与定位。
// 选定榜单或存档时沿用对应成绩的实装，候选顺序也不受本表影响。
const elationParties = new Set(['1506/1502/1511/1503', '1505/8009/1511/1503', '1501/1306/1511/1503'])
export function suggestedMidCones(team: Member[]): ConeOverrides | undefined {
  if (!elationParties.has(team.map((m) => m.id).join('/'))) return
  if (team.some((m) => buildGrade(m) !== '中' || (m.relicRole && m.relicRole !== 'main'))) return
  const result: ConeOverrides = {}
  for (const m of team.slice(1)) {
    if (!fixedCone(m) && midConeChoices(m).includes(mushroom)) result[m.id] = mushroom
  }
  return Object.keys(result).length ? result : undefined
}

// 单人换档或切定位，其他三人的穿戴不变。直接手选发生冲突时留在草稿，交给玩家选择。
export function updateMemberCones(team: Member[], index: number, next: Member) {
  const previous = team[index]
  const result = team.slice()
  result[index] = next
  if (previous.relicRole !== next.relicRole || buildGrade(previous) !== buildGrade(next)) {
    const reserved = result.map((m, i) => (i === index ? m : { ...m, conePinned: true }))
    result[index] = allocateCones(reserved)[index]
  }
  return result
}

// 完整记下每个候选，既能从原始配装重放，也能从已解决冲突的配装重放。
export function coneOptions(team: Slot[]): ConeOverrides[] {
  const options: ConeOverrides[] = []
  const seen = new Set<string>()
  function add(requested: ConeOverrides, blocked?: Set<string>) {
    const result = assign(team, requested, blocked)
    const ids = team.map((m) => result[m.id])
    const limited = ids.filter(singleCopy)
    if (new Set(limited).size !== limited.length) return
    const signature = ids.join('/')
    if (seen.has(signature)) return
    seen.add(signature)
    options.push(result)
  }
  add({})
  if (!options.length) return []
  const base = options[0]
  const reserved = new Set(Object.values(base).filter(singleCopy))
  const flexible = team.filter((m) => !fixedCone(m))
  // 全部让出和逐件让出都值得保留，三队联合时可由别的队使用。
  if (reserved.size) {
    add({}, new Set(flexible.flatMap(choices).filter(singleCopy)))
    for (const id of reserved) add({}, new Set([id]))
  }
  const elation = flexible.filter((m) => buildGrade(m) === '中' && choices(m).includes(mushroom))
  if (elation.length) add(Object.fromEntries(elation.map((m) => [m.id, mushroom])))
  for (const m of flexible) {
    const preferred = conesFor(m.id, m.relicRole)
    const target = buildGrade(m) === '中' ? preferred.mid : preferred.low
    if (target !== base[m.id] && singleCopy(target)) add({ [m.id]: target })
  }
  for (const m of elation) add({ [m.id]: mushroom })
  for (const m of flexible) {
    if (buildGrade(m) !== '中') continue
    // 优先比较另外一种资源占用、角色本人的机制分支和低成本主输出方案。
    if (singleCopy(base[m.id]) || m.id === team[0].id || m.id === '8007') {
      for (const id of midConeChoices(m)) add({ [m.id]: id })
    }
  }
  return options.slice(0, 6)
}
