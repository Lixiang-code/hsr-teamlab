import type { Tactic } from './tactic'
import { Starblazer, type AssistUse } from './starblazer'
import { silverScoreLimit } from './capacity'
import { auto4Assist, auto4Reserve } from './auto4'
import { SparxiePrizes, silverLast, silverSequence } from './elation'
import { nativeElation } from './elationBaseStats'
import { character, type Unit } from './model'
import { baseSpeedBonus } from './equipment'
import { markWarehouse, warehouse } from './warehouse'
import type { Action, EncounterState, Follow } from './encounter'
import type { Loadout } from './loadout'
import type { Extra3, Move3 } from './amphoreus'
import { Timed3, type MemoField, type Spirit } from './memosprite'
import {
  ahaSpeed,
  AhaClock,
  Award,
  billing,
  elationBase,
  pureFictionElation,
  type Show,
} from './elation'
import { has, val, pct } from './starNotes'
import { roll, remaining, shift } from './math'
import { favorableProc, outlook } from './optimistic'
import { isTrailCompanion } from './planarcadiaItems'
import { auto4Recipient, auto4Skill, auto4Target, auto4Ult } from './auto4'
import { techniques } from './techniques'
export type ElationFrame = {
  punch: number
  speed: number
  wait: number | null
  spent?: number
  source?: string
  up: boolean
  actors: { slot: number; order: number; award: number; rating: number }[]
}
export type FourthMove = Move3 & {
  joy?: number
  convertedBasic?: boolean
  foxRefund?: number
  bonusAward?: number
  staticBoxes?: number[]
  show?: boolean
  stageElation?: boolean
  element?: Unit['c']['element']
  assist?: boolean
  assistFrom?: AssistUse
  traps?: number
  used?: number
  ignore4?: number
  skillStart?: { award?: number; punch: number }
  music?: boolean
  paid4?: number
  group?: 'regular' | 'extra'
}
type Hit = {
  index: number
  count: number
  damage?: number
  instant?: number
  bonus?: number
}
type Hooks = {
  relay?: Tactic['relay']
  inflict?: (actor: number) => void
  speed: (i: number) => number
  atk: (i: number) => number
  cd: (i: number) => number
  sp: () => number
  point: (n: number) => void
  pay: (i: number, n: number) => void
  charge: (i: number, n: number) => void
  scaled: (i: number, n: number) => void
  focus: (j: number) => void
  advance: (i: number, n: number) => void
  clear: (i: number) => void
  clean: (i: number, j: number) => void
  add: (
    i: number,
    label: string,
    amount: number,
    profile?: number,
    loss?: number,
    broken?: boolean,
  ) => void
  direct: (i: number, label: string, amount: number) => void
  truth: (i: number, label: string, amount: number, hpLoss?: boolean) => void
  note?: (k: string, msg: string) => void
  settled: (reason: string, natural: boolean) => void
  punch: (n: number) => void
  extend: (i: number) => void
  overtake?: (defer: boolean) => void
  finishShow: () => void
}
const wide = { all: true, splash: 1 }
const equal = (n: number) => Array<number>(n).fill(1 / n)
const group = (mult: number, loss: number): FourthMove => ({
  mult,
  pattern: { ...wide, loss },
  toughness: loss,
})
function scatter(front: number, per: number, n: number, loss: number, extraLoss: number): FourthMove {
  if (!n) return group(front, loss)
  const mult = front + per * n,
    toughness = loss + extraLoss * n
  return {
    mult,
    toughness,
    pattern: front
      ? { ...wide, front: loss, loss, bounce: n, extra: per / mult, extraLoss }
      : { random: true, bounce: n, loss: extraLoss },
    hits: front ? [front / mult, ...Array(n).fill(per / mult)] : equal(n),
    lossSplit: front ? [loss, ...Array(n).fill(extraLoss)].map((x) => x / (toughness || 1)) : equal(n),
  }
}
const extraMap: Record<string, number> = {
  '1505': 5,
  '1502': 5,
  '1503': 5,
  '1501': 5,
  '1506': 0,
  '8009': 5,
  '1513': 5,
  '1511': 0,
}
const shortName: Record<string, string> = {
  '1501': '火花',
  '1502': '爻光',
  '1503': '真珠',
  '1505': '绯英',
  '1506': '银狼',
  '8009': '欢愉开拓者',
  '1513': '砂金',
  '1511': '星神★阿哈',
}
export class Planarcadia {
  readonly clock = new AhaClock()
  readonly grants: Award[]
  readonly buffs: Timed3[]
  private foe = new Map<number, Timed3>()
  private jobs: (Extra3 | (() => void))[] = []
  private extra: { i: number; pearl?: boolean; label: string; after?: () => void }[] = []
  private ids: Record<string, number>
  private serial = 0
  private ready = false
  private billed: number[]
  private punchGate = false
  private stackEnergy = 0
  private overflow = 0
  private converted = false
  private foxUlt = 0
  private wishLock = false
  private chosen = -1
  private stageTotal = 0
  private linkedJoy = 0
  addToShow(amount: number) {
    if (this.clock.current) this.stageTotal += amount
  }
  private debt = new Map<number, number>()

  private extraBlade = false

  private get debtFloor() {
    return this.e('1511', 6) ? 0.2 : 0
  }
  // 负债占用生命上限。正常掉血时只累计，换血条或恢复时只扣超过当前可用上限的部分。
  lost(n: number) {
    if (!this.e('1511') || !this.f || n <= 0) return
    const foe = this.f.foe.pool?.controller ?? this.f.foe
    this.debt.set(foe.instance, Math.min(foe.target.hp, (this.debt.get(foe.instance) ?? 0) + n * 0.25))
  }
  pendingDebt(instance: number, damage: number) {
    return (this.debt.get(instance) ?? 0) + (this.e('1511') ? damage * 0.25 : 0)
  }
  limitHP(stage = false, previous?: { instance: number; target: { hp: number } }) {
    if (!this.e('1511') || !this.f) return
    const target = this.f.foe.pool?.controller ?? this.f.foe
    if (target !== this.f.foe || this.f.targetGone) return
    const max = target.target.hp
    if (previous && this.f.king) {
      // 神颅在引擎中每阶段有新实例。跨阶段结转的是旧血条占比，至多占新血条的 10%。
      const share = Math.min(0.1, (this.debt.get(previous.instance) ?? 0) / previous.target.hp)
      this.debt.delete(previous.instance)
      this.debt.set(target.instance, share * max)
    }
    const v = Math.max(
      max * this.debtFloor,
      Math.min(stage ? max * 0.1 : max, this.debt.get(target.instance) ?? 0),
    )
    if (v <= 0) return
    this.debt.set(target.instance, v)
    const loss = Math.max(0, this.f.hp - (max - v))
    if (loss > 0 && this.f.king) {
      this.f.hp -= loss
      this.f.king.recordDebtLoss(loss)
      this.h.note?.('欢愉负债', '上限占用使当前生命流失 ' + Math.round(loss) + '，不计伤害')
    } else if (loss > 0) this.h.truth(this.ids['1511'], '欢愉负债 · 上限占用', loss, true)
  }

