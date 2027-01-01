import type { MemoField, MemoHit } from './memosprite'
import type { Config, Unit } from './model'
import { markWarehouse, warehouse } from './warehouse'
import type { SurvivalDebt, SurvivalProjection } from './optimistic'
import type { RoleMeter } from './roleMeter'
import { mainStats } from './relicTypes'
import { roll } from './math'
import { TurnCounter } from './turns'
import { skillParams, type Skill } from './eidolonData'

type Action = 'basic' | 'skill' | 'ult' | 'follow'
type Loss = 'cost' | 'hit' | 'share'
export type SurvivalHooks = {
  sprites?: MemoField
  hpBonus?: (i: number) => number
  shieldBonus?: (i: number) => number
  incomingHeal?: (i: number) => number
  zeroDefense?: (i: number) => boolean
  divert?: (i: number, n: number) => number
  rescue?: (i: number) => boolean
  skillPoints?: () => number
  locked?: (slot: number) => boolean
  selectable?: (slot: number) => boolean

  damageReduction?: (i: number) => number
  halfHpReduction?: () => number
  barrier?: (i: number) => boolean
  healBonus?: (i: number, j: number) => number
  absent?: (i: number) => boolean
  taunt?: () => number
  resBonus?: (i: number) => number
  healCap?: (slot: number) => number
  atk?: (slot: number) => number
  defPct?: (slot: number) => number
  vulnerability?: (slot: number) => number
  ehr?: (slot: number) => number
  tauntPct?: (slot: number) => number
  enemyRes?: () => number
  charge?: (slot: number, base: number, scaled: boolean) => void
  onLose?: (slot: number, amount: number, kind: Loss) => void
  onHeal?: (source: number, target: number, actual: number, nominal: number) => void
  advance?: (i: number, pct: number) => void
  enemies?: () => number[]
  onStrike?: (target: number, fortified: boolean) => void
  endStrike?: () => void
  blockControl?: (i: number) => boolean
  onCleanse?: (source: number, target: number) => boolean
  canAct?: (slot: number) => boolean
  onShield?: (source: number, target: number, amount: number) => void
  note?: (title: string, detail: string) => void
}

export type Strike = {
  memoHits?: MemoHit[]
  shared?: { target: number; damage: number; absorbed: number }
  target: number
  damage: number
  absorbed: number
  bonusEnergy?: number[]
  fullEnergy?: number
}

/** raw 是防御前整招主位伤害，side 是邻位相对倍率。弹射的 targets 与 hits 一一对应。 */
export type EnemyAttack = {
  primaryHit?: { slot: number; raw: number }
  fixedTarget?: boolean
  ignoreDefense?: boolean
  kind: 'single' | 'blast' | 'aoe' | 'bounce'
  raw: number
  target?: number
  targets?: readonly number[]
  sweep?: readonly number[]
  side?: number
  energy?: number
  sideEnergy?: number
  hits?: readonly number[]
}
type DirectHit = Strike & { energy: number }
export type BatchStrike = {
  memoHits?: MemoHit[]
  target: number
  hits: DirectHit[]
  damage: number
  absorbed: number
  bonusEnergy: number[]
  fullEnergy: number[]
}

type HealKind = 'skill' | 'ult' | 'talent' | 'hot'
export type MoonState = { waiting: number; due: number }

const timers = [
  'marchTurns',
  'gepardTurns',
  'claraTurns',
  'claraOpening',
  'fireOpeningTurns',
  'natTurns',
  'lynxTurns',
  'responseTurns',
  'vigorTurns',
  'overflowTurns',
  'openingDef',
  'wildfire',
  'amber',
  'fireWard',
  'fireTurns',
  'matrix',
  'provision',
  'field',
  'rescue',
  'coneDef',
  'coneHeal',
  'drakeTurns',
  'fortifiedTurns',
  'silverShieldTurns',
  'memoryTurns',
  'memoryCooldown',
  'natExtra',
  'lynxAttack',
  'luochaTurns',
  'extraMarchTurns',
  'bailuSelf',
  'bailuBonus',
  'huoBonus',
  'arlan',
  'stance',
] as const
const singleHit = [1] as const
const controlTraces = new Set(['1013', '1107', '1109', '1110', '1213', '1217'])
type Timer = (typeof timers)[number]

function status() {
  return {
    active: false,
    // 每名角色只登记实际获得的效果。回合进入后刷新过的效果不在本次离场时扣减。
    tracked: [] as Timer[],
    entered: [] as Timer[],
    march: 0,
    marchTurns: 0,
    taunt: false,
    gepard: 0,
    gepardTurns: 0,
    claraTurns: 0,
    claraOpening: 0,
    fireOpeningTurns: 0,
    fireOpening: 0,
    usedTechnique: false,
    natTurns: 0,
    lynxTurns: 0,
    responseTurns: 0,
    responseHP: 0,
    vigorTurns: 0,
    vigorCount: 0,
    overflowTurns: 0,
    overflowHP: 0,
    openingDef: 0,
    wildfire: 0,
    amber: 0,
    fireWard: 0,
    fire: 0,
    fireTurns: 0,
    matrix: 0,
    provision: 0,
    field: 0,
    rescue: 0,
    drake: 0,
    drakeTurns: 0,
    fortified: 0,
    fortifiedTurns: 0,
    silverShield: 0,
    silverShieldTurns: 0,
    memory: 0,
    memoryTurns: 0,
    memoryCooldown: 0,
    natExtra: 0,
    lynxAttack: 0,
    lynxFlat: 0,
    ward: false,
    luochaTurns: 0,
    luocha: 0,
    extraMarch: 0,
    extraMarchTurns: 0,
    bailuSelf: 0,
    bailuBonus: 0,
    bailuStacks: 0,
    huoBonus: 0,
    arlan: 0,
    stance: 0,
    claraGuard: false,
    bladeStacks: 0,
    coneDef: 0,
    coneHeal: 0,
    fieldAtStart: false,
    gepardAttack: 0,
    fireAttack: false,
  }
}

function four(u: Unit, id: string) {
  return u.mode === 'gear' && u.set1 === id && u.set2 === id
}

/** 每场独立的存活状态。外部引擎负责行动排队、消耗战技点及结算回能。 */
export class Survival {
  /** 按需挂载，由战斗调度在统计窗口结束时移除。 */
  declare public roleMeter?: RoleMeter
  /** 争议机制的对照口径，每项只有显式为 true 才改变默认规则。 */
  public rules: Partial<Record<string, boolean>> = {}
  readonly hp: number[]
  readonly max: number[]
  collectiveShield = 0
  readonly shield: number[]
  healed = 0
  taken = 0
  private readonly buffs: ReturnType<typeof status>[]
  private readonly nat: number
  private readonly lynx: number
  private readonly bailu: number
  private gepardSaved = false
  private bailuSaved = 0
  private natSaved = false
  private huohuoSaved = 0
  private matrixSaved = false
  private matrixWard = false
  private wardAction?: number
  private matrixLedger = 0
  private fireDefense = 0
  private readonly march: number
  private readonly gepard: number
  // enemyIndex 为当前敌人的稳定槽位，轮换时由调度器同步。
  enemyIndex = 0
  private readonly luochaDebuff = new Map<number, TurnCounter>()
  private luochaPrepared = false
  private bounceOrdinal = 0
  hooks: SurvivalHooks = {}
  private readonly fu: number
  private readonly luocha: number
  private readonly huohuo: number
  private readonly trailblazer: number
  private cleanses = 0
  private opened = false
  private fuCharges = 1
  private matrixHP = 0
  private flowers = 0
  private magma = 0
  private freeBasic = false
  private readonly taunts = new Set<number>()
  private provokeOrdinal = 0
  private wildfireReduction = 0
  private polluxHP?: { amount: number; turns: number }[]
  readonly survivalDebt?: SurvivalDebt
  private readonly projected?: number
  private shortfall = 0
  declare private moonConfig?: Config
  declare moonState?: MoonState

  // 遐蝶 3.2 月茧之庇。Avatar_GlobalSkill_Castorice_00_Ability 的 Insert 置 1 生命，
  // DeathTime 在本人第二次 OnPhase1 强制倒下，实际回血或新盾可提前解除。
  // https://wiki.biligame.com/sr/遐蝶
  watchMoon(cfg: Config, prior?: MoonState) {
    if (this.survivalDebt || !warehouse(cfg)) return
    this.moonConfig = cfg
    if (prior) this.moonState = { ...prior }
  }

  // 整招结束、原有救援都处理完后再分配唯一一次机会。生命置 1 不制造治疗，
  // 后续攻击仍可直接击倒角色。触发标记与独立换波的下一组共享。
  resolveMoon(slots: readonly number[]) {
    const cfg = this.moonConfig
    if (!cfg) return
    const state = warehouse(cfg)!
    if (state.moonUsed) return
    let mask = 0
    for (const i of slots) if (!this.alive(i)) mask |= 1 << i
    if (!mask) return
    markWarehouse(cfg, 'moon')
    if (!state.moon) return
    state.moonUsed = true
    this.moonState = { waiting: mask, due: 0 }
    for (let i = 0; i < this.hp.length; i++) {
      if (!(mask & (1 << i))) continue
      this.hp[i] = 1
      this.hooks.note?.('月茧之庇', this.team[i].c.name + ' · 保留 1 点生命，暂缓倒下')
    }
  }

  private releaseMoon(i: number, down = false) {
    const moon = this.moonState
    const bit = 1 << i
    if (!moon || !((moon.waiting | moon.due) & bit)) return
    moon.waiting &= ~bit
    moon.due &= ~bit
    if (!down) this.hooks.note?.('解除月茧', this.team[i].c.name + ' · 获得生命或护盾')
  }

