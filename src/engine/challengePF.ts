import type { EnemySpec } from './model'
import type { BossMove } from './bossActions'
import type { Stage } from './stageTypes'
import { EPS, windowAV } from './math'
import data from './challengePFData.json'

const enemyKinds = ['normal', 'trotter', 'elite', 'boss'] as const
type EnemyKind = (typeof enemyKinds)[number]
type Side = 'upper' | 'lower' | 'third'
type Rules = 'burst' | 'rumor' | 'grit'
type PFEnemy = {
  kind: EnemyKind
  elemental: Record<string, number>
}
export type PFStage = Stage & {
  mode: 'pf'
  seasonId: number
  stageId: number
  rules: Rules
  side: Side
  scoreCap: number
  clearScore: number
  starScores: [number, number, number]
  waveEnemies: Record<string, PFEnemy>[]
}
type SourceEnemy = Omit<PFEnemy, 'kind'> & {
  kind: string
  id: string
  instance: string
  hp: number
  attack: number
  speed: number
  toughness: number
  weaknesses: string[]
  effectRes: number
}
type SourceBattle = {
  id: number
  level: number
  scoring: number
  waves: {
    id: number
    size: number
    queue: string[]
    pollution?: number[]
    enemies: Partial<Record<string, SourceEnemy>>
  }[]
}

const burstChoices = [
  { key: 'eruption', name: '迸发', note: '终结技命中时，给每个命中的敌人附加 2 层爆裂。' },
  { key: 'encouragement', name: '激扬', note: '敌人进场有 80% 固定概率附一层爆裂。' },
  { key: 'rupture', name: '崩裂', note: '带爆裂的敌人死亡后，全队终结技增伤 15%，最多 20 层。' },
]
const modernChoices = [
  { key: 'euphoria', name: '狂欢', note: '战意汹涌期间欢愉易伤额外提高 30%，阿哈时刻额外加速 20。' },
  {
    key: 'delirium',
    name: '狂想',
    note: '普攻、战技提供 1 笑点，每命中一名敌人额外积累 3 战意。战意汹涌期间改为全队增伤 50%，仍提供笑点。',
  },
  {
    key: 'riddle',
    name: '谜狂',
    note: '忆灵攻击提供 2 笑点，每命中一名敌人额外积累 3 战意。战意汹涌期间改为忆灵增伤 50%，仍提供笑点。',
  },
]
const rumorChoices = [
  { key: 'defamation', name: '毁谤', note: '持续伤害向相邻敌人扩散，造成原伤害的 60%。' },
  { key: 'rumor', name: '谣诼', note: '攻击命中时附加 1 层关卡风化，持续 3 回合，最多 5 层。' },
  {
    key: 'vilification',
    name: '诋訾',
    note: '持续伤害命中时，为生命比例最低的队友回复生命上限的 10%，并使其行动提前 8%。',
  },
]
const seasonMeta: Record<number, { rules: Rules; note: string; caveat: string }> = {
  2001: {
    rules: 'burst',
    note: '2024-01-08 至 2024-02-19。终结技给命中目标附爆裂，敌回合初或退场时伤及该目标和相邻单位。',
    caveat: '使用现行角色与通用敌人行动。战斗中的首领专属增援、扑满逃跑细节与动画时点仍待实战校验。',
  },
  2002: {
    rules: 'rumor',
    note: '2024-02-05 至 2024-03-18。怪诞逸闻围绕持续伤害，第二波含两只序列扑满。',
    caveat:
      '毁谤以原目标实伤估算扩散，未复核与敌方异抗的交互。专属召唤、转阶段和计时沿用现有敌方模型。',
  },
  2028: {
    rules: 'grit',
    note: '2026-11-30 至 2027-01-11。首波击杀积累积分，之后以主位敌人生命损失计分。',
    caveat:
      '虚构集合体由计分器表示。星启节点的污染按正式表的同种增援序列安排；污染压制及专属行动仍需实战复核。',
  },
}

