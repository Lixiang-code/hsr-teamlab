import source from './mocPenaconyData.json'
import type { MocSeason, MocFloor } from './moc'
import type { EnemySpec } from './model'

export const penaconyIds = [
  '1011',
  '1012',
  '1013',
  '1014',
  '1015',
  '1016',
  '1017',
  '1018',
  '1019',
  '1020',
] as const
export const penaconyEffects = [
  'spVolley',
  'dotTrotter',
  'vulnerableMarks',
  'energyMarks',
  'breakTrotter',
  'followVolley',
  'powerMarks',
  'exoVolley',
  'lastingVolley',
  'doubleTrotter',
] as const
type Id = (typeof penaconyIds)[number]
type Meta = [version: string, name: string, start: string, end: string, summary: string]
const editions: Record<Id, Meta> = {
  '1011': [
    '2.0',
    '难舍梦乡',
    '2024-02-19',
    '2024-04-01',
    '普攻和战技增伤 50%。每消耗 1 个战技点积累一段紊流，最多 10 段。下一轮逐段随机打击，按目标生命上限计伤。',
  ],
  '1012': [
    '2.0',
    '一晌荒宴',
    '2024-03-18',
    '2024-04-29',
    '每波或轮初召唤一只扑满，其受到普攻和持续伤害提高 200%。击杀时按 50% 引爆已有持续伤害，再尝试施加四类持续伤害。',
  ],
  '1013': [
    '2.1',
    '白夜梦国记',
    '2024-04-15',
    '2024-05-27',
    '每次攻击后全敌易伤增加 5%，至多 6 层。叠满时对全敌按生命上限计伤，增援继承印记。每波或轮初清层。',
  ],
  '1014': [
    '2.2',
    '梦中之梦',
    '2024-05-13',
    '2024-06-19',
    '每次攻击后全队增伤 5%，至多 6 层。叠满时立即各回 25% 能量上限，可溢出。每波或轮初清层。',
  ],
  '1015': [
    '2.2',
    '弦外之声',
    '2024-06-10',
    '2024-07-22',
    '每波或轮初召唤一只击破即消灭的扑满。击杀者行动提前 100%，全队攻击力提高 15%、击破特攻提高 30%，至多 5 层。',
  ],
  '1016': [
    '2.3',
    '曲尽梦散',
    '2024-07-22',
    '2024-09-02',
    '追击或战技攻击后积累一段紊流，至多 10 段。轮初逐段随机打击，按目标生命上限计伤。',
  ],
  '1017': [
    '2.4',
    '长眠不醒',
    '2024-09-02',
    '2024-10-14',
    '每次攻击后全队增伤 8%，至多 6 层。叠满时对全敌按生命上限计伤，每波或轮初清层。',
  ],
  '1018': [
    '2.5',
    '鳞渊潮动',
    '2024-10-14',
    '2024-11-25',
    '敌人获得虚韧性。弱点击破时行动延后 30%，普通敌人积累一段紊流，精英及首领积累三段。轮初至多 10 段随机固定伤害。',
  ],
  '1019': [
    '2.6',
    '与梦共舞',
    '2024-11-25',
    '2025-01-06',
    '击破普通敌人积累一段紊流，精英及首领两段，至多 15 段。每轮初逐段造成随机固定伤害，保留层数。',
  ],
  '1020': [
    '2.7',
    '舸舰迷津',
    '2025-01-06',
    '2025-02-17',
    '每波或轮初召唤两只扑满。每击杀一只扑满，对所有精英及首领造成一次固定伤害。',
  ],
}

// 从关卡面板取精英组，不能把同级不同赛期的倍率复用。
const highFloors: Record<Id, number[]> = {
  '1011': [1, 221, 222],
  '1012': [1, 221, 222],
  '1013': [1, 223, 224],
  '1014': [1, 223, 224],
  '1015': [1, 223, 224],
  '1016': [1, 223, 224],
  '1017': [225, 226, 227],
  '1018': [225, 228, 229],
  '1019': [250, 251, 252],
  '1020': [250, 253, 254],
}
const health: Record<number, number> = {
  1: 1,
  221: 0.975,
  222: 0.929,
  223: 1.1,
  224: 1.2,
  225: 1.05,
  226: 1.15,
  227: 1.3,
  228: 1.25,
  229: 1.5,
  250: 1.15,
  251: 1.4,
  252: 1.8,
  253: 1.5,
  254: 2,
}
export function isPenacony(id?: string): id is Id {
  return !!id && Object.hasOwn(editions, id)
}
export function penaconyScaling(season: Id, level: number) {
  const tier = level === 90 ? 0 : level === 92 ? 1 : level === 95 ? 2 : -1
  const eliteGroup = tier < 0 ? 1 : highFloors[season][tier]
  return { eliteGroup, healthFactor: health[eliteGroup] }
}