  // 只在自然回合入口、持续治疗之前检查。追击、终结技和额外行动不消耗窗口。
  moonTurn(i: number, onLethal: (i: number) => void) {
    const moon = this.moonState
    if (!moon) return false
    const bit = 1 << i
    if (moon.waiting & bit) {
      moon.waiting &= ~bit
      moon.due |= bit
      return false
    }
    if (!(moon.due & bit)) return false
    moon.due &= ~bit
    this.hooks.note?.('月茧到期', this.team[i].c.name + ' · 未获救援，进入濒死判定')
    this.hp[i] = 0
    this.resolveUnsharedLethal(i, 0, onLethal)
    if (i === this.fu && !this.alive(i) && this.matrixHP) this.closeMatrix()
    return true
  }

  // 乐观试跑先结算真实免死、复活和机制负载。只有仍会倒下的主输出可以借到 1 HP。
  private settleDebt(i: number) {
    const debt = this.survivalDebt
    if (i !== this.projected || !debt || !this.shortfall) return
    const need = this.shortfall
    this.shortfall = 0
    if (this.alive(i)) return
    debt.remaining += need
    debt.peak = Math.max(debt.peak, debt.remaining)
    if (debt.remaining > debt.limit) debt.exceeded = true
    if (!debt.exceeded) this.hp[i] = 1
    this.hooks.note?.(
      '生存试算',
      this.team[i].c.name + (debt.exceeded ? ' 超限 ' : ' 欠血 ') + debt.remaining.toFixed(1),
    )
  }

  enablePolluxOverload() {
    this.polluxHP ??= this.team.map(() => ({ amount: 0, turns: 0 }))
  }
  polluxStruggling(i: number) {
    return (this.polluxHP?.[i]?.amount ?? 0) > 1e-8
  }
  polluxStatus(i: number) {
    const overload = this.polluxHP?.[i]
    return overload && this.polluxStruggling(i)
      ? '垂死挣扎 ' + overload.turns + ' 回合 · 负载生命 ' + Math.round(overload.amount)
      : undefined
  }
  polluxStartTurn(i: number) {
    if (this.polluxStruggling(i) && --this.polluxHP![i].turns === 0) this.polluxFatal(i)
  }
  polluxFatal(i: number) {
    if (!this.polluxStruggling(i) || !this.alive(i)) return false
    const overload = this.polluxHP![i]
    const amount = overload.amount + this.hp[i]
    overload.amount = overload.turns = 0
    this.decay(i, amount, false, 'fatal')
    this.hooks.note?.('垂死挣扎', this.team[i].c.name + ' · 负载生命触发致命衰亡')
    return true
  }
  private polluxRepay(i: number, amount: number) {
    const overload = this.polluxHP?.[i]
    if (!overload) return amount
    const repay = Math.min(overload.amount, amount)
    overload.amount -= repay
    if (!overload.amount) overload.turns = 0
    return amount - repay
  }
  private hpDamage(i: number, amount: number, fatal = false) {
    const overload = this.polluxHP?.[i]
    const available = Math.max(0, this.hp[i] - (overload && !fatal ? 1 : 0))
    if (overload && !fatal && amount > available) {
      if (!overload.amount) overload.turns = 3
      overload.amount += amount - available
    }
    if (i === this.projected && !fatal && !overload && amount >= available && amount > 0) {
      // 同一招多段伤害共同结算一次濒死。归零之后的段仍计入真实缺口。
      this.shortfall = (this.shortfall || 1) + amount - available
      return amount
    }
    const damage = Math.min(available, amount)
    // 再次濒死会结束原来的月茧。即使变身等机制直接重置了生命，也不再保留旧倒计时。
    if (this.moonState && damage > 0 && damage >= this.hp[i]) this.releaseMoon(i, true)
    return damage
  }

  constructor(
    private readonly team: Unit[],
    private readonly seed: number,
    private readonly sample: number,
    survival?: SurvivalProjection,
  ) {
    if (survival) {
      this.projected = team.findIndex((u) => u.id === survival.carry)
      if (this.projected < 0 || !Number.isFinite(survival.limit) || survival.limit < 0)
        throw Error('无效的主输出生存额度')
      const max = (team[this.projected].baseHp * mainStats.hpPct * 2) / 100
      this.survivalDebt = {
        peak: 0,
        remaining: 0,
        limit: Math.min(survival.limit, max),
        exceeded: false,
      }
    }
    this.hp = team.map((u) => u.hp)
    this.max = [...this.hp]
    this.shield = team.map(() => 0)
    this.buffs = team.map(status)
    this.march = team.findIndex((u) => u.id === '1001')
    this.gepard = team.findIndex((u) => u.id === '1104')
    this.nat = team.findIndex((u) => u.id === '1105')
    this.lynx = team.findIndex((u) => u.id === '1110')
    this.bailu = team.findIndex((u) => u.id === '1211')
    this.fu = team.findIndex((u) => u.id === '1208')
    this.luocha = team.findIndex((u) => u.id === '1203')
    this.huohuo = team.findIndex((u) => u.id === '1217')
    this.trailblazer = team.findIndex((u) => u.id === '8003')
  }

  private rank(i: number) {
    return this.team[i]?.eidolon ?? 0
  }
  private params(i: number, action: Skill) {
    return skillParams(this.team[i].id, this.rank(i), action, false, this.team[i].training)
  }
  private get hasProvision() {
    return this.alive(this.huohuo) && this.buffs[this.huohuo].provision > 0
  }
  private get hasField() {
    return this.alive(this.luocha) && this.buffs[this.luocha].field > 0
  }
  private get provoked() {
    return this.taunts.has(this.enemyIndex)
  }
  get starResistance() {
    return this.luochaDebuff.get(this.enemyIndex)?.turns ? 20 : 0
  }
  get starDebuffs() {
    return Number(this.hasField && this.rank(this.luocha) >= 4) + Number(this.starResistance > 0)
  }
  get fuUltFlat() {
    return this.rank(this.fu) >= 6 ? 2 * Math.min(this.matrixLedger, 1.2 * this.max[this.fu]) : 0
  }

  /** 只返回星魂对现有面板的增量，穷观阵原有的 12 点暴击率仍由战斗层负责。 */
  star(i: number) {
    return { speed: this.starSpeed(i), ...this.starOffense(i), res: this.starRes(i) }
  }
  // 速度、进攻属性与效果抵抗的触发点不同。只读实际需要的一组，避免为每次查速遍历队友抗性。
  starSpeed(i: number) {
    return this.hasProvision && this.rank(this.huohuo) >= 1 ? this.team[i].c.spd * 0.12 : 0
  }
  starOffense(i: number) {
    const b = this.buffs[i],
      matrix = this.matrixActive
    return {
      crit: matrix && this.rank(this.fu) >= 3 ? 1.2 : 0,
      cd: matrix && this.rank(this.fu) >= 1 ? 30 : 0,
      bonus: (b.bailuBonus ? 10 * b.bailuStacks : 0) + (b.huoBonus ? 50 : 0),
    }
  }
  starRes(i: number) {
    return (
      (this.hooks.resBonus?.(i) ?? 0) +
      (this.alive(this.gepard) && this.rank(this.gepard) >= 4 ? 20 : 0) +
      (this.buffs[i].responseTurns && this.rank(this.lynx) >= 6 ? 30 : 0)
    )
  }
  resistOnce(i: number) {
    const b = this.buffs[i]
    if (!this.alive(i) || !b.ward || !b.responseTurns) return false
    b.ward = false
    return true
  }
  /** 仅对指定类型生效，独立于效果抵抗。数值为百分点。 */
  controlRes(i: number) {
    const id = this.team[i]?.id
    return id === '1203' ? 70 : controlTraces.has(id) ? 35 : 0
  }
  dotRes(i: number) {
    return this.team[i]?.id === '1008' ? 50 : 0
  }
  /** 同一控制技能的所有目标传同一个序号。穷观阵一次抵抗整招，玲可一次抵抗个人的一种负面。 */
  resistDebuff(i: number, control = false, ordinal?: number) {
    if (!this.alive(i)) return false
    if (control && this.hooks.blockControl?.(i)) return true
    if (control && this.matrixActive) {
      if (ordinal !== undefined && this.wardAction === ordinal) return true
      if (this.matrixWard) {
        this.matrixWard = false
        this.wardAction = ordinal
        this.hooks.note?.('穷观阵免控', '本次控制技能对全队无效')
        return true
      }
    }
    return this.resistOnce(i)
  }
  swordStance(i: number) {
    if (this.team[i]?.id === '1206' && this.rank(i) >= 2) this.grant(i, 'stance', 1)
  }
  applyLuocha(index: number) {
    if (this.rank(this.luocha) < 6) return
    const t = this.luochaDebuff.get(index) ?? new TurnCounter()
    t.set(2)
    this.luochaDebuff.set(index, t)
  }
  private lowerResistance() {
    if (this.rank(this.luocha) >= 6)
      for (const index of this.hooks.enemies?.() ?? [this.enemyIndex]) this.applyLuocha(index)
  }
  beginEnemy() {
    this.luochaDebuff.get(this.enemyIndex)?.enter()
  }
  clearEnemy() {
    this.taunts.delete(this.enemyIndex)
    this.luochaDebuff.delete(this.enemyIndex)
  }
  newWave() {
    this.collectiveShield = 0
    this.enemyIndex = 0
    this.wardAction = undefined
    this.taunts.clear()
    this.luochaDebuff.clear()
    this.luochaPrepared = false
    for (let i = 0; i < this.team.length; i++) {
      const u = this.team[i]
      if (u.passive === '23011' && this.alive(i)) this.restoreLost(i, (75 + 5 * u.rank) / 100)
    }
  }
  private restoreLost(source: number, ratio: number) {
    for (let j = 0; j < this.team.length; j++) {
      const missing = this.max[j] - this.hp[j]
      if (missing > 0 && this.alive(j)) this.restore(j, missing * ratio, source)
    }
  }
  /** 绑定外部能力值和事件监听之后、开场插入动作之前执行。 */
  open() {
    if (this.opened) return
    this.opened = true
    // 独立开战沿用上一组的阵亡状态。先按存活来源汇总，再对仍在场的受益者发放。
    const bronya = this.team.some((u, i) => u.id === '1101' && this.alive(i))
    for (const [i, u] of this.team.entries())
      if (this.alive(i) && u.passive === '21023')
        this.wildfireReduction = Math.max(this.wildfireReduction, 6 + 2 * u.rank)
    for (let i = 0; i < this.team.length; i++) {
      if (!this.alive(i)) continue
      if (bronya) this.grant(i, 'openingDef', 2)
      if (this.wildfireReduction) this.grant(i, 'wildfire', 5)
      const u = this.team[i]
      if (i === this.trailblazer && this.rank(i) >= 4) this.magma = 4
      if (u.id === '1008' && this.rank(i) >= 4) this.grant(i, 'arlan', 2)
      if (u.id === '1104') this.buffs[i].gepardAttack = this.defense(i) * 0.35
      if (i === this.huohuo) {
        this.renewal(2)
        this.hooks.charge?.(i, 30, false)
        this.hooks.note?.('藿藿入场', '恢复 30 能量，禳命持续 ' + this.buffs[i].provision + ' 回合')
      }
      if (u.passive === '21023' || u.passive === '23011') {
        this.restoreLost(i, ((u.passive === '21023' ? 25 : 75) + 5 * u.rank) / 100)
      }
    }
    this.marchOpening()
  }

