// 第二批角色的跨动作状态。角色增益按持有人计时，敌方效果跟随实例，召唤物单独推进。
import { segments2, boothillBreakWeights } from './segments2'
import type { Action, EncounterState, Follow } from './encounter'
import type { Unit } from './model'
import type { HitInput } from './hits'
import type { Choice } from './specialists'
import { val, pct, has } from './starNotes'
import { roll, shift } from './math'
import { favorableProc, outlook } from './optimistic'
import { Crimson, type SlashOrder } from './crimson'
import { TurnCounter } from './turns'
import { offenseTotals } from './memosprite'

type Hooks = {
  point: (n: number) => void
  advance: (i: number, n: number) => void
  energy: (i: number, n: number) => void
  change: (i: number, n: number) => void
  impact: (i: number) => number
  atk: (i: number) => number
  cd: (i: number) => number
  ehr: (i: number) => number
  clean: (i: number, j: number) => void
  releaseControls?: (i: number) => void
  summon?: (i: number) => boolean
  focus: (j: number) => void
  inflict: (i: number) => void
  advanceAll: (n: number, exclude?: number) => void
  sp: () => number
  bonus: (
    i: number,
    name: string,
    ratio: number,
    kind: 'crit' | 'break' | 'robin',
    add?: number,
    element?: string,
    hitBroken?: boolean,
  ) => void
  note?: (label: string, detail: string) => void
  ripple: (i: number, n: number) => void
}
type Move = Choice &
  Pick<HitInput, 'pattern' | 'universal' | 'lossSplit'> & {
    slashes?: SlashOrder
    approximate?: boolean
    cost?: number
    factor?: number
    boosted?: boolean
    buffTo?: number
  }
type Hit = { index: number; count: number; delay: number }
type Stat =
  | 'atk'
  | 'atkPct'
  | 'bonus'
  | 'cd'
  | 'crit'
  | 'spd'
  | 'res'
  | 'def'
  | 'pen'
  | 'ignore'
  | 'be'
  | 'eff'
  | 'err'
  | 'vuln'
  | 'weak'
  | 'breakAmp'
  | 'frozen'
  | 'reduce'
type Effects = Partial<Record<Stat, number>>
class Timers {
  readonly live = new Map<string, { turns: TurnCounter; value: Effects }>()
  set(k: string, n: number, value: Effects = {}) {
    const turns = new TurnCounter()
    turns.set(n)
    this.live.set(k, { turns, value })
  }
  has(k: string) {
    return this.live.has(k)
  }
  stat(k: Stat) {
    if (!this.live.size) return 0
    let n = 0
    for (const b of this.live.values()) n += b.value[k] ?? 0
    return n
  }
  enter() {
    for (const x of this.live.values()) x.turns.enter()
  }
  leave() {
    for (const [k, b] of this.live) {
      if (k === '收债人' || k === '蒙福者') continue
      b.turns.leave()
      if (!b.turns.turns) this.live.delete(k)
    }
  }
}
class Opponent extends Timers {
  arc = 0
  ash = 0
}
const equal = (n: number) => Array<number>(n).fill(1 / n)
const wide = { all: true, splash: 1 }
const blast = { splash: 0.5, loss: 10 }
export class Penacony {
  readonly ally: Timers[]
  private enemies = new Map<number, Opponent>()
  private empty = new Opponent()
  private slot: Record<string, number>
  private random = 0
  private pending: Follow[] = []
  private debut = true
  private duelRefund = false
  private duelFinish = -1
  private overflow = 0
  private free = false
  private spent = 0
  private flowers = 0
  private misha = 3
  private crimson?: Crimson
  private dream = false
  private extraDream = 0
  private blind = 0
  private chips = 0
  private song = Infinity
  private songAtk = 0
  private chords = 0
  private pocket = 0
  private duel = -1
  private hmc = true
  private fox = true
  private nextBless = true
  private master = -1
  private student = 0
  private marchFua = true
  private collector = -1
  private jade = 0
  private pawn = 0
  private jadeBoost = 0
  private guard = false
  private enteredGuard = false
  private pendingBlind = 0
  private counterHit = false
  private enhancedCounter = false
  private lastSlash = false
  private feiHalf = 0
  private feiCount = 0
  private feiReady = true
  private rabbit = Infinity
  private rabbitCount = 0
  private prey = -1
  private mark = 0
  private mozeRefund = true

