import { PeakTrain } from './enemyPeakAid'
import { FourthField } from './enemyField4'
import { fourthEnemy } from './enemy4'
import { ThirdField } from './enemyField3'
import { thirdEnemy } from './enemy3'
import type { Afflictions } from './afflictions'
import { enemyAccuracy } from './enemyCatalog'
import { SecondField, type Damage2 } from './enemyField2'
import { secondEnemy } from './enemy2'
import type { EncounterState, Segment, Frame, Action } from './encounter'
import { BossBrain, type BossMove } from './bossActions'
import { roll, shift } from './math'
import { Toughness } from './break'
import { cocoliaMove, cocoliaSpear, EngineWeaknesses } from './bossVariants'
import { ShadowField } from './bossAS'
import { Siege3023 } from './bossAS3023'
type Reaction = { j: number; instance: number; move: BossMove }
export type Hooks = {
  sp?: () => number
  tickDots4?: (j: number) => void
  barrier4?: (i: number, consume: boolean) => boolean
  punchTotal?: () => number
  punch?: (n: number) => void
  extraAha?: (n: number) => void
  readEnergy?: (i: number) => number
  restoreEnergy?: (i: number, n: number) => void
  pullCompanion?: (i: number) => void
  support?: (j: number, n: number, name: string, kind: 'ice' | 'true') => void
  shieldedLoss?: (i: number, raw: number, label: string) => void
  kingAid?: (j: number, hpFraction: number, toughness: number, hits: number, label: string) => void
  readyUlt?: (i: number) => void
  decay?: (i: number, n: number, name: string, nonlethal: boolean) => void
  energy?: (i: number, n: number) => void
  delay?: (i: number, pct: number) => void
  heroAttack?: (i: number, pct: number, turns: number) => void
  bossSpawn?: (id: string, owner: number) => number
  lose?: (i: number, raw: number, name: string) => void
  av: number
  afflictions: Afflictions
  heroHit: (i: number, raw: number, name: string, ignoreDefense?: boolean) => void
  advance: (i: number, pct: number) => void
  advanceAll?: (pct: number) => void
  heroBarrier: (i: number) => void
  heroBonus: (i: number, value: number, turns: number) => void
  note: (label: string, text: string) => void
  point: (n: number) => void
  cleanse: (j: number) => void
  clearControl?: (j: number) => void
  spawn: (id: string) => void
  collateral: (j: number, n: number, why: string, fixedLoss?: boolean, trueDamage?: boolean) => void
}
const trueSting = new Set(['8024010', '8024011'])
const swarm = new Set([...trueSting, '8022010', '8022020'])
const partIds = new Set(['8012140', '8013141', '8012142'])
const swords = new Set(['2002020', '2002021'])
const branches = new Set(['2022070', '2022080', '2022090', '2022100'])
const statues = new Set(['3021020', '3021030', '3021040'])

