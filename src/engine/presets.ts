// 可复算的实验输入。末尾 field 系列另附公开录像的来源、观察值和限制。
import { defaultConfig, defaultEncounter, template, type Config, type Member } from './model'
function gear(id: string, cone: string, flatSpeed: number, extra: Partial<Member>): Member {
  return {
    ...template(id),
    mode: 'gear',
    cone,
    rank: 1,
    spd: flatSpeed,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 0,
    atk: 352.8,
    hp: 705.6,
    def: 0,
    start: 0,
    ...extra,
  }
}
function dance(start: number): Config {
  return {
    ...defaultConfig(),
    samples: 1,
    sp: 5,
    cycles: 1,
    enemySpd: 1,
    strategy: 'auto',
    team: [
      { ...template('1105', 100), start: 0 },
      { ...template('1211', 110), start: 0 },
      gear('1202', '21018', 13, { rank: 5, start, atkPct: 86.4 }),
      { ...template('1003', 120), start: 0 },
    ],
  }
}
function duel(actor: Member, weakness: '量子' | '虚数' | '雷', toughness: number): Config {
  return {
    ...defaultConfig(),
    samples: 1,
    cycles: 2,
    strategy: 'auto',
    sp: 3,
    enemySpd: 90,
    encounter: { ...defaultEncounter(), hp: 500000, toughness, weaknesses: [weakness] },
    team: [actor, ...['1105', '1106', '1104'].map((id, i) => ({ ...template(id, 115 + i), start: 0 }))],
  }
}
export const scenarios = [
  {
    key: 'dance-before',
    name: '停云 · 出手前开大',
    info: '初始能量 97%，回合初回能后插大，观察第二动的时间。',
    config: dance(97),
  },
  {
    key: 'dance-after',
    name: '停云 · 战技后开大',
    info: '只改为 80% 初始能量。比较本人第二动及队友同时归零的顺序。',
    config: dance(80),
  },
  {
    key: 'dragon',
    name: '饮月 · 三阶强化接大招',
    info: '首动七段后插入终结技，查看增伤、暴伤和逆鳞。',
    config: duel(
      gear('1213', '23015', 32, { start: 62, atkPct: 70, crit: 50, cd: 100, bonus: 38.88 }),
      '虚数',
      60,
    ),
  },
  {
    key: 'tiles',
    name: '青雀 · 同一回合连续摸牌',
    info: '战技点从 5 开始，检查首次返还、牌面与伤害层数。',
    config: { ...duel({ ...template('1201', 144), start: 0 }, '量子', 60), seed: 0, sp: 5 },
  },
  {
    key: 'lord',
    name: '景元 · 神君途中击破',
    info: '战技先削韧 10。神君第二段击破，比较后续各段的伤害。',
    config: duel({ ...template('1204', 130), start: 0, crit: 0, cd: 0 }, '雷', 20),
  },
]

// 用低干扰输入隔离战斗机制，作为公开可复算案例。
function audit(
  team: Member[],
  enemy: Partial<NonNullable<Config['encounter']>> = {},
  overrides: Partial<Config> = {},
): Config {
  return {
    ...defaultConfig(),
    samples: 1,
    cycles: 2,
    sp: 5,
    enemyLevel: 80,
    enemySpd: 100,
    strategy: 'auto',
    team,
    encounter: {
      ...defaultEncounter(),
      hp: 1e6,
      toughness: 90,
      weaknesses: [],
      rawDamage: 0,
      ...enemy,
    },
    ...overrides,
  }
}
const demoUnit = (id: string, spd = 1, attributes: Partial<Member> = {}): Member => ({
  ...template(id, spd),
  atk: 1000,
  hp: 5000,
  def: 1000,
  bonus: 0,
  crit: 0,
  cd: 0,
  start: 0,
  err: 100,
  cone: '',
  ...attributes,
})
const inert = () => ['1105', '1110', '1211'].map((id) => demoUnit(id))
scenarios.push(
  {
    key: 'welt',
    name: '瓦尔特 · 五段弹射',
    info: '主攻击、天赋和行迹分列。每次战技对同一目标最多一次天赋附伤。',
    config: audit([demoUnit('1004', 125, { ehr: 40 }), ...inert()], {}, { enemySpd: 1 }),
  },
  {
    key: 'seele',
    name: '希儿 · 连续补位与再现',
    info: '普通战技与自动战技各自击杀，再现本身不重复产生再现。',
    config: audit([demoUnit('1102', 125), ...inert()], { hp: 1000, targets: 5 }),
  },
  {
    key: 'topaz',
    name: '托帕 · 账账与神君',
    info: '观察两个召唤物如何在同一时间轴独立推进。',
    config: audit(
      [
        demoUnit('1112', 125, { start: 100 }),
        demoUnit('1204', 115),
        demoUnit('1105'),
        demoUnit('1110'),
      ],
      { weaknesses: ['火', '雷'], toughness: 100 },
    ),
  },
  {
    key: 'fuxuan',
    name: '符玄 · 分摊与自疗',
    info: '穷观阵生效后，查看受击者和符玄的实际损血。',
    config: audit(
      [
        demoUnit('1208', 145, { hp: 6700 }),
        demoUnit('1103', 108),
        demoUnit('1003', 115),
        demoUnit('1105', 125),
      ],
      { rawDamage: 4500 },
      { enemySpd: 170, cycles: 4 },
    ),
  },
  {
    key: 'jingliu',
    name: '镜流与刃 · 损血联动',
    info: '查看转魄追加行动、队友损血、莳者叠层和刃的充能。',
    config: audit(
      [
        demoUnit('1212', 140, { hp: 6800 }),
        gear('1205', '23009', 32, { set1: '113', set2: '113', hp: 1200, hpPct: 86, cd: 80 }),
        demoUnit('1203', 126, { atk: 2200 }),
        demoUnit('1106', 142),
      ],
      { weaknesses: ['冰', '风'], rawDamage: 2400 },
      { cycles: 4 },
    ),
  },
  {
    key: 'mei',
    name: '阮·梅 · 击破延长',
    info: '检查击破效率、额外击破伤害与残梅绽的延后恢复。',
    config: audit(
      [
        demoUnit('1303', 150, { start: 100, break: 160 }),
        demoUnit('1002', 134),
        demoUnit('1111', 126),
        demoUnit('1105', 120),
      ],
      { toughness: 30, weaknesses: ['风'] },
    ),
  },
  {
    key: 'dispel',
    name: '佩拉 · 驱散与净化',
    info: '入场防御增益与受击减速是可选实验条件。检查驱散时点和负面状态计时。',
    config: audit(
      [demoUnit('1106', 134), demoUnit('1002', 128), demoUnit('1101', 127), demoUnit('1105', 120)],
      { rawDamage: 5100, modifiers: { enemyDef: 50, slow: 20, slowChance: 100 } },
      { enemySpd: 150, cycles: 3 },
    ),
  },
)
scenarios.push({
  key: 'open',
  name: '秘技 · 入场增益与首攻',
  info: '丹恒、布洛妮娅的攻击增益与停云战前回能先结算，银狼先攻按无视弱点削韧。',
  config: audit(
    [
      demoUnit('1002', 135, { start: 50 }),
      demoUnit('1101', 134, { start: 50 }),
      demoUnit('1202', 158, { start: 50 }),
      demoUnit('1006', 142, { start: 50 }),
    ],
    { rawDamage: 900, weaknesses: ['风'], toughness: 20, techniques: ['1002', '1101', '1202', '1006'] },
  ),
})

