import type { MocSeason, MocFloor } from './moc'
import type { Variant } from './mocPenacony'
import type { EnemySpec } from './model'
import source from './mocAmphoreusData.json'

export const amphoreusIds = [
  '1021',
  '1022',
  '1023',
  '1024',
  '1025',
  '1026',
  '1027',
  '1028',
  '1029',
] as const
export const amphoreusEffects = [
  'memoEncore',
  'healthVolley',
  'weaknessWave',
  'firstMark',
  'burnMark',
  'memoVolley',
  'summonWave',
  'weakVolley',
  'spSurge',
] as const
type Id = (typeof amphoreusIds)[number]
type Side = 'upper' | 'lower'
const titles = [
  '创世纷争',
  '出故乡记',
  '彼岸之息',
  '赤月吞狼',
  '博徒困境',
  '创世之柱',
  '范畴错误',
  '猴子把戏',
  '堤溃蚁穴',
]
const dates = [
  '2025-02-17',
  '2025-03-31',
  '2025-05-12',
  '2025-06-23',
  '2025-08-04',
  '2025-09-15',
  '2025-10-27',
  '2025-12-08',
  '2026-01-19',
  '2026-03-02',
]
const summaries = [
  '轮初我方角色各回 20% 能量上限，保留溢出。场上忆灵下次行动后立即再动一次。',
  '全队生命上限提高 30%。受到攻击时回复 5% 生命上限并积累一段，主动耗血时回复 10% 并积累两段。轮初随机打击，至多 20 段。',
  '战技等级提高 3 级，忆灵技提高 2 级。施放后随机为一名攻击目标添加一个新弱点。轮初群攻一次，每个目标超过三个弱点后，每多一个再受一段。',
  '一号位角色施放终结技后，自身和忆灵增伤 40%，持续一回合。持有者攻击后累积两段，轮初随机打击，至多 10 段。',
  '每波或轮初随机标记一名精英或首领，使其回合初承受特殊灼烧。战技命中标记者后，对其与相邻目标各追加 220% 攻击力伤害。',
  '战技攻击或忆灵攻击后累积一段，轮初随机打击，至多 10 段。',
  '有召唤物的角色及其召唤物增伤 40%。轮初群攻一次，每有一个召唤物再攻击一次，合计最多三段。',
  '命中具有对应属性弱点的精英或首领后累积一段，击破其弱点额外累积一段，轮初随机打击，至多 10 段。',
  '每波开始恢复四个战技点。施放战技或消耗战技点时累积一段，轮初随机打击，至多 15 段。',
]
export function isAmphoreus(id?: string): id is Id {
  return !!id && Object.hasOwn(source, id)
}

// 同一场景的上下半可能采用不同精英组，尤其在第十二层。
const groups: Record<Id, number[]> = {
  '1021': [255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 272],
  '1022': [267, 267, 267, 267, 267, 267, 267, 267, 268, 269, 270, 271],
  '1023': [273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283, 284],
  '1024': [273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 285, 286, 287],
  '1025': [273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 285, 288, 289],
  '1026': [273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 285, 290],
  '1027': [273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 285, 288],
  '1028': [273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 266, 291],
  '1029': [273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 266, 291],
}
const factors: Record<number, number> = {
  255: 1.2,
  256: 1.2,
  257: 1.2,
  258: 1.2,
  259: 1.2,
  260: 1.2,
  261: 1.2,
  262: 1.2,
  263: 1.25,
  264: 1.3,
  265: 1.6,
  266: 2,
  267: 1.2,
  268: 1.25,
  269: 1.3,
  270: 1.6,
  271: 2,
  272: 1.8,
  273: 1,
  274: 1,
  275: 1,
  276: 1,
  277: 1,
  278: 1.1,
  279: 1.1,
  280: 1.1,
  281: 1.15,
  282: 1.3,
  283: 1.6,
  284: 2.4,
  285: 1.8,
  286: 2.6,
  287: 2.4,
  288: 3.2,
  289: 2.6,
  290: 2.8,
  291: 4,
}
const levels = [68, 70, 73, 75, 78, 80, 82, 85, 88, 90, 92, 95]
export function amphoreusScaling(id: Id, level: number, side: Side = 'upper') {
  const row = groups[id]
  const eliteGroup =
    (side === 'lower' && level === 95 ? row[12] : undefined) ?? row[levels.indexOf(level)] ?? 1
  return { eliteGroup, healthFactor: factors[eliteGroup] ?? 1 }
}
export const amphoreusVariants: Record<string, Variant> = {
  '803301014': { base: '8033010', health: 1 },
  '802401107': { base: '8024011', health: 1.222222 },
  '401203005': { base: '4012030', health: 2.307692, toughness: 40 },
  '100202022': { base: '1002020', health: 3.333333, toughness: 40 },
  '800302024': { base: '8003020', health: 0.65 },
  '401301003': { base: '4013010', health: 0.888889 },
  '402301001': { base: '4023010', health: 1.384615 },
  '402201001': { base: '4022010', health: 1 },
  '402302001': { base: '4023020', health: 1.454545 },
  '403205002': { base: '4032050', health: 1 },
  '803401004': { base: '8034010', health: 1.083333 },
  '302401012': { base: '3024010', health: 1.5 },
  '100402016': { base: '1004020', health: 2.181818, speed: 132, toughness: 140 },
  '401201015': { base: '4012010', health: 1 },
  '403201002': { base: '4032010', health: 1, attack: 0.714286 },
  '403203002': { base: '4032030', health: 1, attack: 0.714286 },
  '302402009': { base: '3024020', health: 1.6 },
  '100401014': { base: '1004010', health: 1.942857, toughness: 140 },
}
export function amphoreusSummon(id: string, season: Id) {
  if (id === '2032010') return '203201003'
  if (id === '2032020') return '203202004'
  if (id === '4022010' && ['1022', '1028'].includes(season)) return '402201001'
  if (id === '4032050') return '403205002'
  if (['1026', '1027', '1028'].includes(season)) {
    if (id === '4012010') return '401201015'
    if (id === '4032010' || id === '4032030') return id + '02'
  }
  return id
}