  private marchOpening() {
    if (!this.alive(this.march) || this.rank(this.march) < 2) return
    const target = this.lowest()
    if (target >= 0) {
      this.grantShield(this.march, target, 'extraMarch', this.defense(this.march) * 0.24 + 320, 3)
      this.hooks.note?.('三月七 · 入场护盾', this.team[target].c.name + ' · 3 回合')
    }
  }

  /** 单次入场，不扣战技点，不占普通行动，也不套用主动战技的回能。 */
  technique(i: number) {
    if (!this.alive(i) || this.buffs[i].usedTechnique) return
    this.buffs[i].usedTechnique = true
    const id = this.team[i].id
    switch (id) {
      case '1104':
        for (let j = 0; j < this.team.length; j++)
          if (this.alive(j)) this.grantShield(i, j, 'gepard', this.defense(i) * 0.24 + 150, 2)
        break
      case '1107':
        // 秘技只有受击权重增益，不能借用终结技的减伤和强化反击。
        this.grant(i, 'claraOpening', 2)
        break
      case '1110':
        for (let j = 0; j < this.team.length; j++) if (this.alive(j)) this.grant(j, 'lynxTurns', 2)
        break
      case '1203':
        this.flowers = 0
        this.grant(i, 'field', 2)
        break
      case '1208':
        this.activateMatrix(i, 2)
        break
      case '1211':
        for (let j = 0; j < this.team.length; j++)
          if (this.alive(j)) {
            this.grant(j, 'vigorTurns', 2)
            this.buffs[j].vigorCount = 3
          }
        break
      case '8001':
        // 此治疗发生在进入战斗之前，不触发战斗内的治疗计数。
        for (let j = 0; j < this.team.length; j++) this.restore(j, this.max[j] * 0.15, i, false)
        break
      case '8003':
        this.grantShield(i, i, 'fireOpening', this.defense(i) * 0.3 + 384, 1)
        break
    }
  }

  private activateMatrix(i: number, turns: number) {
    this.matrixWard = true
    this.wardAction = undefined
    this.matrixHP = (this.max[i] - this.matrixHP) * this.params(i, 'skill')[3]
    this.grant(i, 'matrix', turns)
    for (let k = 0; k < this.team.length; k++) this.resize(k)
  }

  defense(i: number) {
    if (this.hooks.zeroDefense?.(i)) return 0
    const u = this.team[i],
      b = this.buffs[i]
    const base = u.baseDef
    let pct = this.hooks.defPct?.(i) ?? 0
    if (i === this.trailblazer) pct += this.fireDefense * 10
    if (b.openingDef) pct += 20
    if (b.coneDef) pct += 20 + 4 * u.rank
    if (u.passive === '20003' && this.fraction(i) < 0.5) pct += 12 + 4 * u.rank
    return Math.max(0, u.def + (base * pct) / 100)
  }

  /** 攻击力的固定增量。杰帕德在本人回合开始快照，火主加攻只保留本回合。 */
  atkBonus(i: number) {
    const b = this.buffs[i]
    return (
      b.gepardAttack +
      (b.fireAttack ? this.team[i].baseAtk * 0.15 : 0) +
      (b.lynxAttack ? b.lynxFlat : 0) +
      (this.hasField && this.rank(this.luocha) >= 1 ? this.team[i].baseAtk * 0.2 : 0)
    )
  }

  fireEnhanced(i: number) {
    return i === this.trailblazer && this.alive(i) && (this.freeBasic || this.magma >= 4)
  }

  get matrixActive() {
    return this.alive(this.fu) && this.buffs[this.fu].matrix > 0
  }

  /** 受击外的生命消耗穿透盾，不触发受击回能、减伤或阵内分摊。 */
  lose(i: number, amount: number) {
    if (!this.alive(i) || !(amount > 0)) return 0
    const lost = Math.min(Math.max(0, this.hp[i] - 1), amount)
    if (lost > 0) {
      this.hp[i] -= lost
      this.recordLoss(i, lost, 'cost')
      this.emergency(i)
    }
    return lost
  }

  private recordLoss(i: number, lost: number, kind: Loss) {
    if (this.buffs[this.fu]?.matrix && this.rank(this.fu) >= 6)
      this.matrixLedger = Math.min(this.matrixLedger + lost, 1.2 * this.max[this.fu])
    const b = this.buffs[i]
    if (
      this.team[i].id === '1205' &&
      this.rank(i) >= 4 &&
      this.alive(i) &&
      b.bladeStacks < 2 &&
      this.hp[i] <= 0.5 * this.max[i] &&
      this.hp[i] + lost > 0.5 * this.max[i]
    ) {
      b.bladeStacks++
      this.resize(i)
    }
    this.hooks.onLose?.(i, lost, kind)
  }

  /** scaled=false 用于设定生命值，跳过治疗量乘区。普通回复按来源与受益者加成结算。 */
  restore(i: number, amount: number, source = i, scaled = true) {
    if (!this.alive(i) || !this.alive(source) || !(amount > 0)) return 0
    if (scaled) return this.heal(source, i, amount, 'talent')
    return this.applyGain(i, amount, this.max[i] - this.hp[i])
  }

  private flower() {
    const i = this.luocha
    if (!this.alive(i) || this.buffs[i].field) return
    if (++this.flowers >= 2) {
      this.flowers = 0
      this.grant(i, 'field', 2)
      this.hooks.note?.('罗刹展开结界', '白花之刻 2 → 0，持续本人 2 回合')
    }
  }

  private prayer(j: number, automatic = false) {
    const i = this.luocha
    this.hooks.onCleanse?.(i, j)
    const skill = this.params(i, 'skill')
    const low = this.fraction(j) < 0.5
    const atk = this.hooks.atk?.(i) ?? this.team[i].atk + this.atkBonus(i)
    const actual = this.heal(i, j, skill[0] * atk + skill[1], 'skill')
    if (this.rank(i) >= 2 && !low) this.grantShield(i, j, 'luocha', atk * 0.18 + 240, 2)
    if (automatic) {
      this.grant(i, 'rescue', 2)
      this.hooks.charge?.(i, 30, true)
      this.hooks.note?.(
        '罗刹自动战技',
        this.team[j].c.name + ' · 恢复 ' + actual.toFixed(1) + '，不耗战技点',
      )
    }
    this.flower()
    return actual
  }

  private emergency(j: number) {
    if (!this.alive(j)) return
    if (
      j === this.fu &&
      this.fraction(j) <= 0.5 &&
      this.fuCharges > 0 &&
      this.hooks.canAct?.(j) !== false
    ) {
      this.fuCharges--
      const actual = this.restore(j, (this.max[j] - this.hp[j]) * this.params(j, 'talent')[2])
      this.hooks.note?.(
        '符玄生命回复',
        '恢复 ' + actual.toFixed(1) + ' · 剩余 ' + this.fuCharges + ' 次',
      )
    }
    if (
      this.alive(this.luocha) &&
      !this.buffs[this.luocha].rescue &&
      this.fraction(j) <= 0.5 &&
      this.hooks.canAct?.(this.luocha) !== false
    )
      this.prayer(j, true)
  }

  private renewal(turns: number) {
    this.grant(this.huohuo, 'provision', turns + Number(this.rank(this.huohuo) >= 1))
    this.cleanses = 6
  }
  private provision(actor: number) {
    const i = this.huohuo
    if (!this.alive(i) || !this.buffs[i].provision) return
    const t = this.params(i, 'talent')
    const base = this.max[i] * t[2] + t[4]
    const rescue = (j: number) => {
      this.heal(i, j, base, 'talent')
      if (this.cleanses > 0 && this.hooks.onCleanse?.(i, j)) this.cleanses--
      this.hooks.charge?.(i, 1, true)
    }
    const lowest = this.lowest()
    rescue(actor)
    rescue(lowest)
    for (let j = 0; j < this.team.length; j++) if (this.alive(j) && this.fraction(j) <= 0.5) rescue(j)
  }