scenarios.push({
  key: 'vonwacq',
  name: '阮·梅 · 翁瓦克门槛',
  info: '丹恒面板 115 速，阮·梅加速后为 126，开场首次行动提前 40%。可换下阮·梅对照。',
  config: audit(
    [
      gear('1002', '', 5, { planar: '308' }),
      demoUnit('1303', 104),
      demoUnit('1105', 102),
      demoUnit('1104', 92),
    ],
    {},
    { cycles: 1 },
  ),
})

function enemies(n: number, weaknesses: NonNullable<Config['encounter']>['weaknesses']) {
  return Array.from({ length: n }, (_, j) => ({
    hp: j === Math.floor(n / 2) ? 90000 : 24000,
    toughness: j === Math.floor(n / 2) ? 60 : 20,
    spd: 82 + 8 * j,
    rank: j === Math.floor(n / 2) ? ('elite' as const) : ('normal' as const),
    rawDamage: 650,
    weaknesses,
  }))
}
scenarios.push(
  {
    key: 'bounce',
    name: '瓦尔特 E2 · 三目标弹射',
    info: '五段在场上重新选敌。比较实际命中目标、天赋附伤次数和 E2 回能。',
    config: audit(
      [demoUnit('1004', 145, { eidolon: 2, ehr: 50 }), ...inert()],
      { enemies: enemies(3, ['虚数']) },
      { cycles: 1 },
    ),
  },
  {
    key: 'volley',
    name: '银枝 E1 · 五目标终结技',
    info: '先对五名敌人各结算一次群攻，再随机结算六段弹射。检查每个敌人的剩余韧性。',
    config: audit(
      [demoUnit('1302', 135, { eidolon: 1, start: 100 }), ...inert()],
      { enemies: enemies(5, ['物理']) },
      { cycles: 1 },
    ),
  },
  {
    key: 'chains',
    name: '姬子与黑塔 · 击破追击',
    info: '三名敌人的弱点、生命与韧性不同。查看主目标和邻位的击破、半血与追击顺序。',
    config: audit(
      [
        demoUnit('1003', 150, { eidolon: 4, atk: 2400 }),
        demoUnit('1013', 130, { eidolon: 2, atk: 2300 }),
        demoUnit('1303', 122, { eidolon: 1, start: 100 }),
        demoUnit('1208', 125, { eidolon: 1 }),
      ],
      {
        enemies: enemies(3, ['火', '冰']).map((v, j) => ({
          ...v,
          hp: j === 1 ? 65000 : 8000,
          toughness: j === 1 ? 25 : 10,
          weaknesses: j === 0 ? ['火'] : j === 1 ? ['火', '冰'] : ['冰'],
        })),
        techniques: ['1303'],
      },
    ),
  },
  {
    key: 'harmony',
    name: '布洛妮娅 E2 · 拉条后提速',
    info: '丹恒先行动，布洛妮娅拉条。被拉者完成出手后获得 30% 基础速度加成。',
    config: audit(
      [
        demoUnit('1002', 135),
        demoUnit('1101', 134, { eidolon: 2 }),
        demoUnit('1105', 127),
        demoUnit('1104', 106),
      ],
      { enemies: enemies(2, ['风']) },
      { cycles: 3 },
    ),
  },
  {
    key: 'storms',
    name: '卡芙卡与桑博 · 分别引爆',
    info: '检查三名敌人各自的风化层数、触电、回合初跳伤和卡芙卡的回能。',
    config: audit(
      [
        demoUnit('1005', 134, { eidolon: 4, ehr: 75, start: 70 }),
        demoUnit('1108', 147, { eidolon: 6, ehr: 70 }),
        demoUnit('1210', 142, { eidolon: 6 }),
        demoUnit('1217', 120, { eidolon: 1 }),
      ],
      { enemies: enemies(3, ['雷', '风', '火']), techniques: ['1005'] },
      { cycles: 3 },
    ),
  },
)
scenarios.push({
  key: 'mei-e2',
  name: '阮·梅 E2 · 段中击破',
  info: '艾丝妲战技第一段击破。从第二段开始，攻击力提高自身白值的 40%。换成阮·梅 E1 可对照。',
  config: audit(
    [
      demoUnit('1009', 145),
      demoUnit('1303', 104, { eidolon: 2 }),
      demoUnit('1105', 95),
      demoUnit('1104', 92),
    ],
    { toughness: 10, weaknesses: ['火'] },
    { cycles: 1 },
  ),
})

