import { pointLimit } from './capacity'
import type { Unit } from './model'
import type { EncounterState, Follow } from './encounter'
import { pct, star } from './damageStars'
import { roll } from './math'

export type EnhancedHit = {
  /** 对主目标的本段攻击力倍率，100 表示 100%，不再乘整招倍率。 */
  mult: number
  bonus: number
  cd: number
}
export type EnhancedAttack = {
  label: string
  sp: number
  energy: number
  toughness: number
  atkPct: number
  hits: EnhancedHit[]
  speedPct: number
  pen?: number
}
export type PreparationStep = { label: string; sp: number; state: string }
export type Preparation = { sp: number; steps: PreparationStep[] }

const suits = ['万', '钱', '索', '鱼'] as const
// E0、普攻 6 级、战技/天赋/终结技 10 级；主目标分段来源与分歧见 docs/enhanced.md。
const dragonBasic = [
  [30, 70],
  [85.8, 85.8, 88.4],
  [76, 76, 76, 76, 76],
  [71, 71, 71, 71, 71, 71, 74],
] as const
const dragonUlt = [90, 90, 120] as const
const energy = [20, 30, 35, 40] as const
const basicLabel = ['普攻', '一阶强化普攻', '二阶强化普攻', '三阶强化普攻'] as const

/** 每个战斗样本单独创建。非攻击的回合内操作不推进 AV、回合、计时或攻击随机流。 */
export class Enhanced {
  private scales = 0
  get scaleCap() {
    return this.dragonUnit?.exRank ? 4 : 3
  }
  get scaleCount() {
    return this.scales
  }
  addScale() {
    this.scales = Math.min(this.scaleCap, this.scales + 1)
  }
  // 亢心在每段结束后增加。群攻只推进一组六段，叱咤不因本次追击重新叠加。
  dragonFollow(sp: number): EnhancedAttack {
    const e = star(this.dragonUnit)
    const hits = [80, 80, 80, 80, 80, 100].map((mult) => {
      const hit = { mult, bonus: this.heart * this.heartValue, cd: this.roar * this.roarValue }
      this.heart = Math.min(this.heartCap, this.heart + (e >= 1 ? 2 : 1))
      return hit
    })
    return { label: '沧溟间，月落潮平', sp, energy: 5, toughness: 10, atkPct: 0, speedPct: 0, hits }
  }
  private level = 0
  private heart = 0
  private roar = 0
  private tiles: number[] = []
  private closed = false
  private stacks = 0
  private refunded = false
  private drawCount = 0
  private discardCount = 0
  private readonly dragonUnit?: Unit
  private readonly tilesUnit?: Unit
  private readonly tilesSlot: number
  private passiveEnergy = 0
  private autarky = false
  private copy?: EnhancedAttack
  private copyOrigin?: { index: number; serial: number; foe: object }
  private drawSkill = 0
  private roarNew = false
  private nextLeap = 0
  private get heartCap() {
    return star(this.dragonUnit) >= 1 ? 10 : 6
  }
  private get heartValue() {
    return this.dragonUnit ? pct(this.dragonUnit, 'talent') : 10
  }
  private get roarValue() {
    return this.dragonUnit ? pct(this.dragonUnit, 'skill') : 12
  }
  private get tileBoost() {
    return this.tilesUnit ? pct(this.tilesUnit, 'skill', 1) + 10 : 38
  }
  private get tileATK() {
    return this.tilesUnit ? pct(this.tilesUnit, 'talent') : 72
  }
  allyUltimate(id: string) {
    if (id !== '1213' && star(this.dragonUnit) >= 6) this.nextLeap = Math.min(3, this.nextLeap + 1)
  }
  drawEnergy() {
    const n = this.passiveEnergy
    this.passiveEnergy = 0
    return n
  }
  next(fight?: EncounterState | null): (Follow & { copy: EnhancedAttack }) | undefined {
    const copy = this.copy
    if (!copy) return
    const bound = this.copyOrigin
    this.copy = undefined
    this.copyOrigin = undefined
    // 不求人锁定原目标，目标死亡、同槽补位或换波都不会改向其他敌人。
    if (
      bound &&
      fight &&
      (fight.foes[bound.index] !== bound.foe ||
        fight.foes[bound.index].hp <= 0 ||
        (!fight.multiple && fight.targetNumber !== bound.serial))
    )
      return
    return {
      slot: this.tilesSlot,
      name: '不求人',
      mult: copy.hits[0].mult,
      energy: 0,
      hits: 1,
      cd: 0,
      bonus: 0,
      targetIndex: bound?.index,
      copy,
    }
  }

  private readonly maxSP: number
  constructor(
    private readonly seed: number,
    private readonly sample: number,
    team: readonly Unit[] = [],
    private readonly favorAutarky = false,
  ) {
    this.maxSP = pointLimit(team)
    this.dragonUnit = team.find((x) => x.id === '1213')
    this.tilesSlot = team.findIndex((x) => x.id === '1201')
    this.tilesUnit = team[this.tilesSlot]
  }

