import { creditTags, emptyDamageTags, tag } from './damageTags'
import { bossState } from './battleProgress'
import { PeakRules } from './peakRules'
import { peakScore } from './challengePeak'
import { kingStage, kingSummon, KingRules, scoreKing, type KingQuadrant } from './challengeKing'
import type { PureFiction } from './challengePF'
import { getStage } from './stages'
import type { Stage } from './stageTypes'
import { asAxiomEffects, asGuardDamage, asSummon, scoreAs, asEnemyName } from './challengeAS'
import { linked4, linkChild4 } from './enemy4'
import { mocEnemy } from './moc'
import { enemyPreset } from './enemyCatalog'
import { sharedRoster, bossCatalog } from './bossCatalog'
import { BossBrain, type BossMove } from './bossActions'
import { BossField } from './bossField'
import { Turbulence } from './turbulence'
import { EnemyPassives } from './enemyPassives'
import { EnemyBrain } from './enemyActions'
import { enemyCatalog, enemyStatusRes } from './enemyCatalog'
import { has, pct, val } from './starNotes'
import { star } from './damageStars'
import { TurnCounter } from './turns'
import { Toughness } from './break'
import { Survival } from './survival'
import { roll, remaining, shift } from './math'
import { favorableProc, outlook } from './optimistic'
import type { Config, Unit, EnemySpec } from './model'

export type WaveResult = {
  wave: number
  start: number
  end: number | null
  kills: number
  damage: number
  attacks: number
  enemies: {
    name?: string
    id?: string
    damage: number
    turns: number
    breakAV: number | null
    killAV: number | null
  }[]
}
export type Frame = {
  away?: number[]
  navigator?: import('./starblazer').NavigatorFrame
  elation?: import('./planarcadia').ElationFrame
  memos?: import('./memosprite').MemoFrame[]
  memoHits?: import('./memosprite').MemoHit[]
  wave?: number
  enemyId?: string
  skill?: string
  enemyHeal?: number
  chain?: number
  turbulence?: number
  cycle?: number
  phase?: number
  victims?: { target: number; damage: number; absorbed: number; energy: number }[]
  states?: string[][]
  hp: number[]
  maxHP: number[]
  collectiveShield?: number
  shield: number[]
  enemies?: {
    enemyId?: string
    status?: string[]
    instance?: number
    shared?: string
    exo?: number
    layerSize?: number
    twin?: '本体' | '分裂体'
    naturalWeaknesses?: string[]
    phase?: number
    phases?: number
    barrier?: number
    retired?: boolean
    number: number
    hp: number
    maxHP: number
    toughness: number
    maxToughness: number
    dots: number
    broken: boolean
  }[]
  enemyHP: number
  targetNumber?: number
  toughness: number
  breakDamage: number
  healing: number
  incoming: number
  absorbed: number
}
export type Follow = {
  exRank?: import('./exRank').ExtraRankKind
  slot: number
  name: string
  mult: number
  hits: number
  energy: number
  bonus: number
  cd: number
  asSkill?: boolean
  summoned?: boolean
  targetIndex?: number
}
export type Segment = 'direct' | 'follow' | 'dot' | 'breakDamage' | 'chain' | 'turbulence'
export type Action = 'basic' | 'skill' | 'ult' | 'follow'
export type Tick = { slot: number; damage: number; effect: string; fromBreak?: boolean }
type Status = {
  key?: string
  slot: number
  name: string
  mult: number
  turns: number
  stacks: number
  limit: number
  defense?: boolean
}

const breakStatus: Record<string, string> = {
  物理: '裂伤',
  火: '灼烧',
  风: '风化',
  雷: '触电',
  冰: '冻结',
  量子: '纠缠',
  虚数: '禁锢',
}