import { enemyPreset } from './enemyCatalog'
const liveEnemy = (id: string) => enemyPreset(id, 80)
function waves(ids: string[][], team: Member[], cycles = 4, priority?: 'high'): Config {
  return audit(
    team,
    { waves: ids.map((v) => v.map(liveEnemy)), waveRule: 'memory', ...(priority ? { priority } : {}) },
    { cycles },
  )
}
const guardTeam = () => [
  demoUnit('1003', 137, { atk: 2650, crit: 65, cd: 130, bonus: 38.88, eidolon: 1, start: 60 }),
  demoUnit('1013', 132, { atk: 2450, crit: 60, cd: 138, bonus: 38.88, eidolon: 4, start: 70 }),
  demoUnit('1303', 155, { eidolon: 2, break: 180, start: 60 }),
  demoUnit('1208', 149, { eidolon: 2, hp: 7300, def: 1520, start: 50 }),
]
scenarios.push(
  {
    key: 'wave',
    name: '两波接力 · 造物与灰熊',
    info: '第一波三名造物，第二波自动机兵。切换波次检查召唤、重排行动条、击破与追击。',
    config: waves([['8001010', '8001020', '8001040'], ['1013010']], guardTeam(), 5),
  },
  {
    key: 'resurgence',
    name: '希儿 · 换波再现',
    info: '第一波击杀重子后，在第二波开始时结算再现，保留自然回合。',
    config: waves(
      [['8011010'], ['1003010']],
      [
        demoUnit('1102', 149, { atk: 3400, crit: 100, cd: 185, bonus: 55, start: 0, eidolon: 0 }),
        demoUnit('1101', 135, { eidolon: 2 }),
        demoUnit('1202', 140),
        demoUnit('1110', 118, { eidolon: 2 }),
      ],
      2,
    ),
  },
  {
    key: 'guard',
    name: '银鬃尉官 · 增援与盾反',
    info: '固定高生命优先以复核盾反。尉官召唤近卫并架盾，观察随后第一次单体命中的穿刺反击。',
    config: waves(
      [['1003010']],
      [
        demoUnit('1002', 130, { atk: 2200 }),
        demoUnit('1104', 116),
        demoUnit('1202', 118),
        demoUnit('1105', 101),
      ],
      3,
      'high',
    ),
  },
  {
    key: 'frost',
    name: '外宇宙之冰 · 蓄力与免控',
    info: '外宇宙之冰积蓄能量后群攻。查看穷观阵免控、生命分摊和受击回能。',
    config: waves(
      [['8003010']],
      [
        demoUnit('1002', 136),
        demoUnit('1208', 140, { hp: 7600, def: 1600, eidolon: 2 }),
        demoUnit('1202', 126),
        demoUnit('1110', 122, { eidolon: 2 }),
      ],
      3,
    ),
  },
  {
    key: 'rebirth',
    name: '佩拉 · 驱散复起',
    info: '佩拉战技移除魔阴身士卒的复起。可换下佩拉对照第一次致命伤的结果。',
    config: waves(
      [['2022010']],
      [
        demoUnit('1106', 155, { eidolon: 4 }),
        demoUnit('1103', 138, { atk: 3250, crit: 90, cd: 145 }),
        demoUnit('1004', 135),
        demoUnit('1105', 115),
      ],
      3,
    ),
  },
  {
    key: 'welt-e6',
    name: '瓦尔特 E6 · 段中减速',
    info: '两名敌人从未减速开始，分别检查何时首次获得双暴。',
    config: waves(
      [['1002020', '1002020']],
      [demoUnit('1004', 165, { eidolon: 6, ehr: 100 }), ...inert()],
      1,
    ),
  },
  {
    key: 'sampo-e4',
    name: '桑博 E4 · 逐段引爆',
    info: '每段都检查目标已有风化层数。观察第六段的风化伤害和后续引爆。',
    config: waves([['1013010']], [demoUnit('1108', 170, { eidolon: 4, ehr: 160 }), ...inert()], 2),
  },
  {
    key: 'luocha-e6',
    name: '罗刹 E6 · 先减抗再结算',
    info: '大招伤害在全体减抗生效后结算。切换到 E5 核对同一批目标的伤害。',
    config: waves(
      [['8011010', '8011020', '8011010']],
      [
        demoUnit('1203', 121, { eidolon: 6, start: 100 }),
        demoUnit('1002', 118),
        demoUnit('1202', 125),
        demoUnit('1001', 109),
      ],
      1,
    ),
  },
)

scenarios.push(
  {
    key: 'deer',
    name: '丰饶玄鹿 · 两阶段与枝梢',
    info: '观察首条生命耗尽时的阶段变化、旧召唤物清除及行动值。切换阶段不会获得击杀回能。',
    config: waves([['2024010']], guardTeam(), 6),
  },
  {
    key: 'swords',
    name: '彦卿 · 飞剑与剑阵',
    info: '观察飞剑的弱点和剑阵对本体韧性的保护。可以改变选敌顺序，对比何时解除剑阵。',
    config: waves([['2004020']], guardTeam(), 5),
  },
)