  // 赐福附伤发生在主攻击之后，不继承普攻/战技专属增伤或异属性球。
  inherited(id: string, ownAttack?: EnhancedAttack) {
    if (id === '1213')
      return { bonus: this.heart * this.heartValue, cd: this.roar * this.roarValue, atkPct: 0 }
    if (id === '1201')
      return {
        bonus: this.stacks * this.tileBoost,
        cd: 0,
        atkPct: ownAttack?.atkPct ?? (this.closed ? this.tileATK : 0),
      }
    return { bonus: 0, cd: 0, atkPct: 0 }
  }
  opening(id: string) {
    if (id === '1201') {
      this.draw()
      this.draw()
    }
    if (id === '1213') this.addScale()
  }
  describe(id: string): string {
    if (id === '1213') {
      const pending = this.level ? ' · 待施放 ' + this.level + ' 阶' : ''
      return (
        '逆鳞 ' +
        this.scales +
        '/' +
        this.scaleCap +
        ' · 亢心 ' +
        this.heart +
        '/' +
        this.heartCap +
        ' · 叱咤 ' +
        this.roar +
        '/4' +
        pending
      )
    }
    if (id !== '1201') return ''
    const face = this.tiles.map((x) => suits[x]).join('') || '空手'
    const phase = this.closed ? '暗杠' : this.fourEqual() ? '已齐，待入场' : this.tiles.length + '/4'
    return '手牌 ' + face + ' · ' + phase + ' · 增伤 ' + this.stacks + '/4'
  }

  private fourEqual() {
    return this.tiles.length === 4 && this.tiles.every((tile) => tile === this.tiles[0])
  }
  /** 自动决策只读取当下已锁定的强化，不摸牌，也不提前消费逆鳞。 */
  get dragonLevel() {
    return this.level
  }
  get tilesReady() {
    return this.closed || this.fourEqual()
  }

  private draw(paired = false): string {
    if (this.closed || (!paired && this.fourEqual())) return ''
    if (star(this.tilesUnit) >= 2) this.passiveEnergy++
    const tile = Math.floor(3 * roll(this.seed, this.sample, 1201, this.drawCount++, 1401))
    // 一次战技同时摸两张。首张凑齐时仍计算第二张的抽牌回能，不拆散已成的暗杠。
    if (this.fourEqual()) return suits[tile]
    if (this.tiles.length < 4) this.tiles.push(tile)
    else {
      // 从五张中优先留下成组的牌。若新抽的花色同为最少，优先保留原手牌。
      const counts = [0, 0, 0]
      for (const existing of this.tiles) counts[existing]++
      counts[tile]++
      const min = Math.min(...counts.filter((n) => n > 0))
      if (counts[tile] > min) {
        const discard = this.tiles.findIndex((x) => counts[x] === min)
        this.tiles[discard] = tile
      }
    }
    return suits[tile]
  }

  private discard() {
    if (!this.tiles.length) return
    const counts = this.tiles.map((tile) => this.tiles.filter((t) => t === tile).length)
    const min = Math.min(...counts)
    const indices = counts.map((_, i) => i).filter((i) => counts[i] === min)
    const r = roll(this.seed, this.sample, 1201, this.discardCount++, 1402)
    this.tiles.splice(indices[Math.floor(r * indices.length)], 1)
  }

  /** 每名我方角色进入普通行动时调用一次。终结技、追击、摸牌、强化选择均不另调。 */
  enter(id: string, qingqueAlive: boolean): string {
    if (!qingqueAlive) return ''
    const drew = this.draw()
    const hadClosed = this.closed
    if (id === '1201' && this.fourEqual()) this.closed = true
    if (!drew && hadClosed === this.closed) return ''
    return (drew ? '青雀摸牌 ' + drew : '青雀进入暗杠') + ' · ' + this.describe('1201')
  }

  /** reserve 只限制可动用的共享战技点。饮月的强化选择不扣点，青雀的战技立即扣点。 */
  canMaximize(sp: number, reserve = 0) {
    return this.scales + Math.max(0, sp - reserve) >= 3
  }
  prepare(id: string, sp: number, reserve = 0, maxSteps = Infinity): Preparation {
    const steps: PreparationStep[] = []
    const floor = Math.max(0, Math.floor(reserve))
    if (id === '1213') {
      const limit = Math.min(3, this.scales + Math.max(0, sp - floor))
      while (this.level < limit) {
        this.level++
        steps.push({ label: '普攻强化至 ' + this.level + ' 阶', sp, state: this.describe(id) })
      }
    } else if (id === '1201') {
      if (this.fourEqual()) this.closed = true
      // 首次返还仍以拥有至少一点为前提。四层只限制增伤，不限制继续抽牌。
      while (steps.length < maxSteps && !this.closed && sp >= 1 && (sp > floor || !this.refunded)) {
        const refund = !this.refunded
        this.refunded = true
        sp -= refund ? 0 : 1
        const drawn = this.draw() + this.draw(true)
        if (
          star(this.tilesUnit) >= 4 &&
          (roll(this.seed, this.sample, 1201, this.drawSkill++, 1410) < 0.24 || this.favorAutarky)
        )
          this.autarky = true
        this.closed = this.fourEqual()
        this.stacks = Math.min(4, this.stacks + 1)
        steps.push({
          label: '战技摸牌 ' + drawn + (refund ? ' · 首次返还 1 点' : ' · 消耗 1 点'),
          sp,
          state: this.describe(id),
        })
      }
    }
    return { sp, steps }
  }