type HealthLink = { controller: UnitOnField; hp: number; max: number; hidden: boolean }
// 所有实例共用同一套生命读写方法。独立敌人读本体数值，共享生命敌人即时读写同一池子。
// 每段仍保留生命上限和换阶段的判断，不为每个部件安装闭包访问器。
class UnitOnField {
  private individualHP: number
  get hp(): number {
    return this.pool ? this.pool.hp : this.individualHP
  }
  set hp(value: number) {
    const pool = this.pool
    if (pool) pool.hp = Math.min(value, pool.max)
    else this.individualHP = value
  }
  target
  pool: HealthLink | undefined
  fragile = new TurnCounter()
  rebirth
  overdrive = false
  instance
  profile
  brain
  phaseHealth
  profileBoss
  twin: '本体' | '分裂体' | undefined
  splitPending = false
  pair = -1
  retired = false
  owner = -1
  finishTimes = [] as number[]
  barrier = 0
  blockCurrent = false
  shield = { value: 0 }
  power = 0
  grip = -1
  fruit = 0
  shell = false
  rooted = false
  armed = false
  extraSpeed = 0
  gauge
  gap
  rate = 0
  turns = 0
  actual = 0
  action = 0
  lock: number | undefined
  selfAtk = 0
  selfSpeed = 0
  atkTimer = new TurnCounter()
  spdTimer = new TurnCounter()
  killAV = null as number | null
  breakAV = null as number | null
  guiDown = new TurnCounter()
  kafkaDown = new TurnCounter()
  slow = new TurnCounter()
  defense = new TurnCounter()
  killed = false
  dots = new Map<string, Status>()
  kissTurns = new TurnCounter()
  firekiss = 0
  counterMark = false
  ratioCasts = 0
  windDown = new TurnCounter()
  lukaDown = new TurnCounter()
  ratioDown = new TurnCounter()
  enteringDots = [] as Status[]
  fireOrdinal = 0
  constructor(cfg: Config, spec?: EnemySpec, sample = 0, instance = 0) {
    const target = { ...cfg.encounter!, ...spec }
    const profile = spec?.enemyId ? bossCatalog[spec.enemyId] : undefined
    const brain = spec?.enemyId
      ? profile
        ? new BossBrain(spec.enemyId, cfg.seed, sample, instance, spec.phases ?? spec.phaseHP?.length)
        : new EnemyBrain(spec.enemyId, cfg.seed, sample, instance)
      : undefined
    if (
      spec?.enemyId === '4014012' &&
      brain instanceof BossBrain &&
      cfg.encounter?.moc?.season === '1037' &&
      cfg.encounter.moc.side === 'lower'
    )
      brain.spearSequence = true
    if (spec?.enemyId === '2004010' && brain instanceof BossBrain)
      brain.neutralKafka = getStage(cfg.encounter?.challenge)?.calibrated === true
    const phaseHealth = Array.from(
      { length: brain instanceof BossBrain ? brain.maxPhase : 1 },
      (_, n) => spec?.phaseHP?.[n] ?? Math.round(target.hp * (profile?.phaseHP[n] ?? 1)),
    )
    if (profile) target.hp = phaseHealth[0]
    const gauge = new Toughness(
      target.toughness,
      target.weaknesses,
      cfg.enemyLevel,
      target.hp,
      target.rank === 'normal',
    )
    this.individualHP = target.hp
    this.target = target
    this.rebirth = spec?.enemyId === '2022010'
    this.instance = instance
    this.profile = spec?.enemyId ? enemyCatalog[spec.enemyId] : undefined
    this.brain = brain
    this.phaseHealth = phaseHealth
    this.profileBoss = profile
    this.gauge = gauge
    this.gap = 10000 * (profile?.initialDelayRatio ?? 1)
  }
}
export class EncounterState {
  readonly peak?: PeakRules
  readonly king?: KingRules
  fiction?: PureFiction
  kingBasic = false
  readonly stage?: Stage
  private admitted = 0
  readonly axiom?: ReturnType<typeof asAxiomEffects>
  private guardMemory = 0
  guardStored = 0
  private guardBroken = false
  private guardPhase = 0
  pendingGuard = false
  get asId() {
    return this.stage?.mode === 'as' && !this.stage.neutral ? this.stage.id : undefined
  }
  get bossSlot() {
    return this.stage?.bossSlot ?? 0
  }
  resetHistoricalGuard() {
    if (this.guardTarget && this.asId?.startsWith('as-3001-')) {
      this.guardBroken = false
      this.guardMemory = 0
      this.guardStored = 0
      return true
    }
    return false
  }
  get guardTarget() {
    return !!this.asId && this.index === this.bossSlot
  }
  // 4.8 普通王棋录像对照。只影响命中本体的伤害计算，不改变本体或共享血条部件的韧性。
  get ignoreToughnessReduction() {
    if (this.king?.stage.id !== 'king-48-normal' || this.index !== this.bossSlot) return false
    const rules = this.cfg.encounter?.rules
    if (!rules?.kingSecondBody && !rules?.kingThirdBody) return false
    const phase = this.bossPhase
    return (
      (phase === 2 && !!rules.kingSecondBody) ||
      (phase === 3 && !!rules.kingThirdBody && !this.gauge.hasRecovered)
    )
  }
  get bossPhase() {
    const boss = this.foes[this.bossSlot]
    const brain = (boss.pool?.controller ?? boss).brain
    return brain instanceof BossBrain ? brain.phase : 1
  }
  get score() {
    return this.scoreAt(this.life.anyAlive() && !this.boss.partyGone() ? this.clearAV : null)
  }
  private scoreAt(clearAV: number | null) {
    if (this.asId)
      return scoreAs(this.asId, {
        clearAV,
        bossHp: this.foes[this.bossSlot].hp,
        bossPhase: this.bossPhase,
      })
    if (this.king) {
      const rating = scoreKing(this.king.stage, clearAV)
      return rating.stars ?? Number(rating.hardClear)
    }
    if (this.peak && this.stage)
      return peakScore(
        this.stage,
        clearAV,
        this.life.hp.every((n) => n > 0),
      )
    return this.fiction?.summary().score
  }
  spawnSpec(id: string) {
    if (this.king) {
      const unit = kingSummon(this.king.stage, id)
      if (unit) return unit
    }
    return (
      this.peak?.summon(this.wave, id) ??
      (this.asId ? asSummon(this.asId, id) : undefined) ??
      enemyPreset(id, Math.min(100, this.cfg.enemyLevel))
    )
  }
  get reserve() {
    return this.stage?.reserves?.[this.wave - 1]
  }
  get hasReserve() {
    return (this.reserve?.length ?? 0) > this.admitted
  }
  get reserveHealth() {
    if (!this.stage?.reserves) return 0
    return this.stage.reserves
      .slice(this.wave - 1)
      .reduce(
        (s, w, i) => s + w.slice(i ? 0 : this.admitted).reduce((n, x) => n + totalHealth(x), 0),
        0,
      )
  }
  finishPack() {
    this.admitted = this.reserve?.length ?? 0
    for (let j = 0; j < this.foes.length; j++) if (this.foes[j].hp > 0) this.withdraw(j)
  }
  // 每次行动的多段、死亡和连锁完整结算以后才填换空槽。保留旧实例的伤害和击杀明细。
  admit(j: number) {
    if (!this.hasReserve || (this.fiction && !this.fiction.canRefill(j, this.wave))) return false
    const old = this.foes[j]
    const escaped = !!this.fiction && old.retired && old.target.enemyId === '8002050'
    if (old.hp > 0 || (!escaped && (!old.killed || old.retired))) return false
    this.former.push({
      id: old.target.enemyId,
      damage: old.actual,
      turns: old.turns,
      breakAV: old.breakAV,
      killAV: old.killAV,
    })
    this.foes[j] = new UnitOnField(
      this.cfg,
      this.reserve![this.admitted++],
      this.sample,
      this.nextInstance++,
    )
    this.peak?.prepare(this.foes[j])
    this.clearAV = null
    return true
  }
  readonly life: Survival
  readonly boss: BossField
  readonly weather: Turbulence
  readonly phaseLog: {
    wave: number
    id: string
    instance: number
    av: number
    phase: number
    hp: number
  }[] = []
  private withdrawn = 0
  get pendingPhase() {
    return this.boss.pending()
  }
  hasMoreBars(j = this.index) {
    const member = this.foes[j]
    const b = (member?.pool?.controller ?? member)?.brain
    return b instanceof BossBrain && b.phase < b.maxPhase
  }
  advancePhase(j: number, av: number) {
    const group = this.foes[j].pool
    if (group?.hidden) return this.advanceGroup(group, av)
    if (group && this.foes[j] !== group.controller) j = this.foes.indexOf(group.controller)
    const old = this.foes[j],
      b = old.brain
    if (!(b instanceof BossBrain) || !this.hasMoreBars(j) || old.hp > 0) return []
    this.boss.dismiss(old.instance, b.id === '8024010')
    this.clearAV = null
    const next = b.advance()
    const k = b.phase - 1
    const hp = old.phaseHealth[k]
    const p = old.profileBoss!
    const x = new UnitOnField(
      this.cfg,
      {
        ...old.target,
        hp,
        weaknesses: this.cfg.encounter?.challenge
          ? old.target.weaknesses
          : (p.phaseWeaknesses[k] ?? old.target.weaknesses),
        toughness: this.cfg.encounter?.challenge
          ? old.target.toughness
          : (p.phaseToughness[k] ?? old.gauge.max),
        phaseHP: undefined,
        spd: old.target.spd ?? this.cfg.enemySpd,
      } as EnemySpec,
      this.sample,
      this.nextInstance++,
    )
    x.hp = x.target.hp = hp
    x.brain = b
    x.phaseHealth = old.phaseHealth
    x.actual = old.actual
    x.turns = old.turns
    x.action = old.action
    x.finishTimes = [...old.finishTimes, av]
    x.breakAV = old.breakAV
    x.gap = 0
    this.foes[j] = x
    this.peak?.prepare(x)
    if (b.id === '3025010') this.boss.configureChoir(j)
    if (group) {
      for (const add of this.foes)
        if (add.pool === group) {
          add.pool = undefined
          add.hp = group.hp
          add.retired = true
          this.withdrawn++
        }
    }
    if (
      b.id === '4014030' ||
      linked4(b.id) ||
      (b.id === '3025010' && b.phase < 3) ||
      (b.id === '2035010' && b.phase >= 2)
    )
      this.link(x, x, false)
    if (b.id === '8024010') {
      this.boss.restorePheromone(j)
      if (b.phase === 3) x.splitPending = true
    }
    this.phaseLog.push({ wave: this.wave, id: b.id, instance: x.instance, av, phase: b.phase, hp })
    return next
  }
  // 血量由一个池子持有。每具身体独立保留行动、韧性和状态，伤害只记在受击者。
  private link(x: UnitOnField, owner: UnitOnField, hidden: boolean) {
    const pool = (owner.pool ??= { controller: owner, hp: owner.hp, max: owner.target.hp, hidden })
    x.pool = pool
    x.target.hp = pool.max
  }
  private groupMember(id: string, controller: UnitOnField) {
    const m = this.cfg.encounter?.moc
    const spec = m
      ? mocEnemy(id, this.cfg.enemyLevel, true, m.season, m.side)
      : (this.peak?.summon(this.wave, id) ?? enemyPreset(id, Math.min(100, this.cfg.enemyLevel)))
    const x = new UnitOnField(
      this.cfg,
      { ...spec, hp: controller.target.hp },
      this.sample,
      this.nextInstance++,
    )
    this.link(x, controller, true)
    return x
  }
  private groups() {
    this.foes = this.foes.flatMap((x) => {
      const id = x.target.enemyId ?? ''
      if (id === '3025010' || id === '4014030' || linked4(id)) this.link(x, x, false)
      const list = sharedRoster[id]
      if (!list) return [x]
      this.link(x, x, true)
      x.rate = id === '4014020' ? (x.target.spd ?? this.cfg.enemySpd) : id === '3004020' ? 100 : 70
      return list.map((k) => this.groupMember(k, x))
    })
  }
  private advanceGroup(pool: HealthLink, av: number) {
    const c = pool.controller,
      b = c.brain as BossBrain
    if (c.hp > 0 || b.phase >= b.maxPhase) return []
    const moves = b.advance()
    pool.max = c.target.hp = c.phaseHealth[b.phase - 1]
    pool.hp = pool.max
    // 剧目和蕉研组的第二阶段特殊动作以剩余行动值 0 入列。
    if (b.id === '4014020') {
      this.boss.dismiss(c.instance)
      c.turns = 0
      c.gap = 5000
    } else c.gap = 0
    for (const [j, old] of this.foes.entries())
      if (old.pool === pool) {
        const x = this.groupMember(old.target.enemyId!, c)
        if (b.id === '4014020' && x.brain instanceof BossBrain) {
          this.boss.dismiss(old.instance)
          x.brain.advance()
          x.gap = 0
        }
        x.actual = old.actual
        x.turns = old.turns
        x.breakAV = old.breakAV
        this.peak?.prepare(x)
        this.foes[j] = x
      }
    this.phaseLog.push({
      wave: this.wave,
      id: b.id,
      instance: c.instance,
      av,
      phase: b.phase,
      hp: c.hp,
    })
    return moves
  }
  controller() {
    for (const x of this.foes)
      if (x.pool?.hidden && x.hp > 0) {
        const c = x.pool.controller
        if (c.target.enemyId === '4014020' || (c.brain as BossBrain).phase > 1) return c
      }
  }
  // 真蛰虫三阶段的分裂是一只新敌人。按本阶段的基础面板创建，
  // 不从施法者复制当前血量、状态、行动路程、仇恨标记或行动历史。
  splitSting(j: number) {
    const parent = this.foes[j]
    if (!parent?.splitPending || parent.target.enemyId !== '8024010') return -1
    const spec: EnemySpec = {
      ...parent.target,
      enemyId: '8024010',
      hp: parent.phaseHealth[2],
      toughness: parent.gauge.max,
      spd: parent.target.spd ?? this.cfg.enemySpd,
      phases: 3,
      phaseHP: undefined,
      weaknesses: [...parent.target.weaknesses],
    }
    const index = this.summonEnemy(spec, j, true)
    if (index < 0) return -1
    const child = this.foes[index],
      brain = child.brain as BossBrain
    brain.advance()
    brain.advance()
    this.clearAV = null
    child.owner = -1
    child.pair = parent.pair = parent.instance
    parent.twin = '本体'
    child.twin = '分裂体'
    parent.splitPending = false
    return index
  }
  withdraw(j: number) {
    const f = this.foes[j]
    if (!f || f.hp <= 0) return
    if (f.pool && f !== f.pool.controller) {
      f.pool = undefined
    }
    f.hp = 0
    f.retired = true
    this.withdrawn++
  }
  settleClear(av: number) {
    if (
      !this.hasNext &&
      this.aliveCount === 0 &&
      !this.foes.some((x) => x.rebirth) &&
      this.life.anyAlive()
    )
      this.clearAV ??= av
  }
  readonly passives: EnemyPassives
  foes: UnitOnField[]
  wave = 1
  waveStart = 0
  private priorDamage = 0
  private priorKills = 0
  private priorTurns = 0
  private archive: WaveResult[] = []
  private former: WaveResult['enemies'] = []
  private enemiesAtEnd() {
    return this.former.concat(
      this.foes.map((x) => ({
        id: x.target.enemyId,
        damage: x.actual,
        turns: x.turns,
        breakAV: x.breakAV,
        killAV: x.killAV,
      })),
    )
  }
  get waveCount() {
    return this.cfg.encounter?.waves?.length ?? 1
  }
  get moreWaves() {
    return this.wave < this.waveCount
  }
  get readySplit() {
    if (!this.boss.active || this.aliveCount >= 5) return -1
    return this.foes.findIndex((x) => x.splitPending && !x.retired)
  }
  get pendingWave() {
    return (
      this.moreWaves &&
      !this.hasReserve &&
      !this.pendingPhase &&
      this.readySplit < 0 &&
      this.aliveCount === 0 &&
      this.life.anyAlive()
    )
  }
  private waveResult(end: number | null): WaveResult {
    const enemies = this.enemiesAtEnd()
    return {
      wave: this.wave,
      start: this.waveStart,
      end,
      damage: this.dealt - this.priorDamage,
      kills: enemies.length - this.aliveCount - this.withdrawn,
      attacks: this.enemyTurns - this.priorTurns,
      enemies,
    }
  }
  // 敌方位置在每波内部从零开始，跨波保留的是整场时钟与队伍自身状态。
  nextWave(av: number) {
    if (!this.pendingWave) throw new Error('当前波尚未清场')
    const prev = this.waveResult(av)
    this.archive.push(prev)
    this.priorDamage += prev.damage
    this.priorKills += prev.kills
    this.priorTurns = this.enemyTurns
    this.former = []
    this.withdrawn = 0
    this.waveStart = av
    this.admitted = 0
    this.passives.newWave()
    this.boss.newWave()
    this.foes = this.cfg.encounter!.waves![this.wave++].map(
      (x) => new UnitOnField(this.cfg, x, this.sample, this.nextInstance++),
    )
    this.groups()
    if (this.peak) for (const x of this.foes) this.peak.prepare(x)
    this.index = 0
    this.serial = 1
    this.debtIndex = this.multiple ? -1 : 0
    this.queue.length = 0
    this.himekoQueued = false
    this.pendingSpins = 0
    this.duringNumby = false
    if (this.cfg.encounter?.waveRule !== 'continuous') {
      this.summonGap = 10000
      this.numbyGap = 10000
    }
  }
  summonEnemy(spec: EnemySpec, source = this.index, division = false) {
    const parent = this.foes[source]
    // 幼蛰虫繁殖的新个体同样归属于这只首领，避免上阶段遗留孙代召唤物。
    const owner =
      (parent.target.enemyId === '8022010' || parent.target.enemyId === '8022012') && parent.owner >= 0
        ? parent.owner
        : parent.instance
    const offspring4 = spec.enemyId === '5023011' || spec.enemyId === '5023012'
    // 只有火花大会的连麦场地能在主场三个单位之外再拥有三个单位。
    // 自建阵容、杂兵及其他首领仍然受五个活跃槽位约束。
    const streaming =
      parent.target.enemyId === '5014010' &&
      parent.brain instanceof BossBrain &&
      parent.brain.fourth?.active &&
      (spec.enemyId === '5014011' ||
        spec.enemyId === '5012031' ||
        (this.asId === 'as-3023-4-3' && spec.enemyId === '5013010')) &&
      this.foes.every((x) => x.hp <= 0 || x === parent || x.owner === owner)
    const maxSlots =
      this.fiction?.summonLimit(parent.target.autoId, spec.enemyId) ?? (streaming ? 6 : 5)
    if (this.aliveCount >= maxSlots || (this.aliveCount === 0 && !division && !offspring4)) return -1
    let j = this.foes.length
    const free = (x: UnitOnField, k: number) =>
      k < maxSlots && x.hp <= 0 && !x.splitPending && !this.hasMoreBars(k)
    if (j >= maxSlots || (parent.target.enemyId === '5014010' && this.foes.some(free))) {
      // 满场时等死亡效果结算完，在第一个可用空位分裂。母体本身死亡时可以使用它的旧槽位。
      j = division && parent.hp <= 0 ? source : this.foes.findIndex(free)
      if (j < 0) return -1
      const old = this.foes[j]
      this.former.push({
        id: old.target.enemyId,
        damage: old.actual,
        turns: old.turns,
        breakAV: old.breakAV,
        killAV: old.killAV,
      })
    }
    this.foes[j] = new UnitOnField(this.cfg, spec, this.sample, this.nextInstance++)
    this.peak?.prepare(this.foes[j])
    this.foes[j].owner = owner
    if (offspring4) this.clearAV = null
    if (
      parent.pool &&
      !parent.pool.hidden &&
      (linkChild4(parent.target.enemyId, spec.enemyId) ||
        (spec.enemyId === '3022010' && parent.target.enemyId === '3025010') ||
        (parent.target.enemyId === '4014030' && ['4012070', '4012071'].includes(spec.enemyId ?? '')) ||
        (parent.target.enemyId === '2035010' &&
          ['2032040', '2032050', '2032060'].includes(spec.enemyId ?? '')))
    )
      this.link(this.foes[j], parent, false)
    this.boss.spawned(j)
    return j
  }
  get detailed() {
    return !!this.cfg.encounter?.waves || !!this.cfg.encounter?.enemies?.some((x) => x.enemyId)
  }
  private nextInstance = 0
  // 换波、转阶段、补位和召唤都会分配新实例。只用于缓存有哪些被动来源，不缓存是否存活。
  get rosterVersion() {
    return this.nextInstance
  }
  disabled?: (i: number) => boolean
  onDebt?: (n: number) => void
  // 查询实际首领的现存负债，并预估这一击应新增的占用量。致命段尚未进入 onDebt。
  kingDebt?: (instance: number, damage: number) => number
  navigatorFrame?: () => Frame['navigator']
  elationFrame?: () => Frame['elation']
  observed?: () => string[][]
  effects?: (instance: number) => string[]
  pullSummon(id: string) {
    if (id === '1204') this.summonGap = 0
    if (id === '1112') this.numbyGap = 0
  }
  get name() {
    if (this.asId && this.target.enemyId)
      return asEnemyName(this.asId, this.target.enemyId) ?? this.foe.profile?.name ?? '敌方'
    return this.foe.profile?.name ?? (this.multiple ? '敌方 ' + this.targetNumber : '敌方')
  }
  dispel() {
    if (this.foe.rebirth) {
      this.foe.rebirth = false
      return '复起'
    }
    if (this.foe.atkTimer.turns) {
      this.foe.atkTimer.set(0)
      return '攻击提高'
    }
    if (this.foe.spdTimer.turns) {
      this.foe.spdTimer.set(0)
      return '速度提高'
    }
    const lotus = this.boss.dispel()
    if (lotus) return lotus
    return this.passives.dispel()
  }
  revive() {
    if (this.hp > 0 || !this.foe.rebirth) return false
    this.foe.rebirth = false
    this.foe.killAV = null
    this.clearAV = null
    this.hp = this.target.hp * 0.5
    return true
  }
  selfDestruct(av: number) {
    this.hp = 0
    this.foe.killAV = av
    if (!this.hasNext && this.life.anyAlive()) this.clearAV = av
  }
  interrupt() {
    this.boss.interrupt()
    this.passives.interrupt()
    this.foe.overdrive = false
    if (this.foe.target.enemyId === '8003020') this.foe.atkTimer.set(0)
    if (!this.foe.brain?.interrupt()) return false
    this.foe.lock = undefined
    return true
  }
  index = 0
  get multiple() {
    return this.foes.length > 1
  }
  get foe() {
    return this.foes[this.index]
  }
  get target() {
    return this.foe.target
  }
  get hp() {
    return this.foe.hp
  }
  set hp(n: number) {
    this.foe.hp = n
  }
  get gauge() {
    return this.foe.gauge
  }
  set gauge(g: Toughness) {
    this.foe.gauge = g
  }
  get targetNumber() {
    return this.multiple ? this.index + 1 : this.serial
  }
  get aliveCount() {
    const foes = this.foes
    let n = 0
    for (let j = 0; j < foes.length; j++) if (foes[j].hp > 0) n++
    return n
  }
  // 召唤物按生成顺序分配槽位，王棋的神颅在双手之间。只调整站位判断，
  // 保持索引、已有的选定目标和随机弹射抽样顺序不变。
  enemyPositions() {
    const live = this.livingEnemies()
    if (!this.king || live.length < 3) return live
    const boss = live.findIndex((j) => this.foes[j].target.enemyId === '5035012')
    if (boss < 0) return live
    const [head] = live.splice(boss, 1)
    live.splice(Math.floor(live.length / 2), 0, head)
    return live
  }
  livingEnemies() {
    // 返回独立快照。弹射、反击或死亡结算可能在遍历时改变存活名单。
    const foes = this.foes,
      ids: number[] = []
    for (let j = 0; j < foes.length; j++) if (foes[j].hp > 0) ids.push(j)
    return this.boss?.siege?.formation(ids) ?? ids
  }
  selectable() {
    const foes = this.foes,
      ids: number[] = []
    for (let j = 0; j < foes.length; j++) if (foes[j].hp > 0 && !this.boss.immune(j)) ids.push(j)
    return this.boss.siege?.formation(ids) ?? ids
  }
  get targetGone() {
    return this.hp <= 0
  }
  get hasNext() {
    return (
      this.moreWaves ||
      this.hasReserve ||
      !!this.pendingPhase ||
      this.readySplit >= 0 ||
      (this.multiple ? this.aliveCount > 0 : this.canReplace)
    )
  }
  get activeDebt() {
    return this.debt && (!this.multiple || this.index === this.debtIndex)
  }
  debtIndex = 0
  private debtDraws = 0
  /** 托帕首次行动或旧目标退场后，在下一次任意友方行动前补标。 */
  ensureDebt() {
    if (!this.multiple || !this.debt || this.foes[this.debtIndex]?.hp > 0) return
    const living = this.livingEnemies()
    if (living.length)
      this.debtIndex =
        living[
          Math.floor(roll(this.cfg.seed, this.sample, 1112, this.debtDraws++, 8411) * living.length)
        ]
  }
  select(j: number) {
    this.index = j
  }
  private serial = 1
  readonly slots: Record<string, number>
  readonly damageTags = emptyDamageTags()
  readonly parts = { direct: 0, follow: 0, dot: 0, breakDamage: 0, chain: 0, turbulence: 0 }
  clearAV: number | null = null
  breakAV: number | null = null
  enemyTurns = 0
  private readonly queue: Follow[] = []

