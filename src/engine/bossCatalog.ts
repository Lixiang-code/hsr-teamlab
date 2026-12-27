import { enemy4Catalog } from './enemy4'
export { boss4Ids, bossAdd4Ids } from './enemy4'
import raw from './bossNumbers.json'
import { enemy3Catalog } from './enemy3'
export { boss3Ids, bossAdd3Ids } from './enemy3'
import { enemy2Catalog } from './enemy2'
export { sharedRoster, boss2Ids, bossAdd2Ids } from './enemy2'
import type { EnemyProfile } from './enemyCatalog'

export type BossProfile = EnemyProfile & {
  boss: boolean
  phases: number
  phaseHP: number[]
  phaseToughness: number[]
  phaseWeaknesses: EnemyProfile['weaknesses'][]
  phaseNotes: string[]
  initialDelayRatio: number
  summonIds: string[]
  startAdds?: string[]
  noToughness?: boolean
  idle?: boolean
}

const descriptions: Record<string, string[]> = {
  '1004010': ['召唤冰锋，锁定冻结与蓄力群攻。'],
  '1004020': ['召唤银鬃铁卫并给其他敌人施加一次屏障。'],
  '1004030': ['有增援时再部署其他单位，压制射击可延后行动。'],
  '1014010': ['召唤辅助机械臂，单体延后与群体轰炸交替。'],
  '2004010': ['触电、言灵和群攻轮换。'],
  '2004020': ['飞剑在场时进入剑阵，剑气近后接天河泻。'],
  '2024010': ['召唤肃风、缃叶之杪。', '追加繁花与嘉实之杪，成熟后施放斑龙触。'],
  '2024020': ['本体无韧性，依赖其他敌人。'],
  '3024010': ['召唤两件雕塑，强化其中一件。', '召唤四件雕塑，进行多目标强化。'],
  '8024011': ['以风化和幼蛰虫为主。', '新增次蛰虫与虫群突袭蓄力。'],
  '8024010': ['繁殖幼蛰虫。', '开始蓄力虫群突袭。', '分裂出一只满血个体，两只各自行动和结算。'],
  '8025010': ['孳孽虫甲与蚀蛰虫。', '孕灾虫甲与坍星之卵。'],
  '8015010': ['优先摧毁两手和引擎，随后攻击本体。', '重建三个部件，再次击倒本体。'],
  '8015020': ['丰饶玄莲与风属性攻势。', '破灭玄莲与雷属性攻势。', '同时召唤两类玄莲。'],
  '1005010': [
    '灭世纪的预兆锁定后，下次行动向该目标施放裂魂寒流。',
    '创世者的决意转为虚数攻击，可按实测面板提速。',
  ],
}
// 将面板资料、可执行分支和仍需实战复核的细节分开，避免把图鉴中的技能名当成覆盖证明。
const limits: Record<keyof typeof raw, string> = {
  '1004010': '冰封与群攻充能顺序拟合，未计入雪国圣徒的烈怒的增伤。',
  '1004020': '普通模板的屏障只保护其他敌人，未模拟宇宙变体的共享护盾与合击。',
  '1004030': '按现有友军锁韧。再部署优先选基础攻击高者，选人规则待核。',
  '1014010': '机械臂的拘束、过载与解除按普通个体拟合。高效轰炸只确认单段倍率，可能低估群伤。',
  '2004010': '言灵后提前 100% 行动，残酷每回合至多一次。强制友伤的倍率和精确结算窗口仍待核。',
  '2004020': '剑阵保护韧性并加 50 点速度。飞剑随机单弱点，最后一把消失时本体失血 10% 的时机待核。',
  '2024010':
    '蕉覆保护韧性并提升防御。斑龙触清除本体召唤的枝梢，增幅按乘算拟合。回生仅供单阶段剧情对照，两次濒死回复至满血为实验假设。',
  '2024020': '仅拟合分灵扣血与棋快一着。单独登场时允许选中本体，不还原剧情胜负条件。',
  '3024010': '雕塑种类按等概率拟合，强化顺序及授勋的层数和持续时间待核。',
  '8024011': '突袭解除虫群控制，只有已击破个体恢复韧性。段数按虫群数估算，信息素每层按 8% 增伤。',
  '8024010':
    '突袭解除虫群控制，只有已击破个体恢复韧性。第三阶段分裂，分裂体不继承母体状态。传衍信息素跨阶段保留，突袭段数按出手时的虫群数拟合。',
  '8025010': '虫甲受击召虫、被击破削韧并施加易伤。阶段二召唤分支及虫甲减伤待核。',
  '8015010': '本体无独立速度和韧性，三部件未全部击倒前免伤。未模拟超时重组。',
  '8015020': '已接两类玄莲、噬命与破灭。阶段间生命倍率相同，召唤与强化时机拟合，未计场景助战。',
  '1005010':
    '默认档裂魂寒流仅计可确认的单段，历战余响 1005012 按 650% 并判定冻结。二阶段提速值待核，未填写时沿用原速度。未计场景巨臂。',
  '1002011': '冰风按群攻处理，受击回能取场景设置。弱点为火和雷。',
  '1002012': '冰风按同名异弱点个体估算，受击回能取场景设置。弱点为火和量子。',
  '1002013': '永冬余响按 240% 冰群攻，受击回能 10。弱点为火和雷。',
  '1002014': '永冬余响按 240% 冰群攻，受击回能 10。弱点为火和量子。',
  '1012040':
    '过载准备时解除拘束。失能电场按目标生命上限 50% 为基础。默认首动拘束，等待指令仅在对照分支先空等一动，时长待核。',
  '2002020': '彦卿召唤时从雷、风、虚数中抽取一个弱点，击破即移除。未模拟特殊飞剑强化。',
  '2002021': '采用与另一把飞剑相同的抽取规则，独立判定。未模拟特殊飞剑强化。',
  '2022070': '怒噪按单体风伤并施加 2 回合控制。精确持续回合待核。',
  '2022080': '繁生按全体加攻，复还后仅反击一次。触发窗口待核。',
  '2022090': '驻春对全队等额治疗，单体治疗量为枝梢最大生命的 25%。',
  '2022100': '存活时累计嘉实，所属玄鹿的果实达两个即触发斑龙触。',
  '3021020': '授勋每层增伤按敌方 12%、我方 20% 拟合。强化状态按两层处理。',
  '3021030': '致命伤引爆按自身生命上限 60%，强化后按 80%。连锁伤害按直接扣血估算。',
  '3021040': '普通屏障保护银枝，强化后保护敌方全体。致命伤触发我方屏障，抵挡一次攻击。',
  '8012140': '右手群体攻击与禁锢。第二阶段引擎增幅后采用强化招式，单体额外伤害待核。',
  '8012142': '左手单体攻击与纠缠。第二阶段引擎增幅后改为曙光黯然之时。',
  '8013141':
    '引擎狭缝在击破恢复后按指定序列换弱点，缺少记录时保留当前弱点。末日临空仅第二阶段使用，按 8 段合计 360%。',
  '8012200': '锁元扣 1 点战技点，归元回 3 点。自疗按行动内回复自身上限 50% 估算。',
  '8012210': '绽放期间可击破或驱散。破灭按目标生命上限 59% 无视防御，致命伤后休眠两次行动。',
  '8002050': '事件用序列扑满。第二次行动锁韧免控，第三次行动直接退场，不计击杀。',
}
const starts: Record<string, string[]> = {
  '8015010': ['8012140', '8013141', '8012142'],
  '8015020': ['8012200', '8012200'],
}
const rows = Object.values(raw) as Omit<
  BossProfile,
  'note' | 'phaseHP' | 'phaseToughness' | 'phaseWeaknesses' | 'phaseNotes'