// 攻略给出的相对扣血量按首领单段校准，普通与精英分别保留实测比例关系。
export function amphoreusDefaults(id: Id, floor: number): { pct?: number; fixed?: number } {
  switch (id) {
    case '1022':
      return { pct: 0.6 }
    case '1024':
      return { pct: 1 }
    case '1027':
      return { fixed: floor === 12 ? 80000 : 0 }
    case '1026':
    case '1028':
    case '1029':
      return { pct: 1.5 }
    case '1023':
    case '1025':
      return { fixed: 0 }
    default:
      return {}
  }
}
export function amphoreusSeasons(
  generate: (id: string, level: number, summoned: boolean, season: string, side?: Side) => EnemySpec,
): MocSeason[] {
  return amphoreusIds.map((id, i) => {
    const floors = source[id].map(({ level, stages, upper, lower }, j): MocFloor => {
      const floor = j + 1,
        a = amphoreusScaling(id, level),
        b = amphoreusScaling(id, level, 'lower')
      const side = (waves: string[][], s: Side) =>
        waves.map((w) => w.map((code) => generate(code, level, false, id, s)))
      const notes: string[] = []
      const original = upper.concat(lower).flat()
      if (a.eliteGroup !== b.eliteGroup)
        notes.push(
          '本层精英组分开计算。上半 ' +
            a.eliteGroup +
            ' 组，生命 × ' +
            a.healthFactor +
            '。下半 ' +
            b.eliteGroup +
            ' 组，生命 × ' +
            b.healthFactor +
            '。',
        )
      if (original.includes('4014030')) notes.push('玻吕刻斯只占一波，双臂与本体共用阶段生命。')
      if (original.includes('4014020'))
        notes.push('颁赐者为后台主控，进场展开蛮神，主控生命只计算一次。')
      if (original.includes('4044010')) notes.push('赞达尔按档案中的一条总生命计算，召唤单位另计。')
      if (original.includes('4064010')) notes.push('裁定忘却之形有四层韧性，每层 120，共 480。')
      if (original.some((k) => ['3004010', '3004012', '3004020'].includes(k)))
        notes.push('共享生命的敌人组只登记一份生命，进场时展开各成员。')
      if (
        (id === '1024' || id === '1029' || (id === '1023' && floor === 12)) &&
        [upper, lower].some((s) => s.some((w) => new Set(w).size < w.length))
      )
        notes.push('同名敌人的站位暂按两侧对称估算，可能影响扩散覆盖。')
      return {
        floor,
        level,
        turns: 30,
        stars: [10, 20],
        difficulty: 3,
        eliteGroup: a.eliteGroup,
        ...(a.eliteGroup === b.eliteGroup ? {} : { lowerEliteGroup: b.eliteGroup }),
        upper: side(upper, 'upper'),
        lower: side(lower, 'lower'),
        stages: [stages[0], stages[1]],
        notes,
      }
    })
    return {
      id,
      number: 30 + i,
      version: '3.' + i,
      name: titles[i],
      start: dates[i],
      end: dates[i + 1],
      turbulence: amphoreusEffects[i],
      turbulenceId: String(3030134 + i),
      summary: summaries[i],
      floors,
    }
  })
}