import type { EnemySpec } from './model'
// 以下均为隔离机制的自建数值场景，采用普通等级组，不绑定历史关卡。
function bossTrial(id: string, patch: Partial<EnemySpec>, team = guardTeam(), cycles = 7) {
  const c = waves([[id]], team, cycles)
  Object.assign(c.encounter!.waves![0][0], patch)
  return c
}
const swarmTeam = () => [
  demoUnit('1213', 135, {
    atk: 3060,
    crit: 80,
    cd: 155,
    bonus: 38.88,
    start: 50,
    eidolon: 2,
    hp: 6300,
  }),
  demoUnit('1202', 155, { atk: 2460, start: 90 }),
  demoUnit('1303', 141, { break: 180, start: 50 }),
  demoUnit('1203', 146, { atk: 3150, start: 50 }),
]
const probes = () => [
  demoUnit('1002', 101, { atk: 800 }),
  demoUnit('1105', 113, { hp: 6800 }),
  demoUnit('1110', 112),
  demoUnit('1208', 105, { hp: 8100, def: 1550 }),
]
scenarios.push(
  {
    key: 'swarm',
    name: '真蛰虫 · 第三阶段分裂',
    info: '自建三阶段实验。第三阶段生成一个满血个体，分别查看两只的生命、韧性、行动和蛰亡语。',
    config: bossTrial('8024010', { phases: 3, phaseHP: [96000, 128000, 172000] }, swarmTeam(), 10),
  },
  {
    key: 'cocolia',
    name: '虚妄之母 · 锁定与转阶段',
    info: '第一阶段锁定后接裂魂寒流。查看第二阶段创世者的决意，可填入实测速度。',
    config: bossTrial(
      '1005010',
      { phases: 2, phaseHP: [218000, 142000], cocoliaVariant: '1005012' },
      guardTeam(),
      10,
    ),
  },
  {
    key: 'rebloom',
    name: '玄鹿 · 回生实验',
    info: '独立剧情假设。将首次和第二次致命伤改为回满，观察实际击杀与回能。',
    config: bossTrial('2024010', { hp: 35000, phases: 1, variant: 'deerRebirth' }),
  },
  {
    key: 'arm',
    name: '机械臂 · 等待指令实验',
    info: '史瓦罗召唤的机械臂首动等待一回合。可切换常规分支对照拘束和过载时点。',
    config: bossTrial('1014010', { variant: 'armWait' }, probes(), 5),
  },
  {
    key: 'ram',
    name: '灰熊 · 召唤蜘蛛冲撞实验',
    info: '召唤蜘蛛先冲撞再启动定时模块。常规灰熊按原分支召唤。',
    config: bossTrial('1013010', { variant: 'spiderRam' }, probes(), 4),
  },
  {
    key: 'core',
    name: '引擎狭缝 · 弱点恢复',
    info: '单独让反物质引擎恢复韧性，核对恢复后的天然弱点。未填实测组合时保留原值。',
    config: bossTrial('8013141', { hp: 500000, toughness: 10, weaknesses: ['风'] }, probes(), 4),
  },
)

scenarios.push(
  {
    key: 'support',
    name: '双输出 · 停云和布洛妮娅',
    info: '对照赐福与终结技目标，查看战技点预留和主输出拉条。可在实战校验中单独比对主动出手。',
    config: audit(
      [
        demoUnit('1102', 138, { atk: 2800, crit: 72, cd: 150, start: 40 }),
        demoUnit('1213', 136, { atk: 3280, crit: 70, cd: 145, start: 60 }),
        demoUnit('1202', 157, { atk: 2240, start: 100 }),
        demoUnit('1101', 135, { start: 45 }),
      ],
      { hp: 2000000, weaknesses: ['虚数', '量子'] },
      { sp: 3, cycles: 3, enemySpd: 85 },
    ),
  },
  {
    key: 'reserve',
    name: '开场预留 · 符玄与输出',
    info: '开场仅余 1 点，比较符玄是否已用秘技开阵对景元首动的影响。',
    config: audit(
      [
        demoUnit('1204', 161, { atk: 3000 }),
        demoUnit('1208', 129, { hp: 6750, def: 1480 }),
        demoUnit('1202', 123),
        demoUnit('1105', 110),
      ],
      { hp: 1e6, weaknesses: ['雷'] },
      { sp: 1, cycles: 2 },
    ),
  },
)
scenarios.push({
  key: 'jingliu-auto',
  name: '镜流 · 自动扩散选敌',
  info: '两个幼蛰虫夹着真蛰虫。观察镜流终结技和转魄后强化战技的主目标，切换优先低血量做对照。',
  config: audit(
    [
      demoUnit('1212', 150, { start: 100, crit: 60, cd: 155, bonus: 38.88, hp: 6800, eidolon: 2 }),
      demoUnit('1101', 135),
      demoUnit('1303', 156, { break: 180 }),
      demoUnit('1208', 147, { hp: 7200 }),
    ],
    {
      waves: [
        ['8022010', '8024011', '8022010'].map((id) => ({
          ...liveEnemy(id),
          spd: 65,
          hp: id === '8024011' ? 700000 : 220000,
        })),
      ],
    },
    { cycles: 2, sp: 3 },
  ),
})

// 固定目标下只有独立暴击影响直伤，时间线及出手选择不因本次暴击改变。
scenarios.push({
  key: 'expectation',
  name: '固定单靶 · 解析暴击期望',
  info: '希露瓦与辅助队友的固定靶对照。可在快速预估中计算理论均值和波动，再切换完整推演核对抽样。',
  config: {
    ...defaultConfig(),
    strategy: 'auto',
    team: [
      { ...template('1103', 135), atk: 2850, crit: 70, cd: 140, bonus: 38.88 },
      ...defaultConfig().team.slice(1),
    ],
  },
})

