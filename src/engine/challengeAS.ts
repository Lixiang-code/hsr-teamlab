import data from './challengeASData.json'
import added from './challengeAS3023Data.json'
import type { EnemySpec } from './model'
import type { Stage } from './stageTypes'

export const asAxioms = {
  3111008: '破碎乐土',
  3111009: '灰色战场',
  3111010: '终结之刻',
  3111011: '持续腐化',
  3111012: '末日追击',
  3111019: '牵丝攀藤',
  3111041: '博弈战场',
  3111068: '披坚执锐',
  3111080: '前尘影事',
  3111083: '以柔克刚',
  3111084: '气涌如山',
  3111065: '攻无不克',
  3111066: '生机焕发',
  3111067: '破竹之势',
  3111089: '喜上眉梢',
  3111092: '膏腴之地',
  3111093: '才藻富赡',
  3111094: '魔法时间',
  3111095: '金钱帝国',
  3111096: '魔城陷落',
} as const

type AxiomId = keyof typeof asAxioms
type AsAxiomEffects = {
  skillUltimate?: number
  leadSkillUltimate?: number
  skill?: number
  memospriteIgnore?: number
  enemyRes?: Partial<Record<string, number>>
  elationVuln?: number
  elationTeamEfficiency?: number
  ultimatePunchline?: number
  lowHpTurnHeal?: number
  onUltEfficiency?: number
  onUltCD?: number
  teamElation?: number[]
  leadJoyAmp?: number
  leadJoyPunch?: number
  breakEffect?: number
  superSpeed?: number
  basicSkill?: number
  basic?: number
  physical?: number
  breakPerKill?: number
  memoTeamBonus?: number
  elationPen?: number
  armorPunch?: number
  ultSkillCD?: number
  ultBonus?: number
  killAdvance?: number
  dotStored?: number
  followStored?: number
}
const activeAxioms: Partial<Record<AxiomId, { note: string; effects: AsAxiomEffects }>> = {
  3111008: {
    note: '全队击破特攻提高 50%，造成超击破伤害后提高当时速度的 40%，持续至下次行动。',
    effects: { breakEffect: 50, superSpeed: 40 },
  },
  3111009: {
    note: '普攻和战技伤害提高 50%，消灭敌人后击杀者行动提前 25%。',
    effects: { basicSkill: 50, killAdvance: 25 },
  },
  3111010: {
    note: '终结技伤害提高 50%，消灭敌人后击杀者行动提前 25%。',
    effects: { ultBonus: 50, killAdvance: 25 },
  },
  3111011: {
    note: '坚防守备首次击破时，对该目标造成破韧前累计持续伤害的 170% 附加伤害。',
    effects: { dotStored: 170 },
  },
  3111012: {
    note: '坚防守备首次击破时，对该目标造成破韧前累计追加攻击伤害的 200% 附加伤害。',
    effects: { followStored: 200 },
  },
  3111019: {
    note: '每消灭一个敌人，全体敌人击破易伤提高 5%，最多 5 层，新敌人继承。',
    effects: { breakPerKill: 5 },
  },
  3111041: {
    note: '普攻伤害提高 50%，消灭敌人后击杀者行动提前 10%。',
    effects: { basic: 50, killAdvance: 10 },
  },
  3111068: {
    note: '物理属性伤害提高 50%，敌方物理抗性降低 20%。',
    effects: { physical: 50, enemyRes: { 物理: -20 } },
  },
  3111080: {
    note: '我方在场忆灵至少 3 个时，全队增伤 60%。',
    effects: { memoTeamBonus: 60 },
  },
  3111083: {
    note: '欢愉伤害获得 15% 全属性抗性穿透，每次破坏战甲或百炼战甲获得 3 笑点。',
    effects: { elationPen: 15, armorPunch: 3 },
  },
  3111084: {
    note: '角色施放终结技后，自身战技暴击伤害提高 50%，持续 2 回合。',
    effects: { ultSkillCD: 50 },
  },
  3111065: { note: '忆灵造成伤害时无视 20% 防御力。', effects: { memospriteIgnore: 20 } },
  3111066: {
    note: '战技伤害提高 30%，角色以 1% 及以下生命开始回合时恢复 15% 生命上限。',
    effects: { skill: 30, lowHpTurnHeal: 15 },
  },
  3111067: {
    note: '施放终结技时，本人弱点击破效率提高 100%，暴击伤害提高 40%，持续 3 回合。',
    effects: { onUltEfficiency: 100, onUltCD: 40 },
  },
  3111089: {
    note: '敌方的欢愉易伤提高 30%，队伍有欢愉角色时全队弱点击破效率提高 50%。',
    effects: { elationVuln: 30, elationTeamEfficiency: 50 },
  },
  3111092: {
    note: '战技和终结技伤害提高 30%，首位角色额外提高 30%。',
    effects: { skillUltimate: 30, leadSkillUltimate: 30 },
  },
  3111093: { note: '敌方风抗和雷抗各降低 40%。', effects: { enemyRes: { 风: -40, 雷: -40 } } },
  3111094: {
    note: '开战时按队内 1、2、3、4 位欢愉角色，全队欢愉度提高 10%、20%、30%、60%。',
    effects: { teamElation: [0, 10, 20, 30, 60] },
  },
  3111095: {
    note: '编队首位角色施放欢愉技时增笑 20%，并获得 10 个笑点。',
    effects: { leadJoyAmp: 20, leadJoyPunch: 10 },
  },
  3111096: {
    note: '战技和终结技伤害提高 50%，我方施放终结技时获得 10 个笑点。',
    effects: { skillUltimate: 50, ultimatePunchline: 10 },
  },
}
export type AsStage = Stage & {
  season: string
  floor: number
  node: number
  stageId: number
  bossSlot: number
  bossName: string
  bossInstance: string
  axioms: { id: AxiomId; name: string }[]
}