>[]
export const bossCatalog: Record<string, BossProfile> = Object.fromEntries(
  rows.map((p) => {
    const limit = limits[p.id as keyof typeof raw]
    const phaseNotes = descriptions[p.id] ?? [limit]
    return [
      p.id,
      {
        ...p,
        phaseNotes,
        phaseHP: Array(p.phases).fill(1),
        phaseToughness: Array(p.phases).fill(p.toughness),
        phaseWeaknesses: Array.from({ length: p.phases }, () => [...p.weaknesses]),
        startAdds: starts[p.id],
        note: limit + ' 出招顺序为拟合。',
      },
    ]
  }),
)
export const bossIds = rows.filter((p) => p.boss).map((p) => p.id)
export const bossAddIds = rows.filter((p) => !p.boss).map((p) => p.id)

Object.assign(bossCatalog, enemy2Catalog, enemy3Catalog, enemy4Catalog)

for (const [i, element] of (['量子', '雷', '风', '火'] as const).entries()) {
  const id = String(1002060 + i)
  bossCatalog[id] = {
    ...bossCatalog['1002013'],
    id,
    name: '无尽寒冬之槊（' + element + '）',
    release: '2.3',
    baseHP: 209.25,
    toughness: 40,
    phaseToughness: [40],
    weaknesses: [element],
    phaseWeaknesses: [[element]],
    elemental: Object.fromEntries(
      Object.keys(bossCatalog['1002013'].elemental).map((type) => [type, type === element ? 0 : 20]),
    ),
    note: '无望冽风的幻灭者二阶段召唤。面板取当期末日幻影实例。',
  }
}
