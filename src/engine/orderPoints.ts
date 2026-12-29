import type { OrderStep } from './orderTrace'
import type { OrderRequest } from './orderTypes'

// 一次出手由波次、站位或敌人实体和该波第几次行动确定。不能按显示名称或近似时刻配对。
export type OrderPair = {
  kind: 'enemy' | 'ally'
  wave: number
  first: string
  second: string
  firstAV: number
  secondAV: number
  keys: [string, string]
  slot: number
  delta: number
}
export type OrderTime = [index: number, av: number] | null
export function stepKeys(steps: readonly OrderStep[]) {
  const counts = new Map<string, number>()
  return steps.map((s) => {
    const id = s.wave + (s.actor < 0 ? ':e:' + s.enemyId : ':h:' + s.actor)
    const n = (counts.get(id) ?? 0) + 1
    counts.set(id, n)
    return id + ':' + n
  })
}
export function pickTimes(steps: readonly OrderStep[], wanted: readonly string[]): OrderTime[] {
  const keys = stepKeys(steps)
  return wanted.map((key) => {
    const i = keys.indexOf(key)
    return i < 0 ? null : [i, steps[i].av]
  })
}

// 只在实际存在的两次出手间找交点。速度对路程的边际影响约为“可走动的时间 × 速度变化”。
// 首动无变速时可精确求交。后续的拉条、换波、击破和敌方变速只作局部估算，最终要同号重放。
export function orderPoints(
  steps: readonly OrderStep[],
  names: string[],
  { scope, slot }: Pick<OrderRequest, 'scope' | 'slot'>,
) {
  const keys = stepKeys(steps)
  const rows: OrderPair[] = []
  const label = (s: OrderStep) => (s.actor < 0 ? (s.enemy ?? '敌方') : names[s.actor])
  let origin = 0
  let lastMoving = steps[0]
  for (let i = 0; i < steps.length; i++) {
    const a = steps[i]
    if (i && a.wave !== steps[i - 1].wave) origin = a.from
    if (a.actor < 0 && !a.enemyId) continue
    // 多人自然同刻时，后续调度的等待已归零。保留首次到达前的预测，排除被临时拉到零的角色。
    if (a.av > a.from) lastMoving = a
    const base = lastMoving
    const dt = a.av - base.from
    const expected =
      a.actor < 0 ? (a.enemyId === base.foeId ? base.foeWait : Infinity) : base.waits[a.actor]
    if (base.wave !== a.wave || base.av !== a.av || dt <= 1e-8 || Math.abs(expected - dt) > 1e-7)
      continue
    const seen = new Set<string>()
    for (let j = i + 1; j < steps.length; j++) {
      const b = steps[j]
      if (a.wave !== b.wave) break
      if (a.actor === b.actor && (a.actor >= 0 || a.enemyId === b.enemyId)) break
      if (b.actor < 0 && (!b.enemyId || a.actor < 0 || b.enemyId !== base.foeId)) continue
      const other = b.actor < 0 ? 'enemy' : String(b.actor)
      if (seen.has(other)) continue
      seen.add(other)
      const kind = a.actor < 0 || b.actor < 0 ? 'enemy' : 'ally'
      if (scope !== 'all' && scope !== kind) continue
      const wait = b.actor < 0 ? base.foeWait : base.waits[b.actor]
      if (!Number.isFinite(wait) || wait <= 0 || wait < dt - 1e-7) continue
      const difference = Math.max(0, wait - dt)
      // 同速同刻按引擎既有优先顺序裁决。越过交点才改序，保留未舍入精度。
      for (const who of [b.actor, a.actor]) {
        if (who < 0 || (slot !== undefined && who !== slot)) continue
        const gain = who === b.actor
        const elapsed = (gain ? a.av : base.from + wait) - origin
        if (elapsed <= 0) continue
        const delta = (gain ? 1 : -1) * ((difference * base.speeds[who]) / elapsed + 1e-6)
        if (!Number.isFinite(delta) || Math.abs(delta) > 10) continue
        rows.push({
          kind,
          slot: who,
          delta,
          wave: a.wave,
          first: label(a),
          second: label(b),
          firstAV: a.av,
          secondAV: b.av,
          keys: [keys[i], keys[j]],
        })
      }
    }
  }
  // 先覆盖不同的关系和增减方向，再花预算看相同成员的后续轮。避免靠近同一敌人的一串动作占满。
  const queues = new Map<string, OrderPair[]>()
  for (const row of rows) {
    const key = row.kind + Math.sign(row.delta)
    const bucket = queues.get(key) ?? []
    bucket.push(row)
    queues.set(key, bucket)
  }
  const priority = (p: OrderPair) => Math.abs(p.delta) + p.firstAV / 70
  for (const bucket of queues.values()) bucket.sort((a, b) => priority(a) - priority(b))
  const result: OrderPair[] = []
  for (let i = 0; result.length < rows.length; i++)
    for (const bucket of queues.values()) if (bucket[i]) result.push(bucket[i])
  return result
}