  private sparks = 0
  private spentSparks = 0
  private liveBoost = 0
  private trailBoost = 0
  private silver = false
  private resume = 0
  private games = 0
  private cards = 1
  private turnsGained = 0
  private heated = 0
  private toast = 0
  private heatProcs = 0
  private cheers = 0
  private glasses = 0
  private fresh = false
  private boostSpeed = 0
  private readonly offTeamBase?: number
  private watchAha = false
  private pearl = -1
  private learning = 0
  private pearlCasts = 0
  private trailCasts = 0
  private ahaSkills = 0
  private trailFollow = false
  private guard = 0
  private pearlCount = 0
  private pearlSave = 2
  private pearlReady = false
  private resonance = new Set<number>()
  private pendingFoxJoy = 0
  private queuedAfterUlt = 0
  private thirdShows = 0
  private thirdFoxWindow = false
  private thirdTrailSkill = false
  private thirdFoxSkill = false
  private closingPearlSkill = false
  private credit?: { slot: number; temp: number; award: number; after?: () => void }
  private bait = -1
  private greed = 0
  private gain = 0
  private ammo = 2
  private timer = Infinity
  private forge = 0
  private furnace = false
  private stones = 20
  private shadow = 0
  private tandem = true
  private interest = 0
  private gold = 0
  private ever = 0
  private reign = false
  private duo = 0
  private sure = false
  private nav?: Starblazer
  private pendingNavigator = false
  private fever = Infinity
  private tempo = 0
  private rhythm = 0
  private cash = 0
  private firstFever = true
  private pulse = false
  private song = 0
  private bite = 3
  private overflowBite = 0
  private shark = Infinity
  private scar = -1
  private feast = 0
  private combo = 0
  private joint = 0
  private riffs = 0
  private helper = new Set<number>()
  private tech: Set<string>
  constructor(
    readonly team: Unit[],
    private f: EncounterState | null,
    private h: Hooks,
    private load: Loadout,
    private state: { energy: number; gap: number }[],
    private memo: MemoField,
    private seed: number,
    private sample: number,
    private carry: number,
    private smart: boolean,
    tech: string[],
  ) {
    this.tech = new Set(tech)
    const nav = team.find((x) => x.id === '1510')
    if (nav) this.nav = new Starblazer(nav, !!f?.cfg.encounter?.rules?.pulseFirst)
    this.grants = team.map(() => new Award())
    this.buffs = team.map(() => new Timed3())
    this.ids = Object.fromEntries(team.map((u, i) => [u.id, i]))
    // 上阵者的 c.spd 已含实际装备的基础速度。未上阵的阿哈只影响时刻的基速。
    if (this.ids['1511'] === undefined && warehouse(f?.cfg)) {
      const rank = warehouse(f?.cfg)?.aha
      this.watchAha = true
      if (rank !== undefined)
        this.offTeamBase = character('1511').spd + (rank ? baseSpeedBonus('23065', rank) : 0)
    }
    this.billed = team
      .map((_, i) => i)
      .filter((i) => billing[team[i].id] != null)
      .sort((a, b) => billing[team[a].id] - billing[team[b].id])
  }
  private live(i: number) {
    return !!this.team[i] && (!this.f || this.f.life.alive(i))
  }
  private get(id: string) {
    const i = this.ids[id]
    return i !== undefined && this.live(i) ? i : -1
  }
  private e(id: string, n = 0) {
    const i = this.ids[id]
    return i !== undefined && this.live(i) && has(this.team[i], n)
  }
  private u(id: string) {
    return this.team[this.ids[id]]
  }
  private on(id: string, name: string) {
    const i = this.get(id)
    return i >= 0 && this.buffs[i].has(name)
  }
  private at(i: number) {
    return this.buffs[i]
  }
  get up() {
    return this.on('1511', '欢愉万相')
  }
  private get x2() {
    return this.up && this.e('1511', 2)
  }
  private get cast() {
    return this.billed.filter((i) => this.live(i))
  }
  private get n() {
    return Math.max(1, this.f?.aliveCount ?? 1)
  }
  private get enemy() {
    return this.f?.foe.instance ?? 0
  }
  get negatives() {
    return this.foe.get(this.f?.king?.markOwner(this.enemy) ?? this.enemy)?.count ?? 0
  }
  private get debuff() {
    const key = this.f?.king?.markOwner(this.enemy) ?? this.enemy
    if (!this.foe.has(key)) this.foe.set(key, new Timed3())
    return this.foe.get(key)!
  }
  private friends() {
    return this.team.flatMap((_, i) => (this.live(i) && !this.f?.life.hooks.absent?.(i) ? [i] : []))
  }
  private max(i: number) {
    return this.f?.life.max[i] ?? this.team[i].hp
  }
  private select(i: number, preferJoy = false) {
    const list = this.friends().filter((j) => j !== i && !this.f?.boss.gripped(j))
    if (!this.smart) {
      const target = auto4Recipient(this.team, i, list, {
        preferred: this.carry,
        speed: this.h.speed,
      })
      if (target !== undefined && target >= 0) return target
    }
    const score = (j: number) =>
      Number(preferJoy && this.team[j].c.path === '欢愉') * 100 +
      Number(this.team[j].p.role === '输出') * 10 +
      Number(j === this.carry) * 5 +
      this.team[j].atk / 50000
    return list.sort((a, b) => score(b) - score(a))[0] ?? i
  }
  private strongest(low = false) {
    return (
      this.f
        ?.selectable()
        .sort((a, b) => (low ? -1 : 1) * (this.f!.foes[b].hp - this.f!.foes[a].hp))[0] ?? 0
    )
  }
  private focusKey(key: number) {
    return this.f?.foes.findIndex((x) => x.instance === key && x.hp > 0) ?? -1
  }
  private all(fn: (j: number) => void) {
    if (!this.f) return
    const back = this.f.index
    for (const j of this.f.livingEnemies()) {
      this.h.focus(j)
      fn(j)
    }
    this.h.focus(back)
  }
  private rand(salt: number) {
    return roll(this.seed, this.sample, 4150, this.serial++, salt)
  }
  private buffAll(name: string, duration: number, stat: Parameters<Timed3['set']>[2]) {
    for (const i of this.friends()) this.at(i).set(name, duration, stat)
  }
  private queue(i: number, label: string, r: FourthMove) {
    if (!this.live(i)) return
    const t = { label, energy: 0, cost: 0, actual: 'skill' as const, ...r }
    this.jobs.push({
      slot: i,
      name: label,
      cd: 0,
      bonus: 0,
      mult: r.mult ?? 0,
      hits: r.hits?.length ?? 1,
      energy: t.energy,
      targetIndex: r.aim ?? this.f?.index,
      third: t,
    })
  }
  private more(i: number, label: string, pearl = false) {
    if (this.live(i)) this.extra.push({ i, label, pearl })
  }
  carryTurn(i: number) {
    this.more(i, '跨波助战')
  }
  takeExtra() {
    const q = this.extra.shift()
    if (q?.pearl) {
      const k = this.e('1503', 2) ? 2 : 1
      const award = this.splitAward(q.i, 30 * k)
      this.credit = { slot: q.i, temp: 60 * k, award, after: q.after }
      this.h.overtake?.(true)
      if (this.team[q.i].id === '1505') this.foxCharge(q.i, award)
      this.score(60 * k)
      // 临时笑点也能达到星神的四十点门槛，但不能写进下次时刻的永久余额。
      this.h.note?.(
        '美学底本',
        '额外回合临时获得 ' +
          60 * k +
          ' 笑点与 ' +
          30 * k +
          ' 好活当赏，' +
          this.team[q.i].c.name +
          '当前好活 ' +
          Math.floor(this.awardCount(q.i)) +
          '，当前笑点 ' +
          this.punchCount,
      )
      this.checkPunchGate()
    }
    return q
  }
  endExtra() {
    const c = this.credit
    if (!c) return
    this.credit = undefined
    const keep = this.up ? (this.x2 ? 0.2 : 0.1) : 0
    // 临时好活在发放时已经转移、回能。保留的部分只延长持有，不能再领一次。
    this.expireAward(c.slot, c.award * (1 - keep))
    if (keep) {
      this.grants[c.slot].add(
        c.award * keep,
        this.awardDuration(c.slot),
        this.f?.cfg.encounter?.rules?.pearlRetainRefresh,
      )
      this.punch(c.temp * keep)
    }
    this.h.note?.(
      '底本回合结束',
      '收回 ' +
        c.temp * (1 - keep) +
        ' 点临时笑点，' +
        this.team[c.slot].c.name +
        '当前好活 ' +
        Math.floor(this.awardCount(c.slot)) +
        '，当前笑点 ' +
        this.punchCount,
    )
    this.h.overtake?.(false)
    c.after?.()
    // 狐狸老师先插队，已排入的底本回合结束后才轮到一魂。此时临时笑点已收回。
    if (this.team[c.slot].id === '1505') {
      while (this.pendingFoxJoy > 0) {
        this.pendingFoxJoy--
        this.perform(c.slot, this.punchCount, '狐狸老师')
      }
    }
  }
  // 玩家在阿哈时刻中排入绯英大招。先结算已触发的追击，后产生的一魂排到大招后。
  // 若到窗口时大招无法施放，仍须在当前时点处理追击产生的欢愉技。
  finishFoxWindow() {
    this.thirdFoxWindow = false
    if (!this.queuedAfterUlt) return false
    while (this.queuedAfterUlt > 0) {
      this.queuedAfterUlt--
      this.perform(this.ids['1505'], this.punchCount, '狐狸老师')
    }
    return true
  }
  get punchCount() {
    return this.clock.punch + (this.credit?.temp ?? 0)
  }
  awardCount(i: number) {
    return (
      (this.team[i].id === '1503' ? this.guard / 200 : this.grants[i].total) +
      (this.credit?.slot === i ? this.credit.award : 0)
    )
  }
  // 好活先合计再取计伤值。分批到期、回收、回能仍然使用原值。
  private damageAward(amount: number) {
    return this.f?.cfg.encounter?.rules?.integerJoyAward === false ? amount : Math.floor(amount)
  }
  private joyPoints(i: number, points: number, fromPunch = false) {
    // 星神四魂把队友好活并入计伤。时刻的笑点本身不取整。
    const shared =
      this.team[i].id === '1511' && this.e('1511', 4)
        ? this.friends().reduce((v, j) => v + (j === i ? 0 : this.awardCount(j)), 0)
        : 0
    return fromPunch ? points + this.damageAward(shared) : this.damageAward(points + shared)
  }
  private awardShare(i: number, n: number) {
    const id = this.team[i].id
    return this.e('1505') && (id === '1511' || billing[id] < 146) ? n / 2 : 0
  }
  private splitAward(i: number, n: number) {
    const portion = this.awardShare(i, n)
    if (portion) this.award(this.ids['1505'], portion * (this.e('1505', 2) ? 1.5 : 1), false, true)
    return n - portion
  }
  private trailSkillAward(i: number) {
    // 只预览欢愉技留下的额外奖励。战技本身仍然一次发放，不能多触发一次回能。
    const extra = this.f?.cfg.encounter?.rules?.joyBonusTiming ? this.liveBoost : 0
    const share = this.awardShare(i, extra)
    const received = share * (this.e('1505', 2) ? 1.5 : 1)
    return Math.max(
      ...this.friends().map(
        (k) => this.awardCount(k) + (k === i ? extra - share : k === this.ids['1505'] ? received : 0),
      ),
    )
  }
  private expireAward(i: number, expired: number) {
    if (expired && this.e('1505') && this.team[i].id !== '1505')
      this.award(this.ids['1505'], expired * (this.e('1505', 2) ? 1 : 0.5), false, true)
  }
  private awardDuration(i: number) {
    const u = this.team[i]
    return 2 + Number(u.id === '1502' || u.id === '1513' || (u.id === '1505' && has(u, 6)))
  }
  private get foxPercent() {
    // 先用完整累计值换算百分比。战报里取整的「累计回能」不能拿来反推。
    return Math.floor((this.stackEnergy * 100) / 240)
  }
  private foxCharge(i: number, n: number, fromEnergy = false) {
    if (this.up) this.overflow += n
    if (!fromEnergy) {
      this.converted = true
      this.h.scaled(i, Math.min(100, n))
      this.converted = false
    }
  }
  private award(i: number, n: number, fromEnergy = false, fromTransfer = false) {
    if (!this.live(i) || n <= 0) return
    const u = this.team[i]
    if (!fromTransfer) n = this.splitAward(i, n)
    if (u.id === '1503') this.guard = Math.min((this.up ? 75 : 50) * 200, this.guard + n * 200)
    else this.grants[i].add(n, this.awardDuration(i))
    if (u.id === '1505') this.foxCharge(i, n, fromEnergy)
    if (u.id === '1506' && this.up) this.score(n * (this.x2 ? 0.4 : 0.2))
  }
  private wish(n: number) {
    const i = this.get('1511')
    if (i >= 0) this.state[i].energy = Math.min(10, this.state[i].energy + n)
  }
  private score(n: number) {
    const i = this.get('1506')
    if (i < 0 || n <= 0) return
    this.state[i].energy = Math.min(this.cap(i)!, this.state[i].energy + n)
    if (this.silver && this.e('1506', 2)) {
      // 变身期间不再扣分。按实际达到的分数档位结算，封顶后溢出的分数不能再送回合。
      while (this.state[i].energy >= 120 * (this.turnsGained + 1)) {
        this.turnsGained++
        this.games++
        this.more(i, '隐藏分 · 额外回合')
      }
    }
  }
  punch(n: number, weather = false, fromField = false) {
    const gained = this.clock.change(n)
    if (gained <= 0) return
    this.score(gained)
    if (!weather) this.h.punch(gained)
    this.f?.boss.punch4(gained)
    this.load.gainPunch(gained)
    if (
      fromField &&
      this.f?.king?.stage.id === 'king-48-normal' &&
      this.f.bossPhase === 3 &&
      this.f.cfg.encounter?.rules?.kingThirdGate
    )
      return
    this.checkPunchGate()
  }
  private checkPunchGate() {
    if (!this.punchGate && this.e('1511') && this.punchCount >= 40) {
      this.punchGate = true
      this.wish(1)
      this.buffAll('笑点四十', 3, { cd: 40 })
      this.h.note?.('笑点四十', '笑点达到 40，星神获得 1 点愿力，全队暴击伤害提高 40%，持续 3 回合')
    }
  }
  energy(i: number, n: number, before = this.state[i].energy - n, refund = false) {
    if (!this.ready || n <= 0) return
    const u = this.team[i]
    if (u.id === '1505') {
      // 升格暂存的溢出在下次大招后才返还，不能在满能时就计入追击或再转好活。
      const gained = Math.min(n, Math.max(0, 480 - before))
      if (!this.converted && !refund) this.award(i, gained, true)
      this.stackEnergy += Math.min(gained, 240)
      if (this.stackEnergy >= 240) {
        this.stackEnergy -= 240
        this.queue(i, '狐狸老师 · 追击', {
          ...group(pct(u, 'talent'), 10),
          actual: 'follow',
          tag: '狐狸',
          energy: 10,
        })
      }
    }
    if (u.id === '1507' && this.state[i].energy >= 160) this.h.clear(i)
  }
  cap(i: number) {
    switch (this.team[i].id) {
      case '1506':
        return silverScoreLimit(this.up, this.x2)
      case '1511':
        return 10
      case '1505':
        return this.up ? 480 + (this.x2 ? 240 : 60) : 480
      case '1507':
        return 240
      case '1512':
        return this.e('1512', 6) && this.music ? 280 : 140
    }
  }
  readyUlt(i: number) {
    this.state[i].energy = Math.max(this.state[i].energy, this.team[i].cap)
  }
  pfSurge(points: number, factor: number) {
    this.clock.extra(points, '战意汹涌', false, factor)
  }
  pfPress(beneficiary: number, elation: number, turns: number) {
    const pool = this.friends()
    const i = this.live(beneficiary) ? beneficiary : pool[Math.floor(this.rand(112) * pool.length)]
    if (i !== undefined) this.at(i).set('丑照特写', turns, { elation })
  }
  get ahaSpeed() {
    return this.clockSpeed()
  }
  clockSpeed(speeds?: readonly number[]) {
    return ahaSpeed(
      this.cast.map((i) => (speeds ? speeds[i] : this.h.speed(i))),
      (this.e('1511') ? this.u('1511').c.spd : (this.offTeamBase ?? 80)) +
        this.boostSpeed +
        (this.f?.fiction?.ahaSpeed() ?? 0),
    )
  }
  private get music() {
    return Number.isFinite(this.fever)
  }
  get time() {
    return this.nextTime(this.clock.punch > 0 ? this.ahaSpeed : 0)
  }
  nextTime(ahaRate: number) {
    return Math.min(
      this.clock.time(ahaRate),
      this.e('1507') ? this.timer : Infinity,
      this.e('1514') ? this.shark : Infinity,
      this.e('1512') ? this.fever : Infinity,
    )
  }
  step(dt: number, ahaRate?: number) {
    if (this.clock.punch > 0) {
      if (this.watchAha && dt > 0 && this.f) {
        markWarehouse(this.f.cfg, 'aha')
        this.watchAha = false
      }
      this.clock.step(dt, ahaRate ?? this.ahaSpeed)
    }
    this.timer -= dt
    this.shark -= dt
    this.fever -= dt
  }
  get name() {
    const t = this.time
    return t === this.timer
      ? '无量忿怒倒计时'
      : t === this.shark
        ? '鲨牙布'
        : t === this.fever
          ? 'Fever 倒计时'
          : '阿哈时刻'
  }
  fire() {
    const name = this.name
    if (name === '鲨牙布') {
      this.shark = 50
      this.sharkHit()
      return
    }
    if (name === '无量忿怒倒计时') {
      this.endForge()
      return
    }
    if (name === 'Fever 倒计时') {
      const i = this.ids['1512']
      this.tempo = Math.max(0, this.tempo - Math.max(12, Math.floor(this.tempo * 0.5)))
      this.fever = 10000 / 140
      if (has(this.team[i], 6)) this.h.charge(i, 140)
      if (!this.tempo) {
        this.fever = Infinity
        this.memo.exit(i)
        this.song = 0
        this.h.advance(i, 50)
      } else this.bandSpeed()
      return
    }
    this.clock.natural()
  }
  frame(): ElationFrame | undefined {
    if (!this.billed.length && !this.clock.punch && !this.clock.current) return
    const time = this.clock.time(this.ahaSpeed)
    return {
      punch: this.punchCount,
      speed: this.ahaSpeed,
      wait: Number.isFinite(time) ? time : null,
      spent: this.clock.current?.points,
      source: this.clock.current?.source,
      up: this.up,
      actors: this.cast.map((i) => ({
        slot: i,
        order: billing[this.team[i].id] === Infinity ? 0 : billing[this.team[i].id],
        award: this.awardCount(i),
        rating: this.rating(i),
      })),
    }
  }
  actor(i: number) {
    const id = this.team[i].id
    const label: Record<string, string> = {
      '1501': '爆点 ' + this.sparks,
      '1503': '抵御 ' + Math.floor(this.guard) + ' · 临摹 ' + this.learning,
      '1504': '充能 ' + this.ammo + ' · 婪酣 ' + this.greed,
      '1505': '累计回能 ' + Math.floor(this.stackEnergy),
      '1506': this.silver ? '无敌玩家 · 强普剩 ' + this.games : '隐藏分 ' + this.state[i].energy,
      '1507': this.furnace ? '无量忿怒 · ' + this.forge + ' 充能' : '',
      '1508': '宝石 ' + this.stones + (this.shadow ? ' · 影子 ' + this.shadow : ''),
      '1509': '兴致 ' + this.interest + ' · 黄金律 ' + this.gold,
      '1510': this.nav
        ? '助战 ' +
          this.nav.charges +
          '/' +
          this.nav.max +
          ' · 源能 ' +
          this.nav.source +
          (this.nav.mode ? ' · ' + this.nav.mode : '')
        : '',
      '1511': '愿力 ' + this.state[i].energy,
      '1512': '气氛 ' + this.tempo + ' · 乐手 ' + this.song + (this.music ? ' · Fever' : ''),
      '1513': '热意 ' + this.heated,
      '1514': '咬合力 ' + this.bite,
      '1515': '切分音 ' + this.riffs,
    }
    return [
      ...this.at(i).labels(),
      ...(label[id] ? [label[id]] : []),
      ...(id === '1505' ? ['狐狸老师充能 ' + this.foxPercent + '%'] : []),
      ...(i === this.chosen ? ['欢愉令使'] : []),
      ...(i === this.pearl && this.learning ? ['美学底本'] : []),
    ]
  }
  status(key: number) {
    return [
      ...(this.foe.get(this.f?.king?.markOwner(key) ?? key)?.labels() ?? []),
      ...(key === this.bait ? ['饲饵'] : []),
      ...(key === this.scar ? ['咬痕'] : []),
      ...(this.debt.has(key) ? ['欢愉负债 ' + Math.floor(this.debt.get(key)!)] : []),
    ]
  }
  private baseRating(i: number) {
    const u = this.team[i],
      id = u.id
    let p = (u.elation ?? 0) + this.load.elationStats(i).elation + this.at(i).sum('elation')
    const spd = this.h.speed(i)
    p += this.f?.king?.elation ?? 0
    if (this.f?.peak)
      p += this.f.peak.choice === 60 ? 50 : [48, 73].includes(this.f.peak.choice) ? 40 : 0
    const teamElation = this.f?.axiom?.teamElation
    if (teamElation)
      p += teamElation[this.team.filter((member) => member.c.path === '欢愉').length] ?? 0
    p += nativeElation(
      id,
      spd,
      id === '1501' || id === '8009' ? this.h.atk(i) : 0,
      id === '1503' ? (this.f?.life.defense(i) ?? u.def) : 0,
      id === '1505' ? this.h.cd(i) : 0,
    )
    if (this.e('1513') && this.billed.length > 1) p += 20 + Number(id === '1513') * 80
    if (this.e('1503', 1)) p += [0, 0, 10, 20, 60][this.billed.length]
    if (this.chosen === i && this.e('1511')) p += pct(this.u('1511'), 'skill')
    if (this.on('1502', '爻光结界') && this.e('1502', 2)) p += 16
    return p
  }
  rating(i: number) {
    let n = this.baseRating(i)
    if (this.on('1502', '爻光结界'))
      n += this.baseRating(this.ids['1502']) * val(this.u('1502'), 'skill', 1)
    return n
  }
  joy(
    i: number,
    mult: number,
    pts: number,
    floor = 0,
    boostedBasic = false,
    profile = i,
    actualSkill = false,
  ) {
    const id = this.team[i].id,
      rating = Math.max(
        floor,
        this.rating(profile) + (actualSkill && this.f?.peak?.choice === 73 ? 40 : 0),
      )
    this.load.elationGate(i, rating)
    let amp = (this.e('1502', 6) ? 25 : 0) + (this.e('1503', 2) ? 15 : 0) + (this.e('1511', 1) ? 15 : 0)
    if (i === 0 && this.f?.peak?.choice === 82) amp += 50
    if (i === 0 && actualSkill) amp += this.f?.axiom?.leadJoyAmp ?? 0
    if (id === '1505' && this.e(id, 6))
      amp += 15 + Math.min(10, Math.floor(this.awardCount(i) / 100)) * 2
    if (id === '1506' && this.e(id, 6) && boostedBasic) amp += 50
    if (id === '1513' && this.e(id, 6)) amp += 25
    return elationBase(mult, rating, pts, amp)
  }
  joyStats(i: number) {
    const g = this.load.elationStats(i)
    return {
      ignore: g.ignore + (this.f?.peak?.choice === 53 ? 30 : 0) + (this.e('1502', 1) ? 20 : 0),
      vulnerability: g.vulnerability,
    }
  }
  get shred() {
    return (
      this.debuff.sum('ignore') +
      (this.e('1504') && this.bait >= 0 ? pct(this.u('1504'), 'skill', 3) : 0)
    )
  }
  get vuln() {
    const i = this.get('1512')
    return (
      this.debuff.sum('vuln') +
      (this.e('1504', 1) ? (this.f && this.f.hp <= this.f.target.hp * 0.5 ? 36 : 24) : 0) +
      (this.silver && this.e('1506', 1) ? 20 : 0) +
      (this.on('1515', '舞台') ? pct(this.u('1515'), 'ult', 1) : 0) +
      (i >= 0 && this.memo.active(i) && this.song ? pct(this.team[i], 'm03', this.song + 1) : 0)
    )
  }
  res(type: string) {
    const weak = this.e('1506', 6) && !this.f?.gauge.weak(type)
    return (
      (this.e('1504', 6) && this.bait >= 0 ? 20 : 0) +
      (this.furnace && this.e('1507', 1) ? 20 : 0) +
      (this.e('1506', 6) ? (weak ? (this.f?.foe.profile?.elemental[type] ?? 20) : 20) : 0)
    )
  }
  weak() {
    return this.e('1506', 6)
  }
  speed(i: number) {
    const u = this.team[i]
    const x =
      this.at(i).sum('spdPct') +
      (this.e('1502', 2) && this.on('1502', '爻光结界') ? 12 : 0) +
      (u.id === '1509' ? 10 * this.interest : 0)
    return (
      (u.c.spd *
        (x + (this.up && this.e('1513') && this.billed.length === 2 ? (this.x2 ? 25 : 15) : 0))) /
      100
    )
  }
  stats(i: number, a?: Action | 'dot') {
    const u = this.team[i],
      id = u.id,
      b = this.at(i)
    let { crit, cd, bonus, atkPct, atk, ignore, pen } = b.offense()
    if (this.e('1501')) {
      cd += Math.min(10, this.punchCount) * 8
      if (this.e('1501', 1)) pen += Math.min(10, this.punchCount) * 1.5
      if (this.up) ignore += this.x2 ? 20 : 15
    }
    if (this.e('1504')) cd += 40 + (a === 'follow' ? 80 : 0)
    if (this.e('1503', 6) && this.learning) pen += 20
    if (this.e('1507', 2) && (a === 'ult' || a === 'follow')) bonus += 75
    if (this.e('1507', 4) && this.furnace) bonus += 50
    if (this.e('1508') && (id === '1508' || id === '1015')) {
      atkPct += 150
      pen += 15
    }
    if (this.e('1509')) {
      const add = 20 + Math.min(100, Math.max(0, (u.c.maxEnergy ?? 0) - 140))
      cd += add
      atkPct += add
      if (this.e('1509', 6)) pen += 20
      if (id !== '1509' && this.e('1509', 1) && this.on('1509', '王来承认')) ignore += 30
    }
    if (this.e('1510')) {
      bonus += this.flagBonus
      if (this.nav?.empowered) {
        const owner = this.u('1510')
        if (id === '1510' || has(owner, 4)) pen += pct(owner, 'talent', 1)
        if (id === '1510') {
          cd += pct(owner, 'talent')
          if (has(owner, 4)) pen += 10
        }
      }
      if (this.nav?.mode === '裁决' && id === '1510')
        bonus += pct(u, '25', 7) + (a === 'ult' ? pct(u, '25', 9) : 0)
      if (this.nav?.mode === '歼破') {
        const owner = this.u('1510')
        cd += this.protocolCD + (a === 'skill' ? pct(owner, '26', 9) : 0)
      }
    }
    if (this.e('1512')) {
      if (this.e('1512', 2)) pen += 18
      if (this.music) ignore += pct(this.u('1512'), 'talent', 7) + this.tempo * 0.5
    }
    if (this.e('1515')) {
      if (this.on('1515', '舞台') && this.e('1515', 6)) pen += 20
      if (this.riffs) {
        bonus += 40 + (a === 'basic' ? this.riffs * pct(this.u('1515'), 'talent') : 0)
        if (this.e('1515', 2)) cd += 4 * this.riffs
      }
    }
    switch (id) {
      case '8009':
        crit += 15
        break
      case '1501':
        if (has(u, 6)) pen += 20
        break
      case '1502':
        cd += 60
        break
      case '1504':
        if (a === 'follow') bonus += 80 + this.greed * 10
        if (has(u, 6)) bonus += 4 * Math.min(30, this.gain)
        break
      case '1505':
        crit += 30
        if (has(u, 1)) pen += 20
        if (has(u, 2)) cd += 36
        if (has(u, 4)) ignore += 15
        if (this.up) ignore += this.x2 ? 24 : 10
        break
      case '1506': {
        const n = this.state[i].energy,
          threshold = Math.max(0, (100 - u.crit - crit) / 0.4)
        crit += Math.min(n, threshold) * 0.4
        cd += Math.max(0, n - threshold) * 0.8 + (this.up ? 40 : 0)
        break
      }
      case '1507':
        if (this.furnace) {
          crit += 20
          cd += 60
          bonus +=
            50 + (!this.team.some((x) => x.id !== id && x.c.path === '虚无') || a === 'ult' ? 75 : 0)
        }
        break
      case '1508':
        if (has(u, 2) && a === 'skill') bonus += 30
        if (has(u, 6)) pen += 20
        break
      case '1509':
        cd += Math.min(6, this.ever) * 25
        if (b.has('王来背负') && a === 'ult') bonus += pct(u, 'talent', 2)
        break
      case '1510':
        if (has(u, 6)) pen += 20
        break
      case '1511':
        if (this.up) {
          crit += this.x2 ? 20 : 12
          ignore += this.x2 ? 60 : 30
        }
        break
      case '1512':
        crit += 50
        if (this.music) bonus += pct(u, 'm03') + this.tempo * pct(u, 'm03', 1)
        break
      case '1513':
        cd += 48
        if (has(u, 1)) pen += 24
        break
      case '1514': {
        const sources = this.team.filter(
          (v, j) => i !== j && this.live(j) && (v.p.role === '辅助' || this.helper.has(j)),
        ).length
        cd += 64 * Math.min(2, sources)
        if (sources >= 2) bonus += 48
        break
      }
      case '1515':
        crit += 50
        cd += Math.min(200, 20 * Math.max(0, Math.floor((u.atk - 2000) / 200)))
        break
    }
    return { crit, cd, bonus, atk, atkPct, ignore, pen }
  }
  private amplify(i: number) {
    const id = this.team[i].id
    return id === '1502'
      ? has(this.team[i], 6)
        ? 2
        : 1
      : id === '1501' && this.up
        ? this.x2
          ? 2.2
          : 1.5
        : 1
  }
  private perform(i: number, points: number, source: string, factor = 1, main = false) {
    if (!this.live(i)) return
    const u = this.team[i],
      id = u.id
    const actualPunch = points
    const v = (k: number, key = '20') => pct(u, key, k)
    let r: FourthMove = {}
    switch (id) {
      case '1501':
        r = scatter(v(1), v(0), 20 + (has(u, 6) ? Math.min(20, Math.floor(points)) : 0), 20 / 3, 5 / 3)
        break
      case '1502':
        r = scatter(v(0), v(5), 5, 20, 5)
        break
      case '1503':
        r = { buffTo: -1, mult: 0 }
        break
      case '8009':
        r = {
          ...scatter(v(2) / this.n, v(1), 8, 20, 0),
          pattern: {
            ...wide,
            bounce: 8,
            extra: v(1) / (v(2) / this.n + 8 * v(1)),
            firstBounce: true,
            loss: 20,
            extraLoss: 0,
          },
        }
        r.hits = [...Array(8).fill(v(1) / r.mult!), v(2) / this.n / r.mult!]
        r.lossSplit = [...Array(8).fill(0), 1]
        break
      case '1505':
        r = group(v(1), 20)
        break
      case '1506':
        if (source === '开拓者指定') {
          r = { mult: 0, tag: '基础形态' }
          break
        }
        if (this.silver && has(u, 4)) points *= 6
        r = this.silver ? scatter(0, v(0, '21'), 6, 0, 10) : { mult: 0 }
        break
      case '1511':
        r = group(v(0), 10)
        break
      case '1513': {
        const strong =
          (main && this.fresh) || (source !== '开拓者指定' && has(u, 6) && this.glasses >= 2)
        if (strong) {
          const n = 10 + this.heated,
            per = (v(3, '21') * 10 + v(1, '21') * this.heated) / n
          r = scatter(v(0, '21'), per, n, 20, 5)
          r.tag = '全押'
          const weights = [
            ...Array(10).fill(v(3, '21') / r.mult!),
            ...Array(this.heated).fill(v(1, '21') / r.mult!),
          ]
          r.hits = [v(0, '21') / r.mult!, ...weights]
          r.pattern!.bands = weights
        } else r = scatter(v(0), v(2), 10, 10, 10 / 3)
        if (this.billed.length === 1 || (this.up && this.billed.length === 2 && this.e('1511')))
          r.actual = 'follow'
        break
      }
      default:
        return
    }
    if (source === '升格联动') r.tag = '升格联动'
    r.factor = factor * this.amplify(i)
    this.queue(i, shortName[id] + ' · 欢愉技' + (r.tag ? ' · ' + r.tag : ''), {
      ...r,
      joy: points,
      used: id === '1506' ? actualPunch : undefined,
      show: true,
      energy: extraMap[id],
      tag: r.tag ?? '欢愉技',
      group: main ? 'regular' : 'extra',
    })
    this.h.note?.('参演', source + ' · ' + u.c.name + ' · 计入 ' + points + ' 点')
  }
  private startShow(show: Show) {
    if (!show.fixed) this.h.overtake?.(true)
    this.stageTotal = 0
    const extra = this.f?.king?.ahaPunchline ?? (this.f?.peak?.choice === 60 ? 10 : 0)
    const livePunch = !show.fixed && this.f?.cfg.encounter?.rules?.liveShowPunch !== false
    if (extra > 0 && !show.vortex) {
      const prev = this.clock.punch
      this.punch(extra)
      if (!show.fixed) show.points += this.clock.punch - prev
      this.h.note?.(
        '捧腹大笑',
        '时刻开始时笑点 ' +
          prev +
          ' + ' +
          extra +
          ' = ' +
          this.clock.punch +
          (show.fixed
            ? '，本次按固定点数计伤'
            : livePunch
              ? '，参演时各自读取笑点'
              : '，本次参演按 ' + show.points + ' 点计伤'),
      )
    }
    this.load.aha(true)
    // 紧握中的角色仍在队里，但不参演。先固定名单，时刻结束救回也不能补领本次好活。
    const cast = this.cast
    const actors = cast.filter((i) => !this.f?.boss.away4(i))
    this.h.note?.(
      '阿哈时刻',
      show.source + ' · ' + show.points + ' 点 · ' + (show.fixed ? '不消耗实际笑点' : '结算本次笑点'),
    )
    for (const i of actors) this.h.clear(i)
    const arbitration = this.f?.peak?.choice === 43
    const storyCast = (!!this.f?.fiction?.hasAha || arbitration) && !show.vortex
    if (!storyCast && (show.vortex || !actors.length)) {
      const i = show.vortex && this.live(0) ? 0 : this.live(this.carry) ? this.carry : this.friends()[0]
      if (i !== undefined)
        this.queue(i, show.vortex ? '记忆紊流 · 欢愉技' : '阿哈 · 随机弹射', {
          ...(show.vortex ? group(100, 0) : scatter(0, 10, 10, 0, 0)),
          joy: show.points,
          tag: '舞台',
          energy: 0,
        })
    }
    // 到该角色参演时才读取强化态和目标数量，前面演员的效果已生效。
    const performances: (number | 'stage')[] = [...actors]
    if (storyCast) {
      const later = actors.findIndex((i) => billing[this.team[i].id] >= pureFictionElation.billing)
      performances.splice(later === -1 ? actors.length : later, 0, 'stage')
    }
    for (const performer of performances)
      this.jobs.push(() => {
        const size = this.jobs.length
        if (performer === 'stage') {
          const i = this.live(this.carry) ? this.carry : this.friends()[0]
          if (i !== undefined)
            this.queue(i, arbitration ? '欢愉瞬间 · 欢愉技' : '战熄潮平 · 欢愉技', {
              ...scatter(0, pureFictionElation.percentPerHit, pureFictionElation.hits, 0, 0),
              joy: show.points,
              factor: show.factor,
              tag: '舞台',
              show: true,
              element: '虚数',
              stageElation: true,
            })
        } else {
          // 开幕牌仍显示 show.points，上一位参演者可能已经获得了新笑点。
          this.perform(
            performer,
            livePunch ? this.clock.punch : show.points,
            show.source,
            show.factor,
            true,
          )
        }
        if (this.jobs.length > size) this.jobs.unshift(this.jobs.pop()!)
      })
    this.jobs.push(() => {
      // 王棋的揭秘发生在本次笑点结算后，救人奖励留给下一次时刻。
      if (!this.f?.king) this.h.finishShow()
      const distributed = show.fixed ? show.points : this.clock.punch
      const used = this.clock.finish(this.f?.boss.keepPunch4() ?? false)
      this.load.aha(false)
      this.f?.peak?.ahaEnd()
      if (this.f?.peak?.choice === 48)
        for (const i of this.friends()) this.h.charge(i, 0.1 * this.team[i].cap)
      this.boostSpeed = 0
      this.punchGate = false
      for (const i of actors) this.award(i, distributed)
      if (this.up && used > 0) this.punch(Math.floor(used * 0.1))
      if (this.f?.cfg.encounter?.rules?.ahaRefill) this.punch(cast.length, false, true)
      if (!show.fixed && this.h.relay?.thirdRelay && this.f?.bossPhase === 3) {
        this.thirdShows++
        if (this.thirdShows <= 2) {
          this.thirdFoxWindow = this.thirdFoxSkill = true
          this.thirdTrailSkill = this.thirdShows === 1
          this.closingPearlSkill = this.thirdShows === 2
        }
      }
      if (this.e('1501', 1)) this.punch(5)
      if (this.e('1501', 2)) {
        this.sparks += 2
        this.more(this.ids['1501'], '火花二魂')
      }
      if (this.f?.king) this.h.finishShow()
      // 时刻结算时已排队的狐狸先出手，追击新排入的一魂欢愉技在全队提前后结算。
      if (!show.fixed && this.f?.king?.deferOvertake) this.jobs.push(() => this.h.overtake?.(false))
      this.h.settled(
        show.source +
          ' · 消耗 ' +
          used +
          ' · 好活当赏 +' +
          distributed +
          ' · 剩余笑点 ' +
          this.clock.punch,
        !show.fixed,
      )
    })
  }
  next(): Extra3 | undefined {
    for (let guard = 0; guard < 64; guard++) {
      if (!this.jobs.length) {
        const show = this.clock.take()
        if (!show) return
        this.startShow(show)
      }
      const job = this.jobs.shift()
      if (typeof job === 'function') {
        job()
        continue
      }
      if (job && this.live(job.slot)) return job
    }
    throw Error('欢愉结算队列未收敛')
  }
  private addGreed(n: number) {
    const prev = this.greed
    this.greed = Math.min(this.e('1504', 2) ? 18 : 12, this.greed + n)
    this.gain += this.greed - prev
  }
  private excite(n: number) {
    this.ever += n
    this.interest = Math.min(10, this.interest + n)
    if (this.interest >= 10) this.reign = true
  }
  private heat(n: number) {
    const i = this.get('1513')
    if (i < 0) return
    this.heated = Math.min(has(this.team[i], 2) ? 50 : 30, this.heated + n)
    const next = Math.min(
      Math.floor(this.heated / 10),
      has(this.team[i], 2) ? 5 : has(this.team[i], 1) ? 3 : 1,
    )
    while (this.heatProcs < next) {
      this.heatProcs++
      this.jobs.push(() => {
        this.perform(i, 20, '热意')
        this.fresh = true
      })
    }
  }
  private biteGain(n: number) {
    if (!this.e('1514')) return
    const over = Math.min(Math.max(0, this.bite + n - 6), 2 - this.overflowBite)
    this.bite = Math.min(6, this.bite + n)
    if (over > 0) {
      this.h.advance(this.ids['1514'], 10 * over)
      this.overflowBite += over
    }
  }
  private sharkHit() {
    const i = this.get('1514')
    if (i < 0) return
    this.queue(i, '鲨牙布 · 追击', {
      tag: '鲨牙布',
      actual: 'follow',
      aim: this.focusKey(this.scar) >= 0 ? this.focusKey(this.scar) : this.strongest(),
      mult: pct(this.team[i], 'talent'),
      energy: 5,
      toughness: 10,
    })
  }
  private bandSpeed() {
    const i = this.get('1512'),
      m = this.memo.get(i)
    if (!m) return
    m.charge = this.song
    m.baseSpeed = this.music
      ? 1.8 *
        (this.team[i].spd + this.team[i].c.spd * (this.e('1512', 4) ? 0.2 + this.tempo * 0.005 : 0))
      : 0
  }
  private recruit() {
    const i = this.get('1512')
    if (i < 0 || !this.memo.active(i)) return
    const n = this.tempo >= 12 ? 3 : this.tempo >= 6 ? 2 : 1
    while (this.song < n) {
      this.song++
      this.h.note?.('晴空乐手', ['', '贝茜', '啾米', '派丁'][this.song] + ' 登台')
    }
    if (this.song === 3 && !this.music) {
      this.fever = 10000 / 140
      this.h.clear(i)
      if (this.e('1512', 4)) this.tempo = Math.min(50 + 20 * Number(this.e('1512', 2)), this.tempo + 12)
      if (this.e('1512', 6) && this.firstFever) this.h.charge(i, 140)
      this.firstFever = false
      const m = this.memo.get(i)!
      for (const k of ['冻结', '控制', '禁锢']) m.buff.clear(k)
      m.buff.set('Fever', 999)
      m.gap = 10000
    }
    this.bandSpeed()
  }
  openingAttack(i: number) {
    // 秘技先攻有攻击事件，但没有常规施放技能的标记，不触发二魂额外气氛。
    if (this.e('1512')) this.lively(i, 1, false)
  }
  private lively(i: number, n: number, skillUse = true) {
    const j = this.get('1512')
    if (j < 0 || (this.music && i === j && !this.memo.active(j))) return
    const x = has(this.team[j], 2)
    if (!this.pulse) {
      if (this.rhythm) {
        this.rhythm--
        this.h.charge(j, 3)
      }
      if (x && skillUse) n += 2
      this.pulse = true
    }
    this.tempo = Math.min(x ? 70 : 50, this.tempo + n)
    if (this.team[i].atk > this.team[j].atk)
      this.at(i).set('律动加攻', 2, { atk: this.max(j) * (0.16 + 0.004 * this.tempo) })
    else this.at(i).set('律动暴伤', 2, { cd: 40 + this.tempo * 1.5 })
    this.recruit()
  }
  bandMove(m: Spirit): FourthMove {
    const u = this.team[m.owner]
    return {
      memo: m,
      turn: true,
      kind: 'skill',
      tag: '乐手',
      music: true,
      energy: 0,
      flat: m.max * val(u, 'm01', 1) * (has(u, 6) ? 2 : 1),
      pattern: wide,
      toughness: 10,
    }
  }
  private forgeUp(n: number) {
    const i = this.get('1507')
    if (i < 0 || !this.furnace) return
    const cost = has(this.team[i], 2) ? 7 : 9
    this.forge += n
    if (this.forge >= cost && (!this.f || this.f.life.hp[i] > 1)) {
      this.forge -= cost
      this.h.scaled(i, 25)
      const u = this.team[i]
      this.queue(i, '万淬心 · 追加战技', {
        ...scatter(pct(u, 'skill'), pct(u, 'skill', 2), 4, 10, 5),
        hpScale: true,
        actual: 'follow',
        tag: '万淬心',
        energy: 30,
      })
    }
  }
  private endForge() {
    this.furnace = false
    this.timer = Infinity
    this.forge = 0
    const i = this.get('1507')
    if (i >= 0) this.state[i].energy = Math.max(120, this.state[i].energy)
  }
  private field(i: number) {
    this.at(i).set('爻光结界', 3)
    this.punch(3)
  }
  private echoes(i: number) {
    const u = this.team[i]
    this.at(i).set('乐章', 3)
    this.buffAll('乐章加攻', 3, {
      atk: u.atk * (val(u, 'skill') + (has(u, 2) ? 0.12 : 0)) + val(u, 'skill', 1),
    })
  }
  // 跨波续射及同一行动点已经预约的动作先结算，再执行波初免费战技。
  applyNavigatorTechnique() {
    if (!this.pendingNavigator || this.nav?.beams) return
    this.pendingNavigator = false
    const i = this.get('1510')
    if (i < 0 || !this.live(i)) return
    this.navigator(i)
    this.load.navigatorTechnique(i)
    this.h.scaled(i, 30)
  }
  get queuedAssist() {
    const job = this.jobs[0]
    return (
      !!job && typeof job !== 'function' && 'assistFrom' in job.third && job.third.assistFrom === '裁决'
    )
  }
  // 忆灵可获得队伍光环；技能专属暴伤不传回迷迷的常驻面板。
  get protocolCD() {
    return this.nav?.mode === '歼破' && this.e('1510') ? pct(this.u('1510'), '26', 7) : 0
  }
  get flagBonus() {
    return this.e('1510') && this.on('1510', '领航旗语') ? pct(this.u('1510'), 'skill') : 0
  }
  private navigator(i: number) {
    this.at(i).set('领航旗语', 3)
    this.nav?.refill()
  }
  private teach(i: number, j: number, charges: number) {
    if (i === j) return
    this.pearl = j
    this.learning = charges
    this.pearlReady = this.team[j].c.path === '欢愉'
  }
  private partyHeal(i: number, amount: number, lowest = false) {
    if (!this.f) return
    for (const j of this.friends()) this.f.life.heal(i, j, amount, 'skill')
    for (const m of this.memo.all()) this.memo.restore(m.owner, amount, i)
    const j = this.f.life.lowest()
    if (lowest && j >= 0) this.f.life.heal(i, j, amount, 'skill')
  }
  private def(i: number) {
    return this.f?.life.defense(i) ?? this.team[i].def
  }
  open() {
    this.ready = true
    // 在秘技和队友转入好活之前结算入场资源，换波不重复。
    for (const i of this.billed) {
      const id = this.team[i].id
      // 绯英的初始能量已在能量条上，只触发一次天赋。单次累计上限和回转保护沿用 energy。
      if (id === '1505' && this.live(i)) this.energy(i, this.state[i].energy)
      if (id === '1506' || id === '1511') this.state[i].energy = 0
      if (id === '1511') {
        if (this.e(id, 1)) this.wish(5)
        this.h.advance(i, 30)
      }
    }
    // 命途初始的 20 点独立授予本人。绯英可由这批好活回能，不能再反向生成一批好活。
    for (const i of this.billed) this.award(i, 20, false, true)
    this.punch(this.billed.length)
    const initiator = this.f?.cfg.encounter?.initiator
    const opener = initiator
      ? this.team.findIndex((u) => u.id === initiator)
      : this.team.findIndex((u) => this.tech.has(u.id) && techniques[u.id]?.kind === 'attack')
    for (const [i, u] of this.team.entries()) {
      const id = u.id,
        t = this.tech.has(id)
      switch (id) {
        case '1501':
          if (t) this.h.point(2)
          break
        case '1502':
          if (t) {
            this.field(i)
            this.h.scaled(i, 30)
          }
          break
        case '1503':
          if (t) {
            this.award(i, 20)
            this.teach(i, opener >= 0 ? opener : this.select(i, true), 2)
          }
          break
        case '1504':
          if (t) this.ammo++
          break
        case '1505':
          if (t) this.award(i, 20)
          break
        case '1507':
          this.state[i].energy = Math.max(120, this.state[i].energy)
          if (t) this.at(i).set('煞火嘲讽', 2, { reduce: 90 })
          break
        case '1508':
          if (t) this.stones += 10
          this.at(i).set('宝石加速', 3, { spdPct: 20 })
          break
        case '1509':
          this.excite((has(u, 2) ? 5 : 0) + (t ? 3 : 0))
          break
        case '1511':
          if (t) this.clock.extra(20, '星神秘技')
          break
        case '1512':
          if (t) {
            this.h.advance(i, 20)
            this.tempo = 6
            this.buffAll('开场欢歌', 2, { bonus: 30 })
          }
          break
        case '1513':
          if (t) {
            this.heat(2)
            this.award(i, 20)
          }
          break
        case '1514':
          this.shark = 50
          if (t) {
            this.biteGain(3)
            this.h.scaled(i, 10)
          }
          break
        case '1515':
          if (t) {
            this.echoes(i)
            this.h.scaled(i, 30)
          }
          if (has(u, 6)) this.riff(10, i)
          break
        case '8009':
          if (t) {
            const high = favorableProc(this.f?.cfg, 'trailblazerOpening', 0.2, this.rand(11))
            this.buffAll('开怀', 3, { elation: high ? 30 : 20 })
          }
          break
      }
    }
    for (const i of this.friends()) this.load.elationGate(i, this.rating(i))
  }
  wave(first = false) {
    this.foe.clear()
    this.bait = -1
    this.scar = -1
    if (!first && this.f?.cfg.encounter?.waveRule !== 'continuous') this.clock.gap = 10000
    this.beforeAttack()
    if (this.e('1511', 6)) this.all(() => this.limitHP())
    if (this.e('1510') && this.tech.has('1510')) {
      this.pendingNavigator = true
      if (!first && this.nav?.beams) this.at(this.ids['1510']).clear('领航旗语')
      else this.applyNavigatorTechnique()
    }
    if (this.e('1506') && this.tech.has('1506')) this.card(2, 99)
  }
  beforeAttack() {
    if (!this.f) return
    if (this.e('1504') && this.focusKey(this.bait) < 0)
      this.bait = this.f.foes[this.strongest(true)]?.instance ?? -1
    if (this.e('1514') && this.focusKey(this.scar) < 0)
      this.scar = this.f.foes[this.strongest()]?.instance ?? -1
  }
  enter(i: number) {
    const b = this.at(i),
      id = this.team[i].id
    const keys = ['爻光结界', '欢愉万相', '乐章', '舞台', '领航旗语', '特邀嘉宾', '切分音']
    if (this.navigatorActive() && this.nav!.start(i, id === '1510', this.on('1510', '领航旗语'))) {
      this.h.scaled(i, 5)
      this.h.note?.('领航旗语', '刷新助战额度后达到上限 · 基础回能 5')
    }
    b.enter(keys)
    for (const k of keys) b.tick(k)
    if (id === '1511' && !this.up) {
      const wolf = this.get('1506')
      if (wolf >= 0) this.state[wolf].energy = Math.min(this.state[wolf].energy, this.cap(wolf)!)
    }
    this.grants[i].enter()
    if (i === this.chosen) {
      this.wish(1)
      this.h.note?.('欢愉令使', this.team[i].c.name + '回合开始，星神获得 1 点愿力')
    }
    if (id === '1503') this.pearlCount = 0
    if (this.e('1503') && this.pearlCount < 50) {
      this.pearlCount += 5
      this.award(this.ids['1503'], 5)
    }
    if (id === '1514' && this.e(id, 1)) this.biteGain(4)
    if (id === '1515' && !b.has('切分音')) this.riffs = 0
  }
  leave(i: number) {
    this.at(i).leave()
    this.expireAward(i, this.grants[i].leave())
    if (this.team[i].id === '1508') this.tandem = true
    if (this.team[i].id === '1514') {
      this.overflowBite = 0
      this.nextFeast(i)
    }
  }
  enemyEnter() {
    this.debuff.enter()
  }
  enemyLeave() {
    this.debuff.leave()
  }
  spent(i: number, n: number, recovery = false) {
    if (!this.ready || n <= 0) return
    if (this.e('1508')) {
      this.stones = Math.min(999, this.stones + n)
      if (i >= 0 && this.team[i]) {
        const b = this.at(i),
          add = i === this.ids['1508'] && this.e('1508', 4) && b.has('宝石暴伤')
        b.set('宝石暴伤', 2, { cd: pct(this.u('1508'), 'talent', 2) * (add ? 2 : 1) })
      }
    }
    if (!recovery && this.silver && this.e('1506') && this.awardCount(this.ids['1506']) > 0)
      for (let k = 0; k < n; k++)
        if (this.rand(33) < this.cards) {
          this.cards *= 0.2
          this.card()
        }
  }
  private card(type = Math.floor(this.rand(67) * 3), cost?: number) {
    const i = this.get('1506')
    if (i < 0) return
    this.queue(i, '头号补给 · ' + ['大剑', '炸弹', '味豆'][type], {
      ...group(pct(this.team[i], 'ult', 2) / this.n, 0),
      joy: cost ?? this.awardCount(i),
      tag: '盲盒' + type,
      energy: 0,
    })
  }
  private riff(n: number, i: number) {
    this.riffs = Math.min(10, this.riffs + n)
    this.at(i).set('切分音', 3)
  }
  private nextFeast(i: number) {
    if (this.feast > 0) {
      this.feast--
      this.biteGain(6)
      this.more(i, '狂宴时刻')
    }
  }
  private navigatorActive() {
    const j = this.get('1510')
    if (j < 0 || !this.nav) return false
    const cast = this.get('1407')
    return !(cast >= 0 && this.memo.active(cast))
  }
  navigatorFrame() {
    return this.nav?.frame(this.at(this.ids['1510']).duration('领航旗语'), this.navigatorActive())
  }
  fieldAllows(id: string) {
    if (!this.nav) return true
    const active = this.navigatorActive()
    return id === '1510' ? active && !this.nav.beams : !active || !['1407', '1408'].includes(id)
  }
  private sendAssist(from: AssistUse) {
    const i = this.get('1510')
    if (i < 0 || !this.nav) return
    const { front, part, n, energy } = this.nav.attack(from)
    this.queue(i, '拓星者 · 助战' + (from === '本人' || from === '队友' ? '' : ' · ' + from), {
      ...scatter(front, part, n, 10, 5),
      assist: true,
      assistFrom: from,
      tag: '助战',
      energy,
      universal: 1,
      offField: true,
    })
  }
  askAssist(i: number, manual?: boolean) {
    const j = this.get('1510'),
      nav = this.nav
    if (!nav || j < 0 || !this.navigatorActive() || this.blocked(i)) return
    const u = this.team[i]
    const ai = auto4Assist(this.team, i, j, {
      smart: this.smart,
      charges: nav.charges,
      provided: nav.provided,
      flag: this.on('1510', '领航旗语'),
      sp: this.h.sp(),
      available: (k) =>
        this.live(k) &&
        !this.f?.life.hooks.absent?.(k) &&
        !this.blocked(k) &&
        !this.f?.boss.gripped(k) &&
        (k === j || this.f?.life.hooks.canAct?.(k) !== false),
      beforeNext: (k) => this.state[k].gap / this.h.speed(k) < this.state[j].gap / this.h.speed(j),
    })
    if (!(manual ?? ai.use)) return
    const from = nav.use(i, u.id)
    if (!from) return
    const again = i !== j && (has(this.team[j], 2) || isTrailCompanion(u.id))
    this.sendAssist(from)
    if (i !== j) this.h.charge(i, val(this.team[j], 'talent', 2))
    this.h.note?.(
      '助战指令',
      u.c.name + ' → 姬子·启行 · 余 ' + nav.charges + ' 次' + (again ? ' · 追加回合' : ''),
    )
    return { again, reason: ai.reason }
  }
  resumeOrbit() {
    const i = this.get('1510')
    if (i < 0 || !this.nav?.beams || this.f?.done) return
    this.h.note?.('跨场接续', '拓星者 · 剩余光束 ' + this.nav.beams + ' 次')
    this.queue(i, '拓星者 · 接续轨道脉冲', { ...this.nav.orbit(true), actual: 'ult' })
    this.jobs.unshift(this.jobs.pop()!)
  }
  actionStart() {
    this.pulse = false
    this.extraBlade = false
  }
  loss(i: number, n: number, kind: string) {
    if (this.furnace && this.team[i]?.id === '1507' && n > 0 && !this.extraBlade && this.e('1507', 6)) {
      this.extraBlade = true
      this.forgeUp(1)
    }
  }
  kill(i: number, follow: boolean) {
    if (this.team[i]?.id === '1504' && follow) this.addGreed(1)
  }
  shield(source: number, i: number) {
    if (source === i) return
    if (i === this.get('1511') && !this.wishLock) {
      this.wishLock = true
      this.wish(1)
    }
    if (i === this.get('1512')) this.rhythm = 12
    if (i === this.get('1514')) this.helper.add(source)
    if (this.e('1512') && !this.pulse) this.lively(source, 1)
  }
  hit(i: number) {
    if (this.furnace && i === this.get('1507')) {
      this.brand()
      this.forgeUp(1)
      return true
    }
    return false
  }
  private brand() {
    const i = this.get('1507')
    if (i < 0) return
    this.debuff.set('煞火缠身', 2, {
      ignore: pct(this.team[i], 'ult', 6),
      vuln: pct(this.team[i], 'ult', 3),
    })
    this.h.inflict?.(i)
    this.load.defenseDown(i)
  }
  get pearlReduction() {
    if (!this.e('1503')) return 0
    return this.f?.cfg.encounter?.rules?.pearlLowReduction ? 15 : pct(this.u('1503'), 'talent', 3)
  }
  reduce(i: number) {
    const base = Math.max(this.at(i).sum('reduce'), this.furnace && this.team[i].id === '1507' ? 50 : 0)
    if (this.f?.cfg.encounter?.rules?.pearlPerHit !== false) return base
    return base + ((this.f?.life.fraction(i) ?? 1) <= 0.5 ? this.pearlReduction : 0)
  }
  divert(n: number) {
    if (!this.e('1503') || n <= 0) return n
    const v = Math.min(this.guard, n * val(this.u('1503'), 'talent', 1))
    this.guard -= v
    // 真珠消耗的抵御值也是结束的好活。按实扣值结算绯英「开不败」，
    // 避免把超出抵御上限或穿透抵御的伤害也转成好活。
    if (v > 0) this.expireAward(this.ids['1503'], v / 200)
    return n - v
  }
  rescue(i: number) {
    if (!this.f) return false
    if (this.furnace && this.team[i].id === '1507') {
      this.endForge()
      this.f.life.hp[i] = this.max(i) * 0.5
      return true
    }
    if (this.pearlSave && this.e('1503', 1)) {
      this.pearlSave--
      this.f.life.hp[i] = this.max(i) * 0.5
      return true
    }
    return false
  }
  blocked(i: number) {
    return this.team[i].id === '1512' && this.music
  }
  protected(i: number) {
    return this.blocked(i) || (this.team[i].id === '1506' && this.silver)
  }
  hasSummon(i: number) {
    return this.team[i].id === '1514'
  }
  pull(i: number) {
    if (this.hasSummon(i)) this.shark = 0
  }
  get sparkFirst() {
    return !this.smart && this.extra[0]?.label === '火花二魂' && this.live(this.extra[0].i)
  }
  sparkleTarget(i: number) {
    if (this.smart || this.team[i].id !== '1306') return
    const list = this.friends().filter((j) => j !== i && !this.f?.boss.gripped(j))
    return auto4Recipient(this.team, i, list, {
      preferred: this.carry,
      attack: this.h.atk,
      gilSkill: this.reign,
      boostedRin: !!this.shadow || this.stones >= 15 || this.h.sp() >= 7,
    })
  }
  canUlt(i: number) {
    const id = this.team[i].id
    if (id === '1506' && this.silver) return false
    const ally =
      id === '1503' || id === '1512'
        ? this.friends().some((j) => j !== i && !this.f?.boss.gripped(j))
        : true
    if (!ally) return false
    return this.smart || auto4Ult(id, { transformed: this.silver, energy: this.state[i].energy, ally })
  }
  aim(id: string, action: Action) {
    if (!this.smart && this.f && this.team[this.ids[id]]?.c.release.startsWith('4.'))
      return auto4Target(this.f, id, action, {
        bait: this.focusKey(this.bait),
        scar: this.focusKey(this.scar),
        enhanced: this.bite >= 3,
      })
    const k = id === '1504' ? this.bait : id === '1514' ? this.scar : -1
    const j = this.focusKey(k)
    return j === -1 ? undefined : j
  }
  decision(i: number, sp: number, reserveHeal = false) {
    const u = this.team[i],
      id = u.id,
      b = this.at(i)
    const relay = this.h.relay
    if (relay) {
      if (relay.thirdRelay && this.f?.bossPhase === 3) {
        if (id === '8009' && this.thirdShows === 0 && this.trailCasts === 2)
          return { skill: sp > 0, reason: '三阶段用战技争取欢笑领先并积攒能量' }
        if (id === '8009' && this.thirdShows === 1 && this.pearlCasts === 5)
          return { skill: sp > 0, reason: '底本额外回合与接续的自然回合都用战技' }
        if (id === '1503' && this.closingPearlSkill && this.thirdShows === 2)
          return { skill: sp > 0, reason: '真珠用战技分配好活，为绯英补能' }
        if (id === '1503' && this.thirdShows < 2 && this.learning)
          return { skill: false, reason: '三阶段前两次自然时刻前用临摹强化普攻' }
        if (id === '1511' && this.thirdShows <= 2)
          return { skill: sp > 0, reason: '三阶段配合绯英爆发指定令使' }
        if ((id === '1505' && this.thirdFoxSkill) || (id === '8009' && this.thirdTrailSkill))
          return { skill: sp > 0, reason: '欢笑反超后优先战技' }
      }
      if (relay.controlFeast && this.f?.king?.beforeFeast) {
        const boss = this.f.foes[this.f.bossSlot]
        if (id === '1505' && this.f.king.controlFinish(boss.hp, boss.target.hp))
          return { skill: false, reason: '饕噬前普攻控伤，保留战技点' }
        if (id === '1503' && this.learning) return { skill: false, reason: '饕噬前用临摹强化普攻' }
        if (id === '8009' && this.pearlCasts === 3 && this.credit?.slot === i)
          return { skill: false, reason: '欢愉主额外回合普攻控伤，回收战技点' }
      }
      if (id === '1503' && this.learning && this.pearlCasts <= 1)
        return { skill: false, reason: '临摹强化普攻，保留战技点' }
      if (id === '8009' && (this.credit?.slot === i || this.trailFollow)) {
        const spend = this.credit?.slot === i ? relay.trailSkillFirst : !relay.trailSkillFirst
        return { skill: sp > 0 && spend, reason: '底本额外回合和自然回合分配战技点' }
      }
      if (
        (id === '1511' && this.ahaSkills < 2) ||
        (id === '1505' && this.credit?.slot === i) ||
        (id === '8009' && this.up && this.trailCasts === 1)
      )
        return { skill: sp > 0, reason: '升格联动，优先使用战技' }
    }
    if (!this.smart) {
      const target = id === '1511' ? this.select(i, true) : -1
      const active =
        id === '1502'
          ? b.has('爻光结界')
          : id === '1507'
            ? this.furnace
            : id === '1509'
              ? this.reign
              : id === '1510'
                ? b.has('领航旗语')
                : id === '1512'
                  ? this.memo.active(i)
                  : id === '1515' && b.has('乐章')
      const enhanced =
        id === '1506'
          ? this.silver
          : id === '1508'
            ? !!this.shadow || this.stones >= 15 || sp >= 7
            : id === '1514' && this.bite >= 3
      const lowHP = auto4Reserve(this.f, i)
      return auto4Skill(u, sp, {
        reserveHeal,
        sparks: this.sparks,
        active,
        enhanced,
        lowHP,
        learning: this.learning,
        canSpendHP: (this.f?.life.hp[i] ?? 2) > 1,
        target: target >= 0 && target !== i ? this.team[target].c.name : undefined,
        marked:
          id === '1504' &&
          this.aim(id, 'skill') === this.focusKey(this.bait) &&
          this.focusKey(this.bait) >= 0,
      })
    }
    let yes = sp > 0,
      reason = '攻击或补充资源'
    switch (id) {
      case '1501':
        yes = sp + this.sparks > 0
        reason = yes ? '互动至点数耗尽或达到二十次' : '资源用尽'
        break
      case '1502':
        yes &&= !b.has('爻光结界')
        reason = yes ? '展开爻光结界' : '结界内普攻回点'
        break
      case '1503':
        yes &&= !this.learning && this.guard < 4000
        reason = '检查临摹次数与剩余抵御值'
        break
      case '1506':
        yes &&= !this.silver
        reason = this.silver ? '无敌玩家强化普攻' : '积累隐藏分'
        break
      case '1507':
        yes = this.furnace && (this.f?.life.hp[i] ?? 2) > 1
        reason = yes ? '无量忿怒消耗生命' : '普攻蓄能'
        break
      case '1508':
        yes = !!this.shadow || this.stones >= 15 || sp >= 7 || sp > 1
        reason = '按宝石与剩余战技点选技'
        break
      case '1509':
        yes = this.reign
        reason = yes ? '兴致已满，强制战技' : '兴致不足，强制普攻'
        break
      case '1510':
        yes &&= !b.has('领航旗语')
        reason = '检查助战次数和旗语'
        break
      case '1511':
        yes &&= this.chosen < 0 || sp >= 2
        reason = '授予欢愉令使并联动追击'
        break
      case '1514':
        yes &&= this.bite < 3
        reason = '三点咬合力可启动强化普攻'
        break
      case '1515':
        yes &&= !b.has('乐章')
        reason = '检查强化普攻与乐章'
        break
    }
    if (
      this.smart &&
      sp === 1 &&
      this.carry !== i &&
      u.p.role === '输出' &&
      u.p.skillCost !== 0 &&
      id !== '1501'
    )
      yes = false
    return { skill: yes, reason: reason + (this.smart ? '（智能）' : '（拟合）') }
  }
  private dealPearl(i: number, kind: 'skill' | '08' | '10') {
    if (!this.f) return
    const u = this.team[i]
    this.partyHeal(
      i,
      kind === 'skill'
        ? this.def(i) * val(u, 'skill', 1) + val(u, 'skill', 2)
        : this.def(i) * 0.08 + 160,
      true,
    )
    for (const j of this.friends()) this.h.clean(i, j)
  }
  private turnAha = false
  private prepare(i: number, r: FourthMove) {
    const u = this.team[i],
      id = u.id
    if (r.show) {
      this.load.elationSkill(
        i,
        id +
          '-' +
          (r.tag === '全押' || (id === '1506' && this.silver && r.tag !== '基础形态') ? '21' : '20'),
        id === '1503',
      )
      if (id === '1502')
        this.all(() => {
          this.h.inflict?.(i)
          this.debuff.set('凶星低语', 3, { vuln: pct(u, '20', 2) })
          this.load.inflict(i)
        })
      if (id === '8009') {
        if (has(u, 4))
          this.all(() => {
            this.debuff.set('欢愉易伤', 2, { vuln: 10 })
            this.h.inflict?.(i)
          })
        if (has(u, 6)) this.at(i).set('欢愉暴伤', 3, { cd: 100 })
      }
    }
    if (r.tag === '狐狸')
      this.all(() => {
        this.debuff.set('狐狸老师', 3, { vuln: 12 })
        this.h.inflict?.(i)
      })
    if (r.tag === '万淬心') this.f?.life.lose(i, this.max(i) * 0.1)
    if (r.assist) {
      this.load.assistSkill(i)
      this.nav?.launchAssist()
      if (has(u, 6)) r.bonus = 75
      if (has(u, 2)) r.factor = 1.3
    }

    if (r.tag === '零号潜游') this.enhanced(i, r, true)
    if (r.tag === '高歌' && has(u, 4)) r.factor = 1.6
    if (this.e('1515') && (r.mult || r.flat) && !r.show)
      this.riff(r.actual === 'basic' ? 2 : 1, this.ids['1515'])
  }
  private enhanced(i: number, r: FourthMove, forced = false) {
    const u = this.team[i],
      n = forced ? 6 : this.bite
    const shots = n - 3,
      front = pct(u, '08'),
      part = pct(u, '08', 2)
    const volley = scatter(front, part, shots, 20, 0)
    this.scar = this.enemy
    Object.assign(r, volley, {
      used: n,
      actual: 'basic',
      label: forced ? '零号连线 · 冰海潜游式' : '冰海潜游式',
      boosted: true,
      cost: 0,
      pen: (has(u, 1) ? 20 : 0) + (has(u, 6) ? 20 : 0),
      ignore4: has(u, 4) ? 24 : 0,
      cd: this.at(i).has('冰海暴伤') ? 40 : 0,
    })
    r.pattern = { ...volley.pattern, all: false, splash: pct(u, '08', 1) / front, loss: 10 }
    this.at(i).clear('冰海暴伤')
    if (!forced) this.bite = 0
  }
  private prizes = new SparxiePrizes()
  private traps(i: number) {
    const u = this.team[i]
    let n = 0,
      paid = 0,
      red = 0
    while (n < 20 && (this.sparks > 0 || this.h.sp() > 0)) {
      if (this.sparks) {
        this.sparks--
        this.h.pay(i, 1)
        if (has(u, 2)) {
          this.spentSparks = Math.min(4, this.at(i).has('爆点暴伤') ? this.spentSparks + 1 : 1)
          this.at(i).set('爆点暴伤', 2, { cd: this.spentSparks * 10 })
        }
      } else {
        this.h.point(-1)
        this.h.pay(i, 1)
      }
      paid++
      n++
      // 礼物没有完整公开分布。将基础概率和连续未中保护从其他角色随机流中独立出来。
      const chance = val(u, 'skill', 1) / 100
      const favor = chance > 0 && outlook(this.f?.cfg)?.events.has('sparxiePrize')
      const success = red < 3 && this.prizes.draw(favor ? 1 : chance, () => this.rand(1501))
      if (success) {
        red++
        this.h.point(2)
        this.punch(2 + (this.up ? Math.min(this.x2 ? 12 : 8, Math.floor(this.awardCount(i) / 10)) : 0))
      } else {
        this.punch(1)
      }
    }
    this.h.note?.('互动陷阱', n + ' 次 · 红红火火 ' + red + ' 次 · 剩余战技点 ' + this.h.sp())
    return { n, paid }
  }
  move(i: number, a: Action, job: FourthMove | undefined): FourthMove | undefined {
    const u = this.team[i],
      id = u.id,
      b = this.at(i),
      skill = a === 'skill',
      ult = a === 'ult',
      basic = a === 'basic'
    if (job) {
      if (job.tag === '狐狸' && this.f?.cfg.encounter?.rules?.foxFollowStart !== false)
        job.bonusAward = this.awardCount(i)
      this.prepare(i, job)
      return job
    }
    if (this.e('1515') && (basic || u.p[a as 'skill'] || (skill && id === '1501')))
      this.riff(basic || (id === '1501' && skill) ? 2 : 1, this.ids['1515'])
    if (!u.c.release.startsWith('4.')) return
    const r: FourthMove = {
      cost: basic ? -1 : skill ? (u.p.skillCost ?? 1) : 0,
      mult: basic ? u.p.basic : skill ? u.p.skill : u.p.ult,
      toughness: basic ? 10 : skill ? 20 : 30,
    }
    // 战技伤害快照和战场实时领先状态分开。临时笑点参与计伤，是否影响领先另行判断。
    if (skill && (id === '8009' || id === '1505') && this.f?.cfg.encounter?.rules?.joySkillStart) {
      r.skillStart = { punch: this.punchCount }
      if (id === '8009') r.skillStart.award = this.trailSkillAward(i)
      if (this.f.king) this.f.king.attackPunch = r.skillStart.punch
    }
    const set = (x: FourthMove) => Object.assign(r, x)
    const support = (j = -1) => set({ mult: 0, toughness: 0, buffTo: j })
    const splash = (ratio: number, loss = 10) => ({ splash: ratio, loss })
    let k = this.select(i, true)
    if (this.h.relay) {
      let target: string | undefined
      const feast = this.h.relay.controlFeast && this.f?.king?.beforeFeast
      const third = this.h.relay.thirdRelay && this.f?.bossPhase === 3
      if (id === '1503' && ult) {
        target = [
          '8009',
          '1505',
          feast ? '8009' : undefined,
          third ? '8009' : undefined,
          third ? '8009' : undefined,
        ][this.pearlCasts++]
      }
      if (third && (basic || skill)) {
        if (id === '1503') this.closingPearlSkill = false
        if (id === '1505') this.thirdFoxSkill = false
        if (id === '8009') this.thirdTrailSkill = false
      }
      if (id === '1511' && skill)
        target = third && this.thirdShows <= 2 ? '1505' : ['1505', '8009'][this.ahaSkills++]
      if (id === '8009') {
        if (ult) {
          this.trailCasts++
          if (
            this.trailCasts === 1 ||
            feast ||
            (third && (this.trailCasts === 3 || this.trailCasts === 4))
          )
            target = '1511'
        }
        if (skill || basic) this.trailFollow = !feast && !third && this.credit?.slot === i
      }
      if (target) {
        const j = this.ids[target]
        if (this.friends().includes(j) && !this.f?.boss.gripped(j)) k = j
      }
    }
    switch (id) {
      case '1501':
        if (skill) {
          const { n, paid } = this.traps(i)
          set({
            label: '直播连线 · 互动 ' + n + ' 次',
            cost: -1,
            traps: n,
            paid4: paid,
            actual: 'basic',
            energy: 40,
            boosted: true,
            mult: pct(u, '08') + n * pct(u, '09', 3),
            toughness: 10,
            pattern: splash(0.5, 5),
          })
        }
        if (ult) {
          this.punch(2 + [0, 2, 4, 8, 8][this.billed.length] + (has(u, 4) ? 5 : 0))
          this.sparks += this.billed.length >= 3 ? 4 : 1
          if (has(u, 4)) b.set('直播欢愉', 3, { elation: 36 })
          set(group(pct(u, 'ult', 1) + this.rating(i) * val(u, 'ult', 2), 20))
        }
        break
      case '1502':
        if (basic) {
          r.pattern = splash(val(u, 'basic', 1) / val(u, 'basic'), 5)
          if (b.has('爻光结界')) this.punch(3)
        }
        if (skill) {
          support()
          this.field(i)
        }
        if (ult) {
          support()
          this.punch(5)
          this.buffAll('万籁穿透', 3, { pen: pct(u, 'ult', 1) })
          this.clock.extra(has(u, 1) ? 40 : 20, '爻光终结技', false, has(u, 4) ? 1.5 : 1)
        }
        break
      case '8009':
        if (skill) {
          set(group(u.p.skill, 20))
          this.award(i, 20 + this.liveBoost)
          this.liveBoost = 0
          if (has(u, 1)) this.trailBoost = Math.min(3, this.trailBoost + 1)
        }
        if (ult) {
          support(k)
          this.h.clear(k)
          this.punch(5)
          const cd = pct(u, 'ult') + (this.up ? (this.x2 ? 30 : 20) : 0)
          if (this.up) this.buffAll('欢愉声援', 3, { cd })
          else this.at(k).set('欢愉声援', 3, { cd })
          if (has(u, 2)) this.at(k).set('欢愉共鸣', 2, { elation: 12 })
          if (this.team[k].c.path === '欢愉') {
            this.award(k, 10 + 2 * this.trailBoost)
            // 终结技已插入并选定目标，联动取此刻的好活快照。真珠已授权给
            // 开拓者的额外回合优先于这次大招新排入的两次欢愉技。
            const linked = this.up && this.team[k].id === '1511'
            const points = linked ? Math.max(...this.friends().map((j) => this.awardCount(j))) : 0
            const factor = this.x2 ? 4 : 3
            const play = () => {
              if (linked) this.perform(i, this.damageAward(points), '升格联动', factor)
              this.perform(k, 20, '开拓者指定')
            }
            const pending = linked && this.extra.find((q) => q.pearl && q.i === i)
            if (pending) pending.after = play
            else play()
          } else this.h.advance(k, 50)
          this.trailBoost = 0
          this.h.point(1)
        }
        break
      case '1503':
        if (skill) {
          support()
          this.award(i, 15)
          this.dealPearl(i, 'skill')
        }
        if (basic) {
          if (this.learning > 0) {
            const z = this.team[this.pearl].c.path === '欢愉' ? '08' : '10'
            r.flat = this.def(i)
            r.mult = 100
            r.pattern = wide
            r.energy = 30
            r.toughness = 30
            r.boosted = true
            r.label = '临摹 · 强化普攻'
            this.dealPearl(i, z)
          } else r.flat = this.def(i) * val(u, 'basic')
        }
        if (ult) {
          support(k)
          this.award(i, 20)
          this.teach(i, k, 3)
          const count = this.billed.length
          // 三人以上就能提前 30%，四欢愉额外获得一次行动，不能吞掉原有的提前。
          this.h.advance(k, [0, 10, 15, 30][Math.min(count, 3)])
          if (count >= 4) this.more(k, '美学底本', true)
          if (has(u, 2)) for (const j of this.cast) if (j !== k && j !== i) this.h.advance(j, 30)
        }
        break
      case '1504': {
        const same = this.bait === this.enemy
        if (skill || ult) {
          // 即使选中原目标，战技与终结技也会重新施加饲饵及全体减防。
          this.bait = this.enemy
          this.h.inflict?.(i)
        }
        if (skill) {
          this.addGreed(1)
          if (same) {
            r.mult = u.p.skill + pct(u, 'skill', 1)
            r.cost = 0
            r.label = '饲饵 · 战技'
          }
        }
        if (ult) {
          this.addGreed(2)
          if (has(u, 4)) b.set('狩猎', 3, { atkPct: 40 })
        }
        break
      }
      case '1505':
        if (skill) {
          this.punch(10)
          r.pattern = { ...splash(0.5), secondarySplit: { hits: [1], lossSplit: [1] } }
          r.hits = equal(4)
          r.approximate = true
        }
        if (ult) {
          set(scatter(pct(u, 'ult'), pct(u, 'ult', 2), this.n === 1 ? 9 : this.n === 2 ? 7 : 6, 20, 5))
          if (this.f && this.f.cfg.encounter?.rules?.foxUltToughness !== false) r.afterHitBroken = []
          // 已扣除 240 点，锁定升格暂存量。大招自身回能后再推进狐狸进度。
          if (this.state[i].energy > 240) r.foxRefund = this.state[i].energy - 240
          if (this.overflow >= 480) {
            this.overflow -= 480
            r.factor = this.x2 ? 2.5 : 1.75
          }
        }
        break
      case '1506':
        if (skill) {
          this.punch(5)
          set(group(u.p.skill, 10))
        }
        if (ult) {
          support(i)
          if (has(u, 2)) {
            this.at(i).extend(1)
            this.grants[i].extend(1)
            this.h.extend(i)
            this.h.note?.('无敌玩家', '二魂 · 延长已有角色增益与好活当赏 1 回合')
          }
          this.silver = true
          this.games = 3
          this.turnsGained = 0
          this.score(20)
          this.h.advance(i, 100)
        }
        if (basic && this.silver) {
          const q = 1 + Math.min(2, Math.floor(this.state[i].energy / 60)) * 0.15
          const per = pct(u, '08') / 100,
            front = pct(u, '08', 3) / this.n
          set(scatter(front, per, 100, 10, 0))
          r.pattern = { ...r.pattern, firstBounce: true }
          r.hits = [...equal(100).map((x) => (x * pct(u, '08')) / r.mult!), front / r.mult!]
          r.lossSplit = [...Array(100).fill(0), 1]
          if (!this.f) {
            const box = pct(u, 'ult', 2)
            r.staticBoxes = []
            const pieces = silverSequence.map((n) => (n === 'box' ? box : per)).concat(front)
            r.mult = pieces.reduce((a, b) => a + b, 0)
            r.hits = pieces.map((x) => x / r.mult!)
            r.lossSplit = undefined
          }
          r.label = '无敌玩家 · 百段弹射'
          r.energy = 0
          r.cost = 0
          r.boosted = true
          r.factor = q
          const award = this.awardCount(i)
          if (award > 0) {
            r.joy = award
            r.convertedBasic = true
          }
          if (this.f) {
            const d = r.mult!
            r.pattern!.silver = {
              from: this.resume,
              spread: per / d,
              end: pct(u, '08', 3) / d,
              box: pct(u, 'ult', 2) / d,
              roll: () => Math.floor(this.rand(999) * 3),
              reward: (kind, t) => this.box(i, '盲盒' + kind, t),
              progress: (n) => {
                this.resume = n
              },
            }
            r.approximate = true
          }
        }
        break
      case '1507':
        if (basic) {
          r.hpScale = true
          r.mult = this.furnace ? pct(u, '08') : pct(u, 'basic')
          r.boosted = this.furnace
        }
        if (skill) {
          this.f?.life.lose(i, this.max(i) * 0.1)
          set(scatter(pct(u, 'skill'), pct(u, 'skill', 2), 4, 10, 5))
          r.hpScale = true
        }
        if (ult) {
          this.all(() => this.brand())
          if (!this.furnace) {
            support()
            this.f?.life.lose(i, this.max(i) * 0.2)
            this.furnace = true
            this.timer = 10000 / 70
          } else {
            set(group(pct(u, '14') * (has(u, 6) ? 1.5 : 1), 20))
            r.label = '千冶铸一'
            r.hpScale = true
          }
        }
        break
      case '1508':
        if (skill && (this.shadow || this.stones >= 15 || this.h.sp() >= 7)) {
          const useShadow = !!this.shadow
          if (!useShadow) {
            const charge = Math.max(0, this.h.sp() - 2)
            this.h.point(-charge)
            this.h.pay(i, charge)
            this.stones += charge * 2
          }
          const n = Math.min(33, Math.floor((this.shadow || this.stones) / 3))
          if (useShadow) this.shadow = 0
          else {
            this.stones -= n * 3
            if (has(u, 1) && n >= 10) this.shadow = n * 3
          }
          set(scatter(pct(u, '09'), pct(u, '09', 2), n, 20, 2))
          r.cost = 0
          r.boosted = true
          r.label = '第二魔法实验'
        }
        if (ult) {
          this.stones += has(u, 6) ? 36 : 12
          this.h.point(1)
          this.all(() => {
            this.debuff.set('魔术易伤', 3, { vuln: pct(u, 'ult', 4) })
            this.h.inflict?.(i)
          })
          r.pattern = { ...wide, splash: val(u, 'ult', 1) / val(u, 'ult'), loss: 20 }
        }
        break
      case '1509':
        if (skill) {
          b.set('王来承认', 3, { ignore: pct(u, 'skill', 4), atkPct: has(u, 1) ? 60 : 0 })
          r.mult = u.p.skill + (has(u, 2) ? 100 : 0)
          r.pattern = splash(0.5)
          r.cost = 0
        }
        if (ult) {
          this.excite(has(u, 2) ? 7 : 2)
          set(scatter(pct(u, 'ult'), pct(u, 'ult', 1) + (has(u, 6) ? 80 : 0), 10, 40, 2))
          r.cd = this.gold * 100
          this.gold = 0
        }
        break
      case '1510':
        if (skill) {
          support()
          this.navigator(i)
        }
        if (ult && this.nav) {
          set(this.nav.orbit())
          r.label = '拓星者 · 轨道脉冲'
          if (!this.f) r.pattern!.orbit!.finish(r.pattern!.orbit!.steps.length)
        }
        break
      case '1511':
        if (basic) r.joy = this.awardCount(i)
        if (skill) {
          support(k)
          this.chosen = k
          this.queue(i, '令使 · 追加攻击', {
            ...group(pct(u, 'skill', 1), 10),
            joy: this.awardCount(i),
            actual: 'follow',
            tag: '令使',
          })
        }
        if (ult) {
          b.set('欢愉万相', 3)
          this.wishLock = false
          this.clock.push(20)
          set(scatter(pct(u, 'ult', 1), pct(u, 'ult', 3), 5, 20, 5))
          r.joy = this.awardCount(i)
          if (!this.turnAha && has(u, 6)) {
            this.clock.push(100)
            this.punch(100)
          }
          this.turnAha = true
        }
        break
      case '1512':
        if (basic) {
          r.hpScale = true
          r.mult = pct(u, 'basic')
        }
        if (skill) {
          support()
          if (this.memo.active(i)) {
            this.memo.restore(i, this.memo.get(i)!.max * val(u, 'skill'), i)
            this.tempo += 6
          } else {
            this.song = 0
            this.memo.spawn(i)
            // 一组乐手只创建一个忆灵。后续登台和刷新战技都不再触发召唤回能。
            this.h.scaled(i, 20)
          }
          this.recruit()
        }
        if (ult) {
          const target = this.select(i)
          support(target)
          for (const a of this.buffs) a.clear('特邀嘉宾')
          this.at(target).set('特邀嘉宾', 2)
          this.h.advance(target, 100)
          this.h.charge(target, this.team[target].cap * val(u, 'ult', 2))
        }
        break
      case '1513':
        if (skill) {
          this.cheers = 0
          this.punch(4)
          this.heat(4)
          set(group(u.p.skill, 10))
          if (has(u, 4)) this.buffAll('夏日', 3, { ignore: 18 })
        }
        if (ult) {
          this.punch(6)
          this.heat(8)
          b.set('浪花', 4, { spdPct: pct(u, 'ult', 3) })
          set(group(u.p.ult, 20))
        }
        break
      case '1514':
        if (skill) {
          this.biteGain(1)
          this.scar = this.enemy
          r.pattern = splash(0.6)
        }
        if (basic && this.bite >= 3) this.enhanced(i, r)
        if (ult) set(group(u.p.ult, 20))
        break
      case '1515':
        if (skill) {
          support()
          this.echoes(i)
        }
        if (basic && b.has('乐章'))
          set({
            ...group(pct(u, '08') * (has(u, 4) ? 1.6 : 1), 20),
            boosted: true,
            label: '高歌 · 强化普攻',
            energy: 30 + (has(u, 1) ? 20 : 10),
          })
        if (ult) {
          b.set('舞台', 4)
          set(group(u.p.ult * (has(u, 4) ? 2 : 1), 20))
        }
        break
    }
    return r
  }
  get elation() {
    return this.clock.current != null
  }
  get furnaceActive() {
    return this.furnace
  }
  get guest() {
    return this.buffs.findIndex((x) => x.has('特邀嘉宾'))
  }
  grant(i: number) {
    return this.buffs[i].has('特邀嘉宾')
  }
  private box(i: number, type: string, total: number) {
    if (type === '盲盒0') {
      this.jobs.push(() => {
        const j = this.f?.index ?? 0
        this.h.focus(this.strongest())
        this.h.truth(i, '大剑 · 真实伤害', total * 0.2)
        this.h.focus(j)
      })
    } else if (type === '盲盒1') this.h.point(2)
    else this.punch(3)
  }
  private fireDuo(i: number, id: string, ult: boolean) {
    if (!ult) return
    if (!(this.e('1514') && this.e('1515'))) {
      if (id === '1515') this.h.scaled(i, 40)
      return
    }
    const a = this.ids['1514'],
      b = this.ids['1515']
    this.h.clear(id === '1514' ? b : a)
    const jaw = () =>
      this.queue(a, '零号连线 · 冰海潜游式', { tag: '零号潜游', actual: 'basic', energy: 20 })
    if (id === '1514') {
      jaw()
      this.queue(b, '零号连线 · 共舞', {
        tag: '共舞',
        actual: 'basic',
        mult: pct(this.team[b], '12'),
        toughness: 20,
        pattern: { splash: 0.5, loss: 10 },
        energy: 10,
      })
      this.more(b, '零号连线')
    } else if (id === '1515') {
      this.queue(b, '零号连线 · 高歌', {
        ...group(pct(this.team[b], '08'), 20),
        actual: 'basic',
        tag: '高歌',
        energy: has(this.team[b], 1) ? 50 : 40,
      })
      this.queue(a, '零号连线 · 利齿', {
        mult: this.team[a].p.basic,
        actual: 'basic',
        tag: '利齿',
        energy: 20,
        toughness: 10,
      })
      jaw()
    }
    this.jobs.push(() => this.nextFeast(a))
  }
  private addBonus(
    i: number,
    from: string,
    amount: number,
    j: number,
    pts = this.awardCount(i),
    floor = 0,
    profile = i,
    loss = 0,
    broken?: boolean,
  ) {
    if (amount <= 0 || !this.live(i)) return
    this.h.focus(j)
    if (!this.f?.targetGone)
      this.h.add(
        i,
        from,
        this.joy(i, amount, this.joyPoints(i, pts), floor, false, profile),
        profile,
        loss,
        broken,
      )
  }
  private followEffects(
    i: number,
    a: Action,
    r: FourthMove | undefined,
    targets: Hit[],
    total: number,
    paid: number,
  ) {
    const u = this.team[i],
      id = u.id
    const normal = targets.filter((t) => t.count > 0)
    const saved = this.f?.index ?? 0
    const isAlive = (j: number) => !this.f || !!this.f.foes[j]?.hp
    const live = normal.filter((t) => isAlive(t.index)).map((t) => t.index)
    if (!this.f && !live.length) live.push(0)
    const random = () => live[Math.floor(this.rand(191) * live.length)]
    const strongest = () => this.strongest()
    const award = this.awardCount(i)
    if (r?.show && id === '1511') {
      const amount =
        (this.clock.current ? this.stageTotal : this.linkedJoy) *
        val(u, '20', 1) *
        (has(u, 4) ? 1.25 : 1)
      this.linkedJoy = 0
      const pool = this.f?.selectable() ?? [0]
      for (const j of pool) {
        this.h.focus(j)
        this.h.truth(i, '星神 · 真实伤害', amount / pool.length)
      }
    }
    if (r?.tag === '令使' && this.live(this.chosen)) {
      for (const j of live)
        this.addBonus(this.chosen, '令使 · 欢愉附伤', 20, j, this.awardCount(this.chosen))
    }
    if (live.length && this.e('1502') && this.awardCount(this.ids['1502']) > 0 && r?.tag !== '舞台') {
      const k = this.ids['1502'],
        p = pct(this.team[k], 'talent') * (this.up ? (this.x2 ? 1.4 : 1.2) : 1)
      for (let t = 0; t < (paid > 0 ? 2 : 1); t++)
        this.addBonus(i, '大吉大利', p, random(), award, this.rating(k))
    }
    if (this.resonance.has(i) && this.e('1503')) {
      this.resonance.delete(i)
      const pearl = this.u('1503')
      for (const j of live)
        this.addBonus(
          i,
          '美学 · 欢愉附伤',
          pct(pearl, '20', this.billed.length - 1) * (has(pearl, 4) ? 2 : 1),
          j,
          r?.show ? r.bonusAward : undefined,
        )
    }
    if (this.e('1515') && this.on('1515', '舞台') && a === 'basic') {
      const z = this.ids['1515']
      for (const j of live) {
        this.h.focus(j)
        this.h.direct(z, '舞台 · 普攻附伤', this.h.atk(z) * val(this.team[z], 'ult', 2))
      }
      if (this.e('1515', 1) && live.length) {
        this.h.focus(live.sort((x, y) => (this.f?.foes[y]?.hp ?? 0) - (this.f?.foes[x]?.hp ?? 0))[0])
        this.h.truth(z, '舞台 · 真实伤害', total * 0.24)
      }
    }
    if (r?.music && has(u, 1)) {
      this.h.focus(strongest())
      this.h.truth(i, '晴空乐手 · 真实伤害', this.cash * (0.11 + this.tempo * 0.001))
      this.cash *= 0.5
    }
    if (id === '1514' && a === 'ult') {
      const j = this.focusKey(this.scar)
      if (j >= 0) {
        this.h.focus(j)
        this.h.direct(i, '咬痕 · 附伤', this.h.atk(i) * val(u, 'ult', 1))
      }
    }
    if (!r?.show && award > 0 && r?.joy === undefined) {
      for (const j of live) {
        if (id === '1501') {
          if (r?.traps) this.addBonus(i, '互动 · 欢愉', pct(u, 'talent', j === saved ? 2 : 3), j)
          if (a === 'ult') this.addBonus(i, '直播 · 欢愉', pct(u, 'talent', 1), j)
        }
        if (id === '1503' && a === 'basic' && r?.boosted && this.live(this.pearl)) {
          if (this.team[this.pearl].c.path === '欢愉') {
            this.addBonus(i, '临摹 · 欢愉', 15, j)
            this.addBonus(i, '美学底本', pct(u, 'ult', 1), j, award, 0, this.pearl)
          }
          if (has(u, 6)) this.addBonus(i, '临摹 · 六魂', 240, j, award, 0, this.pearl)
        }
        if (id === '1505') {
          const q = a === 'ult' ? Math.max(480, award) : (r?.bonusAward ?? award)
          const count = a === 'ult' ? (normal.find((x) => x.index === j)?.count ?? 1) : 1
          // 同一招内可以击破各个目标，按各自的命中顺序给附伤读取削韧后的状态。
          for (let x = 0; x < count; x++) {
            const coefficient = x ? 7 : a === 'skill' ? 6 : a === 'ult' ? 5 : 1
            this.addBonus(
              i,
              x ? '书中折花 · 弹射' : '书中折花',
              pct(u, 'talent', coefficient) * (r?.factor ?? 1),
              j,
              q,
              0,
              i,
              0,
              r?.afterHitBroken?.[j]?.[x],
            )
          }
        }
        if (id === '1506' && (a === 'skill' || a === 'basic'))
          this.addBonus(i, '隐藏分 · 欢愉', pct(u, 'talent', 2), j)
        if (id === '8009' && a === 'skill')
          this.addBonus(
            i,
            '开拓者 · 欢愉',
            pct(u, 'talent', 2),
            j,
            r?.skillStart?.award ?? Math.max(...this.friends().map((k) => this.awardCount(k))),
          )
        if (id === '1513' && (a === 'skill' || a === 'ult'))
          this.addBonus(i, '戏浪 · 欢愉', pct(u, 'talent', a === 'ult' ? 2 : 1), j)
      }
      if (id === '1501' && r?.traps)
        for (let j = 0; j < r.traps; j++) {
          const pool = this.f?.selectable() ?? [0]
          if (!pool.length) break
          const target = pool[Math.floor(this.rand(191) * pool.length)]
          this.addBonus(i, '互动 · 弹射', pct(u, 'talent'), target, award, 0, i, 5)
        }
    }
    this.h.focus(saved)
  }

