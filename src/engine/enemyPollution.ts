import type { EncounterState, Segment } from './encounter'
import { BossBrain } from './bossActions'
type Unit = EncounterState['foes'][number]
type Bar = { level: number; max: number; progress: number; paused: boolean; hits: number }
/** 贪饕压制与造成伤害分开记账。只在最后一条阶段生命归零时创建第二血条。 */
export class Pollution {
  private bars = new Map<number, Bar>()
  private root(x: Unit) {
    return x.pool?.controller ?? x
  }
  begin() {
    for (const b of this.bars.values()) b.paused = false
  }
  take(x: Unit, n: number, kind: Segment, elated: boolean) {
    const root = this.root(x)
    const level = root.target.pollution
    if (!level || root.hp <= 0) return
    const id = root.instance,
      b = this.bars.get(id)
    if (!b) {
      if (n < root.hp) return
      const boss = root.brain instanceof BossBrain ? root.brain : undefined
      if (boss && boss.phase < boss.maxPhase) return
      const multi = boss && boss.maxPhase > 1
      const max = root.target.hp * (multi ? [0, 0.4, 0.72, 1.44, 1.8] : [0, 0.2, 0.4, 0.8, 1.2])[level]
      const actual = root.hp
      if (root.pool) root.pool.max = Math.max(root.pool.max, max)
      root.hp = max
      this.bars.set(id, { level, max, progress: 0, paused: level !== 1, hits: 1 })
      return actual
    }
    if (b.paused && kind !== 'dot' && kind !== 'turbulence') return 0
    const ratio = level >= 3 && elated ? 3 : 1
    const loss = Math.min(n * (1 + ratio), root.hp)
    const actual = loss / (1 + ratio)
    b.progress += loss - actual
    root.hp = Math.max(0, root.hp - loss)
    if (root.hp <= 1e-6) {
      root.hp = 0
      if (b.progress < b.max * (level === 4 ? 0.77 : level === 3 ? 0.6 : 0.4) - 1e-6) {
        root.hp = b.max - b.progress
        b.paused = level !== 1
        b.hits++
      }
    }
    return actual
  }
  max(x: Unit) {
    const b = this.bars.get(this.root(x).instance)
    if (b) return Math.max(x.hp, b.max - b.progress)
  }
  labels(x: Unit) {
    const r = this.root(x),
      level = r.target.pollution,
      b = this.bars.get(r.instance)
    if (!level) return []
    return [
      '污染等级 ' + level,
      ...(b
        ? [
            '贪饕血条 ×' + b.hits,
            '压制 ' + ((100 * b.progress) / b.max).toFixed(1) + '%',
            ...(b.paused ? ['换条锁血'] : []),
          ]
        : []),
    ]
  }
}
