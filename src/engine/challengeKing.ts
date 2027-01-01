import { EPS } from './math'
import type { EnemySpec } from './model'
import type { Stage } from './stageTypes'

export const kingFirstRound = 300
const regularRound = 100
const versionSource = 'https://hsr.hoyoverse.com/zh-cn/news/168353'

export const kingQuadrants = [
  {
    key: 'cleanup',
    name: '清扫时间',
    note: '普攻伤害获得 60% 全属性抗性穿透，并按欢愉伤害的效率转化饕噬。',
  },
  {
    key: 'chortle',
    name: '捧腹大笑',
    note: '全队欢愉度提高 50%，阿哈时刻开始时额外获得 10 个笑点。',
  },
  {
    key: 'navigator',
    name: '领航誓言',
    note: '编队首位的战技、终结技伤害获得 50% 全属性抗性穿透。',
  },
] as const
export type KingQuadrant = (typeof kingQuadrants)[number]['key']

// 变体 503501202 的专属技能覆写。比例用小数表示，攻击倍率与敌方招式表同单位。
export const kingBossTuning = {
  enemyShotAttack: 1,
  enemyShotEnergy: 5,
  normalAttackEnergy: 5,
  playerShotHp: 0.025,
  playerMisfireHp: 0.25,
  misfireRiskStep: 0.33,
  enemyMisfireHp: 0.01,
  misfirePunchline: 20,
  trappedAttack: 9,
  emptyHandAttack: 3,
  rescuePunchline: 20,
  feastAttack: 5,
  feastEnergy: 10,
  // BattleEventConfig 20043 的面具按关卡等级修正基础速度。
  feastBaseSpeed: 100,
  rebirthHpRatio: 1,
  hungerThreshold: 0.77,
  phaseThreeBasic: 3,
  phaseThreeEmpowered: 4.5,
  phaseThreeBasicHits: 5,
  phaseThreeBurst: 5.5,
  phaseThreeDrain: 0.1,
  phaseThreeInsertLoss: 0.35,
  laughDamagePerPoint: 0.002,
  madnessAdvance: 50,
  madnessHealthCap: 3,
  magicAid: { hp: 0.04, toughness: 5, hits: 8, punchline: 66, charge: 8 },
} as const

/** 王棋轮盘以本枪编号计算倍率。减炸膛率最多抵去 40 个百分点。 */
export function kingShotMultiplier(shot: number) {
  return 2 ** (shot - 1)
}
export function kingRouletteShot(shot: number, punchline: number) {
  const exponent = shot - 1
  const multiplier = kingShotMultiplier(shot)
  const reduction = Math.min(0.4, 0.005 * punchline)
  return {
    enemyFraction: kingBossTuning.playerShotHp * multiplier,
    friendlyFraction: kingBossTuning.playerMisfireHp * multiplier,
    risk: Math.min(1, Math.max(0, kingBossTuning.misfireRiskStep * exponent - reduction)),
  }
}

type KingMonsterScaling = {
  levelHp: number
  levelAttack: number
  levelSpeed: number
  eliteHp: number
  eliteAttack: number
  levelEffectRes: number
}
export type KingStage = Stage & {
  mode: 'king'
  hard: boolean
  gameStageId: number
  eliteGroupId: number
  openingHpLoss: number
  fastestCount: number
  armor: number
  phaseSpeed: [number, number, number]
  body: KingMonsterScaling
}

function gluttonyStage(
  settings: Pick<KingStage, 'hard' | 'gameStageId' | 'eliteGroupId' | 'level' | 'body'>,
): KingStage {
  const { hard, body } = settings
  const baseHp = 16740 * 0.513889 * body.levelHp * body.eliteHp
  const hp = Math.round(baseHp)
  const speed = 160 * body.levelSpeed
  const phaseSpeed: KingStage['phaseSpeed'] = [speed, speed, 200 * body.levelSpeed]
  return {
    ...settings,
    id: hard ? 'king-48-plight' : 'king-48-normal',
    mode: 'king',
    peak: {
      period: 12,
      title: '喜笑与悲泣',
      role: hard ? 'plight' : 'king',
      gameStageId: settings.gameStageId,
      tags: hard ? [94, 52, 72] : [93, 51],
      eliteGroups: [settings.eliteGroupId],
    },
    name: '4.8 喜笑与悲泣 · ' + (hard ? '绝境' : '将杀王棋'),
    limit: kingFirstRound + (hard ? 2 : 6) * regularRound,
    bossSlot: 0,
    waves: [
      [
        {
          enemyId: '5035012',
          rank: 'elite',
          hp,
          phases: 3,
          phaseHP: [hp, hp, Math.round(2.35 * baseHp)],
          toughness: 320,
          spd: speed,
          rawDamage: 18 * body.levelAttack * body.eliteAttack,
          weaknesses: ['物理', '量子', '虚数'],
          effectRes: 30 + body.levelEffectRes,
          controlRes: 100,
        },
      ],
    ],
    choices: kingQuadrants.map(({ key, name, note }) => ({ key, name, note })),
    source: versionSource,
    note: hard
      ? '等级 120，一波三阶段。前 300 行动值为首轮，500 行动值内完成绝境目标。入场全队损失 70% 生命，最快两人降速 20%，最慢一人提速 15%。敌方 20 层鳞甲每层减伤 3%，每次受击后移除一层，首领转阶段重置。'
      : '等级 100，一波三阶段。前 300 行动值为首轮，按 6、4、2 轮达成王棋星级。入场全队损失 50% 生命，最快一人降速 20%，最慢一人提速 15%。剩余 4 轮起每轮额外增伤 50%。',
    caveat:
      '按骑士关已完成计算，自动战斗按生命停枪，极限搜索可尝试首轮冒险开枪。首领连续开枪的逐枪插队、同一行动值内的事件顺序及召唤物缩放继承仍需实录校准。',
    openingHpLoss: hard ? 0.7 : 0.5,
    fastestCount: hard ? 2 : 1,
    armor: hard ? 20 : 0,
    phaseSpeed,
  }
}

