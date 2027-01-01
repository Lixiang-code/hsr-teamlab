import type { Unit } from './model'

export type Technique = {
  kind: 'attack' | 'field' | 'buff' | 'other'
  summary: string
  limits?: string
}

type OpeningAttack = {
  // atk、hp 是整招的百分比倍率。toughness 是整招主目标基础削韧值。
  atk: number
  hp: number
  hits: number
  toughness: number
  ignoreWeakness?: boolean
}

type OpeningDebuff = {
  name:
    | '冻结'
    | '火易伤'
    | '禁锢'
    | '触电'
    | '虚弱'
    | '减防'
    | '延后'
    | '灼烧'
    | '裂伤'
    | '吞火'
    | '承负'
    | '降攻'
    | '减速'
  chance: number
  turns: number
  value: number
  fixed?: boolean
}

type Effect = {
  energy?: number
  attack?: OpeningAttack
  buff?: { team: boolean; atkPct: number; turns: number }
  debuff?: OpeningDebuff
  special?: string
}

export type OpeningPlan = Effect & { slot: number; id: string; kind: Technique['kind'] }

const attack = (atk: number, toughness = 20, hits = 1, hp = 0): OpeningAttack => ({
  atk,
  hp,
  hits,
  toughness,
})
const debuff = (name: OpeningDebuff['name'], value: number, turns: number): OpeningDebuff => ({
  name,
  value,
  turns,
  chance: 100,
})