// 首领特殊状态跟随场上实例，不把同槽位的新阶段当成一波新敌人。
export class BossField {
  private readonly engineWeaknesses = new EngineWeaknesses()
  private readonly shadow?: ShadowField
  readonly siege?: Siege3023
  private reactions: Reaction[] = []
  private primary = new Map<number, number>()
  private offspring = new Set<number>()
  private kafkaTurn = new Map<number, number>()
  private handled = new Set<number>()
  private blasts: { targets: number[]; damage: number; toughness?: number }[] = []
  private exploding = false
  private medals = new Map<number, { expires: number; value: number }[]>()
  private blooming = new Set<number>()
  private dormant = new Map<number, number>()
  private ban = new Map<number, { effect: string; source: number }>()
  private three?: ThirdField
  private four?: FourthField
  private readonly train?: PeakTrain
  peakBroken() {
    this.train?.broken()
  }
  get fourthActive() {
    return !!this.four
  }
  sprite4 = false
  elation4 = false
  start4() {
    this.four?.begin()
  }
  punch4(n: number) {
    this.four?.punch(n)
  }
  syncKing(h: Hooks) {
    this.four?.syncKing(h)
  }
  kingShatter() {
    this.four?.kingShatter()
  }
  aha4(h: Hooks) {
    this.four?.aha(h)
  }
  keepPunch4() {
    return this.four?.keepPunch() ?? false
  }
  audience() {
    return this.four?.audience()
  }
  peakSideHero(i: number) {
    return this.four?.sideHero(i) ?? false
  }
  peakSideFoe(j = this.f.index) {
    return this.four?.sideFoe(j) ?? false
  }
  // 攻击结算一次，不能按伤害段或被命中人数重复充能。
  peakAttack(i: number) {
    if (this.f.peak?.choice === 95 && this.f.team[i]?.c.path === '欢愉') this.four?.week.chargeSword(2)
  }
  crit4(i: number) {
    return this.four?.crit(i) ?? 0
  }
  cd4(i: number) {
    return this.four?.cd(i) ?? 0
  }
  immuneElement4(type: string) {
    return this.four?.immuneElement(type) ?? false
  }
  res4(t: string) {
    return this.four?.res(t) ?? 0
  }
  pen4(i: number) {
    return this.four?.pen(i) ?? 0
  }
  atk4(i: number) {
    return (
      (this.four?.atk(i) ?? 0) +
      (this.three?.weekly.rain.attack ?? 0) +
      (this.train ? (this.f.team[i].baseAtk * this.train.attackPct) / 100 : 0)
    )
  }
  noUlt4(i: number) {
    return this.four?.noUlt(i) ?? false
  }
  skip4(i: number) {
    return this.four?.skip(i) ?? ''
  }
  away4(i: number) {
    return this.four?.away(i) ?? false
  }
  healCap4(i: number) {
    return this.four?.cap(i) ?? 0
  }
  max4(j: number) {
    return this.four?.max(j)
  }
  loss4(kind: Segment, n: number) {
    return this.four?.loss(kind, n)
  }
  control4() {
    return this.four?.control() ?? false
  }
  end4() {
    this.four?.end()
  }
  noDelay3() {
    return this.three?.noDelay() ?? false
  }
  memo3(joined: boolean) {
    this.three?.memorize(joined)
  }
  ko3(i: number) {
    this.three?.fallen(i)
    this.four?.fallen(i)
  }
  useUlt3(i: number) {
    this.three?.useUlt(i)
  }
  swarmTarget3() {
    return this.three?.avoidRival() ?? -1
  }
  eclipse3(i: number) {
    return this.three?.weekly.eclipse(i) ?? false
  }
  eclipsed3(i: number) {
    return this.three?.weekly.rain.isDark(i) ?? false
  }
  rainbowHP3(i: number) {
    return this.three?.weekly.rain.hpBonus(i) ?? 0
  }
  turn3() {
    this.siege?.enter()
    this.three?.natural()
    this.four?.natural()
  }
  spLoss3(): number {
    return this.three?.weekly.spLoss ?? 0
  }
  mirroredKill3(): number {
    return this.three?.weekly.takeKill() ?? -1
  }
  lockRelease3(i: number, energy: number, advance = 0) {
    this.three?.weekly.release(i, energy, advance)
  }
  mirror3(n: number, av: number) {
    return this.three?.weekly.mirror(n, av)
  }
  mirrorPart3(j: number) {
    return this.three?.weekly.isPart(j) ?? false
  }
  bonus3(i: number) {
    return (
      (this.three?.bonus(i) ?? 0) +
      (this.four?.bonus(i) ?? 0) +
      (this.shadow?.bonus() ?? 0) +
      (this.siege?.bonus(i) ?? 0)
    )
  }
  silverTaunt(i: number) {
    return this.shadow?.taunt(i) ?? -1
  }
  clearSilverTaunt(i: number) {
    return this.shadow?.clearTaunt(i) ?? false
  }
  regen3(i: number) {
    return (this.three?.glory(i) ?? 0) * 10
  }
  break3(i: number) {
    return this.three?.rival(i) ? 200 : 0
  }
  canCrit3(i: number) {
    return this.three?.canCrit(i) ?? true
  }
  actor3(i: number) {
    this.siege?.actor(i)
    if (this.three) this.three.actor = i
    if (this.four) this.four.actor = i
  }
  heroSpeed3(i: number) {
    return (
      (this.three?.heroSpeed(i) ?? 0) +
      (this.three?.weekly.rain.speed ?? 0) +
      (this.four?.heroSpeed(i) ?? 0)
    )
  }
  personalTaken3(i: number) {
    return (this.three?.taken(i) ?? 0) + (this.four?.taken(i) ?? 0)
  }
  lose3(i: number, n: number, kind: string) {
    this.three?.lose(i, n, kind)
  }
  heal3(i: number, n: number) {
    this.three?.heal(i, n)
  }
  finish3(j: number) {
    this.siege?.finish(j)
    this.three?.finish(j)
  }
  private two?: SecondField
  constructor(private f: EncounterState) {
    if (f.peak && f.foes.some((x) => x.target.enemyId === '3025010')) this.train = new PeakTrain(f)
    if (f.asId?.startsWith('as-3023-')) this.siege = new Siege3023(f)
    else if (f.asId) this.shadow = new ShadowField(f)
    for (let j = 0; j < f.foes.length; j++) this.configureChoir(j)
    const scene = f.cfg.encounter
    const use4 = (x: { enemyId?: string; pollution?: number }) =>
      fourthEnemy(x.enemyId ?? '') || !!x.pollution
    if (
      scene?.waves?.some((w) => w.some(use4)) ||
      scene?.enemies?.some(use4) ||
      f.foes.some((x) => use4(x.target))
    )
      this.four = new FourthField(f)
    if (
      !this.siege?.war &&
      (scene?.waves?.some((w) => w.some((x) => thirdEnemy(x.enemyId ?? ''))) ||
        scene?.enemies?.some((x) => thirdEnemy(x.enemyId ?? '')) ||
        f.foes.some((x) => thirdEnemy(x.target.enemyId ?? '')))
    )
      this.three = new ThirdField(f)
    if (
      scene?.waves?.some((w) => w.some((t) => secondEnemy(t.enemyId ?? ''))) ||
      scene?.enemies?.some((t) => secondEnemy(t.enemyId ?? ''))
    )
      this.two = new SecondField(f)
  }
  tryKingAid(h: Hooks) {
    const boss = this.f.foes[this.f.bossSlot]
    if (!this.f.king || !boss?.hp || this.f.bossPhase !== 3) return
    if (this.four?.timerLeft(boss, '超银河欢愉魔术秀') === 0) this.four.fire(h)
  }
  get timer(): number {
    if (this.train?.ready) return 0
    return Math.min(
      this.two?.timers.time ?? Infinity,
      this.three?.time ?? Infinity,
      this.four?.time ?? Infinity,
    )
  }
  step(delta: number) {
    this.siege?.step(delta)
    this.two?.timers.step(delta)
    this.three?.step(delta)
    this.four?.step(delta)
  }
  fire(h: Hooks): string {
    if (this.train?.ready) return this.train.fire(h)
    if (this.four && this.four.time < 1e-6) return this.four.fire(h)
    if (
      this.three &&
      this.three.time < Infinity &&
      this.three.time <= (this.two?.timers.time ?? Infinity)
    )
      return this.three.fire(h)
    return this.two?.timers.fire(h) ?? '独立行动取消'
  }
  resonance(j = this.f.index) {
    return this.two?.resonance(j) ?? false
  }
  configureChoir(j: number) {
    const x = this.f.foes[j]
    if (x.target.enemyId === '3022010') {
      x.gauge.extraDelay = 100
      return
    }
    if (x.target.enemyId !== '3025010' || x.gauge.layerSize) return
    const phase = (x.brain as BossBrain).phase
    x.gauge.extraDelay = 75
    x.gauge.setLayers(phase === 3 ? 9 : 3, (n) => {
      this.f.life.collectiveShield += 4 * x.target.rawDamage * n
    })
  }
  prepareBrain(j: number) {
    this.shadow?.setup(j)
    this.two?.prepare(j)
    this.three?.prepare(j)
    this.four?.prepare(j)
  }
  command(
    i: number,
    action: Action,
    targets: number[],
    spCost: number,
    h: Hooks,
    damage?: Damage2[],
    specialCost?: number,
  ) {
    if (this.train && action !== 'ult') this.train.useSkill()
    this.two?.command(i, action, targets, spCost, h, damage, specialCost)
    this.three?.command(i, action, targets, h, damage)
    this.four?.command(i, action, targets, h)
  }
  heroTurn(i: number, h: Hooks) {
    this.two?.heroTurn(i, h)
    this.three?.heroTurn(i, h)
    this.four?.heroTurn(i, h)
  }
  onHeroEnd(i: number, h: Hooks) {
    this.two?.onHeroEnd(i, h)
    this.three?.heroEnd(i, h)
    this.four?.heroEnd(i)
  }
  partyGone() {
    // 四代的离场检查已含生命归零，无须逐命中重复扫描全队。
    return !!(
      this.three?.weekly.lost ||
      this.two?.lostAll() ||
      (this.four ? this.four.lost() : !this.f.life.anyAlive())
    )
  }
  lostAll() {
    return !!(this.three?.weekly.lost || this.two?.lostAll() || this.four?.lost())
  }
  healPenalty() {
    return this.two?.healPenalty() ?? 0
  }
  defenseLoss(j = this.f.index) {
    return (this.two?.defenseLoss(j) ?? 0) + (this.three?.defenseLoss(j) ?? 0)
  }
  vulnerability(j = this.f.index) {
    return (
      (this.two?.vulnerable(j) ?? 0) +
      (this.three?.vulnerable(j) ?? 0) +
      (this.four?.vulnerable(j) ?? 0) +
      (this.shadow?.vulnerability(j) ?? 0) +
      (this.siege?.fatigue ?? 0)
    )
  }
  get active() {
    if (this.four) return true
    const foes = this.f.foes
    for (let i = 0; i < foes.length; i++) if (foes[i].profileBoss) return true
    return false
  }
  newWave() {
    this.two?.reset()
    this.three?.reset()
    if (this.four) {
      const next = new FourthField(this.f)
      next.inheritRewards(this.four)
      this.four = next
    }
    this.engineWeaknesses.reset()
    this.reactions = []
    this.ban.clear()
    this.primary.clear()
    this.offspring.clear()
    this.kafkaTurn.clear()
    this.handled.clear()
    this.blasts = []
    this.medals.clear()
    this.blooming.clear()
    this.dormant.clear()
  }
  pending() {
    const foes = this.f.foes
    for (let j = 0; j < foes.length; j++) {
      const x = foes[j]
      if (!x.retired && x.hp <= 0 && this.f.hasMoreBars(j)) return true
    }
    return false
  }
  private id(j = this.f.index) {
    return this.f.foes[j]?.target.enemyId ?? ''
  }
  private others(j: number, filter?: Set<string>) {
    const ids: number[] = []
    const foes = this.f.foes
    for (let i = 0; i < foes.length; i++) {
      if (i !== j && foes[i].hp > 0 && (!filter || filter.has(this.id(i)))) ids.push(i)
    }
    return ids
  }
  private hasAdds(j: number, filter: Set<string>) {
    const foes = this.f.foes,
      owner = foes[j].instance
    for (let k = 0; k < foes.length; k++)
      if (k !== j && foes[k].hp > 0 && foes[k].owner === owner && filter.has(this.id(k))) return true
    return false
  }
  linked(j: number) {
    return this.f.foes.findIndex((x) => x.instance === this.f.foes[j].owner && x.hp > 0)
  }
  immune(j: number) {
    const id = this.id(j)
    if (this.shadow?.immune(j)) return true
    if (this.three?.weekly.immune(j) || this.two?.immune(j) || this.four?.immune(j)) return true
    if (this.dormant.size && this.dormant.has(this.f.foes[j].instance)) return true
    if (id === '8015010') return this.hasAdds(j, partIds)
    if (id === '2024020') return this.others(j).some((k) => this.id(k) !== '2024020')
    return false
  }
  locked(j = this.f.index) {
    const x = this.f.foes[j],
      id = this.id(j)
    return (
      (id === '3025010' && x.shield.value > 0) ||
      !!this.shadow?.locked(j) ||
      !!this.siege?.locked(j) ||
      !!this.two?.locked(j) ||
      !!this.three?.locked(j) ||
      !!this.four?.locked(j) ||
      (id === '8012210' && !this.blooming.has(x.instance)) ||
      x.rooted ||
      !!x.profileBoss?.noToughness ||
      (id === '1004030' && !!this.others(j).length) ||
      (id === '2004020' && this.hasAdds(j, swords))
    )
  }
  speed(j = this.f.index) {
    const x = this.f.foes[j]
    return (
      x.extraSpeed +
      (this.two?.speed(j) ?? 0) +
      (this.three?.speedOf(j) ?? 0) +
      (this.four?.speedOf(j) ?? 0) +
      (this.id(j) === '2004020' && this.hasAdds(j, swords) ? 50 : 0)
    )
  }
  protectedBy(j: number) {
    return this.f.foes[j].shield.value
  }
  receive(kind: Segment, damage: number, trueDamage = false, physicalBreak = false) {
    const x = this.f.foe
    if (
      this.immune(this.f.index) ||
      (x.blockCurrent && kind !== 'dot' && kind !== 'chain' && kind !== 'turbulence')
    )
      return 0
    if (x.barrier > 0 && kind !== 'dot' && kind !== 'chain' && kind !== 'turbulence') {
      x.barrier--
      x.blockCurrent = true
      return 0
    }
    if (!trueDamage) {
      if (this.id() === '3025010' && x.shield.value > 0) damage *= 0.7
      if (this.two) damage = this.two.receive(kind, damage)
      if (this.three) damage = this.three.receive(kind, damage)
      if (this.four) damage = this.four.receive(kind, damage, physicalBreak)
      if (this.siege && kind !== 'chain') damage = this.siege.defense(this.f.index, damage)
      if (this.shadow && kind !== 'chain') damage = this.shadow.defense(this.f.index, damage)
      if (x.shell) damage *= 0.7
    }
    if (x.shield.value > 0) {
      const absorbed = Math.min(damage, x.shield.value)
      x.shield.value -= absorbed
      if (this.id() === '3025010' && x.shield.value === 0) x.power = 0
      return damage - absorbed
    }
    return damage
  }
  beginAttack() {
    this.sprite4 = false
    this.start4()
    this.two?.begin()
    for (const x of this.f.foes) x.blockCurrent = false
  }
  status(j: number) {
    const x = this.f.foes[j]
    if (!x.profileBoss && !x.barrier && !x.power && !x.shield.value && !this.four) return []
    const fissure = this.engineWeaknesses.status(x)
    return [
      ...(this.two?.status(j) ?? []),
      ...(this.train && this.id(j) === '3025010' ? [this.train.status] : []),
      ...(this.three?.status(j) ?? []),
      ...(this.four?.status(j) ?? []),
      ...(this.shadow?.status(j) ?? []),
      ...(this.siege?.status(j) ?? []),
      ...(this.siege?.fatigue ? ['末日易伤 +' + this.siege.fatigue + '%'] : []),
      ...(fissure ? [fissure] : []),
      ...(this.id(j) === '1005010' && x.target.cocoliaVariant === '1005012'
        ? ['历战余响 1005012']
        : []),
      ...(this.id(j) === '1005010' && x.brain instanceof BossBrain && x.brain.phase === 2
        ? [
            '创世者的决意 · 虚数' +
              (x.target.phase2Speed == null ? ' · 提速待核' : ' · 速度 ' + x.target.phase2Speed),
          ]
        : []),
      ...(x.target.autoId === '1002017' || x.target.autoId === '1002018'
        ? ['历战余响 ' + x.target.autoId]
        : []),
      ...(this.immune(j) ? ['本体免伤'] : this.locked(j) ? ['韧性保护'] : []),
      ...(x.shell ? ['虫甲'] : []),
      ...(x.rooted ? [this.id(j) === '8002050' ? '惊恐' : '蕉覆'] : []),
      ...(this.dormant.has(x.instance) ? ['休眠 ' + this.dormant.get(x.instance)] : []),
      ...(this.blooming.has(x.instance) ? ['绽放'] : []),
      ...(x.brain instanceof BossBrain && x.brain.empowered && statues.has(this.id(j))
        ? ['灵魂释放']
        : []),
      ...(x.fruit ? ['嘉实 × ' + x.fruit] : []),
      ...(x.barrier ? ['屏障 × ' + x.barrier] : []),
      ...(x.shield.value ? ['护盾 ' + Math.round(x.shield.value)] : []),
      ...(x.power
        ? [
            swarm.has(this.id(j))
              ? '传衍信息素 × ' + x.power / 8 + ' · 增伤 ' + x.power + '%'
              : '增伤 ' + x.power + '%',
          ]
        : []),
      ...(x.grip >= 0 ? ['拘束 ' + this.f.team[x.grip]?.c.name] : []),
    ]
  }
  resetBinds(instance: number) {
    for (const [i, x] of this.ban) if (x.source === instance) this.ban.delete(i)
  }
  restorePheromone(j: number) {
    this.f.foes[j].power = this.offspring.size * 8
  }
  dismiss(owner: number, preserveSwarm = false) {
    this.two?.releaseOwner(owner)
    this.resetBinds(owner)
    const original = this.f.foes.find((x) => x.instance === owner)
    const peer =
      original && original.pair >= 0
        ? this.f.foes.find((x) => x.pair === original.pair && x.instance !== owner && x.hp > 0)
        : undefined
    for (const [j, x] of this.f.foes.entries())
      if (x.owner === owner) {
        if (peer) {
          x.owner = peer.instance
          continue
        }
        this.resetBinds(x.instance)
        this.f.withdraw(j)
      }
    this.medals.delete(owner)
    const j = this.f.foes.findIndex((x) => x.instance === owner)
    if (
      !preserveSwarm &&
      !original?.splitPending &&
      j >= 0 &&
      trueSting.has(this.id(j)) &&
      !this.others(j, trueSting).length
    ) {
      this.offspring.clear()
      for (const k of this.others(j, swarm)) this.f.foes[k].power = 0
    }
  }
  private endBloom(j: number, broken: boolean) {
    const x = this.f.foes[j]
    if (!this.blooming.delete(x.instance)) return false
    x.lock = undefined
    if (x.brain instanceof BossBrain) x.brain.disarm()
    const owner = this.linked(j)
    if (broken && owner >= 0 && this.id(owner) === '8015020') {
      const boss = this.f.foes[owner]
      boss.gap = shift(boss.gap, -50)
      boss.fragile.set(1)
    }
    return true
  }
  dispel() {
    return this.endBloom(this.f.index, true) ? '绽放' : ''
  }
  sleep() {
    const f = this.f,
      x = f.foe,
      owner = this.linked(f.index)
    if (this.id() !== '8012210' || owner < 0 || this.id(owner) !== '8015020' || x.hp > 0) return false
    this.endBloom(f.index, true)
    this.dormant.set(x.instance, 2)
    x.hp = 1
    x.killAV = null
    x.killed = false
    f.clearAV = null
    return true
  }
  skipSleep(j: number) {
    const x = this.f.foes[j]
    const left = this.dormant.get(x.instance)
    if (!left) return false
    if (left > 1) this.dormant.set(x.instance, left - 1)
    else {
      this.dormant.delete(x.instance)
      x.hp = x.target.hp
      x.gauge = new Toughness(
        x.target.toughness,
        [...x.target.weaknesses],
        this.f.cfg.enemyLevel,
        x.target.hp,
        true,
      )
    }
    return true
  }
  interrupt() {
    this.two?.interrupt()
    this.three?.interrupt()
    const x = this.f.foe
    if (x.gauge.broken) this.endBloom(this.f.index, true)
    x.grip = -1
    this.resetBinds(x.instance)
  }
  blocked(i: number) {
    if (this.four?.blocked(i)) return true
    return (
      this.eclipsed3(i) ||
      !!this.three?.weekly.locked(i) ||
      !!this.two?.asleep(i) ||
      !!this.two?.spectating(i) ||
      this.ban.has(i)
    )
  }
  gripped(i: number) {
    if (this.away4(i)) return true
    return (
      this.eclipsed3(i) ||
      !!this.three?.weekly.locked(i) ||
      !!this.two?.asleep(i) ||
      !!this.two?.spectating(i) ||
      this.ban.get(i)?.effect === '拘束'
    )
  }
  actorState(i: number) {
    if (this.two?.asleep(i)) return ['梦死']
    if (this.two?.spectating(i)) return ['观局勿语']
    const state = this.ban.get(i)
    return [
      ...(state ? [state.effect] : []),
      ...(this.siege?.heroStatus(i) ?? []),
      ...(this.three?.heroStatus(i) ?? []),
      ...(this.four?.heroStatus(i) ?? []),
    ]
  }
  release(i: number) {
    if (this.ban.get(i)?.effect !== '支配') return false
    this.ban.delete(i)
    return true
  }
  recovered() {
    this.shadow?.recover()
    this.siege?.recover()
    this.two?.recover()
    this.three?.recover()
    if (this.id() === '3025010' && this.f.foe.brain instanceof BossBrain)
      this.f.foe.brain.second?.restart()
    this.engineWeaknesses.recovered(this.f.foe)
  }
  spawned(j: number) {
    this.shadow?.setup(j)
    if (!this.two && secondEnemy(this.id(j))) this.two = new SecondField(this.f)
    this.configureChoir(j)
    this.two?.spawned(j)
    this.siege?.spawned(j)
    if (!this.siege?.war && !this.three && thirdEnemy(this.id(j))) this.three = new ThirdField(this.f)
    this.three?.spawned(j)
    this.four?.spawned(j)
    const x = this.f.foes[j]
    if (x.owner >= 0) {
      const summoner = this.f.foes[this.linked(j)]
      this.engineWeaknesses.spawned(x, summoner)
      cocoliaSpear(x, summoner, this.f.cfg.enemyLevel)
    }
    if (partIds.has(this.id(j)) && x.owner >= 0) {
      const owner = this.f.foes[this.linked(j)]?.brain
      if (x.brain instanceof BossBrain && owner instanceof BossBrain) x.brain.inheritStage(owner.phase)
    }
    if (
      x.owner >= 0 &&
      swarm.has(this.id(j)) &&
      !this.offspring.has(x.instance) &&
      (trueSting.has(this.id(j)) || this.others(j, trueSting).length)
    ) {
      this.offspring.add(x.instance)
      for (const k of this.f.livingEnemies())
        if (swarm.has(this.id(k))) this.f.foes[k].power = this.offspring.size * 8
    }
    if (swords.has(this.id(j))) {
      const weak = ['雷', '风', '虚数'][
        Math.floor(3 * roll(this.f.cfg.seed, this.f.sample, 2004020, x.instance, 9094))
      ]
      x.gauge = new Toughness(x.target.toughness, [weak], this.f.cfg.enemyLevel, x.hp, true)
    }
  }
  queue(j: number, move: BossMove) {
    this.reactions.push({ j, move, instance: this.f.foes[j].instance })
  }
  next() {
    while (this.reactions.length) {
      const r = this.reactions.shift()!
      const x = this.f.foes[r.j]
      if (x?.instance === r.instance && x.hp > 0 && (!x.gauge.broken || r.move.kingRecoverBreak))
        return r
    }
  }
  dominatedHit(victim: number, h: Hooks) {
    const f = this.f
    if (!f.life.alive(victim) || !h.afflictions.hasShock(victim)) return
    for (const j of f.livingEnemies()) {
      const x = f.foes[j]
      if (this.id(j) !== '2004010' || x.gauge.broken || this.kafkaTurn.get(x.instance) === x.turns)
        continue
      this.kafkaTurn.set(x.instance, x.turns)
      this.queue(j, {
        name: '残酷',
        kind: 'single',
        mult: 1,
        energy: 10,
        element: '雷',
        target: victim,
      })
    }
  }
  before(m: BossMove, target: number, h: Hooks) {
    const f = this.f,
      x = f.foe
    if (this.id() === '1005010' && !f.asId) cocoliaMove(x, m)
    this.siege?.before(m, h)
    this.shadow?.before(m, h)
    this.primary.set(x.instance, target)
    if (this.id() === '3025010') {
      this.configureChoir(f.index)
      if (m.name === '翩翩起舞的' || m.name === '暴风骤雨的') {
        const singers = f.foes.filter(
          (t) =>
            t.owner === x.instance && t.target.enemyId === '3022010' && t.hp > 0 && !t.gauge.broken,
        )
        if (m.name === '翩翩起舞的') {
          m.hits = Math.max(1, 2 * singers.length)
          m.mult = 2.4 * singers.length
        }
        if (m.name === '暴风骤雨的' && m.kind === 'single') m.mult = 2.75 + 0.75 * singers.length
      }
    }
    this.two?.before(m, target, h)
    this.three?.before(m, target, h)
    this.four?.before(m, target, h)
    if (this.id() === '8013141' && ['虚明裂变', '灾厄侵袭', '引擎升变'].includes(m.name)) {
      for (const k of this.others(f.index, partIds)) {
        const hand = f.foes[k]
        if (hand.owner !== x.owner) continue
        if (m.name === '虚明裂变' && this.id(k) !== '8012140') continue
        if (m.name === '灾厄侵袭' && this.id(k) !== '8012142') continue
        hand.gauge.value = hand.gauge.max
        if (hand.brain instanceof BossBrain) hand.brain.empower()
        h.note('引擎增幅', hand.profile?.name + ' 恢复韧性，下一动强化')
      }
    }
    if (trueSting.has(this.id()) && m.name === '虫群突袭') {
      for (const k of f.livingEnemies()) {
        if (!swarm.has(this.id(k))) continue
        f.foes[k].gauge.clearControlAndBreak()
        h.clearControl?.(k)
      }
      h.note('虫群突袭', '真蛰虫群解除控制，已击破个体恢复韧性')
    }
    if (x.shell && m.special !== 'split') x.shell = false
    if (this.id() === '8015020' && m.special === 'bloom') {
      const choices = this.others(f.index).filter(
        (k) =>
          this.id(k) === '8012210' &&
          f.foes[k].owner === x.instance &&
          !this.dormant.has(f.foes[k].instance) &&
          !f.foes[k].gauge.broken &&
          !this.blooming.has(f.foes[k].instance),
      )
      for (const j of choices.slice(
        0,
        x.brain instanceof BossBrain && x.brain.phase === 3 ? choices.length : 1,
      )) {
        const flower = f.foes[j]
        this.blooming.add(flower.instance)
        flower.lock = target
        if (flower.brain instanceof BossBrain) flower.brain.empower()
        h.note('绽放', '破灭玄莲解除韧性保护，锁定 ' + f.team[target].c.name)
      }
    }
    if (this.id() === '8012210' && m.name === '破灭' && this.endBloom(f.index, false)) {
      h.heroHit(target, f.life.max[target] * 0.59, m.name, true)
    }
    const medals = this.medals.get(x.instance)
    if (medals) {
      const live = medals.filter((layer) => layer.expires >= x.turns)
      this.medals.set(x.instance, live)
      x.power = live.reduce((n, t) => n + t.value, 0)
    }
    if (m.special === 'grip') {
      this.ban.set(target, { effect: '拘束', source: x.instance })
      x.grip = target
      h.note('机械臂拘束', f.team[target].c.name)
    }
    if (m.special === 'dominate') {
      const i = target
      const chance = 1.2 * (1 + enemyAccuracy('2004010', f.cfg.enemyLevel) / 100)
      if (
        !this.gripped(i) &&
        h.afflictions.acceptDomination(i, chance, 500000 + x.instance * 1000 + x.action)
      ) {
        this.ban.set(i, { effect: '支配', source: x.instance })
        h.note('言灵', f.team[i].c.name + ' 受支配')
        h.advance(i, 100)
      } else h.note('言灵', f.team[i].c.name + ' 未被支配')
    }
    if (m.name === '失能电场' && x.grip >= 0 && f.life.alive(x.grip)) {
      h.heroHit(x.grip, f.life.max[x.grip] * 0.5, m.name)
    }
    if (m.special === 'detonate') {
      x.grip = -1
      this.resetBinds(x.instance)
    }
  }
  after(m: BossMove, h: Hooks, frame?: Partial<Frame>) {
    const f = this.f,
      x = f.foe,
      j = f.index
    if (x.target.enemyId === '3025010') {
      if (m.name === '渐宽广') x.power = 75
      if (
        m.name === '渐强' ||
        m.name === '翩翩起舞的' ||
        (m.name === '暴风骤雨的' && m.kind === 'single')
      ) {
        for (const t of f.foes)
          if (t.owner === x.instance && t.target.enemyId === '3022010' && t.hp > 0)
            t.gauge.value = t.gauge.max
      }
    }
    this.two?.after(m, this.primary.get(x.instance) ?? 0, h, frame)
    this.three?.after(m, this.primary.get(x.instance) ?? 0, h, frame)
    this.four?.after(m, this.primary.get(x.instance) ?? 0, h, frame)
    const scope = (s: string) =>
      s === 'team'
        ? f.livingEnemies()
        : s === 'other'
          ? this.others(j)
          : s === 'owner'
            ? [this.linked(j)].filter((k) => k >= 0)
            : [j]
    if (m.barrier) for (const k of scope(m.barrier.scope)) f.foes[k].barrier = m.barrier.count
    if (m.shield) {
      const shield = { value: (x.target.hp * m.shield.hpPct) / 100 }
      for (const k of scope(m.shield.scope)) f.foes[k].shield = m.shield.shared ? shield : { ...shield }
    }
    this.siege?.after(m, h, frame)
    this.shadow?.after(m, h, this.primary.get(x.instance))
    if (m.teamHealPct)
      for (const t of f.foes)
        if (t.hp > 0) t.hp = Math.min(t.target.hp, t.hp + (x.target.hp * m.teamHealPct) / 100)
    if (m.ownerBuff) {
      const k = this.linked(j)
      if (k >= 0) {
        const owner = f.foes[k]
        const list = this.medals.get(owner.instance) ?? []
        list.push({ value: m.ownerBuff.value, expires: owner.turns + m.ownerBuff.turns })
        this.medals.set(owner.instance, list)
        owner.power += m.ownerBuff.value
      }
    }
    if (m.special === 'redeploy') {
      const allies = this.others(j)
      const k = allies.sort((a, b) => f.foes[b].target.rawDamage - f.foes[a].target.rawDamage)[0]
      if (k != null) {
        h.cleanse(k)
        f.foes[k].gap = 0
        h.note('再部署', '敌方 ' + (k + 1) + ' 号立即行动')
      }
    }
    if (this.id() === '2024020' && m.name === '棋快一着') {
      for (const k of this.others(j)) if (this.id(k) !== '2024020') f.foes[k].gap = 0
    }
    if (m.special === 'shielded') x.rooted = true
    if (m.special === 'split') x.shell = true
    if (m.special === 'fruit') {
      x.fruit++
      const owner = this.linked(j)
      const buds = this.others(owner, branches).filter((k) => f.foes[k].owner === x.owner)
      if (owner >= 0 && buds.reduce((n, k) => n + f.foes[k].fruit, 0) >= 2) {
        const b = f.foes[owner].brain
        if (b instanceof BossBrain) {
          this.queue(owner, b.deerStrike(buds.length))
          for (const k of buds) f.foes[k].fruit = 0
        }
      }
    }
    if (m.name.includes('斑龙触') && !this.siege?.wood) {
      x.rooted = false
      for (const k of this.others(j, branches)) if (f.foes[k].owner === x.instance) f.withdraw(k)
    }
    if (m.special === 'soul') {
      const actors = this.others(j, statues).filter((k) => f.foes[k].owner === x.instance)
      const count = x.brain instanceof BossBrain && x.brain.phase > 1 ? actors.length : 1
      for (const i of actors.slice(0, count)) {
        const b = f.foes[i].brain
        if (b instanceof BossBrain) b.empower()
      }
    }
    if (this.id(j) === '8012200' && m.name === '锁元') h.point(-1)
    if (this.id(j) === '8002050') {
      if (m.name === '跑…跑啊') x.rooted = true
      if (m.name === '呼…逃走了') {
        f.withdraw(j)
        f.settleClear(h.av)
        h.note('扑满逃跑', '从战场移除，不触发击杀效果')
      }
    }
    if (!frame?.victims) return
    for (const hit of frame.victims) {
      if (!f.life.alive(hit.target)) continue
      if (this.id(j) !== '2004010') {
        if (hit.target === this.primary.get(x.instance)) this.dominatedHit(hit.target, h)
        if (m.name === '战争兵器') {
          const wind = h.afflictions.periodicDamage(hit.target, 'wind')
          if (wind > 0) h.heroHit(hit.target, wind, '战争兵器 · 风化')
        }
      } else if (m.name === '缄默厉声嘲笑') {
        const shock = h.afflictions.shock(hit.target)
        if (shock > 0) h.heroHit(hit.target, shock, '颤慄')
      }
    }
  }
  struck(i: number, h: Hooks) {
    this.siege?.struck(i, h)
    this.shadow?.finishHit(h)
    this.two?.struck(i, h)
    this.three?.struck(i, h)
    this.four?.struck(i, h)
    const x = this.f.foe
    if (x.hp <= 0) return
    if (this.id() === '1012040' && x.grip >= 0 && x.hp <= x.target.hp * 0.5) {
      x.grip = -1
      this.resetBinds(x.instance)
      h.note('机械臂拘束解除', '机械臂生命降至半数，阈值待核')
    }
    if (x.gauge.broken) {
      this.endBloom(this.f.index, true)
      if (swords.has(this.id())) {
        h.collateral(this.f.index, x.hp, '阵眼击破')
        return
      }
      if (x.shell) {
        x.shell = false
        for (const j of this.others(this.f.index)) {
          const t = this.f.foes[j]
          t.gauge.value = Math.max(0, t.gauge.value - x.gauge.max)
          t.fragile.set(3)
        }
      }
    } else if (x.shell)
      h.spawn(x.brain instanceof BossBrain && x.brain.phase > 1 ? '8022020' : '8022030')
  }
  defeated(j: number, h: Hooks, killer?: number, action?: Action | 'dot' | 'bonus' | 'chain') {
    const x = this.f.foes[j]
    if (this.handled.has(x.instance) || x.retired) return
    this.handled.add(x.instance)
    this.siege?.defeated(j, h, killer)
    this.shadow?.defeated(j, h, killer)
    this.two?.defeated(j, h, action)
    this.three?.defeated(j, h, killer)
    this.four?.defeated(j, h, killer)
    if (this.id(j) !== '2024020')
      for (const k of this.others(j)) {
        if (this.id(k) !== '2024020') continue
        const ally = this.f.foes[k]
        const n = Math.max(0, Math.min(ally.hp - 1, ally.target.hp * 0.1))
        ally.hp -= n
        h.note('分灵', '浮烟失去 ' + Math.round(n) + ' 点生命')
      }
    this.resetBinds(x.instance)
    this.endBloom(j, true)
    if (x.profileBoss?.boss) this.dismiss(x.instance)
    if (trueSting.has(this.id(j)) && !x.splitPending && !this.others(j, trueSting).length) {
      this.offspring.clear()
      for (const k of this.others(j, swarm)) this.f.foes[k].power = 0
    }
    if (this.id(j) === '8012200') h.point(3)
    if (statues.has(this.id(j))) {
      const enhanced = x.brain instanceof BossBrain && x.brain.empowered
      const valid =
        killer != null && killer >= 0 && killer < this.f.team.length && this.f.life.alive(killer)
      if (this.id(j) === '3021040') {
        if (this.f.asId) {
          this.f.team.forEach((_, i) => this.f.life.grantSilverShield(i))
          h.note('飞速欲念摹本', '我方全体叠加生命上限 10% 的护盾')
        } else if (enhanced)
          this.f.team.forEach((_, i) => {
            if (this.f.life.alive(i)) h.heroBarrier(i)
          })
        else if (valid) h.heroBarrier(killer!)
      } else if (this.id(j) === '3021020') {
        if (valid && !this.f.asId) h.heroBonus(killer!, enhanced ? 40 : 20, 3)
      } else {
        this.blasts.push({
          targets: this.others(j).map((k) => this.f.foes[k].instance),
          damage: x.target.hp * (this.f.asId ? (enhanced ? 0.4 : 0.2) : enhanced ? 0.8 : 0.6),
          ...(this.f.asId ? { toughness: enhanced ? 20 : 10 } : {}),
        })
        if (!this.exploding) {
          this.exploding = true
          try {
            while (this.blasts.length) {
              const b = this.blasts.shift()!
              for (const id of b.targets) {
                const k = this.f.foes.findIndex((t) => t.instance === id && t.hp > 0)
                if (k < 0) continue
                const foe = this.f.foes[k]
                if (b.toughness && !this.locked(k) && foe.gauge.weak('物理') && !foe.gauge.broken) {
                  foe.gauge.value = Math.max(0, foe.gauge.value - b.toughness)
                  if (foe.gauge.broken) {
                    foe.breakAV ??= h.av
                    foe.gap = shift(foe.gap, -25)
                    foe.brain?.interrupt()
                  }
                }
                h.collateral(k, b.damage, '已死命运风情')
              }
            }
          } finally {
            this.exploding = false
          }
        }
      }
    }
    const owner = this.linked(j)
    if (owner < 0) return
    if (swords.has(this.id(j)) && !this.hasAdds(owner, swords)) {
      const t = this.f.foes[owner]
      h.collateral(owner, Math.max(0, Math.min(t.hp - 1, t.target.hp * 0.1)), '剑阵解除')
    }
  }
}