  before(i: number, action: Action) {
    if (!this.alive(i)) return
    const u = this.team[i]
    this.buffs[i].fieldAtStart = this.alive(this.luocha) && this.buffs[this.luocha].field > 0
    if (action === 'skill' && u.passive === '22001') this.grant(i, 'coneHeal', 2)
    if (action === 'ult') {
      // 先给本次所有存活目标施加降抗，首段及本次击破都使用新抗性。
      if (i === this.luocha) {
        this.lowerResistance()
        this.luochaPrepared = true
      }
      this.provision(i)
      this.team.forEach((friend, k) => {
        if (friend.passive === '23017' && this.alive(k)) {
          const j = this.lowest()
          this.restore(j, (this.max[j] * (9 + friend.rank)) / 100, k)
        }
      })
      if (u.passive === '20010') this.restore(i, (this.max[i] * (15 + 3 * u.rank)) / 100)
    }
  }

  after(i: number, action: Action, attacked: boolean, broke = false, _killed = false) {
    if (!this.alive(i)) return
    const u = this.team[i],
      healer = this.luocha
    if (attacked && this.alive(healer) && this.buffs[i].fieldAtStart && this.buffs[healer].field) {
      const atk = this.hooks.atk?.(healer) ?? this.team[healer].atk + this.atkBonus(healer)
      const field = this.params(healer, 'talent')
      for (let j = 0; j < this.team.length; j++)
        this.restore(j, j === i ? atk * field[1] + field[3] : atk * 0.07 + 93, healer)
    }
    this.buffs[i].fieldAtStart = false
    if (i === this.trailblazer && action !== 'follow') {
      const stacking =
        this.rank(i) >= 6 && (action === 'ult' || (action === 'basic' && this.fireEnhanced(i)))
      if (stacking && !this.rules.shieldBeforeStack)
        this.fireDefense = Math.min(3, this.fireDefense + 1)
      if (action === 'basic') {
        if (this.fireEnhanced(i)) {
          if (this.freeBasic) this.freeBasic = false
          else this.magma -= 4
          this.restore(i, this.max[i] * 0.05)
        } else this.magma = Math.min(8, this.magma + 1)
      }
      const talent = this.params(i, 'talent')
      const strength =
        this.defense(i) * talent[0] + talent[3] + (this.rank(i) >= 2 ? this.defense(i) * 0.02 + 27 : 0)
      for (let j = 0; j < this.team.length; j++)
        if (this.alive(j)) this.grantShield(i, j, 'fire', strength, 2)
      if (stacking && this.rules.shieldBeforeStack) this.fireDefense = Math.min(3, this.fireDefense + 1)
    }
    if (u.passive === '20017' && broke) this.restore(i, (this.max[i] * (10 + 2 * u.rank)) / 100)
    if (u.passive === '21028' && (action === 'basic' || action === 'skill')) {
      for (let j = 0; j < this.team.length; j++)
        this.restore(j, (this.max[j] * (1.5 + 0.5 * u.rank)) / 100, i)
    }
  }

  endEnemy() {
    this.taunts.delete(this.enemyIndex)
    this.luochaDebuff.get(this.enemyIndex)?.leave()
  }

  alive(i: number) {
    return i >= 0 && this.hp[i] > 0
  }

  anyAlive() {
    for (let i = 0; i < this.hp.length; i++) if (this.hp[i] > 0) return true
    return false
  }

  fraction(i: number) {
    return this.alive(i) ? this.hp[i] / this.max[i] : 0
  }

  lowest() {
    let best = -1
    let ratio = 0
    for (let i = 0; i < this.hp.length; i++) {
      const hp = this.hp[i]
      if (!(hp > 0)) continue
      const fraction = hp / this.max[i]
      if (best < 0 || fraction < ratio) {
        best = i
        ratio = fraction
      }
    }
    return best
  }

  private weight(i: number) {
    if (!this.alive(i) || this.hooks.absent?.(i)) return 0
    const u = this.team[i],
      b = this.buffs[i]
    let percent = (u.id === '1104' ? 300 : 0) + (this.hooks.tauntPct?.(i) ?? 0)
    if (u.passive === '21009' || u.passive === '23005') percent += 200
    if (b.march > 0 && b.taunt) percent += 500
    if (b.responseTurns && (u.c.path === '存护' || u.c.path === '毁灭')) percent += 500
    if (b.claraTurns) percent += 500
    if (b.claraOpening) percent += 500
    return u.c.taunt * Math.max(0, 1 + percent / 100)
  }

  // 仅三拐一试算缩小随机抽取池。明确指定的目标和嘲讽在此之前处理。
  favorHealthy(pool: number[], blast = false) {
    if (!this.survivalDebt || pool.length < 2) return pool
    const healthy = pool.filter((i) => i >= 4 || this.fraction(i) >= 0.5)
    if (!healthy.length) {
      const max = Math.max(...pool.map((i) => this.fraction(i)))
      return pool.filter((i) => this.fraction(i) === max)
    }
    if (!blast) return healthy
    const living = this.team.flatMap((_, i) => (this.alive(i) && !this.hooks.absent?.(i) ? [i] : []))
    const lineup = this.hooks.sprites?.lineup(living) ?? living
    const weak = (j: number) => j >= 0 && j < 4 && this.fraction(j) < 0.5
    const exposure = healthy.map((i) => {
      const p = lineup.indexOf(i)
      return Number(weak(lineup[p - 1])) + Number(weak(lineup[p + 1]))
    })
    const least = Math.min(...exposure)
    return healthy.filter((_, i) => exposure[i] === least)
  }
  drawVictim(pool: number[], draw: number, remove = false) {
    const eligible = this.favorHealthy(pool)
    const victim = eligible[Math.floor(draw * eligible.length)]
    if (remove && victim !== undefined) pool.splice(pool.indexOf(victim), 1)
    return victim
  }

  chooseTarget(
    ordinal: number,
    excluded?: (slot: number) => boolean,
    kind: 'single' | 'blast' | 'fixed' = 'single',
  ) {
    const provoke = this.hooks.taunt?.() ?? -1
    if (provoke >= 0 && this.alive(provoke) && !excluded?.(provoke)) return provoke
    if (this.provoked && this.alive(this.trailblazer) && !excluded?.(this.trailblazer))
      return this.trailblazer
    if (this.survivalDebt && kind !== 'fixed') {
      const choices = this.team.flatMap((_, i) => (!excluded?.(i) && this.weight(i) > 0 ? [i] : []))
      const preferred = this.favorHealthy(choices, kind === 'blast')
      excluded = (i) => !preferred.includes(i)
    }
    let total = 0
    for (let i = 0; i < this.team.length; i++) if (!excluded?.(i)) total += this.weight(i)
    // 敌方攻击、白露弹射与队友暴击各用独立编号，绝不共用随调用次序移动的游标。
    let draw = roll(this.seed, this.sample, -1, ordinal, 0) * total
    for (let i = 0; i < this.team.length; i++) {
      if (excluded?.(i)) continue
      draw -= this.weight(i)
      if (draw < 0) return i
    }
    return -1
  }

  resize(i: number) {
    const b = this.buffs[i],
      ratio = this.fraction(i)
    const next =
      this.team[i].hp +
      (this.hooks.hpBonus?.(i) ?? 0) +
      b.responseHP +
      b.overflowHP +
      this.matrixHP +
      b.bladeStacks * this.team[i].baseHp * 0.2
    if (this.max[i] !== next) {
      // 当前按相同生命百分比跨越上限变化，既不制造有效治疗也不算受伤。
      this.max[i] = next
      this.hp[i] = next * ratio
    }
  }

  private get provisionFirst() {
    return this.rules.huohuoFirst ?? (this.huohuo >= 0 && this.fu >= 0 && this.huohuo < this.fu)
  }
  private addHP(i: number, amount: number) {
    const cap = Math.max(0, (this.max[i] * (this.hooks.healCap?.(i) ?? 100)) / 100 - this.hp[i])
    const actual = this.applyGain(i, amount, cap)
    this.healed += actual
    return actual
  }
  private applyGain(i: number, amount: number, cap: number) {
    const gain = this.polluxRepay(i, amount)
    const debt = this.survivalDebt
    let paid = 0
    if (i === this.projected && debt?.remaining && cap > 0 && this.alive(i) && gain > 0) {
      paid = Math.min(debt.remaining, gain)
      debt.remaining -= paid
    }
    const recovered = Math.min(cap, gain - paid)
    this.hp[i] += recovered
    if (this.moonState && recovered > 0) this.releaseMoon(i)
    return recovered + paid
  }

