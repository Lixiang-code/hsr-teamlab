import type { Unit } from './model'
import type { Decision } from './strategy'
import { auto2Carry, auto2Energy } from './auto2'
import { auto3UltPriority } from './auto3'
import { auto4UltPriority } from './auto4'

/** 规则版本独立于游戏版本。判定的来源与适用范围见 docs/research-auto.md、docs/auto2.md、docs/auto3.md 与 docs/auto4.md。 */
export const autoVersion = 'auto-0.16.0'
export const autoRules = {
  jingliu: '强化战技、终结技按存活站位优先覆盖尽可能多的可受击目标，普通单体战技另行选敌。',
  assist: '单体辅助优先考虑在场输出，特定技能另有受益者排序。',
  bronya: '布洛妮娅先选队友，所余点数还要够该队友下一次用技。',
  tingyun:
    '停云的赐福和充能分别选人。缺少已知排序的同档输出暂按星级、限定、首发版本、攻击力依次选择。充能对象已满时等其先开大。',
  pela: '佩拉首动或单敌时至少留到 4 点才用战技，后续多敌时以 2 点为界。',
  silverWolf: '银狼向缺少首位在场队友对应属性弱点的精英或首领施放战技。',
  ratio: '真理医生战技优先负面数量较多的敌人，终结技优先生命值高的敌人。',
  argenti: '银枝面对 5 个敌人或仅有普通敌人时可用 90 能量档，其他情况等满能量。',
  reserve: '可行动的生存位需要治疗、补阵或加盾时，其他角色为其预留一点。卡芙卡和青雀例外。',
} as const

const attackPaths = new Set(['巡猎', '毁灭', '智识'])
const maintain = new Set(['1202', '1303', '1208', '1207'])
// 停云 1.5 玩家成对比较中可识别的输出位。名单外的搭配走命途和攻击力规则，不推断缺失角色的名次。
const energyOrder = [
  '1205',
  '1005',
  '1213',
  '1102',
  '1212',
  '1003',
  '1204',
  '1209',
  '8001',
  '1112',
  '1107',
  '1008',
  '1206',
  '1002',
  '1103',
  '1201',
  '1109',
  '1108',
  '1111',
  '1013',
  '1004',
  '1210',
]
// 按首次推出时的常驻跃迁池分类。后续加入自选池、活动赠送不改变初始身份。
const standard = new Set(['1003', '1004', '1101', '1104', '1107', '1209', '1211'])
function releaseWeight(u: Unit) {
  const [major, minor] = u.c.release.split('.').map(Number)
  return major * 100 + minor
}
function featured(u: Unit) {
  return Number(u.c.rarity === 5 && !standard.has(u.id) && !u.id.startsWith('80'))
}
// 仅在没有逐角色充能排序、且同档均为输出时采用的候选规则。尚未取得完整的官方判分表。
function tingyunOrder(a: Unit, b: Unit) {
  if (tier(a) !== 3) return 0
  return b.c.rarity - a.c.rarity || featured(b) - featured(a) || releaseWeight(b) - releaseWeight(a)
}
const energyRank = new Map(energyOrder.map((id, index) => [id, index]))
type Alive = (i: number) => boolean

function tier(u: Unit) {
  if (
    attackPaths.has(u.c.path) ||
    ((u.c.path === '记忆' || u.c.path === '欢愉') && u.p.role === '输出')
  )
    return 3
  if (u.id === '1409' || u.id === '1222') return 1.5
  if (u.c.path === '虚无') return 2
  return u.p.role === '生存' ? 0 : 1
}

/** 每次行动重选，不能把攻击力最高的死人继续当成辅助目标。 */
export function autoCarry(
  team: readonly Unit[],
  source: number,
  alive: Alive,
  preferred = -1,
  action: 'skill' | 'ult' = 'skill',
) {
  const second = auto2Carry(team, source, alive, preferred)
  if (second !== undefined) return second
  const energy = action === 'ult' && team[source]?.id === '1202'
  const choices = team.flatMap((u, i) =>
    i !== source && alive(i) && (!energy || auto2Energy(u)) ? [i] : [],
  )
  if (!choices.length) return -1
  const attackers = choices.filter(
    (index) => team[index].p.role === '输出' || energyRank.has(team[index].id),
  )
  const useList = energy && attackers.length > 0 && attackers.every((j) => energyRank.has(team[j].id))
  if (useList)
    return attackers.reduce((a, b) =>
      energyRank.get(team[b].id)! < energyRank.get(team[a].id)! ? b : a,
    )
  return choices.reduce((a, b) => {
    const order =
      tier(team[b]) - tier(team[a]) ||
      (team[source]?.id === '1202' ? tingyunOrder(team[a], team[b]) : 0) ||
      team[b].atk - team[a].atk ||
      Number(b === preferred) - Number(a === preferred)
    return order > 0 ? b : a
  })
}

export type AutoContext = {
  /** 本人已完成的常规出手数，不受插入终结技、追击及敌人行动改变。 */
  turns?: number
  enemies?: number
  support?: number
  supportNeedsPoint?: boolean
  reserveHeal?: boolean
  wolfNeedsImplant?: boolean
  debuffs?: number
  lukaEnhanced?: boolean
}

