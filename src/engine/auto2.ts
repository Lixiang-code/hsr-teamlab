import type { Action, EncounterState } from './encounter'
import type { Unit } from './model'
import type { Decision } from './strategy'
import { direct, EPS } from './math'
import { skillParams } from './eidolonData'
import { auto4Energy, auto4Recipient } from './auto4'

/** 只读快照。可放终结技、处于特殊状态时能否出手等硬性限制由角色模块先判。 */
export type Auto2Context = {
  fight?: EncounterState | null
  turns?: number
  reserveHeal?: boolean
  cost?: number
  active?: boolean
  transformed?: boolean
  blessed?: boolean
  support?: number
  supportNeedsPoint?: boolean
  rabbitCount?: number
  superBreak?: boolean
  beforeOwnAction?: boolean
  energy?: number
  fullTarget?: boolean
  nextEnemy?: boolean
}

const offensivePaths = new Set(['毁灭', '巡猎', '智识'])
const nihilityDps = new Set(['1308', '1307', '1005', '1108', '1111', '1210'])
const wideSupports = new Set([
  '1001',
  '1004',
  '1006',
  '1009',
  '1106',
  '1208',
  '1301',
  '1304',
  '8003',
  '8005',
  '1218',
  '1222',
  '1225',
])
const buffSources = new Set(['1224', '1225', '1306', '1313', '1314'])

export function auto2Attacker(u: Unit) {
  return offensivePaths.has(u.c.path) || nihilityDps.has(u.id) || u.p.role === '输出'
}
export function auto2Energy(u: Unit) {
  return auto4Energy(u)
}

/** 根据技能本身选择受益人。与智能候选的指定主输出无关。返回 undefined 时走原辅助排序。 */
export function auto2Carry(
  team: readonly Unit[],
  source: number,
  alive: (i: number) => boolean,
  preferred = -1,
): number | undefined {
  const id = team[source]?.id
  if (!buffSources.has(id)) return
  const others = team.map((_, i) => i).filter((i) => i !== source && alive(i))
  const self = alive(source) ? source : -1
  const fourth = auto4Recipient(team, source, others, { preferred })
  if (fourth !== undefined) return fourth
  // 完全同分保留较前站位。比较时只读队伍面板，不能用刚赋予的增益反向改变本次目标。
  function pick(score: (u: Unit, i: number) => number[]) {
    let best = -1
    let high: number[] = []
    for (const i of others) {
      const row = score(team[i], i)
      if (best < 0) {
        best = i
        high = row
        continue
      }
      for (let k = 0; k < row.length; k++) {
        if (row[k] === high[k]) continue
        if (row[k] > high[k]) {
          best = i
          high = row
        }
        break
      }
    }
    return best
  }
  if (id === '1224') {
    // 师父的命途分档依据 3.0 观察，虚无输出和辅助分开。
    return pick((u) => [offensivePaths.has(u.c.path) ? 2 : auto2Attacker(u) ? 1 : 0, u.spd])
  }
  if (id === '1225') {
    const j = pick((u) => [auto2Attacker(u) && u.break > 0 ? 2 : u.id === '1222' ? 1 : 0, u.break])
    return j >= 0 && ((auto2Attacker(team[j]) && team[j].break > 0) || team[j].id === '1222') ? j : self
  }
  if (id === '1314') {
    const priority = (u: Unit) =>
      u.c.path === '智识'
        ? 4
        : nihilityDps.has(u.id) || u.c.path === '毁灭'
          ? 3
          : wideSupports.has(u.id)
            ? 2
            : auto2Attacker(u)
              ? 1
              : 0
    const j = pick((u) => [priority(u), u.atk])
    return j >= 0 && priority(team[j]) ? j : self
  }
  // 花火和星期日均能强化黄泉或飞霄。缺少主输出时，灵砂有额外受益优先级。
  return pick((u, i) => [
    auto2Attacker(u) ? 2 : u.id === '1222' || u.id === '1409' ? 1 : 0,
    u.atk,
    Number(i === preferred),
  ])
}

function needsHeal(f?: EncounterState | null) {
  if (!f) return false
  for (let j = 0; j < f.team.length; j++)
    if (f.life.alive(j) && !f.boss.gripped(j) && !f.life.hooks.absent?.(j) && f.life.fraction(j) <= 0.5)
      return true
  return false
}
export function auto2Reserve(
  team: readonly Unit[],
  i: number,
  fight?: EncounterState | null,
  rabbitCount?: number,
) {
  if (!fight || !fight.life.alive(i) || fight.boss.gripped(i) || fight.life.hooks.canAct?.(i) === false)
    return false
  const id = team[i].id
  if (id === '1222') return rabbitCount === 0 || needsHeal(fight)
  return id === '1301' && needsHeal(fight)
}

