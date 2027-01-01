import type { Unit } from './model'
import type { Action, EncounterState } from './encounter'
import { skillParams } from './eidolonData'
import { TurnCounter } from './turns'

export function star(u?: Unit) {
  return u?.eidolon ?? 0
}
export function parameter(u: Unit, skill: string, index = 0) {
  return skillParams(u.id, star(u), skill, u.skillBoost, u.training)[index]
}
export function pct(u: Unit, skill: string, index = 0) {
  return Math.round(parameter(u, skill, index) * 1e8) / 1e6
}

type Hooks = {
  fight: EncounterState | null
  alive: (slot: number) => boolean
  charge: (slot: number, n: number) => void
  advance: (slot: number, pct: number) => void
  note?: (label: string, description: string) => void
}
type Frame = {
  summoned?: boolean
  enhanced?: boolean
  follow: boolean
  broken: boolean
  hits: number
  actual: number
  atk: number
}
type EnemyState = { debt: number; butterfly: number; duration: TurnCounter }
function target(): EnemyState {
  return { debt: 0, butterfly: 0, duration: new TurnCounter() }
}

// 每次命中按该段攻击前的目标生命判定；阈值不改变装备静态面板。
export function damageHitStar(id: string, n: number, fraction: number, follow: boolean, k: number) {
  return {
    crit:
      id === '1002' && n >= 1 && fraction >= 0.5
        ? 12
        : id === '1102' && n >= 1 && fraction <= 0.8
          ? 15
          : 0,
    ignore: id === '1102' && n >= 1 && fraction <= 0.8 ? 20 : 0,
    bonus: id === '1003' && n >= 2 && fraction <= 0.5 ? 15 : 0,
    vulnerability: id === '1204' && n >= 6 && follow ? Math.min(k, 3) * 12 : 0,
  }
}