function enemySpec(enemy: SourceEnemy): EnemySpec {
  return {
    enemyId: enemy.id,
    ...(enemy.instance === enemy.id ? {} : { autoId: enemy.instance }),
    ...(enemy.kind === 'boss' ? { phases: 1 } : {}),
    hp: enemy.hp,
    rawDamage: enemy.attack,
    spd: enemy.speed,
    toughness: enemy.toughness,
    weaknesses: enemy.weaknesses as EnemySpec['weaknesses'],
    effectRes: enemy.effectRes,
    rank: enemy.kind === 'elite' || enemy.kind === 'boss' ? 'elite' : 'normal',
  }
}
function lineup(wave: SourceBattle['waves'][number], start = 0, end = wave.queue.length) {
  return wave.queue.slice(start, end).map((id, i) => {
    const enemy = wave.enemies[id]
    if (!enemy) throw Error('缺少虚构叙事敌人数据 ' + id)
    const spec = enemySpec(enemy)
    const pollution = wave.pollution?.[start + i]
    if (pollution === 1 || pollution === 2 || pollution === 3) spec.pollution = pollution
    return spec
  })
}
export const pfStages: PFStage[] = data.seasons.flatMap((season) => {
  const meta = seasonMeta[season.id]
  const source = `https://www.hsrarchive.cc/endgame/pf/${season.id}/`
  const battles: [Side, SourceBattle][] = [
    ['upper', season.upper],
    ['lower', season.lower],
  ]
  if (season.third) battles.push(['third', season.third])
  return battles.map(([side, battle]) => ({
    id: `pf-${season.id}-4-${side}`,
    mode: 'pf',
    seasonId: season.id,
    stageId: battle.id,
    floor: 4,
    level: battle.level,
    limit: windowAV(season.cycles),
    side,
    name: `${season.name}其四 · ${side === 'upper' ? '上半' : side === 'lower' ? '下半' : '节点三（星启）'}`,
    scoreCap: 40000,
    clearScore: season.clear,
    starScores: [40000, 50000, 60000],
    ...(side === 'third'
      ? { hard: true, clearScore: 45000, starScores: [60000, 75000, 90000] as [number, number, number] }
      : {}),
    ...meta,
    ...(meta.rules === 'burst' ? { choices: burstChoices } : {}),
    ...(meta.rules === 'rumor' ? { choices: rumorChoices } : {}),
    ...(meta.rules === 'grit' ? { choices: modernChoices } : {}),
    source,
    waves: battle.waves.map((wave) => lineup(wave, 0, wave.size)),
    reserves: battle.waves.map((wave) => lineup(wave, wave.size)),
    waveEnemies: battle.waves.map((wave) =>
      Object.fromEntries(
        Object.entries(wave.enemies).map(([id, enemy]) => {
          const kind = enemyKinds.find((candidate) => candidate === enemy?.kind)
          if (!kind || !enemy) throw Error('虚构叙事敌方类型不符 ' + id)
          return [id, { kind, elemental: enemy.elemental }]
        }),
      ),
    ),
  }))
})
export function pfStage(id?: string) {
  return pfStages.find((stage) => stage.id === id)
}
export function assistancePF(id?: string) {
  const stage = pfStage(id)
  return stage?.waves.some((wave) => wave.some((enemy) => !!enemy.pollution)) ?? false
}

const prep = (name: string, extra: Partial<BossMove> = {}): BossMove => ({
  name,
  kind: 'prepare',
  element: '',
  mult: 0,
  ...extra,
})
const strike = (
  name: string,
  element: string,
  mult: number,
  energy: number,
  extra: Partial<BossMove> = {},
): BossMove => ({
  name,
  kind: 'single',
  element,
  mult,
  energy,
  ...extra,
})
const destruction = strike('破坏指令', '物理', 3, 10, { hits: 5 })
const swift = strike('快哉风', '冰', 3.5, 10)
const freezing = strike('三尺水', '冰', 4, 15, {
  effect: { type: 'freeze', chance: 100, turns: 1, value: 1.2 },
})
const breeze = strike('破阵歌', '冰', 4, 10, { kind: 'blast', adjacent: 2.5 / 4, adjacentEnergy: 10 })

