import { earlySeasons, legacyIds, legacyTurbulences } from './mocLegacy'
import {
  isPenacony,
  penaconyIds,
  penaconyEffects,
  penaconyScaling,
  penaconySeasons,
  penaconyVariants,
  penaconySummon,
  mocDefaults as oldDefaults,
  type Variant,
} from './mocPenacony'
import {
  amphoreusDefaults,
  amphoreusIds,
  amphoreusEffects,
  amphoreusScaling,
  amphoreusSeasons,
  amphoreusVariants,
  amphoreusSummon,
  isAmphoreus,
} from './mocAmphoreus'
import {
  planarcadiaIds,
  planarcadiaEffects,
  planarcadiaDefaults,
  planarcadiaScaling,
  planarcadiaSummon,
  planarcadiaVariants,
  planarcadiaSeasons,
  isPlanarcadia,
} from './mocPlanarcadia'
import type { EnemySpec } from './model'
import type { EncounterState } from './encounter'
import { enemyCatalog, enemyPreset } from './enemyCatalog'
import { bossCatalog } from './bossCatalog'
import source from './mocData.json'
import normalLevels from './enemyNumbers.json'

/** 场景变体保留原始编号，实际战斗以七位模板派发技能。 */
export const mocEffects = [
  'break',
  'debuff',
  'skill',
  'energy',
  ...legacyTurbulences,
  ...penaconyEffects,
  ...amphoreusEffects,
  ...planarcadiaEffects,
] as const
export const mocSeasonIds = [
  '1009',
  '1010',
  '1008',
  '1007',
  ...legacyIds,
  ...penaconyIds,
  ...amphoreusIds,
  ...planarcadiaIds,
] as const
export function mocDefaults(id: string, floor: number) {
  if (isPlanarcadia(id)) return planarcadiaDefaults(id)
  return isAmphoreus(id) ? amphoreusDefaults(id, floor) : oldDefaults(id, floor)
}
export type MocTurbulence = (typeof mocEffects)[number]
export type MocSeasonId = (typeof mocSeasonIds)[number]
export type MocSide = 'upper' | 'lower' | 'third'
export type MocFloor = {
  third?: EnemySpec[][]
  thirdStage?: string
  thirdEliteGroup?: number
  floor: number
  level: number
  turns: number
  /** 上下半合计的剩余轮次下限，另有独立的无阵亡条件。 */
  stars: [number, number]
  upper: EnemySpec[][]
  lower: EnemySpec[][]
  stages: [string, string]
  groups?: [string[], string[]]
  /** 上半、下半的每个独立组在扁平波次数组里的起始下标。缺省为各一组。 */
  groupStarts?: [number[], number[]]
  difficulty: number
  eliteGroup: number
  /** 省略时上下半相同。 */
  lowerEliteGroup?: number
  notes: string[]
}
export type MocSeason = {
  id: MocSeasonId
  number: number
  name: string
  version: string
  start: string
  end: string
  turbulence: MocTurbulence
  turbulenceId: string
  summary: string
  floors: MocFloor[]
}

const editions: (Omit<MocSeason, 'id' | 'floors'> & { id: keyof typeof source.groups })[] = [
  {
    id: '1009',
    number: 18,
    name: '藏于深空之秘',
    version: '1.6',
    start: '2023-12-27',
    end: '2024-02-05',
    turbulence: 'break',
    turbulenceId: '3030121',
    summary:
      '击破弱点或攻击已击破的目标可积累紊流，最多 10 段。轮开始时依次打击随机敌人，伤害取决于目标生命上限。',
  },
  {
    id: '1010',
    number: 19,
    name: '重燃之光',
    version: '1.6',
    start: '2024-01-22',
    end: '2024-03-04',
    turbulence: 'debuff',
    turbulenceId: '3030123',
    summary:
      '波次或轮开始时向场上敌人随机施加 10 次负面，每种最多 3 层、持续 3 回合。另使一名巡猎或毁灭角色立即行动。',
  },
  {
    id: '1008',
    number: 17,
    name: '饮月之乱',
    version: '1.5',
    start: '2023-12-11',
    end: '2023-12-27',
    turbulence: 'energy',
    turbulenceId: '3030118',
    summary:
      '每次使用终结技获得一层印记，最多 10 层。轮开始时按每层 10 点为全队回能，允许超过能量上限。',
  },
  {
    id: '1007',
    number: 16,
    name: '万载盟誓',
    version: '1.5',
    start: '2023-11-27',
    end: '2023-12-11',
    turbulence: 'skill',
    turbulenceId: '3030119',
    summary:
      '战技或终结技攻击敌人可积累紊流，最多 10 段。轮开始时逐段随机攻击，伤害取决于目标生命上限。',
  },
]