  /** 只在最终普攻或插入终结技结算时调用，传入 prepare 后的剩余点数。 */
  attack(
    id: string,
    action: 'basic' | 'ult',
    sp: number,
    imaginaryWeak = false,
    fight?: EncounterState | null,
  ): EnhancedAttack | undefined {
    if (id === '1213') return this.dragon(action, sp, imaginaryWeak)
    if (id !== '1201') return undefined
    const ult = action === 'ult'
    const enhanced = this.closed || (!ult && this.fourEqual())
    const bonus = this.stacks * this.tileBoost
    if (ult) {
      // 伤害先按施放前状态取值，再补齐手牌。原已暗杠的情况下不储存第二副牌。
      if (!this.closed) this.tiles = [3, 3, 3, 3]
      this.closed = true
    } else if (enhanced) {
      this.closed = false
      this.tiles = []
      if (star(this.tilesUnit) >= 6) sp = Math.min(this.maxSP, sp + 1)
    } else {
      this.discard()
      sp = Math.min(this.maxSP, sp + 1)
    }
    const result: EnhancedAttack = {
      label: ult ? '终结技' : enhanced ? '强化普攻' : '普攻',
      sp,
      energy: ult ? 5 : 20,
      toughness: ult || enhanced ? 20 : 10,
      atkPct: enhanced ? this.tileATK : 0,
      speedPct: !ult && enhanced ? 10 : 0,
      hits: [
        {
          mult: this.tilesUnit
            ? pct(this.tilesUnit, ult ? 'ult' : enhanced ? '08' : 'basic')
            : ult
              ? 200
              : enhanced
                ? 240
                : 100,
          bonus: bonus + (ult && star(this.tilesUnit) >= 1 ? 10 : 0),
          cd: 0,
        },
      ],
    }
    if (!ult && this.autarky) {
      // 普攻打出后暗杠已解除。追击沿用对应的普攻倍率、削韧和战技增伤，单独判定暴击。
      this.copy = { ...result, label: '不求人', energy: 0, speedPct: 0, atkPct: 0 }
      this.copyOrigin = fight
        ? { index: fight.index, serial: fight.targetNumber, foe: fight.foe }
        : undefined
      this.autarky = false
    }
    return result
  }

  private dragon(action: 'basic' | 'ult', sp: number, weak: boolean): EnhancedAttack {
    const ult = action === 'ult'
    // 若选择强化后共享战技点发生变化，重新确认可支付的最高档位。
    const tier = ult ? 0 : Math.min(this.level, this.scales + sp)
    if (!ult) {
      const spent = Math.min(tier, this.scales)
      this.scales -= spent
      sp = tier > 0 ? sp - (tier - spent) : Math.min(this.maxSP, sp + 1)
      this.level = 0
    }
    const e = star(this.dragonUnit)
    const ability = ult ? 'ult' : ['basic', '08', '10', '12'][tier]
    const scale = this.dragonUnit
      ? pct(this.dragonUnit, ability) / (ult ? 300 : [100, 260, 380, 500][tier])
      : 1
    const hits = (ult ? dragonUlt : dragonBasic[tier]).map((mult, index) => {
      if (tier >= 2 && index >= 3) {
        this.roar = Math.min(4, this.roar + 1)
        this.roarNew = true
      }
      const hit = {
        mult: mult * scale,
        bonus: this.heart * this.heartValue,
        cd: this.roar * this.roarValue + (weak ? 24 : 0),
      }
      this.heart = Math.min(this.heartCap, this.heart + (e >= 1 ? 2 : 1))
      return hit
    })
    if (ult) this.scales = Math.min(this.scaleCap, this.scales + (e >= 2 ? 3 : 2))
    const pen = tier === 3 ? this.nextLeap * 20 : 0
    if (tier === 3) this.nextLeap = 0
    return {
      label: ult ? '终结技' : basicLabel[tier],
      ...(pen ? { pen } : {}),
      sp,
      energy: ult ? 5 : energy[tier],
      toughness: ult ? 20 : 10 * (1 + tier),
      atkPct: 0,
      speedPct: 0,
      hits,
    }
  }

  /** 只在本人离开时清除“本回合结束”增益，保留未使用的逆鳞、手牌与暗杠。 */
  leave(id: string) {
    if (id === '1201') {
      this.stacks = 0
      this.autarky = false
    }
    if (id === '1213') {
      this.level = 0
      this.heart = 0
      if (star(this.dragonUnit) < 4 || !this.roarNew) this.roar = 0
      this.roarNew = false
    }
  }
}
