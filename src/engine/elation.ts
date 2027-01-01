// 按行动条的剩余路程调度。角色速度变化时无需回算上一个行动点。
import { remaining, shift } from './math'
import { TurnCounter } from './turns'

export const billing: Record<string, number> = {
  '1503': 104,
  '1502': 116,
  '8009': 120,
  '1501': 144,
  '1505': 146,
  '1513': 156,
  '1506': 999,
  // 星神角色的显示编号为 0，按其天赋固定压轴。
  '1511': Infinity,
}
// 计伤与逐段附伤发生变化的队伍。昔涟只在逐段联动海瑟音结界时受影响。
export function usesHitUpdate(ids: readonly string[], oceanPerHit = false) {
  return (
    ids.some((id) => billing[id] != null || id === '1224') ||
    (oceanPerHit && ids.includes('1415') && ids.includes('1410'))
  )
}
// 用于恢复凹分和 BOX 旧记录。命中任一修正时不能混用旧样本。
export function affectedByElationUpdate(ids: readonly string[], stage = '') {
  return (
    ids.includes('1505') ||
    ids.includes('8009') ||
    (ids.includes('1503') && (ids.includes('1511') || ids.every((id) => billing[id] != null))) ||
    stage.startsWith('king-48-')
  )
}
// 战熄潮平通过中立战斗事件 30505 加入时刻，技能 3050501 的参演优先级为 149。
export const pureFictionElation = { hits: 15, percentPerHit: 350, billing: 149 } as const
export function ahaSpeed(speeds: number[], base = 80) {
  return [...speeds].sort((a, b) => b - a).reduce((v, s, k) => v + (s * 0.2) / 2 ** k, base)
}
export function elationBase(percent: number, elation: number, punch: number, merrymake = 0) {
  const x = Math.max(0, punch)
  return (
    ((7535.1066 * percent) / 100) *
    (1 + elation / 100) *
    (1 + (5 * x) / (x + 240)) *
    (1 + merrymake / 100)
  )
}
export class Award {
  private batches: { amount: number; timer: TurnCounter; pearl?: boolean }[] = []
  get total() {
    return this.batches.reduce((n, t) => n + t.amount, 0)
  }
  add(amount: number, turns: number, refreshPearl = false) {
    if (amount <= 0) return
    // 真珠底本的留存量单独计时。刷新时不回收旧值，也不重放获得好活的效果。
    if (refreshPearl) {
      const retained = this.batches.find((t) => t.pearl)
      if (retained) {
        retained.amount += amount
        retained.timer.set(turns)
        return
      }
    }
    const timer = new TurnCounter()
    timer.set(turns)
    this.batches.push({ amount, timer, pearl: refreshPearl })
  }
  extend(n: number) {
    for (const b of this.batches) b.timer.extend(n)
  }
  enter() {
    for (const { timer } of this.batches) timer.enter()
  }
  leave() {
    let lost = 0
    this.batches = this.batches.filter((t) => {
      t.timer.leave()
      if (!t.timer.turns) lost += t.amount
      return t.timer.turns > 0
    })
    return lost
  }
}
export type Show = { points: number; source: string; fixed: boolean; vortex: boolean; factor: number }
export class AhaClock {
  punch = 0
  gap = 10000
  current?: Show
  private shows: Show[] = []
  get pending() {
    return this.shows.length
  }
  time(speed: number) {
    return this.punch > 0 && speed > 0 ? this.gap / speed : Infinity
  }
  step(dt: number, speed: number) {
    if (this.punch > 0) this.gap = remaining(this.gap, speed, dt)
  }
  push(n: number) {
    this.gap = shift(this.gap, n)
  }
  change(n: number) {
    const old = this.punch
    this.punch = Math.max(0, this.punch + n)
    if (!this.punch) this.gap = 10000
    return this.punch - old
  }
  extra(points: number, source: string, vortex = false, factor = 1) {
    this.shows.push({ points, source, vortex, factor, fixed: true })
  }
  natural() {
    this.gap = 10000
    this.shows.push({ points: this.punch, source: '自然行动', fixed: false, vortex: false, factor: 1 })
  }
  take() {
    if (this.current) return
    return (this.current = this.shows.shift())
  }
  finish(keep: boolean) {
    const active = this.current
    this.current = undefined
    if (!active || active.fixed || keep) return 0
    // 参演时的计伤快照与最终转换的数额分开。自然回合还会结转当次新增的笑点。
    return -this.change(-this.punch)
  }
}

// 按普通弹射编号插入盲盒，补给命中目标数不改变后续弹射的位置。
// 恢复进度记录下一个待处理步骤，换波正好卡在补给处时先发放补给。
export const silverSequence = Array.from({ length: 100 }, (_, k) => k + 1).flatMap((n) =>
  [33, 66, 100].includes(n) ? [n, 'box' as const] : [n],
)
export const silverLast = silverSequence.length

// 首次红红火火不晚于第三次互动，之后跨回合累计。每场直播的上限由调用方控制。
export class SparxiePrizes {
  private drawn = false
  private misses = 0
  draw(chance: number, roll: () => number) {
    if (this.misses >= (this.drawn ? 6 : 2) || roll() < chance) {
      this.drawn = true
      this.misses = 0
      return true
    }
    this.misses++
    return false
  }
}
