import type { Action } from './encounter'
import { roll } from './math'
import type { Unit } from './model'
import { TurnCounter } from './turns'

export type Modifiers = {
  /** 敌方入场时可驱散的防御力加成。数值 20 表示 20%。 */
  enemyDef: number
  /** 命中我方后附加减速的百分比，按角色基础速度计算。 */
  slow: number
  /** 独立施加减速的基础概率，按目标效果抵抗修正。 */
  slowChance: number
}

type Note = (label: string, text: string) => void
const cleansers = new Set(['1001', '1105', '1110', '1101', '1203', '1217'])
const clamp = (pct: number) => Math.max(0, Math.min(100, pct))

/**
 * 单敌实验配置。防御提升属于敌方增益，不计入负面数量。
 * 敌方施加的是普通减速，控制专属免疫、抵抗和持续伤害抵抗均不适用。
 */
export class Cleanse {
  resistOnce?: (slot: number) => boolean
  dispelEnemy?: () => string
  externalClean?: (target: number) => boolean
  private readonly slowing: TurnCounter[]
  private readonly ordinals: number[]
  private readonly nextBonus: boolean[]
  private readonly currentBonus: boolean[]
  private readonly defenses: number[] = []
  private selected = 0
  focus(index: number) {
    this.selected = index
  }
  private get enemyDefense() {
    return this.defenses[this.selected] ?? clamp(this.config?.enemyDef ?? 0)
  }
  private set enemyDefense(v: number) {
    this.defenses[this.selected] = v
  }
  private readonly yukongCooldown = new TurnCounter()

  constructor(
    private readonly team: readonly Unit[],
    private readonly seed: number,
    private readonly sample: number,
    private readonly config?: Modifiers,
    private readonly note?: Note,
  ) {
    this.slowing = team.map(() => new TurnCounter())
    this.ordinals = team.map(() => 0)
    this.nextBonus = team.map(() => false)
    this.currentBonus = team.map(() => false)
    this.newTarget()
  }

  /** 只重建新敌方的增益，保留我方减速、已获得的下一击增伤和随机序号。 */
  newTarget() {
    this.enemyDefense = clamp(this.config?.enemyDef ?? 0)
    if (this.enemyDefense > 0) this.note?.('敌方增益', '防御力提高 ' + this.enemyDefense + '%，可驱散')
  }

  /** 下一波敌人不继承驱散记录。我方减速、襄尺、已排定的下一击加成继续计时。 */
  newWave() {
    this.selected = 0
    this.defenses.length = 0
    this.newTarget()
  }

  get defense() {
    return this.enemyDefense
  }

  count(i: number) {
    return this.slowing[i].turns
  }

  slow(i: number) {
    return this.count(i) > 0 ? clamp(this.config?.slow ?? 0) : 0
  }

  enter(i: number) {
    this.slowing[i].enter()
    if (this.team[i].id === '1207') this.yukongCooldown.enter()
  }

  leave(i: number) {
    const slow = this.slowing[i]
    const before = slow.turns
    slow.leave()
    if (this.team[i].id === '1207') this.yukongCooldown.leave()
    if (before > 0 && slow.turns === 0) this.note?.('减速结束', this.team[i].c.name + ' · 自然到期')
  }

  clear(i: number) {
    this.slowing[i].set(0)
    if (this.team[i].id === '1207') this.yukongCooldown.set(0)
    this.currentBonus[i] = false
    this.nextBonus[i] = false
  }

  /** 襄尺的两回合间隔由实验减速和关卡负面共用。普通效果抵抗成功时不触发。 */
  resistPersonal(i: number, kind = '负面效果') {
    if (this.team[i]?.id !== '1207' || this.yukongCooldown.turns) return false
    this.yukongCooldown.set(2)
    this.note?.('襄尺抵抗', '驭空抵抗' + kind + '，经过本人 2 个常规回合后恢复')
    return true
  }