const aliases: Record<string, string> = {
  '1004014': '1005010',
  '4014013': '4014010',
  '4014021': '4014020',
  '4012061': '4012060',
  '2024016': '2024010',
  '2022072': '2022070',
  '2022082': '2022080',
  '2022092': '2022090',
  '2022102': '2022100',
  '2022010': '2022010',
  '2022060': '2022060',
  '2023012': '2023010',
  '2023032': '2023030',
  '5014014': '5014010',
  '5012071': '5012070',
  '5012081': '5012080',
  '5012031': '5012031',
  '5013010': '5013010',
  '5014011': '5014011',
  '1005014': '1005010',
  '1004026': '1004020',
  '1002015': '1002013',
  '1002016': '1002014',
  '1002060': '1002060',
  '1002061': '1002061',
  '1002062': '1002062',
  '1002063': '1002063',
  '3024013': '3024010',
  '3021022': '3021020',
  '3021032': '3021030',
  '3021042': '3021040',
  '4014036': '4014030',
  '4012076': '4012070',
  '4012077': '4012071',
  '5014024': '5014020',
  '5013042': '5013040',
  '5013052': '5013050',
  '5013062': '5013060',
  '5013072': '5013070',
}
type Enemy = {
  instance: string
  template: string
  name: string
  hp: number[]
  spd: number
  toughness: number
  rawDamage: number
  effectRes: number
  controlRes: number
  rank: string
  weaknesses: string[]
  resistance: Partial<Record<string, number>>
  pollution?: number
}
type Row = Omit<(typeof data.stages)[number], 'waves' | 'summons'> & {
  waves: Enemy[][]
  summons: Enemy[]
}
const stageRows: Row[] = [...data.stages, ...added.stages]
const limit = 2000
const bossPoints = 2000

function enemySpec(enemy: Enemy, firstBar?: number): EnemySpec {
  const { template, hp, toughness, spd, rawDamage, effectRes, controlRes, rank, weaknesses } = enemy
  const initialHP = hp[0] ?? firstBar
  if (initialHP === undefined) throw new RangeError('共享生命的末日召唤物缺少首领生命池')
  return {
    enemyId: aliases[template],
    hp: initialHP,
    // 3023 不老仙有三条独立韧性。每条 240，阶段内一次性削完 720 才进入击破。
    toughness: template === '2024016' ? toughness * 3 : toughness,
    spd,
    rawDamage,
    effectRes,
    controlRes,
    rank: rank as EnemySpec['rank'],
    weaknesses: [...weaknesses] as EnemySpec['weaknesses'],
    ...(enemy.pollution === 2 || enemy.pollution === 3 ? { pollution: enemy.pollution } : {}),
    ...(hp.length > 1 ? { phases: hp.length, phaseHP: [...hp] } : {}),
  }
}

function stageKey(row: Row) {
  return ['as', row.season, row.floor, row.node].join('-')
}

