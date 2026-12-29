import type { EncounterState } from './encounter'
import type { Hooks } from './bossField'
import { TurnCounter } from './turns'

type RainbowInput = {
  initial?: number
  action?: number
  loss?: number
  heal?: number
  maxHP?: number
  regen?: number
}

// 60037 是独立行动的仲裁版虹彩。其他来源的虹彩仍按玩家记录的充能、施放门槛与治疗值结算。
const rainbowDistance = 10000 / 120
/** 记在场地上，不占一名角色，不借用风堇自己的能量和治疗加成。 */
export class RainbowField {
  private config?: RainbowInput
  private charge = 0
  private peakAV = Infinity
  private casts = 0
  private source = -1
  private dark = new Set<number>()
  private boost = [0, 0, 0, 0]
  private courage = [new TurnCounter(), new TurnCounter(), new TurnCounter(), new TurnCounter()]
  constructor(private f: EncounterState) {}
  open(instance: number, cfg: RainbowInput | undefined, h: Hooks) {
    if (this.source === instance) return
    this.source = instance
    this.config = cfg ?? {}
    this.charge = cfg?.initial ?? 0
    h.note(
      '治愈的虹彩',
      this.label + ' · ' + (this.hasChargeInfo ? '按个人记录计算' : '充能未校准，只记录黑蚀'),
    )
  }
  openPeak(instance: number, baseAttack: number, h: Hooks) {
    if (this.source === instance) return
    this.source = instance
    this.peakAV = rainbowDistance
    const restored = 1.95 * baseAttack
    this.config = { heal: restored, maxHP: restored * (this.f.peak?.choice === 20 ? 1.6 : 1) }
    h.note('治愈的虹彩', '虹彩速度 120，场上每次施放技能后行动提前 3%')
  }
  get time() {
    return this.peakAV
  }
  step(dt: number) {
    this.peakAV = Math.max(0, this.peakAV - dt)
  }
  afterSkill() {
    if (this.peakAV < Infinity) this.step(rainbowDistance * 0.03)
  }
  fire(h: Hooks) {
    this.peakAV = rainbowDistance
    if (this.wiped || !this.config) return
    this.casts++
    this.cast(this.config, h)
  }
  get attack() {
    return this.casts && this.f.peak?.choice === 21 ? this.casts * 2000 : 0
  }
  get speed() {
    return this.casts && this.f.peak?.choice === 22 ? this.casts * 30 : 0
  }
  get label() {
    if (this.peakAV < Infinity)
      return '虹彩 · 剩余 ' + Number(this.peakAV.toFixed(1)) + ' 行动值 · 已施放 ' + this.casts + ' 次'
    return '虹彩 ' + Number(this.charge.toFixed(3)) + ' / 200'
  }
  get hasChargeInfo() {
    const c = this.config
    return this.peakAV < Infinity || !!(c?.initial || c?.action || c?.loss)
  }
  private get active() {
    return this.source >= 0
  }
  reset() {
    if (!this.active) return
    this.source = -1
    this.casts = 0
    this.peakAV = Infinity
    this.config = undefined
    this.charge = 0
    this.dark.clear()
    for (let i = 0; i < this.boost.length; i++) {
      this.courage[i].set(0)
      if (this.boost[i]) {
        this.boost[i] = 0
        this.f.life.resize(i)
      }
    }
  }
  hpBonus(i: number) {
    return this.boost[i] ?? 0
  }
  bonus(i: number) {
    return this.courage[i]?.turns ? 50 : 0
  }
  status(i: number) {
    if (!this.active) return []
    const rows: string[] = []
    if (this.dark.has(i)) rows.push('黑蚀')
    if (this.attack) rows.push('火力激增 · 攻击力 +' + this.attack)
    if (this.speed) rows.push('穿流疾驰 · 速度 +' + this.speed + '%')
    if (this.boost[i]) rows.push('逐火 · 生命上限 +' + this.boost[i])
    if (this.courage[i]?.turns) rows.push('奋起 · 剩 ' + this.courage[i].turns + ' 回合')
    return rows
  }
  isDark(i: number) {
    return this.dark.has(i)
  }
  eclipse(i: number) {
    const life = this.f.life
    if (!this.active || life.hp[i] > 0) return false
    this.dark.add(i)
    // 以 1 点占位保留队伍槽位。锁行动、不可选、停止自然计时、拒绝普通治疗。
    life.hp[i] = 1
    life.hooks.note?.('黑蚀', this.f.team[i].c.name + ' · 暂停行动，等待虹彩')
    return true
  }
  get wiped() {
    return this.dark.size > 0 && this.f.team.every((_, i) => this.dark.has(i) || !this.f.life.alive(i))
  }
  lose(i: number, n: number) {
    if (!this.active || !this.config?.loss || this.dark.has(i)) return
    this.charge = Math.min(200, this.charge + (this.config.loss * n) / Math.max(1, this.f.life.max[i]))
  }
  enter(i: number, h: Hooks) {
    if (!this.active) return
    this.courage[i].enter()
    if (this.courage[i].turns && this.config?.regen) {
      const amount = this.restore(i, this.config.regen)
      if (amount > 0) h.note('奋起 · 回合开始', this.f.team[i].c.name + ' 回复 ' + Math.round(amount))
    }
  }
  leave(i: number) {
    if (this.active) this.courage[i].leave()
  }
  private restore(i: number, amount: number) {
    const life = this.f.life
    // 固定回复先截断于该角色可回复的上限。避免调用普通治疗而重复触发受疗增益。
    const max = (life.max[i] * (life.hooks.healCap?.(i) ?? 100)) / 100
    const heal = life.restore(i, Math.min(amount, Math.max(0, max - life.hp[i])), i, false)
    life.healed += heal
    return heal
  }
  act(h: Hooks) {
    if (!this.active) return
    if (this.peakAV < Infinity) return this.afterSkill()
    this.charge = Math.min(200, this.charge + (this.config?.action ?? 0))
    this.resolve(h)
  }
  resolve(h: Hooks) {
    const cfg = this.config
    if (!cfg || this.charge < 100 - 1e-8 || this.wiped) return
    const life = this.f.life
    // 自动时机拟合。普通伤害只在整招完成之后检查，不在一轮群攻中间解黑蚀。
    if (
      !this.dark.size &&
      this.charge < 200 &&
      this.f.team.every((_, i) => !life.alive(i) || life.fraction(i) > 0.5)
    )
      return
    this.charge = Math.max(0, this.charge - 100)
    this.cast(cfg, h)
  }
  private cast(cfg: RainbowInput, h: Hooks) {
    const life = this.f.life
    const n = this.dark.size
    this.dark.clear()
    let total = 0
    for (let i = 0; i < this.f.team.length; i++) {
      if (!life.alive(i)) continue
      if (cfg.maxHP) {
        const current = life.hp[i]
        this.boost[i] += cfg.maxHP
        life.resize(i)
        // 本次提升固定上限，不把比例变化再算成一次额外治疗。
        life.hp[i] = current
      }
      total += this.restore(i, cfg.heal ?? 0)
      if (this.peakAV === Infinity) this.courage[i].set(2)
    }
    h.note(
      '治愈的虹彩',
      '解除 ' + n + ' 名黑蚀 · 固定回复合计 ' + Math.round(total) + ' · ' + this.label,
    )
  }
}