// 4.8 正式服导表 dde48a7383175f4f12782d145f57c3054d3a5c93，期数 12。
export const kingStages: KingStage[] = [
  gluttonyStage({
    hard: false,
    gameStageId: 30512021,
    eliteGroupId: 369,
    level: 100,
    body: {
      levelHp: 484.69086,
      levelAttack: 35.628147,
      levelSpeed: 1.32,
      eliteHp: 6.2,
      eliteAttack: 1.1,
      levelEffectRes: 10,
    },
  }),
  gluttonyStage({
    hard: true,
    gameStageId: 30512022,
    eliteGroupId: 169,
    level: 120,
    body: {
      levelHp: 1938.7634,
      levelAttack: 49.879406,
      levelSpeed: 1.5,
      eliteHp: 8,
      eliteAttack: 1,
      levelEffectRes: 20,
    },
  }),
]
export function kingStage(id?: string): KingStage | undefined {
  return kingStages.find((stage) => stage.id === id)
}

// 王棋手部变体的面板，动作继续使用同名周本 ID。手部无自然行动。
const summons: Record<string, { hpRatio: number; weaknesses: EnemySpec['weaknesses'] }> = {
  '5032022': { hpRatio: 0.714286, weaknesses: ['冰', '量子', '虚数'] }, // 503202201
  '5032032': { hpRatio: 0.714286, weaknesses: ['火', '量子', '虚数'] }, // 503203201
  '5032023': { hpRatio: 0.371429, weaknesses: ['冰', '量子', '虚数'] }, // 503202301
  '5032033': { hpRatio: 0.371429, weaknesses: ['火', '量子', '虚数'] }, // 503203301
}
export function kingSummon(stage: KingStage, id: string): EnemySpec | undefined {
  const summon = summons[id]
  if (!summon) return
  const { body } = stage
  return {
    enemyId: id,
    hp: Math.round(1627.5 * summon.hpRatio * body.levelHp * body.eliteHp),
    toughness: 60,
    spd: 1,
    rank: 'normal',
    rawDamage: 18 * body.levelAttack * body.eliteAttack,
    weaknesses: [...summon.weaknesses],
    effectRes: 10 + body.levelEffectRes,
    controlRes: 100,
  }
}
export function kingRounds(av: number) {
  return av < kingFirstRound - EPS ? 0 : 1 + Math.floor((av - kingFirstRound + EPS) / regularRound)
}
export function scoreKing(stage: KingStage, clearAV: number | null) {
  const rounds =
    clearAV == null || clearAV < 0 || clearAV >= stage.limit - EPS || !Number.isFinite(clearAV)
      ? null
      : kingRounds(clearAV)
  const cleared = rounds !== null
  return {
    cleared,
    rounds,
    stars: stage.hard ? null : rounds == null ? 0 : [6, 4, 2].filter((limit) => rounds <= limit).length,
    hardClear: stage.hard && cleared,
    diamond: cleared && (stage.hard || rounds === 0),
  }
}