// 将短说明与参数放在同一记录中。每个角色的特殊状态由对应战斗模块实际结算。
const table: Record<string, Technique & Effect> = {
  '1501': {
    kind: 'buff',
    summary: '入场火伤并恢复两点战技点',
    special: 'planarcadia',
    attack: attack(50),
  },
  '1502': { kind: 'buff', summary: '免费施放战技展开结界', special: 'planarcadia' },
  '1503': {
    kind: 'buff',
    summary: '入场获得二十点抵御资源，开怪的队友成为美学底本',
    special: 'planarcadia',
  },
  '1504': {
    kind: 'buff',
    summary: '入场群攻并增加一次充能',
    special: 'planarcadia',
    attack: attack(100, 0),
  },
  '1505': {
    kind: 'attack',
    summary: '入场群攻与二十点好活当赏',
    special: 'planarcadia',
    attack: attack(100),
  },
  '1506': {
    kind: 'buff',
    summary: '由银狼本人开怪，每波开场按九十九点好活打出盲盒',
    special: 'planarcadia',
  },
  '1507': { kind: 'attack', summary: '嘲讽并获得两回合减伤', special: 'planarcadia' },
  '1508': { kind: 'buff', summary: '入场额外十点宝石能量', special: 'planarcadia' },
  '1509': {
    kind: 'field',
    summary: '入场雷伤并获得三点兴致',
    special: 'planarcadia',
    attack: attack(200),
  },
  '1510': { kind: 'attack', summary: '每波开场自动施放一次战技', special: 'planarcadia' },
  '1511': { kind: 'field', summary: '固定计入二十笑点的额外时刻', special: 'planarcadia' },
  '1512': { kind: 'buff', summary: '入场提前两成并获六点气氛与全队增伤', special: 'planarcadia' },
  '1513': {
    kind: 'attack',
    summary: '入场群攻并获得热意和好活当赏',
    special: 'planarcadia',
    attack: attack(100),
  },
  '1514': {
    kind: 'attack',
    summary: '开局三点咬合力与十点能量',
    special: 'planarcadia',
    attack: attack(50),
  },
  '1515': { kind: 'buff', summary: '进场免费触发战技', special: 'planarcadia' },
  '8009': { kind: 'buff', summary: '入场随机提高全队欢愉度', special: 'planarcadia' },
  '1401': {
    kind: 'buff',
    summary: '开场攻击提高60%',
    special: 'amphoreus',
    buff: { team: false, atkPct: 60, turns: 2 },
  },
  '1402': {
    kind: 'attack',
    summary: '召唤衣匠并造成全体雷伤',
    special: 'amphoreus',
    attack: attack(100),
    energy: 30,
  },
  '8007': {
    kind: 'field',
    summary: '敌方延后50%并造成冰伤',
    special: 'amphoreus',
    attack: attack(100, 0),
  },
  '1403': { kind: 'buff', summary: '神启持续三回合', special: 'amphoreus' },
  '1404': {
    kind: 'other',
    summary: '获得 50 点充能，群攻并嘲讽',
    special: 'amphoreus',
    attack: attack(0, 0, 1, 80),
  },
  '1407': { kind: 'attack', summary: '半血召唤死龙并展开境界', special: 'amphoreus' },
  '1405': { kind: 'other', summary: '入场植入开怪者属性弱点', special: 'amphoreus' },
  '1409': { kind: 'buff', summary: '全体回复并提高生命上限', special: 'amphoreus' },
  '1406': {
    kind: 'buff',
    summary: '入场量子攻击并提高该次记录',
    special: 'amphoreus',
    attack: attack(100, 0),
  },
  '1408': { kind: 'attack', summary: '全队回能和每波群攻', special: 'amphoreus', attack: attack(200) },
  '1014': {
    kind: 'buff',
    summary: '攻击增益与两点共鸣',
    special: 'amphoreus',
    buff: { team: false, atkPct: 35, turns: 2 },
  },
  '1015': {
    kind: 'attack',
    summary: '全体量子伤害与初始充能',
    special: 'amphoreus',
    attack: attack(200),
  },
  '1410': { kind: 'field', summary: '每名敌人判定两种持续状态', special: 'amphoreus' },
  '1412': { kind: 'buff', summary: '开局为预设受益人施放军功', special: 'amphoreus' },
  '1413': { kind: 'buff', summary: '忆灵暴伤与初始忆质', special: 'amphoreus' },
  '1414': { kind: 'buff', summary: '开场施放同袍和全队盾', special: 'amphoreus' },
  '1415': { kind: 'field', summary: '入场展开真实伤害结界', special: 'amphoreus' },
  '1321': { kind: 'field', summary: '战技结界与开战削韧转化', special: 'amphoreus' },
  '1306': { kind: 'buff', summary: '回3战技点和20能量', special: 'penacony', energy: 20 },
  '1307': { kind: 'buff', summary: '递减判定奥迹', special: 'penacony' },
  '1312': { kind: 'field', summary: '追加2次弹射', special: 'penacony' },
  '1308': {
    kind: 'attack',
    summary: '无视弱点雷伤',
    special: 'penacony',
    attack: { ...attack(200), ignoreWeakness: true },
  },
  '1301': { kind: 'attack', summary: '火伤与酩酊', special: 'penacony', attack: attack(50) },
  '1304': { kind: 'buff', summary: '随机防御增益', special: 'penacony' },
  '1309': { kind: 'field', summary: '每波回复5能量', special: 'penacony' },
  '1315': { kind: 'buff', summary: '首次对峙植入物理弱点', special: 'penacony' },
  '8005': { kind: 'buff', summary: '全队击破特攻提高两回合', special: 'penacony' },
  '1310': { kind: 'attack', summary: '火弱点与火伤', special: 'penacony', attack: attack(200) },
  '1314': { kind: 'other', summary: '群伤并获得15层当品', special: 'penacony', attack: attack(50, 0) },
  '1218': { kind: 'field', summary: '全体火伤及烬煨', special: 'penacony', attack: attack(100, 0) },
  '1221': { kind: 'buff', summary: '开场强化反击', special: 'penacony' },
  '1224': { kind: 'buff', summary: '回能与秘技充能', special: 'penacony', energy: 30 },
  '1220': { kind: 'other', summary: '初始飞黄及暴击风伤', special: 'penacony', attack: attack(200, 0) },
  '1222': { kind: 'buff', summary: '召唤浮元并施加醇醉', special: 'penacony' },
  '1223': { kind: 'buff', summary: '两回合增伤', special: 'penacony' },
  '1317': {
    kind: 'attack',
    summary: '群体削韧和回能',
    special: 'penacony',
    energy: 10,
    attack: { ...attack(0, 30), ignoreWeakness: true },
  },
  '1225': { kind: 'other', summary: '初始拉条和全体减防', special: 'penacony' },
  '1313': { kind: 'buff', summary: '首次施放技能增伤', special: 'penacony' },
  '1001': {
    kind: 'attack',
    summary: '冰属性先攻，尝试冻结目标 1 回合，解冻时造成 50% 攻击力的附伤。',
    attack: attack(0),
    debuff: debuff('冻结', 50, 1),
  },
  '1002': {
    kind: 'buff',
    summary: '自身攻击力提高 40%，持续 3 回合。',
    buff: { team: false, atkPct: 40, turns: 3 },
  },
  '1003': {
    kind: 'field',
    summary: '尝试使目标受到的火属性伤害提高 10%，持续 2 回合。',
    debuff: debuff('火易伤', 10, 2),
  },
  '1004': {
    kind: 'field',
    summary: '尝试禁锢目标 1 回合，行动延后 20%，速度降低 10%。',
    debuff: debuff('禁锢', 20, 1),
  },
  '1005': {
    kind: 'attack',
    summary: '造成 50% 攻击力的雷伤，尝试施加与强化后终结技相同的触电，持续 2 回合。',
    attack: attack(50),
    debuff: debuff('触电', 290, 2),
  },
  '1006': {
    kind: 'attack',
    summary: '造成 80% 攻击力的量子伤害，无视弱点属性削韧 20。',
    attack: { ...attack(80), ignoreWeakness: true },
  },
  '1008': { kind: 'attack', summary: '造成 80% 攻击力的雷伤。', attack: attack(80) },
  '1009': {
    kind: 'attack',
    summary: '造成 50% 攻击力的火伤，命中可获得蓄能。',
    attack: attack(50),
    special: '蓄能',
  },
  '1013': {
    kind: 'buff',
    summary: '自身攻击力提高 40%，持续 3 回合。',
    buff: { team: false, atkPct: 40, turns: 3 },
  },
  '1101': {
    kind: 'buff',
    summary: '全队攻击力提高 15%，各自持续 2 回合。',
    buff: { team: true, atkPct: 15, turns: 2 },
  },
  '1102': {
    kind: 'attack',
    summary: '本人先攻时进入增幅，造成一次战技倍率的必暴量子伤害。',
    limits: '按强化后形态计算 360% 攻击力，保留普通先攻的 10 点削韧。',
    attack: attack(360, 10),
    special: '增幅',
  },
  '1103': {
    kind: 'attack',
    summary: '造成 50% 攻击力的雷伤，尝试施加每回合 50% 的触电，持续 3 回合。',
    attack: attack(50),
    debuff: debuff('触电', 50, 3),
  },
  '1104': {
    kind: 'buff',
    summary: '为全队各提供自身防御力 24% 加 150 的护盾，持续 2 回合。',
    special: '群体护盾',
  },
  '1105': {
    kind: 'attack',
    summary: '造成 80% 攻击力的物理伤害，尝试使目标造成的伤害降低 30%，持续 1 回合。',
    attack: attack(80),
    debuff: debuff('虚弱', 30, 1),
  },
  '1106': {
    kind: 'attack',
    summary: '造成 80% 攻击力的冰伤，尝试降低目标 20% 防御力，持续 2 回合。',
    attack: attack(80),
    debuff: debuff('减防', 20, 2),
  },
  '1107': {
    kind: 'attack',
    summary: '物理属性先攻，提高自身受击权重，持续 2 回合。',
    attack: attack(0),
    special: '嘲讽提高',
  },
  '1108': {
    kind: 'other',
    summary: '主动开战时令目标行动延后 25%。',
    limits: '假设已命中战前干扰范围。',
    debuff: { ...debuff('延后', 25, 0), fixed: true },
  },
  '1109': {
    kind: 'attack',
    summary: '造成 50% 攻击力的火伤，尝试施加每回合 50% 的灼烧，持续 3 回合。',
    attack: attack(50),
    debuff: debuff('灼烧', 50, 3),
  },
  '1110': {
    kind: 'buff',
    summary: '为全队施加 2 回合持续治疗，每次回复玲可生命上限的 3.6% 加 96。',
    limits: '秘技按明示的 2 回合处理，行迹是否额外延长仍待核对。',
    special: '持续治疗',
  },
  '1111': {
    kind: 'attack',
    summary: '造成 50% 攻击力的物理伤害，尝试附加战技裂伤，额外获得 1 层斗志。',
    attack: attack(50),
    debuff: debuff('裂伤', 338, 3),
    special: '斗志',
  },
  '1112': {
    kind: 'buff',
    summary: '账账首次攻击后，托帕恢复 60 点能量。',
    limits: '实际回能在账账首次攻击时触发，战斗开始时不预先计入。',
    special: '首次账账攻击',
  },
  '1201': {
    kind: 'buff',
    summary: '进入战斗时额外摸两张牌，保留常规回合的摸牌机会。',
    special: '摸牌',
  },
  '1202': {
    kind: 'buff',
    summary: '战前为自身恢复 50 点能量，不超过能量上限。',
    limits: '可连续施放，每次回能 50。初始能量按施放前填写。',
    energy: 50,
  },
  '1203': { kind: 'buff', summary: '直接展开天赋结界，持续罗刹自身 2 回合。', special: '结界' },
  '1204': { kind: 'buff', summary: '神君首次行动的初始攻击段数从 3 增至 6。', special: '神君加段' },
  '1205': {
    kind: 'attack',
    summary: '消耗自身生命上限的 20%，造成生命上限 40% 的风伤。',
    attack: attack(0, 20, 1, 40),
    special: '耗血',
  },
  '1206': { kind: 'attack', summary: '造成 80% 攻击力的物理伤害。', attack: attack(80) },
  '1207': {
    kind: 'attack',
    summary: '本人先攻后获得 2 层鸣弦号令。',
    limits: '切换角色会中止疾行，按驭空本人普通先攻削韧。',
    attack: attack(0, 10),
    special: '鸣弦号令',
  },
  '1208': { kind: 'buff', summary: '直接开启穷观阵，持续符玄自身 2 回合。', special: '穷观阵' },
  '1209': {
    kind: 'buff',
    summary: '前 2 回合攻击生命比例至少 50% 的目标时，伤害提高 30%。',
    special: '高血量增伤',
  },
  '1210': {
    kind: 'attack',
    summary: '弹射 4 次，每次造成攻击力 50% 的火伤并尝试施加吞火。',
    limits: '四次分别选取存活目标，各目标的吞火单独叠层。',
    attack: attack(200, 20, 4),
    debuff: debuff('吞火', 7, 3),
  },
  '1211': {
    kind: 'buff',
    summary: '全队获得 2 回合生息，满行迹时每人至多触发 3 次受击治疗。',
    special: '生息',
  },
  '1212': {
    kind: 'field',
    summary: '获得 15 点能量和 1 层朔望，尝试冻结 1 回合，按强化后生命倍率结算。',
    energy: 15,
    debuff: debuff('冻结', 80, 1),
    special: '朔望',
  },
  '1213': {
    kind: 'attack',
    summary: '本人先攻后造成 120% 攻击力的虚数伤害，获得 1 枚逆鳞。',
    limits: '按特殊先攻削韧 10，普通先攻不再重复扣韧。',
    attack: attack(120, 10),
    special: '逆鳞',
  },
  '1214': { kind: 'attack', summary: '造成 80% 攻击力的量子伤害。', attack: attack(80) },
  '1215': {
    kind: 'attack',
    summary: '物理属性先攻，直接为目标施加可触发两次回点的承负。',
    attack: attack(0),
    debuff: { ...debuff('承负', 2, 0), fixed: true },
  },
  '1217': {
    kind: 'other',
    summary: '尝试降低敌人 25% 攻击力，持续 2 回合。',
    limits: '假设已在战斗前使敌人进入魄散。',
    debuff: debuff('降攻', 25, 2),
  },
  '1302': {
    kind: 'other',
    summary: '先攻触发 80% 攻击力的物理伤害，自身恢复 15 点能量。',
    limits: '按战前干扰与另一个开怪动作共存处理，未确认独立削韧，暂不加算。',
    attack: attack(80, 0),
    energy: 15,
  },
  '1303': {
    kind: 'buff',
    summary: '开战时自动施放一次战技，不扣战技点。',
    limits: '普通关卡不含模拟宇宙的附加削韧和击破伤害。',
    special: '自动战技',
  },
  '1305': {
    kind: 'field',
    summary: '尝试降低目标 15% 速度，持续 2 回合。',
    debuff: debuff('减速', 15, 2),
  },
  '8001': {
    kind: 'other',
    summary: '战前为全队各回复自身生命上限的 15%。',
    limits: '满血入场不增加生命，不产生战斗内治疗触发。',
    special: '战前治疗',
  },
  '8003': {
    kind: 'buff',
    summary: '自身获得防御力 30% 加 384 的护盾，持续 1 回合。',
    special: '个人护盾',
  },
}

