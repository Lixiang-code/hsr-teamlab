import { direct, EPS } from './math'

type Action = 'basic' | 'skill' | 'ult' | 'follow'
type LossRow = readonly [basic: number, skill: number, ult: number, follow: number]

// 采用界面削韧值，单个主目标，普通普攻、0 星魂。弹射全部落在同一目标。
// 例外分支与来源见 docs/break.md。神君的追击列为单段数值。
const table: Record<string, LossRow> = {
  '1501': [10, 0, 20, 0],
  '1502': [10, 0, 0, 0],
  '1503': [10, 0, 0, 0],
  '1504': [10, 20, 30, 5],
  '1505': [10, 20, 65, 10],
  '1506': [10, 10, 0, 0],
  '1507': [10, 30, 0, 30],
  '1508': [10, 20, 30, 20],
  '1509': [10, 20, 60, 20],
  '1510': [10, 0, 48, 0],
  '1511': [10, 0, 45, 10],
  '1512': [10, 0, 0, 0],
  '1513': [10, 10, 20, 0],
  '1514': [10, 20, 20, 10],
  '1515': [10, 0, 20, 0],
  '8009': [10, 20, 0, 0],
  '1401': [10, 15, 20, 0],
  '1402': [10, 0, 0, 0],
  '8007': [10, 0, 0, 0],
  '1403': [10, 0, 20, 5],
  '1404': [10, 20, 20, 0],
  '1407': [10, 20, 0, 0],
  '1405': [10, 30, 20, 0],
  '1409': [10, 0, 0, 0],
  '1406': [10, 20, 30, 20],
  '1408': [10, 20, 0, 0],
  '1014': [10, 20, 60, 0],
  '1015': [10, 20, 30, 10],
  '1410': [10, 10, 20, 0],
  '1412': [10, 0, 20, 0],
  '1413': [10, 0, 0, 0],
  '1414': [10, 0, 20, 20],
  '1415': [10, 0, 0, 0],
  '1321': [10, 10, 20, 15],
  '1306': [10, 0, 0, 0],
  '1307': [10, 20, 20, 0],
  '1312': [10, 20, 20, 0],
  '1308': [10, 20, 40, 0],
  '1301': [10, 0, 20, 0],
  '1304': [10, 0, 30, 70 / 3],
  '1309': [10, 0, 0, 0],
  '1315': [10, 0, 30, 0],
  '8005': [10, 40, 0, 0],
  '1310': [10, 20, 0, 0],
  '1314': [10, 0, 20, 10],
  '1218': [10, 20, 20, 0],
  '1221': [10, 20, 0, 10],
  '1224': [10, 0, 30, 5],
  '1220': [10, 20, 30, 5],
  '1222': [10, 10, 20, 10],
  '1223': [10, 20, 30, 10],
  '1317': [10, 10, 0, 0],
  '1225': [10, 0, 20, 0],
  '1313': [10, 0, 0, 0],
  '1001': [10, 0, 20, 10], // 三月七
  '1002': [10, 20, 30, 0], // 丹恒
  '1003': [10, 20, 20, 10], // 姬子
  '1004': [10, 50, 20, 0], // 瓦尔特，强化后五次弹射
  '1005': [10, 20, 20, 10], // 卡芙卡
  '1006': [10, 20, 20, 0], // 银狼，强化后群体终结技
  '1008': [10, 20, 20, 0], // 阿兰
  '1009': [10, 30, 0, 0], // 艾丝妲
  '1013': [10, 10, 20, 5], // 黑塔
  '1101': [10, 0, 0, 0], // 布洛妮娅
  '1102': [10, 20, 30, 0], // 希儿
  '1103': [10, 20, 20, 0], // 希露瓦
  '1104': [10, 20, 0, 0], // 杰帕德
  '1105': [10, 0, 0, 0], // 娜塔莎
  '1106': [10, 20, 20, 0], // 佩拉
  '1107': [10, 10, 0, 10], // 克拉拉
  '1108': [10, 30, 20, 0], // 桑博
  '1109': [10, 20, 30, 0], // 虎克
  '1110': [10, 0, 0, 0], // 玲可
  '1111': [10, 20, 30, 0], // 卢卡
  '1112': [10, 20, 0, 20], // 托帕与账账
  '1201': [10, 0, 20, 0], // 青雀
  '1202': [10, 0, 0, 0], // 停云
  '1203': [10, 0, 20, 0], // 罗刹
  '1204': [10, 10, 20, 5], // 景元
  '1205': [10, 0, 20, 10], // 刃
  '1206': [10, 20, 30, 0], // 素裳
  '1207': [10, 0, 30, 0], // 驭空，未触发天赋
  '1208': [10, 0, 20, 0], // 符玄
  '1209': [10, 20, 30, 10], // 彦卿
  '1210': [10, 20, 20, 0], // 桂乃芬
  '1211': [10, 0, 0, 0], // 白露
  '1212': [10, 20, 20, 0], // 镜流
  '1213': [10, 0, 20, 0], // 丹恒·饮月
  '1214': [10, 20, 40, 15], // 雪衣
  '1215': [10, 20, 0, 0], // 寒鸦
  '1217': [10, 0, 0, 0], // 藿藿
  '1302': [10, 10, 50, 0], // 银枝，180 能量分支
  '1303': [10, 0, 0, 0], // 阮·梅
  '1305': [10, 20, 30, 10], // 真理医生
  '8001': [10, 20, 30, 0], // 毁灭开拓者，单攻终结技
  '8003': [10, 0, 20, 0], // 存护开拓者
}
const index = { basic: 0, skill: 1, ult: 2, follow: 3 } as const