  private enhanced = 0
  private marchUses = 0

  private ratioStacks = 0
  private kafkaUses = 2
  private kafkaBoost = false

  private asta = 0
  private preserve = false
  // 姬子自追击充满的点数保留到下一次我方攻击。
  private himeko = 1
  pendingSpins = 0
  private himekoQueued = false
  private star(id: string, tier: number) {
    return has(this.team[this.slots[id]], tier)
  }
  get charging() {
    return this.asta
  }
  get maxKiss() {
    return this.star('1210', 6) ? 4 : 3
  }
  private ability(id: string, skill: string, k: number, base: number) {
    const u = this.team[this.slots[id]]
    return u ? pct(u, skill, k) : base
  }
  windStacks(i: number) {
    return this.foe.dots.get(i + '风化')?.stacks ?? 0
  }
  // 战技分段后即结算天赋叠层。四魂以这段命中前的风化层数判定。
  windSegment(i: number, ordinal: number, k: number) {
    const u = this.team[i]
    const detonate = has(u, 4) && this.windStacks(i) + this.gauge.windStacks >= 5
    if (this.success(i, 0.65 * this.statusChance('风化'), ordinal, 450 + k))
      this.apply(i, '风化', pct(u, 'talent', 1) + (has(u, 6) ? 15 : 0), 4, 5)
    return detonate
  }
  onShatter(extra = 0, defer = false) {
    if (this.king) this.boss.kingShatter()
    if (!this.living('1003')) return
    this.himeko = Math.min(3, this.himeko + extra + (this.target.rank === 'normal' ? 1 : 3))
    if (!defer) this.releaseHimeko()
  }
  private releaseHimeko() {
    if (this.himeko >= 3 && !this.himekoQueued) {
      this.enqueue(
        '1003',
        this.target.rank === 'normal' ? '弱点击破充能' : '精英目标击破充能',
        pct(this.team[this.slots['1003']], 'talent'),
        10,
      )
      this.himekoQueued = true
    }
  }
  crossHalf() {
    if (!this.living('1013')) return
    if (!this.multiple || !this.pendingSpins)
      this.enqueue('1013', '敌方生命降至一半', pct(this.team[this.slots['1013']], 'talent', 1), 5)
    if (this.multiple) this.pendingSpins++
  }
  propagateWind(i: number, ordinal: number) {
    for (const [j, x] of this.foes.entries()) {
      if (x.hp <= 0 || j === this.index) continue
      const u = this.team[i]
      if (
        roll(this.cfg.seed, this.sample, +u.id, ordinal, 18900 + j + this.index * 20) <
        (1 + (u.ehr + this.bonusEhr(i)) / 100) * (1 - (x.target.effectRes ?? this.cfg.enemyRes) / 100)
      ) {
        const key = i + '风化'
        x.dots.set(key, {
          slot: i,
          name: '风化',
          mult: pct(u, 'talent', 1) + (has(u, 6) ? 15 : 0),
          turns: 4,
          stacks: Math.min(5, (x.dots.get(key)?.stacks ?? 0) + 1),
          limit: 5,
        })
      }
    }
  }