  fortify(i: number, j: number, n: number, cap: number) {
    const scale = four(this.team[i], '103') ? 1.2 : 1
    this.grantShield(i, j, 'fortified', Math.min(cap, n + this.buffs[j].fortified / scale), 3)
  }
  protectedByAventurine(i: number) {
    return this.buffs[i].fortified > 0
  }
  grantSilverShield(i: number) {
    if (!this.alive(i)) return
    const b = this.buffs[i]
    if (!b.silverShieldTurns) this.grant(i, 'silverShieldTurns', 2)
    b.silverShield += this.max[i] * 0.1
    this.shieldView(i)
    if (this.moonState) this.releaseMoon(i)
  }
  heal(source: number, j: number, raw: number, kind: HealKind, revive = false) {
    if (!this.alive(source) || (!revive && !this.alive(j))) return 0
    const u = this.team[source]
    let bonus =
      u.heal +
      (this.hooks.healBonus?.(source, j) ?? 0) +
      (this.buffs[source].coneHeal ? 13 + 3 * u.rank : 0)
    if (source === this.nat && this.fraction(j) <= 0.3) bonus += this.params(source, 'talent')[1] * 100
    if (source === this.lynx && this.rank(source) >= 1 && this.fraction(j) <= 0.5) bonus += 20
    if (source === this.luocha && this.rank(source) >= 2 && kind === 'skill' && this.fraction(j) < 0.5)
      bonus += 30
    if (source === this.bailu && this.buffs[source].bailuSelf) bonus += 15
    if (source === this.huohuo) {
      if (this.hasProvision && this.rank(source) >= 1) bonus += 20
      if (this.rank(source) >= 4 && (kind === 'skill' || kind === 'talent'))
        bonus += 80 * (1 - this.fraction(j))
    }
    if (
      (u.passive === '20001' && (kind === 'skill' || kind === 'ult')) ||
      (u.passive === '21000' && kind === 'ult')
    )
      bonus += 9 + 3 * u.rank
    if (u.passive === '21014')
      bonus += Math.min(12 + 3 * u.rank, (u.res + this.starRes(source)) * (0.3 + 0.03 * u.rank))
    const amount =
      raw *
      Math.max(0, 1 + bonus / 100) *
      (1 + (this.hooks.incomingHeal?.(j) ?? 0) / 100) *
      (this.team[j].id === '1205' ? 1.2 : 1)
    const actual = this.addHP(j, amount)
    this.roleMeter?.add(source, j, actual)
    const grantBonus = !this.rules.effectiveHeal || actual > 0
    if (grantBonus && source === this.bailu && this.rank(source) >= 4 && kind === 'skill') {
      this.buffs[j].bailuStacks = Math.min(3, this.buffs[j].bailuStacks + 1)
      this.grant(j, 'bailuBonus', 2)
    }
    if (grantBonus && source === this.huohuo && this.rank(source) >= 6) this.grant(j, 'huoBonus', 2)
    this.hooks.onHeal?.(source, j, actual, amount)
    if (source === this.bailu && amount > actual + 1e-8) {
      const b = this.buffs[j]
      this.grant(j, 'overflowTurns', 2)
      b.overflowHP = this.team[j].baseHp * 0.1
      this.resize(j)
    }
    return actual
  }

  drake(i: number, j: number, n: number, cap: number) {
    const scale = 1 + ((four(this.team[i], '103') ? 20 : 0) + (this.hooks.shieldBonus?.(i) ?? 0)) / 100
    this.grantShield(i, j, 'drake', Math.min(cap, n + this.buffs[j].drake / scale), 3)
  }
  shieldSource(i: number, j: number) {
    const b = this.buffs[j]
    if (!b || !this.team[i]) return false
    switch (this.team[i].id) {
      case '1414':
        return b.drake > 0
      case '1304':
        return b.fortified > 0
      case '1104':
        return b.gepard > 0
      case '1001':
        return b.march > 0
      case '8003':
        return b.fire > 0
    }
    return false
  }
  private shieldView(i: number) {
    const b = this.buffs[i]
    this.shield[i] = Math.max(
      b.march,
      b.extraMarch,
      b.luocha,
      b.gepard,
      b.fire,
      b.fireOpening,
      b.memory,
      b.drake,
      b.fortified,
      b.silverShield,
    )
  }

  private grantShield(
    i: number,
    j: number,
    kind:
      | 'march'
      | 'extraMarch'
      | 'luocha'
      | 'gepard'
      | 'fire'
      | 'fireOpening'
      | 'memory'
      | 'fortified'
      | 'drake',
    amount: number,
    turns: number,
  ) {
    const before = this.shield[j]
    const value =
      amount * (1 + ((four(this.team[i], '103') ? 20 : 0) + (this.hooks.shieldBonus?.(i) ?? 0)) / 100)
    this.buffs[j][kind] = value
    this.grant(j, `${kind}Turns`, turns)
    this.shieldView(j)
    if (this.moonState && value > 0) this.releaseMoon(j)
    this.hooks.onShield?.(i, j, value)
    // 护盾按最大值抵扣。刷新或叠加只记队友实际增加的保护额度。
    const gained = Math.max(0, this.shield[j] - before)
    this.roleMeter?.add(i, j, gained)
    return gained
  }

  private mitigate(i: number, raw: number, enemyLevel: number, ignoreDefense = false) {
    const u = this.team[i],
      b = this.buffs[i]
    const lv = 200 + 10 * enemyLevel
    let incoming = ignoreDefense ? Math.max(0, raw) : (Math.max(0, raw) * lv) / (lv + this.defense(i))
    let resistance = 0
    for (let j = 0; j < this.team.length; j++) {
      const owner = this.team[j]
      if (owner.passive === '21002' && this.alive(j)) resistance = Math.max(resistance, 7 + owner.rank)
    }
    incoming *= 1 - resistance / 100
    if (this.alive(this.fu)) incoming *= 1 - this.params(this.fu, 'talent')[0]
    if (this.hasField && this.rank(this.luocha) >= 4) incoming *= 0.88
    if (b.claraGuard) incoming *= 0.7
    if (b.stance) incoming *= 0.8
    if (u.id === '1107') incoming *= 0.9
    if (b.claraTurns) incoming *= 1 - this.params(i, 'ult')[3]
    if (b.vigorTurns) incoming *= 0.9
    if (b.amber) incoming *= 1 - this.params(i, 'skill')[0]
    if (b.fireWard) incoming *= 0.85
    if (b.wildfire) incoming *= 1 - this.wildfireReduction / 100
    if (u.mode === 'gear' && (u.set1 === '106' || u.set2 === '106')) incoming *= 0.92
    if (u.passive === '21009') incoming *= 1 - (14 + u.rank * 2) / 100
    if (u.passive === '24002' && this.shield[i] > 0) incoming *= 1 - (9 + u.rank * 3) / 100
    return incoming * Math.max(0, 1 + (this.hooks.vulnerability?.(i) ?? 0) / 100)
  }

  /** 二律背反的非致命伤害。公共盾先扣，个人盾同时扣，再按剩余值扣血。 */
  nonlethalHit(i: number, amount: number) {
    if (!this.alive(i) || !(amount > 0)) return { damage: 0, absorbed: 0 }
    const limit = this.collectiveShield + this.shield[i] + Math.max(0, this.hp[i] - 1)
    const result = this.absorb(i, Math.min(amount, limit))
    if (result.damage > 0) {
      this.recordLoss(i, result.damage, 'hit')
      this.emergency(i)
    }
    return result
  }

  shieldedLoss(i: number, amount: number, onLethal: (i: number) => void) {
    if (!this.alive(i) || !(amount > 0)) return { damage: 0, absorbed: 0 }
    const result = this.absorb(i, amount, true)
    this.recordLoss(i, result.damage, 'hit')
    this.resolveUnsharedLethal(i, result.damage, onLethal)
    return result
  }

  /** 一段伤害同时冲减所有独立护盾，实际吸收只取其中最大值。归零和复活统一留到整招结束。 */
  private absorb(i: number, incoming: number, unshared = false) {
    const b = this.buffs[i]
    // 神主日的全体护盾由全队共用一份，不能按人数重复计算。
    const collective = Math.min(this.collectiveShield, incoming)
    this.collectiveShield -= collective
    incoming -= collective
    const absorbed = Math.min(incoming, this.shield[i])
    if (this.shield[i] > 0) {
      for (const key of [
        'march',
        'extraMarch',
        'luocha',
        'gepard',
        'fire',
        'fireOpening',
        'drake',
        'fortified',
        'silverShield',
        'memory',
      ] as const)
        b[key] = Math.max(0, b[key] - incoming)
      this.shieldView(i)
    }
    const unshielded = incoming - absorbed
    const damage = this.hpDamage(
      i,
      unshared ? unshielded : (this.hooks.divert?.(i, unshielded) ?? unshielded),
    )
    this.hp[i] = Math.max(0, this.hp[i] - damage)
    this.taken += damage
    return { damage, absorbed: absorbed + collective }
  }

  private revive(i: number, matrixRescue: boolean, result: BatchStrike) {
    const b = this.buffs[i],
      u = this.team[i]
    const recover = (source: number, fraction: number) => {
      const restored = this.addHP(i, this.max[i] * fraction)
      this.roleMeter?.add(source, i, restored)
      this.hooks.onHeal?.(source, i, restored, restored)
      this.hooks.note?.(
        '免死生效',
        this.team[source].c.name + ' → ' + u.c.name + ' · 回复 ' + restored.toFixed(1),
      )
    }
    const provisionRescue =
      this.rank(this.huohuo) >= 2 &&
      this.huohuoSaved < 2 &&
      this.buffs[this.huohuo].provision > 0 &&
      (this.alive(this.huohuo) || this.huohuo === i)
    if (u.id === '1104' && !this.gepardSaved) {
      this.gepardSaved = true
      recover(i, this.params(i, 'talent')[0] + (this.rank(i) >= 6 ? 0.5 : 0))
      result.fullEnergy.push(i)
      if (this.rank(i) >= 6) this.hooks.advance?.(i, 100)
    } else if (u.id === '1008' && b.arlan) {
      b.arlan = 0
      recover(i, 0.25)
    } else if (matrixRescue && !(this.provisionFirst && provisionRescue)) {
      // 本次攻击开始时是否仍有 2 魂。第一位被救的队员只关闭下一次攻击的资格。
      this.matrixSaved = true
      recover(this.fu, 0.7)
    } else if (provisionRescue) {
      this.huohuoSaved++
      this.buffs[this.huohuo].provision--
      recover(this.huohuo, 0.5)
    } else if (
      this.alive(this.bailu) &&
      this.bailuSaved < (this.rank(this.bailu) >= 6 ? 2 : 1) &&
      this.hooks.canAct?.(this.bailu) !== false
    ) {
      this.bailuSaved++
      const t = this.params(this.bailu, 'talent')
      const restored = this.heal(this.bailu, i, t[2] * this.max[this.bailu] + t[3], 'talent', true)
      this.hooks.note?.('免死生效', '白露 → ' + u.c.name + ' · 回复 ' + restored.toFixed(1))
    }
  }