export function toughnessLoss(id: string, action: Action): number {
  return table[id]?.[index[action]] ?? 0
}

export type BreakInput = {
  id: string
  action: Action
  element: string
  slot: number
  breakEffect: number
  efficiency: number
  shred: number
  resistance: number
  vulnerability: number
  hits?: number
  baseLoss?: number
  statusApplied?: boolean
  ignoreWeakness?: boolean
  exoRatio?: number
  repeat?: boolean
}

const levelBase = 3767.5533 // 80 级
const elements = {
  物理: { coefficient: 2, effect: '裂伤' },
  火: { coefficient: 2, effect: '灼烧' },
  风: { coefficient: 1.5, effect: '风化' },
  雷: { coefficient: 1, effect: '触电' },
  冰: { coefficient: 1, effect: '冻结' },
  量子: { coefficient: 0.5, effect: '纠缠' },
  虚数: { coefficient: 0.5, effect: '禁锢' },
} as const
type Effect = (typeof elements)[keyof typeof elements]['effect']
type Status = { slot: number; amount: number; turns: number; stacks: number }
type Tick = { slot: number; effect: Effect; damage: number; fromBreak: true }
const isDot = (effect: Effect) =>
  effect === '裂伤' || effect === '灼烧' || effect === '风化' || effect === '触电'

export class Toughness {
  readonly max: number
  layerSize = 0
  private layerShield?: (count: number) => void
  extraDelay = 0
  unreducedPhysicalBreak = false
  hasRecovered = false
  setLayers(count: number, shield: (count: number) => void) {
    if (!Number.isInteger(count) || count < 1) throw new RangeError('韧性层数必须是正整数')
    this.layerSize = this.max / count
    this.layerShield = shield
  }
  private readonly weaknesses: Set<string>
  private readonly enemyLevel: number
  private readonly enemyHP: number
  private readonly effects = new Map<Effect, Status>()
  exo = 0
  value: number

  constructor(
    max: number,
    weaknesses: string[],
    enemyLevel: number,
    enemyHP: number,
    private readonly normal = false,
  ) {
    this.max = this.value = Math.max(0, max)
    this.weaknesses = new Set(weaknesses)
    this.enemyLevel = enemyLevel
    this.enemyHP = enemyHP
  }

  locked = false
  peakWeakness?: Set<string>
  private implanted = ''
  natural(element: string) {
    return this.weaknesses.has(element)
  }
  /** 天然弱点改变不影响独立植入、已有击破状态或行动进度。 */
  replaceNatural(elements: readonly string[]) {
    this.weaknesses.clear()
    for (const element of elements) this.weaknesses.add(element)
  }
  implant(element: string) {
    this.implanted = element
  }
  weak(element: string) {
    return this.natural(element) || element === this.implanted || !!this.peakWeakness?.has(element)
  }
  get broken() {
    return this.max > 0 && this.value === 0
  }

  get count(): number {
    return this.effects.size
  }

  has(name: string): boolean {
    return this.effects.has(name as Effect)
  }

  /** 虫群突袭解除控制与击破，不结算伤害、不推进持续时间，也不补齐未击破的韧性。 */
  clearControlAndBreak() {
    this.exo = 0
    this.effects.delete('冻结')
    this.effects.delete('禁锢')
    this.effects.delete('纠缠')
    if (this.broken) {
      this.hasRecovered = true
      this.peakWeakness = undefined
      this.value = this.max
    }
  }

  get windStacks() {
    return this.effects.get('风化')?.stacks ?? 0
  }
  get speedFactor() {
    return this.effects.has('禁锢') ? 0.9 : 1
  }

  /** 当前最新的击破状态。多种状态同时存在时按 ticks 分别结算。 */
  get effect(): string {
    let latest = ''
    for (const name of this.effects.keys()) latest = name
    return latest
  }