// 从关卡个体的 AI 决策与技能序列重建。弱点击破引起的专属计数回退仍使用近似。
const enemySequences: Record<string, readonly BossMove[][]> = {
  '100402004': [
    [strike('一意之拳', '冰', 3, 10), strike('霜之惩击', '冰', 4.5, 15)],
    [
      prep('戍卫气场', { barrier: { scope: 'other', count: 1 } }),
      strike('极寒瀑流', '冰', 3.5, 15, { kind: 'all' }),
    ],
  ],
  '101301018': [
    [
      destruction,
      prep('愤怒指令', { effect: { type: 'taunt', chance: 50, turns: 2, value: 0 }, effectAll: true }),
    ],
    [destruction, prep('过载指令', { selfBuff: { type: 'atk', value: 50, turns: 1 } })],
    [strike('剿灭指令', '物理', 4, 20, { kind: 'all' })],
  ],
  '200402005': [
    [swift, freezing],
    [breeze, swift],
    [breeze, freezing],
    [swift, prep('剑气近')],
    [strike('天河泻', '冰', 6.25, 15, { kind: 'all' })],
  ],
}
enemySequences['100402014'] = enemySequences['100402004']

type Hooks = {
  damage(slot: number, amount: number, label: string): void
  adjacent(slot: number): readonly number[]
  random(): number
  av?(): number
  punch?(amount: number): void
  surge?(points: number, factor: number): void
  press?(beneficiary: number, elation: number, turns: number): void
  advanceEnemy?(slot: number, percent: number): void
  healWeakest?(ratio: number, advance: number): void
  wind?(slot: number, raw: number): void
}
type CombatEnemy = PFEnemy & {
  variant?: string
  wave: number
  hp: number
  maxHp: number
  hpSteps: number
  burst: number
  windStacks: number
  windTurns: number
  lethalDamage: number
}
const earlyScore: Record<EnemyKind, [hpPoints: number, defeatPoints: number]> = {
  normal: [300, 200],
  trotter: [500, 1500],
  elite: [2500, 1500],
  boss: [5000, 3000],
}
// 85级基础事件生命乘当期技能系数。
const eventHP = 90 * 188.2636
const burstPerLayer = eventHP * 0.6
const windPerLayer = eventHP * 0.65

export class PureFiction {
  private score = 0
  private ultimateStacks = 0
  private enemies = new Map<number, CombatEnemy>()
  private modernFirstKills = 0
  private lastCleared = 0
  private grit = 0
  private carryoverGrit = 0
  private surgeEnd: number | undefined
  private readonly choice: string | undefined

  constructor(
    private readonly stage: PFStage,
    private readonly hooks: Hooks,
    choice?: string,
  ) {
    this.choice = stage.choices?.find((entry) => entry.key === choice)?.key ?? stage.choices?.[0]?.key
  }

  enter(slot: number, spec: EnemySpec, wave: number) {
    const source = this.stage.waveEnemies[wave - 1]?.[spec.autoId ?? spec.enemyId ?? '']
    if (!source) {
      this.enemies.delete(slot)
      return
    }
    const burst =
      this.stage.rules === 'burst' && this.choice === 'encouragement' && this.hooks.random() < 0.8
        ? 1
        : 0
    this.enemies.set(slot, {
      ...source,
      variant: spec.autoId ?? spec.enemyId,
      wave,
      hp: spec.hp,
      maxHp: spec.hp,
      hpSteps: 0,
      burst,
      windStacks: 0,
      windTurns: 0,
      lethalDamage: 0,
    })
  }

