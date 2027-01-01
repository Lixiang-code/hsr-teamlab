// 这里只结算动态部分。常驻面板、主引擎已有的拉条、回能与队伍光环不再重复加入。
import type { Unit } from './model'
import type { Action, EncounterState } from './encounter'
import { roll } from './math'
import { TurnCounter } from './turns'

import { ItemRuntime, hasNewItems } from './itemRuntime'
import { itemNotes } from './itemData'
import { PlanarcadiaGear, requiresPlanarcadia, noElation } from './planarcadiaGear'
import { planarcadiaNotes } from './planarcadiaItems'
import { amphoreusNotes } from './amphoreusItems'
import { AmphoreusGear, requiresAmphoreus, emptyMemoStats, type MemoStats } from './amphoreusGear'

export type LoadoutHooks = {
  punchline?: () => number
  addPunchline?: (n: number) => void
  punchAward?: (i: number) => number
  gearHeal?: (i: number, n: number) => void
  memoActive?: (i: number) => boolean
  memoCount?: () => number
  memoAdvance?: (i: number, pct: number) => void
  memoSpeed?: (i: number) => number
  memoHP?: (i: number) => number
  memoFraction?: (i: number) => number
  memoLose?: (i: number, n: number) => number
  memoRestore?: (i: number, n: number, source: number) => void
  memoShield?: (i: number) => number
  shieldFrom?: (source: number, target: number) => boolean
  memoShieldFrom?: (source: number, target: number) => boolean
  maxSP?: () => number
  weakCount?: () => number
  ownWeakness?: (i: number) => boolean
  ownDebuffs?: (i: number) => number
  opener?: () => number
  advance?: (i: number, pct: number) => void
  slowed?: () => boolean
  defDown?: () => boolean
  defense?: (i: number) => number
  summon?: (i: number) => boolean
  debuff?: (i: number) => void
  fight: EncounterState | null
  charge: (i: number, n: number) => void
  energy: (i: number) => number
  regenerate: (i: number) => number
  skillPoint: (n: number) => void
  note?: (name: string, text: string) => void
  speed?: (i: number) => number
  atk?: (i: number) => number
  enemyRes?: () => number
  breakEffect?: (i: number) => number
}
type Offense = { atkPct: number; crit: number; cd: number; bonus: number; ignore: number }
type Act = Action | 'dot'
const noHit = { bonus: 0, atkPct: 0, crit: 0, shred: 0 }
const noItemHit = { ...noHit, cd: 0, vulnerability: 0, breakBonus: 0 }
const noExtra = { atkPct: 0, defPct: 0, name: '' }
const labels = {
  hunter: '猎人暴伤',
  band: '乐队攻击',
  longevous: '莳者暴击',
  duke: '大公攻击',
  insight: '睿见攻击',
  spring: '春水失效',
  night: '银河铁道之夜',
  burn: '无可取代的东西',
  coffin: '棺的回响',
  destiny: '她已闭上双眼',
  sleep: '如泥酣眠',
  fright: '惊魂夜',
  mirror: '镜中故我',
  baptism: '纯粹思维的洗礼',
  aeon: '记一位星神的陨落',
  lone: '孤独的疗愈',
  arrow: '离弦攻击',
  adversarial: '相抗速度',
  blue: '在蓝天下暴击',
  repose: '天才们的休憩暴伤',
  cruise: '星海巡航攻击',
}
type Buff = keyof typeof labels
const emptyBuffs = Object.fromEntries(Object.keys(labels).map((k) => [k, 0])) as Record<Buff, number>
const dynamicHits = new Set(['21010', '23012', '20009', '21006', '21012', '21015'])
function player(u: Unit) {
  return {
    set: u.mode === 'gear' && u.set1 === u.set2 ? u.set1 : '',
    planar: u.mode === 'gear' ? u.planar : '',
    // 保留授予顺序，保证同回合多个到期事件的日志顺序不变。面板直接读取当前数值。
    expirations: new Map<Buff, number>(),
    values: { ...emptyBuffs },
    dynamicHits: dynamicHits.has(u.passive),
    completed: 0,
    ordinal: 0,
    original: undefined as Action | undefined,
    lastEnergy: -1,
    lastRestore: -1,
    lastEcho: -1,
    heal: 0,
    boxer: 0,
    breakfast: 0,
    moles: 0,
    sword: 0,
    aeon: 0,
    blade: 0,
    nextSleep: 0,
    hidden: false,
    fire: false,
    abyss: false,
    dawn: false,
    // 段内增量以下列动作开始时的快照为基准。
    swordStart: 0,
    swordIndex: -1,
    sleepGained: 0,
    brokenGained: 0,
    broke: false,
    enemyStart: 1,
  }
}
type MemberState = ReturnType<typeof player>
type HitSummary = { targets?: number; hits: number; crits: number; broke: boolean }

function opponentState() {
  return {
    trap: new TurnCounter(),
    trapStart: 0,
    code: new TurnCounter(),
    armorDown: 0,
    exposed: 0,
    tame: 0,
    lastTame: 0,
    targetKilled: false,
  }
}
export class Loadout {
  private readonly opponentStates = [opponentState()]
  private get foe() {
    return (this.opponentStates[this.fight?.index ?? 0] ??= opponentState())
  }
  private readonly items?: ItemRuntime
  private readonly third?: AmphoreusGear
  private readonly fourth?: PlanarcadiaGear
  private readonly gemSource: number
  private readonly streamSources: number[]
  private readonly streamLimit: number
  private readonly players: MemberState[]
  private readonly active: boolean
  private readonly pela: number
  private readonly fight: EncounterState | null

  private cloud: { slot: number; choice: number } | null = null
  private turn = 0
  private actor = -1
  private opened = false

  constructor(
    private readonly team: Unit[],
    private readonly seed: number,
    private readonly sample: number,
    private readonly hooks: LoadoutHooks,
  ) {
    this.fight = hooks.fight
    this.gemSource = team.findIndex((u) => u.id === '1508')
    this.streamSources = team.flatMap((u, i) => (u.passive === '23053' ? [i] : []))
    this.streamLimit = this.streamSources.length
      ? Math.min(3, team.filter((u) => u.c.path === '欢愉').length)
      : 0
    this.pela = team.findIndex((u) => u.id === '1106')
    this.active = team.some((u) => u.mode === 'gear')
    this.players = this.active ? team.map(player) : []
    if (this.active && team.some(requiresPlanarcadia)) this.fourth = new PlanarcadiaGear(team, hooks)
    if (this.active && (team.some(requiresAmphoreus) || team.some((u) => u.c.path === '记忆')))
      this.third = new AmphoreusGear(team, seed, sample, hooks, (i) => team[i].ehr + this.gearEhr(i))
    if (this.active && team.some(hasNewItems))
      this.items = new ItemRuntime(team, seed, sample, hooks, (i) => team[i].ehr + this.gearEhr(i))
  }

