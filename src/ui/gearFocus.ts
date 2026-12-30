import { subKeys, type RelicPlan, type SubKey } from '../engine/relicTypes'

// 仅控制显示。角色面板合并固定值和百分比，遗器词条保持独立，避免固定攻击跟随攻击百分比一起点亮。
const fixed = new Set(['atk', 'hp', 'def'])
const panelKey = (key: string) => (fixed.has(key) ? key + 'Pct' : key)
export function gearFocus(
  plan: { weights: RelicPlan['weights']; mains: readonly string[] },
  subsOnly = false,
) {
  const weight = (key: string) => plan.weights[key as SubKey] ?? 0
  const rated = subKeys
    .filter((k) => !fixed.has(k) && weight(k) > 0)
    .sort((a, b) => weight(b) - weight(a))
  const best = weight(rated[0])
  const high = new Set<string>()
  const mains = new Set<string>(plan.mains)
  // 将高分和相同分值的属性作为一组。跨过四项时，整组留在次级，避免按属性声明顺序拆分同分。
  function addTier(score: number) {
    const keys = rated.filter((k) => weight(k) === score && !high.has(k))
    if (high.size + keys.length <= 4) for (const key of keys) high.add(key)
  }
  const scores = [...new Set(rated.map(weight))]
  for (const score of scores) {
    if (score < Math.max(5, best * 0.6)) break
    addTier(score)
  }
  // 速度鞋与充能绳、治疗衣决定循环或治疗能力，后两者没有对应的副词条评分。
  if (!subsOnly)
    for (const key of ['spd', 'err', 'heal']) {
      if (high.size < 4 && mains.has(key)) high.add(key)
    }
  for (const score of scores) {
    if (high.size >= 2 || score < 4) break
    addTier(score)
  }
  function level(key: string) {
    if (high.has(key)) return 'high'
    if (
      weight(key) >= 4 ||
      (!subsOnly &&
        mains.has(key) &&
        (weight(key) >= 3 || ['bonus', 'err', 'heal', 'spd'].includes(key)))
    )
      return 'medium'
    return undefined
  }
  function order(key: string) {
    return (high.has(key) ? 200 : level(key) ? 100 : 0) + weight(key)
  }
  function attrs(key: string, combined = false) {
    const k = combined ? panelKey(key) : key
    return {
      'data-emphasis': level(k),
      'data-core': (high.has(k) && weight(k) === best && best > 0) || undefined,
    }
  }
  // 队伍卡片先列速度和面板重点，再按当前定位的原始评分补齐。同分保留面板顺序。
  function partyRows<T extends { key: string }>(rows: T[]) {
    const required = rows
      .filter(({ key }) => key === 'spd' || high.has(panelKey(key)))
      .sort((a, b) => Number(b.key === 'spd') - Number(a.key === 'spd'))
    if (required.length >= 4) return required
    const extra = rows
      .filter((row) => !required.includes(row))
      .sort((a, b) => weight(panelKey(b.key)) - weight(panelKey(a.key)))
    return required.concat(extra.slice(0, 4 - required.length))
  }
  return { attrs, order, high, partyRows }
}