export const techniques: Record<string, Technique> = Object.fromEntries(
  Object.entries(table).map(([id, { kind, summary, limits }]) => [
    id,
    { kind, summary, ...(limits ? { limits } : {}) },
  ]),
)

function phase(id: string) {
  if (id === '1303') return 3
  if (table[id].kind === 'attack') return 2
  if (table[id].kind === 'field' || table[id].kind === 'other') return 1
  return 0
}

/** 只解析本场启用的秘技。显式拒绝冲突配置，避免选了多个开怪角色却悄悄忽略其中之一。 */
export function openingPlans(team: Unit[], active: string[]): OpeningPlan[] {
  if (!active.length) return []
  const ids = new Set<string>()
  const exclusive = new Set<string>()
  const plans: OpeningPlan[] = []
  for (const id of active) {
    const slot = team.findIndex((u) => u.id === id)
    if (slot < 0 || !Object.hasOwn(table, id)) throw new Error('请选择队内有秘技数据的角色')
    if (ids.has(id) && id !== '1202') throw new Error('该角色的秘技不能重复选择')
    if (id === '1202' && active.filter((k) => k === id).length > 3)
      throw new Error('停云至多三次即可从零回满能量')
    ids.add(id)
    const { kind, energy, attack, buff, debuff, special } = table[id]
    if (kind === 'field' || kind === 'attack') {
      if (exclusive.has(kind))
        throw new Error(kind === 'field' ? '只能保留一个秘技领域' : '只能指定一名开怪角色')
      exclusive.add(kind)
    }
    plans.push({
      slot,
      id,
      kind,
      ...(energy ? { energy } : {}),
      ...(attack ? { attack: { ...attack } } : {}),
      ...(buff ? { buff: { ...buff } } : {}),
      ...(debuff ? { debuff: { ...debuff } } : {}),
      ...(special ? { special } : {}),
    })
  }
  return plans.sort((a, b) => phase(a.id) - phase(b.id))
}
