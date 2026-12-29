import type { Unit } from './model'
import type { Survival } from './survival'
import type { EnemyEffect } from './enemyActions'
import { TurnCounter } from './turns'
import { roll } from './math'

type Kind = EnemyEffect['type']
const labels: Record<Kind, string> = {
  resDown: '效果抵抗降低',
  atkDown: '攻击降低',
  dream: '异梦',
  fear: '恐惧萦绕',
  feastWind: '荒宴醉',
  feastShock: '欢宴罪',
  taunt: '嘲讽',
  wrath: '怒噪',
  cold: '深寒',
  detonate: '起爆',
  doom: '噬命',
  seed: '引动雷劫',
  concussion: '震荡',
  entangle: '纠缠',
  slow: '减速',
  freeze: '冻结',
  stun: '强烈震荡',
  imprison: '禁锢',
  vulnerability: '易伤',
  burn: '灼烧',
  shock: '触电',
  bleed: '裂伤',
  wind: '风化',
  weaken: '虚弱',
  defDown: '减防',
  delay: '行动延后',
}
const controls = new Set<Kind>([
  'dream',
  'fear',
  'taunt',
  'wrath',
  'freeze',
  'imprison',
  'stun',
  'entangle',
])
const dots = new Set<Kind>(['feastWind', 'feastShock', 'burn', 'shock', 'bleed', 'wind'])
type Active = { kind: Kind; timer: TurnCounter; value: number; source: string; stacks: number }
type Hooks = {
  resistFirstControl?: boolean
  warehouseWall?: boolean
  wave?: () => number
  onControl?: () => void
  guard?: (i: number) => boolean
  note?: (name: string, description: string) => void
  delay: (i: number, pct: number) => void
  res: (i: number) => number
}