/** 和面板、事件队列解耦。按槽保存我方计时，按当前敌人索引隔离标记。 */
export class DamageStars {
  private timers: Map<string, TurnCounter>[]
  private enemies = new Map<number, EnemyState>()
  private hertaCrit = 0
  private seeleSpeed = 0
  private trailblazerEnergyUsed = false
  private trailblazerHeal = 0
  private trailblazerHealed = 0
  private readonly topaz: number
  private readonly seele: number
  constructor(
    private readonly team: readonly Unit[],
    private readonly hooks: Hooks,
  ) {
    this.timers = team.map(() => new Map())
    this.topaz = team.findIndex((u) => u.id === '1112')
    this.seele = team.findIndex((u) => u.id === '1102')
  }
  private get fight() {
    return this.hooks.fight
  }
  private get index() {
    return this.fight?.index ?? 0
  }
  private enemy() {
    let row = this.enemies.get(this.index)
    if (!row) {
      row = target()
      this.enemies.set(this.index, row)
    }
    return row
  }
  private active(i: number, key: string) {
    return !!this.timers[i].get(key)?.turns
  }
  private grant(i: number, key: string, turns: number) {
    const counter = this.timers[i].get(key) ?? new TurnCounter()
    counter.set(turns)
    this.timers[i].set(key, counter)
  }
  enter(i: number) {
    for (const t of this.timers[i].values()) t.enter()
  }
  leave(i: number) {
    for (const t of this.timers[i].values()) t.leave()
    if (i === this.seele && !this.active(i, 'speed')) this.seeleSpeed = 0
  }
  newTarget() {
    this.enemies.delete(this.index)
  }
  newWave() {
    this.enemies.clear()
    this.trailblazerEnergyUsed = false
    this.trailblazerHeal = 0
    this.trailblazerHealed = 0
  }
  moveDebt() {
    // 场上只有一个负债证明。转移时清除曾在旧目标叠加的暴伤层。
    for (const row of this.enemies.values()) row.debt = 0
  }
  removed(i: number) {
    if (i === this.topaz) this.moveDebt()
    if (i === this.seele) {
      for (const row of this.enemies.values()) {
        row.duration.set(0)
        row.butterfly = 0
      }
    }
  }
  enemyEnter() {
    this.enemies.get(this.index)?.duration.enter()
  }
  enemyLeave() {
    this.enemies.get(this.index)?.duration.leave()
  }
  get extraDebuffs() {
    const row = this.enemies.get(this.index)
    return (
      Number(!!row?.duration.turns && this.hooks.alive(this.seele)) +
      Number(!!row?.debt && this.fight?.activeDebt && this.hooks.alive(this.topaz))
    )
  }
  speed(i: number) {
    const u = this.team[i]
    return u.id === '1003' && this.active(i, 'speed') ? u.c.spd * 0.2 : 0
  }
  seeleBonus(i: number) {
    if (star(this.team[i]) < 2) return 0.25
    this.seeleSpeed = Math.min(2, this.seeleSpeed + 1)
    this.grant(i, 'speed', 3)
    this.hooks.note?.('希儿 · 蝶舞', '加速 ' + this.seeleSpeed + '/2 层 · 刷新至 3 回合')
    return 0.25 * this.seeleSpeed
  }
  before(i: number, a: Action) {
    const u = this.team[i],
      e = star(u)
    if (u.id === '8001') {
      this.trailblazerEnergyUsed = false
      this.trailblazerHeal = 0
      this.trailblazerHealed = 0
    }
    if (u.id === '1013' && a === 'follow' && e >= 2) this.hertaCrit = Math.min(15, this.hertaCrit + 3)
    if (u.id === '1302' && e >= 2 && a === 'ult' && (this.fight?.aliveCount ?? 1) >= 3)
      this.grant(i, 'atk', 1)
    if (u.id === '1112' && a === 'follow' && e >= 4) this.hooks.advance(i, 20)
  }
  stats(i: number, a?: Action | 'dot') {
    const u = this.team[i],
      e = star(u),
      id = u.id
    const target = this.enemies.get(this.index)
    let bonus = 0,
      atkPct = 0,
      cd = 0,
      crit = 0,
      pen = 0,
      ignore = 0
    if (id === '1107' && this.active(i, 'atk')) atkPct += 30
    if (id === '1013') {
      if (this.active(i, 'atk')) atkPct += 25
      crit += this.hertaCrit
      if (a === 'follow' && e >= 4) bonus += 10
    }
    if (id === '1302') {
      if (this.active(i, 'atk')) atkPct += 40
      if (e >= 6 && a === 'ult') ignore += 30
    }
    if (id === '1204' && a && a !== 'follow' && a !== 'dot' && this.active(i, 'lord')) bonus += 20
    if (id === '1103' && e >= 6 && this.fight?.has('触电')) bonus += 30
    if (id === '1109' && e >= 6 && this.fight?.has('灼烧')) bonus += 20
    if (id === '1209' && e >= 4 && (this.fight?.life.fraction(i) ?? 1) >= 0.8) pen += 12
    if (id === '1305' && e >= 6 && a === 'follow') bonus += 50
    // 追击的首段已获得本次新增的一层。面板查询不消耗层数，攻击结束时只提交一次。
    if (a === 'follow' && this.fight?.activeDebt && star(this.team[this.topaz]) >= 1)
      cd += Math.min(2, (target?.debt ?? 0) + 1) * 25
    return { bonus, atkPct, cd, crit, pen, ignore }
  }
  /** 返回要独立结算的真实伤害，不将原伤害乘区再套一次。 */
  after(i: number, a: Action, c: Frame) {
    const u = this.team[i],
      id = u.id,
      e = star(u)
    if (id === '1107' && a === 'ult' && e >= 2) this.grant(i, 'atk', 2)
    if (id === '1013' && a === 'ult' && e >= 6) this.grant(i, 'atk', 1)
    if (id === '1213' && a === 'ult' && e >= 2) this.hooks.advance(i, 100)
    if (id === '1204' && a === 'follow' && e >= 2) this.grant(i, 'lord', 2)
    if (id === '1003' && a === 'follow' && e >= 1) this.grant(i, 'speed', 2)
    if (!this.fight || !c.hits) return 0
    if (id === '8001' && e >= 2) this.trailblazerHeal = 0.05 * c.atk
    return this.enemyHit(i, a, c.actual, c.follow)
  }
  enemyHit(i: number, a: Action, actual: number, follow: boolean) {
    if (!this.fight) return 0
    const id = this.team[i].id
    if (id === '8001' && this.trailblazerHeal > 0 && this.fight.gauge.weak('物理')) {
      // 每招记录已经结算过的敌方位置。对照模式按目标计，不按伤害段数计。
      const bit = 1 << this.index
      const perTarget = this.fight.cfg.encounter?.rules?.trailblazerPerTarget
      if (!this.trailblazerHealed || (perTarget && !(this.trailblazerHealed & bit))) {
        this.trailblazerHealed |= bit
        this.fight.life.restore(i, this.trailblazerHeal)
      }
    }
    if (follow && this.fight.activeDebt && star(this.team[this.topaz]) >= 1) {
      const row = this.enemy()
      row.debt = Math.min(2, row.debt + 1)
    }
    if (star(this.team[this.seele]) < 6 || !this.hooks.alive(this.seele)) return 0
    const row = this.enemy()
    const extra = row.duration.turns ? row.butterfly : 0
    if (id === '1102' && a === 'ult') {
      row.butterfly = Math.max(0, actual) * 0.3
      row.duration.set(3)
      this.hooks.note?.('乱蝶', '已记录终结技直伤的 30%，持续目标 3 回合')
    }
    return extra
  }
  get butterflyOwner() {
    return this.seele
  }
  killed(i: number, a: Action | 'dot' | 'bonus') {
    const u = this.team[i],
      id = u.id,
      e = star(u)
    if (id === '1002' && e >= 4 && a === 'ult') this.hooks.advance(i, 100)
    if (id === '8001' && e >= 1 && a === 'ult' && !this.trailblazerEnergyUsed) {
      this.hooks.charge(i, 10)
      this.trailblazerEnergyUsed = true
    }
    if (id === '1102' && e >= 4) this.hooks.charge(i, 15)
    // 乱蝶扩展再现的击杀来源。同一个敌人倒下时，本人普通攻击、战技、终结技
    // 已由常规天赋处理，不能再经乱蝶重复入队。
    if (i === this.seele && (a === 'basic' || a === 'skill' || a === 'ult')) return false
    return (
      this.seele >= 0 && this.hooks.alive(this.seele) && !!this.enemies.get(this.index)?.duration.turns
    )
  }
}