// 供逐段与换阶段核对的输入。只在点选运行按钮后计算。
scenarios.push(
  {
    key: 'exo-break',
    name: '流萤 · 虚韧性与超击破',
    info: '用 10 点韧性的实验靶隔离同次攻击。检查真韧性、虚韧性依次归零的命中段与后续超击破。',
    config: audit(
      [
        demoUnit('1310', 150, { start: 100, atk: 2350, break: 220, eidolon: 1 }),
        demoUnit('8005', 132, { start: 100, break: 180, eidolon: 6 }),
        demoUnit('1225', 138, { break: 210, ehr: 90 }),
        demoUnit('1222', 134, { atk: 2400, break: 160 }),
      ],
      { toughness: 10, weaknesses: ['火', '虚数'], hp: 3000000 },
      { cycles: 2, enemySpd: 105 },
    ),
  },
  {
    key: 'shared-stage',
    name: '剧目 · 三人共享生命',
    info: '缩小生命以快速观察转阶段。三位成员共用一条生命，韧性、出手和负面分别结算。',
    config: audit(
      [
        demoUnit('1308', 137, { atk: 3300, crit: 78, cd: 165, bonus: 39, eidolon: 2 }),
        demoUnit('1218', 152, { atk: 1900, ehr: 135, start: 80 }),
        demoUnit('1307', 148, { atk: 2600, ehr: 110, start: 75 }),
        demoUnit('1304', 141, { def: 3900, start: 65 }),
      ],
      { waves: [[{ ...liveEnemy('3004010'), hp: 190000 }]] },
      { cycles: 4, sp: 3 },
    ),
  },
  {
    key: 'flying',
    name: '飞霄 · 飞黄与协奏',
    info: '对照飞霄、貊泽和砂金的追击顺序，在日志中查看协奏结束和飞黄消耗。',
    config: audit(
      [
        demoUnit('1220', 137, { atk: 2900, crit: 85, cd: 135 }),
        demoUnit('1223', 139, { atk: 2400, crit: 65, cd: 120 }),
        demoUnit('1309', 125, { atk: 3550, start: 100 }),
        demoUnit('1304', 136, { def: 3900, start: 60 }),
      ],
      { toughness: 160, weaknesses: ['风', '雷', '虚数'], hp: 2200000, rawDamage: 1900 },
      { cycles: 3 },
    ),
  },
)

// 2.x 机制对照。按案例打开时只填入配置。
scenarios.push(
  {
    key: 'crimson',
    name: '黄泉 · 雷心与消印',
    info: '首轮由三名队友施加负面。定位黄泉第一次终结技，逐刀核对消印层数、雷心增伤与末六次伤害。',
    config: audit(
      [
        demoUnit('1308', 130, { atk: 2800, eidolon: 2 }),
        demoUnit('1218', 160, { ehr: 170, start: 100 }),
        demoUnit('1307', 142, { ehr: 135, start: 100 }),
        demoUnit('1304', 110, { def: 3500, start: 100 }),
      ],
      { hp: 2e6, toughness: 300, weaknesses: ['雷', '虚数', '火', '风'] },
      { cycles: 1, enemySpd: 60 },
    ),
  },
  {
    key: 'foxian',
    name: '忘归人 · 狐祈首段',
    info: '忘归人先将狐祈给飞霄，查看飞霄首个战技的首段减防与后续追击。',
    config: audit(
      [
        demoUnit('1225', 158, { ehr: 150, break: 230 }),
        demoUnit('1220', 138, { break: 100, atk: 2400 }),
        demoUnit('1105', 102),
        demoUnit('1104', 101),
      ],
      { toughness: 120, weaknesses: ['风', '火'] },
      { cycles: 2, sp: 3, enemySpd: 85 },
    ),
  },
  {
    key: 'shadow-parts',
    name: '飞霄之影 · 部件与共鸣',
    info: '缩小各阶段血量，检查第二、三阶段共享生命、独立削韧和部件插入行动。敌方编辑器可以单独校准插队时间。',
    config: audit(
      [
        demoUnit('1310', 142, { atk: 2400, start: 100, break: 180 }),
        demoUnit('8005', 143, { start: 100, break: 160, eidolon: 6 }),
        demoUnit('1225', 154, { break: 210, ehr: 135 }),
        demoUnit('1222', 140, { atk: 2400, break: 160 }),
      ],
      { waves: [[{ ...liveEnemy('2035010'), phaseHP: [58000, 420000, 650000], rawDamage: 480 }]] },
      { cycles: 5, sp: 4 },
    ),
  },
  {
    key: 'hoolay-clock',
    name: '呼雷 · 狼群和月狂',
    info: '观察狼群召集、怒意与月狂。此例为自建关卡，召狼计时采用拟合值，可在敌方设置里校准。',
    config: audit(
      [
        demoUnit('1221', 113, { atk: 2850, crit: 70, cd: 135, start: 50 }),
        demoUnit('1224', 128, { atk: 2100, crit: 65, cd: 120 }),
        demoUnit('1309', 123, { atk: 3450, start: 80 }),
        demoUnit('1304', 136, { def: 4000 }),
      ],
      { waves: [[{ ...liveEnemy('2034010'), hp: 575000, rawDamage: 480 }]] },
      { cycles: 4, sp: 3 },
    ),
  },
)