  hit(slot: number, remainingHp: number, maxHp: number, attemptedDamage = 0) {
    const target = this.enemies.get(slot)
    if (!target || maxHp <= 0) return
    target.maxHp = maxHp
    target.hp = Math.max(0, remainingHp)
    if (remainingHp <= 0 && attemptedDamage > 0) target.lethalDamage = attemptedDamage
    const modern = this.stage.rules === 'grit'
    const hpPoints = modern
      ? target.wave > 1 && this.isPrimary(target)
        ? 16000
        : 0
      : earlyScore[target.kind][0]
    if (!hpPoints) return
    const resolution = modern ? 400 : 100
    const fraction = Math.min(1, Math.max(0, 1 - remainingHp / maxHp))
    const scored = Math.floor(fraction * resolution + 1e-8)
    if (scored <= target.hpSteps) return
    this.score += (scored - target.hpSteps) * (hpPoints / resolution)
    target.hpSteps = scored
  }

  escape(slot: number) {
    // 已拿到的扣血分保留，退场既不追加击杀分也不引爆标记。
    this.enemies.delete(slot)
  }

  defeat(slot: number, av = this.hooks.av?.() ?? 0, killer = -1) {
    const target = this.enemies.get(slot)
    if (!target) return
    this.hit(slot, 0, target.maxHp)
    this.enemies.delete(slot)
    if (this.stage.rules === 'grit') {
      this.modernDefeat(target, av, killer)
      return
    }
    this.score += earlyScore[target.kind][1]
    if (target.burst && this.choice === 'rupture')
      this.ultimateStacks = Math.min(20, this.ultimateStacks + 1)
    this.burst(slot, target, false)
  }

  resistance(slot: number, element: string) {
    return this.enemies.get(slot)?.elemental[element]
  }

  enemyMoves(variant: string | undefined, turn: number) {
    const sequence = enemySequences[variant ?? '']
    if (sequence) return sequence[Math.max(0, turn - 1) % sequence.length].map((move) => ({ ...move }))
  }

  summonLimit(parent: string | undefined, child: string | undefined) {
    return this.stage.stageId === 30326043 && parent === '5024014' && child === '5022010'
      ? 9
      : undefined
  }

  canRefill(slot: number, wave: number) {
    return slot < (this.stage.waves[wave - 1]?.length ?? 0)
  }

  ultimate(slots: readonly number[]) {
    if (this.stage.rules !== 'burst') return
    const count = this.choice === 'eruption' ? 2 : 1
    for (const slot of new Set(slots)) {
      const target = this.enemies.get(slot)
      if (target) target.burst = Math.min(6, target.burst + count)
    }
  }

  enemyTurn(slot: number) {
    const target = this.enemies.get(slot)
    if (!target?.hp) return
    this.burst(slot, target, true)
    if (target.windTurns > 0) {
      this.hooks.wind?.(slot, windPerLayer * target.windStacks)
      if (--target.windTurns === 0) target.windStacks = 0
    }
  }

  bonus(action: string, av = this.hooks.av?.() ?? 0, memo = false) {
    if (this.surging(av) && (this.choice === 'delirium' || (this.choice === 'riddle' && memo)))
      return 50
    return action === 'ult' ? 15 * this.ultimateStacks : 0
  }

  punchline(amount: number, av: number) {
    if (this.stage.rules === 'grit' && !this.surging(av)) this.addGrit(2 * amount, av)
  }

  afterAttack(
    action: string,
    targets: readonly { slot: number; dotted: boolean }[],
    av: number,
    memo = false,
    actor = true,
  ) {
    if (this.stage.rules === 'rumor') {
      const seen = new Set<number>()
      for (const { slot, dotted } of targets) {
        const unit = this.enemies.get(slot)
        if (!unit?.hp || seen.has(slot)) continue
        seen.add(slot)
        if (actor && this.choice === 'rumor') {
          unit.windStacks = Math.min(5, unit.windStacks + 1)
          unit.windTurns = 3
        }
        if (dotted || unit.windTurns) this.hooks.advanceEnemy?.(slot, 35)
      }
    }
    if (this.stage.rules !== 'grit') return
    const chosen =
      (this.choice === 'delirium' && actor && !memo && ['basic', 'skill'].includes(action)) ||
      (this.choice === 'riddle' && memo && targets.length > 0)
    if (!chosen) return
    if (!this.surging(av)) this.addGrit(3 * new Set(targets.map((t) => t.slot)).size, av)
    this.hooks.punch?.(this.choice === 'riddle' ? 2 : 1)
  }

