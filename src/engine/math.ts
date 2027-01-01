export const EPS = 1e-8
// 按全场连续行动值统计，和原有轮次窗口一样采用左闭右开边界。
export const damageWindowAV = 300
export const inDamageWindow = (av: number) => av < damageWindowAV - EPS
export const windowAV = (cycles: number) => 50 + 100 * cycles
export const shift = (gap: number, advancePct: number) => Math.max(0, gap - 100 * advancePct)
export const remaining = (gap: number, spd: number, dt: number) => Math.max(0, gap - spd * dt)
export function schedule(spd: number, cycles: number, advance = 0) {
  const times: number[] = []
  for (let g = shift(10000, advance); g / spd < windowAV(cycles) - EPS; g += 10000) times.push(g / spd)
  return times
}
export type Hit = {
  raw: number
  bonus: number
  weaken?: number
  critExtra: number
  level: number
  enemy: number
  shred: number
  resistance: number
  vulnerability: number
  broken: boolean
  ignoreToughnessReduction?: boolean
}
export function direct(h: Hit) {
  const def = (h.level + 20) / (h.level + 20 + (h.enemy + 20) * Math.max(0, 1 - h.shred / 100))
  return (
    h.raw *
    (1 + h.bonus / 100) *
    // 狮子吼等造成的虚弱独立乘在增伤之后。击破与真实伤害不接收此参数。
    Math.max(0, 1 - (h.weaken ?? 0) / 100) *
    (1 + h.critExtra / 100) *
    def *
    (1 - h.resistance / 100) *
    (1 + h.vulnerability / 100) *
    (h.broken || h.ignoreToughnessReduction ? 1 : 0.9)
  )
}
// 以样本、角色、动作序号独立寻址，同一对照组的暴击判定可复现。
export function roll(seed: number, sample: number, id: number, ordinal: number, segment: number) {
  let x =
    seed ^
    Math.imul(sample + 1, 0x9e3779b9) ^
    Math.imul(id, 0x27d4eb2d) ^
    Math.imul(ordinal, 0x85ebca6b) ^
    Math.imul(segment, 0xc2b2ae35)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