  private summonGap = 10000
  private summonCount = 3
  get lordHits() {
    return this.summonCount
  }
  get lordCap() {
    return this.team[this.slots['1204']]?.exRank ? 30 : 10
  }
  private get lordReady() {
    return this.lordCap === 30 && this.summonCount === 30
  }
  private lordTime() {
    return this.lordReady ? 0 : this.summonGap / this.summonSpeed
  }
  private numbyGap = 10000
  private topazCharges = 0
  private firstNumby = false
  private duringNumby = false
  bonusEhr: (i: number) => number = () => 0
  hasControl: (name: string) => boolean = () => false
  get astaDefense() {
    return this.asta * 6
  }
  get debt() {
    return this.living('1112')
  }
  get numbyTime() {
    return this.debt && !this.disabled?.(this.slots['1112']) ? this.numbyGap / 80 : Infinity
  }
  get numbyReady() {
    return (
      this.numbyTime <
      (this.living('1204') && !this.disabled?.(this.slots['1204']) ? this.lordTime() : Infinity)
    )
  }
  get summonName() {
    return this.numbyReady ? '账账' : '神君'
  }
  opening(i: number) {
    const id = this.team[i].id
    if (id === '1204') this.summonCount = 6
    if (id === '1112') this.firstNumby = true
    if (id === '1009') this.asta = Math.min(5, this.asta + (this.gauge.weak('火') ? 2 : 1))
  }
  numbyBoost() {
    if (!this.firstNumby) return 0
    this.firstNumby = false
    return 60
  }
  openingEffect(i: number, name: string, value: number, duration: number) {
    if (name === '触电' && this.team[i].id === '1005') {
      value = pct(this.team[i], 'ult', 3) + (has(this.team[i], 6) ? 156 : 0)
      duration = has(this.team[i], 6) ? 3 : 2
    }
    if (name === '吞火') {
      this.foe.firekiss = Math.min(this.maxKiss, this.foe.firekiss + 1)
      this.foe.kissTurns.set(duration)
    } else this.apply(i, name, value, duration)
  }
  empowerNumby() {
    this.topazCharges = star(this.team[this.slots['1112']]) >= 6 ? 3 : 2
  }
  useNumby() {
    if (!this.topazCharges) return false
    this.topazCharges--
    return true
  }
  numbyAdvance(follow: boolean, normal: boolean, boosted = false) {
    if (!this.debt || this.duringNumby) return
    // 强化状态的普攻或战技若同时算追击，可分别获得两个 50% 提前。
    const count = Number(follow) + Number(normal && (boosted || this.topazCharges > 0))
    if (count) this.numbyGap = shift(this.numbyGap, 50 * count)
  }
  summonDone() {
    this.duringNumby = false
  }