  /** 每人每招触发一次直接受击。生命消耗、分摊和持续伤害都不走此处。 */
  private afterStrike(hit: DirectHit, lethal: boolean, result: BatchStrike) {
    const i = hit.target
    if (!this.alive(i)) return
    const b = this.buffs[i],
      u = this.team[i]
    if (!lethal && b.vigorTurns && hit.damage > 0 && this.alive(this.bailu)) {
      const t = this.params(this.bailu, 'talent')
      this.heal(this.bailu, i, t[0] * this.max[this.bailu] + t[1], 'talent')
      if (--b.vigorCount === 0) {
        b.vigorTurns = 0
        this.finishVigor(i)
      }
    }
    if (u.id === '1107' && this.rank(i) >= 4) b.claraGuard = true
    if (i === this.nat) {
      if (this.rank(i) >= 1 && !this.natSaved && this.fraction(i) <= 0.3) {
        this.natSaved = true
        this.heal(i, i, this.max[i] * 0.15 + 400, 'talent')
      }
      if (this.rank(i) >= 4) this.hooks.charge?.(i, 5, true)
    }
    if (i === this.trailblazer) this.magma = Math.min(8, this.magma + 1)
    if (b.responseTurns && this.alive(this.lynx))
      result.bonusEnergy[this.lynx] += (2 * this.team[this.lynx].err) / 100
    if (u.passive === '23005') this.grant(i, 'coneDef', 1)
    if (u.passive === '24002' && !b.memoryCooldown && !this.shield[i]) {
      this.grantShield(i, i, 'memory', (this.max[i] * (12 + 4 * u.rank)) / 100, 2)
      this.grant(i, 'memoryCooldown', 3)
    }
  }

  strikeBatch(
    ordinal: number,
    attack: EnemyAttack,
    enemyLevel: number,
    onLethal?: (i: number) => void,
  ): BatchStrike {
    return this.incoming(ordinal, attack, enemyLevel, onLethal, false)
  }

  private incoming(
    ordinal: number,
    attack: EnemyAttack,
    enemyLevel: number,
    onLethal: ((i: number) => void) | undefined,
    dot: boolean,
  ) {
    const { kind, raw, side = 0.5, energy = 0, sideEnergy = energy } = attack
    const bouncing = kind === 'bounce'
    const sequence = bouncing ? attack.targets : undefined
    const weights = attack.hits ?? (sequence ? Array<number>(sequence.length).fill(1) : singleHit)
    if (
      !weights.length ||
      (sequence && weights.length !== sequence.length) ||
      !(
        raw >= 0 &&
        Number.isFinite(raw) &&
        side >= 0 &&
        Number.isFinite(side) &&
        energy >= 0 &&
        Number.isFinite(energy) &&
        sideEnergy >= 0 &&
        Number.isFinite(sideEnergy)
      )
    )
      throw new RangeError('敌方攻击参数错误：段数、倍率或回能无效')
    let sum = 0
    for (let k = 0; k < weights.length; k++) {
      const w = weights[k]
      if (!Number.isFinite(w) || w < 0) throw new RangeError('敌方攻击参数错误：段数、倍率或回能无效')
      sum += w
    }
    if (sum <= 0 || !Number.isFinite(sum)) throw new RangeError('敌方攻击分段权重之和必须为正数')
    // 固定本次攻击的存活快照。弹射和濒死结算不能使后半段改变目标集合。
    const living: number[] = []
    for (let j = 0; j < this.team.length; j++)
      if (this.alive(j) && !this.hooks.absent?.(j)) living.push(j)
    const requested =
      sequence?.[0] ??
      attack.target ??
      (kind === 'aoe'
        ? living[0]
        : this.chooseTarget(
            ordinal,
            undefined,
            attack.fixedTarget ? 'fixed' : kind === 'blast' && side > 0 ? 'blast' : 'single',
          ))
    const target = this.alive(requested) && !this.hooks.absent?.(requested) ? requested : -1
    const result: BatchStrike = {
      target,
      hits: [],
      damage: 0,
      absorbed: 0,
      bonusEnergy: Array<number>(this.team.length).fill(0),
      fullEnergy: [],
    }
    if (target < 0) return result
    const direct = new Array<DirectHit | undefined>(this.team.length)
    const touched: number[] = []
    const matrix = this.matrixActive
    // 分摊者和直接受击者使用同一份入场名单。连续弹射途中有人生命归零，
    // 不能让原本离场的符玄在濒死结算前重新加入本招分摊。
    const shareMatrix = matrix && living.includes(this.fu)
    const saveParty = matrix && !this.matrixSaved && this.rank(this.fu) >= 2
    const loss = Array<number>(this.team.length).fill(0)
    const field = dot ? undefined : this.hooks.sprites
    const full = field?.count ? field.lineup(living) : living
    const canPick =
      field &&
      full.length > living.length &&
      !attack.fixedTarget &&
      !this.provoked &&
      (this.hooks.taunt?.() ?? -1) < 0
    let main =
      canPick && kind !== 'aoe' ? field.draw(living, target, (i) => this.weight(i), ordinal) : target
    if (
      this.survivalDebt &&
      main >= 4 &&
      kind === 'blast' &&
      side > 0 &&
      !this.favorHealthy([main, target], true).includes(main)
    )
      main = target
    const bouncePool = this.survivalDebt && canPick && bouncing ? this.favorHealthy(full) : full
    const selected = kind === 'aoe' ? (attack.sweep?.slice() ?? full) : [main]
    const memoTotals = new Map<number, { n: number; en: number }>()
    if (main >= 4) result.target = -1
    if (kind === 'blast' && side > 0) {
      const k = full.indexOf(main)
      if (k > 0) selected.push(full[k - 1])
      if (k + 1 < full.length) selected.push(full[k + 1])
    }
    const consume = (row: Pick<Strike, 'damage' | 'absorbed' | 'target'>, raw: number) => {
      if (raw <= 0 || (!this.alive(row.target) && !(this.shortfall && row.target === this.projected)))
        return
      const { damage, absorbed } = this.absorb(row.target, raw)
      row.damage += damage
      row.absorbed += absorbed
      result.damage += damage
      result.absorbed += absorbed
      loss[row.target] += damage
    }
    // 防御与减伤按一次攻击的入场状态取值。每个受击者逐段消耗护盾与生命，
    // 一招结束后再合并同人的受击回调、免死和应急治疗，避免群攻击中顺序改变分摊。
    const beforeFortified =
      this.hooks.endStrike && !dot ? this.buffs.map((b) => b.fortified > 0) : undefined
    const shieldedByStar: boolean[] = []
    // 仅半血条件按段重读。其他减伤、护盾条件和防御仍取招式开始时的值。
    const extra = this.hooks.halfHpReduction?.() ?? 0
    const low = extra > 0 ? new Array<number>(this.team.length) : undefined
    const mitigation = this.team.map((_, i) => {
      const base = this.mitigate(i, 1, enemyLevel, attack.ignoreDefense)
      const reduction = this.hooks.damageReduction?.(i) ?? 0
      if (low) low[i] = base * Math.max(0, 1 - (reduction + extra) / 100)
      return base * Math.max(0, 1 - reduction / 100)
    })
    const factor = (i: number) => (low && this.fraction(i) <= 0.5 ? low[i] : mitigation[i])
    for (let k = 0; k < weights.length; k++) {
      const w = weights[k]
      if (!w) continue
      const share = w / sum
      const recipients = bouncing ? 1 : selected.length
      for (let j = 0; j < recipients; j++) {
        const i = bouncing
          ? k === 0
            ? main
            : canPick
              ? bouncePool[
                  Math.floor(roll(this.seed, this.sample, -391, ordinal, k) * bouncePool.length)
                ]
              : (sequence?.[k] ?? target)
          : selected[j]
        if (i >= 4 && field) {
          const row = memoTotals.get(i - 4) ?? { n: 0, en: 0 },
            sideHit = kind === 'blast' && i !== main
          row.n += raw * share * (sideHit ? side : 1)
          row.en += (sideHit ? sideEnergy : energy) * share
          memoTotals.set(i - 4, row)
          continue
        }
        if (bouncing && !living.includes(i)) continue
        let entry = direct[i]
        if (!entry) {
          entry = { target: i, energy: 0, damage: 0, absorbed: 0 }
          direct[i] = entry
          touched.push(i)
          result.hits.push(entry)
        }
        const adjacent = kind === 'blast' && i !== main
        if (!dot && !shieldedByStar[i] && this.hooks.barrier?.(i)) shieldedByStar[i] = true
        const base = attack.primaryHit?.slot === i ? attack.primaryHit.raw : raw
        const amount = (shieldedByStar[i] ? 0 : base) * share * (adjacent ? side : 1)
        entry.energy += (adjacent ? sideEnergy : energy) * share
        const split = shareMatrix && i !== this.fu
        consume(entry, amount * (split ? 0.35 : 1) * factor(i))
        if (split && raw > 0) {
          const shared = (entry.shared ??= { target: this.fu, damage: 0, absorbed: 0 })
          consume(shared, amount * 0.65 * factor(this.fu))
        }
      }
    }
    if (raw <= 0) return result
    if (field)
      for (const [i, row] of memoTotals) {
        const m = field.strike(i, row.n, enemyLevel, row.en, attack.ignoreDefense)
        if (m) {
          ;(result.memoHits ??= []).push(m)
          result.damage += m.damage
          result.absorbed += m.absorbed
          this.taken += m.damage
        }
      }
    if (shareMatrix && !direct[this.fu]) touched.push(this.fu)
    for (const i of touched) if (loss[i] > 0) this.recordLoss(i, loss[i], direct[i] ? 'hit' : 'share')
    if (!dot) {
      for (const { target: i } of result.hits) {
        this.hooks.onStrike?.(i, beforeFortified?.[i] ?? false)
        // 家人按一次攻击判定。允许净化本次攻击同时附带的状态，之后再检查反击资格。
        if (
          this.team[i].id === '1107' &&
          this.alive(i) &&
          roll(this.seed, this.sample, 1107, ordinal, 6201) < 0.35
        )
          this.hooks.onCleanse?.(i, i)
      }
      this.hooks.endStrike?.()
    }
    const lethal = touched.filter((i) => !this.alive(i) && !this.hooks.rescue?.(i))
    for (const i of lethal) onLethal?.(i)
    // 同招藿藿和队友均归零时，先处理禳命持有者本人，避免她站在末位时漏掉第二次机会。
    // 符玄与藿藿的队伍免死按站位从左至右取优先来源。
    const rescueOrder =
      (!saveParty || this.provisionFirst) && this.rank(this.huohuo) >= 2 && lethal.includes(this.huohuo)
        ? [this.huohuo, ...lethal.filter((i) => i !== this.huohuo)]
        : lethal
    for (const i of rescueOrder) this.revive(i, saveParty, result)
    // 传入 onLethal 时由调度器连同起爆和附加段一起结算。
    if (this.moonConfig && lethal.length && !onLethal) this.resolveMoon(lethal)
    if (this.shortfall && this.projected !== undefined) this.settleDebt(this.projected)
    if (matrix && !this.alive(this.fu)) this.closeMatrix()
    if (!dot) {
      for (const hit of result.hits) {
        if (hit.shared && this.rank(this.fu) >= 4 && this.alive(this.fu))
          this.hooks.charge?.(this.fu, 5, true)
        this.afterStrike(hit, lethal.includes(hit.target), result)
      }
    }
    const sharedHit = matrix && result.hits.some((x) => x.shared)
    if (sharedHit) {
      const shared = result.hits.reduce((n, x) => n + (x.shared?.damage ?? 0), 0)
      // 逐目标读取实际分摊的扣血，排除符玄本人的直接受击、护盾抵扣及过量伤害。
      if (this.roleMeter)
        for (const hit of result.hits)
          if (hit.shared) this.roleMeter.add(this.fu, hit.target, hit.shared.damage)
      this.hooks.note?.('穷观阵分摊', '符玄分摊扣血 ' + shared.toFixed(1))
      this.emergency(this.fu)
    }
    for (const hit of result.hits) if (!sharedHit || hit.target !== this.fu) this.emergency(hit.target)
    return result
  }

