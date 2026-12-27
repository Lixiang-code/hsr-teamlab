import { EPS, shift } from './math'

export type PointKind = 'start' | 'cycle' | 'wave' | 'turn' | 'enemy' | 'summon' | 'beforeEnd' | 'end'
export type TurnRecord = {
  id: number
  av: number
  kind: PointKind
  owner: string
  start: number
  end: number
  stages: { label: string; note: string; event?: number }[]
}

type Point =
  { kind: 'turn'; slot: number; delta: number } | { kind: 'summon' | 'enemy'; slot: -1; delta: number }

// 只吸收浮点运算舍入噪声。不要用界面 AV 的精度决定先后，也不要把相近的非零 AV 取整。
const roundoff = 64 * Number.EPSILON
const gapZero = roundoff * 10000
const avZero = roundoff * 100
function tied(a: number, b: number) {
  return (
    a === b ||
    (Number.isFinite(a) &&
      Number.isFinite(b) &&
      Math.abs(a - b) <= roundoff * Math.max(100, Math.abs(a), Math.abs(b)))
  )
}

// 只允许在最小等待时间处打开一个常规时点。终结技、追击与额外回合不参与竞争。
// 精确同刻的自然行动暂按我方站位、独立召唤物、敌方。Infinity 表示不在候选中。
export function nextPoint(
  allies: readonly number[],
  enemy: number,
  summon: number,
  priority = -1,
): Point {
  let delta = Math.min(enemy, summon)
  for (const av of allies) if (av < delta) delta = av
  if (!Number.isFinite(delta)) return { kind: 'enemy', slot: -1, delta: Infinity }
  if (delta <= avZero) delta = 0
  if (priority >= 0 && delta === 0 && allies[priority] <= avZero)
    return { kind: 'turn', slot: priority, delta }
  for (let i = 0; i < allies.length; i++)
    if (tied(allies[i], delta)) return { kind: 'turn', slot: i, delta }
  return { kind: tied(summon, delta) ? 'summon' : 'enemy', slot: -1, delta }
}

/**
 * 记录在同一时点内经行动提前而归零的角色。只保存有优先级的槽位，不预排未来的普通行动。
 * 每次常规调度都用当前速度、存活状态和剩余路程重新比较。
 */
export class ActionOrder {
  private readonly ready: number[] = []
  private readonly waits: number[] = []
  constructor(
    private readonly allies: readonly { gap: number }[],
    private readonly speed: (i: number) => number,
    private readonly alive: (i: number) => boolean,
    private readonly advanced?: (i: number, pct: number) => void,
    private readonly canAdvance?: (i: number) => boolean,
  ) {}

  remove(i: number) {
    const index = this.ready.indexOf(i)
    if (index !== -1) this.ready.splice(index, 1)
  }

  private move(i: number, after: number): boolean {
    const state = this.allies[i]
    const before = state.gap
    state.gap = after <= gapZero ? 0 : after
    if (state.gap !== 0) {
      this.remove(i)
      return false
    }
    // 已归零者没有可再提前的路程，包括当前回合已进入但尚未出手的施法者。
    if (before <= gapZero) return false
    this.remove(i)
    return true
  }

  /** 明确指定「立即行动」。该目标在当前窗口的插入动作全部完成后才进入常规回合。 */
  pull(i: number) {
    if (!this.alive(i)) return this.remove(i)
    if (this.canAdvance?.(i) === false) return
    this.advanced?.(i, 100)
    if (this.move(i, 0)) this.ready.unshift(i)
  }

  /** 百分比提前，每 1% 扣 100 点路程。负数表示延后，允许超过 10000。 */
  advance(i: number, percent: number) {
    if (!this.alive(i)) return this.remove(i)
    if (percent > 0 && this.canAdvance?.(i) === false) return
    if (percent > 0) this.advanced?.(i, percent)
    if (this.move(i, shift(this.allies[i].gap, percent))) this.ready.unshift(i)
  }

  /** 同一次群体提前先取施放前的 AV，再统一调整路程。返回本次新归零的顺序。 */
  advanceAll(percent: number, exclude = -1): number[] {
    const before = this.allies.map((state, i) => (this.alive(i) ? state.gap / this.speed(i) : Infinity))
    const moved: number[] = []
    for (let i = 0; i < before.length; i++) {
      if (i === exclude || (percent > 0 && this.canAdvance?.(i) === false)) continue
      if (!Number.isFinite(before[i])) {
        this.remove(i)
        continue
      }
      if (percent > 0) this.advanced?.(i, percent)
      if (this.move(i, shift(this.allies[i].gap, percent))) moved.push(i)
    }
    moved.sort((a, b) => (tied(before[a], before[b]) ? a - b : before[a] - before[b]))
    this.ready.unshift(...moved)
    return moved
  }