const upgraded = '已接入技能等级与对应倍率'
export const damageStarNotes: Record<string, string[]> = {
  '8001': [
    '已接入终结技击杀回能，每招限一次',
    '已接入 · 命中物理弱点按每招一次回复。多目标次数按约定，待实测',
    upgraded,
    '已接入已击破目标暴击率',
    upgraded,
    '已接入击杀触发天赋',
  ],
  '1008': [
    '已接入低血战技增伤',
    '已接入战技与终结技净化自身一个可移除负面',
    upgraded,
    '已接入开场两回合免死',
    upgraded,
    '已接入低血终结技增伤及邻位倍率',
  ],
  '1107': [
    '已接入战技保留反击标记',
    '已接入终结技后两回合加攻',
    upgraded,
    '已接入受击后减伤',
    upgraded,
    '已接入队友受击反击判定及强化次数',
  ],
  '1109': [
    '已接入强化战技增伤',
    '已接入战技灼烧延长',
    upgraded,
    '已接入触发天赋时按每个相邻敌人独立判定灼烧',
    upgraded,
    '已接入对灼烧目标增伤',
  ],
  '1205': [
    '已接入强化普攻及终结技主目标累计损血倍率',
    '已接入地狱变暴击率',
    upgraded,
    '已接入半血生命上限叠加',
    upgraded,
    '已接入四层追击和生命倍率增量',
  ],
  '1212': [
    '已接入 · 强化战技及终结技暴伤，主目标生命附伤独立判暴',
    '已接入终结技强化下一次强化战技',
    upgraded,
    '已接入月色每层额外暴伤',
    upgraded,
    '已接入朔望上限、入转魄层数和冰穿',
  ],
  '1213': [
    '已接入亢心叠层和上限',
    '已接入大招提前与逆鳞',
    upgraded,
    '已接入叱咤延长到下一回合结束',
    upgraded,
    '已接入其他队友终结技累计三阶强化普攻虚数穿透',
  ],
  '1214': [
    '已接入追击增伤',
    '已接入 · 无视弱点削韧，整次追击回复一次。治疗次数按约定，待实测',
    upgraded,
    '已接入大招提高击破特攻',
    upgraded,
    '已接入恶报六层追击',
  ],
  '1002': [
    '已接入目标半血以上逐段暴击率',
    '已接入风穿冷却缩短',
    upgraded,
    '已接入终结技击杀后行动提前',
    upgraded,
    '已接入战技减速幅度',
  ],
  '1102': [
    '已接入目标生命阈值暴击及无视防御',
    '已接入 · 战技加速两层各自计时，先取得的先到期',
    upgraded,
    '已接入击杀回能',
    upgraded,
    '已接入 · 乱蝶真实伤害及标记击杀再现。同一死亡一次，按说明推定，待实测',
  ],
  '1206': [
    '已接入对破韧目标施放战技回点',
    '已接入剑势后减伤',
    upgraded,
    '已接入击破特攻提升',
    upgraded,
    '已接入 · 进场先得一层，第二层独立计时',
  ],
  '1209': [
    '已接入攻击冻结敌人附伤',
    '已接入智剑连心回能效率',
    upgraded,
    '已接入生命阈值冰穿',
    upgraded,
    '已接入击杀延长智剑连心和终结技增益',
  ],
  '1112': [
    '已接入追击首段新增暴伤，每招一层，负债证明转移时清空',
    '已接入账账独立出手回能',
    upgraded,
    '已接入账账回合提前托帕',
    upgraded,
    '已接入账账强化三次与火穿，切换负债目标后保留次数',
  ],
  '1305': [
    '已接入归纳初始四层及十层上限',
    '已接入追击按负面数独立附伤',
    upgraded,
    '已接入天赋额外回能',
    upgraded,
    '已接入追加攻击增伤与标记触发次数',
  ],
  '1013': [
    '已接入半血普攻附伤',
    '已接入天赋暴击叠层',
    upgraded,
    '已接入追击增伤',
    upgraded,
    '已接入大招后攻击提升',
  ],
  '1003': [
    '已接入追击加速',
    '已接入对半血目标逐段增伤',
    upgraded,
    '已接入战技额外击破充能，上限三点',
    upgraded,
    '已接入两次终结技弹射，各取四成倍率，不产生额外削韧',
  ],
  '1201': [
    '已接入终结技增伤',
    '已接入每次摸牌回能，战技一次摸两张回能两点',
    upgraded,
    '已接入不求人追击，暗杠加攻先解除，目标死亡不转移',
    upgraded,
    '已接入强化普攻回点',
  ],
  '1204': [
    '已接入神君邻位溅射倍率提高至 50%',
    '已接入神君行动后普攻战技大招增伤',
    upgraded,
    '待核的是充能效率。神君每段主命中回 2 点基础能量，扩散不另计。当前计入充能效率加成。',
    upgraded,
    '已接入神君逐段叠加易伤',
  ],
  '1103': [
    '已接入普攻随机邻位雷伤',
    '已接入触电附伤回能',
    upgraded,
    '已接入终结技补触电',
    upgraded,
    '已接入触电目标增伤',
  ],
  '1302': [
    '已接入每层升格提高暴伤',
    '已接入敌人数阈值加攻',
    upgraded,
    '已接入开场升格和层数上限',
    upgraded,
    '已接入终结技无视防御',
  ],
}