  private alive(i: number) {
    return !this.fight || this.fight.life.alive(i)
  }
  private hp(i: number) {
    return this.fight?.life.fraction(i) ?? 1
  }
  private enemyHP() {
    return this.fight ? this.fight.hp / this.fight.target.hp : 1
  }
  private grant(i: number, key: Buff, turns: number, value: number) {
    const s = this.players[i]
    s.expirations.set(key, s.completed + turns + Number(i === this.actor))
    s.values[key] = value
    this.hooks.note?.(
      '装备增益',
      this.team[i].c.name +
        ' · ' +
        labels[key] +
        ' ' +
        Number(value.toFixed(3)) +
        '，持续 ' +
        turns +
        ' 回合',
    )
  }
  private group(key: Buff, turns: number, value: number) {
    for (let i = 0; i < this.team.length; i++) if (this.alive(i)) this.grant(i, key, turns, value)
  }
  private random(i: number, ordinal: number, key: number) {
    return roll(this.seed, this.sample, +this.team[i].id, ordinal, 3000 + key)
  }
  private applied(i: number, base: number, key: number, action?: Action) {
    const probability =
      base *
      (1 + (this.team[i].ehr + this.gearEhr(i, action)) / 100) *
      (1 - (this.fight?.resistance ?? this.hooks.enemyRes?.() ?? 0) / 100)
    return this.random(i, this.players[i].ordinal, key + 10000 * (this.fight?.index ?? 0)) < probability
  }
  private rollCloud(i: number) {
    const previous = this.cloud?.choice ?? -1
    const draw = this.random(i, this.players[i].completed + 1 + Number(this.actor === i), 1)
    const choice = previous < 0 ? Math.floor(draw * 3) : (previous + 1 + Math.floor(draw * 2)) % 3
    this.cloud = { slot: i, choice }
    this.hooks.note?.('镂月裁云之意', '本次全队提高' + ['攻击力', '暴击伤害', '能量恢复效率'][choice])
  }
  private cloudBonus(key: number) {
    const cloud = this.cloud
    if (!cloud || cloud.choice !== key || !this.alive(cloud.slot)) return 0
    return [10, 12, 6][key] * (1 + (this.team[cloud.slot].rank - 1) / 4)
  }
  private attackEnergy(i: number) {
    const s = this.players[i]
    if (s.lastEnergy === this.turn || !this.alive(i)) return
    s.lastEnergy = this.turn
    this.hooks.charge(i, ((3 + this.team[i].rank) * this.hooks.regenerate(i)) / 100)
    this.hooks.note?.(
      '光锥回能',
      this.team[i].c.name + ' · 当前能量 ' + Number(this.hooks.energy(i).toFixed(3)),
    )
  }

