import { equipmentEffects, type Effect } from '../engine/equipment'

export const effectNames: Record<Effect['stat'], string> = {
  atkPct: '攻击力',
  hpPct: '生命上限',
  defPct: '防御力',
  spdPct: '速度',
  crit: '暴击率',
  cd: '暴击伤害',
  bonus: '伤害',
  elation: '欢愉度',
  basicBonus: '普攻伤害',
  skillBonus: '战技伤害',
  ultBonus: '终结技伤害',
  followBonus: '追加攻击伤害',
  break: '击破特攻',
  ehr: '效果命中',
  res: '效果抵抗',
  heal: '治疗量',
  err: '能量恢复效率',
  ignore: '无视防御',
  advance: '行动提前',
  note: '说明',
}
export const effectElements: Record<string, string> = {
  Physical: '物理',
  Fire: '火',
  Ice: '冰',
  Wind: '风',
  Thunder: '雷',
  Imaginary: '虚数',
  Quantum: '量子',
}

// 四件的结果包含两件效果，分行展示时只保留追加部分。
export function relicBonuses(id: string, kind: string) {
  const pair = equipmentEffects(id, 1, 2)
  const four = kind === 'cavern' ? equipmentEffects(id, 1, 4).slice(pair.length) : []
  return { pair, four }
}

export function effectText({ stat, value, element, when }: Effect) {
  if (stat === 'note') return when
  const type = element ? (effectElements[element] ?? element) + '属性' : ''
  const sign = value >= 0 ? '+' : ''
  const condition = when ? '（' + when + '）' : ''
  return `${type}${effectNames[stat]} ${sign}${value}%${condition}`
}