/** 只读查询，不试放治疗。受控或已经阵亡的治疗者不能预约。 */
export function autoReserve(team: readonly Unit[], available: Alive, reserved: (j: number) => boolean) {
  return team.some((u, j) => u.p.role === '生存' && available(j) && reserved(j))
}

export function autoSkill(
  team: readonly Unit[],
  i: number,
  sp: number,
  carry: number,
  active: boolean,
  context: AutoContext = {},
): Decision {
  const u = team[i],
    id = u.id,
    cost = u.p.skillCost ?? 1
  const choose = (skill: boolean, reason: string) => ({ skill, reason })
  if (cost > sp) return choose(false, '战技点不足，普攻回点')
  const support = context.support ?? carry
  if ((id === '1101' || id === '1202') && (support === i || support < 0))
    return choose(false, '没有可选的在场队友，普攻回点')
  const reserve = !!context.reserveHeal && u.p.role !== '生存' && id !== '1005' && id !== '1201'
  const available = Math.max(0, sp - Number(reserve))
  if (cost > available) return choose(false, '仅余 1 点，为生存位预留战技点（拟合）')
  if (id === '1101') {
    const needs = context.supportNeedsPoint ?? (team[support]?.p.skillCost ?? 1) > 0
    const name = team[support].c.name
    if (needs && available - cost < 1)
      return choose(false, '为' + name + (reserve ? '和生存位' : '') + '预留战技点（拟合）')
    return choose(
      true,
      '优先拉条' + name + (needs ? '，保留其出手用点' : '，下次出手可免点') + '（拟合）',
    )
  }
  if (id === '1202')
    return choose(
      !active,
      active ? '赐福仍在，普攻回点' : '为' + team[support].c.name + '补充赐福（拟合）',
    )
  if (maintain.has(id)) return choose(!active, active ? '增益仍在，普攻回点' : '补充增益')
  if (u.p.role === '生存') return choose(false, '静态单靶无受伤事件，普攻回点')
  const enemies = context.enemies ?? 1
  if (id === '1106') {
    const opening = !context.turns
    const min = opening || enemies === 1 ? 4 : 2
    return choose(
      available >= min,
      '佩拉' +
        (opening ? '首动' : enemies === 1 ? '单敌' : '多敌') +
        '，可用 ' +
        available +
        ' 点，战技门槛 ' +
        min +
        ' 点（拟合）',
    )
  }
  if (id === '1006' && context.wolfNeedsImplant !== undefined)
    return choose(
      context.wolfNeedsImplant,
      context.wolfNeedsImplant
        ? '精英缺少首位队友对应弱点，尝试植入（拟合）'
        : '没有需要植入的精英目标，普攻回点（拟合）',
    )
  if (id === '1111' && context.lukaEnhanced !== undefined)
    return choose(
      !context.lukaEnhanced,
      context.lukaEnhanced ? '消耗斗志引爆裂伤' : '施加裂伤并累积斗志',
    )
  if (id === '1215') return choose(true, '施加或刷新承负')
  if (id === '1305' && (context.debuffs ?? 0) > 0)
    return choose(true, '目标已有 ' + context.debuffs + ' 个负面，使用战技争取追击（拟合）')
  if (available === 1 && (id === '1002' || id === '1305' || (id === '1003' && enemies === 1)))
    return choose(false, '仅余 1 点，普攻回点（拟合）')
  if (id === '1009' || u.p.role === '削弱')
    return choose(available >= 3, '可用 ' + available + ' 点，战技门槛 3 点（拟合）')
  return choose(!!(u.p.skill || u.p.skillHp), '有可用战技点时优先输出（拟合）')
}

export function autoUltOrder(
  team: readonly Unit[],
  smart = false,
  cyreneActive = false,
  furnace = false,
) {
  if (!smart && team.some((u) => /^[34]\./.test(u.c.release))) {
    const four = ['1407', '1409', '1413', '1415'].every((id) => team.some((u) => u.id === id))
    const priority = team.map(
      (u) => auto4UltPriority(u.id, furnace) ?? auto3UltPriority(u.id, cyreneActive, four),
    )
    return team.map((_, i) => i).sort((a, b) => priority[b] - priority[a])
  }
  // 自动时星期日后置，先让输出者消耗能量。忘归人处于阮·梅和同谐开拓者之间。
  const priority = (u: Unit) => {
    if (!smart) {
      if (u.id === '1313') return -1
      if (u.id === '1225') return 0.8
      if (u.id === '8005') return 0.6
    }
    return Number(u.p.role === '辅助')
  }
  return team.map((_, i) => i).sort((a, b) => priority(team[b]) - priority(team[a]))
}
export function autoShortUlt(count: number, normal: number, explicitElite: boolean, lethal: boolean) {
  // 无阶级的旧单靶使用原先的估算斩杀线，避免把未指定的靶标当成杂兵。
  return count >= 5 || (count > 0 && normal === count) || (!explicitElite && normal === 0 && lethal)
}
