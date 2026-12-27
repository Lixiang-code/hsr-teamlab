import data from './peakData.json'
import type { EnemySpec } from './model'
import type { Stage } from './stageTypes'
import { kingRounds } from './challengeKing'
import { EPS } from './math'

type Peak = NonNullable<Stage['peak']>
export type PeakStage = Stage & { peak: Peak }
type Wave = { eliteGroup: number; slots: number; queue: number[]; units: Record<string, EnemySpec> }
type Row = {
  period: number
  title: string
  node: number
  gameStageId: number
  level: number
  tags: number[]
  choices: number[]
  waves: Wave[]
  invasion?: number
  masks?: Record<string, number[]>
}
const tables = data.stages as unknown as Row[]
const byId = new Map(tables.map((s) => [s.gameStageId, s]))
const names: Record<number, string> = data.names
export const peakResistances: Record<string, Record<string, number>> = data.resistances
const supportLimits: Record<number, string> = {
  2: '虹彩行动与队友技能同点的先后待核。',
  3: '长音充能与伤害采用场地基准估算，未单独计入助战削韧。',
  4: '连麦选人和同点转场顺序待核。',
  5: '合金保姆的伤害按场地基准估算，未单独计入助战削韧。',
  11: '破空斩沿用既有击倒倒计时，时长待核。',
}
const describe: Record<number, string> = {
  2: '敌人每损失 1% 生命，我方对其暴伤降低 3%。',
  4: '非精英敌人免伤、锁韧，效果抵抗提高 100%。精英全灭后其余敌人退场。',
  6: '我方在场目标数不等于 4 时全体增伤 60%。',
  7: '终结技无视 40% 防御。命中后自身下次战技也无视 40% 防御。',
  8: '受到队友治疗或护盾后，减伤 25% 且全抗穿透提高 20%，持续 2 回合。',
  20: '全队暴伤提高 50%。治愈的虹彩提供的生命上限增幅额外提高 60%。',
  21: '普攻、战技和终结技增伤 80%。治愈的虹彩为全队额外提供 2000 攻击力。',
  22: '持续伤害全抗穿透提高 40%。治愈的虹彩额外提高全队 30% 速度。',
  32: '全队击破特攻提高 60%。敌人每次韧性归零，击破易伤提高 15%，最多 4 层。',
  33: '全队攻击提高 40%。每次施放「遥远地平的长音」再提高 20%，可叠加。',
  34: '全队增伤 40%。攻击后给目标植入自身属性弱点，直至其从击破中恢复。',
  43: '进入阿哈时刻时随机打出 15 次虚数欢愉伤害。结束后全队全抗穿透提高 10%，持续 2 回合。',
  44: '副战场敌人受到的最终伤害提高 30%，但无法被暴击。',
  45: '全队增伤 40%，主战场的我方目标提速 40%。',
  47: '初始 10 层，每层暴伤降低 15%，全队每消耗 1 战技点移除一层。',
  48: '欢愉度提高 40%。阿哈时刻结束全队固定回能 10%。',
  50: '全队增伤 40%，合金保姆速度提高 50%。',
  53: '欢愉伤害无视 30% 防御。角色回合开始时获得 6 笑点。',
  54: '敌人受到击破伤害提高 30%。每击破一名敌人，全队行动提前 5%。',
  55: '全队增伤 40%。莲华主及其召唤物全属性抗性降低 20%。',
  60: '欢愉度提高 50%，阿哈时刻开始获得 10 笑点。',
  61: '碎星王虫和召唤物增加火、雷弱点，火抗与雷抗各降低 60%。',
  62: '全队增伤 30%，每次击杀额外为击杀者叠加 3% 增伤。',
  66: '首位角色的战技、终结技获得 50% 全抗穿透。',
  67: '全队全抗穿透提高 20%，欢愉伤害再提高 20%。',
  73: '欢愉度提高 40%，欢愉伤害全抗穿透提高 20%，施放欢愉技时翻倍。',
  74: '我方首次进入回合时全队固定回能 25%，全程战技和终结技增伤 40%。',
  76: '自身累计攻击 6 次后禁锢 1 回合并失去 30% 能量。回合开始或触发时清零。',
  80: '敌人受击时获得自身生命上限 1% 的护盾。',
  82: '首位角色的欢愉伤害增笑 50%。',
  84: '「稳态失衡」对血脑屏障造成的伤害提高 50%。',
  85: '敌方减伤 60%。我方在场目标超过 4 个时，每多一个抵消 20% 减伤。',
  87: '场上有 1、2、3、4 个忆灵时，全队分别增伤 20%、25%、30%、50%。',
  88: '敌方韧性无法削减，受到的击破伤害降低 50%。',
  90: '我方忆灵暴击伤害降低 150%。',
  92: '我方治疗量降低 70%。',
  95: '每人首次施放终结技时获得 30 笑点。欢愉角色攻击后为机铠剑界·破空斩固定回能 2%。',
}
describe[83] = describe[66]
for (const [i, n] of [1, 28, 29].entries())
  describe[n] = '初始 ' + (i + 2) + ' 层，每层减伤 15%。韧性归零减一层。' + (i ? '转阶段重置。' : '')
