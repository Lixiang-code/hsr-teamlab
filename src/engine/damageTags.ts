import type { Action } from './encounter'

// 同一笔实扣伤害可以同时满足多种条件。掩码只用于统计，不参与倍率或触发判定。
// 键序也是浏览器计算线程的样本列顺序。
export const singleDamageKeys = [
  'basic',
  'skill',
  'ult',
  'follow',
  'elation',
  'memo',
  'trueDamage',
  'additional',
  'break',
  'superBreak',
  'dot',
  'summon',
  'assist',
  'technique',
  'memoSkill',
  'elationSkill',
  'basicElation',
] as const
export const damagePairKeys = ['basicOrSkill', 'skillOrUlt', 'ultOrFollow'] as const
export const damageTagKeys = [...singleDamageKeys, ...damagePairKeys] as const
export type DamageKey = (typeof damageTagKeys)[number]
export type DamageTags = Record<DamageKey, number>
export const tag = Object.fromEntries(damageTagKeys.map((k, i) => [k, 1 << i])) as Readonly<DamageTags>
const blank = Object.fromEntries(damageTagKeys.map((k) => [k, 0])) as DamageTags
export const emptyDamageTags = (): DamageTags => ({ ...blank })

export function creditTags(values: DamageTags, mask: number, actual: number) {
  // 同一笔伤害命中联合条件的两端也只计一次。不要将重叠的标签均值相加。
  if (mask & (tag.basic | tag.skill)) mask |= tag.basicOrSkill
  if (mask & (tag.skill | tag.ult)) mask |= tag.skillOrUlt
  if (mask & (tag.ult | tag.follow)) mask |= tag.ultOrFollow
  // 每段只访问命中的标签，不分配临时数组。同一标签来自多个判定时也只加一次。
  while (mask) {
    const bit = mask & -mask
    values[damageTagKeys[31 - Math.clz32(bit)]] += actual
    mask ^= bit
  }
}

type Move = {
  tag?: string
  assist?: boolean
  basic?: boolean
  kind?: 'skill' | 'joint' | 'talent'
  memo?: unknown
  show?: boolean
  joy?: number
  convertedBasic?: boolean
}
// 插队动作可借用战技或普攻的执行入口。普通增伤只标主伤类型，不沿来源把附伤、引爆、击破和真伤染上指令标签。
export function hitTags(
  action: Action,
  move: Move | undefined,
  follows: boolean,
  ultimate: boolean,
  basic: boolean,
  summon: boolean,
) {
  let mask = follows ? tag.follow : 0
  if (summon || move?.tag === '龙灵' || move?.tag === '鲨牙布') mask |= tag.summon
  if (move?.joy !== undefined) {
    // 保留普攻来源，但不把转化后的伤害算进普攻增伤或普战增伤的覆盖范围。
    if (move.convertedBasic) mask |= tag.basicElation
    return mask | tag.elation | (move.show ? tag.elationSkill : 0)
  }
  if (move?.memo) {
    mask |= tag.memo
    if (move.kind === 'skill') mask |= tag.memoSkill
    if (move.kind === 'joint') mask |= move.basic ? tag.basic : tag.skill
    return mask
  }
  if (move?.assist) mask |= tag.assist | tag.skill
  if (move?.tag === '万淬心') mask |= tag.skill
  if (basic) mask |= tag.basic
  if (ultimate) mask |= tag.ult
  return mask | tag[action]
}