  damageFactor(i: number, a: Action, r?: FourthMove) {
    let q = r?.factor ?? 1
    if (this.e('1508', 2) && a === 'skill' && !r?.show) q *= 1.3
    if (this.e('1509') && this.team[i].id === '1509' && a === 'ult' && this.sure) {
      q *= 2
      this.sure = false
    }
    return q
  }
  before(i: number, a: Action, r: FourthMove | undefined) {
    if (r?.stageElation) {
      r.flat = elationBase(r.mult ?? 0, 0, r.joy ?? 0)
      return
    }
    if (r && this.team[i].id === '1510' && this.nav?.empowered) r.universal = 1
    if (r?.joy != null) {
      const points = this.joyPoints(i, r.joy, r.show || r.tag === '舞台')
      r.flat = this.joy(i, r.mult ?? 0, points, 0, !!r.boosted, i, !!r.show)
      this.h.note?.(
        r.show ? '欢愉技' : '欢愉伤害',
        this.team[i].c.name +
          ' · 计入 ' +
          Number(points.toFixed(2)) +
          ' · 欢愉度 ' +
          Number(this.rating(i).toFixed(2)) +
          '%',
      )
    }
    if (r?.tag === '盲盒0' || r?.tag === '盲盒1' || r?.tag === '盲盒2') r.approximate = true
  }
  basicVuln(a?: string) {
    return a === 'basic' && this.enemy === this.scar && this.e('1514')
      ? pct(this.u('1514'), 'skill', 4)
      : 0
  }
  after(
    i: number,
    a: Action,
    r: FourthMove | undefined,
    rows: Hit[],
    damage: number,
    paid: number,
    job: boolean,
    cost: number,
  ) {
    const u = this.team[i],
      id = u.id,
      b = this.at(i),
      ult = !job && a === 'ult',
      basic = a === 'basic',
      skill = !job && a === 'skill'
    if (r?.skillStart && this.f?.king) this.f.king.attackPunch = undefined
    const hit = rows.some((t) => t.count > 0) || damage > 0
    const passive = r?.tag?.startsWith('盲盒') || r?.tag === '舞台'
    if (passive) {
      if (r?.tag?.startsWith('盲盒')) this.box(i, r.tag, damage)
      return
    }
    if (r?.tag === '升格联动') this.linkedJoy = damage
    this.addToShow(damage)
    if (r?.show) {
      const leadPunchline = i === 0 ? (this.f?.axiom?.leadJoyPunch ?? 0) : 0
      if (leadPunchline > 0) this.punch(leadPunchline)
      // 同一次战技前多次施放欢愉技，只刷新下一次战技的 2 点奖励。
      if (this.e('8009')) this.liveBoost = 2
      if (id === '1501') this.sparks += 2
      if (id === '1502') this.h.point(1)
      if (id === '1503') for (const j of this.friends()) this.resonance.add(j)
      if (id === '1505') {
        // 欢愉技基础回能已经同步转成好活，额外的技能与一魂奖励在其后发放。
        const extra = has(u, 1) ? 15 : 5
        const prior = this.awardCount(i)
        if (this.f?.cfg.encounter?.rules?.joyBonusTiming) r.bonusAward = prior
        const beforeFox = this.foxPercent
        this.award(i, extra)
        this.h.note?.(
          '绯英欢愉技',
          '回能后好活 ' +
            Math.floor(prior) +
            (extra === 15 ? '，技能 +5、一魂 +10' : '，技能 +5') +
            '，合计 ' +
            Math.floor(this.awardCount(i)) +
            ' · 狐狸老师充能 ' +
            beforeFox +
            '% → ' +
            this.foxPercent +
            '%',
        )
      }
      if (id === '1506') {
        if (this.silver && r.tag !== '基础形态') this.cards = 1
        else this.score(15)
        const points = r.used ?? r.joy ?? 0
        this.score(points >= 40 ? 40 : points >= 20 ? 20 : 0)
      }
      if (id === '1513') {
        this.glasses++
        if (r.tag === '全押' && !(has(u, 6) && r.group === 'extra')) {
          this.heated = 0
          this.heatProcs = 0
          this.fresh = false
        }
        if (has(u, 2)) this.heat(4)
      }
    }
    if (id === '1511' && (r?.show || (!job && !ult))) this.wish(1)
    if (id === '1511' && r?.tag === '令使') this.h.point(1)
    if (id === '1502' && ult && this.up) {
      this.h.charge(i, this.x2 ? 30 : 12)
      this.punch(10)
    }
    if (id === '8009' && hit) {
      this.h.charge(i, 10)
      this.punch(3)
    }
    if (id === '1503' && r?.boosted) this.learning--
    if (ult && i === this.pearl && this.pearlReady && this.e('1503')) {
      this.pearlReady = false
      this.h.charge(this.ids['1503'], 90)
    }
    if (id === '1504') {
      if (ult) {
        this.ammo = 3
        const n = Math.floor(this.greed / 4),
          amount = pct(u, 'talent') + n * pct(u, 'ult', 3)
        this.queue(i, '饲饵 · 强化追击', {
          actual: 'follow',
          tag: '强化追击',
          mult: amount,
          hits: [pct(u, 'talent') / amount, ...Array(n).fill(pct(u, 'ult', 3) / amount)],
          toughness: 5,
          used: n * 4,
          energy: 5,
        })
      }
      if (r?.tag === '强化追击')
        this.greed = Math.max(
          0,
          this.greed - (r.used ?? 0) + Math.floor((r.used ?? 0) * (has(u, 2) ? 0.35 : 0)),
        )
      if (a === 'follow' && r?.tag !== '强化追击') this.addGreed(2)
    } else if (
      hit &&
      this.e('1504') &&
      rows.some((x) => x.count && this.f?.foes[x.index]?.instance === this.bait)
    ) {
      const j = this.ids['1504']
      this.h.charge(j, 8)
      if (this.ammo > 0) {
        this.ammo--
        this.queue(j, '饲饵 · 追击', {
          actual: 'follow',
          aim: this.focusKey(this.bait),
          mult: pct(this.team[j], 'talent'),
          toughness: 5,
          energy: 5,
        })
      }
    }
    if (id === '1505') {
      if (ult && r?.foxRefund) {
        // 能量条已含这笔返还。这里只补计追击进度，不再加能量或好活。
        const before = this.foxPercent
        this.energy(i, r.foxRefund, 240, true)
        this.h.note?.(
          '绯英储能',
          '终结技回能后狐狸老师充能 ' +
            before +
            '%，计入暂存的 ' +
            r.foxRefund.toFixed(2) +
            ' 能量后为 ' +
            this.foxPercent +
            '%',
        )
      }
      if (ult && has(u, 6) && this.foxUlt++ % 4 === 0) this.h.charge(i, 120)
      // 真珠已经授予的额外回合先于狐狸追击新排入的一魂欢愉技。
      if (has(u, 1) && r?.tag === '狐狸') {
        if (this.extra.some((q) => q.pearl && q.i === i)) this.pendingFoxJoy++
        else if (
          ((this.h.relay?.controlFeast && this.f?.king?.beforeFeast) || this.thirdFoxWindow) &&
          !this.credit &&
          !this.clock.current &&
          this.state[i].energy >= 240
        )
          this.queuedAfterUlt++
        else this.perform(i, this.punchCount, '狐狸老师')
      }
    }
    if (id === '1506' && r?.boosted) {
      if (this.f && this.resume <= silverLast && (this.f.pendingWave || this.f.pendingPhase)) {
        this.more(i, '无敌玩家 · 接续弹射')
      } else {
        // 静态靶也按每次开盒的实扣计算大剑真伤，不能按整招的倍率占比分摊。
        if (r.staticBoxes)
          for (const amount of r.staticBoxes)
            this.box(i, '盲盒' + Math.floor(this.rand(999) * 3), amount)
        this.resume = 0
        if (--this.games <= 0) {
          this.silver = false
          this.state[i].energy = has(u, 1) ? Math.floor(this.state[i].energy * 0.2) : 0
        }
      }
    }
    if (this.furnace && hit) {
      const back = this.f?.index ?? 0
      for (const row of rows)
        if (row.count && this.f?.foes[row.index]?.hp) {
          this.h.focus(row.index)
          this.brand()
        }
      this.h.focus(back)
      this.forgeUp(1)
      if (r?.tag === '万淬心' && this.e('1507', 1)) this.timer += 1500 / 70
    }
    if (id === '1508' && r?.boosted) b.set('宝石加速', 3, { spdPct: 20 })
    if (id === '1508' && ult && has(u, 6)) this.more(i, '影子宝石')
    if (this.e('1508') && id === '1015' && skill && this.tandem) {
      this.combo++
      if (this.h.sp() <= 3 || this.combo >= 5) {
        this.tandem = false
        this.combo = 0
        const j = this.ids['1508'],
          v = this.team[j]
        for (const k of [i, j])
          this.queue(k, '宝石 · 连携追击', {
            ...group(pct(v, '05', k === j ? 0 : 3), 20),
            actual: 'follow',
            energy: 10,
            tag: '弓凛',
          })
        this.h.point(4)
      }
    }
    if (this.e('1509')) {
      const j = this.ids['1509']
      if (i !== j) {
        this.excite(1)
        if (ult) {
          this.at(j).set('王来背负', 3)
          this.excite(2)
          if (!['1511', '1506', '1308', '1220', '1407', '1408', '1415'].includes(id))
            this.h.charge(j, cost * 0.3)
          if (this.e('1509', 6)) this.gold = Math.min(3, this.gold + 1)
        }
      } else if (skill) {
        this.interest = 0
        if (has(u, 1)) this.h.charge(i, 40)
      }
      if (hit && (i === j || id === '1014') && r?.tag !== '双王' && this.e('1014') && ++this.duo >= 8) {
        this.duo = 0
        this.excite(3)
        this.h.charge(this.ids['1014'], 120)
        this.sure = true
        for (const k of [this.ids['1014'], j])
          this.queue(k, '王者 · 连携追击', {
            ...group(pct(this.team[j], '05', k === j ? 0 : 1), 20),
            actual: 'follow',
            energy: 10,
            tag: '双王',
          })
      }
    }
    const orbit = id === '1510' && (ult || !!r?.pattern?.orbit)
    if (this.nav && this.navigatorActive() && !(orbit && this.nav.beams)) {
      // 本人开大后刷新两种协议共用的额外助战额度，不清空暂停中的另一协议。
      if (orbit) this.nav.refreshExtras()
      const count = rows.filter((x) => x.count > 0).length || Number(hit)
      const active = this.nav.register(ult && id !== '1510', count, r?.assistFrom)
      if (active) {
        this.h.note?.(
          '同行协议 · ' + active,
          '触发免次数助战 · 本轮还可触发 ' + this.nav.remaining + ' 次',
        )
        this.sendAssist(active)
      }
    }
    if (r?.assist) this.load.endAssistSkill(i)
    if (this.e('1512') && hit) {
      this.cash += damage
      this.lively(i, 1 + 2 * Number(this.grant(i)))
    }
    if (this.e('1513') && id !== '1513') {
      const j = this.ids['1513']
      const solo = this.billed.length === 1 || (this.up && this.billed.length === 2)
      if (hit) {
        this.heat(1 + (this.up && solo ? (this.x2 ? 2 : 1) : 0))
        this.punch(1)
        if (solo) {
          this.award(j, 2)
          this.punch(1 + (this.up ? (this.x2 ? 2 : 1) : 0))
          this.boostSpeed = 25
        }
      }
      if (!r?.show && this.cheers < 6) {
        this.cheers++
        this.buffAll('盛夏', 3, { cd: 48 })
        this.heat(2)
      }
    }
    if (this.e('1514')) {
      if (!r?.show && hit && a !== 'follow' && !r?.used && (!r?.memo || r.basic)) this.biteGain(1)
      if (id === '1514') {
        if (r?.tag === '鲨牙布') {
          this.biteGain(has(u, 2) ? 2 : 1)
          if (has(u, 2)) b.set('冰海暴伤', 2, {})
        }
        if (r?.tag === '利齿') this.biteGain(1)
        if (r?.used) {
          if (has(u, 1) && r.used === 6 && r.tag !== '零号潜游') this.h.advance(i, 25)
          if (has(u, 2)) this.sharkHit()
        }
        if (ult && has(u, 6)) this.feast = Math.min(2, this.feast + 1)
      }
    }
    if (id === '1515' && ult && has(u, 6) && this.joint++ % 4 === 0) this.h.charge(i, 240)
    if (ult && (id === '1514' || id === '1515')) this.fireDuo(i, id, ult)
    if (hit) {
      const snapshot = rows.map((t) => ({ ...t }))
      const reserve = this.f?.index ?? 0,
        wave = this.f?.wave,
        instance = this.enemy
      this.jobs.unshift(() => {
        if (wave !== this.f?.wave || (this.f && this.f.foes[reserve]?.instance !== instance)) return
        this.h.focus(reserve)
        const king = this.f?.king
        if (king && r?.skillStart) king.attackPunch = r.skillStart.punch
        this.followEffects(i, a, r, snapshot, damage, r?.paid4 ?? paid)
        if (king && r?.skillStart) king.attackPunch = undefined
      })
    }
    if (r?.show) this.load.endElationSkill(i)
  }
}