// 3.x 的机制案例。用实验生命和速度隔离同点行动，不作为实机伤害标尺。
const memoryParty = () => [
  demoUnit('1407', 97, { hp: 8100, crit: 74, cd: 155, bonus: 38.88 }),
  demoUnit('1413', 128, { hp: 6800, crit: 55, cd: 165 }),
  demoUnit('1415', 181, { hp: 6700, crit: 43, cd: 156, eidolon: 2 }),
  demoUnit('1409', 202, { hp: 5800, cd: 130, heal: 34.56, start: 60 }),
]
const memoryTarget = {
  hp: 9e6,
  toughness: 240,
  weaknesses: ['雷', '冰', '风', '量子', '虚数', '物理', '火'] as NonNullable<
    Config['encounter']
  >['weaknesses'],
  rawDamage: 2000,
}
scenarios.push(
  {
    key: 'garment',
    name: '阿格莱雅 · 衣匠连携',
    info: '定位第一次连携。对照同一行动值的主体和衣匠两份伤害，再看星期日战技拉条后谁先行动。',
    config: audit(
      [
        demoUnit('1402', 138, { start: 100, atk: 2750, crit: 78, cd: 146, eidolon: 1 }),
        demoUnit('8007', 141, { cd: 181, start: 50, eidolon: 6 }),
        demoUnit('1313', 136, { cd: 195, start: 65 }),
        demoUnit('1409', 201, { hp: 5350, cd: 138, heal: 34.56, start: 55 }),
      ],
      { ...memoryTarget, techniques: ['1402'] },
      { cycles: 3, sp: 4, enemySpd: 135 },
    ),
  },
  {
    key: 'netherwing',
    name: '遐蝶 · 死龙连续吐息',
    info: '观察自动连续吐息与退场弹射。将遐蝶改为二魂后重新推演，可以比较不消耗生命的两次吐息。',
    config: audit(
      [
        demoUnit('1407', 102, { hp: 8200, crit: 75, cd: 135 }),
        demoUnit('1403', 96, { hp: 7100, crit: 65, cd: 145, start: 45 }),
        demoUnit('8007', 152, { hp: 5300, cd: 175, start: 60 }),
        demoUnit('1409', 206, { hp: 6100, cd: 128, heal: 34.56, start: 50 }),
      ],
      { ...memoryTarget, techniques: ['1407'] },
      { cycles: 2, enemySpd: 135 },
    ),
  },
  {
    key: 'memoria',
    name: '四记忆 · 生命与追忆',
    info: '昔涟二魂，首次需 24 点，消耗 12 点追忆。自动先赠遐蝶，再赠长夜月，随后用花与箭。',
    config: audit(
      memoryParty(),
      { ...memoryTarget, techniques: ['1413', '1407'] },
      { cycles: 3, sp: 3, enemySpd: 146 },
    ),
  },
  {
    key: 'evernight',
    name: '长夜月 · 忆质结算',
    info: '观察长夜的独立出手和达到 16 点时的消耗。主人和忆灵各自记录耗血与回能。',
    config: audit([demoUnit('1413', 145, { hp: 7000, crit: 55, cd: 160 }), ...inert()], memoryTarget, {
      cycles: 2,
      enemySpd: 1,
    }),
  },
  {
    key: 'phainon',
    name: '白厄 · 火种与独立回合',
    info: '拉条、回能与敌方选中积累火种。进入变身后，观察队友暂离、额外回合和最后一击。',
    config: audit(
      [
        demoUnit('1408', 137, { atk: 3400, crit: 82, cd: 174, eidolon: 1 }),
        demoUnit('1412', 163, { atk: 3550, start: 90 }),
        demoUnit('1313', 136, { cd: 195, start: 100 }),
        demoUnit('1414', 145, { atk: 3280, start: 90 }),
      ],
      { ...memoryTarget, techniques: ['1408', '1412', '1414'] },
      { cycles: 8, sp: 3, enemySpd: 160 },
    ),
  },
  {
    key: 'cycles',
    name: 'Archer · 回路连接',
    info: '同回合内连续施放战技。观察每次消耗与一魂第三次施放的战技点返还。',
    config: audit(
      [
        demoUnit('1015', 137, { atk: 3100, crit: 80, cd: 135, start: 70, eidolon: 1 }),
        demoUnit('1306', 163, { cd: 170, start: 100 }),
        demoUnit('1406', 171, { atk: 2300, crit: 50, cd: 120 }),
        demoUnit('1304', 129, { def: 3950, start: 60 }),
      ],
      memoryTarget,
      { cycles: 2, sp: 5 },
    ),
  },
  {
    key: 'herta3',
    name: '大黑塔 · 解读外扩',
    info: '对照五个独立目标的解读层数与三次外扩。在分段表检查同轮相邻目标是否重复计伤。',
    config: audit(
      [
        demoUnit('1401', 140, { atk: 3200, crit: 77, cd: 150, eidolon: 2 }),
        demoUnit('1405', 145, { atk: 2930, crit: 75, cd: 146 }),
        demoUnit('1403', 100, { hp: 7650, crit: 72, cd: 137 }),
        demoUnit('1414', 139, { atk: 3420 }),
      ],
      {
        ...memoryTarget,
        priority: 'center',
        enemies: Array.from({ length: 5 }, () => ({ ...memoryTarget, spd: 128 })),
      },
      { cycles: 2 },
    ),
  },
  {
    key: 'irontomb',
    name: '铁墓 · 部件传伤',
    info: '观察周本部件、阶段切换和战技点上限变化。使用缩小的阶段生命便于复算。',
    config: audit(
      memoryParty(),
      { waves: [[{ ...liveEnemy('4035010'), hp: 240000 }]], techniques: ['1413', '1407'] },
      { cycles: 6, sp: 3 },
    ),
  },
)