// 负面按我方各自的自然回合计时。不同施法者的持续伤害并存；解除负面优先处理硬控制。
export class Afflictions {
  private controlTried = 0
  private wallWave = 0
  private firewall?: TurnCounter[]
  private effects = Array.from({ length: 4 }, () => new Map<string, Active>())
  constructor(
    private team: Unit[],
    private life: Survival,
    private seed: number,
    private sample: number,
    private hooks: Hooks,
  ) {}
  private sum(i: number, type: Kind) {
    let amount = 0
    for (const t of this.effects[i].values()) if (t.kind === type) amount = Math.max(amount, t.value)
    return amount
  }
  private has(i: number, type: Kind) {
    for (const t of this.effects[i].values()) if (t.kind === type) return true
    return false
  }
  // 4.2 银狼 LV.999。Avatar_GlobalSkill_SilverWolf999_00 在普通控制附着后插入，
  // 排除强制控制。首次命中的推条已结算，之后的控制由防火墙在命中前拦截。
  // 角色和忆灵共享每波一次资格，已有防火墙按各自回合到期。
  controlLanded() {
    this.hooks.onControl?.()
    if (!this.hooks.warehouseWall) return false
    const wave = this.hooks.wave?.() ?? 1
    if (this.wallWave === wave) return false
    this.wallWave = wave
    this.firewall ??= this.team.map(() => new TurnCounter())
    for (let j = 0; j < this.team.length; j++) {
      if (!this.life.alive(j)) continue
      this.releaseControls(j)
      this.firewall[j].set(1)
    }
    this.life.hooks.sprites?.firewall()
    this.hooks.note?.('999安全卫士', '解除控制，存活角色与忆灵各获得 1 回合防火墙')
    return true
  }
  slow(i: number) {
    return this.sum(i, 'slow') + this.cold(i) * 12 + (this.has(i, 'imprison') ? 10 : 0)
  }
  attackLoss(i: number) {
    return this.sum(i, 'atkDown')
  }
  // 爆梗的噬命按层降低治疗上限，允许净化。与老敌人的定时噬命分别保存。
  maskDoom(i: number) {
    const list = this.effects[i],
      old = list.get('爆梗·噬命')
    const timer = new TurnCounter()
    timer.set(9999)
    list.set('爆梗·噬命', {
      kind: 'doom',
      source: '爆梗',
      value: Math.min(90, (old?.value ?? 0) + 15),
      stacks: 1,
      timer,
    })
  }
  clearMaskDoom() {
    for (const list of this.effects) list.delete('爆梗·噬命')
  }
  // 仙人天女只更新已经施加的定时噬命。旧状态被净化时不会因下一击重新挂上。
  extendDoom(i: number, lostRatio: number) {
    const mark = this.effects[i].get('doom')
    if (!mark) return
    mark.value = Math.min(99, mark.value + 100 * Math.max(0, lostRatio))
    mark.timer.set(2)
  }
  timedDoom(i: number) {
    return this.effects[i].get('doom')?.value ?? 0
  }
  defenseLoss(i: number) {
    return this.sum(i, 'defDown')
  }
  vulnerable(i: number) {
    return this.sum(i, 'vulnerability') + (this.has(i, 'dream') ? 50 : 0)
  }
  weak(i: number) {
    return this.sum(i, 'weaken')
  }
  stunned(i: number) {
    return this.has(i, 'stun')
  }
  release(i: number) {
    this.effects[i].delete('stun')
  }
  clearFear(i: number) {
    this.effects[i]?.delete('fear')
  }
  // 场景引爆只读当前持续伤害，不能提前进入行动、消耗回合或移除原有效果。
  instantDots(i: number) {
    const rows: { raw: number; name: string }[] = []
    for (const item of this.effects[i].values())
      if (dots.has(item.kind) && item.value > 0)
        rows.push({ raw: item.value * item.stacks, name: labels[item.kind] })
    return rows
  }
  detonateAndClear(i: number) {
    let value = 0
    for (const [key, t] of this.effects[i])
      if (dots.has(t.kind)) {
        value += t.value * t.stacks
        this.effects[i].delete(key)
      }
    return value
  }
  struck(i: number, ordinal: number) {
    this.effects[i].delete('dream')
    const m = this.effects[i]
    const q = m.get('entangle')
    if (q) q.stacks = Math.min(5, q.stacks + 1)
    const c = m.get('concussion')
    if (!c) return
    m.delete('concussion')
    if (this.firewall?.[i].turns || this.life.resistDebuff(i, true, ordinal)) return
    if (this.life.alive(i) && this.controlLanded()) return
    const timer = new TurnCounter()
    timer.set(1)
    m.set('stun', { ...c, kind: 'stun', timer })
    this.hooks.note?.('强烈震荡', this.team[i].c.name + ' · 再次受到攻击，下一次行动无法出手')
  }
  cold(i: number) {
    return this.effects[i].get('cold')?.stacks ?? 0
  }
  weeklyCap?: (i: number) => number
  conquest?: (i: number) => number
  capped(i: number) {
    return Math.max(
      0,
      100 - this.sum(i, 'doom') - (this.conquest?.(i) ?? 0) - (this.weeklyCap?.(i) ?? 0),
    )
  }
  burning(i: number) {
    return this.has(i, 'burn')
  }
  forced(i: number) {
    return this.has(i, 'wrath') ? -1 : this.effects[i].get('taunt')?.value
  }
  seeded(i: number, instance: number) {
    return this.effects[i].delete('seed' + instance + '-seed')
  }
  detonation(i: number) {
    const item = this.effects[i].get('detonate')
    return item ? item.value * item.stacks : 0
  }
  // 每人仅第一次存在抵抗机会的控制可受惠，必中的控制和零概率均按原规则。
  private favorResist(i: number, probability: number) {
    if (!this.hooks.resistFirstControl || probability <= 0 || probability >= 1) return false
    const flag = 1 << i
    if (this.controlTried & flag) return false
    this.controlTried |= flag
    return true
  }
  acceptDomination(i: number, chance: number, ordinal: number) {
    if (!this.life.alive(i) || this.firewall?.[i].turns || this.life.resistDebuff(i, true, ordinal))
      return false
    const prob =
      chance *
      Math.max(0, 1 - (this.hooks.res(i) - this.sum(i, 'resDown')) / 100) *
      (1 - this.life.controlRes(i) / 100)
    return (
      !this.favorResist(i, prob) &&
      roll(this.seed, this.sample, -47, ordinal, 7400 + i) < prob &&
      !this.hooks.guard?.(i) &&
      !this.controlLanded()
    )
  }
  hasShock(i: number) {
    return this.has(i, 'shock')
  }
  shock(i: number) {
    return this.periodicDamage(i, 'shock')
  }
  periodicDamage(i: number, kind: 'shock' | 'wind') {
    let total = 0
    for (const a of this.effects[i].values()) if (a.kind === kind) total += a.value * a.stacks
    return total
  }
  removeBurn(i: number) {
    for (const [key, t] of this.effects[i]) if (t.kind === 'burn') this.effects[i].delete(key)
  }
  hasWind(i: number) {
    return this.has(i, 'wind')
  }
  freeze(i: number) {
    return this.has(i, 'freeze')
  }
  blocked(i: number) {
    return (
      this.has(i, 'dream') ||
      this.has(i, 'fear') ||
      this.freeze(i) ||
      this.has(i, 'stun') ||
      this.has(i, 'entangle') ||
      this.has(i, 'imprison')
    )
  }
  clear(i: number) {
    this.effects[i].clear()
    this.firewall?.[i].set(0)
  }
  // 知更鸟四魂只清除控制，不消耗或移除其他持续负面。
  releaseControls(i: number) {
    for (const [key, t] of this.effects[i])
      if (controls.has(t.kind)) {
        this.effects[i].delete(key)
        this.hooks.note?.('解除控制', this.team[i].c.name + ' · ' + labels[t.kind])
      }
  }
  clean(i: number) {
    const list = this.effects[i]
    for (const priority of [true, false])
      for (const [k, t] of list)
        if (controls.has(t.kind) === priority) {
          list.delete(k)
          this.hooks.note?.('净化负面', this.team[i].c.name + ' · ' + labels[t.kind])
          return true
        }
    return false
  }
  apply(i: number, e: EnemyEffect, source: string, ordinal: number, atk: number) {
    if (!this.life.alive(i) || e.chance <= 0) return
    const type = e.type,
      control = controls.has(type),
      tag = this.team[i].c.name + ' · ' + labels[type]
    if ((control && this.firewall?.[i].turns) || this.life.resistDebuff(i, control, ordinal)) {
      this.hooks.note?.('免疫负面', tag)
      return
    }
    const p =
      (e.chance / 100) *
      Math.max(0, 1 - (this.hooks.res(i) - this.sum(i, 'resDown')) / 100) *
      (1 - (control ? this.life.controlRes(i) : dots.has(type) ? this.life.dotRes(i) : 0) / 100)
    if (
      (control && this.favorResist(i, p)) ||
      roll(this.seed, this.sample, -47, ordinal, 7400 + i) >= p
    ) {
      this.hooks.note?.('抵抗负面', tag)
      return
    }
    if (this.hooks.guard?.(i)) return
    if (type === 'entangle') this.hooks.delay(i, 50)
    if (type === 'stun' && e.value > 0) this.hooks.delay(i, e.value)
    if (type === 'delay' || type === 'imprison') this.hooks.delay(i, e.value)
    if (control && this.controlLanded()) return
    if (type === 'concussion' && this.stunned(i)) return
    if (type !== 'delay') {
      const key = type + (dots.has(type) || type === 'seed' ? source : '')
      const prev = this.effects[i].get(key),
        timer = new TurnCounter()
      timer.set(Math.max(1, e.turns))
      const stacks =
        e.maxStacks != null || type === 'wind'
          ? Math.min(e.maxStacks ?? 5, (prev?.stacks ?? 0) + (e.stacks ?? 1))
          : 1
      this.effects[i].set(key, {
        timer,
        source,
        kind: type,
        stacks,
        value:
          dots.has(type) || type === 'freeze' || type === 'entangle' || type === 'detonate'
            ? Math.min(
                atk * e.value,
                e.targetHpPct == null ? Infinity : (this.life.max[i] * e.targetHpPct) / 100,
              )
            : e.value,
      })
    }
    this.hooks.note?.(
      '施加负面',
      tag + (type === 'delay' ? ' ' + e.value + '%' : ' · ' + e.turns + ' 回合'),
    )
  }
  enter(i: number) {
    this.firewall?.[i].enter()
    if (this.has(i, 'dream'))
      this.life.restore(i, this.life.max[i] * (this.sum(i, 'dream') || 0.35), i, false)
    const ticks: { raw: number; name: string }[] = []
    for (const t of this.effects[i].values()) {
      t.timer.enter()
      if ((dots.has(t.kind) || t.kind === 'freeze' || t.kind === 'entangle') && t.value > 0)
        ticks.push({ raw: t.value * t.stacks, name: labels[t.kind] })
    }
    return ticks
  }
  // 禁锢和纠缠在行动到达前限制插入动作，结算后仍有这次自然行动。
  releaseDelay(i: number) {
    const m = this.effects[i]
    for (const k of ['imprison', 'entangle'] as const)
      if (m.delete(k)) this.hooks.note?.('控制解除', this.team[i].c.name + ' · ' + labels[k])
  }
  leave(i: number) {
    this.firewall?.[i].leave()
    for (const [key, t] of this.effects[i]) {
      if (t.kind === 'cold' || t.kind === 'seed') continue
      t.timer.leave()
      if (!t.timer.turns) this.effects[i].delete(key)
    }
  }
  snapshot() {
    return this.effects.map((m, i) => {
      const labelsForActor = [...m.values()].map(
        (t) =>
          labels[t.kind] +
          (t.stacks > 1 ? '×' + t.stacks : '') +
          (t.kind === 'cold' || t.kind === 'seed' ? '' : ' ' + t.timer.turns),
      )
      if (this.firewall?.[i].turns) labelsForActor.push('防火墙 1')
      return labelsForActor
    })
  }
}