/** 仅剩一名敌方时检验强化普攻能否直接收尾。刻意不含暴击、追加伤害和后续击破。 */
function fireflyFinisher(u: Unit, f: EncounterState) {
  const js = f.selectable()
  if (js.length !== 1 || f.aliveCount !== 1) return false
  const x = f.foes[js[0]]
  if (f.boss.locked(js[0])) return false
  const dmg = direct({
    raw: u.atk * skillParams(u.id, u.eidolon ?? 0, '08', false, u.training)[0],
    bonus: u.bonus,
    critExtra: 0,
    level: 80,
    enemy: f.cfg.enemyLevel,
    shred: 0,
    resistance: x.target.resistance ?? x.profile?.elemental.火 ?? f.cfg.resistance,
    vulnerability: 0,
    broken: x.gauge.broken,
  })
  return x.hp <= dmg
}

/** base 是角色模块的准备状态和续期判定，不能将它等同于无条件可消耗战技点。 */
export function auto2Skill(
  team: readonly Unit[],
  i: number,
  sp: number,
  base: boolean,
  ctx: Auto2Context = {},
): Decision {
  const u = team[i],
    id = u.id,
    f = ctx.fight
  const choose = (skill: boolean, reason: string) => ({ skill, reason: reason + '（拟合）' })
  const cost = ctx.cost ?? 1
  if (sp < cost) return choose(false, '战技点不足，普攻回点')
  const reserved = !!ctx.reserveHeal && u.p.role !== '生存'
  const available = Math.max(0, sp - Number(reserved))
  if (available < cost) return choose(false, '为需要治疗或补充浮元的生存位保留战技点')
  const recipient = ctx.support ?? -1
  const name = team[recipient]?.c.name
  if (buffSources.has(id) && ctx.support !== undefined && (!name || recipient < 0))
    return choose(false, '当前没有可施加增益的队友')
  switch (id) {
    case '1306':
      return choose(
        base,
        base ? (cost ? '用战技拉条' : '免费施放战技拉条') + (name ?? '队友') : '普攻回点',
      )
    case '1307': {
      const single = (f?.aliveCount ?? 1) === 1
      return choose(
        single || available >= 2,
        single
          ? '单敌时优先使用战技'
          : available >= 2
            ? '可用点数至少 2，施放战技'
            : '多敌仅余一点，普攻回点',
      )
    }
    case '1301': {
      if (ctx.active) return choose(false, '消耗强化普攻并触发全队治疗')
      const heal = needsHeal(f)
      return choose(heal, heal ? '队员生命不超过一半，使用战技治疗' : '保留治疗，普攻回点')
    }
    case '1304': {
      const bare = f?.life.shield.some(
        (shield, j) =>
          f.life.alive(j) && !f.boss.gripped(j) && !f.life.hooks.absent?.(j) && shield <= 0,
      )
      return choose(
        !!bare || available >= 4,
        bare
          ? '存活队友缺盾，补充护盾'
          : available >= 4
            ? '战技点至少 4，提前叠盾'
            : '全员仍有护盾，普攻回点',
      )
    }
    case '1309':
      return choose(base, base ? '补充咏唱' : '咏唱仍在，普攻回点')
    case '1315':
      return choose(base, base ? '选择对峙目标' : '维持对峙，以强化普攻削韧')
    case '8005':
      return choose(
        available >= 2,
        available >= 2 ? '保留至少一点，施放弹射战技' : '仅余一点，普攻补充战技点',
      )
    case '1310':
      if (ctx.transformed && f && fireflyFinisher(u, f))
        return choose(false, '预计强化普攻可以直接收尾')
      return choose(base, ctx.transformed ? '完全燃烧，优先强化战技' : '使用战技积累能量')
    case '1314':
      return choose(base, base ? '指定' + (name ?? '队友') + '为收债人' : '收债人仍在，扩散普攻')
    case '1218':
      return choose(
        available >= 3,
        available >= 3 ? '可用点数至少 3，施放战技' : '可用点数不足 3，普攻叠烬煨',
      )
    case '1224':
      return choose(base, base ? '拜' + (name ?? '队友') + '为师' : '保留师父或施放已就绪的强化普攻')
    case '1222': {
      const urgent = needsHeal(f)
      const rabbit = ctx.rabbitCount
      if (urgent || rabbit === 0)
        return choose(true, urgent ? '有队员生命不超过一半，治疗全队' : '浮元次数耗尽，重新召唤')
      if (rabbit === undefined) return choose(base, base ? '按浮元状态补充战技' : '浮元仍在，普攻回点')
      const refill = rabbit <= 4 && available >= 4
      return choose(refill, refill ? '有至少 4 点且浮元至多剩 4 次，补充次数' : '保留浮元，普攻回点')
    }
    case '1223':
      return choose(base, base ? '施放战技指定猎物' : '普攻回点')
    case '1317':
      return choose(base, base ? '施放战技积累能量' : '结印期间使用强化普攻')
    case '1313': {
      const save = available === 1 && !ctx.blessed && ctx.supportNeedsPoint !== false
      return choose(
        base && !save,
        save
          ? '为受益角色保留最后一点'
          : ctx.blessed
            ? '蒙福者触发返还，拉条' + (name ?? '队友')
            : '战技强化' + (name ?? '队友'),
      )
    }
    case '1225':
      return choose(base, base ? '对' + (name ?? '受益角色') + '施加狐祈' : '炽灼仍在，强化普攻')
    case '1308':
    case '1312':
    case '1221':
    case '1220':
      return choose(base, base ? '有可用战技点，优先施放输出战技' : '当前状态使用普攻')
    default:
      return choose(base, base ? '施放战技' : '施放普攻')
  }
}

