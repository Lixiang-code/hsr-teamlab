import type { Grade, RelicPlan, RolePlan } from './relicTypes'

// 预设只写与参照方案的差异。先读参照方案各档的衣服、球和评分，再应用分支。
// 不复制现有面板数值。不同主属性需要按各自掉落率和副属性互斥规则重新制表。
export type AttributePlan = {
  key: string
  title: string
  from?: string
  cavern?: string
  planar?: string
  body?: 'hpPct' | 'defPct' | 'atkPct' | 'heal' | 'ehr' | 'crit' | 'cd'
  feet?: 'spd' | 'atkPct' | 'hpPct' | 'defPct'
  sphere?: 'atkPct' | 'hpPct' | 'defPct' | 'bonus'
  rope?: 'atkPct' | 'hpPct' | 'defPct' | 'break' | 'err'
  priority?: RelicPlan['weights']
  gradePriority?: Partial<Record<Grade, RelicPlan['weights']>>
  basis: '攻略' | '实战配置' | '机制对照' | '玩家经验'
  note: string
  source: string
}
export type AttributeBook = Record<string, AttributePlan[]>

function applyStats(mains: RelicPlan['mains'], weights: RelicPlan['weights'], p: AttributePlan) {
  const [body, feet, sphere, rope] = mains
  const next: RelicPlan['mains'] = [p.body ?? body, p.feet ?? feet, p.sphere ?? sphere, p.rope ?? rope]
  return { mains: next, weights: { ...weights, ...p.priority } }
}

export function attributePlan(base: RolePlan, p: AttributePlan): RolePlan {
  const byGrade: RolePlan['byGrade'] = {}
  const overrides = { ...base.byGrade, ...p.gradePriority }
  for (const grade of Object.keys(overrides) as Grade[]) {
    const specific = base.byGrade?.[grade]
    const preset = applyStats(specific?.mains ?? base.mains, specific?.weights ?? base.weights, p)
    byGrade[grade] = { ...preset, weights: { ...preset.weights, ...p.gradePriority?.[grade] } }
  }
  return {
    ...base,
    key: p.key,
    title: p.title,
    variantOf: base.key,
    basis: p.basis,
    sets: [p.cavern ?? base.sets[0], p.cavern ?? base.sets[1], p.planar ?? base.sets[2]],
    ...applyStats(base.mains, base.weights, p),
    ...(Object.keys(byGrade).length ? { byGrade } : {}),
    note: p.note,
    source: p.source,
  }
}

// 三拐一抢首动。常规能量角色可能同时改变首大，特殊能量角色只比较行动提前。
// 每条独立填写参照鞋、队友顺序和放弃的位面收益，不给全部角色批量套用。
export const vonwacqSource = 'https://wiki.biligame.com/sr/生命的翁瓦克'
export function opener(
  note: string,
  options: Pick<AttributePlan, 'feet' | 'from' | 'priority' | 'cavern' | 'title'> &
    Partial<Pick<AttributePlan, 'basis' | 'source'>>,
): AttributePlan {
  return {
    key: 'opening-dps',
    planar: '308',
    basis: '机制对照',
    source: vonwacqSource,
    ...options,
    note: '入场速度达到 120 时首动提前 40%。' + note,
  }
}
