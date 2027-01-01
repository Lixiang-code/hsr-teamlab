import { z } from './schema'
import { billing } from './elation'

const elationActors: [string, number][] = Object.keys(billing).map((id) => [id, 0])

// 仅用于对照尚缺可复核证据的判定。缺省跟随当前主模型，显式选择可保留旧口径。
export const rulesSchema = z.strictObject({
  oceanPerHit: z.boolean().optional(),
  pulseFirst: z.boolean().optional(),
  pearl60: z.boolean().optional(),
  pearlRetainRefresh: z.boolean().optional(),
  pearlLowReduction: z.boolean().optional(),
  pearlPerHit: z.boolean().optional(),
  ahaRefill: z.boolean().optional(),
  kingFirstGrab: z.boolean().optional(),
  kingSecondBody: z.boolean().optional(),
  kingThirdBody: z.boolean().optional(),
  kingThirdBreak: z.boolean().optional(),
  kingThirdMarks: z.boolean().optional(),
  kingFirstRetake: z.boolean().optional(),
  kingThirdCredit: z.boolean().optional(),
  kingThirdGate: z.boolean().optional(),
  joySkillStart: z.boolean().optional(),
  liveShowPunch: z.boolean().optional(),
  integerJoyAward: z.boolean().optional(),
  joyBonusTiming: z.boolean().optional(),
  foxFollowStart: z.boolean().optional(),
  foxUltToughness: z.boolean().optional(),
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
    key: 'pearlRetainRefresh',
    title: '真珠 · 升格保留的好活当赏',
    base: '每次保留量单独计算剩余回合',
    alternate: '同一底本再次保留时合并余量并刷新期限，普通好活独立到期（录像对照）',
    requires: [['1503', 0]],
  },
  {
    key: 'pearlLowReduction',
    title: '真珠 · 半血减伤幅度',
    base: '生命不高于 50% 时按满级天赋减伤 30%，五魂及以上 33%',
    alternate: '固定减伤 15%，抵御比例仍为 60%（录像对照）',
    requires: [['1503', 0]],
  },
  {
    key: 'pearlPerHit',
    title: '真珠 · 半血减伤时机',
    base: '每段命中前重新判断受击者是否已到半血',
    alternate: '按整次攻击开始时的生命判断',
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
    key: 'kingFirstGrab',
    title: '贪欢王棋 · 第一次藏人后的行动间隔',
    base: '一个首领回合',
    alternate: '两个首领回合（普通难度录像对照）',
    requires: [],
  },
  {
    key: 'kingSecondBody',
    title: '普通王棋 · 神颅二阶段本体未击破时的直伤与附伤',
    base: '沿用未击破倍率 0.9',
    alternate: '本体按 1 计算，双手照常（录像对照）',
    requires: [],
  },
  {
    key: 'kingThirdBody',
    title: '普通王棋 · 三阶段本体首次复韧前的直伤与附伤',
    base: '沿用未击破倍率 0.9',
    alternate: '首次复韧前按 1，复韧后恢复 0.9（录像对照）',
    requires: [],
  },
  {
    key: 'kingThirdBreak',
    title: '普通王棋 · 三阶段本体的物理击破与裂伤',
    base: '物理击破首段按 0.9，两者都享受笑点增伤',
    alternate: '首次复韧前的物理击破按 1，两者均不乘笑点增伤（录像对照）',
    requires: [],
  },
  {
    key: 'kingThirdMarks',
    title: '普通王棋 · 二阶段转入三阶段',
    base: '清除旧阶段负面',
    alternate: '保留本体的欢愉角色和装备标记，沿用剩余回合（录像对照）',
    requires: [],
  },
  {
    key: 'kingFirstRetake',
    title: '普通王棋 · 三阶段首次群攻时疯狂反超',
    base: '本体行动提前 50%',
    alternate: '本次反超后立即再动，开启临时笑点对照时不生效（早期假设）',
    requires: [],
  },
  {
    key: 'kingThirdCredit',
    title: '普通王棋 · 三阶段临时笑点与反超',
    base: '只比较常驻笑点，反超立即提前',
    alternate:
      '临时笑点也计入领先，底本回合或自然时刻结束才执行全队提前，期间失去领先则取消（录像对照）',
    requires: [],
  },
  {
    key: 'kingThirdGate',
    title: '普通王棋 · 三阶段阿哈时刻后的 40 笑点判定',
    base: '时刻补点与战场技能也可触发',
    alternate: '等角色再次获得笑点时判断（录像对照）',
    requires: [],
  },
  {
    key: 'foxUltToughness',
    title: '绯英 · 终结技附伤的击破判定',
    base: '每段主伤削韧后读取该目标的击破状态',
    alternate: '整招结束时读取各目标韧性',
    requires: [['1505', 0]],
  },
  {
    key: 'joySkillStart',
    title: '欢愉主与绯英 · 战技计伤时机',
    base: '按各段结算时的笑点和好活计算',
    alternate: '战技开始时读取王棋计伤笑点与欢愉主附伤所用好活（录像对照）',
    requires: [
      ['8009', 0],
      ['1505', 0],
    ],
  },
  {
    key: 'liveShowPunch',
    title: '自然阿哈时刻 · 参演计伤笑点',
    base: '各角色出手时读取当前笑点，固定点数的额外时刻不变',
    alternate: '全场按开幕笑点计算欢愉技',
    requires: elationActors,
  },
  {
    key: 'integerJoyAward',
    title: '好活当赏 · 计伤精度',
    base: '仅计伤时将好活合计向下取整，保留转移和回能小数',
    alternate: '按完整好活计算',
    requires: elationActors,
  },
  {
    key: 'foxFollowStart',
    title: '绯英 · 狐狸追击附伤',
    base: '在狐狸追击自身回能前读取好活',
    alternate: '在回能后结算附伤时读取好活',
    requires: [['1505', 0]],
  },
  {
    key: 'joyBonusTiming',
    title: '绯英与欢愉主 · 附伤读取好活的时机',
    base: '结算附伤时读取，战技快照不包含额外奖励',
    alternate: '绯英欢愉技额外奖励前读取。欢愉主战技快照计入额外奖励（录像对照）',
    requires: [
      ['1505', 0],
      ['8009', 0],
    ],
  },
  {
    key: 'ahaRefill',
    title: '阿哈时刻结束 · 补点对照',
    base: '只结算明确的技能与星魂奖励',
    alternate: '额外按欢愉人数补笑点',
    requires: elationActors,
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
  stage?: string,
) {
  if (rule.key.startsWith('king')) return stage === 'king-48-normal'
  const used = ([id, n]: [string, number]) => team.some((m) => m.id === id && (m.eidolon ?? 0) >= n)
  return rule.requireAll ? rule.requires.every(used) : rule.requires.some(used)
}

export function primaryRule(key: keyof Rules, team: readonly { id: string }[]) {
  if (
    key === 'separateSeele' ||
    key === 'separateSushang' ||
    key === 'integerJoyAward' ||
    key === 'liveShowPunch' ||
    key === 'foxFollowStart' ||
    key === 'pearlPerHit' ||
    key === 'foxUltToughness'
  )
    return true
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