  constructor(
    readonly cfg: Config,
    readonly team: Unit[],
    readonly sample: number,
  ) {
    this.stage = getStage(cfg.encounter?.challenge)
    if (this.asId) this.axiom = asAxiomEffects(this.asId, cfg.encounter?.challengeChoice)
    const king = kingStage(this.stage?.id)
    if (king)
      this.king = new KingRules(king, cfg.encounter?.challengeChoice as KingQuadrant | undefined)
    else if (this.stage?.peak)
      this.peak = new PeakRules(this.stage.peak, cfg.encounter?.challengeChoice)
    this.foes = (cfg.encounter?.waves?.[0] ?? cfg.encounter?.enemies)?.map(
      (v) => new UnitOnField(cfg, v, sample, this.nextInstance++),
    ) ?? [new UnitOnField(cfg)]
    this.groups()
    if (this.peak) for (const x of this.foes) this.peak.prepare(x)
    this.debtIndex = this.multiple ? -1 : 0
    this.slots = Object.fromEntries(team.map((u, i) => [u.id, i]))
    this.life = new Survival(team, cfg.seed, sample, outlook(cfg)?.survival)
    this.passives = new EnemyPassives(this)
    this.boss = new BossField(this)
    this.weather = new Turbulence(this)
    if (star(team[this.slots['1305']]) >= 1) this.ratioStacks = 4
  }
  get targetCount() {
    return this.multiple ? this.foes.length : (this.target.targets ?? 1)
  }
  get dealt() {
    if (this.detailed)
      return (
        this.parts.direct +
        this.parts.dot +
        this.parts.breakDamage +
        this.parts.follow +
        this.parts.chain +
        this.parts.turbulence
      )
    return this.multiple
      ? this.foes.reduce((n, x) => n + x.target.hp - x.hp, 0)
      : this.targetNumber * this.target.hp - this.hp
  }
  get canReplace() {
    return !this.multiple && this.targetNumber < this.targetCount
  }
  hasOwnDot(slot: number) {
    for (const dot of this.foe.dots.values()) if (dot.slot === slot) return true
    return this.gauge.detonate().ticks.some((x) => x.slot === slot)
  }
  // 同模板敌人按次序补位。队员和召唤物保留剩余路程，原敌方的状态不转移。
  replace() {
    if (this.hp > 0 || !this.canReplace) return false
    this.serial++
    this.hp = this.target.hp
    this.gauge = new Toughness(
      this.target.toughness,
      this.target.weaknesses,
      this.cfg.enemyLevel,
      this.target.hp,
    )
    this.foe.enteringDots = []
    this.foe.dots.clear()
    this.foe.firekiss = 0
    this.foe.counterMark = false
    this.foe.ratioCasts = 0
    for (const t of [
      this.foe.kissTurns,
      this.foe.windDown,
      this.foe.lukaDown,
      this.foe.ratioDown,
      this.foe.guiDown,
      this.foe.kafkaDown,
    ])
      t.set(0)
    return true
  }
  clearEffects() {
    this.foe.dots.clear()
    this.foe.firekiss = 0
    this.foe.ratioCasts = 0
    for (const t of [
      this.foe.slow,
      this.foe.defense,
      this.foe.kissTurns,
      this.foe.windDown,
      this.foe.lukaDown,
      this.foe.ratioDown,
      this.foe.guiDown,
      this.foe.kafkaDown,
    ])
      t.set(0)
    this.foe.gauge.implant('')
  }
  get done() {
    if (this.boss.partyGone()) return true
    const foes = this.foes
    for (let j = 0; j < foes.length; j++) if (foes[j].hp > 0) return false
    return true
  }
  get aliveRate() {
    return this.life.hp.every((x) => x > 0)
  }
  living(id: string) {
    const i = this.slots[id]
    return i !== undefined && this.life.alive(i)
  }
  get vulnerable() {
    return (
      this.foe.firekiss * this.ability('1210', 'talent', 3, 7) +
      (this.foe.lukaDown.turns ? this.ability('1111', 'ult', 2, 20) : 0) +
      (this.living('1006') && this.star('1006', 2) ? 20 : 0)
    )
  }
  get dotVulnerability() {
    return (
      (this.foe.windDown.turns ? this.ability('1108', 'ult', 1, 30) : 0) +
      (this.foe.kafkaDown.turns ? 30 : 0)
    )
  }
  statusChance(name: string) {
    const control = name === '冻结' || name === '禁锢' || name === '纠缠'
    if (this.target.enemyId === '8002050' && this.foe.rooted && control) return 0
    if (control && this.boss.control4()) return 0
    const own =
      name === '冻结' &&
      (this.target.autoId === '802202002' ||
        (this.stage?.calibrated && this.target.enemyId === '2004010'))
        ? 0
        : this.target.enemyId
          ? enemyStatusRes(this.target.enemyId, name)
          : 0
    // 兵锋仙客的实例面板已经包含控制抵抗，避免再次乘同型图鉴值。
    if (this.boss.siege && control && this.target.controlRes) return 1 - this.target.controlRes / 100
    const extra = control ? (this.target.controlRes ?? 0) : 0
    return (
      (1 - own / 100) *
      (1 - extra / 100) *
      (control ? 1 - (this.foe.profileBoss?.statusRes?.control ?? 0) / 100 : 1)
    )
  }
  breakChance(element: string) {
    return 1.5 * this.statusChance(breakStatus[element])
  }
  get resistance() {
    return Math.max(
      0,
      (this.target.effectRes ?? this.cfg.enemyRes) -
        this.weather.loss(3) -
        (this.foe.guiDown.turns ? 10 : 0) -
        (this.foe.ratioDown.turns ? 10 : 0),
    )
  }
  get statuses() {
    return (
      this.foe.dots.size +
      Number(this.foe.kissTurns.turns > 0) +
      Number(this.foe.windDown.turns > 0) +
      Number(this.foe.lukaDown.turns > 0) +
      Number(this.foe.ratioDown.turns > 0) +
      Number(this.foe.guiDown.turns > 0) +
      Number(this.foe.kafkaDown.turns > 0) +
      this.gauge.count
    )
  }
  get summonSpeed() {
    return 60 + 10 * (this.summonCount - 3)
  }
  get summonTime() {
    return Math.min(
      this.numbyTime,
      this.living('1204') && !this.disabled?.(this.slots['1204']) ? this.lordTime() : Infinity,
    )
  }
  step(dt: number) {
    if (this.debt && !this.disabled?.(this.slots['1112']))
      this.numbyGap = remaining(this.numbyGap, 80, dt)
    if (this.living('1204') && !this.disabled?.(this.slots['1204']))
      this.summonGap = remaining(this.summonGap, this.summonSpeed, dt)
  }
  summon() {
    if (this.numbyReady) {
      this.duringNumby = true
      this.numbyGap = 10000
      this.enqueue(
        '1112',
        this.topazCharges ? '账账 · 涨幅惊人' : '账账 · 独立行动',
        150,
        0,
        7,
        0,
        0,
        'summon',
      )
      return
    }
    const n = this.summonCount
    this.enqueue(
      '1204',
      '神君 · ' + n + ' 段',
      pct(this.team[this.slots['1204']], 'talent', 1) * n,
      0,
      n,
      0,
      n >= 6 ? 25 : 0,
      'summon',
    )
    this.summonGap = 10000
    this.summonCount = 3
  }
  get marked() {
    return this.foe.counterMark
  }
  has(name: string) {
    if (this.gauge.has(name) || this.hasControl(name)) return true
    for (const x of this.foe.dots.values()) {
      if (x.name === '奥迹' && ['风化', '裂伤', '触电', '灼烧'].includes(name)) return true
      if (x.name === '烬煨' && name === '灼烧') return true
      if (x.name === name || (name === '触电' && x.name === '游丝')) return true
    }
    return false
  }
  get activeDots() {
    return this.foe.dots.size + this.gauge.detonate().ticks.length
  }
  attackBonus(u: Unit) {
    return (
      (this.living('1005') && u.ehr + this.bonusEhr(this.slots[u.id]) >= 75 ? 100 : 0) +
      (this.living('1009') ? this.asta * this.ability('1009', 'talent', 0, 14) : 0)
    )
  }
  critBonus(i: number) {
    const id = this.team[i].id
    return id === '1305'
      ? this.ratioStacks * 2.5
      : id === '1003' && this.life.fraction(i) >= 0.8
        ? 15
        : 0
  }
  cdBonus(i: number) {
    return this.team[i].id === '1305' ? this.ratioStacks * 5 : 0
  }
  damageBonus(id: string, action: Action, debuffs: number) {
    if (id === '1013' && action === 'skill' && this.hp >= this.target.hp / 2) return 45
    if (id === '1003' && action === 'skill' && this.has('灼烧')) return 20
    if (id === '1210' && this.has('灼烧')) return 20
    if (id === '1305' && debuffs >= 3) return Math.min(5, debuffs) * 10
    return 0
  }
  snapshot(changes: Partial<Frame> = {}): Frame {
    return {
      ...(this.weather.enabled ? { cycle: this.weather.cycle } : {}),
      ...(this.foe.pool
        ? { phase: (this.foe.pool.controller.brain as BossBrain).phase }
        : this.foe.brain instanceof BossBrain
          ? { phase: this.foe.brain.phase }
          : {}),
      ...(this.observed ? { states: this.observed() } : {}),
      ...(this.life.hooks.absent
        ? {
            away: this.team.flatMap((_, i) =>
              this.life.alive(i) && this.life.hooks.absent?.(i) ? [i] : [],
            ),
          }
        : {}),
      ...(this.navigatorFrame ? { navigator: this.navigatorFrame() } : {}),
      ...(this.elationFrame ? { elation: this.elationFrame() } : {}),
      ...(this.life.hooks.sprites ? { memos: this.life.hooks.sprites.snapshot() } : {}),
      hp: [...this.life.hp],
      maxHP: [...this.life.max],
      ...(this.life.collectiveShield > 0 ? { collectiveShield: this.life.collectiveShield } : {}),
      shield: [...this.life.shield],
      ...(this.detailed ? { wave: this.wave, enemyId: this.target.enemyId } : {}),
      enemyHP: this.hp,
      targetNumber: this.targetNumber,
      toughness: this.gauge.value,
      breakDamage: 0,
      healing: 0,
      incoming: 0,
      absorbed: 0,
      ...changes,
      // 收尾时传入的旧帧保留主目标和本次伤害，但召唤物可能已经随首领退场。
      // 场上单位列表始终从当前实例重建，不能用旧帧中的残血和状态覆盖。
      ...(this.multiple ||
      this.detailed ||
      (this.effects && this.team.some((u) => u.c.release.startsWith('3.')))
        ? {
            enemies: this.foes.map((x, j) => ({
              number: j + 1,
              ...(x.twin ? { twin: x.twin, instance: x.instance } : {}),
              ...(x.target.enemyId === '5013030' || x.target.enemyId === '8013141'
                ? {
                    naturalWeaknesses: ['物理', '冰', '雷', '火', '量子', '虚数', '风'].filter((k) =>
                      x.gauge.natural(k),
                    ),
                  }
                : {}),
              ...(x.brain instanceof BossBrain
                ? { phase: x.brain.phase, phases: x.brain.maxPhase }
                : {}),
              ...(x.pool
                ? {
                    shared: x.pool.controller.target.enemyId,
                    phase: (x.pool.controller.brain as BossBrain).phase,
                    phases: (x.pool.controller.brain as BossBrain).maxPhase,
                  }
                : {}),
              ...(x.gauge.layerSize ? { layerSize: x.gauge.layerSize } : {}),
              ...(x.gauge.exo > 0 ? { exo: x.gauge.exo } : {}),
              ...(x.retired ? { retired: true } : {}),
              ...(x.barrier ? { barrier: x.barrier } : {}),
              ...(x.target.enemyId || this.effects
                ? {
                    ...(x.target.enemyId ? { enemyId: x.target.enemyId } : {}),
                    status: [
                      ...(this.effects?.(x.instance) ?? []),
                      ...(this.peak?.status(x) ?? []),
                      ...this.passives.status(j),
                      ...this.boss.status(j),
                      ...this.weather.status(j),
                      ...(x.rebirth ? ['复起'] : []),
                      ...(x.overdrive ? ['高温运转'] : []),
                      ...(x.brain?.charging ? ['蓄力'] : []),
                      ...(x.atkTimer.turns ? ['强化'] : []),
                      ...(x.spdTimer.turns ? ['加速'] : []),
                    ],
                  }
                : {}),
              hp: x.hp,
              maxHP: this.boss.max4(j) ?? x.target.hp,
              toughness: x.gauge.value,
              maxToughness: x.gauge.max,
              dots: x.dots.size,
              broken: x.gauge.broken,
            })),
          }
        : {}),
    }
  }
  private get lastRatingTarget() {
    return (
      this.hp > 0 && !this.moreWaves && !this.hasReserve && !this.canReplace && this.aliveCount === 1
    )
  }
  // 迷迷等按实伤派生的真伤不再乘守备、战甲、易伤等系数。仍走免疫、护盾与实扣入口。
  dealTrue(value: number, av: number, kind: Segment = 'direct') {
    if (this.passives.shielded()) value = 0
    if (this.boss.active) value = this.boss.receive(kind, value, true)
    return this.deal(kind, value, av, true, tag.trueDamage)
  }
  // 最近一次结算在剩余生命截断前的伤害。仅供逐段战报取值。
  beforeCap = 0
  // 末日储存伤害与固定损血已按最终数值给出。继续结算血量、击破和死亡，不能再次吃易伤。
  deal(
    source: Segment | 'physicalBreak' | 'breakBleed',
    value: number,
    av: number,
    fixedLoss = false,
    tags = 0,
  ) {
    // 保留物理击破来源供首领判定。结算和统计仍按击破伤害或持续伤害处理。
    const kind = source === 'physicalBreak' ? 'breakDamage' : source === 'breakBleed' ? 'dot' : source
    if (!fixedLoss && kind === 'dot' && this.fiction) value *= 1 + this.fiction.dotVulnerability() / 100
    if (!fixedLoss && this.peak) value = this.peak.damage(this, value, kind, av)
    if (!fixedLoss && this.king) {
      const target = { phase: this.bossPhase, instance: this.foe.instance }
      value *= this.king.armorMultiplier(target) * this.king.lateDamageMultiplier(av)
    }
    // 通用末日靶借用坚防守备的两档倍率，每次复韧重启窗口，不触发赛期奖励。
    if (this.stage?.calibrated && this.stage.mode === 'as') {
      if (!fixedLoss) value *= this.gauge.broken ? 2 : 0.5
    } else if (this.stage && (this.guardTarget || this.boss.siege?.sharesGuard(this.index))) {
      // 兵锋仙客的鹿群与两个输出端随本体持有守备。只由首领本体的破韧发放一次奖励。
      const source = this.foes[this.bossSlot]
      const phase = this.bossPhase
      if (phase !== this.guardPhase) {
        this.guardPhase = phase
        this.guardBroken = false
        this.guardMemory = 0
      }
      if (
        this.guardTarget &&
        source.gauge.broken &&
        (!this.guardBroken || this.boss.siege?.awaitingBreak)
      ) {
        this.guardBroken = true
        this.pendingGuard = true
        this.boss.siege?.breached(av)
        this.guardStored = this.guardMemory
        this.guardMemory = 0
      }
      if (!fixedLoss) value *= asGuardDamage(this.stage.id, source.gauge.broken, this.guardBroken)
    }
    if (!fixedLoss && kind !== 'dot' && this.passives.shielded()) value = 0
    if (!fixedLoss && this.boss.active) value = this.boss.receive(kind, value, false, source !== kind)
    const viaPart = this.foe.owner >= 0 ? this.boss.mirror3(Math.max(0, value), av) : undefined
    const custom = viaPart ?? this.boss.loss4(kind, Math.max(0, value))
    // 只有注册的评分靶享受锁血。伤害照常记入各类统计，生命门槛仍可正常跨越。
    const keepAlive = this.stage?.ratingTarget && this.lastRatingTarget
    const amount = custom ?? (keepAlive ? Math.max(0, value) : Math.min(this.hp, Math.max(0, value)))
    this.beforeCap = custom ?? Math.max(0, value)
    if (custom === undefined) {
      const hp = this.hp - amount
      // 旁路只观察速通。余血落入 (0, 1) 也已经与最低 1 点的评分靶不同，不能仅看击杀。
      if (hp < 1 && this.life.roleMeter?.ratingWindow && this.lastRatingTarget)
        this.life.roleMeter.ratingWindow.diverged = true
      this.hp = keepAlive ? Math.max(1, hp) : hp
    }
    if (kind !== 'chain' && kind !== 'turbulence') this.onDebt?.(amount)
    if (this.axiom && this.guardTarget && !this.guardBroken) {
      const scale =
        kind === 'dot' ? this.axiom.dotStored : kind === 'follow' ? this.axiom.followStored : 0
      if (scale) this.guardMemory += (amount * scale) / 100
      if (this.hp <= 0) this.guardMemory = 0
    }
    this.king?.recordDamage(this.target.enemyId, amount)
    this.foe.actual += amount
    this.fiction?.hit(this.index, this.hp, this.target.hp, value)
    if (this.hp <= 0 && !this.hasMoreBars()) this.foe.killAV ??= av
    if (this.hp <= 0 && this.foe.pool && !this.hasMoreBars()) {
      for (const other of this.foes) if (other.pool === this.foe.pool) other.killAV ??= av
    }
    if (kind === 'breakDamage' && this.gauge.broken) this.foe.breakAV ??= av
    this.parts[kind] += amount
    if (amount > 0) {
      if (kind === 'breakDamage') tags |= tag.break
      else if (kind === 'dot') tags |= tag.dot
      else if (kind === 'follow') tags |= tag.follow
      creditTags(this.damageTags, tags, amount)
    }
    if (this.hp === 0 && !this.hasNext && !this.foes.some((x) => x.rebirth) && this.clearAV === null)
      this.clearAV = av
    return amount
  }
  get kills() {
    return this.detailed
      ? this.priorKills + this.former.length + this.foes.length - this.aliveCount - this.withdrawn
      : this.multiple
        ? this.foes.length - this.aliveCount
        : this.targetNumber - Number(this.hp > 0)
  }
  result() {
    const defeat = this.boss.partyGone()
    const alive = this.life.anyAlive()
    const clearAV = alive && !defeat ? this.clearAV : null
    return {
      ...this.parts,
      damageTags: this.damageTags,
      ...bossState(this),
      ...(defeat && alive ? { mechanicLoss: true } : {}),
      stageScore: this.scoreAt(clearAV),
      ...(this.phaseLog.length ? { phases: this.phaseLog } : {}),
      ...(this.detailed ? { waves: [...this.archive, this.waveResult(this.clearAV)] } : {}),
      ...(this.multiple && !this.detailed
        ? {
            enemies: this.foes.map((x) => ({
              damage: x.target.hp - x.hp,
              turns: x.turns,
              killAV: x.killAV,
              breakAV: x.breakAV,
            })),
          }
        : {}),
      clearAV,
      breakAV: this.breakAV,
      alive: this.aliveRate,
      defeat,
      taken: this.life.taken,
      ...(this.life.survivalDebt ? { survivalDebt: { ...this.life.survivalDebt } } : {}),
      healed: this.life.healed,
      enemyTurns: this.enemyTurns,
      remainingHP: this.detailed
        ? this.foes.reduce(
            (v, x, j) =>
              x.owner >= 0 && this.boss.mirrorPart3(j)
                ? v
                : x.pool
                  ? this.foes.findIndex((y) => y.pool === x.pool) !== j
                    ? v
                    : v +
                      x.hp +
                      x.pool.controller.phaseHealth
                        .slice((x.pool.controller.brain as BossBrain).phase)
                        .reduce((s, a) => s + a, 0)
                  : v +
                    x.hp +
                    (this.passives.willRebirth(j)
                      ? (2 - this.passives.rebirthCount(j)) * x.target.hp
                      : 0) +
                    (x.target.enemyId === '8024010' &&
                    x.phaseHealth.length === 3 &&
                    (!x.twin || x.splitPending)
                      ? x.phaseHealth[2]
                      : 0) +
                    (x.brain instanceof BossBrain
                      ? x.phaseHealth.slice(x.brain.phase).reduce((s, a) => s + a, 0)
                      : 0),
            0,
          ) +
          this.reserveHealth +
          (this.cfg.encounter?.waves
            ?.slice(this.wave)
            .flat()
            .reduce((v, x) => v + totalHealth(x), 0) ?? 0)
        : this.multiple
          ? this.foes.reduce((n, v) => n + v.hp, 0)
          : this.hp + this.target.hp * (this.targetCount - this.targetNumber),
      kills: this.kills,
    }
  }
  enqueue(
    id: string,
    name: string,
    mult: number,
    energy: number,
    hits = 1,
    bonus = 0,
    cd = 0,
    kind?: 'skill' | 'summon',
  ) {
    if (this.living(id) && (!this.done || this.canReplace))
      this.queue.push({
        ...(this.multiple && kind !== 'summon' ? { targetIndex: this.index } : {}),
        slot: this.slots[id],
        mult,
        energy,
        hits,
        bonus,
        cd,
        name,
        asSkill: kind === 'skill',
        summoned: kind === 'summon',
      })
  }
  next() {
    const job = this.queue.shift()
    if (job && this.team[job.slot].id === '1003') {
      this.himekoQueued = false
      this.himeko = 0
    }
    return job
  }
  struck(target: number, shielded: boolean, all?: { target: number; shielded: boolean }[]) {
    const clara = this.team[this.slots['1107']]
    const teammateCounter =
      star(clara) >= 6 &&
      favorableProc(
        this.cfg,
        'claraCounter',
        0.5,
        roll(this.cfg.seed, this.sample, 1107, this.enemyTurns, 6100),
      )
    if (
      this.living('1107') &&
      !this.disabled?.(this.slots['1107']) &&
      (this.enhanced > 0 ||
        target === this.slots['1107'] ||
        all?.some((x) => x.target === this.slots['1107']) ||
        teammateCounter)
    ) {
      const powered = this.enhanced > 0
      if (powered) this.enhanced--
      this.foe.counterMark = true
      this.enqueue(
        '1107',
        powered ? '强化反击' : '反击',
        pct(clara, 'talent', 1) + (powered ? pct(clara, 'ult', 1) : 0),
        5,
        1,
        30,
      )
    }
    const marchStars = this.team[this.slots['1001']]?.eidolon ?? 0
    if (
      (shielded || all?.some((x) => x.shielded)) &&
      this.marchUses < (marchStars >= 4 ? 3 : 2) &&
      this.living('1001')
    ) {
      this.marchUses++
      this.enqueue('1001', '护盾反击', marchStars >= 5 ? 110 : 100, 10)
    }
  }
  start(i: number, turns: number) {
    const id = this.team[i].id
    if (id === '1001') this.marchUses = 0
    if (id === '1009') {
      if (turns > 0 && !this.preserve)
        this.asta = Math.max(0, this.asta - (this.star('1009', 6) ? 2 : 3))
      this.preserve = false
    }
    return this.life.start(i)
  }
  end(i: number) {
    if (this.team[i].id === '1005') this.kafkaUses = Math.min(2, this.kafkaUses + 1)
  }
  private apply(slot: number, name: string, mult: number, turns: number, limit = 1) {
    const key = slot + name
    const stacks = Math.min(limit, (this.foe.dots.get(key)?.stacks ?? 0) + 1)
    this.foe.dots.set(key, { slot, name, mult, turns, stacks, limit })
  }
  // 海瑟音一魂额外状态与原状态分别存在、衰减和触发，属性及引爆类型保持相同。
  echoDot(slot: number, name: string, mult: number) {
    const key = slot + '同调' + name
    this.foe.dots.set(key, { slot, name, key, mult, turns: 2, stacks: 1, limit: 1 })
  }
  equipmentDot(slot: number, name: '灼烧' | '游丝', mult: number, turns: number) {
    if (this.statusChance(name === '游丝' ? '触电' : name) <= 0) return
    this.foe.dots.set(slot + name, {
      slot,
      name,
      mult,
      turns,
      limit: 1,
      stacks: 1,
      defense: name === '灼烧',
    })
  }
  private success(i: number, chance: number, ordinal: number, key: number) {
    const u = this.team[i]
    return (
      roll(this.cfg.seed, this.sample, +u.id, ordinal, key + 10000 * this.index) <
      chance * (1 + (u.ehr + this.bonusEhr(i)) / 100) * (1 - this.resistance / 100)
    )
  }
  before(i: number, action: Action, ordinal: number, debuffs: number) {
    const id = this.team[i].id
    if (id === '1111' && action === 'ult' && this.success(i, 1, ordinal, 420)) this.foe.lukaDown.set(3)
    if (id === '1305' && action === 'skill') {
      this.ratioStacks = Math.min(star(this.team[i]) >= 1 ? 10 : 6, this.ratioStacks + debuffs)
      if (this.success(i, 1, ordinal, 421)) this.foe.ratioDown.set(2)
    }
  }
  // 直伤、破韧与附伤都结算后，再收集该次攻击产生的追击。计数在排队时扣除。
  after(
    i: number,
    action: Action,
    ordinal: number,
    hits: number,
    broke: boolean,
    crossed: boolean,
    otherDebuffs: number,
    secondary = false,
    lordBuff = false,
  ) {
    const u = this.team[i],
      id = u.id
    const skill = action === 'skill',
      ult = action === 'ult',
      basic = action === 'basic'
    const lands = (p: number, k = 350) => this.success(i, p, ordinal, k)
    if (!secondary && id === '1204')
      this.summonCount = Math.min(
        this.lordCap,
        this.summonCount + (skill ? (lordBuff ? 8 : 2) : ult ? (lordBuff ? 15 : 3) : 0),
      )
    if (id === '1107') {
      if (skill && star(u) < 1) this.foe.counterMark = false
      if (ult) this.enhanced = star(u) >= 6 ? 3 : 2
    }
    if (id === '1009' && ult && has(u, 2)) this.preserve = true
    if (!hits || (this.done && !this.canReplace)) return 0
    if (id === '1009') {
      this.asta = Math.min(5, this.asta + (this.gauge.weak('火') ? 2 : 1))
      if (basic && lands(0.8 * this.statusChance('灼烧'))) this.apply(i, '灼烧', 50, 3)
    }
    if (id === '1109' && !secondary) {
      const mult = pct(u, 'skill', 3),
        turns = star(u) >= 2 ? 3 : 2
      if (skill && lands(this.statusChance('灼烧'))) this.apply(i, '灼烧', mult, turns)
      // 天赋检查命中后的灼烧。旧灼烧、队友的灼烧或本次战技新施加的灼烧都可触发。
      if (has(u, 4) && this.has('灼烧')) {
        const seq = this.foes.flatMap((x, j) => (x.hp > 0 || j === this.index ? [j] : []))
        for (const j of seq) {
          if (Math.abs(seq.indexOf(j) - seq.indexOf(this.index)) !== 1) continue
          const x = this.foes[j]
          if (
            roll(this.cfg.seed, this.sample, +id, ordinal, 4800 + j) <
            (1 + (u.ehr + this.bonusEhr(i)) / 100) *
              (1 - (x.target.effectRes ?? this.cfg.enemyRes) / 100)
          )
            x.dots.set(i + '灼烧', { slot: i, name: '灼烧', mult, turns, limit: 1, stacks: 1 })
        }
      }
    }
    if (id === '1003' && lands(0.5 * this.statusChance('灼烧'))) this.apply(i, '灼烧', 30, 2)
    if (id === '1103') {
      if (skill && lands(this.statusChance('触电'))) this.apply(i, '触电', pct(u, 'skill', 4), 2)
      if (ult) {
        if (star(u) >= 4 && !this.has('触电') && lands(this.statusChance('触电'), 467))
          this.apply(i, '触电', pct(u, 'skill', 4), 2)
        for (const dot of this.foe.dots.values()) if (dot.name === '触电') dot.turns += 2
      }
    }
    if (id === '1108') {
      if (!skill) for (let k = 0; k < hits; k++) this.windSegment(i, ordinal, k)
      if (ult && lands(1)) this.foe.windDown.set(2)
    }
    if (id === '1210' && skill && has(u, 1) && lands(1, 355)) this.foe.guiDown.set(2)
    if (id === '1210' && (basic || skill) && lands((skill ? 1 : 0.8) * this.statusChance('灼烧')))
      this.apply(
        i,
        '灼烧',
        (has(u, 3) ? pct(u, 'skill', 3) : 218.2) + (has(u, 2) && this.has('灼烧') ? 40 : 0),
        2,
      )
    if (id === '1111' && skill && lands(this.statusChance('裂伤')))
      this.apply(i, '裂伤', pct(u, 'skill', 3), 3)
    if (id === '1005' && has(u, 1) && lands(1, 357)) this.foe.kafkaDown.set(2)
    if (id === '1005' && (ult || action === 'follow') && lands(this.statusChance('触电')))
      this.apply(i, '触电', pct(u, 'ult', 3) + (has(u, 6) ? 156 : 0), has(u, 6) ? 3 : 2)
    if (id === '1305' && ult) this.foe.ratioCasts = star(u) >= 6 ? 3 : 2
    if (
      id === '1305' &&
      skill &&
      favorableProc(
        this.cfg,
        'ratioFollow',
        0.4 + 0.2 * (this.statuses + otherDebuffs),
        roll(this.cfg.seed, this.sample, +id, ordinal, 601),
      )
    )
      this.enqueue('1305', '战技触发追击', pct(u, 'talent'), 5)
    if (id !== '1305' && this.foe.ratioCasts > 0) {
      this.foe.ratioCasts--
      this.enqueue('1305', '智者的短见', pct(this.team[this.slots['1305']], 'talent'), 5)
    }
    const ownFollow = id === '1003' && action === 'follow'
    if (broke) this.onShatter(id === '1003' && skill && star(u) >= 4 ? 1 : 0, ownFollow)
    else if (!ownFollow && this.living('1003')) this.releaseHimeko()
    if (crossed && !(this.multiple && id === '1013' && action === 'follow')) this.crossHalf()
    if (!secondary && id !== '1005' && this.kafkaUses > 0 && this.living('1005')) {
      this.kafkaUses--
      this.enqueue('1005', '队友攻击触发追击', this.ability('1005', 'talent', 0, 140), 10)
    }
    if (id === '1005') {
      if (ult) {
        if (!secondary) this.kafkaUses = Math.min(2, this.kafkaUses + 1)
        this.kafkaBoost = true
        return val(u, 'ult', 4)
      }
      if (skill && !secondary) return val(u, 'skill', 1)
      if (action === 'follow' && this.kafkaBoost) {
        this.kafkaBoost = false
        return 0.8
      }
    }
    if (id === '1210' && ult) return val(u, 'ult', 1)
    return 0
  }
  burnTrigger(tick: Tick) {
    if (
      tick.effect === '灼烧' &&
      this.living('1210') &&
      this.success(this.slots['1210'], 1, this.foe.fireOrdinal++, 925)
    ) {
      this.foe.firekiss = Math.min(this.maxKiss, this.foe.firekiss + 1)
      this.foe.kissTurns.set(3)
    }
  }