for (const [i, n] of [5, 12, 13].entries())
  describe[n] = '每名受击敌人使攻击者损失 ' + (i + 2) + ' 能量，满能时不扣。击杀固定回能 10 点。'
for (const [i, n] of [17, 18, 19].entries())
  describe[n] =
    '我方受击叠一层，每层额外流失 ' + [0.8, 1.2, 1.6][i] + '% 生命上限。队友治疗或加盾为双方清层。'
for (const [i, n] of [41, 42, 46].entries())
  describe[n] = '每人初始 2 层，每层减伤害 ' + (i + 1) * 10 + '%。本人每次终结技后移除一层。'
for (let i = 0; i < 2; i++) {
  describe[i ? 10 : 3] = '每名敌人受击后，攻击者流失生命上限的 ' + (2 + i) + '%，不会致命。'
  describe[23 + i] = '每受 ' + (6 - i) + ' 次攻击，敌人立即行动。其回合开始清零。'
  describe[25 + i] = '敌人攻击使受击者随机延后 5% 或 ' + (i ? 20 : 10) + '% 行动。'
  describe[35 + i] =
    '敌方受击后叠加 ' +
    (2 + i) +
    '% 减伤和 ' +
    (4 + 2 * i) +
    '% 暴伤减免，最多 10 层。回合开始或击破时清空，击破期间不叠。'
  describe[38 + i * 2] =
    '入场扣除 ' + (i ? 100 : 50) + '% 能量。前两回合，回合外能量恢复效率降低 ' + (i ? 100 : 50) + '%。'
  describe[49 + 19 * i] = '敌人受到追击后易伤提高 15%，持续 2 回合，最多 ' + (4 - i) + ' 层。'
  describe[51 + i] = '入场最快 ' + (1 + i) + ' 人降速 20%，最慢一人提速 15%。'
  describe[56 + i] = '我方造成的伤害降低 ' + (10 + 10 * i) + '%，受到的伤害降低 10%。'
  describe[58 + i] = '我方回合开始流失 ' + (500 + 500 * i) + ' 生命，可致命。'
  describe[63 + i] =
    '敌人受击后叠加 ' +
    (2 + i) +
    '% 减伤和 ' +
    (4 + 2 * i) +
    '% 暴伤减免，最多 10 层。追击或阿哈时刻结束改为移除 5 层。'
  describe[69 + i] =
    '我方施放终结技后全体敌人提速 ' + (i ? 50 : 30) + '%，最多 4 层。敌人自身回合开始清零。'
  describe[71 + i] = '初始 20 层，每层减伤 ' + (2 + i) + '%。每次攻击后移除一层，首领转阶段重置。'
  describe[78 + i] = '对持盾目标，敌方攻击增伤 ' + (i ? 400 : 200) + '%。'
  describe[93 + i] = '入场全队流失最大生命值的 ' + (i ? 70 : 50) + '%。'
}
function makeStage(s: Row): PeakStage {
  const { node, period, title, gameStageId, tags, level } = s
  const knight = node < 4,
    hard = node === 5
  const peak: Peak = {
    period,
    title,
    role: knight ? 'knight' : hard ? 'plight' : 'king',
    ...(knight ? { knight: node } : {}),
    gameStageId,
    tags,
    eliteGroups: s.waves.map((w) => w.eliteGroup),
  }
  const seen = new Map<number, number>()
  const roster = s.waves.map((w) =>
    w.queue.map((mid) => {
      const mask = s.masks?.[mid],
        j = seen.get(mid) ?? 0
      seen.set(mid, j + 1)
      return {
        ...w.units[mid],
        ...(mask && (!mask.length || mask[j]) ? { pollution: s.invasion } : {}),
      }
    }),
  )
  const waves = roster.map((queue, j) => queue.slice(0, s.waves[j].slots)),
    reserves = roster.map((queue, j) => queue.slice(s.waves[j].slots))
  const objective = knight
    ? '胜利时，4 轮内、2 轮内、无人倒下各一星。剩余 4 轮起每轮增伤 50%。'
    : hard
      ? '须在 500 AV 前通关。'
      : '6、4、2 轮内各一星。剩余 4 轮起每轮增伤 50%。'
  return {
    id: 'peak-' + period + '-' + (knight ? node : hard ? 'plight' : 'normal'),
    mode: 'king',
    peak,
    level,
    hard,
    name:
      '第 ' +
      String(period).padStart(3, '0') +
      ' 期 ' +
      title +
      ' · ' +
      (knight ? '骑士（' + '一二三'[node - 1] + '）' : hard ? '绝境' : '将杀王棋'),
    limit: hard ? 500 : 900,
    waves,
    ...(reserves.some((row) => row.length) ? { reserves } : {}),
    ...(s.choices.length
      ? { choices: s.choices.map((k) => ({ key: 'q' + k, name: names[k], note: describe[k] })) }
      : {}),
    source:
      'https://www.hsrarchive.cc/endgame/aa/' +
      period +
      '/?encounter=' +
      (period * 100 + Math.min(node, 4)) +
      ':' +
      (knight ? 'preliminary' : hard ? 'hard' : 'normal'),
    note:
      objective +
      '首轮 300 AV，之后每轮 100 AV，换波不重置。' +
      tags.map((k) => '【' + names[k] + '】' + describe[k]).join('') +
      (s.invasion ? '部分敌人带有 ' + s.invasion + ' 级污染。' : ''),
    caveat:
      (knight ? '单关可独立测试。三骑士分队检查角色互斥，未核验装备库存。' : '按三骑士已完成推演。') +
      (knight ? '' : (supportLimits[period] ?? '')) +
      '沿用同型敌人的行动逻辑，变体出招和插队时序待实录校准。',
  }
}
export const peakStages: PeakStage[] = tables
  .filter((s) => s.period !== 12 || s.node < 4)
  .map(makeStage)
export function peakRow(peak: Peak) {
  return byId.get(peak.gameStageId)!
}
export function peakScore(stage: Stage, clear: number | null, intact: boolean) {
  if (clear == null || clear < 0 || !Number.isFinite(clear) || clear >= stage.limit - EPS) return 0
  const r = kingRounds(clear)
  return stage.peak?.role === 'knight'
    ? Number(r <= 4) + Number(r <= 2) + Number(intact)
    : stage.hard
      ? 1
      : [6, 4, 2].filter((n) => r <= n).length
}
