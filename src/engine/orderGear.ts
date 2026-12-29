import { mainEdits, numericEdits } from './editKeys'
import { resolve, type Member } from './model'
import { planFor } from './relicPlans'
import { maxRoll, subKeys, subRules, tableScale } from './relicTypes'
import { relicKit, savedKit } from './relics'

const fixed = new Set<string>([...mainEdits, ...numericEdits, 'budget', 'panel'])
const speedIndex = subKeys.indexOf('spd')
const speedUnit = maxRoll('spd')
const step = Math.round(subRules.spd[2] * tableScale)
const scaled = (n: number) => Math.round(n * tableScale)
export const quantizedOrderDelta = (delta: number) =>
  (Math.sign(delta) * Math.ceil((Math.abs(delta) * tableScale) / step) * step) / tableScale

// 与期望表一致，强度按各词条满档归一化。每件至少四种副属性，另有至多五次强化。
// 每种副词条的期望出现率至多为 min(1, 期望值 / 最低档)，这也限制了可让出的份额。
function room(values: number[], offset: number, from: number, to: number) {
  let upgrades = 5
  let lines = 4
  for (const [i, k] of subKeys.entries()) {
    const n = values[offset + i] / tableScale
    if (i !== from && i !== to) upgrades -= Math.max(0, n / maxRoll(k) - 1)
    if (i !== from) lines -= Math.min(1, n / subRules[k][1])
  }
  const src = subKeys[from]
  const dst = subKeys[to]
  // 加速只使用有评分且超过一次初始低档的部分，不将零碎杂项洗成有效速度。
  const reserve = subRules[src][1] * (src === 'spd' ? Math.max(0, lines) : 1)
  return Math.min(
    (values[offset + from] / tableScale - reserve) / maxRoll(src),
    1 + upgrades - values[offset + to] / tableScale / maxRoll(dst),
  )
}

// delta 来自两次行动的相对顺序。仅向外取到足以跨越断点的速度档差，不扫描中间档。
// 同件内等强度交换的是副词条期望，不声称玩家已有一件逐条完全相同的实物。
export function orderGear(m: Member, delta: number) {
  const f = m.relicFit
  if (
    !Number.isFinite(delta) ||
    !delta ||
    m.mode !== 'gear' ||
    !f ||
    f.grade === '作弊' ||
    f.grade === '自定义' ||
    f.manualMains ||
    m.manualFields?.some((k) => fixed.has(k))
  )
    return
  const faster = delta > 0
  const sign = faster ? 1 : -1
  let needed = scaled(Math.abs(quantizedOrderDelta(delta)))
  if (!Number.isSafeInteger(needed) || (!faster && needed > scaled(m.spd))) return
  const kit = savedKit(m)
  if (!kit) return
  const { weights } = planFor(m.id, m.relicRole, f.profileGrade ?? f.grade)
  const values = kit.pieces.flatMap((piece) => subKeys.map((k) => scaled(piece.subs[k] ?? 0)))
  // 跨过套装速度门槛时，按换速后的暴击率预留空间。
  let critRoom = faster ? 0 : 100 - resolve({ ...m, spd: m.spd - needed / tableScale }).crit
  const candidates: { offset: number; index: number; score: number; room: number }[] = []
  for (const [j, piece] of kit.pieces.entries()) {
    if (piece.main === 'spd' || !piece.subs.spd) continue
    const offset = j * subKeys.length
    for (const [index, key] of subKeys.entries()) {
      const score = weights[key] ?? 0
      if (key === 'spd' || key === piece.main || !piece.subs[key] || score <= 0) continue
      const capacity = room(values, offset, faster ? index : speedIndex, faster ? speedIndex : index)
      if (capacity > 0) candidates.push({ offset, index, score, room: capacity })
    }
  }
  // 增速先让出低权重强化，降速优先返还核心属性。同分时尽量少动部位。
  candidates.sort((a, b) => sign * (a.score - b.score) || b.room - a.room)
  for (const { offset, index } of candidates) {
    const key = subKeys[index]
    const cap = room(values, offset, faster ? index : speedIndex, faster ? speedIndex : index)
    const usable = !faster && key === 'crit' ? Math.min(cap, critRoom / maxRoll(key)) : cap
    const speed = Math.min(needed, Math.floor(usable * speedUnit * tableScale + 1e-6))
    if (speed <= 0) continue
    const value = Math.round((speed * maxRoll(key)) / speedUnit)
    values[offset + speedIndex] += sign * speed
    values[offset + index] -= sign * value
    if (key === 'crit') critRoom -= value / tableScale
    needed -= speed
    if (!needed) break
  }
  if (needed) return
  const packed = { values, spend: kit.pieces.map((p) => p.spend) }
  const member = relicKit(m, f.grade, f.mains, undefined, packed).member
  if (f.profileGrade) member.relicFit!.profileGrade = f.profileGrade
  const actual = scaled(resolve(member).spd - resolve(m).spd) / tableScale
  if (sign * actual < Math.abs(delta)) return
  const costs = subKeys.flatMap((key) => {
    const value = scaled(member[key] - m[key]) / tableScale
    return key !== 'spd' && value ? [{ key, value }] : []
  })
  if (!costs.length) return
  return { member, delta: actual, costs }
}