// 3.x 时序验证。各示例均只载入参数，选择开始后才运行。
scenarios.push(
  {
    key: 'interpret',
    name: '大黑塔 · 一魂门槛',
    info: '单智识。两名队友先各攻击一次，大黑塔出手前主目标有 28 层解读。一魂额外计入 14 层。降低其中一名队友的速度复查差异。',
    config: audit(
      [
        demoUnit('1401', 130, { eidolon: 2, atk: 3000 }),
        demoUnit('1002', 143),
        demoUnit('1001', 140),
        demoUnit('1105'),
      ],
      { ...memoryTarget, rawDamage: 0 },
      { cycles: 1, sp: 5, enemySpd: 1 },
    ),
  },
  {
    key: 'disclosure',
    name: '那刻夏 · 第五种弱点',
    info: '开场四种弱点。第一段植入第五种弱点，之后的命中享受质性揭露。观察第二次主动施放后的额外战技。',
    config: audit(
      [demoUnit('1405', 148, { atk: 2850, eidolon: 1 }), ...inert()],
      { ...memoryTarget, weaknesses: ['风', '雷', '火', '冰'], rawDamage: 0 },
      { cycles: 2, enemySpd: 1 },
    ),
  },
  {
    key: 'peerage',
    name: '刻律德菈 · 爵位与弹射',
    info: '观察军功升为爵位后，那刻夏对已有五种弱点的目标连续施放战技。检查复制、额外战技、充能与战技点。',
    config: audit(
      [
        demoUnit('1405', 138, { atk: 2800, eidolon: 4 }),
        demoUnit('1412', 160, { atk: 3550, start: 100, eidolon: 1 }),
        demoUnit('1105', 135),
        demoUnit('1110', 131),
      ],
      { ...memoryTarget, techniques: ['1412'], rawDamage: 0 },
      { cycles: 5, enemySpd: 1 },
    ),
  },
  {
    key: 'cipher',
    name: '赛飞儿 · 清账顺序',
    info: '查看终结技两次量子命中间的五段真实伤害，以及后续对主目标和相邻目标的均分。将六魂改为二魂对照返还量。',
    config: audit(
      [
        demoUnit('1406', 172, { atk: 2800, eidolon: 6, ehr: 100, start: 65 }),
        demoUnit('1401', 182, { atk: 3300 }),
        demoUnit('1405', 158, { atk: 2750 }),
        demoUnit('1105', 135),
      ],
      {
        ...memoryTarget,
        priority: 'center',
        enemies: Array.from({ length: 3 }, () => ({ ...memoryTarget, spd: 95, rawDamage: 0 })),
      },
      { cycles: 2 },
    ),
  },
  {
    key: 'verses',
    name: '昔涟 · 重复赐福',
    info: '非黄金裔主输出。观察首大攒满 24 点后两次各消耗 12 点追忆，以及同一名队友连续受益的时间点。',
    config: audit(
      [
        demoUnit('1401', 139, { atk: 3200 }),
        demoUnit('1405', 147, { atk: 2700 }),
        demoUnit('1415', 184, { hp: 6600, eidolon: 2 }),
        demoUnit('1409', 203, { hp: 5500, start: 70 }),
      ],
      { ...memoryTarget, rawDamage: 1200 },
      { cycles: 4, enemySpd: 146 },
    ),
  },
  {
    key: 'rainbow',
    name: '晨昏之眼 · 虹彩与黑蚀',
    info: '自建三阶段。虹彩充能与回复量可在敌方设置中按记录填写，空缺默认不计。观察濒死、暂离与复苏。',
    config: audit(
      memoryParty(),
      { waves: [[{ ...liveEnemy('4015011'), hp: 800000 }]], techniques: ['1413', '1407'] },
      { cycles: 6, sp: 3 },
    ),
  },
)

// 二相乐园数值对照。入场前不带装备触发，便于区分命途结算与配装效果。
const guest4 = (id: string, spd: number, rank = 0, start = 40) =>
  demoUnit(id, spd, {
    hp: 6700,
    atk: 2980,
    def: id === '1503' ? 3500 : 1460,
    crit: 66,
    cd: 138,
    bonus: 28,
    eidolon: rank,
    start,
  })
const joyTeam = () => [
  guest4('1501', 134),
  guest4('1502', 176, 0, 100),
  guest4('8009', 151),
  guest4('1503', 139),
]
const aeonTeam = () => [
  guest4('1506', 168),
  guest4('1505', 139),
  guest4('1513', 162),
  guest4('1511', 161, 1),
]
const studio4 = (team: Member[], skills: string[] = [], cycles = 3, sp = 3) =>
  audit(
    team,
    { ...memoryTarget, hp: 18000000, rawDamage: 850, techniques: skills },
    { cycles, sp, enemySpd: 125 },
  )
scenarios.push(
  {
    key: 'aha',
    name: '欢愉 · 固定与自然时刻',
    info: '先看爻光终结技按二十点触发的额外时刻，再看自然排条到达。对照笑点余额、参演顺序和每位角色的好活当赏。',
    config: studio4(joyTeam(), ['1502'], 2),
  },
  {
    key: 'stage4',
    name: '星神★阿哈 · 命途升格',
    info: '跟踪愿力、爽点、欢愉负债和压轴结算。与不带星神的速度及资源作对照。',
    config: studio4(aeonTeam(), ['1511', '1513']),
  },
  {
    key: 'spark4',
    name: '火花 · 直播互动',
    info: '观察每次互动后点数的消耗、礼物与剩余爆点。开启批量推演可比较不同样本。',
    config: studio4(
      [guest4('1501', 158, 2), guest4('1306', 151), guest4('1502', 148), guest4('1503', 127)],
      ['1501', '1502'],
      2,
      5,
    ),
  },
  {
    key: 'silver999',
    name: '银狼LV.999 · 隐藏分',
    info: '第 33、66、100 段弹射后各触发一次盲盒，第三次补给后直接结算最后一击。',
    config: studio4(
      [guest4('1506', 170, 2), guest4('1501', 151), guest4('1505', 142), guest4('1502', 160, 1, 100)],
      ['1506', '1502'],
      3,
    ),
  },
  {
    key: 'fever',
    name: '知更鸟·晴歌 · Fever',
    info: '查看三名乐手登台、气氛值和倒计时。乐手以一组忆灵显示。',
    config: studio4(
      [guest4('1512', 161, 2), guest4('1504', 151), guest4('1514', 134), guest4('1414', 137)],
      ['1512', '1414'],
      4,
    ),
  },
  {
    key: 'zero',
    name: '艾莲与耀嘉音 · 零号连线',
    info: '检查连线普攻、鲨牙布、额外行动和咬合力。观察强化普攻是否消耗咬合力。',
    config: studio4(
      [guest4('1514', 140), guest4('1515', 156, 0, 100), guest4('1512', 162), guest4('1414', 133)],
      ['1514', '1515', '1414'],
      3,
    ),
  },
  {
    key: 'gem',
    name: '宝石与回路 · 连携',
    info: '看连续战技、宝石与回路连接结算。切换双方星魂检查回点及影子宝石。',
    config: studio4(
      [guest4('1015', 157, 1), guest4('1508', 134, 1), guest4('1306', 163), guest4('1414', 142)],
      ['1508', '1414'],
      3,
      9,
    ),
  },
  {
    key: 'kings',
    name: '黄金律 · 连携计数',
    info: '按两名队友攻击次数触发连携，查看兴致、战技解锁与能量变化。',
    config: studio4(
      [guest4('1509', 105, 2), guest4('1014', 132), guest4('1313', 131), guest4('1409', 204)],
      ['1509', '1014'],
      4,
    ),
  },
  {
    key: 'forge',
    name: '千冶·刃 · 无量忿怒',
    info: '检查解锁战技后的耗血、充能、追加战技与独立倒计时。',
    config: studio4(
      [guest4('1507', 142, 1, 100), guest4('1504', 151), guest4('1410', 146), guest4('1409', 202)],
      ['1507'],
      3,
    ),
  },
  {
    key: 'orbit',
    name: '姬子·启行 · 助战',
    info: '看助战可用次数、源能和队友额外回合。可逐段展开轨道脉冲。',
    config: studio4(
      [guest4('1510', 134, 1), guest4('8009', 151), guest4('1004', 148), guest4('1414', 142)],
      ['1510', '1414'],
      3,
    ),
  },
  {
    key: 'broadcast',
    name: '火花大会 · 分场',
    info: '观察连麦后的主副场、分场选敌和共享生命。此处为自建缩放面板。',
    config: audit(
      joyTeam(),
      { waves: [[{ ...liveEnemy('5014010'), hp: 2300000 }]], techniques: ['1502'] },
      { cycles: 5 },
    ),
  },
  {
    key: 'pollution',
    name: '贪饕污染 · 等级三',
    info: '对照污染额外生命、欢愉伤害与锁血。实验目标使用自建参数。',
    config: audit(
      aeonTeam(),
      { waves: [[{ ...liveEnemy('5014020'), hp: 1800000, pollution: 3 }]], techniques: ['1511'] },
      { cycles: 5 },
    ),
  },
)

