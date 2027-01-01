import type { Action, EncounterState } from './encounter'
import type { Unit } from './model'
import { isTrailCompanion } from './planarcadiaItems'
import type { Decision } from './strategy'

// 只读已有的行动点，资源收支和技能强制形态都交给战斗引擎结算。
export type Assist4Context = {
  charges: number
  smart?: boolean
  provided?: ReadonlySet<number>
  available?: (slot: number) => boolean
  beforeNext?: (slot: number) => boolean
  flag?: boolean
  sp?: number
}

const decimation = new Set(['1001', '1003', '1004', '1224', '1413'])
export function protocol4(id: string) {
  if (!isTrailCompanion(id) || id === '1510') return
  return decimation.has(id) ? '歼破' : '裁决'
}

/**
 * 助战替代常规出手。只预约下一次姬子行动前可用的次数，不假设队友一定能来得及出手。
 * 本人不消耗次数，未持有旗语时先用战技。二魂后非同行有额外回合，才允许使用剩余次数。
 */
export function auto4Assist(
  team: readonly Unit[],
  actor: number,
  navigator: number,
  ctx: Assist4Context,
) {
  const choose = (use: boolean, reason: string) => ({
    use,
    reason: reason + (ctx.smart ? '（智能）' : '（拟合）'),
  })
  const u = team[navigator],
    v = team[actor]
  if (
    !v ||
    u?.id !== '1510' ||
    ctx.available?.(actor) === false ||
    ctx.available?.(navigator) === false
  )
    return choose(false, '助战使用者或姬子不在场')
  if (ctx.provided?.has(actor)) return choose(false, '本回合已使用过助战')
  if (actor === navigator) {
    if (!ctx.flag && (ctx.sp ?? 1) > 0) return choose(false, '优先补充领航旗语')
    return choose(true, '本人使用不消耗次数的助战')
  }
  if (ctx.charges < 1) return choose(false, '助战次数已用尽')
  const e2 = (u.eidolon ?? 0) >= 2
  const mode = protocol4(v.id)
  if (!mode && !e2) return choose(false, '二魂前为开拓同行保留助战')
  // 智能候选优先当下可获得额外行动的同行，避免后续拉条或控制使预留次数落空。
  if (ctx.smart && mode) return choose(true, '由当前可行动的同行先启动' + mode)
  const priority = (id: string) => (protocol4(id) === '歼破' ? 2 : protocol4(id) === '裁决' ? 1 : 0)
  let reserved = 0
  for (let k = 0; k < team.length; k++) {
    if (k === actor || k === navigator || ctx.available?.(k) === false || ctx.beforeNext?.(k) === false)
      continue
    const delta = priority(team[k].id) - priority(v.id)
    if (delta > 0 || (delta === 0 && k < actor)) reserved++
  }
  if (reserved >= ctx.charges) return choose(false, '给本轮优先度更高的队友保留助战')
  return choose(true, mode ? '开拓同行使用助战，进入' + mode : '二魂剩余助战，保留后续额外回合')
}

// 真珠的出手和前位角色的战技点预留共享血线。每次决策重新读当前生命，不提前试放治疗。
export function auto4Reserve(f: EncounterState | null, i: number) {
  if (
    !f ||
    f.team[i]?.id !== '1503' ||
    !f.life.alive(i) ||
    f.boss.gripped(i) ||
    f.life.hooks.absent?.(i) ||
    f.life.hooks.canAct?.(i) === false
  )
    return false
  const threshold = f.cfg.encounter?.rules?.pearl60 ? 0.6 : 0.5
  for (let j = 0; j < f.team.length; j++) {
    if (
      !f.life.alive(j) ||
      f.boss.gripped(j) ||
      f.life.hooks.absent?.(j) ||
      f.life.hooks.selectable?.(j) === false
    )
      continue
    if (f.life.fraction(j) <= threshold) return true
  }
  return false
}