  dotVulnerability() {
    return this.stage.rules === 'rumor' ? 35 : 0
  }

  enemyDamageFactor(dotted: boolean, slot?: number) {
    const wind = slot === undefined ? 0 : (this.enemies.get(slot)?.windTurns ?? 0)
    return this.stage.rules === 'rumor' && (dotted || wind > 0) ? 0.65 : 1
  }

  dot(slot: number, amount: number) {
    if (this.stage.rules !== 'rumor' || amount <= 0) return
    if (this.choice === 'defamation')
      for (const target of this.hooks.adjacent(slot)) this.hooks.damage(target, 0.6 * amount, '毁谤')
    if (this.choice === 'vilification') this.hooks.healWeakest?.(0.1, 8)
  }

  vulnerability(av: number, joy = false) {
    return this.surging(av) ? 50 + (joy && this.choice === 'euphoria' ? 30 : 0) : 0
  }

  ahaSpeed(av = this.hooks.av?.() ?? 0) {
    return this.surging(av) ? (this.choice === 'euphoria' ? 60 : 40) : 0
  }

  get hasAha() {
    return this.stage.rules === 'grit'
  }

  surgeUntil() {
    return this.surgeEnd ?? Infinity
  }

  advanceClock(av: number) {
    if (this.surgeEnd !== undefined && av >= this.surgeEnd - EPS) {
      this.surgeEnd = undefined
      this.grit = this.carryoverGrit
      this.carryoverGrit = 0
    }
  }

  waveCleared(wave: number) {
    return this.stage.rules === 'grit' && wave <= this.lastCleared
  }

  summary() {
    return { score: Math.min(this.stage.scoreCap, this.score), scoreCap: this.stage.scoreCap }
  }

  private surging(av: number) {
    return this.surgeEnd !== undefined && av < this.surgeEnd - EPS
  }

  private addGrit(amount: number, av: number) {
    if (amount <= 0) return
    this.advanceClock(av)
    if (this.surging(av)) {
      this.carryoverGrit = Math.min(30, this.carryoverGrit + amount)
      return
    }
    this.grit = Math.min(100, this.grit + amount)
    if (this.grit === 100) {
      this.grit = 0
      this.surgeEnd = av + 100
      this.hooks.surge?.(20, 0.5)
    }
  }

  private burst(slot: number, target: CombatEnemy, includeOwner: boolean) {
    if (!target.burst) return
    const amount = burstPerLayer * target.burst
    target.burst = 0
    const slots = new Set(
      includeOwner ? [slot, ...this.hooks.adjacent(slot)] : this.hooks.adjacent(slot),
    )
    for (const chosen of slots) this.hooks.damage(chosen, amount, '爆裂')
  }

  private isPrimary(target: CombatEnemy) {
    return target.kind === 'elite' || target.kind === 'boss'
  }

  private modernDefeat(target: CombatEnemy, av: number, killer: number) {
    if (this.waveCleared(target.wave)) return
    if (!this.isPrimary(target)) this.addGrit(5, av)
    this.hooks.punch?.(1)
    // 501211002 覆写评级门槛，正式脚本的 S 档在此版本不可进入。
    if (target.variant === '501211002') {
      const ratedA = target.lethalDamage >= 0.3 * target.maxHp
      this.hooks.punch?.(ratedA ? 5 : 3)
      this.hooks.press?.(killer, ratedA ? 20 : 10, 2)
    }
    if (target.wave === 1) {
      this.score += 400
      if (++this.modernFirstKills === 20) this.lastCleared = target.wave
      return
    }
    if (this.isPrimary(target)) {
      this.lastCleared = target.wave
      return
    }
    const boss = Array.from(this.enemies).find(
      ([, enemy]) => enemy.wave === target.wave && enemy.hp > 0 && this.isPrimary(enemy),
    )
    if (boss) this.hooks.damage(boss[0], 0.03 * boss[1].maxHp, '命运相连')
  }
}