  // 静态上限已由 pointLimit 加入。动态阶段只抵扣实际消失的光环，不调用 maxSP 钩子。
  spLoss4() {
    if (!this.fight) return 0
    const gems = this.gemSource >= 0 && !this.alive(this.gemSource) ? 2 : 0
    const stream =
      this.streamLimit && !this.streamSources.some((i) => this.alive(i)) ? this.streamLimit : 0
    return gems + stream
  }
  aha(active: boolean) {
    this.fourth?.aha(active)
  }
  gainPunch(n: number) {
    this.fourth?.gainPunch(n)
  }
  elationStats(i: number) {
    return this.fourth?.elationStats(i) ?? noElation
  }
  elationGate(i: number, total: number) {
    this.fourth?.gate(i, total)
  }
  elationSkill(i: number, key: string, allAllies = false) {
    this.fourth?.elationSkill(i, key, allAllies)
  }
  endElationSkill(i: number) {
    this.fourth?.endElationSkill(i)
  }
  navigatorTechnique(i: number) {
    this.fourth?.stackNavigator(i)
  }
  assistSkill(i: number) {
    this.fourth?.assistSkill(i)
  }
  endAssistSkill(i: number) {
    this.fourth?.endAssistSkill(i)
  }
  defenseDown(i: number) {
    this.fourth?.defenseDown(i)
  }
  memoSpawn(i: number, isRefresh = false) {
    this.third?.memoSpawn(i, isRefresh)
  }
  memoExit(i: number) {
    this.third?.memoExit(i)
    this.fourth?.memoExit(i)
  }
  memoEnter(i: number) {
    this.turn++
    this.items?.summonEnter()
    this.third?.memoEnter(i)
    this.fourth?.memoEnter(i)
  }
  memoLeave(i: number) {
    this.third?.memoLeave(i)
    this.fourth?.memoLeave(i)
  }
  memoAttack(
    i: number,
    kind: 'skill' | 'joint' | 'talent',
    hitCount: number,
    ally?: number,
    basic = false,
  ) {
    this.third?.memoAttack(i, kind, hitCount, ally, basic)
  }
  memoAfter(i: number, attacked: boolean) {
    return this.third?.memoAfter(i, attacked) ?? 0
  }
  memoLoss(i: number, n: number) {
    this.third?.loss(i, n, true)
  }
  memoHeal(i: number, target = -1, actual = 1) {
    this.third?.healed(i, target, actual)
  }
  // 调度只读忆灵速度。重新判断忆灵在场和全队光环，跳过伤害、治疗面板与装备门槛。
  memoSpeed(i: number) {
    if (!this.third?.isPresent(i)) return { spd: 0, spdPct: 0 }
    return {
      spd: this.players[i].values.coffin,
      spdPct: this.third.speedPct(i, true) + (this.fourth?.speedPct(i, true) ?? 0),
    }
  }
  memoStats(i: number, basic = false): MemoStats {
    if (!this.third || !this.third.isPresent(i)) return emptyMemoStats()
    const result = this.third.memoStats(i, basic)
    const v = this.players[i].values
    result.atkPct += this.cloudBonus(0)
    result.cd += this.cloudBonus(1)
    result.bonus += v.destiny + v.mirror
    result.spd += v.coffin
    let chorus = 0
    for (const [j, u] of this.team.entries())
      if (this.alive(j)) {
        if (u.passive === '20005') chorus = Math.max(chorus, 7 + u.rank)
        if (u.mode === 'gear' && u.planar === '302' && (this.hooks.speed?.(j) ?? u.spd) >= 120)
          result.atkPct += 8
        if (u.mode === 'gear' && u.planar === '310' && u.res >= 30) result.cd += 10
        if (u.mode === 'gear' && u.planar === '312' && u.c.element === this.team[i].c.element)
          result.bonus += 10
        if (u.passive === '21011' && u.c.element === this.team[i].c.element)
          result.bonus += 9 + 3 * u.rank
      }
    result.atkPct += chorus
    this.items?.memoTeam(i, basic, result)
    this.fourth?.memoTeam(i, result)
    return result
  }
  shieldBonus(i: number) {
    return this.third?.shieldBonus(i) ?? 0
  }
  healBonus(i: number) {
    return this.third?.healBonus(i) ?? 0
  }
  incomingHeal(i: number) {
    return this.third?.incomingHeal(i) ?? 0
  }
  hpPct(i: number) {
    return this.third?.hpPct(i) ?? 0
  }
  breakBonusDamage(i: number) {
    return this.third?.breakBonusDamage(i) ?? 0
  }
  dotVulnerability(_i: number) {
    return this.third?.dotVulnerability() ?? 0
  }
  weakness(i: number) {
    this.third?.weakness(i)
  }
  spent(i: number, n: number) {
    this.third?.spent(i, n)
    this.fourth?.spent(i, n)
  }
  ultCost(i: number, n: number) {
    this.third?.ultCost(i, n)
    this.fourth?.ultCost(i, n)
  }
  boundBasic(i: number) {
    return this.third?.boundBasic(i) ?? 0
  }
  buffTarget(i: number, a: 'skill' | 'ult', target: number) {
    this.third?.buffTarget(i, a, target)
    this.fourth?.buffTarget(i, a, target)
    this.items?.buffTarget(i, a, target)
  }
  spRecovered(i: number, n: number) {
    this.items?.spRecovered(i, n)
  }
  shielded(i: number) {
    this.items?.shielded(i)
  }
  private legacyDebuff(i: number) {
    this.items?.inflict(i)
    this.hooks.debuff?.(i)
  }
  inflict(i: number) {
    this.third?.inflict(i)
    this.fourth?.inflict(i)
    this.items?.inflict(i)
  }
  tauntPct(i: number) {
    return this.items?.tauntPct(i) ?? 0
  }
  get enemySlow() {
    return this.items?.enemySlow ?? 0
  }
  directIgnore(i: number, a: Action) {
    return this.items?.directIgnore(i, a) ?? 0
  }
  critFeedback(i: number) {
    return this.team[i]?.passive === '21037'
  }
  breakIgnore(i: number, superBreak = false) {
    return this.items?.breakIgnore(i, superBreak) ?? 0
  }
  breakVulnerability(i: number) {
    return this.items?.breakVulnerability(i) ?? 0
  }
  breakDamage(i: number) {
    this.items?.breakDamage(i)
  }
  followBonus(i: number, cd: number) {
    return this.items?.followBonus(i, cd) ?? 0
  }
  resetFoe() {
    this.third?.resetFoe()
    this.fourth?.resetFoe()
    this.items?.resetFoe()
    this.opponentStates[this.fight?.index ?? 0] = opponentState()
  }
  newWave() {
    this.third?.newWave()
    this.fourth?.newWave()
    this.items?.newWave()
    this.opponentStates.length = 0
    if (!this.active) return
    for (const s of this.players) {
      s.sword = s.swordStart = 0
      s.swordIndex = -1
      s.enemyStart = 1
    }
    const n = Math.max(
      0,
      ...this.team.map((u, i) => (this.alive(i) && u.passive === '23019' ? 7.5 + 2.5 * u.rank : 0)),
    )
    if (n) {
      this.team.forEach((_, j) => this.hooks.charge(j, n))
      this.hooks.note?.('镜中故我', '新波开始，全队恢复 ' + n + ' 点能量')
    }
  }
  open() {
    if (!this.active || this.opened) return
    this.opened = true
    this.third?.open()
    this.fourth?.open()
    this.items?.open()
    let mirror = 0
    this.team.forEach((u, i) => {
      if (!this.alive(i)) return
      if (u.passive === '21032') this.rollCloud(i)
      if (u.passive === '23019') mirror = Math.max(mirror, 7.5 + 2.5 * u.rank)
    })
    if (mirror) {
      this.team.forEach((_, j) => this.hooks.charge(j, mirror))
      this.hooks.note?.('镜中故我', '开场全队恢复 ' + mirror + ' 点能量，同名取最高叠影')
    }
  }
  enter(i: number) {
    if (!this.active) return
    this.turn++
    this.actor = i
    this.third?.enter(i)
    this.fourth?.enter(i)
    this.items?.enter(i)
    const u = this.team[i]
    if (u.passive === '21032') this.rollCloud(i)
    if (u.passive === '21021') {
      const eligible = this.team
        .map((_, j) => j)
        .filter((j) => i !== j && this.alive(j) && this.hooks.energy(j) * 2 < this.team[j].cap)
      if (eligible.length) {
        const j = eligible[Math.floor(this.random(i, this.players[i].completed, 2) * eligible.length)]
        this.hooks.charge(j, 6 + 2 * u.rank)
        this.hooks.note?.('等价交换', this.team[j].c.name + ' · 恢复 ' + (6 + 2 * u.rank) + ' 点能量')
      }
    }
  }
  leave(i: number) {
    if (!this.active) return
    const s = this.players[i]
    s.completed++
    this.third?.leave(i)
    this.fourth?.leave(i)
    this.items?.leave(i)
    for (const [key, until] of s.expirations)
      if (until <= s.completed) {
        s.expirations.delete(key)
        s.values[key] = 0
        this.hooks.note?.('装备到期', this.team[i].c.name + ' · ' + labels[key])
      }
    this.actor = -1
  }
  summonEnter() {
    this.third?.summonEnter()
    this.items?.summonEnter()
    this.turn++
  }
  enemyEnter() {
    this.third?.enemyEnter()
    this.fourth?.enemyEnter()
    this.items?.enemyEnter()
    this.turn++
    if (!this.active) return
    this.foe.trap.enter()
    this.foe.code.enter()
  }
  enemyLeave() {
    this.third?.enemyLeave()
    this.fourth?.enemyLeave()
    this.items?.enemyLeave()
    if (!this.active) return
    this.foe.trap.leave()
    this.foe.code.leave()
  }
  get statuses() {
    if (!this.active) return 0
    const foe = this.foe
    return (
      Number(foe.trap.turns > 0) +
      Number(foe.code.turns > 0) +
      Number(foe.tame > 0) +
      (this.items?.statuses ?? 0) +
      (this.third?.statuses ?? 0) +
      (this.fourth?.statuses ?? 0)
    )
  }
  get shred() {
    return (this.active && this.foe.trap.turns ? this.foe.armorDown : 0) + (this.third?.shred ?? 0)
  }
  get vulnerability() {
    return (
      (this.active && this.foe.code.turns ? this.foe.exposed : 0) +
      (this.items?.vulnerability ?? 0) +
      (this.third?.vulnerability ?? 0) +
      (this.fourth?.vulnerability ?? 0)
    )
  }
  speed(i: number) {
    const extra =
      (this.items?.speed(i) ?? 0) +
      (this.third?.speed(i) ?? 0) +
      ((this.fourth?.speedPct(i) ?? 0) * this.team[i].c.spd) / 100
    if (!this.active || !this.players[i].expirations.size) return extra
    const u = this.team[i]
    return (
      extra +
      this.players[i].values.coffin +
      (u.c.spd *
        (this.players[i].values.adversarial - (this.players[i].values.spring ? 7 + u.rank : 0))) /
        100
    )
  }
  regen(_i: number) {
    return this.cloudBonus(2) + (this.items?.regen(_i) ?? 0) + (this.fourth?.regen(_i) ?? 0)
  }
  ehr(i: number, a?: Act) {
    if (!this.active) return 0
    const u = this.team[i]
    if (u.passive === '20004' && this.players[i].completed < 3) return 15 + 5 * u.rank
    if (u.passive === '23004' && a === 'skill') return 12 + 6 * u.rank
    return 0
  }
  private gearEhr(i: number, a?: Act) {
    // 对外 ehr() 只返回装备本身。此处另计已存活的佩拉提供的全队命中。
    return this.ehr(i, a) + (this.pela >= 0 && this.alive(this.pela) ? 10 : 0)
  }
  defPct(i: number) {
    if (!this.active || this.players[i].planar !== '304') return 0
    const u = this.team[i]
    return 15 * (Number(u.ehr + this.gearEhr(i) >= 50) - Number(u.ehr >= 50))
  }
  breakBonus(i: number, speed: number) {
    const extra = (this.items?.breakBonus(i) ?? 0) + (this.fourth?.breakBonus() ?? 0)
    if (!this.active || this.players[i].planar !== '307') return extra
    return extra + 20 * (Number(speed >= 145) - Number(this.team[i].spd >= 145))
  }
  /** 只对命中当前敌人的伤害有效。面板门槛（繁星、萨尔索图）须扣除此项。 */
  targetCrit(i: number, debuffs = 0) {
    if (!this.active) return 0
    const u = this.team[i]
    return (
      (this.players[i].set === '112' && debuffs > 0 ? 10 : 0) +
      (u.passive === '23007' && debuffs >= 3 ? 9 + 3 * u.rank : 0) +
      (u.passive === '24001' && this.enemyHP() <= 0.5 ? 6 + 2 * u.rank : 0)
    )
  }

