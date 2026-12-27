// 3.x 的装备、忆师与忆灵。下标总是编队主人号，二者各自有独立的增益计时器。
import type { LoadoutHooks } from './loadout'
import type { Action } from './encounter'
import type { Unit } from './model'
import { pointLimit } from './capacity'
import { roll } from './math'
import { TurnCounter } from './turns'
import { amphoreusItem, amphoreusParams } from './amphoreusItems'

type Act = Action | 'dot'
type Buff =
  | '胜利'
  | '问候'
  | '故事'
  | '记忆'
  | '凯歌'
  | '甘霖'
  | '船长'
  | '直播'
  | '不可追问'
  | '谕示'
  | '冥花'
  | '加冕'
  | '魂迷加速'
  | '金血'
  | '卫戍'
  | '卫戍召唤'
type Debuff = '假日' | '燃炬' | '虹光' | '茫然' | '失窃' | '魂迷'
type Timer = { counter: TurnCounter; value: number; source: number }
class Buffs<K extends string> {
  readonly map = new Map<K, Timer>()
  enter() {
    for (const mark of this.map.values()) mark.counter.enter()
  }
  leave() {
    for (const [key, mark] of this.map) {
      mark.counter.leave()
      if (!mark.counter.turns) this.map.delete(key)
    }
  }
  get(key: K) {
    return this.map.get(key)?.value ?? 0
  }
  put(key: K, value: number, turns: number, source: number) {
    const old = this.map.get(key)
    const counter = old?.counter ?? new TurnCounter()
    const changed = !old || old.value !== value || old.source !== source || counter.turns !== turns
    counter.set(turns)
    this.map.set(key, { counter, value, source })
    return changed
  }
}
const elements = ['风', '火', '物理', '冰', '雷', '量子', '虚数']
export function requiresAmphoreus(u: Unit) {
  return (
    u.mode === 'gear' &&
    (amphoreusItem(u.passive) ||
      amphoreusItem(u.set1) ||
      amphoreusItem(u.set2) ||
      amphoreusItem(u.planar))
  )
}
function player(u: Unit) {
  const gear = u.mode === 'gear'
  return {
    set: gear && u.set1 === u.set2 ? u.set1 : '',
    shield: gear && (u.set1 === '128' || u.set2 === '128'),
    planar: gear ? u.planar : '',
    p: amphoreusParams(u.passive, u.rank),
    owner: new Buffs<Buff>(),
    pet: new Buffs<Buff>(),
    first: false,
    active: undefined as boolean | undefined,
    recall: 0,
    weave: 0,
    flame: false,
    flowerUsed: false,
    drained: 0,
    night: false,
    blank: false,
    poem: false,
    assist: 0,
    hero: false,
    rainTurn: -1,
    spTurn: -1,
    spent: 0,
    casts: 0,
    ultCost: undefined as number | undefined,
    stack: 0,
    daggerTarget: -1,
    atkGate: false,
    speedGate: false,
    atomicBonus: 0,
    ordinal: 0,
    applied: 0,
    original: undefined as Action | undefined,
  }
}
function target() {
  return { marks: new Buffs<Debuff>(), weakOwners: new Map<number, number>() }
}
type Stats = { atkPct: number; crit: number; cd: number; bonus: number; ignore: number }
export type MemoStats = Stats & {
  pen: number
  spd: number
  spdPct: number
  hpPct: number
  defPct: number
  heal: number
  break: number
}
export const emptyMemoStats = (): MemoStats => ({
  atkPct: 0,
  crit: 0,
  cd: 0,
  bonus: 0,
  ignore: 0,
  pen: 0,
  spd: 0,
  spdPct: 0,
  hpPct: 0,
  defPct: 0,
  heal: 0,
  break: 0,
})

