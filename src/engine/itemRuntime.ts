// 2.x 装备战斗状态。人物增益以受益人的自然回合计时，目标减益由各自的敌方回合推进。
import type { Unit } from './model'
import type { Action } from './encounter'
import type { LoadoutHooks } from './loadout'
import { itemParams } from './itemData'
import { TurnCounter } from './turns'
import { roll } from './math'

type Hit = { atkPct: number; bonus: number; cd: number; vulnerability: number; breakBonus: number }
type Attack = Action | 'dot'
const labels = {
  pioneer: '死水双暴',
  clock: '钟表匠击破特攻',
  valor: '勇烈终结技增伤',
  priest: '司铎暴伤',
  forge: '铸炼宫击破特攻',
  blaze: '在火的远处增伤',
  fall: '银河沦陷日暴伤',
  trick: '戏法增伤',
  promise: '约定暴击率',
  silence: '谐乐静默之后速度',
  night: '黑夜如影随行速度',
  journey: '为了明日的旅途增伤',
  hunt: '音律狩猎暴伤',
  mask: '假面',
  shield: '施盾暴伤',
  cadenza: '华彩',
  hope: '希望无价无视防御',
  dance: '火舞追击增伤',
  hymn: '圣咏增伤',
  calculus: '演算速度',
}
type Effect = keyof typeof labels
const empty = Object.fromEntries(Object.keys(labels).map((k) => [k, 0])) as Record<Effect, number>
function member(u: Unit) {
  const isGear = u.mode === 'gear'
  return {
    set: isGear && u.set1 === u.set2 ? u.set1 : '',
    twoPioneer: isGear && (u.set1 === '117' || u.set2 === '117'),
    planar: isGear ? u.planar : '',
    // 弱点数量、已击破目标、幸运叠层、易伤重试和铸炼宫都在逐段命中中推进。
    tracksHits:
      (isGear && u.planar === '316') ||
      u.passive === '21040' ||
      u.passive === '21048' ||
      u.passive === '21037' ||
      u.passive === '23023',
    p: itemParams(u.passive, u.rank),
    until: new Map<Effect, number>(),
    v: { ...empty },
    completed: 0,
    ordinal: 0,
    weak: 0,
    targets: 0,
    broken: false,
    action: undefined as Action | undefined,
    original: undefined as Action | undefined,
    scholar: false,
    merits: 0,
    dead: 0,
    lucky: 0,
    startForge: 0,
    nextBlaze: 0,
    points: 0,
    stacks: 0,
    speedTurn: -1,
    huntTurn: -1,
    regenTurn: -1,
    regenCount: 0,
    singing: 0,
    glow: 0,
    dots: 0,
    basic: 0,
    hymnCount: 0,
    converting: false,
    prophecies: 0,
    same: false,
    bloom: 0,
  }
}
type MarkName = '泡影' | '追击易伤' | '忘忧' | '溃败' | '卸甲' | '焚灼'
function opponent() {
  return {
    marks: new Map<
      MarkName,
      { counter: TurnCounter; source: number; value: number; upgrade: boolean }
    >(),
    success: false,
    startVulnerability: 0,
    startLucky: 0,
  }
}
const dotKinds = ['风化', '灼烧', '触电', '裂伤']
const modernSets = new Set([
  '117',
  '118',
  '119',
  '120',
  '121',
  '122',
  '313',
  '314',
  '315',
  '316',
  '317',
  '318',
])
export function hasNewItems(u: Unit) {
  return (
    u.mode === 'gear' &&
    (itemParams(u.passive, u.rank).length > 0 ||
      modernSets.has(u.set1) ||
      modernSets.has(u.set2) ||
      modernSets.has(u.planar))
  )
}