/** 早期使用第一难度组，1.5 起采用第三组。按赛期和等级取精英组，不重复套用普通难度的等级成长。 */
export function mocScaling(level: number, season?: string, side?: MocSide) {
  if (!Number.isInteger(level) || level < 1 || level > 100)
    throw new RangeError('混沌回忆等级曲线仅支持 1 至 100 的整数')
  const [hp, attack, defense, speed] = source.levels[String(level) as keyof typeof source.levels]
  if (season && (legacyIds as readonly string[]).includes(season)) {
    const [baseHP, baseAttack, baseSpeed] = normalLevels.levels[level - 1]
    return {
      difficulty: 1,
      eliteGroup: 1,
      hp: baseHP,
      attack: baseAttack,
      defense,
      speed: baseSpeed,
      healthFactor: 1,
    }
  }
  if (isPenacony(season))
    return { difficulty: 3, hp, attack, defense, speed, ...penaconyScaling(season, level) }
  if (isPlanarcadia(season))
    return { difficulty: 3, hp, attack, defense, speed, ...planarcadiaScaling(season, level, side) }
  if (isAmphoreus(season))
    return {
      difficulty: 3,
      hp,
      attack,
      defense,
      speed,
      ...amphoreusScaling(season, level, side === 'third' ? undefined : side),
    }
  const eliteGroup = level === 95 ? 222 : level === 92 ? 221 : 1
  const healthFactor = eliteGroup === 222 ? 0.929 : eliteGroup === 221 ? 0.975 : 1
  return { difficulty: 3, eliteGroup, hp, attack, defense, speed, healthFactor }
}
const variants: Record<string, Variant> = {
  ...penaconyVariants,
  ...amphoreusVariants,
  ...planarcadiaVariants,
  '200202002': { base: '2002020', health: 3, attack: 1.111111, toughness: 30 },
  '200202102': { base: '2002021', health: 3, attack: 1.111111, toughness: 30 },
  '200402002': { base: '2004020', health: 1.5, attack: 1.052632 },
  '200401004': { base: '2004010', health: 1.428571 },
  '102201002': { base: '1022010', health: 0.6, attack: 0.833333 },
  '802202002': { base: '8022020', health: 0.793651, speed: 80 },
}
const summonIds: Record<string, string> = { '1022010': '102201002', '8022020': '802202002' }

export function mocEnemy(
  id: string,
  level: number,
  summoned = false,
  season?: string,
  side?: MocSide,
): EnemySpec {
  const sword =
    summoned &&
    (id === '2002020' || id === '2002021') &&
    ['1001', '1002', '1003'].includes(season ?? '')
  const instance = sword
    ? id + '02'
    : summoned
      ? Object.hasOwn(summonIds, id)
        ? summonIds[id]
        : isPlanarcadia(season)
          ? planarcadiaSummon(id)
          : isAmphoreus(season)
            ? amphoreusSummon(id, season)
            : penaconySummon(id, season)
      : id
  const special = Object.hasOwn(variants, instance) ? variants[instance] : undefined
  const key = special?.base ?? instance
  const result = enemyPreset(key, level)
  const stats = enemyCatalog[key],
    group = mocScaling(level, season, side)
  const boss = bossCatalog[key]
  if (special?.toughness) result.toughness = special.toughness
  if (special?.weaknesses) result.weaknesses = [...special.weaknesses]
  // 关卡内按每条血条独立取整。亚婆离第二阶段另有二倍生命系数。
  result.hp = Math.round(stats.baseHP * (special?.health ?? 1) * group.hp * group.healthFactor)
  result.rawDamage = Number((stats.baseATK * (special?.attack ?? 1) * group.attack).toFixed(6))
  if (!boss?.idle) result.spd = Number(((special?.speed ?? stats.baseSpeed) * group.speed).toFixed(6))
  if (special) result.autoId = instance
  if (boss?.phases > 1) result.phases = boss.phases
  if (key === '5034010' && isPlanarcadia(season))
    result.phaseHP = [result.hp, Math.round(stats.baseHP * group.hp * group.healthFactor * 2)]
  return result
}

export const mocSeasons: MocSeason[] = editions.map((meta) => ({
  ...meta,
  floors: source.groups[meta.id].map(({ level, stages, upper, lower }, i): MocFloor => {
    const { difficulty, eliteGroup } = mocScaling(level)
    const side = (waves: string[][]) => waves.map((ids) => ids.map((id) => mocEnemy(id, level)))
    const notes: string[] = []
    if (upper.concat(lower).flat().includes('200401004'))
      notes.push('卡芙卡使用关卡个体 200401004，生命系数为普通模板的 1.428571 倍。')
    return {
      floor: i + 1,
      level,
      turns: 30,
      stars: [10, 20],
      upper: side(upper),
      lower: side(lower),
      stages: [stages[0], stages[1]],
      difficulty,
      eliteGroup,
      notes,
    }
  }),
}))
mocSeasons.push(...earlySeasons(mocEnemy))
export const moc2Seasons = penaconySeasons(mocEnemy)
mocSeasons.push(...moc2Seasons)
export const moc3Seasons = amphoreusSeasons(mocEnemy)
mocSeasons.push(...moc3Seasons)
export const moc4Seasons = planarcadiaSeasons(mocEnemy)
mocSeasons.push(...moc4Seasons)
export function mocFloor(id: string, n: number): MocFloor {
  const row = mocSeasons.find((s) => s.id === id)?.floors.find((x) => x.floor === n)
  if (!row) throw new RangeError('未知混沌回忆期数或层数')
  return structuredClone(row)
}

/** 共享生命按各成员的场景面板计算比例伤害，避免把同一条总生命重复乘上命中人数。 */
export function mocDamageHP(f: EncounterState) {
  const { target, foe } = f
  if (!foe.pool?.hidden || !target.enemyId) return target.hp
  return mocEnemy(
    target.enemyId,
    f.cfg.enemyLevel,
    true,
    f.cfg.encounter?.moc?.season,
    f.cfg.encounter?.moc?.side,
  ).hp
}
