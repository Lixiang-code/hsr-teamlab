import type { Event } from './rotation'

// 只用于战报复核。即时击破、声援和独立附伤先各取单精度，再累加到显示合计。
// 不回写战斗生命、击杀、统计或计分。独立机制结算与跨波空放的末击不混入本招。
export function damageReadout(event: Event) {
  const ratio = event.supportRatio ?? 0
  let total = 0,
    overkill = 0
  const cumulative: number[] = []
  for (const h of event.segments ?? []) {
    const direct = h.beforeCap ?? h.damage
    overkill += direct - h.damage
    total +=
      Math.fround(direct) + Math.fround(h.breakDamage) + Math.fround((direct + h.breakDamage) * ratio)
    cumulative.push(Math.floor(total))
  }
  for (const hit of event.additions ?? [])
    total += Math.fround(hit.damage) + Math.fround(hit.damage * ratio)
  return { total: Math.floor(total), cumulative, overkill }
}