export class ItemRuntime {
  private readonly teamState
  private readonly auraSources: number[] = []
  private readonly foes: ReturnType<typeof opponent>[] = []
  private get foe() {
    return (this.foes[this.h.fight?.index ?? 0] ??= opponent())
  }
  private actor = -1
  private turn = 0
  private dream?: { action: Action; value: number; slot: number }
  private breakOrdinal = 0
  constructor(
    private readonly team: Unit[],
    private readonly seed: number,
    private readonly sample: number,
    private readonly h: LoadoutHooks,
    private readonly ehr: (i: number) => number,
  ) {
    const t = (this.teamState = team.map(member))
    for (const [i, u] of team.entries()) {
      const s = t[i]
      if (s.planar === '317' || u.passive === '23021' || u.passive === '23026') this.auraSources.push(i)
      s.same = team.some((x, j) => j !== i && x.c.path === u.c.path)
      if (s.same)
        for (const [j, ally] of team.entries())
          if (ally.passive === '21046') s.bloom = Math.max(s.bloom, t[j].p[1])
    }
  }
  private alive(i: number) {
    return this.h.fight?.life.alive(i) ?? true
  }
  private grant(i: number, key: Effect, value: number, turns: number) {
    const s = this.teamState[i]
    s.v[key] = value
    s.until.set(key, s.completed + turns + Number(this.actor === i))
    this.h.note?.(
      '装备增益',
      this.team[i].c.name + ' · ' + labels[key] + ' ' + value + '，持续 ' + turns + ' 回合',
    )
  }
  private attempts(i: number, base: number, salt: number, ord = this.teamState[i].ordinal) {
    const resist = this.h.fight?.resistance ?? this.h.enemyRes?.() ?? 0
    const prob = (base / 100) * (1 + this.ehr(i) / 100) * (1 - resist / 100)
    return (
      roll(
        this.seed,
        this.sample,
        +this.team[i].id,
        ord,
        9100 + salt + 10000 * (this.h.fight?.index ?? 0),
      ) < prob
    )
  }
  private scaled(i: number, value: number) {
    this.h.charge(i, (value * this.h.regenerate(i)) / 100)
    this.h.note?.('光锥回能', this.team[i].c.name + ' · 基础回能 ' + value)
  }
  private mark(i: number, name: MarkName, value: number, turns: number, upgrade = false) {
    const marks = this.foe.marks
    const counter = marks.get(name)?.counter ?? new TurnCounter()
    counter.set(turns)
    marks.set(name, { source: i, value, counter, upgrade })
    this.inflict(i)
    this.h.debuff?.(i)
    this.h.note?.(
      '光锥减益',
      this.team[i].c.name + ' · ' + (upgrade ? '穷寇' : name) + '，持续 ' + turns + ' 个目标回合',
    )
  }
  private read(name: MarkName) {
    return this.foe.marks.get(name)?.value ?? 0
  }
  get statuses() {
    return this.foe.marks.size
  }
  get vulnerability() {
    return this.read('追击易伤') + this.read('忘忧') + this.read('卸甲')
  }
  get enemySlow() {
    return this.read('溃败') ? 20 : 0
  }
  enemyEnter() {
    this.turn++
    for (const m of this.foe.marks.values()) m.counter.enter()
  }
  enemyLeave() {
    for (const [name, m] of this.foe.marks) {
      m.counter.leave()
      if (!m.counter.turns) this.foe.marks.delete(name)
    }
  }
  resetFoe() {
    this.foes[this.h.fight?.index ?? 0] = opponent()
  }
  newWave() {
    this.foes.length = 0
  }
  summonEnter() {
    this.turn++
  }
  open() {
    for (const [i, u] of this.team.entries()) {
      if (!this.alive(i)) continue
      const s = this.teamState[i],
        p = s.p
      switch (u.passive) {
        case '21047':
          this.breakDamage(i)
          break
        case '23021':
          this.grant(i, 'mask', 1, p[5])
          break
        case '23028':
          this.grant(i, 'hope', p[5], p[6])
          break
        case '23033':
          this.h.charge(i, p[1])
          this.h.note?.('忍法帖', u.c.name + ' · 入场回能 ' + p[1])
          break
      }
    }
  }
  enter(i: number) {
    this.turn++
    this.actor = i
  }
  leave(i: number) {
    const s = this.teamState[i]
    s.completed++
    s.lucky = 0
    s.glow = Math.max(0, s.glow - 1)
    for (const [key, end] of s.until)
      if (end <= s.completed) {
        s.v[key] = 0
        s.until.delete(key)
        this.h.note?.('装备到期', this.team[i].c.name + ' · ' + labels[key])
      }
    this.actor = -1
  }
  tauntPct(i: number) {
    return this.team[i].passive === '23030' ? this.teamState[i].p[3] : 0
  }
  regen(i: number) {
    const s = this.teamState[i]
    return s.singing ? s.singing * s.p[0] : 0
  }
  breakBonus(i: number) {
    const v = this.teamState[i].v
    return v.clock + v.forge
  }
  private impact(i: number) {
    return this.h.breakEffect?.(i) ?? this.team[i].break + this.breakBonus(i)
  }
  breakIgnore(i: number, superBreak = false) {
    const s = this.teamState[i]
    let n = this.team[i].passive === '23027' ? s.p[2] : 0
    if (s.set === '119') {
      const be = this.impact(i)
      if (be >= 150) n += 10
      if (superBreak && be >= 250) n += 15
    }
    return n
  }
  breakVulnerability(i: number) {
    const defeat = this.foe.marks.get('溃败')
    return (defeat?.source === i ? defeat.value : 0) + this.read('焚灼')
  }
  speed(i: number) {
    const s = this.teamState[i],
      v = s.v,
      u = this.team[i]
    let pct = v.silence + v.night + v.calculus
    // 实战击破特攻经由塔利亚再次查询速度。只允许基础档触发门槛，不用加速后的数值自举。
    if (u.passive === '23027' && !s.converting) {
      s.converting = true
      try {
        if (this.impact(i) >= s.p[1]) pct += s.p[3]
      } finally {
        s.converting = false
      }
    }
    return (u.c.spd * pct) / 100
  }
  followBonus(i: number, cd: number) {
    const s = this.teamState[i],
      p = s.p
    if (this.team[i].passive !== '23028') return 0
    return Math.max(0, Math.min(p[4], Math.floor((cd - p[1] + 1e-9) / p[2]))) * p[3]
  }
  targetCD(i: number, debuffs: number, gearDefenseDown: boolean) {
    const s = this.teamState[i]
    const dance =
      this.team[i].passive === '21044' &&
      (this.enemySlow > 0 || gearDefenseDown || this.h.defDown?.() || this.h.slowed?.())
        ? s.p[1]
        : 0
    return (
      dance + (s.set === '117' && debuffs >= 2 ? (debuffs >= 3 ? 12 : 8) * (s.v.pioneer ? 2 : 1) : 0)
    )
  }
  // 只读取实际存在的状态，重复伤害不会为同一种持续伤害重复授予先知。
  private observeDots(i: number) {
    const s = this.teamState[i]
    if (!this.h.fight || s.prophecies === 4) return
    for (let j = 0; j < dotKinds.length; j++)
      if (!(s.dots & (1 << j)) && this.h.fight.has(dotKinds[j])) {
        s.dots |= 1 << j
        s.prophecies++
        this.h.note?.('重塑时光之忆', dotKinds[j] + ' · 先知 ' + s.prophecies + ' 层')
      }
  }
  // 视作追击的终结技同时享受两类伤害加成，但只执行一次出手事件。
  private type(i: number, a: Attack | undefined) {
    const u = this.team[i]
    if (a === 'follow' && u.exRank && u.id === '1308') return 'ult'
    if (a === 'follow' && u.exRank && u.id === '1213') return 'basic'
    if (
      (u.eidolon ?? 0) >= 6 &&
      ((u.id === '1308' && (a === 'skill' || a === 'basic')) || (u.id === '1220' && a === 'follow'))
    )
      return 'ult'
    const s = this.teamState[i]
    return a === 'follow' && s.action === 'follow' ? (s.original ?? a) : a
  }
  directIgnore(i: number, a: Attack | undefined) {
    const s = this.teamState[i],
      u = this.team[i]
    if (u.passive === '23028' && (a === 'ult' || a === 'follow')) return s.v.hope
    if (u.passive === '23031' && this.type(i, a) === 'ult') return s.glow * s.p[1]
    return 0
  }
  // 忆灵只取明确对全队有效的加成，不复用主人专属判定。
  memoTeam(
    i: number,
    basic: boolean,
    stats: { crit: number; cd: number; bonus: number; break: number },
  ) {
    if (basic && this.dream?.action === 'basic' && this.alive(this.dream.slot))
      stats.bonus += this.dream.value
    for (const j of this.auraSources)
      if (this.alive(j)) {
        const item = this.teamState[j]
        if (j !== i && item.v.mask) {
          stats.crit += item.p[4]
          stats.cd += item.p[1]
        }
        if (item.v.cadenza) stats.bonus += item.p[2]
      }
    stats.break += this.teamState[i].v.clock
  }
  stats(i: number, a: Attack | undefined, debuffs: number) {
    const u = this.team[i],
      s = this.teamState[i],
      v = s.v,
      p = s.p
    let atkPct = v.cadenza
    let crit = v.promise + v.pioneer + (s.planar === '314' && s.same ? 12 : 0)
    let cd = v.priest + v.fall + v.hunt + v.shield + s.dead * 4 + s.bloom + (s.merits === 5 ? 25 : 0)
    let bonus = v.blaze + v.trick + v.journey + v.hymn + (s.twoPioneer && debuffs > 0 ? 12 : 0)
    const kind = this.type(i, a)
    let ignore = this.directIgnore(i, a)
    if (
      s.planar === '318' &&
      (this.h.memoActive?.(i) || (this.h.summon?.(i) ?? (u.id === '1204' || u.id === '1112')))
    )
      cd += 32
    if (a === 'follow') bonus += v.dance + s.merits * 5
    if (kind === 'ult') bonus += v.valor
    if (kind === 'skill' && s.scholar) bonus += 25
    if (this.dream && this.dream.action === kind && this.alive(this.dream.slot))
      bonus += this.dream.value
    for (const j of this.auraSources) {
      const ally = this.teamState[j]
      if (!this.alive(j)) continue
      if (i === 0 && j !== 0 && ally.planar === '317') atkPct += 12
      if (j !== i && ally.v.mask) {
        crit += ally.p[4]
        cd += ally.p[1]
      }
      if (ally.v.cadenza) bonus += ally.p[2]
    }
    switch (u.passive) {
      case '21037':
        cd += s.lucky * p[1]
        break
      case '21039': {
        const def = this.h.defense?.(i) ?? this.h.fight?.life.defense(i) ?? u.def
        bonus += Math.min(p[3], Math.floor(def / p[1]) * p[2])
        break
      }
      case '21041':
        if (this.ehr(i) >= p[3]) atkPct += p[4]
        break
      case '21043':
        for (let j = 0; j < this.team.length; j++)
          if (this.alive(j) && (this.h.fight?.life.shield[j] ?? 0) > 0) bonus += p[1]
        break
      case '23022':
        if (a === 'dot') this.observeDots(i)
        atkPct += s.prophecies * p[1]
        if (a === 'dot') ignore += s.prophecies * p[2]
        break
      case '23024':
        if (this.read('泡影')) bonus += p[1] + (kind === 'ult' ? p[2] : 0)
        break
      case '24004':
        atkPct += s.stacks * p[1]
        break
    }
    return { atkPct, crit, cd, bonus, ignore }
  }
  before(i: number, a: Action, attacks: boolean, original: Action) {
    const s = this.teamState[i],
      u = this.team[i],
      p = s.p
    s.ordinal++
    s.action = a
    s.original = original
    s.weak = s.targets = 0
    s.broken = false
    s.startForge = s.v.forge
    if (a === 'follow') {
      if (s.set === '120') this.grant(i, 'valor', 36, 1)
      if (u.passive === '23031') s.glow = Math.min(p[2], s.glow + 1)
    }
    if (original === 'ult') {
      if (u.passive === '21042') this.grant(i, 'promise', p[1], p[2])
      if (u.passive === '23026') {
        s.singing = 0
        this.grant(i, 'cadenza', p[3], p[4])
      }
    }
    if (!attacks) return
    for (const [j, ally] of this.team.entries()) {
      if (!this.alive(j)) continue
      const t = this.teamState[j]
      if (a === 'follow' && t.planar === '315') t.merits = Math.min(5, t.merits + 1)
      if (ally.passive === '23026') t.singing = Math.min(t.p[1], t.singing + 1)
    }
    this.targetStart(i)
  }
  targetStart(i: number) {
    const u = this.team[i],
      s = this.teamState[i]
    if (u.passive === '23024') this.mark(i, '泡影', 1, 1)
    if (u.passive === '23022') this.observeDots(i)
    if (u.passive === '23023') {
      this.foe.success = false
      this.foe.startVulnerability = this.read('追击易伤')
    }
    if (u.passive === '21037') this.foe.startLucky = s.lucky
  }
  // 同时承认天然弱点、银狼植入和按敌人实例计时的流萤、波提欧植入。
  private weak(element: string) {
    const f = this.h.fight
    return !!f && (f.gauge.weak(element) || !!f.effects?.(f.foe.instance).includes(element + '弱点'))
  }
  // 追加收益相对该目标本次攻击的初始快照。换目标时不重放同一枚追击。
  tracksHits(i: number) {
    return this.teamState[i].tracksHits
  }
  hit(i: number, a: Action, k: number, crit: boolean, r: Hit) {
    const u = this.team[i],
      s = this.teamState[i],
      p = s.p,
      f = this.h.fight
    const bit = 1 << (f?.index ?? 0)
    if (!(s.targets & bit)) {
      s.targets |= bit
      if (u.passive === '21040' && this.weak(u.c.element)) s.weak++
      if (f?.gauge.broken) s.broken = true
      if (s.planar === '316' && this.weak('火')) this.grant(i, 'forge', 40, 1)
    }
    if (s.planar === '316') r.breakBonus = s.v.forge - s.startForge
    if (u.passive === '21037') {
      r.cd += (s.lucky - this.foe.startLucky) * p[1]
      if (crit) s.lucky = Math.min(p[2], s.lucky + 1)
    }
    if (u.passive === '23023' && a === 'follow') {
      const t = this.foe
      if (!t.success && this.attempts(i, p[3], 20 + k)) {
        t.success = true
        this.mark(i, '追击易伤', p[4], p[5])
      }
      r.vulnerability = this.read('追击易伤') - t.startVulnerability
    }
  }
  private afterTarget(i: number, a: Action) {
    const f = this.h.fight,
      s = this.teamState[i],
      p = s.p
    if (f?.targetGone) return
    switch (this.team[i].passive) {
      case '23029': {
        if (a === 'follow') break
        const old = this.foe.marks.get('卸甲')
        if (old?.upgrade && old.source === i) break
        const landed = this.attempts(i, p[1], 4)
        if (!landed && old?.source !== i) break
        const plus = f?.hasOwnDot(i) && this.attempts(i, p[4], 5)
        if (landed || plus) this.mark(i, '卸甲', p[2] + (plus ? p[5] : 0), p[3], !!plus)
        break
      }
      case '23032':
        if (a === 'ult') this.mark(i, '忘忧', p[1] + (this.impact(i) >= p[2] ? p[3] : 0), p[4])
        break
    }
  }
  other(i: number, a: Action) {
    this.afterTarget(i, this.teamState[i].original ?? a)
  }
  after(i: number, a: Action, hits: number, targets: number) {
    const u = this.team[i],
      s = this.teamState[i],
      p = s.p,
      original = s.original ?? a
    s.action = undefined
    if (s.set === '122') {
      if (original === 'skill') s.scholar = false
      if (original === 'ult') s.scholar = true
    }
    if (u.passive === '21036' && original !== 'follow')
      this.dream = { action: original, value: p[0], slot: i }
    if (hits > 0) {
      this.afterTarget(i, original)
      if (u.passive === '21040' && s.weak >= 2) this.grant(i, 'fall', p[1], p[2])
      if (u.passive === '21048' && s.broken) {
        if (s.regenTurn !== this.turn) {
          s.regenTurn = this.turn
          s.regenCount = 0
        }
        if (s.regenCount < p[2]) {
          s.regenCount++
          this.scaled(i, p[1])
        }
      }
      if (u.passive === '24004') {
        s.stacks = Math.min(targets, 5)
        if (targets >= p[2]) this.grant(i, 'calculus', p[3], p[4])
      }
    }
    if (original === 'basic') {
      if (u.passive === '21035' && this.h.fight) {
        const life = this.h.fight.life
        life.restore(i, (life.max[i] * p[1]) / 100 + p[2], i)
      }
      if (u.passive === '23028') this.grant(i, 'hope', p[5], p[6])
      if (u.passive === '23033' && s.basic > 0 && --s.basic === 0) {
        this.h.advance?.(i, p[2])
        this.h.note?.('雷遁', u.c.name + ' · 行动提前 ' + p[2] + '%')
      }
    }
    if (original === 'ult') {
      if (u.passive === '21045') this.grant(i, 'silence', p[1], p[2])
      if (u.passive === '22002') this.grant(i, 'journey', p[1], p[2])
      if (u.passive === '23030') this.grant(i, 'dance', Math.min(s.v.dance + p[2], p[2] * p[1]), 2)
      if (u.passive === '23033') s.basic = 2
    }
  }
  buffTarget(i: number, a: 'skill' | 'ult', target: number) {
    const s = this.teamState[i],
      p = s.p
    if (s.set === '118' && a === 'ult') {
      for (let j = 0; j < this.team.length; j++) if (this.alive(j)) this.grant(j, 'clock', 30, 2)
    }
    if (target < 0 || !this.team[target] || !this.alive(target)) return
    const v = this.teamState[target].v
    if (s.set === '121') this.grant(target, 'priest', Math.min(36, v.priest + 18), 2)
    if (this.team[i].passive === '23034') {
      this.scaled(i, p[0])
      this.grant(target, 'hymn', Math.min(p[2] * p[1], v.hymn + p[1]), p[3])
      if (++s.hymnCount === p[4]) {
        this.h.skillPoint(1)
        this.h.note?.('回到大地的飞行', '对友方单体施技累计两次，尝试恢复 1 点战技点')
        s.hymnCount = 0
      }
    }
  }
  spRecovered(i: number, n: number) {
    if (n <= 0 || this.team[i]?.passive !== '23021') return
    const s = this.teamState[i],
      p = s.p
    s.points += n
    if (s.points >= p[3]) {
      s.points %= p[3]
      this.grant(i, 'mask', 1, p[2])
    }
  }
  shielded(i: number) {
    if (this.team[i]?.passive !== '23023') return
    const p = this.teamState[i].p
    this.grant(i, 'shield', p[1], p[2])
  }
  inflict(i: number) {
    const s = this.teamState[i]
    if (!s) return
    const p = s.p
    if (s.set === '117') this.grant(i, 'pioneer', 4, 1)
    if (this.team[i].passive === '21041')
      this.grant(i, 'trick', Math.min(s.v.trick + p[0], p[0] * p[1]), p[2])
  }
  onBreak(i: number) {
    this.breakDamage(i)
    this.breakOrdinal++
    for (const [j, ally] of this.team.entries())
      if (ally.passive === '23035' && this.alive(j)) {
        const p = this.teamState[j].p
        if (this.attempts(j, p[1], 2, this.breakOrdinal))
          this.mark(j, '焚灼', Math.min(this.read('焚灼') + p[2], p[2] * p[4]), p[3])
      }
  }
  breakDamage(i: number) {
    const s = this.teamState[i]
    if (!s) return
    const p = s.p
    if (this.team[i].passive === '23025') this.mark(i, '溃败', p[1], p[3])
    if (this.team[i].passive === '21047' && s.speedTurn !== this.turn) {
      s.speedTurn = this.turn
      this.grant(i, 'night', p[1], p[2])
    }
  }
  onKill() {
    for (const [i, s] of this.teamState.entries())
      if (s.planar === '313' && this.alive(i)) s.dead = Math.min(s.dead + 1, 10)
  }
  // 受击采用整招汇总的实际扣血。一段伤害分摊给队友的部分不按其本人受击处理。
  spent(i: number, n: number) {
    const s = this.teamState[i],
      f = this.h.fight
    if (this.team[i].passive !== '21038' || !f || !this.alive(i) || s.completed < s.nextBlaze) return
    const max = f.life.max[i],
      p = s.p
    if (n <= (max * p[0]) / 100) return
    s.nextBlaze = s.completed + p[4]
    f.life.restore(i, (max * p[2]) / 100, i)
    this.grant(i, 'blaze', p[1], p[3])
  }
  hpChanged(i: number) {
    const s = this.teamState[i]
    if (this.team[i]?.passive !== '22003' || s.huntTurn === this.turn) return
    s.huntTurn = this.turn
    this.grant(i, 'hunt', s.p[1], s.p[2])
  }
}
