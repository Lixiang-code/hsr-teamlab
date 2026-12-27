import type { MocFloor, MocSeason, MocSide } from './moc'
import type { EnemySpec } from './model'
import type { Variant } from './mocPenacony'
import source from './mocPlanarcadiaData.json'

// 按首次开放日归属版本。预告赛期不进入可选列表。
export const planarcadiaIds = ['1030', '1031', '1032', '1033', '1034', '1035', '1036', '1037'] as const
export const planarcadiaEffects = [
  'pointSurge',
  'hitSurge',
  'ultimateRain',
  'pursuitRain',
  'pathEncore',
  'vortex',
  'ahaEncore',
  'basicRain',
] as const
type Id = (typeof planarcadiaIds)[number]
const names = [
  '网络谜踪',
  '演剧终焉',
  '值日行动',
  '学院怪谈',
  '扫除风暴',
  '来生泅渡',
  '物竞天择',
  '漆黑残响',
]
const dates = [
  '2026-03-02',
  '2026-04-13',
  '2026-05-25',
  '2026-07-06',
  '2026-08-17',
  '2026-09-28',
  '2026-11-02',
  '2026-12-14',
  '2027-01-25',
]
const summaries = [
  '每波或轮初获得 5 个笑点，获得笑点时等量充能，最多 50 点。新一轮按储量对全体造成一次真实伤害。',
  '每次攻击后获得 1 个笑点并充能 1 点，最多 20 点。新一轮按储量对全体造成一次真实伤害。',
  '施放终结技时暴击伤害提高 50%，施放后累积 2 段，最多 20 段。新一轮逐段随机打击。',
  '终结技和追加攻击伤害提高 50%。角色每次终结技或追加攻击累积 1 段，最多 15 段。新一轮逐段随机打击。',
  '每轮开始时随机使一名巡猎或智识队员立即行动，并使其造成的伤害提高 80%，持续一回合。',
  '第一位队员额外拥有极乐漩涡，群攻倍率为 100% 欢愉伤害，按本人属性计算。轮初额外触发一次固定 20 笑点的阿哈时刻，不消耗已攒笑点。',
  '施放终结技时获得 5 个笑点。轮初额外触发一次固定 20 笑点的阿哈时刻，不消耗已攒笑点。',
  '普攻伤害提高 50%。每次角色普攻累积 1 段，最多 15 段。新一轮逐段随机打击。',
]
export const isPlanarcadia = (id?: string): id is Id => !!id && Object.hasOwn(source, id)
const factors: Record<number, number> = {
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
  266: 2,
  291: 4,
  292: 5.2,
  293: 5.2,
  294: 6.6,
  295: 6.8,
  164: 6.5,
  166: 7.1,
  167: 7.4,
  168: 7.7,
  175: 12.5,
}
export function planarcadiaScaling(id: Id, level: number, side: MocSide = 'upper') {
  const groups = source[id].find((row) => row.level === level)?.groups
  const eliteGroup = groups?.[side === 'third' ? 2 : side === 'lower' ? 1 : 0] ?? 1
  return { eliteGroup, healthFactor: factors[eliteGroup] ?? 1 }
}
export const planarcadiaVariants: Record<string, Variant> = {
  '501203102': { base: '5012031', health: 1.111111, attack: 0.769231 },
  '501203103': { base: '5012031', health: 1.444444, attack: 0.769231 },
  '502302001': { base: '5023020', health: 0.4375, toughness: 140 },
  '503201002': { base: '5032010', health: 2, speed: 144, toughness: 40 },
}
const summonVariants: Record<string, string> = {
  '2002020': '200202002',
  '2002021': '200202102',
  '4032050': '403205002',
  '4012010': '401201015',
  '4032010': '403201002',
  '4032030': '403203002',
  '2032010': '203201003',
  '2032020': '203202004',
  '4022010': '402201001',
  '5023020': '502302001',
  '5032010': '503201002',
}
export function planarcadiaSummon(id: string) {
  if (id === '5012031') return '501203102'
  return summonVariants[id] ?? id
}
export function planarcadiaDefaults(id: Id): { pct?: number; fixed?: number } {
  switch (id) {
    case '1030':
      return { pct: 0.35 }
    case '1031':
      return { pct: 0.7 }
    case '1032':
      return { pct: 1.25 }
    case '1033':
    case '1037':
      return { pct: 1.2 }
    default:
      return {}
  }
}
// 同一波内只有指定敌人受贪饕污染，召唤物不从召唤者自动继承。
const pollution: Record<string, Record<string, 2 | 3>> = {
  '30125112': { '4063010': 2 },
  '30125121': { '8003010': 3, '5014010': 3 },
  '30126112': { '802401106': 2 },
  '30126123': { '4063010': 3, '4064010': 3 },
  '30127112': { '1003010': 2, '4034010': 2 },
  '30127123': { '5014020': 3 },
}
export function planarcadiaSeasons(
  generate: (id: string, level: number, summon: boolean, season: string, side: MocSide) => EnemySpec,
): MocSeason[] {
  return planarcadiaIds.map((id, index) => {
    const floors = source[id].map((row, j): MocFloor => {
      const { level, stages, groups } = row
      const side = (waves: string[][], s: MocSide, stage: string) =>
        waves.map((w) =>
          w.map((code) => {
            const enemy = generate(code, level, false, id, s)
            const value = pollution[stage]?.[code]
            if (value) enemy.pollution = value
            return enemy
          }),
        )
      const notes: string[] = []
      if (id === '1034' && j < 9)
        notes.push('本期前九层的档案等级与一般赛期不同，按当前场景编号的数值计算。')
      if (groups[0] !== groups[1])
        notes.push(
          '精英组倍率分开计算，上半 ×' + factors[groups[0]] + '，下半 ×' + factors[groups[1]] + '。',
        )
      if (stages.some((k) => pollution[k]))
        notes.push('仅标注污染的敌人计入贪饕污染。额外复苏不反复计入初始生命。')
      if ([...row.upper, ...row.lower].some((w) => new Set(w).size < w.length))
        notes.push('重复敌人的数量按关卡档案。无法核准完整站位时按近似顺序处理，可能影响扩散目标。')
      if (id === '1036' && j === 11) notes.push('亚婆离二阶段生命为一阶段的两倍。')
      const third = 'third' in row && row.third
      return {
        floor: j + 1,
        level,
        turns: 30,
        stars: [10, 20],
        difficulty: 3,
        eliteGroup: groups[0],
        lowerEliteGroup: groups[1],
        upper: side(row.upper, 'upper', stages[0]),
        lower: side(row.lower, 'lower', stages[1]),
        stages: [stages[0], stages[1]],
        notes,
        ...(third
          ? {
              third: side(third, 'third', stages[2]),
              thirdStage: stages[2],
              thirdEliteGroup: groups[2],
            }
          : {}),
      }
    })
    return {
      id,
      name: names[index],
      number: index + 39,
      version: '4.' + index,
      start: dates[index],
      end: dates[index + 1],
      turbulence: planarcadiaEffects[index],
      turbulenceId: String(3030143 + index),
      summary: summaries[index],
      floors,
    }
  })
}