const rows = new Map(stageRows.map((row) => [stageKey(row), row]))
export const asStages: AsStage[] = stageRows.map((row) => {
  const boss = row.waves[0][0]
  const modern = row.season === '3022'
  const siege = row.season === '3023'
  const node = row.node === 3 ? '星启节点三' : '节点' + (row.node === 1 ? '一' : '二')
  const waves = row.waves.map((wave) => wave.map((enemy) => enemySpec(enemy)))
  if (boss.template === '1004014') {
    const next = row.summons.find((enemy) => enemy.template === '1005014')
    if (next) waves[0][0].phase2Speed = next.spd
  }
  const note = siege
    ? '击破坚防守备时解除我方控制并使全队行动提前，普攻易伤 25%、欢愉易伤 15%。'
    : modern
      ? '击破坚防守备时解除我方控制并激活终结技，战技易伤 25%、欢愉易伤 15%。'
      : '击破坚防守备时回满战技点并激活终结技，击破易伤 15%、超击破再加 25%。'
  const caveat = siege
    ? [
        '战甲按攻击结算，荣耀随战技点消耗提高。天谴之矛按后台行动处理，召唤时序与复合攻击待核。',
        '召唤物阵亡时削减首领生命和韧性，二阶段由精英转移弱点。补位顺序和仙光叠加仍需实战复核。',
        '连麦期间欢愉技仅打副战场。倒计时、主副场联动和人气极限结算仍需实战复核。',
      ][row.node - 1]
    : boss.template === '5014024'
      ? '已接破晓力场、阶段召唤和污染。战队合击、站位及合金保姆的实战伤害仍有缺口。'
      : boss.template === '4014036'
        ? '双臂共享阶段血池，追加弱点、难度四受伤与角色负载生命已实现。随从负载生命和独立动作的精确时点仍待核。'
        : boss.template === '1004014'
          ? '两阶段用正式冰锋和寒冬之槊，含弱点转移、额外削韧与杰帕德共享护盾。控制后的重选、标记选人及部分技能时点按固定种子拟合。'
          : '接枪尖、盾牌与授勋姿态、召唤、嘲讽及难四众星拱卫。雕塑回收增伤和连携的精确时点仍待核。'
  return {
    id: stageKey(row),
    mode: 'as',
    name: row.name + ' · 难度 ' + row.floor + ' · ' + node + ' · ' + boss.name,
    level: row.level,
    limit,
    waves,
    source: 'https://www.hsrarchive.cc/endgame/as/' + row.season + '/',
    note:
      note +
      (assistanceAs(stageKey(row))
        ? ' 三级助阵使全队攻击、防御、生命、速度和暴伤分别提高 300、240、600、12 和 30%。'
        : ''),
    caveat,
    season: row.season,
    floor: row.floor,
    node: row.node,
    side: row.node === 3 ? 'third' : row.node === 2 ? 'lower' : 'upper',
    stageId: row.stageId,
    bossSlot: 0,
    bossName: boss.name,
    bossInstance: boss.instance,
    axioms: row.axioms.map((id) => ({ id: id as AxiomId, name: asAxioms[id as AxiomId] })),
    choices: [
      { key: 'none', name: '无终焉公理' },
      ...row.axioms.flatMap((id) => {
        const effect = activeAxioms[id as AxiomId]
        return effect ? [{ key: String(id), name: asAxioms[id as AxiomId], note: effect.note }] : []
      }),
    ],
  }
})

const stageEnemies = new Map(
  [...rows].map(([id, row]) => {
    const enemies = new Map<string, Enemy>()
    for (const enemy of [...row.summons, ...row.waves.flat()]) {
      enemies.set(enemy.instance, enemy)
      enemies.set(enemy.template, enemy)
      enemies.set(aliases[enemy.template], enemy)
    }
    return [id, enemies] as const
  }),
)

/** 接收七位引擎模板、七位正式模板或九位正式实例。共享召唤物以首领第一阶段血量初始化。 */
export function asSummon(stageId: string, enemyId: string): EnemySpec | undefined {
  const enemy = stageEnemies.get(stageId)?.get(enemyId)
  return enemy && enemySpec(enemy, rows.get(stageId)?.waves[0][0].hp[0])
}

export function asCanSummon(stageId: string, enemyId: string) {
  const row = rows.get(stageId)
  return (
    !row ||
    row.summons.some(
      (enemy) =>
        enemyId === enemy.instance || enemyId === enemy.template || enemyId === aliases[enemy.template],
    )
  )
}

// 破晓战队中存在贪饕污染的节点。跨难度助阵等级仍为三级。
export function assistanceAs(id?: string) {
  return id === 'as-3022-3-1' || id === 'as-3022-4-1' || id === 'as-3023-4-3'
}
export function asAxiomEffects(stageId: string, choice?: string): AsAxiomEffects {
  const id = Number(choice) as AxiomId
  return rows.get(stageId)?.axioms.includes(id) ? (activeAxioms[id]?.effects ?? {}) : {}
}