  ticks(
    calc: (u: number, ratio: number, limit: number, defense?: boolean, effect?: string) => number,
    scale = 1,
    fireOnly = false,
  ): Tick[] {
    const out: Tick[] = []
    for (const s of this.foe.dots.values()) {
      if (fireOnly && s.name !== '灼烧' && s.name !== '烬煨' && s.name !== '奥迹') continue
      const damage = calc(
        s.slot,
        s.mult * s.stacks,
        s.name === '裂伤' ? (this.team[s.slot].id === '1410' ? 0.2 : 0.24) * this.target.hp : Infinity,
        s.defense,
        s.name,
      )
      out.push({ slot: s.slot, damage: damage * scale, effect: s.name })
    }
    return out
  }

  beginEnemyTurn() {
    this.peak?.enterEnemy(this.foe)
    this.boss.turn3()
    this.foe.fragile.enter()
    this.weather.enter()
    this.passives.enter()
    this.foe.atkTimer.enter()
    this.foe.spdTimer.enter()
    this.foe.enteringDots = [...this.foe.dots.values()]
    for (const timer of [this.foe.kissTurns, this.foe.lukaDown, this.foe.windDown, this.foe.ratioDown])
      timer.enter()
  }
  endEnemyTurn() {
    this.peak?.leaveEnemy(this.foe)
    this.boss.end4()
    this.foe.fragile.leave()
    this.weather.leave()
    this.passives.leave()
    this.foe.atkTimer.leave()
    this.foe.spdTimer.leave()
    for (const timer of [this.foe.kissTurns, this.foe.lukaDown, this.foe.windDown, this.foe.ratioDown])
      timer.leave()
    if (!this.foe.kissTurns.turns) this.foe.firekiss = 0
    for (const dot of this.foe.enteringDots) {
      const key = dot.key ?? dot.slot + dot.name
      if (this.foe.dots.get(key) === dot && --dot.turns <= 0) this.foe.dots.delete(key)
    }
  }
}

export function totalHealth(x: EnemySpec) {
  const boss = x.enemyId ? bossCatalog[x.enemyId] : undefined
  if (boss) {
    const bars =
      x.phaseHP ?? boss.phaseHP.slice(0, x.phases ?? boss.phases).map((v) => Math.round(v * x.hp))
    return (
      bars.reduce((a, b) => a + b, 0) +
      (x.enemyId === '8024010' ? (bars[2] ?? 0) : 0) +
      (x.variant === 'deerRebirth' ? 2 * bars[0] : 0)
    )
  }
  return x.hp
}