  decay(i: number, n: number, nonlethal: boolean, fixed?: 'fatal' | 'unshared') {
    if (nonlethal) return this.lose(i, n)
    const amount = this.hpDamage(i, fixed ? n : (this.hooks.divert?.(i, n) ?? n), fixed === 'fatal')
    this.hp[i] = Math.max(0, this.hp[i] - amount)
    this.taken += amount
    this.recordLoss(i, amount, 'hit')
    this.resolveUnsharedLethal(i, amount)
    return amount
  }

  private resolveUnsharedLethal(i: number, amount: number, onLethal?: (i: number) => void) {
    if (this.hp[i] <= 0 && !this.hooks.rescue?.(i)) {
      onLethal?.(i)
      const result: BatchStrike = {
        target: i,
        hits: [],
        damage: amount,
        absorbed: 0,
        bonusEnergy: this.team.map(() => 0),
        fullEnergy: [],
      }
      this.revive(i, this.matrixActive && !this.matrixSaved && this.rank(this.fu) >= 2, result)
      for (const slot of result.fullEnergy) this.hooks.charge?.(slot, this.team[slot].cap, false)
    }
    if (this.shortfall) this.settleDebt(i)
  }
  private singleResult(batch: BatchStrike): Strike {
    const row = batch.hits[0]
    const value: Strike = {
      target: batch.target,
      ...(batch.memoHits ? { memoHits: batch.memoHits } : {}),
      damage: row?.damage ?? 0,
      absorbed: row?.absorbed ?? 0,
    }
    if (row?.shared) value.shared = row.shared
    if (batch.bonusEnergy.some((x) => x > 0)) value.bonusEnergy = batch.bonusEnergy
    if (batch.fullEnergy.length) value.fullEnergy = batch.fullEnergy[0]
    return value
  }

  /** 单敌实验旧接口。raw=0 仍只选择目标，不消耗任何状态。 */
  strike(ordinal: number, raw: number, enemyLevel: number, onLethal?: (i: number) => void): Strike {
    const target = this.chooseTarget(ordinal)
    if (target < 0 || raw <= 0) return { target, damage: 0, absorbed: 0 }
    return this.singleResult(
      this.strikeBatch(ordinal, { kind: 'single', raw, target }, enemyLevel, onLethal),
    )
  }

  dot(target: number, raw: number, enemyLevel: number, onLethal?: (i: number) => void): Strike {
    return this.singleResult(
      this.incoming(0, { kind: 'single', raw, target }, enemyLevel, onLethal, true),
    )
  }

  private finishVigor(i: number) {
    this.buffs[i].vigorCount = 0
    if (this.rank(this.bailu) >= 1 && this.hp[i] >= this.max[i] - 1e-8) this.hooks.charge?.(i, 8, false)
  }

  private closeMatrix() {
    this.buffs[this.fu].matrix = 0
    this.matrixHP = 0
    for (let k = 0; k < this.team.length; k++) this.resize(k)
    this.hooks.note?.('穷观阵消失', '移除生命上限加成和伤害分摊')
  }

  // 回合中获得的新状态不参与这一回合末的扣减。剩余时间相同的刷新也算新状态。
  private grant(i: number, timer: Timer, duration: number) {
    const b = this.buffs[i]
    if (!b.tracked.includes(timer)) b.tracked.push(timer)
    b[timer] = duration
    const at = b.entered.indexOf(timer)
    if (at >= 0) b.entered.splice(at, 1)
  }

  /** 只为自然行动建立计时快照。持续治疗在入口触发，普通增益此时仍有效。 */
  start(i: number) {
    if (!this.alive(i)) return 0
    const b = this.buffs[i]
    if (b.active) return 0
    b.active = true
    b.claraGuard = false
    for (const timer of b.tracked) if (b[timer] > 0 && timer !== 'provision') b.entered.push(timer)
    const u = this.team[i]
    const before = this.healed
    // 禳命技能文本明确规定在藿藿回合入口递减，独立于普通离场计时。
    if (i === this.huohuo && b.provision) {
      b.provision--
    }
    if (i === this.trailblazer && this.shield[i] > 0) {
      b.fireAttack = true
      this.hooks.charge?.(i, 5, true)
    }
    if (u.id === '1104') b.gepardAttack = this.defense(i) * 0.35
    if (four(u, '106') && this.fraction(i) <= 0.5) {
      this.restore(i, this.max[i] * 0.08)
      this.hooks.charge?.(i, 5, true)
    }
    this.provision(i)
    if (b.march > 0 && this.rank(this.march) >= 6)
      this.heal(this.march, i, this.max[i] * 0.04 + 106, 'hot')
    if (b.natExtra) this.heal(this.nat, i, this.max[this.nat] * 0.06 + 160, 'hot')
    if (b.natTurns > 0) {
      const p = this.params(this.nat, 'skill')
      this.heal(this.nat, i, p[1] * this.max[this.nat] + p[4], 'hot')
    }
    if (b.lynxTurns > 0) {
      const base = this.max[this.lynx]
      const t = this.params(this.lynx, 'talent')
      const extra = b.responseTurns > 0 ? t[3] * base + t[4] : 0
      this.heal(this.lynx, i, t[1] * base + t[2] + extra, 'hot')
    }
    return this.healed - before
  }

  /** 仅当该角色本次行动及所有插入事件均结算完毕时调用。 */
  end(i: number): void {
    const b = this.buffs[i]
    if (!b?.active) return
    b.active = false
    for (const timer of b.entered) if (b[timer] > 0) b[timer]--
    b.entered.length = 0
    if (!b.marchTurns) b.march = 0
    if (!b.extraMarchTurns) b.extraMarch = 0
    if (!b.luochaTurns) b.luocha = 0
    if (!b.bailuBonus) b.bailuStacks = 0
    if (!b.responseTurns) b.ward = false
    if (!b.gepardTurns) b.gepard = 0
    if (!b.fireTurns) b.fire = 0
    if (!b.fireOpeningTurns) b.fireOpening = 0
    if (!b.drakeTurns) b.drake = 0
    if (!b.fortifiedTurns) b.fortified = 0
    if (!b.silverShieldTurns) b.silverShield = 0
    if (!b.memoryTurns) b.memory = 0
    this.shieldView(i)
    b.fireAttack = false
    if (i === this.fu && !b.matrix && this.matrixHP) this.closeMatrix()
    if (!b.vigorTurns && b.vigorCount) this.finishVigor(i)
    if (!b.responseTurns) b.responseHP = 0
    if (!b.overflowTurns) b.overflowHP = 0
    this.resize(i)
  }

  private applyShield(i: number, j: number, kind: 'march' | 'gepard') {
    const b = this.buffs[j]
    const p = this.params(i, kind === 'march' ? 'skill' : 'ult')
    const base = p[0] * this.defense(i) + p[kind === 'march' ? 3 : 2]
    if (kind === 'march') b.taunt = this.fraction(j) >= 0.3
    return this.grantShield(i, j, kind, base, kind === 'march' ? 4 : 3)
  }