export type Auto4Context = {
  reserveHeal?: boolean
  sparks?: number
  active?: boolean
  lowHP?: boolean
  canSpendHP?: boolean
  learning?: number
  enhanced?: boolean
  target?: string
  marked?: boolean
}
export function auto4Skill(u: Unit, sp: number, ctx: Auto4Context = {}): Decision {
  const id = u.id
  const pick = (skill: boolean, reason: string) => ({ skill, reason: reason + '（拟合）' })
  // 免费技能、强制形态先于预留。饲饵命中后虽返还点数，仍须能支付一次战技。
  if (id === '1501') {
    const live = sp + (ctx.sparks ?? 0) > 0
    return pick(live, live ? '消耗爆点与战技点，互动最多 20 次' : '没有爆点或战技点，普攻回点')
  }
  if (id === '1507') {
    const use = !!ctx.active && ctx.canSpendHP !== false
    return pick(
      use,
      use ? '无量忿怒下优先耗血战技' : ctx.active ? '生命不足，使用强化普攻' : '尚未变身，普攻蓄能',
    )
  }
  if (id === '1509')
    return pick(!!ctx.active, ctx.active ? '已经进入来兴致了，强制战技' : '尚未进入来兴致了，强制普攻')
  if (id === '1506' && ctx.enhanced) return pick(false, '无敌玩家状态，完整施放百段强化普攻')
  if (id === '1508' && ctx.enhanced) return pick(true, '宝石满足强化条件，优先第二魔法实验')
  if (id === '1514' && ctx.enhanced) return pick(false, '咬合力达到 3，发动冰海潜游式')
  if (id === '1515' && ctx.active) return pick(false, '乐章生效期间施放高歌')
  if (sp <= 0) return pick(false, '战技点不足，使用普攻')
  if (id === '1504' && ctx.marked) return pick(true, '攻击饲饵目标并返还战技点')
  const n = sp - Number(!!ctx.reserveHeal && id !== '1503')
  if (n <= 0) return pick(false, '为生存位预留战技点')
  switch (id) {
    case '1502':
      return pick(!ctx.active, ctx.active ? '爻光结界仍在，扩散普攻' : '展开爻光结界')
    case '1503':
      return pick(
        !!ctx.lowHP,
        ctx.lowHP
          ? '在场队员受伤，优先战技群疗'
          : ctx.learning
            ? '未达到治疗门槛，施放临摹'
            : '队员血线稳定，普攻回点',
      )
    case '1504':
      return pick(true, '指定新的饲饵')
    case '1505':
      return pick(true, '战技获取笑点并攻击相邻目标')
    case '1506':
      return pick(true, '群攻积累隐藏分')
    case '8009':
      return pick(n >= 2, n >= 2 ? '以战技补充好活当赏' : '仅余一点，普攻回点')
    case '1508':
      return pick(n >= 2, n >= 2 ? '有富余点数，施放普通战技' : '宝石不足，保留最后一点')
    case '1510':
      return pick(!ctx.active, ctx.active ? '领航旗语有效，保留战技点' : '恢复助战次数并补充领航旗语')
    case '1511':
      return pick(
        !!ctx.target,
        ctx.target ? '令使指定' + ctx.target + '，追击返还一点' : '没有可指定的其他队友',
      )
    case '1512':
      return pick(
        !ctx.active || n >= 2,
        !ctx.active ? '优先召唤晴空乐手' : n >= 2 ? '补充气氛值以进入 Fever' : '已有乐手，保留最后一点',
      )
    case '1513':
      return pick(true, '积累热意并重置队友触发次数')
    case '1514':
      return pick(true, '积累咬合力并标记咬痕')
    case '1515':
      return pick(true, '补充乐章并准备强化普攻')
    default:
      return pick(false, '普攻回点')
  }
}

const specialCost = new Set(['1220', '1308', '1407', '1408', '1415', '1506', '1511'])
export function auto4Energy(u: Unit) {
  return !specialCost.has(u.id)
}

// 高档先行动，同档按编队站位。千冶·刃两种终结技的优先级不同。
const ultTier: Record<string, number> = {
  '1501': 4,
  '1502': 6,
  '1503': 6,
  '1504': 4,
  '1505': 4,
  '1506': 6,
  '1507': 6,
  '1508': 5,
  '1509': 4,
  '1510': 2,
  '1511': 7,
  '1512': 1,
  '1513': 5,
  '1514': 4,
  '1515': 6,
  '8009': 5,
}
export function auto4UltPriority(id: string, furnace = false) {
  return id === '1507' && furnace ? 4 : ultTier[id]
}
export function auto4Ult(
  id: string,
  ctx: { transformed?: boolean; ally?: boolean; energy?: number } = {},
) {
  if ((id === '1503' || id === '1512') && ctx.ally === false) return false
  if (id === '1506' && ctx.transformed) return false
  // 外层仍要检查装备、敌方行动锁、死亡、形态与技能自身的门槛。
  const need = id === '1505' ? 240 : id === '1506' ? 60 : id === '1511' ? 8 : 0
  return ctx.energy === undefined || ctx.energy + 1e-8 >= need
}

