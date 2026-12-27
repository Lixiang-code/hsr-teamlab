import rosters from './mocLegacyData.json'
import type { MocSeason, MocFloor } from './moc'
import type { EnemySpec } from './model'

export const legacyIds = [
  '117',
  '118',
  '119',
  '110',
  '111',
  '112',
  '113',
  '114',
  '115',
  '1001',
  '1002',
  '1003',
  '1004',
  '1005',
  '1006',
] as const
export const legacyTurbulences = [
  'advance',
  'weakMarks',
  'defMarks',
  'healthy',
  'guard',
  'followRes',
  'dots',
  'trotterSp',
  'trotterDamage',
  'trotterVuln',
  'dissociation',
  'splash',
  'rainbow',
] as const

type Entry = [
  name: string,
  start: string,
  end: string,
  effect: (typeof legacyTurbulences)[number],
  turbulenceId: string,
  summary: string,
]
const amber: Entry[5] = '轮开始时随机选一名巡猎或智识角色立即行动，并获得 50% 增伤，持续本人一回合。'
const metadata: Record<(typeof legacyIds)[number], Entry> = {
  '117': ['琥珀恩赐', '2023-04-26', '2023-05-15', 'advance', '3030104', amber],
  '118': ['琥珀恩赐', '2023-05-15', '2023-05-29', 'advance', '3030104', amber],
  '119': ['琥珀恩赐', '2023-05-29', '2023-06-12', 'advance', '3030104', amber],
  '110': [
    '寒铁砥砺',
    '2023-06-12',
    '2023-06-26',
    'weakMarks',
    '3030107',
    '轮初按各敌人身上的其他负面数再加一层印记，每层降低其伤害 4%，最多五层。',
  ],
  '111': [
    '蹈冰寻火',
    '2023-06-26',
    '2023-07-10',
    'defMarks',
    '3030108',
    '轮初按各敌人身上的其他负面数再加一层印记，每层降低其防御 6%，最多五层。',
  ],
  '112': [
    '风暴止息',
    '2023-07-10',
    '2023-07-24',
    'healthy',
    '3030109',
    '轮初生命比例高于 80% 的队员攻击力提高 50%，持续本人一回合。',
  ],
  '113': [
    '孤航天海',
    '2023-07-24',
    '2023-08-07',
    'guard',
    '3030110',
    '受击或消耗生命后获得一层减伤 12% 的印记，最多三层。轮初按队内最高层数造成固定伤害后清空印记。固定值待核。',
  ],
  '114': [
    '泪雨长战',
    '2023-08-07',
    '2023-08-21',
    'followRes',
    '3030111',
    '追击结束后，实际命中的敌人全属性抗性降低 30%，持续两个敌方回合。',
  ],
  '115': [
    '药王垂迹',
    '2023-08-21',
    '2023-09-04',
    'dots',
    '3030112',
    '每轮开始，场上敌人已有的持续伤害按 200% 立即结算一次。',
  ],
  '1001': [
    '迷梦造舸',
    '2023-09-04',
    '2023-09-18',
    'trotterSp',
    '3030113',
    '波次或轮初召唤扑满。其受到的普攻与持续伤害提高 200%，击杀回复 2 点战技点。',
  ],
  '1002': [
    '天裂一射',
    '2023-09-18',
    '2023-10-02',
    'trotterDamage',
    '3030114',
    '波次或轮初召唤扑满。其受到的普攻与终结技伤害提高 200%，击杀会对全敌造成固定伤害，数值待核。',
  ],
  '1003': [
    '魔阴空劫',
    '2023-10-02',
    '2023-10-16',
    'trotterVuln',
    '3030115',
    '波次或轮初召唤扑满。其受到的战技与终结技伤害提高 200%，击杀后全敌易伤 30%，持续两回合，最多两层。',
  ],
  '1004': [
    '生劫火劫',
    '2023-10-16',
    '2023-10-30',
    'dissociation',
    '3030116',
    '同一队员连续行动可叠加印记，持有时增伤 40%。攻击后每层有 40% 固定概率施加离神，解除时造成 15% 生命上限的冰伤。',
  ],
  '1005': [
    '建木降临',
    '2023-10-30',
    '2023-11-13',
    'splash',
    '3030117',
    '波次或轮初标记一名精英或首领。该目标受伤时，其他敌人各承受原伤害的 30%。',
  ],
  '1006': [
    '镇伏玄根',
    '2023-11-13',
    '2023-11-27',
    'rainbow',
    '3030120',
    '终结技或追加攻击命中后，各目标再受四次随机属性附伤，每次按攻击力的 60% 计算。',
  ],
}

/** 旧版每三个连续赛期共用一套已逐波对照的敌人编队。分组编号仍按各期独立保留。 */
export function earlySeasons(
  generate: (id: string, level: number, summoned: boolean, season: string) => EnemySpec,
): MocSeason[] {
  return legacyIds
    .map((id, ordinal) => {
      const [name, start, end, turbulence, turbulenceId, summary] = metadata[id]
      const number = ordinal + 1
      const version = ('1.' + Math.floor(ordinal / 3)) as keyof typeof rosters
      const early = ordinal < 9
      const floors = rosters[version].map(({ level, upper, lower }, i): MocFloor => {
        const floor = i + 1
        const tier = floor <= 5 ? 0 : floor <= 8 ? 1 : 2
        const starTable = early
          ? [
              [20, 28],
              [16, 24],
              [10, 20],
            ]
          : [
              [10, 18],
              [8, 16],
              [6, 14],
            ]
        const prefix = '300' + String(number <= 3 ? 1 : number).padStart(2, '0') + (15 + floor)
        const groups: [string[], string[]] =
          tier === 0
            ? [
                [prefix + '1', prefix + '2'],
                [prefix + '3', prefix + '4'],
              ]
            : [[prefix + '1'], [prefix + '2']]
        const side = (list: string[][]) =>
          list.map((row) => row.map((instance) => generate(instance, level, false, id)))
        const notes: string[] = []
        if (!early && floor >= 9)
          notes.push(
            '按历史表使用剩余 14 轮的限时条件。同期部分攻略称第十层需剩 16 轮，此处仍需历史结算截图核实。',
          )
        if (tier === 0)
          notes.push(
            '本层上、下半各有两组敌人，每组一波。分开进战与聚怪连战的秘技、战技点和开场效果不同。',
          )
        if (lower.concat(upper).flat().includes('200402002'))
          notes.push('彦卿使用关卡个体 200402002，生命为普通模板的 1.5 倍，攻击倍率另乘 1.052632。')
        if (turbulence === 'guard' || turbulence === 'trotterDamage')
          notes.push('固定伤害数值缺少可靠公开记录，须按已知样本校准。')
        return {
          floor,
          level,
          turns: early ? 40 : 30,
          stars: [starTable[tier][0], starTable[tier][1]],
          upper: side(upper),
          lower: side(lower),
          stages: [groups[0][0], groups[1][0]],
          groups,
          groupStarts:
            tier === 0
              ? [
                  [0, 1],
                  [0, 1],
                ]
              : [[0], [0]],
          difficulty: 1,
          eliteGroup: 1,
          notes,
        }
      })
      return { id, number, name, start, end, turbulence, turbulenceId, summary, version, floors }
    })
    .reverse()
}