  /** 每次实际攻击调用一次。一次弹射或多段攻击最多增加一层纠缠。 */
  apply(input: BreakInput) {
    const { id, action, element, slot } = input
    const result: {
      damage: number
      delay: number
      broke: boolean
      loss: number
      virtual?: boolean
      partial?: boolean
    } = { damage: 0, delay: 0, broke: false, loss: 0 }
    const base = input.baseLoss ?? toughnessLoss(id, action)
    if (this.locked || !this.max || !base || !Object.hasOwn(elements, element)) return result
    if (this.broken) {
      const quantum = this.effects.get('纠缠')
      if (quantum && !input.repeat) quantum.stacks = Math.min(5, quantum.stacks + 1)
      if (!this.exo) return result
    }

    // 雪衣终结技无视弱点属性，仍以量子结算。
    if (!input.ignoreWeakness && !this.weak(element) && !(id === '1214' && action === 'ult'))
      return result
    const hits =
      id === '1204' && action === 'follow' ? Math.max(1, Math.min(10, Math.trunc(input.hits ?? 1))) : 1
    const loss = base * hits * Math.max(0, 1 + input.efficiency / 100)
    let strips = 0
    // 真韧性归零所在段的溢出不穿透虚韧性。下一段从新条上继续扣除。
    if (this.broken) {
      result.loss = this.exo - loss <= EPS ? this.exo : loss
      this.exo -= result.loss
      if (this.exo > 0) return result
      result.virtual = true
    } else {
      result.loss = this.value - loss <= EPS ? this.value : loss
      const before = this.value
      this.value -= result.loss
      if (this.layerSize > 0) {
        // 按穿过的完整边界计数，部分条也会给盾，但不挂击破状态或额外推条。
        strips =
          Math.ceil((before - EPS) / this.layerSize) - Math.ceil((this.value - EPS) / this.layerSize)
        if (strips > 0) this.layerShield?.(strips)
      }
      if (!this.broken) {
        if (!strips) return result
        result.partial = true
      } else this.exo = this.max * (input.exoRatio ?? 0)
    }

    const { coefficient, effect } = elements[element as keyof typeof elements]
    const scale = 1 + input.breakEffect / 100
    const toughnessFactor = 0.5 + (this.layerSize || this.max) / 40
    // 状态倍率快照不保存韧性减伤。后续各跳以结算当时的韧性状态重新判断。
    const factor = direct({
      raw: scale,
      level: 80,
      enemy: this.enemyLevel,
      shred: input.shred,
      resistance: input.resistance,
      vulnerability: input.vulnerability,
      broken: true,
      critExtra: 0,
      bonus: 0,
    })
    // 打空真韧性的那一下仍按未破韧计。虚韧性的覆盖层在敌人已击破时才出现。
    const initialReduction =
      result.virtual || (this.unreducedPhysicalBreak && !this.hasRecovered && element === '物理')
        ? 1
        : 0.9
    result.damage =
      levelBase * toughnessFactor * coefficient * factor * Math.max(1, strips) * initialReduction
    if (result.partial) return result
    result.broke = true
    if (input.statusApplied === false) {
      result.delay = 25 + this.extraDelay
      return result
    }
    result.delay = 25 + this.extraDelay + (effect === '纠缠' ? 20 : effect === '禁锢' ? 30 : 0) * scale

    // 精英目标。伤害乘区取击破时快照，第二跳单独重判韧性。
    const stacks =
      effect === '风化'
        ? Math.min(5, (this.effects.get(effect)?.stacks ?? 0) + (this.normal ? 1 : 3))
        : 1
    let raw: number
    switch (effect) {
      case '裂伤':
        raw = Math.min(this.enemyHP * (this.normal ? 0.16 : 0.07), 2 * levelBase * toughnessFactor)
        break
      case '灼烧':
      case '冻结':
      case '风化':
        raw = levelBase
        break
      case '触电':
        raw = 2 * levelBase
        break
      case '纠缠':
        raw = 0.6 * levelBase * toughnessFactor
        break
      case '禁锢':
        raw = 0
        break
    }
    this.effects.delete(effect)
    this.effects.set(effect, { slot, amount: raw * factor, turns: isDot(effect) ? 2 : 1, stacks })
    return result
  }

  private damageNow(dotOnly: boolean) {
    const ticks: Tick[] = []
    let damage = 0
    for (const [effect, status] of this.effects) {
      if ((dotOnly && !isDot(effect)) || !status.amount) continue
      const amount = status.amount * status.stacks * (this.broken ? 1 : 0.9)
      damage += amount
      ticks.push({ slot: status.slot, damage: amount, effect, fromBreak: true })
    }
    return { damage, slot: ticks[0]?.slot ?? -1, ticks }
  }

  /** 只读取可被引爆的四类击破持续伤害，不消耗次数，也不恢复韧性。 */
  detonate() {
    return this.damageNow(true)
  }

  /** 敌方回合开始时，先结算状态。冻结解除的这一次不恢复韧性。 */
  turn(hold = false) {
    const result = this.damageNow(false)
    const skip = this.effects.has('冻结')
    const recovered = this.broken && !skip && !hold
    for (const [name, status] of this.effects) {
      if (--status.turns === 0) this.effects.delete(name)
    }
    if (recovered) {
      this.hasRecovered = true
      this.peakWeakness = undefined
      this.value = this.max
      this.exo = 0
    }
    return { ...result, skip, advance: skip ? 50 : 0, recovered }
  }
}