/** 外层已判资源、可行动与角色形态。只决定是否在这个插入窗口保留终结技。 */
export function auto2Ult(
  team: readonly Unit[],
  i: number,
  _sp: number,
  ctx: Auto2Context = {},
): boolean {
  const u = team[i]
  if (u.id === '1309') return !ctx.beforeOwnAction
  if (u.id === '1301') return !!ctx.superBreak || needsHeal(ctx.fight)
  if (u.id === '1313' && ctx.support !== undefined && ctx.support < 0) return false
  if (u.id === '1220' && ctx.energy !== undefined) return ctx.energy + EPS >= 6
  if (u.id === '1221' && ctx.energy !== undefined) return ctx.energy + EPS >= 120
  return true
}

/** 对峙强锁、猎物强锁由外层先判。显式设置集火条件时不进入专属选敌。 */
export function auto2Target(
  f: EncounterState,
  u: Unit,
  a: Action,
  transformed = false,
  pocket = 0,
): number | undefined {
  if ((f.target.priority ?? 'auto') !== 'auto' || a === 'follow') return
  const id = u.id
  const large = id === '1220' && a === 'ult'
  const duel = id === '1315' && (a === 'skill' || a === 'ult')
  const small = id === '1223' || (id === '1224' && a === 'basic') || (id === '1220' && a === 'skill')
  const blast =
    (id === '1310' && a === 'skill' && transformed) ||
    (id === '1317' && transformed && a === 'basic') ||
    (a === 'skill' && ['1307', '1312', '1308', '1218', '1221'].includes(id)) ||
    (a === 'basic' && (id === '1314' || (id === '1225' && transformed)))
  if (!(large || duel || small || blast)) return
  const ids = f.selectable()
  if (ids.length < 2) return ids[0]
  const live = f.livingEnemies()
  let best = -1
  let high: number[] = []
  for (const j of ids) {
    const x = f.foes[j],
      pos = live.indexOf(j),
      elite = x.target.rank !== 'normal'
    const row = [Number(!f.boss.locked(j))]
    if (large) row.push(Number(elite), x.hp)
    if (duel) {
      const weak = x.gauge.weak('物理')
      if (a === 'ult') row.push(Number(!weak), Number(elite), x.hp)
      else row.push(Number(pocket >= 3 ? elite : !elite), Number(weak), -x.hp)
    }
    if (small) row.push(-x.hp)
    if (blast) row.push(Number(ids.includes(live[pos - 1])) + Number(ids.includes(live[pos + 1])))
    row.push(
      Number(!elite),
      Number(x.gauge.weak(u.c.element)),
      -x.hp,
      -Math.abs(pos - (live.length - 1) / 2),
    )
    if (best < 0) {
      best = j
      high = row
      continue
    }
    for (let k = 0; k < row.length; k++) {
      if (row[k] === high[k]) continue
      if (row[k] > high[k]) {
        best = j
        high = row
      }
      break
    }
  }
  return best
}
