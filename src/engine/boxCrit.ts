import { resolve, type Member } from './model'
import { planFor } from './relicPlans'
import { gearCritCap, mainStats, maxRoll, subKeys, subRules, tableScale } from './relicTypes'
import { relicKit, savedKit, type Mains } from './relics'

const scaled = (n: number) => Math.round(n * tableScale)
const step = scaled(subRules.crit[2])
const width = subKeys.length
const crit = subKeys.indexOf('crit')
const roll = subKeys.map(maxRoll)

// 与配速换词条同口径。同件至多五次强化，四个初始词条必须由剩余副属性的期望出现率覆盖。
function room(values: number[], offset: number, from: number, to: number) {
  let left = 5,
    lines = 4
  for (let i = 0; i < width; i++) {
    if (i === from) continue
    const n = values[offset + i] / tableScale
    lines -= Math.min(1, n / subRules[subKeys[i]][1])
    if (i !== to) left -= Math.max(0, n / roll[i] - 1)
  }
  const reserve = subRules[subKeys[from]][1] * Math.max(0, lines)
  return Math.min(
    (values[offset + from] / tableScale - reserve) / roll[from],
    1 + left - values[offset + to] / tableScale / roll[to],
  )
}

// 只在 BOX 自动配装选定实际光锥后调用。已保存的调速、手填和自定义装均不重算。
export function adjustBoxCrit(m: Member, team?: readonly Member[]): Member {
  const f = m.relicFit
  if (
    m.mode !== 'gear' ||
    !f ||
    f.packed ||
    f.grade === '自定义' ||
    f.grade === '作弊' ||
    m.manualFields?.length ||
    f.manualMains ||
    // 星期日六魂可能将溢出转暴伤，昔涟给记忆开拓者的诗篇读取未封顶的暴击率。
    team?.some((u) => (u.id === '1313' && u.eidolon === 6) || (m.id === '1415' && u.id === '8007'))
  )
    return m
  const { weights } = planFor(m.id, m.relicRole, f.grade)
  if ((weights.crit ?? 0) <= 0) return m
  const u = resolve(m)
  // 唯有沉默在三名以上敌人时失效，不能按单靶面板扣掉这部分。
  const base = u.crit - (u.passive === '21003' ? 9 + 3 * u.rank : 0)
  const excess = scaled(base - 100)
  if (excess < -step || (excess >= 0 && base <= gearCritCap + 1e-8)) return m
  const kit = savedKit(m)
  if (!kit) return m
  const original = kit.pieces.flatMap((p) => subKeys.map((k) => scaled(p.subs[k] ?? 0)))
  const current = f.mains
  const spend = kit.pieces.map((p) => p.spend)
  const destinations = subKeys.filter((k) => k !== 'spd' && k !== 'crit' && (weights[k] ?? 0) > 0)

  function fit(swap: boolean) {
    const mains: Mains = [...current]
    const values = original.slice()
    let delta = excess
    if (swap) {
      // 暴击衣与暴伤衣掉率相同，双暴副词条抽取权重、档距也对称。只镜像躯干部位。
      mains[0] = 'cd'
      const body = 2 * width,
        cd = body + subKeys.indexOf('cd')
      values[body + crit] = Math.round(values[cd] / 2)
      values[cd] = 0
      delta += values[body + crit] - scaled(mainStats.crit)
    }
    // 按 0.324 个百分点的档差向满暴一侧取整，允许在容差内略高于 100%。
    const lower = delta > 0
    const change = Math.floor(delta / step) * step
    let needed = Math.abs(change)
    const sorted = destinations
      .slice()
      .sort(
        (a, b) =>
          (lower ? 1 : -1) * (weights[b]! - weights[a]! || Number(b === 'cd') - Number(a === 'cd')),
      )
    for (const key of sorted) {
      if (!needed) break
      const i = subKeys.indexOf(key)
      for (let j = 0; j < spend.length && needed; j++) {
        const offset = j * width
        if (!values[offset + crit] || !values[offset + i]) continue
        const cap = lower ? room(values, offset, crit, i) : room(values, offset, i, crit)
        const n = Math.min(needed, Math.floor(cap * roll[crit] * tableScale + 1e-6))
        if (n <= 0) continue
        const paid = Math.round((n * roll[i]) / roll[crit])
        values[offset + crit] += lower ? -n : n
        values[offset + i] += lower ? paid : -paid
        needed -= n
      }
    }
    return {
      mains,
      values,
      excess: delta - change + (lower ? needed : -needed),
    }
  }
  let adjusted = fit(false)
  if (adjusted.excess > scaled(gearCritCap - 100) && f.mains[0] === 'crit') adjusted = fit(true)
  if (adjusted.excess === excess) return m
  return relicKit(m, f.grade, adjusted.mains, undefined, { values: adjusted.values, spend }).member
}