// 血条、返还生命和实际记伤分开统计。普通手共享本体生命，只有握拳时的两只手独立。
export const kingFields = [
  'debtLoss',
  'firstHeal',
  'laterHeal',
  'suppressed',
  'hands',
  'remaining',
  'phase1',
  'phase2',
  'phase3',
  'revivals',
] as const
export type KingBalance = Record<(typeof kingFields)[number], number>
export function emptyKingBalance(): KingBalance {
  return {
    debtLoss: 0,
    firstHeal: 0,
    laterHeal: 0,
    suppressed: 0,
    hands: 0,
    remaining: 0,
    phase1: 0,
    phase2: 0,
    phase3: 0,
    revivals: 0,
  }
}
export function kingHealth(stage: KingStage) {
  const [one, two, three] = stage.waves[0][0].phaseHP!
  const initial = one + two + three
  const firstHeal = two * kingBossTuning.rebirthHpRatio
  return { one, two, three, initial, firstHeal, nominal: initial + firstHeal }
}
type KingTarget = { instance: number; phase: number }

export class KingRules {
  private readonly balance = emptyKingBalance()
  firstShots?: number
  holdMagic = false
  deferOvertake = false
  // 当次出手的计伤快照与实时领先状态分开。
  attackPunch?: number
  controlFinish(hp: number, max: number) {
    return this.beforeFeast && hp <= max * 0.08
  }
  get beforeFeast() {
    return this.phase === 2 && this.balance.revivals === 0
  }
  // 负债占用生命产生流失，不是另一次攻击。只登记实际被挤掉的当前生命。
  recordDebtLoss(amount: number) {
    this.balance.debtLoss += amount
  }
  recordSuppression(amount: number) {
    this.balance.suppressed += amount
  }
  recordRevival(amount: number) {
    if (this.balance.revivals++ === 0) this.balance.firstHeal = amount
    else this.balance.laterHeal += amount
  }
  recordDamage(id: string | undefined, amount: number) {
    if (id === '5032023' || id === '5032033') this.balance.hands += amount
    else this.balance[this.phase === 1 ? 'phase1' : this.phase === 2 ? 'phase2' : 'phase3'] += amount
  }
  healthBalance(remaining: number): KingBalance {
    return { ...this.balance, remaining }
  }
  // 普通手只是暂时离场。槽位的新实例用于战报，持续中的欢愉负面效果仍归原手。
  private readonly markOwners = new Map<number, number>()
  markOwner(instance: number) {
    return this.markOwners.get(instance) ?? instance
  }
  carryMarks(oldId: number, newId: number) {
    this.markOwners.set(newId, this.markOwner(oldId))
  }
  restoreHand(oldId: number, newId: number) {
    this.carryMarks(oldId, newId)
    this.armor.set(newId, this.armor.get(oldId) ?? this.stage.armor)
  }
  private readonly armor = new Map<number, number>()
  private phase = 1
  private phaseEpoch = 0

  constructor(
    readonly stage: KingStage,
    readonly quadrant: KingQuadrant = 'cleanup',
  ) {}

  start(openingSpeeds: readonly number[]) {
    const order = openingSpeeds
      .map((speed, slot) => ({ speed, slot }))
      .sort((a, b) => b.speed - a.speed || a.slot - b.slot)
    const slowest = order.at(-1)?.slot
    const fastest = new Set(order.slice(0, this.stage.fastestCount).map(({ slot }) => slot))
    return {
      hpLoss: this.stage.openingHpLoss,
      speedPercent: openingSpeeds.map(
        (_, slot) => (fastest.has(slot) ? -20 : 0) + (slot === slowest ? 15 : 0),
      ),
    }
  }

  penetration(slot: number, damageType?: string) {
    if (this.quadrant === 'cleanup' && damageType === 'basic') return 60
    if (this.quadrant === 'navigator' && slot === 0 && (damageType === 'skill' || damageType === 'ult'))
      return 50
    return 0
  }

  get countsBasicAsElation() {
    return this.quadrant === 'cleanup'
  }

  get elation() {
    return this.quadrant === 'chortle' ? 50 : 0
  }

  get ahaPunchline() {
    return this.quadrant === 'chortle' ? 10 : 0
  }

  lateDamageMultiplier(av: number) {
    return this.stage.hard ? 1 : 1 + 0.5 * Math.max(0, kingRounds(av) - 1)
  }

  phaseStart(phase: number) {
    if (this.phase === phase) return
    this.phase = phase
    this.phaseEpoch++
    this.armor.clear()
    this.markOwners.clear()
  }

  beforeAttack() {
    return this.phaseEpoch
  }

  armorLayers({ instance }: KingTarget) {
    return this.armor.get(instance) ?? this.stage.armor
  }

  armorMultiplier(target: KingTarget) {
    return 1 - 0.03 * this.armorLayers(target)
  }

  afterAttack(targets: readonly KingTarget[], epoch = this.phaseEpoch) {
    if (!this.stage.armor || epoch !== this.phaseEpoch) return
    for (const instance of new Set(targets.map((target) => target.instance))) {
      this.armor.set(instance, Math.max(0, (this.armor.get(instance) ?? this.stage.armor) - 1))
    }
  }
}