  /** 目标状态提供的暴伤不转化为施法者面板暴伤。 */
  targetCD(i: number, debuffs = 0) {
    if (!this.active) return 0
    const u = this.team[i]
    return (
      (this.items?.targetCD(i, debuffs, this.shred > 0) ?? 0) +
      (this.fourth?.targetCD(i, this.shred > 0) ?? 0) +
      this.foe.tame +
      (this.players[i].set === '112' && this.fight?.has('禁锢') ? 20 : 0) +
      (u.passive === '23020' ? Math.min(3, debuffs) * (7 + u.rank) : 0)
    )
  }
  stats(i: number, a?: Act, debuffs = 0): Offense {
    // 调用方会将临时角色增益直接加到返回的面板上，每次都需要独立对象。
    if (!this.active) return { atkPct: 0, crit: 0, cd: 0, bonus: 0, ignore: 0 }
    const u = this.team[i],
      s = this.players[i],
      r = u.rank
    const values = s.values
    const follow = a === 'follow',
      enemy = this.enemyHP()
    let atkPct =
      this.cloudBonus(0) +
      5 * s.boxer +
      values.band +
      values.duke +
      values.insight +
      values.fright +
      values.arrow +
      values.cruise +
      s.breakfast * (3 + r)
    let crit = values.longevous + values.sleep + values.blue + this.targetCrit(i, debuffs)
    let cd = values.hunter + this.cloudBonus(1) + this.targetCD(i, debuffs) + values.repose
    let bonus =
      values.night + values.burn + values.destiny + values.mirror + values.baptism + values.aeon
    let ignore = 0
    if (u.passive === '21003' && (this.fight?.aliveCount ?? 1) > 2) crit -= 9 + 3 * r
    if (u.passive === '23000')
      atkPct += Math.max(0, (this.fight?.aliveCount ?? 1) - 1) * (7.5 + 1.5 * r)
    if (s.set === '108' && this.fight?.gauge.weak('量子')) ignore += 10
    if (s.set === '107' && s.fire && u.c.element === '火' && a !== 'dot') bonus += 12
    if (s.planar === '303') {
      atkPct += Math.min(25, (u.ehr + this.gearEhr(i, a)) / 4) - Math.min(25, u.ehr / 4)
    }
    switch (u.passive) {
      case '20009':
        if (enemy > 0.5) bonus += 15 + 5 * r
        break
      case '20016':
        if (this.hp(i) < 0.8) crit += 9 + 3 * r
        break
      case '21005':
        atkPct += ((s.moles & 1) + ((s.moles >> 1) & 1) + ((s.moles >> 2) & 1)) * (9 + 3 * r)
        break
      case '21006':
        if (follow && enemy <= 0.5) bonus += 18 + 6 * r
        break
      case '21010':
        bonus += s.sword * (6 + 2 * r)
        break
      case '21012':
        if (enemy >= this.hp(i)) bonus += 15 + 5 * r
        break
      case '21017':
        if (
          (a === 'basic' ||
            a === 'skill' ||
            (a === 'follow' && (s.original === 'basic' || s.original === 'skill'))) &&
          this.hooks.energy(i) >= u.cap
        )
          bonus += 18 + 6 * r
        break
      case '21022':
        if (this.fight?.has('触电') || this.fight?.has('风化')) bonus += 12 + 4 * r
        break
      case '21024':
        if (values.spring) bonus -= 9 + 3 * r
        break
      case '21026':
        if (this.fight?.has('灼烧') || this.fight?.has('裂伤')) bonus += 12 + 4 * r
        break
      case '23009':
        if (s.abyss) bonus += 18 + 6 * r
        break
      case '23010':
        if (s.dawn && follow) bonus += 36 + 12 * r
        break
      case '23014':
        bonus += s.blade * (10.5 + 3.5 * r)
        if (s.blade === 3) ignore += 10 + 2 * r
        break
      case '23020':
        if (follow && values.baptism) ignore += 18 + 6 * r
        break
      case '24000':
        atkPct += s.aeon * (6 + 2 * r)
        break
      case '24003':
        if (a === 'dot') bonus += values.lone
        break
    }
    if (this.fourth) {
      const x = this.fourth.stats(i, a)
      atkPct += x.atkPct
      crit += x.crit
      cd += x.cd
      bonus += x.bonus
      ignore += x.ignore
    }
    if (this.third) {
      const extra = this.third.stats(i, a)
      atkPct += extra.atkPct
      crit += extra.crit
      cd += extra.cd
      bonus += extra.bonus
      ignore += extra.ignore
    }
    if (this.items) {
      const extra = this.items.stats(i, a, debuffs)
      return {
        atkPct: atkPct + extra.atkPct,
        crit: crit + extra.crit,
        cd: cd + extra.cd,
        bonus: bonus + extra.bonus,
        ignore: ignore + extra.ignore,
      }
    }
    return { atkPct, crit, cd, bonus, ignore }
  }

  // 入场攻击只触发攻击类光锥，不能当作额外的一次普攻或战技。
  aeonStack(i: number) {
    if (this.team[i].passive !== '24000') return
    const s = this.players[i]
    s.aeon = Math.min(4, s.aeon + 1)
  }
  before(i: number, a: Action, attacks: boolean, original: Action = a) {
    if (!this.active) return
    const u = this.team[i],
      s = this.players[i],
      r = u.rank
    this.fourth?.before(i, a, original)
    this.third?.before(i, a, attacks, original)
    this.items?.before(i, a, attacks, original)
    s.ordinal++
    s.original = original
    s.brokenGained = 0
    s.broke = false
    s.sleepGained = 0
    if (this.fight?.multiple && s.swordIndex !== this.fight.index) s.sword = 0
    s.swordIndex = this.fight?.index ?? -1
    s.swordStart = s.sword
    s.enemyStart = this.enemyHP()
    if (a === 'ult') {
      if (s.set === '104') this.grant(i, 'hunter', 2, 25)
      if (u.passive === '20020') this.grant(i, 'insight', 2, 18 + 6 * r)
      if (u.passive === '23020' && attacks) this.grant(i, 'baptism', 2, 27 + 9 * r)
      if (u.passive === '24003') this.grant(i, 'lone', 2, 18 + 6 * r)
    }
    if (original === 'skill' && s.set === '109') this.grant(i, 'band', 1, 20)
    if (!attacks) return
    if (a === 'follow' && s.set === '115') {
      s.expirations.delete('duke')
      s.values.duke = 0
    }
    this.aeonStack(i)
    if (u.passive === '21015') this.foe.trapStart = this.trapShred
  }