// 固定敌方和开场资源，单独验证助战协议与施放顺序。
const trial4 = (id: string, spd: number, rank = 0, start = 0) =>
  demoUnit(id, spd, {
    cone: '',
    atk: 2200,
    hp: 6400,
    def: 1800,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    start,
    eidolon: rank,
  })
const navigatorTarget = { hp: 2e7, rawDamage: 0, toughness: 900, weaknesses: [], spd: 1 }
scenarios.push(
  {
    key: 'decimation',
    name: '歼破 · 九次命中',
    info: '瓦尔特发动助战，三目标逐次累积协议进度。定位第一次额外歼破，核对 18 点回能与剩余限次。',
    config: audit(
      [trial4('1004', 150), trial4('1510', 142), trial4('1110', 134), trial4('1105', 126)],
      { techniques: ['1510'], enemies: Array.from({ length: 3 }, () => ({ ...navigatorTarget })) },
      { enemySpd: 1 },
    ),
  },
  {
    key: 'verdict',
    name: '裁决 · 同点插队',
    info: '丹恒差 2% 能量开大。依次看助战、回能、终结技、额外裁决，再看同点追加的回合。',
    config: audit(
      [trial4('1002', 150, 0, 98), trial4('1510', 142, 1), trial4('1105', 134), trial4('1211', 126)],
      { hp: 2e7, techniques: ['1510'] },
      { enemySpd: 1 },
    ),
  },
  {
    key: 'orbit6',
    name: '轨道脉冲 · 六魂',
    info: '首回合满能量开大。默认攒满 6 点再释放。可在星魂边界对照切换为开大后立即开炮。',
    config: studio4(
      [trial4('1510', 150, 6, 100), trial4('1110', 142), trial4('1105', 134), trial4('1211', 126)],
      ['1510'],
    ),
  },
  {
    key: 'pearl4',
    name: '真珠 · 治疗血线',
    info: '合成场景中首击后真珠约余 56.5%。可将机制对照从 50% 改到 60%，比较大黑塔的用点和真珠首动。',
    config: audit(
      [trial4('1503', 125), trial4('1401', 130), trial4('1211', 1), trial4('1110', 1)],
      { hp: 1e7, rawDamage: 19000, toughness: 800 },
      { enemySpd: 140, seed: 322, cycles: 1, sp: 1 },
    ),
  },
  {
    key: 'aid4',
    name: '帕姆王 · 合金保姆',
    info: '自建三阶段面板。可在敌方设置填写保姆的普攻、强化伤害和行动间隔，默认两种伤害均未计。',
    config: audit(
      aeonTeam(),
      { waves: [[{ ...liveEnemy('5014020'), hp: 4e6, pollution: 3 }]], techniques: ['1511'] },
      { cycles: 5 },
    ),
  },
  {
    key: 'encore',
    name: '欢愉主 · 指定参演',
    info: '阿哈、银狼 LV.999、火花同时在队，核对欢愉主的首个终结技选人和随后的额外欢愉技。',
    config: studio4(
      [guest4('8009', 165, 0, 100), guest4('1501', 144), guest4('1506', 142), guest4('1511', 155)],
      ['1511'],
    ),
  },
)

// 公开录像转录面板。只加载输入，观察数字不参与策略、种子或伤害计算。
import lightEntry from '../../examples/field-light.json'
import ratioEntry from '../../examples/field-ratio.json'
import lunaEntry from '../../examples/field-luna.json'
import saberEntry from '../../examples/field-saber.json'
import { fieldChecks } from './field'
import { configSchema } from './model'
export const fieldPresets = [
  ['field-light', lightEntry],
  ['field-ratio', ratioEntry],
  ['field-luna', lunaEntry],
  ['field-saber', saberEntry],
] as const
for (const [key, input] of fieldPresets) {
  const ref = fieldChecks[key]
  scenarios.push({
    key,
    name: ref.edition + ' · ' + ref.title,
    info: ref.note,
    config: configSchema.parse(input.config),
  })
}