  private seal = 0
  private stacks = 0
  private fieldUses = 0
  private burn = Infinity
  private extension = 0
  private extraReady = true
  private extra: number[] = []
  private firstBuff = true
  private foxTo = -1
  private technique: Set<string>
  constructor(
    private team: Unit[],
    private f: EncounterState | null,
    private seed: number,
    private sample: number,
    private h: Hooks,
    private preferred: number,
    private states: { energy: number; gap: number }[],
    tech: string[],
  ) {
    if (f && team.some((u) => u.id === '1308')) this.crimson = new Crimson(f)
    this.slot = Object.fromEntries(team.map((u, i) => [u.id, i]))
    this.ally = team.map(() => new Timers())
    this.technique = new Set(tech)
  }
  private alive(i: number) {
    return !!this.team[i] && (!this.f || this.f.life.alive(i))
  }
  private owner(id: string) {
    const i = this.slot[id]
    return i !== undefined && this.alive(i) ? i : -1
  }
  private e(id: string, tier = 0) {
    const i = this.slot[id]
    return i !== undefined && this.alive(i) && has(this.team[i], tier)
  }
  private get enemy() {
    return this.enemies.get(this.f?.foe.instance ?? -1) ?? this.empty
  }
  private get key() {
    return this.f?.foe.instance ?? -1
  }
  private get count() {
    return this.f?.aliveCount ?? 1
  }
  private get activeFox() {
    return this.timed('1225', '炽灼')
  }
  private prayer(i: number) {
    return this.activeFox && (i === this.foxTo || this.e('1225', 6))
  }
  private timed(id: string, buff: string) {
    const i = this.owner(id)
    return i >= 0 ? this.ally[i].has(buff) : undefined
  }
  private get concert() {
    return this.song < Infinity && this.e('1309')
  }
  private get transformed() {
    return this.burn < Infinity
  }
  private chance(p: number, event?: 'marchExtra') {
    const draw = roll(this.seed, this.sample, 24400, this.random++, 811)
    return event ? favorableProc(this.f?.cfg, event, p, draw) : draw < p
  }
  private lands(i: number, p = 1, extra = 0) {
    return this.chance(p * (1 + (this.h.ehr(i) + extra) / 100) * (1 - (this.f?.resistance ?? 0) / 100))
  }
  private group(k: string, n: number, v: Effects, exclude = -1) {
    this.ally.forEach((b, i) => {
      if (i !== exclude && this.alive(i)) b.set(k, n, v)
    })
  }
  private energy(id: string, amount: number) {
    const i = this.owner(id)
    if (i >= 0) this.h.energy(i, amount)
  }
  private advance(id: string, amount: number) {
    const i = this.owner(id)
    if (i >= 0) this.h.advance(i, amount)
  }
  // 战斗外部效果只补足终结技门槛，并保持集真赤的点数与目标标记同步。
  private grantedTo = -1
  pullRabbit(i: number) {
    if (this.team[i].id === '1222' && this.rabbitCount) this.rabbit = 0
  }
  readEnergy(i: number) {
    if (this.team[i].id === '1308' && this.crimson)
      this.grantedTo = this.f?.foes[this.crimson.select()]?.instance ?? -1
  }
  restoreEnergy(i: number, n: number) {
    if (this.team[i].id === '1308')
      this.crimson?.rollback(Math.max(0, this.states[i].energy - n), this.grantedTo)
    this.states[i].energy = n
  }
  readyUlt(i: number) {
    const id = this.team[i].id
    if (id === '1308' || id === '1220') {
      const need = (id === '1308' ? 9 : 6) - this.states[i].energy
      if (need > 0) this.stack(id, need)
    }
  }
  // 只有出手前已有的印记可作为奇缘触发条件，保存实例编号，不追踪已经被替换的槽位。
  markedInstances() {
    if (!this.f || !this.crimson) return []
    return this.f.foes
      .filter((x) => x.hp > 0 && this.crimson!.value(x.instance) > 0)
      .map((x) => x.instance)
  }
  private stack(id: string, n = 1, j?: number) {
    const i = this.owner(id)
    if (i < 0) return
    const cap = id === '1308' ? 9 : 12
    const next = this.states[i].energy + n
    if (id === '1308') {
      this.extraDream = Math.min(3, this.extraDream + Math.max(0, next - cap))
      this.crimson?.add(Math.min(n, cap - this.states[i].energy), j)
    }
    this.states[i].energy = Math.min(cap, next)
  }
  private queue(
    id: string,
    name: string,
    mult: number,
    hits = 1,
    energy = 5,
    bonus = 0,
    cd = 0,
    summoned = false,
  ) {
    const slot = this.owner(id)
    if (slot < 0) return
    this.pending.push({
      slot,
      name,
      mult,
      hits,
      energy,
      bonus,
      cd,
      summoned,
      targetIndex: summoned ? undefined : this.f?.index,
    })
  }
  next() {
    return this.pending.shift()
  }
  private addBlind(n: number) {
    if (!this.e('1304')) return
    // 一次受击先按不同受击角色合并，达到上限后再扣追击消耗。
    this.blind = Math.min(10, this.blind + n)
    this.h.note?.('砂金 · 盲注', '本次获得 ' + n + ' 点，结算至 ' + this.blind + ' 点')
    if (this.blind >= 7 && this.e('1304')) {
      this.blind -= 7
      const i = this.owner('1304'),
        k = this.e('1304', 4) ? 10 : 7
      this.queue('1304', '盲注', k * pct(this.team[i], 'talent', 2), k, k)
    }
  }
  private fortify(i: number, small = false) {
    const life = this.f?.life
    if (!life) return
    const u = this.team[i],
      def = life.defense(i),
      n = val(u, 'skill') * def + val(u, 'skill', 1)
    let lowest = -1
    for (let k = 0; k < this.team.length; k++)
      if (this.alive(k) && (lowest < 0 || life.shield[k] < life.shield[lowest])) lowest = k
    for (let j = 0; j < this.team.length; j++)
      if (this.alive(j))
        life.fortify(i, j, small ? (def * 0.072 + 96) * (lowest === j ? 2 : 1) : n, 2 * n)
  }
  open() {
    for (const [i, u] of this.team.entries()) {
      if (!this.alive(i)) continue
      const id = u.id,
        b = this.ally[i],
        tech = this.technique.has(id)
      switch (id) {
        case '1310':
          this.states[i].energy = Math.max(this.states[i].energy, u.cap * 0.5)
          break
        case '1306':
          if (has(u, 1)) b.set('加速', 2, { spd: u.c.spd * 0.15 })
          if (tech) this.h.point(3)
          break
        case '1308':
          this.states[i].energy = 0
          this.stack(id, 5)
          break
        case '1301':
          if (has(u, 1)) this.h.energy(i, 20)
          break
        case '1304':
          if (tech) {
            const def = this.chance(0.3) ? 24 : this.chance(0.8) ? 36 : 60
            this.group('防御', 3, {
              def: outlook(this.f?.cfg)?.events.has('aventurineDefense') ? 60 : def,
            })
          }
          this.fortify(i)
          break
        case '1309':
          this.h.advance(i, 25)
          break
        case '1312':
          if (tech) this.misha += 2
          break
        case '1315':
          this.pocket = Number(has(u, 1))
          break
        case '8005':
          if (has(u, 2)) b.set('回能', 3, { err: 25 })
          if (tech) this.group('秘技击破', 2, { be: 30 })
          break
        case '1314':
          this.h.advance(i, 50)
          if (tech) this.pawn = 15
          break
        case '1218':
          this.h.energy(i, 15)
          break
        case '1221':
          if (tech) this.counter(true, 80)
          break
        case '1224':
          this.h.advance(i, 25)
          this.student = Math.min(3, this.technique.size - Number(tech))
          break
        case '1220':
          this.states[i].energy = 3 + Number(tech)
          break
        case '1222':
          if (tech) this.summonRabbit()
          break
        case '1223':
          if (has(u, 1)) this.h.energy(i, 20)
          if (tech) b.set('隐身', 2, { bonus: 30 })
          break
        case '1317':
          this.stacks = has(u, 6) ? 5 : 0
          break
        case '1313':
          this.h.energy(i, 25)
          break
        case '1225':
          if (tech) this.h.advance(i, 40)
          break
      }
    }
  }
  wave() {
    this.prey = this.duel = -1
    this.mark = 0
    if (this.timed('1315', '对峙')) this.ally[this.owner('1315')].live.delete('对峙')
    this.enemies.clear()
    this.advance('1223', 30)
    if (this.technique.has('1309')) this.energy('1309', 5)
    if (this.technique.has('1308')) this.extraDream = Math.min(3, this.extraDream + 1)
    if (!this.f) return
    const old = this.f.index
    for (const j of this.f.livingEnemies()) {
      this.h.focus(j)
      this.spawn(this.debut, true)
    }
    this.h.focus(old)
    if (this.crimson && this.e('1308')) {
      this.crimson.reset()
      this.crimson.add(this.states[this.slot['1308']].energy, this.crimson.select(false, true))
    }
    this.debut = false
  }
  get initialized() {
    return !this.debut
  }
  spawn(opening = false, wave = false) {
    // 转阶段和重新占位不延续旧敌人实例的猎物、对峙和负面。
    if (this.f && !wave) {
      const active = new Set(this.f.foes.filter((x) => x.hp > 0).map((x) => x.instance))
      for (const key of this.enemies.keys()) if (!active.has(key)) this.enemies.delete(key)
      if (this.prey >= 0 && !active.has(this.prey)) {
        this.prey = -1
        this.mark = 0
        this.advance('1223', 20)
      }
      if (this.duel >= 0 && !active.has(this.duel)) {
        this.duel = -1
        this.ally[this.slot['1315']]?.live.delete('对峙')
      }
    }
    if (!wave && this.crimson) {
      this.crimson.transfer()
      if (this.e('1308')) this.crimson.add(this.states[this.slot['1308']].energy - this.crimson.total)
    }
    const o = new Opponent()
    this.enemies.set(this.key, o)
    if (this.e('1314')) this.pawn = Math.min(50, this.pawn + 1)
    if (this.e('1307')) {
      const i = this.owner('1307')
      if (this.lands(i, 0.65)) this.arc(1)
      if (this.lands(i)) o.set('天鹅减防', 3, { ignore: pct(this.team[i], 'skill', 3) })
      if (this.e('1307', 2) && this.lands(i)) this.arc(30)
      if (opening && this.technique.has('1307'))
        for (let p = 1.5; p > 1e-8 && this.lands(i, p); p /= 2) this.arc(1)
    }
    if (this.timed('1218', '结界'))
      this.ash(Math.max(1, ...Array.from(this.enemies.values(), (x) => x.ash)))
    if (wave && this.technique.has('1310') && this.e('1310')) o.set('火弱点', 2)
    if (opening) {
      if (this.e('1301') && this.technique.has('1301')) o.set('酩酊', 2)
      if (this.e('1222') && this.technique.has('1222'))
        o.set('醇醉', 2, { breakAmp: pct(this.team[this.owner('1222')], 'ult', 3) })
      if (this.e('1218') && this.technique.has('1218') && this.lands(this.owner('1218'))) this.ash(1)
      if (this.e('1225') && this.technique.has('1225') && this.lands(this.owner('1225')))
        o.set('狐祈', 2, { ignore: pct(this.team[this.owner('1225')], 'skill', 3) })
    }
  }
  private arc(n: number) {
    if (!this.f || !this.e('1307')) return
    const i = this.owner('1307'),
      u = this.team[i],
      o = this.enemy
    if (n > 0) o.arc += n + Number(has(u, 6)) + Number(o.has('揭露') && this.chance(0.5))
    this.f.openingEffect(i, '奥迹', pct(u, 'talent') + pct(u, 'talent', 2) * o.arc, 99)
  }
  private ash(n: number) {
    if (!this.f || !this.e('1218')) return
    const i = this.owner('1218'),
      u = this.team[i],
      o = this.enemy
    o.ash = Math.min(has(u, 6) ? 9 : 5, o.ash + n)
    o.set('烬煨', 2, { vuln: pct(u, 'talent', 1) + (o.ash - 1) * pct(u, 'talent', 2) })
    this.f.openingEffect(i, '烬煨', pct(u, 'talent', 5) + (has(u, 2) ? 300 : 0), 2)
  }
  enter(i: number) {
    this.enteredGuard = this.guard
    this.ally[i].enter()
    if (i === this.owner('1223')) this.mozeRefund = true
    if (!this.e('1313')) for (const bar of this.ally) bar.live.delete('蒙福者')
    if (!this.e('1314')) for (const bar of this.ally) bar.live.delete('收债人')
    // 蒙福者与收债人的剩余时间由施放者回合决定，不按受益者的行动计时。
    const source = this.team[i].id
    if (source === '1313' || source === '1314') {
      const name = source === '1313' ? '蒙福者' : '收债人'
      for (const r of this.ally) {
        const e = r.live.get(name)
        if (!e) continue
        if (e.turns.turns <= 1) r.live.delete(name)
        else r.set(name, e.turns.turns - 1, e.value)
      }
    }
    this.spent = 0
    this.duelRefund = false
    // 明示本人回合开始扣减的效果不由通用回合末逻辑处理。
    const key = (
      { '1218': '结界', '1225': '炽灼', '1315': '对峙', '1309': '咏唱', '8005': '伴舞' } as Record<
        string,
        string
      >
    )[this.team[i].id]
    const active = this.ally[i].live.get(key)
    if (active) {
      active.turns.leave()
      if (active.turns.turns) this.ally[i].set(key, active.turns.turns, active.value)
      else this.ally[i].live.delete(key)
    }
    switch (this.team[i].id) {
      case '1308':
        if (this.e('1308', 2)) this.stack('1308')
        break
      case '1304':
        this.chips = 0
        break
      case '1224':
        this.marchFua = true
        if (this.e('1224', 4)) this.h.energy(i, 5)
        break
      case '1220':
        if (this.feiReady) this.feiPoint()
        this.feiReady = true
        this.feiCount = 0
        break
      case '1310':
        this.extraReady = true
        break
      case '1313':
        if (this.e('1313', 4)) this.h.energy(i, 8)
        break
    }
    if (this.getCollector(i)) this.pawn = Math.min(50, this.pawn + 3)
  }
  leave(i: number) {
    this.ally[i].leave()
    if (this.overflow && this.e('1306')) {
      const n = Math.min(this.overflow, (this.e('1306', 4) ? 8 : 7) - this.h.sp())
      if (n > 0) {
        this.overflow -= n
        this.h.point(n)
      }
    }
  }
  enemyEnter() {
    this.enteredGuard = this.guard
    const o = this.enemy
    o.enter()
    if (o.has('揭露') && this.e('1307', 4)) this.energy('1307', 8)
  }
  private enemyDream = false
  private enemyMoves = 0
  enemyMove() {
    if (this.enemyMoves++ > 0) this.enemyDream = false
  }
  enemyMarked() {
    if (this.enemyDream || !this.e('1308')) return
    this.enemyDream = true
    this.stack('1308', 1, this.f?.index)
    this.h.note?.('黄泉天赋', '敌方行动中施加负面 · 残梦 +1')
  }
  enemyAct() {
    this.enemyMoves = 0
    this.enemyDream = false
    // 先完成回合开始的持续伤害，真正开始行动时才消耗一次结界判定。
    if (this.timed('1218', '结界') && this.fieldUses > 0) {
      const i = this.owner('1218')
      if (this.lands(i, val(this.team[i], 'ult', 1))) {
        this.fieldUses--
        this.ash(1)
        this.h.inflict(i)
        this.enemyMarked()
      }
    }
  }
  enemyLeave() {
    const o = this.enemy
    o.leave()
    if (!o.has('烬煨')) o.ash = 0
  }
  dot(effect: string, begin: boolean) {
    if (!this.e('1307')) return
    const o = this.enemy
    if (effect === '奥迹') {
      o.arc = Math.min(this.e('1307', 6) ? 80 : 50, o.arc)
      if (begin && !o.has('揭露')) o.arc = Math.ceil(o.arc / 2)
      this.arc(0)
    }
    if (this.lands(this.owner('1307'), 0.65)) this.arc(1)
  }
  get frozenSource() {
    return this.frozen ? this.owner('1312') : -1
  }
  get frozen() {
    return this.enemy.has('米沙冻结')
  }
  get negatives() {
    return (
      this.enemy.live.size -
      Number(this.enemy.has('烬煨')) +
      Number(this.key >= 0 && this.mark > 0 && this.key === this.prey) +
      Number(this.key >= 0 && this.key === this.duel && !!this.timed('1315', '对峙')) +
      Number(this.e('1308', 4)) +
      Number(!!this.timed('1218', '结界'))
    )
  }
  get enemyAttack() {
    return (
      1 - (this.enemy.stat('reduce') + (this.timed('1218', '结界') && this.e('1218', 4) ? 15 : 0)) / 100
    )
  }
  statusFor(instance: number) {
    const o = this.enemies.get(instance)
    if (!o) return []
    return [
      ...[...o.live.keys()].filter((k) => k !== '烬煨'),
      ...(this.crimson?.value(instance) ? ['集真赤 × ' + this.crimson.value(instance)] : []),
      ...(o.arc ? ['奥迹 × ' + o.arc] : []),
      ...(o.ash ? ['烬煨 × ' + o.ash] : []),
      ...(this.prey === instance && this.mark ? ['猎物 × ' + this.mark] : []),
    ]
  }
  actorState(i: number) {
    const id = this.team[i].id
    const counters: Record<string, string> = {
      '1304': '盲注 ' + this.blind + ' / 10',
      '1312': '终结技基础段数 ' + this.misha,
      '1315': '优势口袋 ' + this.pocket + ' / 3',
      '1314': '充能 ' + this.jade + ' / 8 · 当品 ' + this.pawn,
      '1224': '充能 ' + this.student + ' / 10',
      '1222': '浮元剩 ' + this.rabbitCount + ' 次',
      '1317': '彩墨 ' + this.seal + ' · 充能 ' + this.stacks,
      '1223': '猎物剩 ' + this.mark + ' 次',
      '1306': '溢出战技点 ' + this.overflow + (this.free ? ' · 下次免费' : ''),
      '1308': '四相断我 ' + this.extraDream + ' / 3',
      '1220': this.feiHalf ? '飞黄进度 1 / 2' : '',
      '1218': this.timed('1218', '结界') ? '结界剩 ' + this.fieldUses + ' 次' : '',
      '1221': this.guard ? '格挡' : this.lastSlash ? '下一次斩转灭' : '',
    }
    return [
      ...(counters[id] ? [counters[id]] : []),
      ...[...this.ally[i].live.keys()].filter((k) => k !== '雷心'),
      ...(this.ally[i].has('雷心') ? ['雷心 ' + this.ally[i].live.get('雷心')!.value.bonus + '%'] : []),
      ...(this.team[i].id === '1309' && this.concert ? ['协奏'] : []),
      ...(this.team[i].id === '1310' && this.transformed ? ['完全燃烧'] : []),
    ]
  }
  absent(i: number) {
    return (
      this.team[i]?.id === '1223' && this.mark > 0 && this.team.some((_, k) => k !== i && this.alive(k))
    )
  }
  taunt() {
    if (this.guard) return this.owner('1221')
    if (this.timed('1315', '对峙') && this.duel === this.key) return this.owner('1315')
    return -1
  }
  mitigate(i: number) {
    const u = this.team[i]
    if (u.id === '1221' && this.guard) return 20
    if (u.id === '1315' && this.timed('1315', '对峙'))
      return this.duel === this.key ? (has(u, 4) ? -3 : -15) : 30
    if (u.id === '1310')
      return (
        pct(u, 'talent') *
        (this.transformed ? 1 : Math.min(1, (1 - (this.f?.life.fraction(i) ?? 1)) / 0.8))
      )
    return 0
  }
  protected(i: number) {
    return (this.team[i].id === '1309' && this.concert) || (this.team[i].id === '1221' && this.guard)
  }
  blocked(i: number) {
    const id = this.team[i].id
    return (id === '1309' && this.concert) || this.absent(i)
  }
  memoAura(i: number) {
    const robin = this.owner('1309'),
      bird = this.team[robin]
    return {
      atk: this.concert ? this.songAtk : 0,
      atkPct: this.e('1306') ? 45 : 0,
      pen: this.concert && this.e('1309', 1) ? 24 : 0,
      cd:
        (bird ? pct(bird, 'talent') : 0) +
        (this.enemy.has('惊惶') ? pct(this.team[this.slot['1304']], 'ult', 2) : 0),
      bonus:
        (bird && this.timed('1309', '咏唱') ? pct(bird, 'skill') : 0) +
        (this.e('1307') ? Math.min(72, this.h.ehr(this.owner('1307')) * 0.6) : 0),
    }
  }
  summon(i: number) {
    return this.legacySummon(i) || !!this.h.summon?.(i)
  }
  legacySummon(i: number) {
    const id = this.team[i].id
    return id === '1204' || id === '1112' || (id === '1222' && this.rabbitCount > 0)
  }
  get time() {
    return Math.min(
      this.e('1222') ? this.rabbit : Infinity,
      this.e('1309') ? this.song : Infinity,
      this.e('1310') ? this.burn : Infinity,
    )
  }
  step(dt: number) {
    this.rabbit -= dt
    this.song -= dt
    this.burn -= dt
  }
  fire() {
    const t = this.time
    if (t === this.burn) {
      this.burn = Infinity
      return '完全燃烧结束'
    }
    if (t === this.song) {
      this.song = Infinity
      this.advance('1309', 100)
      return '协奏结束'
    }
    this.rabbit = --this.rabbitCount > 0 ? 10000 / 90 : Infinity
    this.rabbitFollow()
    return '浮元'
  }
  private rabbitFollow() {
    const i = this.owner('1222')
    if (i < 0) return
    this.queue(
      '1222',
      '浮元',
      2 * pct(this.team[i], 'talent', 1) + (this.e('1222', 6) ? 200 : 0),
      1,
      0,
      0,
      0,
      true,
    )
  }
  private summonRabbit() {
    if (!this.rabbitCount) this.rabbit = 10000 / 90
    else this.rabbit = Math.max(0, this.rabbit - 2000 / 90)
    this.rabbitCount = Math.min(5, this.rabbitCount + 3)
  }
  status(i: number, k: Stat) {
    return this.ally[i].stat(k)
  }
  speed(i: number) {
    const u = this.team[i]
    return (
      this.status(i, 'spd') +
      (u.id === '1310' && this.transformed ? val(u, 'ult', 2) : 0) +
      u.c.spd *
        ((this.concert && this.e('1309', 2) ? 0.16 : 0) +
          (this.seal && this.e('1317', 4) ? 0.12 : 0) +
          (this.master === i ? val(this.team[this.slot['1224']], 'skill') : 0) +
          (u.id === '1224' && has(u, 1) && this.master >= 0 ? 0.1 : 0))
    )
  }
  resistance(i: number) {
    const u = this.team[i]
    return (
      this.status(i, 'res') +
      (u.id === '1310' && this.transformed ? pct(u, 'talent', 3) : 0) +
      (this.concert && this.e('1309', 4) ? 50 : 0) +
      (this.f?.life.protectedByAventurine(i) && this.e('1304')
        ? pct(this.team[this.owner('1304')], 'talent', 3)
        : 0) +
      ((u.id === '1301' && has(u, 1)) || (u.id === '1310' && this.transformed && has(u, 4)) ? 50 : 0)
    )
  }
  healBonus(i: number) {
    const id = this.team[i].id
    return id === '1301'
      ? Math.min(75, this.h.impact(i) / 2)
      : id === '1222'
        ? Math.min(20, this.h.impact(i) / 10)
        : 0
  }
  private calculating = false
  impact(i: number): number {
    const u = this.team[i],
      id = u.id,
      hmc = this.owner('8005')
    let be = this.status(i, 'be')
    if (id === '1301' && has(u, 6)) be += 20
    if (id === '1225') be += 30
    if (id === '1310' && this.transformed) be += 25
    if (this.seal && id === '1317') be += pct(u, 'ult', 1)
    if (this.prayer(i)) be += pct(this.team[this.slot['1225']], 'skill', 1)
    if (this.timed('8005', '伴舞')) be += pct(this.team[hmc], 'ult', 2)
    if (this.calculating) return be
    this.calculating = true
    try {
      if (id === '1310') be += Math.max(0, Math.floor((this.h.atk(i) - 1800) / 10)) * 0.8
      if (hmc >= 0 && i !== hmc && has(this.team[hmc], 4)) be += this.h.impact(hmc) * 0.15
    } finally {
      this.calculating = false
    }
    return be
  }
  stats(i: number, a?: Action | 'dot') {
    const u = this.team[i],
      id = u.id,
      b = this.ally[i],
      o = this.enemy
    let { crit, cd, bonus, atkPct, atk, ignore, pen } = offenseTotals(b.live)
    if (this.e('1306')) {
      atkPct += 45 + (b.has('谜诡') && this.e('1306', 1) ? 40 : 0)
      if (b.has('花火')) pen += 10
    }
    if (this.e('1307')) bonus += Math.min(72, this.h.ehr(this.owner('1307')) * 0.6)
    if (this.e('1309')) {
      const bird = this.team[this.owner('1309')]
      cd += pct(bird, 'talent')
      if (this.timed('1309', '咏唱')) bonus += pct(bird, 'skill')
      if (this.concert) {
        atk += this.songAtk
        if (a === 'follow') cd += 25
        if (has(bird, 1)) pen += 24
      }
    }
    if (this.e('1304', 1) && this.f?.life.protectedByAventurine(i)) cd += 20
    if (o.ash && this.e('1218', 1)) bonus += 40
    if (this.mark && this.prey === this.key) {
      if (this.e('1223', 2)) cd += 40
    }
    if (o.has('惊惶')) cd += pct(this.team[this.slot['1304']], 'ult', 2)
    if (b.has('星期日') && this.e('1313', 1)) ignore += a === 'follow' && this.summon(i) ? 40 : 16
    if (id === '1308') {
      if (has(u, 1) && (this.negatives || this.f?.statuses)) crit += 18
      if (a === 'ult') pen += pct(u, 'talent', 1)
      if (has(u, 6)) pen += 20
    }
    if (id === '1304') {
      crit += Math.min(
        48,
        Math.max(0, Math.floor(((this.f?.life.defense(i) ?? u.def) - 1600) / 100)) * 2,
      )
      if (has(u, 6))
        bonus += 50 * Math.min(3, this.f?.life.shield.filter((n, k) => n > 0 && k !== i).length ?? 0)
    }
    if (id === '1315') {
      if (has(u, 1)) ignore += 16
      const be = this.h.impact(i)
      crit += Math.min(30, be / 10)
      cd += Math.min(150, be / 2)
    }
    if (id === '1310' && this.transformed) {
      if (has(u, 1) && a === 'skill') ignore += 15
      if (has(u, 6)) pen += 20
    }
    if (id === '1314') {
      cd += this.pawn * pct(u, 'talent')
      atkPct += this.pawn * 0.5
      if (has(u, 1) && a === 'follow') bonus += 32
      if (has(u, 2) && this.pawn >= 15) crit += 18
      if (has(u, 6) && this.ally[this.collector]?.has('收债人')) pen += 20
    }
    if (id === '1218') atkPct += Math.max(0, Math.min(4, Math.floor((this.h.ehr(i) - 80) / 15))) * 60
    if (id === '1221' && a === 'follow') {
      if (has(u, 2)) ignore += 20
      if (has(u, 6) && this.enhancedCounter) {
        crit += 15
        pen += 20
      }
    }
    if (id === '1220' && a === 'follow') {
      cd += 36
      if (has(u, 6)) pen += 20
    }
    if (id === '1222') atkPct += Math.min(50, this.h.impact(i) * 0.25)
    if (id === '1224' && this.master >= 0 && this.student >= 7) bonus += pct(u, 'talent', 1)
    if (id === '1317' && this.seal && has(u, 1)) ignore += 15
    if (id === '1312' && (this.frozen || this.f?.has('冻结'))) cd += 30
    return { atkPct, bonus, crit, cd, ignore, pen, atk }
  }
  shred() {
    return (
      this.enemy.stat('ignore') +
      (this.f?.gauge.broken && this.e('1222', 1) ? 20 : 0) +
      (this.timed('1306', '耗点') && this.e('1306', 2) ? this.flowers * 10 : 0)
    )
  }
  weak(t: string) {
    return (t === '火' && this.enemy.has('火弱点')) || (t === '物理' && this.enemy.has('物理弱点'))
  }
  res(t: string) {
    const o = this.enemy
    return (
      (this.e('1218', 6) ? o.ash * 3 : 0) +
      (this.rabbitCount && this.e('1222', 6) ? 20 : 0) +
      o.stat('pen') +
      (this.e('1307', 1) &&
      ({ 风: '风化', 火: '灼烧', 物理: '裂伤', 雷: '触电' } as Record<string, string>)[t] &&
      this.f?.has(({ 风: '风化', 火: '灼烧', 物理: '裂伤', 雷: '触电' } as Record<string, string>)[t])
        ? 25
        : 0)
    )
  }
  vuln(i: number, a?: Action | 'dot') {
    let v = this.enemy.stat('vuln')
    if (
      a === 'ult' ||
      (a === 'follow' && this.team[i]?.id === '1308' && this.team[i].exRank) ||
      (a === 'follow' && this.team[i]?.id === '1220' && this.e('1220', 6)) ||
      ((a === 'basic' || a === 'skill') && this.team[i]?.id === '1308' && this.e('1308', 6))
    )
      v +=
        (this.timed('1218', '结界') ? pct(this.team[this.slot['1218']], 'ult', 2) : 0) +
        (this.e('1308', 4) ? 8 : 0)
    if (
      this.mark &&
      this.prey === this.key &&
      (a === 'follow' || (a === 'ult' && ['1220', '1223'].includes(this.team[i]?.id)))
    )
      v += 25
    if (
      i === this.owner('1315') &&
      i >= 0 &&
      this.duel === this.key &&
      (this.timed('1315', '对峙') || this.duelFinish === this.key)
    )
      v += pct(this.team[i], 'skill') + (this.e('1315', 4) ? 12 : 0)
    if (this.timed('1306', '耗点')) {
      const s = this.team[this.slot['1306']]
      v += this.flowers * (pct(s, 'talent', 1) + (this.ally[i]?.has('谜诡') ? pct(s, 'ult', 2) : 0))
    }
    return v
  }
  private masterAttack() {
    return ['巡猎', '智识', '毁灭', '欢愉', '记忆'].includes(this.team[this.master]?.c.path)
  }
  breaking(i: number, a: Action, be: number) {
    const u = this.team[i],
      id = u.id
    let efficiency = this.status(i, 'eff'),
      amp = this.enemy.stat('breakAmp'),
      superRatio = 0
    if (this.enemy.has('酩酊')) amp += pct(this.team[this.slot['1301']], 'talent')
    if (this.prayer(i)) {
      if (this.e('1225', 1)) efficiency += 50
      if (this.e('1225', 4)) amp += 20
    }
    if (id === '1225' && has(u, 6)) efficiency += 50
    if (id === '1301' && has(u, 6)) efficiency += 20
    if (id === '1222' && has(u, 1)) efficiency += 50
    if (id === '1315' && a === 'basic' && this.duel === this.key) efficiency += 50 * this.pocket
    if (id === '1224' && this.master >= 0 && !this.masterAttack() && a !== 'ult')
      efficiency = 100 + 2 * efficiency
    if (id === '1220' && a === 'ult' && !this.f?.gauge.broken) efficiency += 100
    if (this.timed('8005', '伴舞')) superRatio += 1.7 - 0.1 * Math.max(1, Math.min(5, this.count))
    if (this.e('1225')) superRatio += 1
    if (id === '1310' && this.transformed) {
      efficiency += pct(u, 'ult', 1) + (has(u, 6) ? 50 : 0)
      amp += pct(u, 'ult')
      superRatio += be >= 300 ? 1.5 : be >= 150 ? 1 : 0
    }
    if (id === '1317' && this.seal) {
      efficiency += pct(u, 'ult')
      if (a === 'basic') superRatio += 0.6
    }
    return { efficiency, breakAmp: amp, superRatio }
  }
  universal(i: number) {
    if (
      this.team[i].id === '1224' &&
      this.master >= 0 &&
      this.f?.gauge.weak(this.team[this.master].c.element)
    )
      return 1
    return this.prayer(i) ? 0.5 : 0
  }
  priority(i: number) {
    const id = this.team[i].id
    return (
      (id === '1310' && this.transformed) ||
      (id === '1315' && this.duel === this.key) ||
      (id === '1224' && this.master === -1) ||
      (id === '1314' && !this.ally[this.collector]?.has('收债人')) ||
      (id === '1223' && !this.mark)
    )
  }
  get exo() {
    return this.e('1225') ? 0.4 : 0
  }
  shatter(i: number) {
    let delay = 0
    if (this.e('8005')) {
      delay += 30
      this.energy('8005', val(this.team[this.slot['8005']], 'talent'))
    }
    if (this.e('1225')) {
      delay += 15
      if (this.e('1225', 2)) this.energy('1225', 3)
      const j = this.slot['1225'],
        n = this.h.impact(j) >= 220 ? 18 : 6
      this.ally.forEach((b, k) => {
        if (j !== k) {
          const key =
            (b.live.get('击破增益一')?.turns.turns ?? 0) <= (b.live.get('击破增益二')?.turns.turns ?? 0)
              ? '击破增益一'
              : '击破增益二'
          b.set(key, 2, { be: n })
        }
      })
    }
    if (this.e('1317')) {
      const j = this.slot['1317'],
        elite = this.f?.target.rank !== 'normal'
      this.stacks = Math.min(this.e('1317', 6) ? 15 : 10, this.stacks + 1 + Number(elite))
      if (elite) this.h.energy(j, 10)
      this.enemy.set('击破易伤', 2, {
        breakAmp: 2 + Math.min(8, Math.max(0, Math.floor((this.h.atk(j) - 2400) / 100))),
      })
    }
    if (this.team[i].id === '1310' && this.transformed && this.extension < 3) {
      this.burn += 1000 / 70
      this.extension++
    }
    return delay
  }
  spentPoints(i: number, n: number) {
    if (!n) return
    this.spent += n
    if (this.e('1306')) {
      const s = this.ally[this.slot['1306']]
      if (this.spent >= 3) this.free = true
      if (!s.has('耗点')) this.flowers = 0
      this.flowers = Math.min(3, this.flowers + n)
      s.set('耗点', 2)
      if (this.ally[i]?.has('花火')) this.energy('1306', 1)
    }
    if (this.e('1312')) {
      this.misha = Math.min(10, this.misha + n)
      this.energy('1312', n * val(this.team[this.slot['1312']], 'talent'))
    }
  }
  private support(i: number) {
    const available = this.team
      .map((_, k) => k)
      .filter((k) => k !== i && this.alive(k) && !this.blocked(k))
    if (available.includes(this.preferred)) return this.preferred
    return available.find((k) => this.team[k].p.role === '输出') ?? available[0] ?? i
  }
  cost(i: number) {
    const id = this.team[i].id
    return (id === '1306' && this.free) || (id === '1310' && this.transformed && this.e(id, 1)) ? 0 : 1
  }
  skill(i: number, sp: number) {
    const id = this.team[i].id,
      b = this.ally[i],
      life = this.f?.life
    if (this.cost(i) > sp) return false
    switch (id) {
      case '1301':
        return !b.has('强化普攻') && !!life && life.fraction(life.lowest()) < 0.65
      case '1304':
        return !!life && life.shield.some((s, j) => life.alive(j) && s < 0.12 * life.max[j])
      case '1309':
        return !b.has('咏唱')
      case '1314':
        return !this.alive(this.collector) || !this.ally[this.collector]?.has('收债人')
      case '1315':
        return !b.has('对峙') || this.duel !== this.key
      case '1223':
        return this.team.some((_, j) => j !== i && this.alive(j))
      case '1224':
        return this.student < 7 && (this.master < 0 || !this.alive(this.master))
      case '1225':
        return !this.alive(this.foxTo) || !b.has('炽灼')
      case '1317':
        return !this.seal
      case '1222':
        return this.rabbitCount <= 1 || (!!life && life.fraction(life.lowest()) < 0.7)
      case '1218':
      case '1307':
        return !this.enemy.has(id === '1218' ? '烬煨' : '天鹅减防') || sp >= 2
      default:
        return true
    }
  }
  locked(id: string) {
    const key =
      id === '1315' && this.timed(id, '对峙') ? this.duel : id === '1223' && this.mark ? this.prey : -1
    if (key < 0) return
    const j = this.f?.foes.findIndex((x) => x.instance === key && x.hp > 0)
    if (j !== undefined && j >= 0) return j
  }
  canUlt(i: number) {
    const id = this.team[i].id
    return !(
      (id === '1310' && this.transformed) ||
      (id === '1317' && this.seal) ||
      (id === '1309' && this.concert) ||
      (id === '1221' && this.guard)
    )
  }
  private addCrit(i: number, k: number) {
    const u = this.team[i],
      b = this.ally[k],
      name = has(u, 6)
        ? ['暴击1', '暴击2', '暴击3'].sort(
            (a, c) => (b.live.get(a)?.turns.turns ?? 0) - (b.live.get(c)?.turns.turns ?? 0),
          )[0]
        : '暴击1'
    b.set(name, has(u, 6) ? 4 : 3, { crit: pct(u, 'talent') })
  }
  // 同类属性换算不递归放大，先从暴伤来源中剔除已经转化过的两项。
  derivedCD(i: number) {
    const b = this.ally[i]
    return (b.live.get('花火')?.value.cd ?? 0) + (b.live.get('蒙福者')?.value.cd ?? 0)
  }
  private addSkill(i: number, k: number) {
    const u = this.team[i]
    this.ally[k].set('花火', 2, {
      cd: this.h.cd(i) * (val(u, 'skill') + (has(u, 6) ? 0.3 : 0)) + pct(u, 'skill', 1),
    })
  }
  private feiPoint() {
    if (++this.feiHalf >= 2) {
      this.stack('1220')
      this.feiHalf -= 2
    }
  }
  private counter(strong: boolean, bonus = 0, guarded = strong) {
    const i = this.owner('1221')
    if (i < 0) return
    const u = this.team[i],
      extra = strong ? (has(u, 1) ? 9 : 6) : 0
    this.queue(
      '1221',
      strong ? '勘破·灭' : guarded ? '勘破·斩' : '反击',
      guarded ? pct(u, 'ult') + extra * pct(u, 'ult', 6) : pct(u, 'talent'),
      1,
      5,
      bonus + (guarded && has(u, 1) ? 20 : 0),
      guarded ? pct(u, 'ult', 1) : 0,
    )
    if (guarded) {
      this.enteredGuard = false
      this.lastSlash = !strong
      this.guard = false
    }
  }
  controlWard(i: number) {
    if (this.protected(i)) return true
    const b = this.ally[i]
    if (i !== this.owner('1304') || !this.f?.life.protectedByAventurine(i) || b.has('坚垣免控冷却'))
      return false
    b.set('坚垣免控冷却', 2)
    this.h.note?.('砂金 · 坚垣筹码', '免疫本次控制，进入两回合冷却')
    return true
  }
  struck(i: number, fortified: boolean) {
    if (fortified && this.e('1304')) this.pendingBlind += i === this.owner('1304') ? 2 : 1
    if (i === this.owner('1221')) this.counterHit = true
  }
  endStrike() {
    if (this.pendingBlind) this.addBlind(this.pendingBlind)
    this.pendingBlind = 0
    if (this.counterHit) {
      this.energy('1221', 15)
      this.counter(this.guard)
    } else this.enemySkill()
    this.counterHit = false
  }
  enemySkill() {
    if (this.guard && this.e('1221', 6)) this.counter(true)
  }
  // 格挡从开大之后进入的第一个普通回合起观察。召唤物时点不消耗格挡。
  endGuard() {
    if (!this.guard || !this.enteredGuard || this.f?.done || !this.e('1221')) return false
    const prior = this.f?.index ?? 0
    const candidates = this.f?.selectable() ?? []
    if (candidates.length)
      this.h.focus(
        candidates[
          Math.floor(roll(this.seed, this.sample, 1221, this.random++, 771) * candidates.length)
        ],
      )
    this.counter(this.lastSlash, 0, true)
    this.h.focus(prior)
    return true
  }
  loss(i: number) {
    const k = this.owner('1222')
    if (
      k < 0 ||
      !this.rabbitCount ||
      !this.f ||
      this.ally[k].has('紧急治疗') ||
      this.f.life.fraction(this.f.life.lowest()) > 0.6
    )
      return
    this.ally[k].set('紧急治疗', 2)
    this.rabbitFollow()
  }
  redTarget() {
    return this.crimson?.select() ?? -1
  }
  begin() {
    this.duelFinish = -1
    this.crimson?.begin()
    this.dream = false
  }
  // 所有命中、光锥和结界的挂负面合并为一次天赋。奇缘本身固定回能单独结算。
  finishDream(actor: number, a: Action, broken: boolean) {
    if (!this.e('1308') || (this.team[actor]?.id === '1308' && a === 'ult')) return
    if (this.dream || broken) {
      this.stack('1308', 1, this.crimson?.select(true))
      this.h.note?.('黄泉天赋', '本次行动施加负面或击破 · 残梦 +1')
    }
    this.dream = false
  }
  inflict() {
    this.crimson?.record()
    this.dream = true
  }
  get fuyuan() {
    return this.rabbitCount
  }
  get pocketCount() {
    return this.pocket
  }
  get breakTeam() {
    return this.e('1225') || !!this.timed('8005', '伴舞')
  }
  move(i: number, a: Action, sp: number, job?: Follow, recipient?: number): Move {
    const u = this.team[i],
      id = u.id,
      b = this.ally[i],
      life = this.f?.life
    const skill = a === 'skill',
      ult = a === 'ult',
      basic = a === 'basic',
      follow = a === 'follow',
      k =
        recipient !== undefined && recipient >= 0 && this.alive(recipient) ? recipient : this.support(i)
    const m: Move = { cost: skill ? this.cost(i) : basic ? -1 : 0 }
    const set = (v: Move) => Object.assign(m, v)
    const buff = (j: number) => {
      m.buffTo = j
    }
    const heal = (raw: number, clean = false) => {
      if (life)
        this.team.forEach((_, j) => {
          if (clean) this.h.clean(i, j)
          life.heal(i, j, raw, skill ? 'skill' : ult ? 'ult' : 'talent')
        })
    }
    switch (id) {
      case '1306':
        if (skill) {
          this.free = false
          if (has(u, 1)) b.set('加速', 2, { spd: u.c.spd * 0.15 })
          this.addSkill(i, k)
          buff(k)
          if (has(u, 6))
            this.ally.forEach((r, j) => {
              if (r.has('谜诡') && j !== k) this.addSkill(i, j)
            })
          if (k !== i) this.h.advance(k, 50)
        }
        if (ult) {
          this.overflow = Math.min(
            10,
            this.overflow + Math.max(0, sp + 6 + Number(has(u, 4)) - (has(u, 4) ? 8 : 7)),
          )
          this.h.point(6 + Number(has(u, 4)))
          this.group('谜诡', 3, {})
          buff(-1)
          if (has(u, 6) && this.ally.some((r) => r.has('花火')))
            this.ally.forEach((_, j) => this.addSkill(i, j))
        }
        break
      case '1307':
        if (skill) m.pattern = { ...blast, splash: 1 }
        if (ult) {
          m.pattern = wide
          this.eachTarget('all', () =>
            this.enemy.set('揭露', 2, { vuln: pct(u, 'ult', 2) + (has(u, 4) ? 20 : 0) }),
          )
          this.inflict()
        }
        break
      case '1312':
        if (skill) {
          this.misha = Math.min(10, this.misha + 1)
          m.pattern = { ...blast, splash: pct(u, 'skill', 1) / u.p.skill }
        }
        if (ult) {
          const n = this.misha + (has(u, 1) ? Math.min(5, this.count) : 0)
          this.misha = 3
          set({
            mult: n * (pct(u, 'ult', 1) + (has(u, 4) ? 6 : 0)),
            hits: equal(n),
            lossSplit: [10, ...Array(n - 1).fill(5)].map((v) => v / (5 * n + 5)),
            toughness: 5 * n + 5,
            pattern: { bounce: n, loss: 5 },
          })
          if (has(u, 6)) {
            b.set('米沙增伤', 1, { bonus: 30 })
            b.set('战技返还', 99)
          }
        }
        break
      case '1308': {
        const allies =
          this.team.filter((v, j) => j !== i && v.c.path === '虚无').length + Number(has(u, 2))
        m.factor = allies >= 2 ? 1.6 : allies ? 1.15 : 1
        if (skill) {
          this.stack(id, 1, this.f?.index)
          m.pattern = { ...blast, splash: pct(u, 'skill', 1) / u.p.skill }
        }
        if (ult) {
          // 真正的各刀倍率由受击当刻印记决定，此处保留未进入战斗的固定靶分支。
          m.mult = pct(u, 'ult', 5) + 150
          m.universal = 1
          m.approximate = true
          if (this.f && this.crimson) {
            const marks = this.crimson
            const base = b.live.get('雷心')?.value.bonus ?? 0
            let boost = base,
              refreshed = false
            m.slashes = {
              initial: base,
              next: () => marks.select(),
              strike: (j) => {
                if (marks.value(this.f!.foes[j].instance)) {
                  boost = Math.min(90, boost + 30)
                  refreshed = true
                }
                return boost
              },
              transfer: () => marks.transfer(),
              consume: (j) => marks.consume(j),
              clear: () => {
                marks.reset()
                if (refreshed) b.set('雷心', 3, { bonus: boost })
              },
            }
          }
        }
        if (job?.exRank === 'crimson') {
          m.pattern = {
            all: true,
            splash: 1,
            front: 10,
            loss: 10,
            bounce: 6,
            extra: 80 / 780,
            extraLoss: 0,
          }
          m.mult = 780
          m.toughness = 10
          m.hits = [300 / 780, ...Array(6).fill(80 / 780)]
          m.lossSplit = [1, 0, 0, 0, 0, 0, 0]
          return m
        }
        if (has(u, 6)) m.universal = 1
        break
      }
      case '1301':
        if (ult) m.pattern = wide
        if (skill && life) {
          const j =
            recipient !== undefined && recipient >= 0 && this.alive(recipient)
              ? recipient
              : (this.team
                  .map((_, idx) => idx)
                  .filter(
                    (idx) =>
                      life.alive(idx) &&
                      !life.hooks.absent?.(idx) &&
                      life.hooks.selectable?.(idx) !== false,
                  )
                  .sort((a, b) => life.fraction(a) - life.fraction(b))[0] ?? i)
          buff(j)
          if (has(u, 2)) {
            this.h.clean(i, j)
            this.ally[j].set('抵抗', 2, { res: 30 })
          }
          life.heal(i, j, val(u, 'skill'), 'skill')
        }
        if (basic && b.has('强化普攻')) {
          b.live.delete('强化普攻')
          set({
            label: '强化普攻',
            mult: pct(u, '08'),
            toughness: 30,
            hits: equal(3),
            lossSplit: equal(3),
            boosted: true,
          })
        }
        break
      case '1304':
        if (ult) {
          this.enemy.set('惊惶', 3)
          this.inflict()
          this.h.inflict(i)
        }
        if (skill) {
          this.fortify(i)
          buff(-1)
        }
        if (ult) {
          const n = 1 + Math.floor(roll(this.seed, this.sample, 1304, this.random++, 3) * 7)
          this.addBlind(outlook(this.f?.cfg)?.events.has('aventurineBet') ? 7 : n)
        }
        if (follow) {
          if (has(u, 4)) b.set('盲注防御', 2, { def: 40 })
          const n = job!.hits
          set({
            hits: equal(n),
            lossSplit: equal(n),
            toughness: (10 * n) / 3,
            pattern: { bounce: n, loss: 10 / 3, random: true },
          })
        }
        break
      case '1309':
        if (skill) {
          b.set('咏唱', 3)
          m.energy = 35
          buff(-1)
        }
        if (ult) {
          this.songAtk = this.h.atk(i) * val(u, 'ult') + val(u, 'ult', 2)
          this.song = 10000 / val(u, 'ult', 1)
          this.chords = 0
          this.h.advanceAll(100, i)
          if (has(u, 4)) this.team.forEach((_, j) => this.h.releaseControls?.(j))
          buff(-1)
        }
        break
      case '1315':
        if (skill) {
          this.duel = this.key
          b.set('对峙', 2)
          if (this.technique.delete(id)) this.enemy.set('物理弱点', 2)
          this.inflict()
        }
        if (basic && b.has('对峙') && this.duel === this.key)
          set({
            label: '强化普攻',
            boosted: true,
            mult: pct(u, '08'),
            cost: 0,
            toughness: 20,
            hits: equal(6),
            lossSplit: equal(6),
          })
        if (ult) {
          this.enemy.set('物理弱点', 2)
          this.inflict()
          if (this.f) this.f.foe.gap = shift(this.f.foe.gap, -40)
        }
        break
      case '8005':
        if (skill) {
          const n = has(u, 6) ? 7 : 5
          set({
            mult: n * pct(u, 'skill'),
            hits: equal(n),
            lossSplit: [20, ...Array(n - 1).fill(5)].map((v) => v / (15 + n * 5)),
            toughness: 15 + n * 5,
            pattern: { bounce: n, loss: 5 },
            energy: 6 * n,
          })
        }
        if (ult) {
          b.set('伴舞', 3)
          buff(-1)
        }
        break
      case '1310':
        if (ult) {
          this.extension = 0
          this.burn = 10000 / val(u, 'ult', 3)
          m.energy = 0
        } else if (this.transformed) {
          life?.heal(i, i, (life?.max[i] ?? 0) * (skill ? 0.25 : 0.2), 'skill')
          if (skill) {
            this.eachTarget('blast', () => this.enemy.set('火弱点', 2))
            this.inflict()
            set({
              boosted: true,
              label: '强化战技',
              mult: pct(u, '09') + Math.min(360, this.h.impact(i)) * val(u, '09', 4),
              pattern: { splash: 0.5, loss: 15 },
              toughness: 30,
              hits: equal(5),
              lossSplit: [0.15, 0.15, 0.15, 0.15, 0.4],
              energy: 0,
            })
          } else
            set({
              boosted: true,
              label: '强化普攻',
              mult: pct(u, '08'),
              toughness: 15,
              hits: equal(5),
              lossSplit: equal(5),
              energy: 0,
            })
        } else if (skill) {
          life?.lose(i, (life?.max[i] ?? 0) * val(u, 'skill', 1))
          m.energy = 0
          this.h.change(i, u.cap * val(u, 'skill', 2))
        }
        break
      case '1314':
        if (skill) {
          this.ally[this.collector]?.live.delete('收债人')
          this.collector = k
          this.ally[k].set('收债人', 3, { spd: k === i ? 0 : val(u, 'skill') })
          buff(k)
        }
        if (basic) m.pattern = { splash: 1 / 3, loss: 5 }
        if (ult) {
          m.pattern = wide
          this.jadeBoost = 2
          if (has(u, 4)) b.set('翡翠穿防', 3, { ignore: 12 })
        }
        if (follow) {
          m.pattern = wide
          this.pawn = Math.min(50, this.pawn + 5)
        }
        break
      case '1218':
        if (skill) m.pattern = { ...blast, splash: pct(u, 'skill', 1) / u.p.skill }
        if (ult) {
          m.pattern = wide
          b.set('结界', 3)
          this.fieldUses = 6
          this.inflict()
          const max = Math.max(...Array.from(this.enemies.values(), (x) => x.ash), 0)
          if (max) this.eachTarget('all', () => this.ash(max - this.enemy.ash))
        }
        break
      case '1221':
        if (skill) {
          life?.heal(i, i, this.h.atk(i) * val(u, 'skill', 2) + val(u, 'skill', 3), 'skill')
          m.pattern = blast
        }
        if (ult) {
          this.guard = true
          this.inflict()
        }
        if (follow) {
          b.set('反击攻击', 1, { atkPct: 30 })
          const strong = job?.name.includes('灭'),
            n = strong ? (has(u, 1) ? 9 : 6) : 0
          const extra = pct(u, 'ult', 6) / job!.mult
          m.pattern = {
            splash: 0.5,
            loss: job?.name.includes('勘破') ? 10 : 5,
            bounce: n,
            extra,
            extraLoss: 2.5,
          }
          if (strong) {
            const base = [...Array(7).fill(0.12), 0.16]
            if (this.f?.multiple) {
              m.hits = base
              m.lossSplit = equal(8)
            } else {
              m.hits = [...base.map((x) => x * (1 - n * extra)), ...Array(n).fill(extra)]
              m.toughness = 10 + 2.5 * n
              m.lossSplit = [...Array(8).fill(10 / 8), ...Array(n).fill(2.5)].map(
                (t) => t / m.toughness!,
              )
            }
          }
          this.enhancedCounter = !!job?.name.includes('勘破')
          // 勘破的反击同时属于终结技伤害，普通反击不带此标签。
          m.ultimateDamage = this.enhancedCounter
          if (this.enhancedCounter && has(u, 4)) b.set('勘破', 1, { res: 50 })
        }
        break
      case '1224':
        if (skill) {
          this.master = k
          buff(k)
        }
        if (ult) b.set('强化次数', 99)
        if (basic && this.student >= 7) {
          const enhanced = b.has('强化次数')
          let n = 3 + (enhanced ? 2 : 0)
          const chance = val(u, '08', 1) + (enhanced ? 0.2 : 0)
          for (let r = 0; r < 3 && this.chance(chance, 'marchExtra'); r++) n++
          set({
            boosted: true,
            label: '强化普攻',
            afterHitBroken: this.masterAttack() ? [] : undefined,
            mult: n * pct(u, '08'),
            hits: equal(n),
            lossSplit: equal(n),
            toughness: n * 5,
            cd: enhanced && has(u, 6) ? 50 : 0,
            cost: 0,
            energy: 30,
          })
          b.live.delete('强化次数')
        }
        break
      case '1220':
        if (skill) b.set('飞霄攻击', 3, { atkPct: 48 })
        if (ult) {
          const strike = pct(u, '08') + pct(u, '08', 1)
          const hits = Array.from({ length: 6 }, (_, r) => strike * (has(u, 1) ? 1 + r * 0.1 : 1))
          hits.push(pct(u, 'ult') * (has(u, 1) ? 1.5 : 1))
          const mult = hits.reduce((x, y) => x + y, 0)
          set({
            follow: true,
            mult,
            hits: hits.map((x) => x / mult),
            lossSplit: [...equal(6), 0],
            toughness: 30,
            universal: 1,
          })
        }
        if (follow) b.set('飞霄追击', 2, { bonus: pct(u, 'talent', 4) })
        if (follow && has(u, 4)) {
          m.toughness = 10
          b.set('飞霄提速', 2, { spd: 0.08 * u.c.spd })
        }
        break
      case '1222': {
        if (basic) m.energy = 30
        if (skill) {
          this.summonRabbit()
          heal(this.h.atk(i) * val(u, 'skill', 1) + val(u, 'skill', 2))
          buff(-1)
          m.pattern = wide
        }
        if (ult) {
          this.eachTarget('all', () => this.enemy.set('醇醉', 2, { breakAmp: pct(u, 'ult', 3) }))
          this.inflict()
          this.h.inflict(i)
          if (has(u, 2)) this.group('灵砂击破', 3, { be: 40 })
          heal(this.h.atk(i) * val(u, 'ult', 1) + val(u, 'ult', 2))
          buff(-1)
          m.pattern = wide
          if (this.rabbitCount) this.rabbit = 0
        }
        if (follow) {
          const atk = this.h.atk(i)
          heal(atk * val(u, 'talent', 2) + val(u, 'talent', 3), true)
          if (has(u, 4) && life) life.heal(i, life.lowest(), atk * 0.4, 'talent')
          m.pattern = { ...wide, rabbit: true }
          const shots = has(u, 6) ? 4 : 0
          m.hits = [pct(u, 'talent', 1), pct(u, 'talent', 1), ...Array(shots).fill(50)].map(
            (n) => n / job!.mult,
          )
          m.toughness = 20 + 5 * shots
          m.lossSplit = [10, 10, ...Array(shots).fill(5)].map((n) => n / m.toughness!)
        }
        break
      }
      case '1223':
        if (skill) {
          this.prey = this.key
          this.mark = 9
          this.inflict()
        }
        if (ult) {
          m.follow = true
          if (has(u, 4)) b.set('貊泽增伤', 2, { bonus: 30 })
        }
        break
      case '1317':
        if (ult) {
          this.seal = 3
          this.extra.push(i)
        }
        if (skill) m.pattern = wide
        if (basic && this.seal) {
          const loss = has(u, 2) ? 15 : 10
          set({
            label: '强化普攻',
            boosted: true,
            cost: 0,
            mult: pct(u, '08') * 3,
            hits: equal(3),
            lossSplit: [loss, loss, 5].map((n) => n / (2 * loss + 5)),
            toughness: 2 * loss + 5,
            pattern: { splash: 2 / 3, loss: 15 },
            universal: 0.5,
            energy: 20,
          })
        }
        break
      case '1313':
        if (skill || ult) {
          const target = this.ally[k]
          if (this.technique.has(id) && this.firstBuff) {
            target.set('星期日秘技', 2, { bonus: 50 })
            this.firstBuff = false
          }
          buff(k)
          if (skill) {
            this.addCrit(i, k)
            this.h.clean(i, k)
            target.set('星期日', 2, {
              bonus: pct(u, 'skill', 1) + (this.summon(k) ? pct(u, 'skill', 3) : 0),
            })
            if (k !== i && this.team[k].c.path !== '同谐') this.h.advance(k, 100)
            if (this.team[k].id === '1222' && this.rabbitCount) this.rabbit = 0
            this.f?.pullSummon(this.team[k].id)
          }
          if (ult) {
            if (has(u, 6)) this.addCrit(i, k)
            this.ally.forEach((r) => r.live.delete('蒙福者'))
            this.h.change(k, Math.max(40, this.team[k].cap * val(u, 'ult')))
            target.set('蒙福者', 3, {
              bonus: has(u, 2) ? 30 : 0,
              cd: this.h.cd(i) * val(u, 'ult', 1) + pct(u, 'ult', 3),
            })
            if (has(u, 2) && this.nextBless) {
              this.h.point(2)
              this.nextBless = false
            }
          }
        }
        break
      case '1225':
        if (skill) {
          this.foxTo = k
          b.set('炽灼', 3)
          buff(k)
        }
        if (basic && this.activeFox)
          set({
            label: '强化普攻',
            mult: pct(u, '08'),
            pattern: { splash: 0.5, loss: 5 },
            toughness: 10,
          })
        if (ult) {
          m.universal = 1
          m.pattern = wide
          if (has(u, 2)) this.h.advanceAll(24)
        }
        break
    }

    return Object.assign(
      m,
      segments2(id, a, {
        eidolon: u.eidolon,
        training: u.training,
        boosted: m.boosted,
        count: m.hits?.length ?? job?.hits,
        label: job?.name ?? m.label,
        group: this.f?.multiple,
      }),
    )
  }
  private eachTarget(mode: 'all' | 'blast', apply: () => void) {
    if (!this.f) return
    const primary = this.f.index,
      ids = this.f.livingEnemies(),
      p = ids.indexOf(primary)
    for (const [idx, j] of ids.entries())
      if ((mode === 'all' || Math.abs(idx - p) <= 1) && !this.f.boss.immune(j)) {
        this.h.focus(j)
        apply()
      }
    this.h.focus(primary)
  }
  private fei() {
    const i = this.owner('1220')
    if (i >= 0)
      this.queue('1220', '飞霄追击', pct(this.team[i], 'talent') + (this.e('1220', 6) ? 140 : 0))
  }
  private moze() {
    const i = this.owner('1223')
    if (i >= 0)
      this.queue('1223', '追袭', pct(this.team[i], 'talent', 2) + (this.e('1223', 6) ? 25 : 0))
  }
  private getCollector(i: number) {
    return (
      this.ally[i].has('收债人') ||
      (this.e('1314', 6) && i === this.slot['1314'] && this.ally[this.collector]?.has('收债人'))
    )
  }
  private jadeGain(n: number) {
    if (!this.e('1314')) return
    this.jade += n
    const i = this.owner('1314'),
      u = this.team[i]
    while (this.jade >= 8) {
      this.jade -= 8

      this.queue(
        '1314',
        this.jadeBoost ? '强化当品追击' : '当品追击',
        pct(u, 'talent', 4) + (this.jadeBoost ? pct(u, 'ult') : 0),
        1,
        10,
      )
      if (this.jadeBoost) this.jadeBoost--
    }
  }
  // 每个受击目标保留独立面板基线。弹射回同一人时沿用增量，不重复施加狐祈。
  prepare(i: number, a: Action) {
    const u = this.team[i],
      misha = u.id === '1312' && a === 'ult',
      prayer = this.prayer(i)
    if (!this.f || (!misha && !prayer)) return
    const seen = new Map<number, { shred: number; frozen: boolean }>()
    return (ordinal: number) => {
      const o = this.enemy
      let base = seen.get(this.key)
      const labels: string[] = []
      if (!base) {
        base = { shred: o.stat('ignore'), frozen: this.frozen || this.f!.has('冻结') }
        seen.set(this.key, base)
        if (prayer && this.pray(i)) labels.push('狐祈减防')
      }
      if (misha) {
        if (has(u, 2) && this.lands(i, 0.24, 60)) {
          o.set('米沙减防', 3, { ignore: 16 })
          labels.push('米沙 E2 减防')
        }
        if (
          this.lands(
            i,
            this.f!.statusChance('冻结') * (val(u, 'ult', 2) + (ordinal === 0 ? 0.8 : 0)),
            60,
          )
        ) {
          o.set('米沙冻结', 1)
          labels.push('冻结')
        }
        if (labels.length) {
          this.inflict()
          this.h.inflict(i)
        }
      }
      return {
        shred: o.stat('ignore') - base.shred,
        cd: misha && !base.frozen && this.frozen ? 30 : 0,
        labels,
      }
    }
  }
  private pray(i: number) {
    const k = this.owner('1225')
    if (k >= 0 && this.prayer(i) && this.lands(k)) {
      this.enemy.set('狐祈', 2, { ignore: pct(this.team[k], 'skill', 3) })
      this.h.inflict(k)
      this.inflict()
      return true
    }
  }
  private onHit(i: number, a: Action, h: Hit, primary: boolean) {
    const o = this.enemy,
      u = this.team[i],
      id = u.id,
      ult = a === 'ult',
      basic = a === 'basic'
    let applied = false
    if (this.f?.hp === 0) return
    if (id === '1307') {
      if (this.lands(i, 0.65)) {
        this.arc(5)
        applied = true
      }
      if (this.lands(i)) {
        o.set('天鹅减防', 3, { ignore: pct(u, 'skill', 3) })
        applied = true
      }
    } else if (this.e('1307', 6) && this.lands(this.owner('1307'), 0.65)) this.arc(1)
    if (id === '1301') {
      if (ult) {
        o.set('酩酊', 2 + Number(has(u, 4)))
        applied = true
      }
      if (basic && o.has('酩酊')) {
        o.set('弱攻', 2, { reduce: pct(u, '08', 1) })
        applied = true
      }
    }
    if (id === '1218' && a === 'skill' && primary && this.lands(i)) {
      this.ash(1)
      applied = true
    }
    if (id === '1218' && this.lands(i)) {
      this.ash(has(u, 1) ? 2 : 1)
      applied = true
    }
    if (id === '1304') {
      if (basic && has(u, 2)) {
        o.set('砂金减抗', 3, { pen: 12 })
        applied = true
      }
    }

    if (applied) {
      this.h.inflict(i)
      this.inflict()
    }
  }
  after(
    i: number,
    a: Action,
    rows: Hit[],
    m: Move | undefined,
    isFua: boolean,
    attacks: boolean,
    job?: Follow,
    delayDream = false,
  ) {
    const u = this.team[i],
      id = u.id,
      skill = a === 'skill',
      ult = a === 'ult',
      basic = a === 'basic',
      follow = a === 'follow',
      b = this.ally[i]
    const main = this.f?.index ?? 0,
      life = this.f?.life
    const hit = rows.filter((x) => x.count)
    if (id === '8005' && skill && has(u, 1) && this.hmc) {
      this.hmc = false
      this.h.point(1)
    }
    if (id === '1225' && skill && this.fox) {
      this.fox = false
      this.h.point(1)
    }
    if (id === '1313' && skill && this.ally[m?.buffTo ?? -1]?.has('蒙福者')) this.h.point(1)
    if (id === '1312' && skill && b.has('战技返还')) {
      this.h.point(1)
      b.live.delete('战技返还')
    }
    if (id === '1308' && ult) {
      this.crimson?.reset()
      this.stack(id, this.extraDream, this.crimson?.select(false, true))
      this.extraDream = 0
    }
    if (id === '1301' && ult) {
      this.h.advance(i, 100)
      b.set('强化普攻', 99)
    }
    if (id === '1221' && follow) this.enhancedCounter = false
    if (id === '1310' && skill && !m?.boosted) this.h.advance(i, 25)
    if (id === '1310' && ult) this.h.advance(i, 100)
    if (id === '1304' && ult && has(u, 1)) {
      this.fortify(i)
      this.h.note?.('砂金 · 一魂', '终结技后为全队追加坚垣筹码')
    }
    if (id === '1304' && follow) this.fortify(i, true)
    if (id === '1224' && m?.boosted) {
      this.student = Math.max(0, this.student - 7)
      this.ally[this.master]?.set('师父', 2, { be: 36, cd: 60 })
    }
    if (id === '1223' && follow && this.mozeRefund) {
      this.h.point(1)
      this.mozeRefund = false
    }

    for (const r of hit) {
      this.h.focus(r.index)
      this.onHit(i, a, r, r.index === main)
    }
    this.h.focus(main)
    if (job?.exRank === 'crimson' && attacks) {
      this.crimson?.transfer()
      this.stack('1308', 1, this.crimson?.select())
      this.h.note?.('奇缘回能', '黄泉 · 残梦 +1，优先给集真赤最多的目标补印')
    }
    if (!delayDream)
      this.finishDream(
        i,
        a,
        hit.some((t) => !!t.delay),
      )
    if (
      (this.master === i && (attacks || ult)) ||
      (id === '1224' && basic && !m?.boosted) ||
      (id === '1224' && follow)
    ) {
      const prev = this.student
      this.student = Math.min(10, prev + 1)
      if (prev < 7 && this.student >= 7) this.advance('1224', 100)
      if (this.master === i && attacks && (basic || skill) && this.marchFua && this.e('1224', 2)) {
        this.marchFua = false
        this.queue('1224', '师父协同', 60, 1, 0)
      }
    }
    if (!attacks) return
    if (this.e('1309'))
      this.energy('1309', val(this.team[this.slot['1309']], 'talent', 1) + Number(this.e('1309', 2)))
    if (this.e('1220')) {
      if (!(id === '1220' && ult)) this.feiPoint()
      if (this.e('1220', 2) && isFua && !(id === '1220' && ult) && this.feiCount < 6) {
        this.feiPoint()
        this.feiCount++
      }
      if (id === '1220' && skill) this.fei()
      if (id !== '1220' && this.feiReady) {
        this.feiReady = false
        this.fei()
      }
    }
    if (isFua && this.e('1304') && id !== '1304' && life?.protectedByAventurine(i) && this.chips < 3) {
      this.chips++
      this.addBlind(1)
    }
    const n = Math.max(1, hit.length)
    const jadeFollow = id === '1314' && follow
    if (id === '1314' && !follow) this.jadeGain(n)
    if (this.getCollector(i)) {
      if (!jadeFollow) this.jadeGain(this.e('1314', 1) ? Math.max(3, n) : n)
      if (id !== '1314') life?.lose(i, (life.max[i] ?? 0) * 0.02)
    }
    if (id === '1223' && ult) this.moze()
    const g = this.owner('1301')
    if (
      g >= 0 &&
      life &&
      hit.some((t) => this.enemies.get(this.f!.foes[t.index].instance)?.has('酩酊'))
    ) {
      const amount = val(this.team[g], 'talent', 1)
      if (i === g && m?.boosted) this.team.forEach((_, j) => life.heal(g, j, amount, 'talent'))
      else life.heal(g, i, amount, 'talent')
    }
    const trigger = hit.some((t) => t.delay || this.f?.foes[t.index].hp === 0)
    if (id === '1310' && has(u, 2) && m?.boosted && trigger && this.extraReady) {
      this.extra.push(i)
      this.extraReady = false
    }
    if (this.timed('1315', '对峙') && this.f) {
      const r = hit.find((x) => this.f!.foes[x.index]?.instance === this.duel)
      if (r && (r.delay || this.f.foes[r.index].hp === 0)) {
        const dead = this.f.foes[r.index].hp === 0
        this.pocketGain(Number(!!r.delay) + Number(dead))
        if (r.delay && !dead) this.duelFinish = this.duel
      }
    }
    if (!this.f && id === '1317' && basic && m?.boosted) {
      this.stacks = 0
      this.endSeal(i)
    }
  }
  overlays(i: number, a: Action, rows: Hit[], m: Move | undefined, lastHit: number) {
    if (!this.f) return
    const id = this.team[i].id,
      main = this.f.index
    // 忍具第三段同时读取一次充能，脉冲削韧引起的新充能留给下一次。
    const pulse = id === '1317' && m?.boosted ? this.stacks : 0
    if (id === '1317' && m?.boosted) this.stacks = 0
    // 协奏每次攻击只追加一次。弹射取末段目标，群体与扩散从受击幸存者中选择。
    if (this.concert) {
      const valid = rows.filter((t) => t.count && this.f!.foes[t.index]?.hp > 0)
      const bounce =
        (m?.pattern?.bounce && !m.pattern.extra) ||
        (a === 'skill' && ['1004', '1009', '1108'].includes(id)) ||
        (a === 'follow' && ['1204', '1214'].includes(id))
      const selected = bounce
        ? valid.find((t) => t.index === lastHit)
        : valid[Math.floor(roll(this.seed, this.sample, 1309, this.random++, 355) * valid.length)]
      if (selected) {
        this.h.focus(selected.index)
        const r = this.owner('1309')
        this.h.bonus(
          r,
          '协奏',
          pct(this.team[r], 'ult', 3),
          'robin',
          this.e('1309', 6) && this.chords++ < 8 ? 450 : 0,
        )
      }
    }
    for (const x of rows) {
      if (!x.count || !this.f.foes[x.index]?.hp) continue
      this.h.focus(x.index)
      if (this.mark > 0 && this.prey === this.key && (id !== '1223' || a === 'ult') && this.e('1223')) {
        const j = this.slot['1223']
        this.h.bonus(j, '猎物', pct(this.team[j], 'talent'), 'crit')
        if (this.e('1223', 1)) this.h.energy(j, 2)
        if (--this.mark % 3 === 0) this.moze()
        if (!this.mark) this.advance('1223', 20)
      }
      if (this.getCollector(i) && this.e('1314'))
        this.h.bonus(this.slot['1314'], '收债人', pct(this.team[this.slot['1314']], 'skill', 2), 'crit')
      if (id === '1315' && m?.boosted && this.pocket && this.f.gauge.broken) {
        const r = pct(this.team[i], 'talent', this.pocket - 1)
        for (const w of boothillBreakWeights) {
          if (this.f.targetGone) break
          this.h.bonus(i, '优势口袋', r * w * (has(this.team[i], 6) ? 1.4 : 1), 'break')
        }
        if (has(this.team[i], 6))
          for (const j of this.f.livingEnemies())
            if (Math.abs(j - x.index) === 1) {
              this.h.focus(j)
              this.h.bonus(i, '优势口袋·扩散', r * 0.7, 'break')
            }
      }
      if (id === '1224' && this.masterAttack() && this.master >= 0 && a !== 'ult')
        for (let k = 0; k < (m?.boosted ? x.count : 1); k++)
          this.h.bonus(
            i,
            '拜师',
            pct(this.team[i], 'skill', 1),
            'crit',
            0,
            this.team[this.master].c.element,
            m?.afterHitBroken?.[x.index]?.[k],
          )
      if (id === '1317' && m?.boosted) {
        this.h.bonus(i, '忍具', pct(this.team[i], 'talent', 2) + 50 * pulse, 'break')
        if (!this.f.targetGone) this.h.ripple(i, 2 + pulse)
      }
    }
    if (id === '1317' && m?.boosted) this.endSeal(i)
    this.h.focus(main)
  }
  private endSeal(i: number) {
    this.stacks = this.e('1317', 6) ? Math.min(15, this.stacks + 5) : this.stacks
    if (--this.seal === 0 && this.e('1317', 1)) this.h.energy(i, 20)
  }
  private pocketGain(n = 1) {
    const i = this.owner('1315')
    if (i < 0 || (!this.ally[i].has('对峙') && this.duelFinish !== this.key)) return
    this.pocket = Math.min(3, this.pocket + n)
    this.h.energy(i, 10 * n)
    this.h.note?.(
      '波提欧 · 优势口袋',
      '获得 ' + n + ' 层，当前 ' + this.pocket + ' 层，基础回能 ' + 10 * n,
    )
    if (has(this.team[i], 2) && !this.duelRefund) {
      this.duelRefund = true
      this.h.point(1)
      this.ally[i].set('口袋击破', 2, { be: 30 })
    }
    this.ally[i].live.delete('对峙')
  }
  kill() {
    if (this.duel === this.key && this.duel >= 0) {
      this.pocketGain()
      this.duelFinish = -1
      this.duel = -1
    }
    this.crimson?.transfer()
    if (this.key >= 0 && this.key === this.prey) {
      this.mark = 0
      this.prey = -1
      this.advance('1223', 20)
    }
    if (this.enemy.has('揭露') && this.e('1307', 4)) this.energy('1307', 8)
    if (this.enemy.ash && this.e('1218', 6) && this.f?.aliveCount) {
      const f = this.f,
        k = f.index,
        n = this.enemy.ash
      const value = (j: number) => this.enemies.get(f.foes[j].instance)?.ash ?? 0
      this.h.focus(f.livingEnemies().sort((a, b) => value(a) - value(b))[0])
      this.ash(n)
      this.h.focus(k)
    }
  }
  takeExtra() {
    return this.extra.shift() ?? -1
  }
}