  // 锁定每位敌人的首次命中前状态，后面的段数各自检查半血与攻陷。
  targetStart(i: number, a: Action) {
    this.third?.targetStart(i)
    this.items?.targetStart(i)
    if (!this.active) return
    const s = this.players[i]
    s.enemyStart = this.enemyHP()
    if (this.team[i].passive === '21015') this.foe.trapStart = this.trapShred
  }
  private get trapShred() {
    return this.foe.trap.turns ? this.foe.armorDown : 0
  }
  // 攻陷在命中之后生效。弹射回到同一敌人时，使用它自己的攻击前快照。
  trapDelta(i: number) {
    return this.team[i].passive === '21015' ? this.trapShred - this.foe.trapStart : 0
  }
  observedTrap?: readonly boolean[]
  hitLanded(i: number, a: Action, k: number) {
    if (!this.active || this.team[i].passive !== '21015') return
    if (this.foe.trap.turns) return
    const r = this.team[i].rank
    if (!(this.observedTrap?.[k] ?? this.applied(i, 0.5 + 0.1 * r, k === 0 ? 11 : 100 + k, a))) return
    this.foe.trap.set(1)
    this.foe.armorDown = 11 + r
    this.legacyDebuff(i)
    this.hooks.note?.(
      '攻陷',
      '第 ' + (k + 1) + ' 段降低防御 ' + this.foe.armorDown + '%，持续 1 个敌方回合',
    )
  }

  // 先于本段判暴读取。上一段打至半血时，星海巡航从这一段起生效。
  hitCrit(i: number) {
    const u = this.team[i]
    return this.active &&
      u.passive === '24001' &&
      this.players[i].enemyStart > 0.5 &&
      this.enemyHP() <= 0.5
      ? 6 + 2 * u.rank
      : 0
  }
  // 仅返回相对本次动作攻击快照的累计差，避免逐段重复叠加已生效的面板。
  onHit(i: number, a: Action, k: number, crit: boolean) {
    if (!this.active) return noHit
    const u = this.team[i],
      s = this.players[i],
      r = u.rank
    const itemHit = this.items?.tracksHits(i)
    if (!itemHit && !s.dynamicHits && !s.brokenGained && !(s.set === '115' && a === 'follow'))
      return this.items ? noItemHit : noHit
    let bonus = s.brokenGained,
      atkPct = 0
    if (s.set === '115' && a === 'follow') {
      atkPct = Math.min(8, k + 1) * 6
      s.expirations.set('duke', s.completed + 3 + Number(i === this.actor))
      s.values.duke = atkPct
    }
    if (u.passive === '21010') {
      s.sword = Math.min(5, s.swordStart + k + 1)
      bonus += (s.sword - s.swordStart) * (6 + 2 * r)
    }
    if (
      u.passive === '23012' &&
      (s.original === 'basic' || s.original === 'skill') &&
      !crit &&
      s.completed >= s.nextSleep
    ) {
      s.nextSleep = s.completed + 3
      s.sleepGained = 30 + 6 * r
      this.grant(i, 'sleep', 1, s.sleepGained)
    }
    const hp =
      u.passive === '20009' || u.passive === '21006' || u.passive === '21012' ? this.enemyHP() : 1
    if (u.passive === '20009' && s.enemyStart > 0.5 && hp <= 0.5) bonus -= 15 + 5 * r
    if (u.passive === '21006' && a === 'follow' && s.enemyStart > 0.5 && hp <= 0.5) bonus += 18 + 6 * r
    if (u.passive === '21012' && s.enemyStart >= this.hp(i) && hp < this.hp(i)) bonus -= 15 + 5 * r
    const shred = this.trapDelta(i)
    if (!this.items) return { atkPct, bonus, crit: s.sleepGained, shred }
    const updated = {
      atkPct,
      bonus,
      crit: s.sleepGained,
      shred,
      cd: 0,
      vulnerability: 0,
      breakBonus: 0,
    }
    if (itemHit) this.items.hit(i, a, k, crit, updated)
    return updated
  }

  onBreak(i: number) {
    this.items?.onBreak(i)
    if (!this.active) return
    this.players[i].broke = true
    this.team.forEach((u, j) => {
      const night = u.passive === '23000'
      if (!this.alive(j) || (!night && (j !== i || u.passive !== '24000'))) return
      const key = night ? 'night' : 'aeon'
      const boost = night ? 22.5 + 7.5 * u.rank : 9 + 3 * u.rank
      if (j === i) this.players[i].brokenGained = boost - this.players[i].values[key]
      this.grant(j, key, night ? 1 : 2, boost)
    })
  }

  extra(i: number, a: Action) {
    if (!this.active) return noExtra
    const u = this.team[i],
      s = this.players[i],
      r = u.rank
    if (u.passive === '20018' && a === 'basic' && s.hidden) {
      s.hidden = false
      return { atkPct: 45 + 15 * r, defPct: 0, name: '匿影' }
    }
    if (u.passive === '21029' && (a === 'basic' || a === 'skill'))
      return { atkPct: 36 + 12 * r, defPct: 0, name: '后会有期' }
    if (u.passive === '21030' && a === 'ult')
      return { atkPct: 0, defPct: 45 + 15 * r, name: '这就是我啦！' }
    return noExtra
  }