  /** 由直接受击事件调用，分摊、主动耗血及持续伤害不重复触发。 */
  struck(i: number, ordinal: number, extraRes = 0): boolean {
    const cfg = this.config
    if (!cfg || cfg.slow <= 0 || cfg.slowChance <= 0) return false
    const u = this.team[i]
    // 求生反应先于角色自身的效果抵抗判断。没有尝试施加负面时不扣次数。
    if (this.resistOnce?.(i)) {
      this.note?.('求生反应抵抗', u.c.name + ' · 本次减速未生效')
      return false
    }
    const chance = (clamp(cfg.slowChance) / 100) * (1 - clamp(u.res + extraRes) / 100)
    if (roll(this.seed, this.sample, +u.id, ordinal, 3100) >= chance) {
      this.note?.(
        '减速未生效',
        u.c.name + ' · 修正后命中概率 ' + Number((chance * 100).toFixed(2)) + '%',
      )
      return false
    }
    // 襄尺覆盖普通负面状态。先判断该次减速本来能否命中，未命中不消耗抵抗机会。
    if (this.resistPersonal(i, '减速')) return false
    const refresh = this.count(i) > 0
    this.slowing[i].set(2)
    this.note?.(
      refresh ? '刷新减速' : '施加减速',
      u.c.name + ' · 基础速度降低 ' + this.slow(i) + '%，持续 2 回合',
    )
    return true
  }

  /** 由对应技能或天赋的实际效果调用。返回是否移除状态，便于上层正确消耗净化次数。 */
  clean(source: number, target: number): boolean {
    const caster = this.team[source]
    const arlan = source === target && caster?.id === '1008' && (caster.eidolon ?? 0) >= 2
    const clara = source === target && caster?.id === '1107'
    if (!this.team[target] || (!arlan && !clara && !cleansers.has(caster?.id))) return false
    if (!this.slowing[target].turns) return this.externalClean?.(target) ?? false
    this.slowing[target].set(0)
    this.note?.('净化减速', this.team[source].c.name + ' → ' + this.team[target].c.name)
    return true
  }

  private dispel(i: number, source: string): boolean {
    const enemyBuff = this.dispelEnemy?.()
    if (enemyBuff) {
      this.note?.('驱散增益', this.team[i].c.name + ' · ' + source + '移除' + enemyBuff)
      return true
    }
    if (this.enemyDefense <= 0) return false
    const amount = this.enemyDefense
    this.enemyDefense = 0
    this.note?.('驱散增益', this.team[i].c.name + ' · ' + source + '移除敌方 ' + amount + '% 防御提升')
    return true
  }

  /** 在本次攻击的防御乘区取值之前调用。追歼只提高下一次攻击。 */
  before(i: number, action: Action): boolean {
    const id = this.team[i].id
    if (id === '1106') {
      this.currentBonus[i] = this.nextBonus[i]
      this.nextBonus[i] = false
      if (this.currentBonus[i]) this.note?.('追歼', '佩拉本次攻击增伤 20%')
      if (action === 'skill' && this.dispel(i, '战技')) {
        this.nextBonus[i] = true
        this.note?.('获得追歼', '佩拉下一次攻击增伤 20%')
        return true
      }
    }
    if (id === '1203' && action === 'ult') return this.dispel(i, '终结技')
    if (id === '1111' && action === 'skill') return this.dispel(i, '战技')
    return false
  }

  attackBonus(i: number) {
    return this.currentBonus[i] ? 20 : 0
  }

  /** 重返幽冥按本次主攻击的暴击段数独立尝试，整次攻击最多移除一份。 */
  after(i: number, _action: Action, crits: number): boolean {
    this.currentBonus[i] = false
    const u = this.team[i]
    if (u.passive !== '21031') return false
    const ordinal = this.ordinals[i]++
    if ((!this.dispelEnemy && this.enemyDefense <= 0) || crits <= 0) return false
    const chance = (12 + 4 * u.rank) / 100
    for (let n = 0; n < crits; n++) {
      if (roll(this.seed, this.sample, +u.id, ordinal, 3200 + n) < chance)
        return this.dispel(i, '重返幽冥')
    }
    return false
  }
}
