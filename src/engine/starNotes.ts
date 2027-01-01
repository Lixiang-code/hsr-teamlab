import { starOrder4 } from './starOrder4'
import { starOrder3 } from './starOrder3'
import { starOrder2 } from './starOrder2'
import { damageStarNotes } from './damageStars'
import { survivalStarNotes } from './survivalStars'
import type { Unit } from './model'
import { eidolonData, midElation, skillParams } from './eidolonData'
export function has(u: Unit | undefined, n: number) {
  return !!u && (u.eidolon ?? 0) >= n
}
export function val(u: Unit, k: string, i = 0) {
  return skillParams(u.id, u.eidolon ?? 0, k, u.skillBoost, u.training)[i]
}
export function pct(u: Unit, k: string, i = 0) {
  return Math.round(val(u, k, i) * 1e7) / 1e5
}
const support: Record<string, string[]> = {
  '1004': [
    '失重目标每次攻击单独判定',
    '战技按每次命中已减速目标触发天赋和回能',
    '按敌方独立失重状态减抗',
    '逐目标检查战技与终结技的减速状态，新增减速从下一段开始提高双暴',
  ],
  '1005': [
    '每个目标独立判定持续易伤',
    '存活期间增加全队持续伤害',
    '本人施加的技能触电、击破触电和游丝各自触发回能',
    '触电的倍率和计时含秘技及追击',
  ],
  '1006': [
    '逐目标登记负面，整次至多五次回能',
    '全体易伤，命中后逐目标判缺陷',
    '逐目标结算附伤，单人至多五份',
    '目标负面计数至多五种',
  ],
  '1009': [
    '第六段随机弹射',
    '施放终结技后跳过下次蓄能扣除',
    '两层起提高回能效率',
    '降低每回合蓄能扣减',
  ],
  '1101': [
    '随机返还与自身冷却',
    '被拉者出手后获得加速',
    '队友普攻命中风弱点后追击，按布洛妮娅回合重置',
    '战技增伤延长至两个完整回合',
  ],
  '1106': ['逐个击杀回能', '驱散成功后提速', '独立判定冰抗降低', '按目标当前负面附伤'],
  '1108': [
    '增加一次弹射',
    '阵亡时向其他存活者传播风化',
    '战技按命中前的风化总层数逐段引爆，含击破风化，目标阵亡后重选弹射',
    '天赋风化提高基础倍率',
  ],
  '1111': [
    '按目标裂伤授予两回合增伤',
    '命中物理弱点后额外获得斗志',
    '按斗志增加层数累计攻击加成',
    '按直冲拳次数合计额外引爆',
  ],
  '1202': ['持有赐福的目标开大后提速', '每个回合最多一次击杀回能', '提高赐福雷伤', '额外恢复十点能量'],
  '1207': [
    '开场速度增益计入翁瓦克判定',
    '满能触发记录按成员独立，开大重置',
    '有鸣弦时增加自身伤害',
    '开大前先授予一层鸣弦',
  ],
  '1210': ['逐目标降低效果抵抗', '已灼烧时提高新灼烧倍率', '自身灼烧跳伤回能', '吞火层数上限提高'],
  '1215': [
    '终结技受益者击杀拉条，按回合限次',
    '施放战技后自身加速',
    '延长终结技增益',
    '提高承负相关增伤',
  ],
  '1303': [
    '结界期间全队无视 20% 防御',
    '逐段检查敌人韧性，击破后下一段立即提高攻击力 40%',
    '发生弱点击破后提高自身击破特攻',
    '延长结界并提高天赋击破倍率',
  ],
}
export const starNotes: Record<string, string[]> = { ...damageStarNotes, ...survivalStarNotes }
for (const [id, e] of Object.entries(support)) {
  starNotes[id] = [e[0], e[1], '已接入技能等级与对应参数', e[2], '已接入技能等级与对应参数', e[3]].map(
    (t) => (t.startsWith('已接入') ? t : (/待核|合并/.test(t) ? '部分 · ' : '已接入 · ') + t),
  )
}

for (const [id, timings] of Object.entries({ ...starOrder2, ...starOrder3, ...starOrder4 })) {
  let position = 0
  starNotes[id] = eidolonData[id].map((r, k) => {
    if (!r.levels) return timings[position++]
    if (midElation[id]) return '普通技能按对应分支升级，欢愉技升到 ' + (k === 2 ? 11 : 12) + ' 级。'
    return '技能等级随星魂改变，按升级后的参数参与计算。'
  })
}