  onOtherEnemy(i: number, a: Action) {
    if (!this.active || !this.fight || this.fight.targetGone) return
    this.third?.other(i)
    this.fourth?.other(i, a)
    this.items?.other(i, a)
    const u = this.team[i],
      r = u.rank
    if (u.passive === '23006' && !this.fight.has('游丝') && this.applied(i, 1, 12, a)) {
      this.fight.equipmentDot(i, '游丝', 50 + 10 * r, 1)
      this.legacyDebuff(i)
    }
    if (u.passive === '23016' && a === 'follow') {
      this.foe.tame = this.foe.lastTame + 10 + 2 * r
      this.foe.lastTame = 10 + 2 * r
      this.legacyDebuff(i)
    }
  }
  // 开场秘技可以触发拳王，但不能据此触发只限普攻、战技或终结技的装备。
  boxerStack(i: number, source: '秘技' | '攻击' | '受击') {
    if (!this.active) return
    const s = this.players[i]
    if (s.set !== '105' || s.boxer >= 5) return
    s.boxer++
    this.hooks.note?.('拳王叠层', this.team[i].c.name + ' · ' + source + '后 ' + s.boxer + ' 层')
  }
  after(i: number, a: Action, { hits, broke, targets = 1 }: HitSummary) {
    if (!this.active) return
    const u = this.team[i],
      s = this.players[i],
      r = u.rank
    if (broke && !s.broke) this.onBreak(i)
    this.third?.after(i, a, hits)
    this.fourth?.after(i, a, hits)
    this.items?.after(i, a, hits, targets)
    if (hits > 0) {
      if (this.hooks.note) {
        if (s.set === '115' && a === 'follow')
          this.hooks.note(
            '大公叠层',
            u.c.name + ' · 本次追击后攻击力提高 ' + this.players[i].values.duke + '%',
          )
        if (u.passive === '21010' && s.sword > s.swordStart)
          this.hooks.note('论剑叠层', u.c.name + ' · ' + s.swordStart + ' → ' + s.sword + ' 层')
      }
      this.boxerStack(i, '攻击')
      if (s.set === '107') s.fire = false
      switch (u.passive) {
        case '20012':
        case '21004':
          this.attackEnergy(i)
          break
        case '21005':
          s.moles |= a === 'basic' ? 1 : a === 'skill' ? 2 : a === 'ult' ? 4 : 0
          break
        case '23006':
          if (this.fight && !this.fight.done && !this.fight.has('游丝') && this.applied(i, 1, 12, a)) {
            this.fight.equipmentDot(i, '游丝', 50 + 10 * r, 1)
            this.legacyDebuff(i)
            this.hooks.note?.('只需等待', u.c.name + ' · 施加游丝，持续 1 个敌方回合')
          }
          break
        case '23007':
          if (a !== 'follow' && !this.foe.code.turns && this.applied(i, 1, 13, a)) {
            this.foe.exposed = 9 + 3 * r
            this.foe.code.set(1)
            this.legacyDebuff(i)
            this.hooks.note?.('编码', '目标易伤 ' + this.foe.exposed + '%，持续 1 个敌方回合')
          }
          break
        case '23008':
          this.hooks.charge(
            i,
            ((2.5 + 0.5 * r) * Math.min(3, targets) * this.hooks.regenerate(i)) / 100,
          )
          break
        case '23009':
          s.abyss = false
          break
        case '23014':
          s.blade = 0
          break
        case '23016':
          if (a === 'follow') {
            const step = 10 + 2 * r
            this.foe.tame = this.foe.lastTame + step
            this.foe.lastTame = step
            this.legacyDebuff(i)
            this.hooks.note?.('温驯', '全队对该目标的暴击伤害提高 ' + this.foe.tame + '%')
          }
          break
      }
    }
    if (s.set === '107' && a === 'ult') s.fire = true
    if (u.passive === '20018' && a === 'skill') s.hidden = true
    if (u.passive === '23010') {
      if (a === 'follow' && hits) s.dawn = false
      if (a === 'skill' || a === 'ult') s.dawn = true
    }
    if (a === 'ult') {
      if (u.passive === '23008') this.group('coffin', 1, 10 + 2 * r)
      if (u.passive === '23019') {
        this.group('mirror', 3, 18 + 6 * r)
        const be =
          this.hooks.breakEffect?.(i) ?? u.break + this.breakBonus(i, this.hooks.speed?.(i) ?? u.spd)
        if (be >= 150) {
          this.hooks.skillPoint(1)
          this.hooks.note?.('镜中故我', u.c.name + ' · 击破特攻达到 150%，尝试恢复 1 点战技点')
        }
      }
    }
  }

  // 每个被消灭的目标只结算一次。持续伤害的最后一跳可能已经从状态表移除。
  onKill(i: number, ownDot = false) {
    if (!this.active || this.foe.targetKilled || !this.fight) return
    this.foe.targetKilled = true
    this.items?.onKill()
    this.fourth?.onKill()
    const fight = this.fight
    this.team.forEach((wearer, slot) => {
      if (wearer.passive !== '24003' || !this.alive(slot)) return
      if ((slot === i && ownDot) || fight.hasOwnDot(slot)) {
        const base = 3.5 + 0.5 * wearer.rank
        this.hooks.charge(slot, (base * this.hooks.regenerate(slot)) / 100)
        this.hooks.note?.('孤独的疗愈', wearer.c.name + ' · 目标带有自身持续伤害，基础回能 ' + base)
      }
    })
    if (i < 0 || i >= this.team.length || !this.alive(i)) return
    const u = this.team[i],
      s = this.players[i],
      r = u.rank
    switch (u.passive) {
      case '20007':
        this.grant(i, 'arrow', 3, 18 + 6 * r)
        break
      case '20014':
        this.grant(i, 'adversarial', 2, 8 + 2 * r)
        break
      case '21019':
        this.grant(i, 'blue', 3, 9 + 3 * r)
        break
      case '21020':
        this.grant(i, 'repose', 3, 18 + 6 * r)
        break
      case '21027':
        s.breakfast = Math.min(3, s.breakfast + 1)
        this.hooks.note?.('早餐的仪式感', u.c.name + ' · 攻击加成累计 ' + s.breakfast + ' 层')
        break
      case '21033':
        fight.life.restore(i, ((this.hooks.atk?.(i) ?? u.atk) * (9 + 3 * r)) / 100, i)
        break
      case '23002':
        this.restore(i)
        break
      case '24001':
        this.grant(i, 'cruise', 2, 15 + 5 * r)
        break
    }
  }
  // 敌方补位不会重新触发进场或开波效果；清除绑定在旧目标上的状态与连续命中计数。
  newTarget() {
    this.third?.resetFoe()
    this.fourth?.resetFoe()
    this.items?.resetFoe()
    this.foe.targetKilled = false
    this.foe.trap.set(0)
    this.foe.trapStart = 0
    this.foe.code.set(0)
    this.foe.exposed = 0
    this.foe.armorDown = 0
    this.foe.tame = this.foe.lastTame = 0
    for (const s of this.players) {
      s.sword = s.swordStart = 0
      s.enemyStart = 1
    }
  }