export class AmphoreusGear {
  private readonly state
  private readonly enemies: ReturnType<typeof target>[] = []
  private readonly maxSP
  private turn = 0
  private actor = -1
  private memoActor = -1
  private get index() {
    return this.h.fight?.index ?? 0
  }
  private foe(j = this.index) {
    return (this.enemies[j] ??= target())
  }
  constructor(
    private readonly team: Unit[],
    private readonly seed: number,
    private readonly sample: number,
    private readonly h: LoadoutHooks,
    private readonly ehr: (i: number) => number,
  ) {
    this.state = team.map(player)
    this.maxSP = pointLimit(team)
  }
  private alive(i: number) {
    return !!this.team[i] && (this.h.fight?.life.alive(i) ?? true)
  }
  isPresent(i: number) {
    return this.present(i)
  }
  private present(i: number) {
    return this.alive(i) && (this.state[i].active ?? this.h.memoActive?.(i) ?? false)
  }
  private summon(i: number) {
    return this.present(i) || (this.h.summon?.(i) ?? ['1204', '1112'].includes(this.team[i].id))
  }
  private maxHP(i: number) {
    return this.h.fight?.life.max[i] ?? this.team[i].hp
  }
  private hp(i: number) {
    return this.h.fight?.life.hp[i] ?? this.team[i].hp
  }
  private grant(i: number, key: Buff, n: number, turns: number, source = i, pet = false) {
    const buffs = pet ? this.state[i].pet : this.state[i].owner
    if (buffs.put(key, n, turns, source))
      this.h.note?.(
        '装备增益',
        this.team[i].c.name +
          (pet ? '的忆灵' : '') +
          ' · ' +
          key +
          ' ' +
          n +
          '，持续 ' +
          turns +
          ' 回合',
      )
  }
  private pair(i: number, key: Buff, n: number, turns: number) {
    this.grant(i, key, n, turns)
    if (this.present(i)) this.grant(i, key, n, turns, i, true)
  }
  private group(i: number, key: Buff, n: number, turns: number) {
    for (let j = 0; j < this.team.length; j++)
      if (this.alive(j)) {
        this.grant(j, key, n, turns, i)
        if (this.present(j)) this.grant(j, key, n, turns, i, true)
      }
  }
  private scaled(i: number, n: number) {
    this.h.charge(i, (n * this.h.regenerate(i)) / 100)
    this.h.note?.('光锥回能', this.team[i].c.name + ' · 基础回能 ' + n)
  }
  private point(i: number, label: string) {
    this.h.skillPoint(1)
    this.h.note?.(label, this.team[i].c.name + ' · 尝试回复 1 战技点')
  }
  private landed(i: number, base: number, key: number, j = this.index) {
    const f = this.h.fight,
      foe = f?.foes[j]
    const res = !f
      ? (this.h.enemyRes?.() ?? 0)
      : j === f.index
        ? f.resistance
        : Math.max(
            0,
            (foe?.target.effectRes ?? f.cfg.enemyRes) -
              f.weather.loss(3) -
              (foe?.guiDown.turns ? 10 : 0) -
              (foe?.ratioDown.turns ? 10 : 0),
          )
    return (
      roll(this.seed, this.sample, +this.team[i].id, this.state[i].ordinal, 27000 + 10000 * j + key) <
      (base / 100) * (1 + this.ehr(i) / 100) * (1 - res / 100)
    )
  }
  private mark(i: number, key: Debuff, value: number, turns: number, j = this.index) {
    const f = this.h.fight
    if (f && (!f.foes[j]?.hp || f.boss.immune(j))) return
    this.foe(j).marks.put(key, value, turns, i)
    this.h.debuff?.(i)
    this.h.note?.(
      '光锥减益',
      this.team[i].c.name +
        ' · ' +
        (j + 1) +
        '号目标 · ' +
        key +
        ' ' +
        value +
        '，持续 ' +
        turns +
        ' 回合',
    )
  }
  private allTargets(visit: (j: number) => void) {
    if (!this.h.fight) visit(0)
    else for (const j of this.h.fight.selectable()) visit(j)
  }
  private countTargets() {
    let players = 0,
      memos = 0
    for (let i = 0; i < this.team.length; i++) {
      if (this.alive(i)) players++
      if (this.present(i)) memos++
    }
    return players + (this.h.memoCount?.() ?? memos)
  }
  private weakCount() {
    if (this.h.weakCount) return Math.max(0, Math.min(7, this.h.weakCount()))
    const f = this.h.fight
    if (!f) return 0
    let n = 0
    const effects = f.effects?.(f.foe.instance) ?? []
    for (const name of elements) if (f.gauge.weak(name) || effects.includes(name + '弱点')) n++
    return n
  }
  open() {
    for (const [i, u] of this.team.entries())
      if (this.alive(i)) {
        const s = this.state[i],
          p = s.p
        if (u.passive === '23038') {
          this.scaled(i, p[4])
          this.grant(i, '谕示', p[3], p[5])
        }
        if (u.passive === '23046') s.atkGate = (this.h.maxSP?.() ?? this.maxSP) >= p[1]
        if (u.passive === '23050') {
          const opener = this.h.opener?.() ?? -1
          if (opener !== i && this.alive(opener)) s.daggerTarget = opener
          else {
            let best = -Infinity
            this.team.forEach((other, j) => {
              if (i === j || !this.alive(j)) return
              const n = this.h.breakEffect?.(j) ?? other.break
              if (n > best) {
                best = n
                s.daggerTarget = j
              }
            })
          }
          this.h.note?.(
            '勿忘她的火焰',
            '击破增伤 ' +
              p[1] +
              '% · ' +
              u.c.name +
              (s.daggerTarget >= 0 ? ' 与 ' + this.team[s.daggerTarget].c.name : ''),
          )
        }
      }
  }
  resetFoe() {
    this.enemies[this.index] = target()
  }
  newWave() {
    this.enemies.length = 0
  }
  enter(i: number) {
    this.turn++
    this.actor = i
    const s = this.state[i]
    s.owner.enter()
    s.flame = false
    if (this.team[i].passive === '23041') this.scaled(i, s.p[4])
  }
  leave(i: number) {
    this.state[i].owner.leave()
    this.actor = -1
  }
  enemyEnter() {
    this.turn++
    this.foe().marks.enter()
  }
  enemyLeave() {
    const foe = this.foe()
    foe.marks.leave()
    for (const [i, t] of foe.weakOwners)
      if (t <= 1) foe.weakOwners.delete(i)
      else foe.weakOwners.set(i, t - 1)
  }
  summonEnter() {
    this.turn++
  }
  get statuses() {
    const marks = this.foe().marks.map,
      soul = marks.get('魂迷')
    return marks.size - Number(!!soul && !this.alive(soul.source))
  }
  get shred() {
    const marks = this.foe().marks
    return marks.get('燃炬') + marks.get('茫然') + marks.get('失窃')
  }
  get vulnerability() {
    const marks = this.foe().marks
    let blank = 0
    for (const [i, s] of this.state.entries())
      if (s.blank && this.present(i))
        blank = Math.max(blank, s.p[2] * (1 + (s.poem ? s.p[3] / 100 : 0)))
    return marks.get('假日') + marks.get('虹光') + blank
  }
  dotVulnerability() {
    const m = this.foe().marks.map.get('魂迷')
    if (!m || !this.alive(m.source)) return 0
    const p = this.state[m.source].p
    const n = this.h.ownDebuffs?.(m.source) ?? Number(this.h.fight?.hasOwnDot(m.source) ?? false)
    return Math.min(p[4], Math.max(0, n) + 1) * p[3]
  }
  breakBonusDamage(i: number) {
    let wind = 0,
      flame = 0
    for (const [j, u] of this.team.entries())
      if (this.alive(j)) {
        const s = this.state[j]
        if (u.passive === '21056') wind = Math.max(wind, s.p[0])
        if (u.passive === '23050' && (j === i || s.daggerTarget === i)) flame = Math.max(flame, s.p[1])
      }
    return wind + flame
  }
  shieldBonus(i: number) {
    const s = this.state[i]
    return (
      (s.shield ? 10 : 0) + (s.set === '128' ? 12 : 0) + (this.team[i].passive === '21053' ? s.p[0] : 0)
    )
  }
  incomingHeal(i: number) {
    return this.team[i].passive === '23039' ? this.state[i].p[5] : 0
  }
  healBonus(i: number, pet = false) {
    const s = this.state[i]
    let bonus = (pet ? s.pet : s.owner).get('故事')
    if (s.planar === '320' && !s.speedGate) {
      s.speedGate = true
      try {
        const speed = this.h.speed?.(i) ?? this.team[i].spd + this.speed(i)
        bonus += speed >= 180 ? 20 : speed >= 135 ? 12 : 0
      } finally {
        s.speedGate = false
      }
    }
    return bonus
  }
  hpPct(i: number) {
    return this.state[i].hero ? 24 : 0
  }
  speedPct(i: number, pet = false) {
    const s = this.state[i]
    const omni = this.state.some((v, j) => v.planar === '323' && this.present(j))
    return (
      (omni ? 8 : 0) +
      (pet ? s.pet : s.owner).get('魂迷加速') +
      (!pet ? (s.set === '123' && this.present(i) ? 6 : 0) + (s.owner.get('甘霖') ? 6 : 0) : 0)
    )
  }
  speed(i: number) {
    return (this.team[i].c.spd * this.speedPct(i)) / 100
  }
  boundBasic(i: number) {
    return this.team[i].id === '8007' && this.team[i].passive === '22006' ? this.state[i].p[2] : 0
  }
  // 主人的入场属性由 model.resolve 提供，忆灵只追加明示作用于全体或忆灵的战斗效果。
  stats(i: number, a: Act | undefined, pet = false): Stats {
    const u = this.team[i],
      s = this.state[i],
      p = s.p,
      b = pet ? s.pet : s.owner
    let bonus = b.get('胜利') + b.get('记忆') + b.get('卫戍')
    let cd = b.get('凯歌')
    let atkPct = 0,
      ignore = s.owner.get('冥花')
    if (b.get('卫戍') && !pet && this.summon(i)) bonus += b.get('卫戍召唤')
    if (s.planar === '319' && this.maxHP(i) >= 5000) cd += 28
    if (s.planar === '321') {
      const n = this.countTargets() - 4
      bonus += n > 0 ? 9 * Math.min(4, n) : 12 * Math.min(3, -n)
    }
    if (a === 'basic') bonus += b.get('问候')
    if (u.passive === '20022') bonus += s.recall * p[0]
    if (u.passive === '21052' && this.present(i)) bonus += p[1]
    if (u.passive === '21057' && pet) cd += p[1]
    if (u.passive === '23036') {
      cd += s.weave * p[3]
      if (s.weave === p[1] && a === 'basic') bonus += s.weave * p[2]
    }
    if (u.passive === '23049' && s.night) bonus += p[2]
    let rain = 0,
      night = 0,
      verse = 0
    for (const [j, ally] of this.team.entries()) {
      if (!this.alive(j)) continue
      const z = this.state[j]
      if (z.set === '128' && (pet ? this.h.memoShieldFrom?.(j, i) : this.h.shieldFrom?.(j, i))) cd += 15
      if (z.hero) bonus += 15
      if (z.owner.get('甘霖')) rain = 15
      if (ally.passive === '21053') {
        const shield = pet ? this.h.memoShield?.(i) : this.h.fight?.life.shield[i]
        if ((shield ?? 0) > 0) bonus += z.p[1]
      }
      if (ally.passive === '21055') {
        const portion = pet ? (this.h.memoFraction?.(i) ?? 1) : this.hp(i) / this.maxHP(i)
        if (portion >= z.p[1] / 100) bonus += z.p[2]
      }
      if (ally.passive === '22006' && ally.id === '8007') bonus += z.p[1]
      if (ally.passive === '23038') cd += z.owner.get('谕示')
      if (ally.passive === '23049' && z.night && pet) night = Math.max(night, z.p[1])
      if (z.poem && this.present(j))
        verse = Math.max(verse, z.p[1] * (1 + (z.blank ? z.p[3] / 100 : 0)))
    }
    cd += rain + verse
    ignore += night
    if (!pet) {
      cd += b.get('直播')
      atkPct += b.get('船长') + b.get('加冕')
      const action = a === 'follow' && s.original ? s.original : a
      if (action === 'skill') bonus += b.get('金血')
      if (action === 'skill' || action === 'ult') bonus += b.get('不可追问') + s.atomicBonus
      if (s.planar === '322' && a === 'dot') {
        const atk = this.h.atk?.(i) ?? u.atk
        bonus += atk >= 3600 ? 24 : atk >= 2400 ? 12 : 0
      }
      switch (u.passive) {
        case '22004':
          bonus += p[1] * this.weakCount()
          break
        case '22005':
          atkPct += s.stack * p[1]
          break
        case '23041':
          if (this.h.ownWeakness?.(i) ?? this.foe().weakOwners.has(i)) bonus += p[2]
          break
        case '23044':
          if (s.flame) bonus += p[2]
          break
        case '23046':
          atkPct += s.stack * p[3] + (s.atkGate ? p[2] : 0)
          break
      }
    }
    return { atkPct, cd, crit: 0, ignore, bonus }
  }
  spent(i: number, n: number) {
    const s = this.state[i]
    if (!s || s.planar !== '324' || n <= 0) return
    if (s.spTurn !== this.turn) {
      s.spTurn = this.turn
      s.spent = 0
    }
    const prev = s.spent
    s.spent += n
    if (prev < 3 && s.spent >= 3) this.grant(i, '直播', 32, 3)
  }
  ultCost(i: number, n: number) {
    if (this.state[i]) this.state[i].ultCost = n
  }
  weakness(i: number) {
    const s = this.state[i]
    if (!s) return
    if (this.team[i].passive === '23041') this.foe().weakOwners.set(i, 3)
    if (this.team[i].passive === '23050' && !s.flowerUsed) {
      s.flowerUsed = true
      this.point(i, '勿忘她的火焰')
    }
    this.inflict(i)
  }
  inflict(i: number) {
    if (this.team[i]?.passive !== '23047' || !this.alive(i)) return
    const s = this.state[i],
      p = s.p
    if (this.landed(i, p[1], 110 + ++s.applied)) this.mark(i, '魂迷', p[3], p[2])
  }
  private soul(i: number, pet = false) {
    const m = this.foe().marks.map.get('魂迷')
    if (!m || !this.alive(m.source)) return
    const p = this.state[m.source].p
    this.grant(i, '魂迷加速', p[5], p[6], m.source, pet)
  }
  targetStart(i: number) {
    this.soul(i)
    const u = this.team[i],
      p = this.state[i].p
    if (u.passive === '23041') this.mark(i, '燃炬', p[1], p[3])
  }
  private protect(i: number) {
    const owner = this.state[i],
      p = owner.p
    const atk = this.h.atk?.(i) ?? this.team[i].atk
    const life = this.h.fight?.life
    let hp = Infinity,
      lowest = -1,
      pet = false
    for (let j = 0; j < this.team.length; j++)
      if (this.alive(j)) {
        if (this.hp(j) < hp) {
          hp = this.hp(j)
          lowest = j
          pet = false
        }
        const value = this.h.memoHP?.(j) ?? Infinity
        if (this.present(j) && value < hp) {
          hp = value
          lowest = j
          pet = true
        }
      }
    for (let j = 0; j < this.team.length; j++)
      if (this.alive(j)) {
        life?.restore(j, (atk * p[4]) / 100, i)
        if (this.present(j)) this.h.memoRestore?.(j, (atk * p[4]) / 100, i)
      }
    if (lowest >= 0) {
      if (pet) this.h.memoRestore?.(lowest, (atk * p[5]) / 100, i)
      else life?.restore(lowest, (atk * p[5]) / 100, i)
    }
    this.group(i, '卫戍', p[1], p[3])
    // 有召唤物时的额外档按伤害结算时再判定。
    for (let j = 0; j < this.team.length; j++)
      if (this.alive(j)) this.state[j].owner.put('卫戍召唤', p[2], p[3], i)
  }
  private drain(i: number) {
    const s = this.state[i],
      ratio = s.p[1] / 100
    const life = this.h.fight?.life
    // 一次消耗按施放前各目标的当前生命取值，避免中途被动治疗改变后续扣血。
    const costs = this.team.map((_, j) => (this.alive(j) ? this.hp(j) * ratio : 0))
    const pets = this.team.map((_, j) => (this.present(j) ? (this.h.memoHP?.(j) ?? 0) * ratio : 0))
    let n = 0
    for (let j = 0; j < this.team.length; j++) {
      if (costs[j] > 0) n += life?.lose(j, costs[j]) ?? 0
      if (pets[j] > 0) n += this.h.memoLose?.(j, pets[j]) ?? 0
    }
    s.drained += n
    this.h.note?.(
      '愿虹光永驻天空',
      '本次实际消耗 ' + Number(n.toFixed(3)) + '，累计 ' + Number(s.drained.toFixed(3)),
    )
  }
  before(i: number, action: Action, attacks: boolean, original: Action) {
    const s = this.state[i],
      u = this.team[i],
      p = s.p
    s.ordinal++
    s.original = original
    s.atomicBonus = 0
    if (original === 'ult') {
      if (s.set === '126' && s.assist >= 2) {
        s.assist = 0
        this.grant(i, '船长', 48, 1)
      }
      switch (u.passive) {
        case '23037':
          this.grant(i, '不可追问', p[3], p[4])
          break
        case '23040':
        case '23050':
          s.flowerUsed = false
          break
        case '23045': {
          const gate = u.cap >= p[2]
          this.grant(i, '加冕', p[5] + (gate ? p[1] : 0), p[3])
          if (gate) this.h.charge(i, (u.cap * p[4]) / 100)
          break
        }
        case '23051':
          this.protect(i)
          break
      }
    }
    if (u.passive === '23039' && (original === 'skill' || original === 'ult')) {
      const lost = this.h.fight?.life.lose(i, (this.maxHP(i) * p[1]) / 100) ?? 0
      s.atomicBonus = p[2] + (lost > p[3] ? p[4] : 0)
      this.h.note?.(
        '血火啊，燃烧前路',
        '实际消耗 ' + Number(lost.toFixed(3)) + '，本次增伤 ' + s.atomicBonus + '%',
      )
    }
    if (u.passive === '23042' && original !== 'follow') this.drain(i)
    if (attacks) this.targetStart(i)
  }
  other(i: number) {
    const p = this.state[i].p
    if (this.team[i].passive === '21061' && this.landed(i, p[1], 20)) this.mark(i, '假日', p[2], p[3])
  }
  private weave(i: number) {
    const s = this.state[i]
    if (this.team[i].passive !== '23036' || s.weave >= s.p[1]) return
    this.h.note?.('织锦', this.team[i].c.name + ' · ' + (s.weave + 1) + ' 层')
    s.weave++
  }
  after(i: number, a: Action, hits: number) {
    const s = this.state[i],
      u = this.team[i],
      p = s.p,
      original = s.original ?? a
    if (hits > 0) {
      this.weave(i)
      this.other(i)
      if (u.passive === '23043') {
        const fast = (this.h.speed?.(i) ?? u.spd) >= p[6]
        this.allTargets((j) => {
          if (this.landed(i, p[1], 12, j)) this.mark(i, '茫然', p[2], p[3], j)
          if (fast && this.landed(i, p[4], 13, j)) this.mark(i, '失窃', p[5], p[3], j)
        })
      }
    }
    if (original === 'skill') {
      if (u.passive === '22005') s.stack = Math.min(p[2], s.stack + 1)
      if (u.passive === '23046') s.stack = Math.min(p[4], s.stack + 1)
      if (u.passive === '24005') this.group(i, '记忆', p[1], p[2])
    }
    if (s.set === '127' && (original === 'skill' || original === 'basic')) {
      s.hero = this.present(i)
      this.h.note?.('救世主', u.c.name + (s.hero ? ' · 生命与全队伤害提高' : ' · 结束'))
    }
    if (a === 'follow' && u.passive === '23038') {
      this.scaled(i, p[1])
      this.grant(i, '谕示', p[3], p[2])
    }
    if (original === 'ult') {
      if (u.passive === '21051') this.pair(i, '问候', p[1], p[2])
      if (u.passive === '23037' && (s.ultCost ?? u.cap) >= p[2]) this.point(i, '向着不可追问处')
      if (u.passive === '23044') s.flame = true
      if (u.passive === '23048' && hits > 0) this.point(i, '金血铭刻的时代')
      s.ultCost = undefined
    }
    s.original = undefined
    s.atomicBonus = 0
  }
  private assisted(i: number, target: number, fromMemo = false) {
    for (const [j, t] of this.state.entries())
      if (t.set === '126' && this.alive(j) && (fromMemo || j !== i) && (target === j || target === -1))
        t.assist = Math.min(2, t.assist + 1)
  }
  buffTarget(i: number, a: 'skill' | 'ult', target: number) {
    this.assisted(i, target)
    if (a === 'skill' && target >= 0 && this.alive(target) && this.team[i].passive === '23048') {
      const p = this.state[i].p
      this.grant(target, '金血', p[3], p[4], i)
    }
  }
  healed(i: number, j: number, n: number) {
    const s = this.state[i]
    if (!s || s.set !== '125' || j === i || n <= 0 || s.rainTurn === this.turn) return
    if (j < 0 && !this.team.some((_, k) => k !== i && this.alive(k))) return
    s.rainTurn = this.turn
    this.grant(i, '甘霖', 15, 2)
  }
  loss(i: number, n: number, pet = false) {
    const s = this.state[i]
    if (n <= 0 || this.team[i]?.passive !== '23040' || (pet ? this.memoActor : this.actor) !== i) return
    this.grant(i, '冥花', s.p[1], s.p[2])
  }
  memoSpawn(i: number, isRefresh = false) {
    const s = this.state[i],
      u = this.team[i]
    if (!isRefresh && !s.active) s.pet.map.clear()
    s.active = true
    if (!s.first && u.passive === '20021' && !isRefresh) {
      this.point(i, '焚影')
      this.scaled(i, s.p[1])
    }
    s.first = true
  }
  memoExit(i: number) {
    const s = this.state[i],
      u = this.team[i]
    if (!s.active && !this.present(i)) return
    s.active = false
    s.recall = 0
    s.blank = s.poem = false
    s.pet.map.clear()
    if (this.memoActor === i) this.memoActor = -1
    if (u.passive === '23040' && !s.flowerUsed) {
      s.flowerUsed = true
      this.h.advance?.(i, s.p[3])
      this.h.note?.('让告别，更美一些', u.c.name + ' · 行动提前 ' + s.p[3] + '%')
    }
    if (u.passive === '23049' && s.night) this.scaled(i, s.p[3])
  }
  memoEnter(i: number) {
    this.turn++
    this.memoActor = i
    const s = this.state[i]
    s.pet.enter()
    if (this.team[i].passive === '20022') s.recall = Math.min(s.p[1], s.recall + 1)
  }
  memoLeave(i: number) {
    this.state[i].pet.leave()
    this.memoActor = -1
  }
  memoAttack(
    i: number,
    kind: 'skill' | 'joint' | 'talent',
    hitCount: number,
    ally?: number,
    basic = false,
  ) {
    const s = this.state[i],
      u = this.team[i],
      p = s.p
    if (!this.present(i)) return
    if (ally !== undefined) {
      this.assisted(i, ally, true)
      if (u.passive === '21050') this.group(i, '胜利', p[1], p[2])
    }
    if (hitCount > 0) {
      this.soul(i, true)
      if (s.set === '123') this.pair(i, '凯歌', 30, 2)
    }
    if (u.passive === '23049') s.night = true
    if (kind === 'skill') {
      if (u.passive === '23042') this.allTargets((j) => this.mark(i, '虹光', p[3], p[4], j))
      if (u.passive === '23052') {
        if (ally !== undefined && ally >= 0) s.blank = true
        if (hitCount > 0) s.poem = true
      }
    }
  }
  memoAfter(i: number, attacked: boolean) {
    if (!attacked) return 0
    const s = this.state[i],
      p = s.p
    this.weave(i)
    if (this.team[i].passive === '21054') this.pair(i, '故事', p[1], p[2])
    if (this.team[i].passive !== '23042') return 0
    const raw = (s.drained * p[5]) / 100
    s.drained = 0
    return raw
  }
  memoStats(i: number, basic = false): MemoStats {
    if (!this.present(i)) return emptyMemoStats()
    return {
      ...emptyMemoStats(),
      ...this.stats(i, basic ? 'basic' : undefined, true),
      spdPct: this.speedPct(i, true),
      hpPct: this.hpPct(i),
      heal: this.healBonus(i, true),
    }
  }
}