/** 接收七位引擎模板、七位正式模板或九位正式实例。未显式配置的属性抗性为零。 */
export function asResistance(stageId: string, enemyId: string, element: string) {
  const enemy = stageEnemies.get(stageId)?.get(enemyId)
  return enemy && (enemy.resistance[element] ?? 0)
}

export function asEnemyName(stageId: string, enemyId: string) {
  return stageEnemies.get(stageId)?.get(enemyId)?.name
}

export function asGuardDamage(stageId: string, broken: boolean, breached = broken) {
  if (!rows.has(stageId)) return 1
  if (broken) return 2
  return breached ? 1 : 0.5
}

export function asBreakEffects(stageId: string) {
  const row = rows.get(stageId)
  return {
    readyUltimates: !!row && row.season !== '3023',
    ...(row?.season === '3023' ? { advanceAll: 100 } : {}),
    cleanseControl: row?.season === '3022' || row?.season === '3023',
    restoreSkillPoints: row?.season === '3001',
    bossActionValue: row?.season === '3022' || row?.season === '3023' ? 150 : null,
  }
}

export function asDamageTaken(
  stageId: string,
  kind: 'basic' | 'skill' | 'elation' | 'break' | 'superBreak',
) {
  const season = rows.get(stageId)?.season
  if (season === '3023') return kind === 'basic' ? 25 : kind === 'elation' ? 15 : 0
  if (season === '3022') return kind === 'skill' ? 25 : kind === 'elation' ? 15 : 0
  if (season === '3001') return kind === 'break' ? 15 : kind === 'superBreak' ? 40 : 0
  return 0
}

export function asPolluxFloor(stageId?: string) {
  const stage = stageId && rows.get(stageId)
  return stage && stage.waves[0][0].template === '4014036' ? stage.floor : 0
}

export function asHistoricalIce(stageId?: string) {
  return !!stageId && rows.get(stageId)?.waves[0][0].template === '1004014'
}

export function asIceToughness(stageId: string, phase: number, base: number) {
  const stage = rows.get(stageId)
  if (!stage || !asHistoricalIce(stageId)) return base
  const scale = stage.floor === 4 ? (phase === 1 ? 1.5 : 2.5) : phase === 1 ? 0.9 : 1.7
  return base * (1 + scale)
}

export function asSilverKnightFloor(stageId?: string) {
  const stage = stageId && rows.get(stageId)
  return stage && stage.waves[0][0].template === '3024013' ? stage.floor : 0
}

/** 常规与星启共用前两节点数据，星启第三节点独立。 */
export function asStarGoals(starward: boolean) {
  return starward ? { stars: [6000, 7800, 9900], prismatic: 10200 } : { stars: [4000, 5200, 6600] }
}

export type AsScoreInput = {
  clearAV: number | null
  bossHp: number
  bossPhase: number
}

export function scoreAs(stageId: string, { clearAV, bossHp, bossPhase }: AsScoreInput) {
  const row = rows.get(stageId)
  if (!row) return 0
  if (clearAV !== null && clearAV <= limit)
    return bossPoints + Math.floor(Math.max(0, limit - Math.max(0, clearAV)))
  const phaseHP = row.waves[0][0].hp
  const phaseIndex = Math.max(0, Math.min(phaseHP.length - 1, Math.floor(bossPhase) - 1))
  const left = Math.max(0, Math.min(phaseHP[phaseIndex], bossHp))
  const progress = phaseIndex + 1 - left / phaseHP[phaseIndex]
  return Math.floor((bossPoints * progress) / phaseHP.length)
}

const dawnElements: Record<string, string> = {
  '5013042': '量子',
  '5013052': '火',
  '5013062': '虚数',
  '5013072': '物理',
}

export function asConductor(stageId: string) {
  return rows.get(stageId)?.waves[0][0].template === '5014024'
}

/** 首阶段召唤队列前两员，第二阶段扩展到全队，站位由战场层决定。 */
export function asConductorOpening(stageId: string, phase: number) {
  const row = rows.get(stageId)
  if (row?.waves[0][0].template !== '5014024') return []
  return row.summons.slice(0, phase > 1 ? 4 : 2).map((enemy) => aliases[enemy.template])
}

/** 已生效的力场按攻击事件计数，普通命中一点、欢愉命中两点。 */
export function asRangerRules(stageId: string, enemyId: string) {
  const row = rows.get(stageId)
  const enemy = stageEnemies.get(stageId)?.get(enemyId)
  const element = enemy && dawnElements[enemy.template]
  if (!row || !element) return undefined
  return {
    element,
    hits: row.floor >= 3 ? 16 : 8,
    normalCharge: 1,
    elationCharge: 2,
    damageFactor: row.floor >= 4 ? 0.25 : 1,
  }
}