  private stackHP(i: number) {
    this.grant(i, 'longevous', 2, Math.min(16, this.players[i].values.longevous + 8))
  }
  private restore(i: number) {
    const u = this.team[i],
      s = this.players[i]
    if (s.lastRestore === this.turn || !this.alive(i)) return
    s.lastRestore = this.turn
    const atk = this.hooks.atk?.(i) ?? u.atk
    this.fight?.life.restore(i, (atk * (7 + u.rank)) / 100, i)
    this.grant(i, 'burn', 1, 18 + 6 * u.rank)
  }
  private allyHit(i: number) {
    for (let j = 0; j < this.team.length; j++)
      if (j !== i && this.team[j].passive === '23014' && this.alive(j))
        this.players[j].blade = Math.min(3, this.players[j].blade + 1)
  }
  struck(i: number, _lost: number) {
    if (!this.active) return
    this.allyHit(i)
    this.items?.spent(i, _lost)
    if (!this.alive(i)) return
    const u = this.team[i],
      s = this.players[i]
    this.boxerStack(i, '受击')
    if (s.set === '113') this.stackHP(i)
    if (u.passive === '20012') this.attackEnergy(i)
    if (u.passive === '21016' && this.fight && this.applied(i, 0.95 + 0.05 * u.rank, 30 + this.turn)) {
      this.fight.equipmentDot(i, '灼烧', 30 + 10 * u.rank, 2)
      this.legacyDebuff(i)
    }
    if (u.passive === '23002') this.restore(i)
    if (u.passive === '23009') s.abyss = true
  }
  loss(i: number, amount: number, kind: 'hit' | 'cost' | 'share') {
    if (!this.active || amount <= 0) return
    this.third?.loss(i, amount)
    this.items?.hpChanged(i)
    if (kind === 'cost') this.items?.spent(i, amount)
    const u = this.team[i],
      s = this.players[i]
    if (u.passive === '21024') this.grant(i, 'spring', 1, 1)
    if (u.passive === '23011') this.group('destiny', 2, 7.5 + 1.5 * u.rank)
    // 受击无论是否被护盾完全吸收都只由 struck 登记一次。
    if (kind === 'cost') {
      if (s.set === '113') this.stackHP(i)
      if (u.passive === '23009') s.abyss = true
      this.allyHit(i)
    }
  }
  healed(source: number, target: number, actual: number, nominal = actual) {
    if (!this.active || nominal <= 0) return
    this.third?.healed(source, target, nominal)
    if (actual > 0) this.items?.hpChanged(target)
    const u = this.team[source]
    if (u.passive === '23013') this.players[source].heal += nominal
    if (u.passive === '23017') {
      const step = 1.8 + 0.6 * u.rank
      this.grant(target, 'fright', 2, Math.min(step * 5, this.players[target].values.fright + step))
    }
  }
  echo() {
    const records: { slot: number; damage: number; name: string }[] = []
    if (this.active)
      for (let i = 0; i < this.team.length; i++) {
        const s = this.players[i]
        if (s.heal <= 0 || s.lastEcho === this.turn || !this.alive(i)) continue
        records.push({
          slot: i,
          damage: (s.heal * (30 + 6 * this.team[i].rank)) / 100,
          name: '时节不居',
        })
        s.heal = 0
        s.lastEcho = this.turn
      }
    return records
  }
}