function best(indices: readonly number[], score: (j: number) => number[]) {
  let winner = -1
  let high: number[] = []
  for (const j of indices) {
    const row = score(j)
    if (winner < 0) {
      winner = j
      high = row
      continue
    }
    for (let k = 0; k < row.length; k++) {
      if (row[k] === high[k]) continue
      if (row[k] > high[k]) {
        winner = j
        high = row
      }
      break
    }
  }
  return winner
}

function offensive(u: Unit) {
  if (u.p.role === '输出' || u.id === '1510') return 3
  if (u.id === '1504' || u.id === '1507' || u.id === '1409') return 2
  if (u.p.role === '削弱') return 1
  return 0
}

export type Auto4Recipients = {
  preferred?: number
  speed?: (j: number) => number
  boostedRin?: boolean
  attack?: (j: number) => number
  gilSkill?: boolean
}
export function auto4Recipient(
  team: readonly Unit[],
  source: number,
  available: readonly number[],
  ctx: Auto4Recipients = {},
) {
  const id = team[source]?.id
  if (!['8009', '1503', '1511', '1512', '1306', '1313'].includes(id)) return
  const choices = available.filter((j) => j !== source)
  if (id === '1306' || id === '1313') {
    if (!choices.some((j) => team[j].c.release.startsWith('4.'))) return
    if (id === '1306' && ctx.boostedRin != null) {
      const rin = choices.find((j) => team[j].id === '1508'),
        archer = choices.find((j) => team[j].id === '1015')
      if (rin !== undefined && archer !== undefined) return ctx.boostedRin ? rin : archer
    }
  }
  return best(choices, (j) => {
    const v = team[j],
      joy = Number(v.c.path === '欢愉'),
      damage = offensive(v)
    if (id === '1306') {
      // 花火优先银狼与火花组合中的银狼，其余同档才读施放前的有效攻击力。
      const wolf = v.id === '1506' && choices.some((k) => team[k].id === '1501')
      // 双输出录像中没有拉尚未解锁战技的吉尔。此为拟合项，解锁后恢复常规比较。
      const skillLocked = v.id === '1509' && ctx.gilSkill === false
      const tied = choices.some((k) => k !== j && offensive(team[k]) === damage)
      const attack = tied ? (ctx.attack?.(j) ?? v.atk) : v.atk
      return [Number(wolf), damage, Number(!skillLocked), attack, Number(j === ctx.preferred)]
    }
    const fallback = [damage, v.atk, Number(j === ctx.preferred)]
    if (id === '1512')
      return [Number(damage > 1), Number(auto4Energy(v)), -(ctx.speed?.(j) ?? v.spd), ...fallback]
    if (id === '1503') return [Number(v.id === '1506'), damage, joy, ...fallback.slice(1)]
    // 玩家对照中，欢愉主先点阿哈，其次银狼 LV.999、火花，和阿哈是否已升格无关。
    if (id === '8009')
      return [
        Number(v.id === '1511'),
        Number(v.id === '1506'),
        Number(v.id === '1501'),
        joy,
        ...fallback,
      ]
    if (id === '1511') return [joy, ...fallback]
    return [Number(v.id === '1506' && choices.some((k) => team[k].id === '1501')), ...fallback]
  })
}

export function auto4Target(
  f: EncounterState,
  id: string,
  action: Action,
  ctx: { bait?: number; scar?: number; enhanced?: boolean } = {},
) {
  if ((f.target.priority ?? 'auto') !== 'auto' || action === 'follow') return
  const blast =
    (action === 'skill' && ['1501', '1505', '1509', '1514'].includes(id)) ||
    (action === 'basic' && (id === '1502' || (id === '1514' && ctx.enhanced)))
  const marked = id === '1504' ? ctx.bait : id === '1514' ? ctx.scar : undefined
  if (!blast && marked === undefined) return
  const choices = f.selectable()
  if (choices.length < 2) return choices[0]
  if (id === '1504' && marked !== undefined && choices.includes(marked)) return marked
  const living = f.enemyPositions()
  return best(choices, (j) => {
    const x = f.foes[j],
      pos = living.indexOf(j)
    const cover = Number(choices.includes(living[pos - 1])) + Number(choices.includes(living[pos + 1]))
    return [
      blast ? cover : 0,
      Number(j === marked),
      Number(!f.boss.locked(j)),
      Number(x.target.rank === 'elite'),
      -Math.abs(pos - (living.length - 1) / 2),
      -x.hp,
    ]
  })
}