export type Variant = {
  base: string
  health: number
  attack?: number
  speed?: number
  toughness?: number
  weaknesses?: EnemySpec['weaknesses']
}
export const penaconyVariants: Record<string, Variant> = {
  '101401009': { base: '1014010', health: 1.4375 },
  '100402005': { base: '1004020', health: 1.545455, toughness: 120 },
  '100401004': { base: '1004010', health: 1.142857, toughness: 140 },
  '200402006': { base: '2004020', health: 1.666667, attack: 1.052632 },
  '100403002': { base: '1004030', health: 1.416667, toughness: 80 },
  '101401012': { base: '1014010', health: 1.625 },
  '100402010': { base: '1004020', health: 2.181818, toughness: 120 },
  '200401007': { base: '2004010', health: 1.857143, speed: 132 },
  '100401010': { base: '1004010', health: 1.542857, toughness: 140 },
  '202401008': { base: '2024010', health: 1.727273 },
  '203201003': { base: '2032010', health: 1, attack: 0.666667 },
  '203202004': { base: '2032020', health: 1, attack: 0.666667 },
  '200402009': { base: '2004020', health: 3, attack: 1.052632, toughness: 180 },
  '802401105': { base: '8024011', health: 1.388889 },
  '800304016': { base: '8003040', health: 1.5 },
  '203301007': { base: '2033010', health: 1.5 },
  '101401016': { base: '1014010', health: 2.0625, toughness: 140 },
  '802401106': { base: '8024011', health: 1.333333 },
  // 第 24 期十二层有上下半弱点记录。按弱点与韧性匹配图鉴个体，血量和速度待核。
  '800205064': { base: '8002050', health: 1.333333, weaknesses: ['物理', '雷'] },
  '800205052': { base: '8002050', health: 1.333333, weaknesses: ['火', '雷'] },
}
/** 第 29 期十二层实战每只约 8 万，图鉴有七种对应量级的单弱点个体。 */
export const singleTrotter: string[] = []
const singleWeakness: EnemySpec['weaknesses'] = ['物理', '火', '冰', '雷', '风', '量子', '虚数']
for (const [i, element] of singleWeakness.entries()) {
  const key = String(800205066 + i)
  singleTrotter.push(key)
  penaconyVariants[key] = {
    base: '8002050',
    health: 0.33333302,
    speed: 120,
    toughness: 20,
    weaknesses: [element],
  }
}
// 2.7 扑满在该层该半场的推荐属性中取一个弱点。前五层与后五层的推荐属性重复。
const recommended: EnemySpec['weaknesses'][][] = [
  [
    ['火', '物理'],
    ['风', '冰'],
  ],
  [['雷', '冰'], ['火']],
  [['风'], ['虚数', '雷']],
  [['量子'], ['虚数', '物理']],
  [
    ['冰', '火'],
    ['量子', '雷'],
  ],
  [['物理'], ['虚数', '雷']],
  [
    ['风', '雷'],
    ['虚数', '冰'],
  ],
]
export function trotterPool(floor: number, side: 'upper' | 'lower') {
  const row = recommended[floor <= 10 ? (floor - 1) % 5 : floor - 6]
  return row[Number(side === 'lower')].map((el) => singleTrotter[singleWeakness.indexOf(el)])
}
export function penaconySummon(id: string, season?: string) {
  if (!isPenacony(season)) return id
  if ((id === '2002020' || id === '2002021') && ['1012', '1013', '1015', '1019'].includes(season))
    return id + '02'
  if (season === '1018' || season === '1019') {
    if (id === '2032010') return '203201003'
    if (id === '2032020') return '203202004'
  }
  return id
}

/** 固定值仅用于有公开量级参考的层数。未核实的层数由调用方继续提示。 */
export function mocDefaults(id: string, floor: number): { pct?: number; fixed?: number } {
  switch (id) {
    case '1007':
    case '1009':
    case '1011':
      return { pct: 5 }
    case '1013':
      return { pct: 15 }
    case '1016':
      return { pct: 6 }
    case '1017':
      return { pct: 12 }
    case '1012':
      return { fixed: floor === 12 ? 50000 : 0 }
    case '1018':
      return { fixed: floor === 12 ? 43000 : 0 }
    case '1020':
      return { fixed: floor === 12 ? 141915 : floor === 11 ? 121562 : 0 }
    case '1019':
    case '113':
    case '1002':
      return { fixed: 0 }
    default:
      return {}
  }
}

export function penaconySeasons(
  generate: (id: string, level: number, summoned: boolean, season: string) => EnemySpec,
): MocSeason[] {
  return penaconyIds.map((id, n) => {
    const [version, name, start, end, summary] = editions[id]
    const floors = source[id].map(({ level, stages, upper, lower }, i): MocFloor => {
      const floor = i + 1,
        { eliteGroup } = penaconyScaling(id, level)
      const side = (waves: string[][]) =>
        waves.map((w) => w.map((instance) => generate(instance, level, false, id)))
      const notes: string[] = []
      const original = upper.concat(lower).flat()
      if (id === '1015' && floor === 12)
        notes.push('扑满上半弱物理、雷，下半弱火、雷。韧性 30，生命与速度按同弱点个体估算。')
      if (id === '1020')
        notes.push(
          '扑满按 20 韧性估算，每只有一个弱点。上半从' +
            trotterPool(floor, 'upper')
              .map((k) => penaconyVariants[k].weaknesses![0])
              .join('、') +
            '中选取，下半从' +
            trotterPool(floor, 'lower')
              .map((k) => penaconyVariants[k].weaknesses![0])
              .join('、') +
            '中选取。',
        )
      if (original.includes('3004010'))
        notes.push('剧目三位共用双阶段生命。只登记一个总血池，三具傀儡在进场时展开。')
      if (original.includes('3004020'))
        notes.push('蕉研组五个成员共用双阶段生命，不能把各自生命重复计入总量。')
      if (original.some((code) => code.length === 9))
        notes.push('含关卡专属个体，按实际生命、速度、攻击及韧性系数结算。')
      if (mocDefaults(id, floor).fixed === 0)
        notes.push('本层尚无可靠固定伤害数值，未校准时跳过对应固定伤害。')
      return {
        floor,
        level,
        turns: 30,
        stars: [10, 20],
        difficulty: 3,
        eliteGroup,
        upper: side(upper),
        lower: side(lower),
        stages: [stages[0], stages[1]],
        notes,
      }
    })
    return {
      id,
      number: 20 + n,
      name,
      start,
      end,
      summary,
      version,
      turbulence: penaconyEffects[n],
      turbulenceId: String(3030124 + n),
      floors,
    }
  })
}