  cast(i: number, action: 'skill' | 'ult', target: number) {
    if (!this.alive(i) || !this.alive(target)) return 0
    const u = this.team[i],
      j = target,
      max = this.max[i]
    if (action === 'skill') {
      if (u.id === '1001') {
        this.hooks.onCleanse?.(i, j)
        return this.applyShield(i, j, 'march')
      }
      if (i === this.fu) {
        if (this.matrixActive) this.hooks.charge?.(i, 20, true)
        this.activateMatrix(i, 3)
        return 0
      }
      if (i === this.trailblazer) {
        this.magma = Math.min(8, this.magma + 1)
        this.grant(i, 'amber', 1)
        for (let k = 0; k < this.team.length; k++) if (this.alive(k)) this.grant(k, 'fireWard', 1)
        const chance =
          (1 + (this.hooks.ehr?.(i) ?? u.ehr) / 100) * (1 - (this.hooks.enemyRes?.() ?? 0) / 100)
        const ordinal = this.provokeOrdinal++
        for (const index of this.hooks.enemies?.() ?? [this.enemyIndex]) {
          if (roll(this.seed, this.sample, -3, ordinal, index) < chance) this.taunts.add(index)
        }
        this.hooks.note?.('存护开拓者', this.provoked ? '嘲讽命中，敌方行动后移除' : '嘲讽未命中')
        return 0
      }
      if (i === this.luocha) return this.prayer(j)
      if (i === this.huohuo) {
        this.hooks.onCleanse?.(i, j)
        const p = this.params(i, 'skill')
        let n = this.heal(i, j, p[0] * max + p[1], 'skill')
        for (const k of [j - 1, j + 1])
          if (this.alive(k)) n += this.heal(i, k, p[2] * max + p[3], 'skill')
        this.renewal(3)
        return n
      }
      if (i === this.nat) {
        this.hooks.onCleanse?.(i, j)
        this.grant(j, 'natTurns', 3)
        const p = this.params(i, 'skill')
        return this.heal(i, j, p[0] * max + p[3], 'skill')
      }
      if (i === this.lynx) {
        const b = this.buffs[j]
        this.grant(j, 'responseTurns', 2)
        const p = this.params(i, 'skill')
        const base = max - this.buffs[i].responseHP
        b.responseHP = (p[0] + (this.rank(i) >= 6 ? 0.06 : 0)) * base + p[1]
        b.ward = this.rank(i) >= 2
        if (this.rank(i) >= 4) {
          b.lynxFlat = base * 0.03
          this.grant(j, 'lynxAttack', 1)
        }
        this.grant(j, 'lynxTurns', 3)
        this.resize(j)
        return this.heal(i, j, p[3] * max + p[4], 'skill')
      }
      if (i === this.bailu) {
        const slots = this.team.map((_, k) => k).filter((k) => this.alive(k))
        const p = this.params(i, 'skill')
        const base = p[0] * max + p[1]
        let actual = this.heal(i, j, base, 'skill')
        for (let part = 1; part <= 2; part++) {
          const r = roll(this.seed, this.sample, -2, this.bounceOrdinal, part)
          actual += this.heal(i, slots[Math.floor(r * slots.length)], base * 0.85 ** part, 'skill')
        }
        this.bounceOrdinal++
        return actual
      }
      return 0
    }
    if (i === this.trailblazer) this.freeBasic = true
    if (i === this.huohuo) this.renewal(3)
    if (i === this.luocha) {
      this.flower()
      // 单独调用 cast 的旧实验没有 before 阶段。
      if (!this.luochaPrepared) this.lowerResistance()
      this.luochaPrepared = false
    }
    if (i === this.fu) {
      this.matrixLedger = 0
      this.fuCharges = Math.min(2, this.fuCharges + 1)
      this.emergency(i)
    }
    if (u.id === '1107') {
      this.grant(i, 'claraTurns', 2)
      return 0
    }
    let actual = 0
    for (let k = 0; k < this.team.length; k++) {
      if (!this.alive(k)) continue
      const b = this.buffs[k]
      if (u.id === '1104') actual += this.applyShield(i, k, 'gepard')
      if (i === this.fu && i !== k) actual += this.heal(i, k, 0.05 * max + 133, 'ult')
      if (i === this.nat) {
        const p = this.params(i, 'ult')
        if (this.rank(i) >= 2 && this.fraction(k) <= 0.3) this.grant(k, 'natExtra', 1)
        actual += this.heal(i, k, p[0] * max + p[1], 'ult')
      }
      if (i === this.lynx) {
        this.hooks.onCleanse?.(i, k)
        const p = this.params(i, 'ult')
        actual += this.heal(i, k, p[1] * max + p[2], 'ult')
        this.grant(k, 'lynxTurns', 3)
      }
      if (i === this.bailu) {
        const p = this.params(i, 'ult')
        actual += this.heal(i, k, p[0] * max + p[1], 'ult')
        if (b.vigorTurns) this.grant(k, 'vigorTurns', b.vigorTurns + 1)
        else {
          this.grant(k, 'vigorTurns', 2)
          b.vigorCount = 3
        }
      }
    }
    if (i === this.bailu && this.rank(i) >= 2) this.grant(i, 'bailuSelf', 2)
    return actual
  }

  // 只向自动策略报告是否需预留一点。预留不会实际扣点，控制、死亡和目标消失后重算。
  autoReserve(i: number) {
    if (!this.alive(i) || this.hooks.canAct?.(i) === false) return false
    if (i === this.fu) return this.buffs[i].matrix <= 1
    if (this.team[i].id === '1001') return this.skillTarget(i, false) >= 0
    if (![this.nat, this.bailu, this.lynx, this.luocha, this.huohuo].includes(i)) return false
    const j = this.lowestEligible()
    return j >= 0 && (this.fraction(j) <= 0.5 || (i === this.huohuo && !this.buffs[i].provision))
  }
  private lowestEligible() {
    let best = -1
    for (let j = 0; j < this.team.length; j++) {
      if (!this.alive(j) || this.hooks.selectable?.(j) === false) continue
      if (best < 0 || this.fraction(j) < this.fraction(best)) best = j
    }
    return best
  }
  careReason(i: number, j: number, smart: boolean) {
    if (i === this.fu) return this.matrixActive ? '穷观阵将到期，续阵' : '未开阵，施放穷观阵'
    if (i === this.trailblazer) return '嘲讽并保护队友'
    if (i === this.gepard) return smart ? '战技尝试冻结' : '队员缺盾，用战技积攒能量（拟合）'
    if (i === this.huohuo && !this.buffs[i].provision) return '补充禳命'
    if (i === this.huohuo && !smart && this.fraction(j) > 0.5)
      return '战技点至少 3，强化藿藿优先战技（拟合）'
    if (this.team[i].id === '1001')
      return this.hooks.locked?.(j) ? '为被敌方锁定的队友加盾' : '为受伤且没有护盾的队友加盾'
    return '为生命比例最低的可选队员治疗 · ' + Number((this.fraction(j) * 100).toFixed(2)) + '%'
  }

  // 自动阈值为可验证的拟合假设，智能策略拥有自己的保留条件。
  skillTarget(i: number, smart: boolean) {
    if (!this.alive(i)) return -1
    if (i === this.gepard) {
      if (smart) return this.rank(i) >= 1 ? i : -1
      return this.shield.some((v, j) => this.alive(j) && v <= 0) ? i : -1
    }
    if (i === this.fu) return this.buffs[i].matrix <= 1 ? i : -1
    if (i === this.trailblazer) return this.fireEnhanced(i) || this.provoked ? -1 : i
    if (i === this.huohuo || i === this.luocha) {
      const j = this.lowestEligible()
      if (j < 0) return -1
      if (
        i === this.huohuo &&
        (!this.buffs[i].provision || (!smart && (this.hooks.skillPoints?.() ?? 0) >= 3))
      )
        return j
      return this.fraction(j) <= (smart ? 0.65 : 0.5) ? j : -1
    }
    if (this.team[i].id === '1001') {
      let best = -1
      for (let j = 0; j < this.team.length; j++) {
        if (!this.alive(j) || this.hooks.selectable?.(j) === false || this.shield[j] > 0) continue
        const locked = !smart && !!this.hooks.locked?.(j)
        if (!locked && this.fraction(j) >= (smart ? 0.9 : 0.75)) continue
        if (best < 0) {
          best = j
          continue
        }
        const priorLocked = !smart && !!this.hooks.locked?.(best)
        if (locked !== priorLocked ? locked : this.fraction(j) < this.fraction(best)) best = j
      }
      return best
    }
    if (i !== this.lynx && i !== this.nat && i !== this.bailu) return -1
    const j = this.lowestEligible()
    if (j < 0) return -1
    const b = this.buffs[j]
    const hasHot = (i === this.nat && b.natTurns > 0) || (i === this.lynx && b.lynxTurns > 0)
    const threshold = smart ? (hasHot ? 0.4 : 0.65) : 0.5
    return this.fraction(j) <= threshold ? j : -1
  }

  ultTarget(i: number, smart: boolean) {
    if (!this.alive(i)) return -1
    if (i === this.fu || i === this.huohuo || i === this.luocha || i === this.trailblazer) return i
    const j = this.lowest()
    if (this.team[i].id === '1104') {
      const threshold = (0.45 * this.defense(i) + 600) * (four(this.team[i], '103') ? 1.2 : 1) * 0.4
      return !smart || this.shield.some((v, k) => this.alive(k) && v < threshold) ? j : -1
    }
    if (i !== this.lynx && i !== this.nat && i !== this.bailu) return -1
    if (this.fraction(j) <= (smart ? 0.55 : 0.5)) return j
    if (smart && this.team.filter((_, k) => this.alive(k) && this.fraction(k) <= 0.75).length >= 2)
      return j
    return -1
  }
}