// 资料库与配置页共享的逐项口径。说明静态值、已接线的触发和当前场景无法观察的部分。
export const loadoutNotes: Record<string, string> = {
  ...itemNotes,
  ...amphoreusNotes,
  ...planarcadiaNotes,
  '101': '治疗加成计入面板。四件套开局加 1 战技点，受 5 点上限约束，补位不再触发。',
  '102': '常驻攻击、速度与普攻增伤。仅普攻部分获得普攻加成。',
  '103': '面板防御与实验模型中的施盾量提高。固定靶无护盾消耗。',
  '104': '冰伤常驻。四件套施放终结技时获得 2 回合暴伤，计入本次终结技。',
  '105': '伤害秘技、攻击结束和受到攻击各叠 1 层，至多 5 层。多目标及多段合计一次，附伤不额外叠层。',
  '106': '单波模型计算减伤与半血回合初回复生命、能量。固定靶无损血。',
  '107': '火伤、战技增伤常驻。终结技后下一次攻击获得额外火伤。',
  '108': '量子增伤与常驻无视防御。实验敌人带有量子弱点时增加第二档，计入临时植入。',
  '109': '施放战技时增加攻击力，本次战技即可生效。持续 1 回合。',
  '110': '施放终结技后自身行动提前 25%，保留已完成的行动路程。',
  '111': '两档击破特攻分别计入。自身触发弱点击破时恢复能量，固定靶无击破事件。',
  '112': '依已建模的负面状态与禁锢判断暴击率和暴伤。按出手时的状态取值。',
  '113': '受击或生命消耗触发暴击率叠层。两层共用刷新后的持续时间，此计时口径待核。',
  '114': '二件套速度计入面板。对友方施放终结技时全队提速，同类刷新不叠加。',
  '115':
    '追击增伤常驻。追击逐段增加攻击力，下一次追击开始前清除旧层，最多 8 层。首段按 1 层结算，分段待实测。',
  '116': '攻击力常驻。按目标实际持有的持续伤害状态数无视防御，最多计 3 个。',
  '301': '攻击力常驻与实战速度门槛分别计算。跨过 120 速时仅补算差值。',
  '302': '生命常驻。按穿戴者当前速度检查全队攻击加成。',
  '303': '面板命中折算攻击力，计入已接入的临时命中加成，最多提高 25%。',
  '304': '面板防御与效果命中门槛。实验模型按常驻和回合型效果命中核算防御。',
  '305': '入场暴伤达到 120% 时，首次攻击获得暴击率。未计入所有开场临时来源。',
  '306': '暴击率常驻。按出手时的暴击率判断终结技和追击增伤，动作中途变化不重判。',
  '307': '击破特攻常驻，达到 145 速的额外加成按实战速度修正。',
  '308': '充能常驻。入场加速生效后检查 120 速，达标则首次提前 40%。后续提速不补触发。',
  '309': '暴击率常驻。按出手时的暴击率判断普攻与战技增伤，动作中途变化不重判。',
  '310': '效果抵抗常驻。依出战面板抵抗门槛计算全队暴伤。',
  '311': '常驻攻击与速度两档增伤。135 与 160 两档互斥，按当前速度更新。',
  '312': '充能常驻。只提高同属性其他队友的伤害。',
  '20000': '开场获得 3 回合暴击率，按穿戴者的自然回合计时。',
  '20001': '仅战技和终结技的治疗量提高。持续治疗与天赋治疗独立计算。',
  '20002': '仅提高普攻与战技直伤。',
  '20003': '常驻防御与低于半血时的动态防御。依赖实验模型的生命值。',
  '20004': '开场起前 3 个自然回合提高效果命中，回合结束时移除。',
  '20005': '开场全队攻击力提高，同名只取最高叠影。',
  '20006': '提高终结技伤害。',
  '20007': '本人击杀后提高攻击力 3 回合。需启用后续补位目标才能观察增伤。',
  '20008': '开场固定回复全队能量，受各自能量上限约束。',
  '20009': '目标生命高于一半时增伤。固定靶始终视为满血。',
  '20010': '施放终结技时自疗，固定靶无损血。',
  '20011': '检查已建模的减速状态。特殊减速类型与其他负面不自动等价。',
  '20012': '攻击或受击时回能。按所属回合最多 1 次，插入终结技不另计一次。限次边界待核。',
  '20013': '施放战技后回能，同回合多次摸牌只结算一次。',
  '20014': '本人击杀后按基础速度提速 2 回合，补位目标入场时保留。',
  '20015': '普攻后仅穿戴者行动提前，按叠影档位扣减剩余路程。',
  '20016': '当前生命低于 80% 时提高暴击率。固定靶视为满血。',
  '20017': '自身造成弱点击破时恢复生命。固定靶没有击破过程。',
  '20018': '使用战技后的下次普攻追加一次攻击力倍率伤害，不重复消耗。',
  '20019': '开场全队增加固定速度，分别按受益者自然回合计时。同名取最高档。',
  '20020': '施放终结技时获得攻击力，持续 2 回合，计入本次终结技。',
  '21000': '能量恢复效率常驻。仅终结技治疗获得额外加成。',
  '21001': '按已建模的目标负面数增伤，含持续伤害，最多 3 层。',
  '21002': '常驻防御与全队抗性。实验模型仅有一种通用单体来袭伤害。',
  '21003': '在场敌人至多两名时提高暴击率，按攻击开始时活人数判定。',
  '21004': '常驻击破特攻。攻击后回能，同一事件所属回合至多一次。',
  '21005': '普攻、战技和终结技命中后分别登记，同类攻击不再叠加。无伤害的技能不计。首次叠层时点待核。',
  '21006': '追击增伤常驻，目标生命不高于一半时再增伤。固定靶维持满血。',
  '21007': '治疗加成常驻。施放战技时全队获得固定能量。',
  '21008': '效果命中常驻。额外增伤用于常规持续伤害。',
  '21009': '单波模型增加被选作攻击目标的权重，并降低所受伤害。',
  '21010': '连续命中同一目标至多 5 层，补位清空。首段按 1 层结算，时点待核。',
  '21011': '为与装备者对应属性一致的伤害提供加成，含装备者本人。',
  '21012': '根据敌我当前生命比例检查第二档增伤。固定靶双方按满血处理。',
  '21013': '开场获得固定能量，终结技增伤常驻。',
  '21014': '抵抗常驻。按抵抗折算额外治疗加成，按叠影封顶。',
  '21015':
    '命中未攻陷的目标时检查效果命中和敌方抵抗。逐段重试，成功后不刷新。命中完成后挂攻陷，后续伤害段享受减防。',
  '21016': '受击后按命中和抵抗判定灼烧，烧伤以装备者防御力为基准。固定靶不出手。',
  '21017': '普攻与战技常驻增伤。出手时能量已满则追加第二档。',
  '21018': '终结技后全队行动提前，保留同一批提前前的相对队列顺序。',
  '21019': '攻击力常驻。本人击杀后暴击率提高 3 回合，同名刷新不叠层。',
  '21020': '攻击力常驻。本人击杀后暴伤提高 3 回合，同名刷新不叠层。',
  '21021': '穿戴者回合初，随机为一名能量不足一半的存活队友回能，排除自身。',
  '21022': '常驻击破特攻。目标触电或风化时增伤，包含持续伤害。',
  '21023': '实验模型计入全队前 5 回合减伤。默认满血开场，已损生命回复为零。',
  '21024': '开场提高速度与伤害。实际损血后暂停至下一自身回合结束，纯护盾吸收不暂停。',
  '21025': '战技后按当前队列选下一位其他队友增伤，后续临时插队不改选。',
  '21026': '攻击力常驻。目标灼烧或裂伤时增伤，含持续伤害。',
  '21027': '伤害常驻。本人每击杀一名敌人增加一层攻击，补位保留，最多 3 层。',
  '21028': '生命常驻。普攻或战技后为全队恢复生命，固定靶无损血。',
  '21029': '普攻或战技命中后追加一次伤害。场上同时只有一个敌人，不需要随机选目标。',
  '21030': '防御常驻。每次攻击型终结技追加一次防御力倍率伤害。',
  '21031':
    '暴击率常驻。按主攻击暴击段数逐次试判，最多驱散一次。仅实验敌人的防御增益可驱散，独立附伤不判。',
  '21032':
    '开场与装备者回合初随机切换全队增益，排除上一项。同名仅保留一份，提供者倒下时失效。多件同名的覆盖顺序待核。',
  '21033': '攻击力常驻。本人击杀时按实时攻击力自疗，受实际缺失生命限制。',
  '21034': '按能量上限折算增伤，最多计 160 点能量。',
  '22000': '效果命中常驻。攻击处于防御降低状态的目标后回复能量。',
  '22001': '生命常驻。使用战技后获得限时治疗增益。',
  '23000': '按在场敌人数计算攻击增益，最多五层。任意队员造成弱点击破后，装备者获得限时增伤。',
  '23001': '按出手速度每超过 100 速满 10 点增加一档，最高 6 档。区分普攻、战技与终结技。',
  '23002': '受击或击杀后自疗、获得增伤至下一自身回合末，同回合限一次。',
  '23003': '充能常驻。战技为队列中下一位其他队友增伤，对友方施放终结技按计数返还战技点。',
  '23004': '目标有负面时增伤。施放战技时提高本次攻击力与效果命中。',
  '23005': '防御和命中常驻，实验模型计入受击权重与受击后的限时防御。',
  '23006': '攻击后叠加速度。实验敌人尚无游丝时判定施加游丝，按触电处理。',
  '23007': '命中常驻，目标负面数达到 3 时提高暴击率。普通攻击、战技或终结技命中后判定编码。',
  '23008': '攻击力常驻。按不同受击者回能，最多三人，终结技后全队获得限时固定速度。',
  '23009': '常驻生命与暴击率。受击或消耗自身生命后提高下一次攻击伤害。',
  '23010': '暴伤与战技、终结技增伤常驻。战技或终结技后强化下一次追击。',
  '23011': '生命、充能常驻。实际损血时全队增伤，满血开场不产生额外回复。',
  '23012': '暴伤常驻。普攻或战技某段未暴击时从下一段获得暴击率，3 回合内限一次。',
  '23013':
    '记录名义治疗量，下次友方攻击后按比例造成附伤。每个行动回合至多一次，满血治疗与记录清空时机待核。',
  '23014': '队友受击或消耗生命时叠层，装备者下次攻击清空。满 3 层额外无视防御。分摊损血不计入受击。',
  '23015': '暴击率常驻。每次普攻获得独立计时的攻击和能量恢复效率，最多 2 层。',
  '23016': '暴击与追击增伤常驻。追击后施加温驯，补位清空。不同叠影混用时取最后两层，待核。',
  '23017': '充能常驻。友方终结技后触发治疗，按受疗者记录限时攻击加成。满血治疗的叠层口径待核。',
  '23018': '暴伤常驻。按能量上限折算终结技增伤，至多计 180 点。',
  '23019':
    '开场回能同名取最高档，补位不触发。终结技后全队增伤，达到击破门槛时返还战技点。多把增伤按最近一次覆盖，待核。',
  '23020': '目标负面数影响暴伤。攻击型终结技开启限时增伤，期间追击额外无视防御。首段生效时点待核。',
  '24000': '攻击时叠攻击力，最多 4 层。自身击破目标后获得限时增伤。',
  '24001': '暴击率常驻。目标不高于半血时增加暴击率，逐段检查。本人击杀后提高攻击力 2 回合。',
  '24002': '抵抗常驻。实验模型按护盾有无和冷却决定减伤与受击生盾。',
  '24003': '击破特攻常驻。终结技后提高持续伤害。带有自己持续伤害的目标被消灭时回能，无须本人击杀。',
}
