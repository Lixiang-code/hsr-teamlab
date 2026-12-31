import { z } from './schema'
// 仅用于对照尚缺可复核证据的判定。缺省均沿用主模型，不影响旧方案。
export const rulesSchema = z.strictObject({
  oceanPerHit: z.boolean().optional(),
  pulseFirst: z.boolean().optional(),
  pearl60: z.boolean().optional(),
  ahaRefill: z.boolean().optional(),
  separateSeele: z.boolean().optional(),
  separateSushang: z.boolean().optional(),
  natashaSharedCrit: z.boolean().optional(),
  jingliuSharedCrit: z.boolean().optional(),
  effectiveHeal: z.boolean().optional(),
  fireSplash: z.boolean().optional(),
  shieldBeforeStack: z.boolean().optional(),
  huohuoFirst: z.boolean().optional(),
  trailblazerPerTarget: z.boolean().optional(),
  xueyiPerHit: z.boolean().optional(),
})
export type Rules = z.infer<typeof rulesSchema>
export const assumptions: {
  key: keyof Rules
  title: string
  base: string
  alternate: string
  requires: [string, number][]
  requireAll?: true
}[] = [
  {
    key: 'oceanPerHit',
    requireAll: true,
    title: '昔涟强化普攻 · 海洋之诗与海瑟音结界',
    base: '每个受击目标触发一次',
    alternate: '每段命中触发一次',
    requires: [
      ['1415', 0],
      ['1410', 0],
    ],
  },
  {
    key: 'pulseFirst',
    title: '姬子·启行 E6 · 首次轨道脉冲',
    base: '先用光束攒满 6 点',
    alternate: '开大后立即用当前源能',
    requires: [['1510', 6]],
  },
  {
    key: 'pearl60',
    title: '真珠 · 自动治疗血线',
    base: '最低生命不高于 50%',
    alternate: '最低生命不高于 60%',
    requires: [['1503', 0]],
  },
  {
    key: 'separateSeele',
    title: '希儿 E2 · 战技提速',
    base: '各层独立到期',
    alternate: '双层共同刷新',
    requires: [['1102', 2]],
  },
  {
    key: 'separateSushang',
    title: '素裳 E6 · 天赋提速',
    base: '各层独立到期',
    alternate: '双层共同刷新',
    requires: [['1206', 6]],
  },
  {
    key: 'natashaSharedCrit',
    title: '娜塔莎 E6 · 普攻附伤',
    base: '单独判暴',
    alternate: '随普攻首段判暴',
    requires: [['1105', 6]],
  },
  {
    key: 'jingliuSharedCrit',
    title: '镜流 E1 · 主目标附伤',
    base: '单独判暴',
    alternate: '随主目标首段判暴',
    requires: [['1212', 1]],
  },
  {
    key: 'effectiveHeal',
    title: '白露 E4 / 藿藿 E6 · 治疗增伤',
    base: '满血也生效',
    alternate: '只计有效治疗',
    requires: [
      ['1211', 4],
      ['1217', 6],
    ],
  },
  {
    key: 'fireSplash',
    title: '存护开拓者 E1 · 防御附伤',
    base: '限主目标',
    alternate: '强化普攻也覆盖邻位',
    requires: [['8003', 1]],
  },
  {
    key: 'shieldBeforeStack',
    title: '存护开拓者 E6 · 防御叠层',
    base: '先叠层再加盾',
    alternate: '先加盾再叠层',
    requires: [['8003', 6]],
  },
  {
    key: 'huohuoFirst',
    requireAll: true,
    title: '符玄 E2 与藿藿 E2 同时在场',
    base: '站位在前者优先',
    alternate: '站位在后者优先',
    requires: [
      ['1208', 2],
      ['1217', 2],
    ],
  },
  {
    key: 'trailblazerPerTarget',
    title: '毁灭开拓者 E2 · 弱点回复',
    base: '每招一次',
    alternate: '逐个符合条件的敌人',
    requires: [['8001', 2]],
  },
  {
    key: 'ahaRefill',
    title: '阿哈时刻结束 · 补点对照',
    base: '只结算明确的技能与星魂奖励',
    alternate: '额外按欢愉人数补笑点',
    requires: [
      ['1501', 0],
      ['1502', 0],
      ['1503', 0],
      ['1505', 0],
      ['1506', 0],
      ['1511', 0],
      ['1513', 0],
      ['8009', 0],
    ],
  },
  {
    key: 'xueyiPerHit',
    title: '雪衣 E2 · 追击回复',
    base: '整次追击回复一次',
    alternate: '每次命中回复一次',
    requires: [['1214', 2]],
  },
]

export function ruleApplies(
  rule: (typeof assumptions)[number],
  team: readonly { id: string; eidolon?: number }[],
) {
  const used = ([id, n]: [string, number]) => team.some((m) => m.id === id && (m.eidolon ?? 0) >= n)
  return rule.requireAll ? rule.requires.every(used) : rule.requires.some(used)
}

export function primaryRule(key: keyof Rules, team: readonly { id: string }[]) {
  if (key === 'separateSeele' || key === 'separateSushang') return true
  if (key === 'huohuoFirst')
    return team.findIndex((x) => x.id === '1217') < team.findIndex((x) => x.id === '1208')
  return false
}
export function alternateRule(
  key: keyof Rules,
  rules: Rules | undefined,
  team: readonly { id: string }[],
) {
  return rules?.[key] != null && rules[key] !== primaryRule(key, team)
}