  /** 只读当前队列，不消费优先级。光锥选择其他友方时忽略敌人、召唤物及施法者。 */
  currentNext(excluded: number): number {
    const waits = this.allies.map((state, i) =>
      i !== excluded && this.alive(i) ? state.gap / this.speed(i) : Infinity,
    )
    const first = this.ready.find((i) => waits[i] <= avZero && this.allies[i].gap <= gapZero)
    return nextPoint(waits, Infinity, Infinity, first).slot
  }

  /** 在上一时点已离场后调用一次。调用方负责实际推进时钟和重置行动者的路程。 */
  next(dts: readonly number[], enemy: number, summon: number): Point {
    const waits = this.waits
    waits.length = dts.length
    for (let i = 0; i < dts.length; i++) waits[i] = this.alive(i) ? dts[i] : Infinity
    for (let n = this.ready.length - 1; n >= 0; n--) {
      const i = this.ready[n]
      if (!(waits[i] <= avZero) || this.allies[i].gap > gapZero) this.ready.splice(n, 1)
    }
    const point = nextPoint(waits, enemy, summon, this.ready[0])
    if (point.kind === 'turn') this.remove(point.slot)
    return point
  }
}

// 边界与玩家可见的动作分开记录，避免伪造普攻或把同一行动值的两个回合合并。
export class TurnLog {
  readonly records: TurnRecord[] = []
  private current?: TurnRecord
  constructor(private readonly events: unknown[]) {}
  open(kind: PointKind, owner: string, av: number) {
    if (this.current) throw new Error('上一时点尚未关闭')
    const last = this.records.at(-1)
    if (last && (av < last.av - EPS || last.kind === 'end')) throw new Error('时序倒退或战斗已经结束')
    const start = this.events.length
    this.current = { id: this.records.length + 1, kind, owner, av, start, end: start, stages: [] }
    this.records.push(this.current)
  }
  add(label: string, note: string, event?: number) {
    if (!this.current) throw new Error('事件没有所属时点')
    this.current.stages.push({ label, note, ...(event === undefined ? {} : { event }) })
  }
  close() {
    if (!this.current) throw new Error('时点重复关闭')
    this.current.end = this.events.length
    this.current = undefined
  }
}

export type Duration = { turns: number }
export type Statuses<K extends string, T extends Duration> = Partial<Record<K, T>>
// 默认在进入时登记。少量终结技增益在普通出手前再登记，不能在出手后追溯登记。
// 对象身份标记一次授予；同名、同持续回合数的新状态也不能误扣旧状态的回合。
export class TurnDurations<K extends string, T extends Duration> {
  private readonly keys: K[] = []
  private readonly items: (T | undefined)[] = []
  constructor(
    private readonly live: Statuses<K, T>,
    private readonly onAction: readonly K[] = [],
  ) {
    for (const key in live)
      if (!onAction.includes(key as K)) {
        this.keys.push(key as K)
        this.items.push(live[key as K])
      }
  }
  ignore(key: K) {
    const k = this.keys.indexOf(key)
    if (k !== -1) {
      this.keys.splice(k, 1)
      this.items.splice(k, 1)
    }
  }
  beforeAction() {
    for (const key of this.onAction)
      if (this.live[key]) {
        const k = this.keys.indexOf(key)
        if (k === -1) {
          this.keys.push(key)
          this.items.push(this.live[key])
        } else this.items[k] = this.live[key]
      }
  }
  leave(expired: (key: K) => void, observed?: (key: K, before: number, after: number) => void) {
    for (let j = 0; j < this.keys.length; j++) {
      const key = this.keys[j],
        item = this.items[j]
      if (!item || item !== this.live[key] || item.turns === 99) continue
      const before = item.turns
      item.turns--
      observed?.(key, before, item.turns)
      if (item.turns <= 0) expired(key)
    }
    this.keys.length = this.items.length = 0
  }
}

export class TurnCounter {
  private version = 0
  private entered = -1
  private remaining = 0
  get turns() {
    return this.remaining
  }
  // 延长既有持续时间不刷新版本，仍应扣除进入回合时已登记的这一轮。
  extend(n: number) {
    if (this.remaining > 0 && this.remaining < 999) this.remaining += n
  }
  set(turns: number) {
    this.version++
    this.remaining = turns
  }
  enter() {
    this.entered = this.remaining > 0 ? this.version : -1
  }
  leave() {
    if (this.entered === this.version && this.remaining > 0) this.remaining--
    this.entered = -1
  }
}
