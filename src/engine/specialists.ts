import { has, pct, val } from './starNotes'
import { star, parameter } from './damageStars'
import type { OpeningPlan } from './techniques'
import { TurnCounter } from './turns'
import { direct, roll } from './math'
import { favorableProc } from './optimistic'
import type { Unit } from './model'
import type { EncounterState, Action, Follow } from './encounter'

// 敌方状态按稳定槽位索引，队员的回合状态与触发限次在同一样本内共享。
type Hooks = {
  note: (name: string, description: string) => void
  energy: (slot: number, base: number) => void
  sp: (value: number) => void
  advance: (slot: number, percent: number) => void
  delay: (pct: number) => void
  chance: (slot: number, base: number, index: number) => boolean
  speed: (slot: number) => number
  effectHit: (slot: number) => number
  impact: (slot: number) => number
  slow: () => boolean
  attacking: () => number
}
type EnemyTimer =
  | 'weak'
  | 'allRes'
  | 'wolfDef'
  | 'bugAtk'
  | 'bugDef'
  | 'bugSpeed'
  | 'weight'
  | 'weltSlow'
  | 'weltBind'
  | 'frozen'
  | 'fire'
  | 'vulnerable'
  | 'lowerAtk'
  | 'openingDef'
  | 'openingSpeed'
  | 'iceDown'
  | 'gepardSlow'
type Timer =
  | 'pelaSpeed'
  | 'lukaPower'
  | 'hanyaSpeed'
  | 'link'
  | 'yqUlt'
  | 'yqSpeed'
  | 'seele'
  | 'sushang'
  | 'ssSecond'
  | 'ssSpeed'
  | 'bow'
  | 'burden'
  | 'return'
  | 'weight'
  | 'hanya'
  | 'bonus'
export type ExtraHit = { mult: number; name: string; bonus?: number }
export type Choice = {
  ultimateDamage?: boolean
  mult?: number
  toughness?: number
  hits?: number[]
  energy?: number
  label?: string
  bonus?: number
  cd?: number
  follow?: boolean
  numbyBoosted?: boolean
}
type Active = { turns: TurnCounter; stacks: number }

function opponentState() {
  return {
    enemy: {} as Partial<Record<EnemyTimer, TurnCounter>>,
    clocks: [] as TurnCounter[],
    activeCount: 0,
    slotted: '',
    cold: { slot: -1, mult: 0, byHp: false },
    windCount: 0,
    burden: 0,
    burdenHits: 0,
    blessing: false,
    delayed: false,
  }
}
export class Specialists {
  private readonly opponentStates = [opponentState()]
  private get foe() {
    return (this.opponentStates[this.field.index] ??= opponentState())
  }
  private windows: Map<Timer, Active>[] = []

  private bowReady = true
  private bowUsed = false

  private sword = 0
  private charge = 1
  private advancedLuka = false
  private silverStacks = 0
  private lukaStacks = 0
  private silverEnergy = 0
  private hanyaTriggered = false
  resetTurn() {
    this.hanyaTriggered = false
  }
  dispelled(i: number) {
    if (this.team[i].id === '1106' && has(this.team[i], 2)) this.grant(i, 'pelaSpeed', 2)
  }
  private star(id: string, tier: number) {
    return has(this.team[this.index(id)], tier)
  }
  private param(id: string, k: string, j: number) {
    return pct(this.team[this.index(id)], k, j)
  }

  private hanyaSpeed = 0

  private hookReady = false
  private freeUsed = false

  private readonly team: Unit[]
  private has(id: string) {
    return this.field.living(id)
  }
  private index(id: string) {
    return this.field.slots[id]
  }
  constructor(
    private readonly field: EncounterState,
    private readonly hooks: Hooks,
  ) {
    this.team = field.team
    this.windows = this.team.map(() => new Map())
  }
  soulActive(i: number) {
    return !!this.active(i, 'link')
  }
  private grantSushang() {
    const i = this.index('1206')
    if (!this.has('1206')) return
    if (this.field.cfg.encounter?.rules?.separateSushang !== false && star(this.team[i]) >= 6) {
      const a = this.windows[i].get('ssSpeed'),
        b = this.windows[i].get('ssSecond')
      const k = !a
        ? 'ssSpeed'
        : !b
          ? 'ssSecond'
          : a.turns.turns <= b.turns.turns
            ? 'ssSpeed'
            : 'ssSecond'
      this.grant(i, k, 2)
      this.hooks.note('素裳 · 天赋加速', '独立倒计时，第 ' + (k === 'ssSecond' ? 2 : 1) + ' 层')
      return
    }
    this.grant(
      i,
      'ssSpeed',
      2,
      star(this.team[i]) >= 6 ? Math.min(2, this.active(i, 'ssSpeed') + 1) : 1,
    )
    if (star(this.team[i]) >= 6)
      this.hooks.note('素裳 · 天赋加速', '加速 ' + this.active(i, 'ssSpeed') + '/2 层 · 刷新至 2 回合')
  }
  private gainArgenti() {
    this.silverStacks = Math.min(
      star(this.team[this.index('1302')]) >= 4 ? 12 : 10,
      this.silverStacks + 1,
    )
  }
  private timer(key: EnemyTimer, duration: number) {
    const row = this.foe
    let t = row.enemy[key]
    if (!t) {
      t = row.enemy[key] = new TurnCounter()
      row.clocks.push(t)
    }
    row.activeCount += Number(duration > 0) - Number(t.turns > 0)
    t.set(duration)
  }
  get weightActive() {
    return this.effect('weight')
  }
  private effect(key: EnemyTimer) {
    const row = this.foe
    return row.activeCount > 0 && !!row.enemy[key]?.turns
  }
  private grant(i: number, key: Timer, duration: number, stacks = 1) {
    const old = this.windows[i].get(key)
    const turns = old?.turns ?? new TurnCounter()
    turns.set(duration)
    this.windows[i].set(key, { turns, stacks })
  }
  private active(i: number, key: Timer) {
    const window = this.windows[i]
    if (!window?.size) return 0
    const value = window.get(key)
    return value?.turns.turns ? value.stacks : 0
  }
  private rng(slot: number, k: number, ordinal: number) {
    return roll(
      this.field.cfg.seed,
      this.field.sample,
      +this.team[slot].id,
      ordinal,
      k + 10000 * this.field.index,
    )
  }
  get count() {
    const row = this.foe
    return row.activeCount + Number(this.field.activeDebt) + Number(row.blessing)
  }
  get frozen() {
    return this.effect('frozen')
  }
  /** 仅移除角色施加的控制。既有行动延后、减速及其他独立效果维持不变。 */
  clearControl(index: number) {
    const foe = this.opponentStates[index]
    if (!foe) return
    for (const key of ['frozen', 'weltBind'] as const) {
      const t = foe.enemy[key]
      if (t?.turns) {
        t.set(0)
        foe.activeCount--
      }
    }
    foe.cold = { slot: -1, mult: 0, byHp: false }
  }
  applyWeltSlow(i: number, segment: number) {
    if (this.hooks.chance(i, val(this.team[i], 'skill', 1), 1480 + segment)) this.timer('weltSlow', 2)
  }
  get slowed() {
    if (!this.foe.activeCount) return false
    return (
      this.effect('gepardSlow') ||
      this.effect('weltSlow') ||
      this.effect('bugSpeed') ||
      this.effect('weltBind') ||
      this.effect('weight')
    )
  }
  get imprisoned() {
    return this.effect('weltBind')
  }
  get enemySpeedReduction() {
    if (!this.foe.activeCount) return 0
    return (
      (this.effect('weltSlow') ? 10 : 0) +
      (this.effect('weltBind') ? 10 : 0) +
      (this.effect('weight') ? 5 : 0) +
      (this.effect('openingSpeed') ? 15 : 0) +
      (this.effect('gepardSlow') ? 20 : 0) +
      (this.effect('bugSpeed') ? this.param('1006', 'talent', 2) : 0)
    )
  }
  get enemyAttack() {
    if (!this.foe.activeCount) return 1
    return (
      (1 -
        (this.effect('bugAtk') ? this.param('1006', 'talent', 0) / 100 : 0) -
        (this.effect('lowerAtk') ? 0.25 : 0)) *
      (this.effect('vulnerable') ? 0.7 : 1)
    )
  }
  fireVulnerability(element: string) {
    return this.effect('fire') && element === '火' ? 10 : 0
  }
  get shred() {
    if (!this.foe.activeCount) return 0
    return (
      (this.effect('wolfDef') ? this.param('1006', 'ult', 2) : 0) +
      (this.effect('weight') ? 40 : 0) +
      (this.effect('bugDef') ? this.param('1006', 'talent', 1) : 0) +
      (this.effect('openingDef') ? 20 : 0)
    )
  }
  res(type: string) {
    if (!this.foe.activeCount) return 0
    return (
      (type === '冰' && this.effect('iceDown') ? 12 : 0) +
      (this.effect('weight') && this.star('1004', 4) ? 30 : 0) +
      (this.effect('allRes') ? this.param('1006', 'skill', 5) : 0) +
      (this.effect('weak') && this.foe.slotted === type ? 20 : 0)
    )
  }
  get lukaEnhanced() {
    return this.charge >= 2
  }
  get needsBurden() {
    return !this.foe.burden
  }
  get needsImplant() {
    return (
      !this.effect('allRes') || (!this.effect('weak') && !this.field.gauge.weak(this.team[0].c.element))
    )
  }

  get freezeDamage() {
    return this.frozen ? this.foe.cold : null
  }
  startEnemy() {
    const row = this.foe
    row.windCount = 0
    for (const t of row.clocks) t.enter()
  }
  endEnemy() {
    const gepard =
      this.effect('frozen') &&
      this.team[this.foe.cold.slot]?.id === '1104' &&
      (this.team[this.foe.cold.slot]?.eidolon ?? 0) >= 2
    const row = this.foe
    row.activeCount = 0
    for (const t of row.clocks) {
      t.leave()
      if (t.turns > 0) row.activeCount++
    }
    if (gepard && !this.effect('frozen')) this.timer('gepardSlow', 1)
    if (!this.effect('weak')) {
      this.field.gauge.implant('')
      this.foe.slotted = ''
    }
  }
  enter(i: number) {
    const id = this.team[i].id
    for (const entry of this.windows[i].values()) entry.turns.enter()
    if (id === '1102') this.freeUsed = false
    if (id === '1302') this.gainArgenti()
    if (id === '1006') this.hooks.energy(i, 5)
    if (id === '1207') this.bowUsed = false
  }
  exit(i: number) {
    for (const [key, entry] of this.windows[i]) {
      entry.turns.leave()
      if (!entry.turns.turns) this.windows[i].delete(key)
    }
    if (this.team[i].id === '1207' && !this.bowUsed) this.bowReady = true
  }
  open() {
    if (this.has('1206') && star(this.team[this.index('1206')]) >= 6) this.grantSushang()
    if (this.has('1302') && star(this.team[this.index('1302')]) >= 4) this.silverStacks = 2
    for (const [id, value] of [
      ['1004', 30],
      ['1006', 20],
      ['1302', 2 * this.field.foes.length],
    ] as const) {
      if (!this.has(id)) continue
      this.hooks.energy(this.index(id), value)
      this.hooks.note('开场回能', this.team[this.index(id)].c.name + ' · ' + value)
    }
  }
  speed(i: number) {
    if (!this.windows[i]?.size) return 0
    const u = this.team[i]
    return (
      this.hanyaSpeed * this.active(i, 'hanya') +
      u.c.spd *
        (this.active(i, 'pelaSpeed') * 0.1 +
          this.active(i, 'hanyaSpeed') * 0.2 +
          this.active(i, 'yqSpeed') * 0.1 +
          (this.active(i, 'ssSpeed') + this.active(i, 'ssSecond')) *
            (u.id === '1206' ? parameter(u, 'talent') : 0.2))
    )
  }
  yanRes(i: number) {
    return this.active(i, 'link') ? 20 : 0
  }
  lessAggro(i: number) {
    return this.active(i, 'link') ||
      (['1206', '1002'].includes(this.team[i].id) && this.field.life.fraction(i) <= 0.5)
      ? -50
      : 0
  }
  lost(i: number, kind: string) {
    if ((kind === 'hit' || kind === 'share') && this.active(i, 'link')) {
      this.windows[i].delete('link')
      this.hooks.note('智剑连心', '彦卿受伤，状态解除')
    }
  }
  offense(i: number, action: Action | 'dot' | undefined, debuffs: number) {
    const u = this.team[i],
      id = u.id
    // 没有自身增益时，只有以下角色仍需读取技能层数、目标血线或弱点。
    if (
      !this.windows[i].size &&
      id !== '1006' &&
      id !== '1004' &&
      id !== '1111' &&
      id !== '1302' &&
      id !== '1106' &&
      id !== '1112' &&
      id !== '1013'
    ) {
      return { atkPct: 0, crit: 0, cd: 0, bonus: 0, pen: 0 }
    }
    const hit = id === '1006' || id === '1004' ? this.hooks.effectHit(i) : 0
    const atkPct =
      (id === '1103' ? this.active(i, 'bonus') * 20 : 0) +
      this.active(i, 'sushang') * (id === '1206' ? pct(u, 'ult', 3) : 30) +
      (this.active(i, 'hanya') ? this.param('1215', 'ult', 0) : 0) +
      (id === '1111' && has(u, 4) ? 5 * this.lukaStacks : 0) +
      this.active(i, 'return') * 10 +
      (id === '1006' ? Math.min(50, 10 * Math.floor(hit / 10)) : 0) +
      (id === '1004' ? Math.max(0, Math.min(80, 20 * Math.floor((hit - 40) / 10))) : 0)
    const weltCrit =
      id === '1004' &&
      has(u, 6) &&
      (action === 'skill' || action === 'ult') &&
      (this.slowed || this.hooks.slow())
    const link = this.active(i, 'link'),
      yqUlt = this.active(i, 'yqUlt'),
      seele = this.active(i, 'seele')
    const crit =
      (weltCrit ? 30 : 0) +
      link * (id === '1209' ? pct(u, 'talent') : 20) +
      Number(!!yqUlt) * 60 +
      (id === '1302' ? pct(u, 'talent', 1) * this.silverStacks : 0)
    const cd =
      (weltCrit ? 60 : 0) +
      link * (id === '1209' ? pct(u, 'talent', 1) : 30) +
      (yqUlt === 2 ? pct(u, 'ult', 1) : 0) +
      (id === '1302' && star(u) >= 1 ? this.silverStacks * 4 : 0)
    const bonus =
      (id === '1209' && this.field.hp >= this.field.target.hp * 0.5
        ? 30 * this.active(i, 'bonus')
        : 0) +
      (id === '1102' ? this.active(i, 'bonus') * 50 : 0) +
      (this.active(i, 'burden')
        ? this.param('1215', 'talent', 0) + (this.star('1215', 6) ? 10 : 0)
        : 0) +
      (id === '1006' && has(u, 6) ? Math.min(5, debuffs) * 20 : 0) +
      this.active(i, 'lukaPower') * 15 +
      this.active(i, 'weight') * 10 +
      seele * (id === '1102' ? pct(u, 'talent') : 80) +
      (id === '1106' && debuffs ? 20 : 0) +
      (id === '1112' && this.field.gauge.weak('火') ? 15 : 0) +
      (id === '1013' && action === 'ult' && (this.frozen || this.field.gauge.has('冻结')) ? 20 : 0)
    return { atkPct, crit, cd, bonus, pen: seele ? 25 : 0 }
  }
  openingBreak() {
    if (this.has('1006')) this.bug(this.index('1006'), 1802, 0)
    if (this.has('1206')) this.grantSushang()
  }
  technique(plan: OpeningPlan, broke = false, attemptCount?: number, ordinal = 0) {
    const { slot: i, id, debuff: d } = plan
    if (id === '1006') this.bug(i, 1800, 0)
    if (broke) this.openingBreak()
    if (id === '1102') this.grant(i, 'seele', 3)
    if (id === '1209') this.grant(i, 'bonus', 2)
    if (id === '1111') this.gainFist(i, 1)
    if (!d) return
    const attempts = attemptCount ?? (d.name === '吞火' ? 4 : 1)
    let landed = 0
    for (let k = 0; k < attempts; k++) {
      const basis = (d.chance / 100) * this.field.statusChance(d.name)
      if (!d.fixed && !this.hooks.chance(i, basis, 3600 + k + ordinal * 10)) continue
      landed++
      switch (d.name) {
        case '冻结':
          this.foe.cold = { slot: i, mult: d.value, byHp: id === '1212' }
          this.timer('frozen', d.turns)
          break
        case '禁锢':
          this.timer('weltBind', d.turns)
          this.hooks.delay(d.value)
          break
        case '火易伤':
          this.timer('fire', d.turns)
          break
        case '减防':
          this.timer('openingDef', d.turns)
          break
        case '降攻':
          this.timer('lowerAtk', d.turns)
          break
        case '减速':
          this.timer('openingSpeed', d.turns)
          break
        case '虚弱':
          this.timer('vulnerable', d.turns)
          break
        case '承负':
          this.foe.burden = d.value
          this.foe.burdenHits = 0
          break
        case '延后':
          this.hooks.delay(d.value)
          break
        default:
          this.field.openingEffect(i, d.name, d.value, d.turns)
      }
    }
    this.hooks.note(
      '秘技判定',
      this.team[i].c.name + ' · ' + d.name + ' · ' + landed + '/' + attempts + ' 次命中',
    )
  }
  private bug(i: number, k: number, ordinal: number) {
    if (!this.hooks.chance(i, val(this.team[i], 'talent', 3), k)) return
    const choices = ['bugAtk', 'bugDef', 'bugSpeed'] as const
    const key = choices[Math.floor(this.rng(i, k + 1, ordinal) * 3)]
    this.timer(key, 4)
    this.hooks.note(
      '缺陷',
      key === 'bugAtk' ? '攻击降低 10%' : key === 'bugDef' ? '防御降低 12%' : '速度降低 6%',
    )
  }
  private freeze(i: number, mult: number, base: number) {
    if (!this.hooks.chance(i, base * this.field.statusChance('冻结'), 1520)) return
    this.foe.cold = { slot: i, mult, byHp: false }
    this.timer('frozen', 1)
    this.hooks.note('冻结', this.team[i].c.name + ' · 敌方下次行动冻结')
    return true
  }
  private gainFist(i: number, amount: number) {
    const prior = this.charge
    this.charge = Math.min(4, prior + amount)
    this.lukaStacks = Math.min(4, this.lukaStacks + this.charge - prior)
    this.hooks.energy(i, (this.charge - prior) * 3)
    this.hooks.note('斗志', '卢卡 · ' + prior + ' → ' + this.charge)
  }
  before(i: number, a: Action, ordinal: number, attacking: boolean, shortUlt = false): Choice {
    const u = this.team[i],
      id = u.id,
      skill = a === 'skill',
      ult = a === 'ult',
      basic = a === 'basic'
    const out: Choice = {}
    if (this.foe.burden && attacking && a !== 'follow') this.grant(i, 'burden', 2)
    if (id === '1102' && ult) this.grant(i, 'seele', 3)
    if (id === '1209' && ult) this.grant(i, 'yqUlt', 1, this.active(i, 'link') ? 2 : 1)
    if (id === '1111' && has(u, 1) && this.field.has('裂伤')) this.grant(i, 'lukaPower', 2)
    if (id === '1006') {
      if (skill) {
        const element = this.team.find((_, j) => this.field.life.alive(j))?.c.element ?? u.c.element
        if (this.hooks.chance(i, val(u, 'skill', 1), 1550)) {
          this.foe.slotted = this.field.gauge.natural(element) ? '' : element
          this.timer('weak', this.foe.slotted ? 3 : 0)
          this.field.gauge.implant(this.foe.slotted)
          this.hooks.note(
            '弱点植入',
            this.foe.slotted
              ? element + '弱点 · 对应属性抗性降低 20%'
              : '已具有' + element + '弱点，未重复减抗',
          )
        }
        if (this.hooks.chance(i, 1, 1551)) this.timer('allRes', 2)
      }
      if (ult && this.hooks.chance(i, val(u, 'ult', 1), 1552)) this.timer('wolfDef', 3)
    }
    if (id === '1109' && skill && this.hookReady) {
      this.hookReady = false
      out.mult = pct(u, '09')
      if (star(u) >= 1) out.bonus = 20
      out.label = '强化战技'
    }
    if (id === '1207' && basic && this.bowReady) out.toughness = 20
    if (id === '1111') {
      this.advancedLuka = false
      if (basic && this.charge >= 2) {
        let count = 3
        for (let k = 0; k < 3; k++)
          if (favorableProc(this.field.cfg, 'lukaPunch', 0.5, this.rng(i, 1650 + k, ordinal))) count++
        this.charge -= 2
        this.advancedLuka = true
        const punch = pct(u, '08', 0),
          finish = pct(u, '08', 1),
          mult = count * punch + finish
        out.mult = mult
        out.label = '强化普攻'
        out.toughness = 20
        out.hits = [...Array(count).fill(punch / mult), finish / mult]
      }
    }
    if (id === '1302' && ult && shortUlt) {
      out.mult = pct(u, 'ult')
      out.toughness = 20
      out.hits = [1]
      out.label = '终结技 · 90 能量'
    }
    if (id === '1112') {
      if (ult) this.field.empowerNumby()
      if (skill || basic || a === 'follow') out.follow = true
      if (skill || a === 'follow') {
        const boost = this.field.useNumby()
        out.numbyBoosted = boost
        out.mult = pct(u, skill ? 'skill' : 'talent', skill ? 0 : 1) + (boost ? pct(u, 'ult') : 0)
        out.cd = boost ? pct(u, 'ult', 1) : 0
        out.hits = boost ? [...Array(7).fill(0.1), 0.3] : Array(7).fill(1 / 7)
        out.energy = (skill ? 30 : 0) + (boost ? 10 : 0)
      }
    }
    if (ult && id === '1206') this.grant(i, 'sushang', 2)
    return out
  }
  after(
    i: number,
    a: Action,
    ordinal: number,
    hits: number,
    crits: number,
    broke: boolean,
    previouslySlow: boolean,
    autoSkill: boolean,
    secondary = false,
    slowDuringSkill?: boolean,
  ) {
    const extra: ExtraHit[] = []
    const id = this.team[i].id,
      skill = a === 'skill',
      ult = a === 'ult',
      basic = a === 'basic',
      follow = a === 'follow'
    const add = (name: string, mult: number, bonus = 0) => extra.push({ name, mult, bonus })
    const h = this.hooks
    let plus = 0
    if (id === '1215' && skill) {
      this.foe.burden = 2
      h.note('承负', '寒鸦施加承负，保留同目标的命中计数')
    }
    if (this.foe.burden && hits && !follow && this.has('1215')) {
      if (++this.foe.burdenHits >= 2) {
        this.foe.burdenHits = 0
        this.foe.burden--
        h.sp(1)
        h.energy(this.index('1215'), 2)
        this.grant(i, 'return', 1)
        h.note('承负回点', '战技点 +1 · 剩余 ' + this.foe.burden + ' 次')
      }
    }
    if (id === '1004') {
      let slowed = previouslySlow,
        triggered = false
      if (slowDuringSkill !== undefined && skill) slowed = slowDuringSkill
      for (let k = 0; k < hits; k++) {
        // 同一次战技的弹射虽分段判定减速，单个受击目标最多触发一次天赋。
        if (slowed && !triggered) {
          add('时空扭曲', pct(this.team[i], 'talent'))
          if (has(this.team[i], 2)) plus += 3
          triggered = true
        }
        if (
          slowDuringSkill === undefined &&
          skill &&
          h.chance(i, val(this.team[i], 'skill', 1), 1480 + k)
        ) {
          this.timer('weltSlow', 2)
          slowed = true
        }
      }
      if (basic) add('额外能力', 80)
      if (skill) add('额外能力 · 单段口径', pct(this.team[i], 'skill') * 1.2)
      if ((skill || ult) && this.effect('weight') && has(this.team[i], 1))
        add('名的传承', pct(this.team[i], 'ult') * 0.4)
      if (ult) {
        if (!secondary) plus += 5
        if (h.chance(i, this.field.statusChance('禁锢'), 1490)) {
          this.timer('weltBind', 1)
          h.delay(pct(this.team[i], 'ult', 1))
        }
      }
    }
    if (hits && this.effect('weight')) {
      if (this.foe.windCount++ < 8) h.delay(4)
      this.grant(i, 'weight', 2, Math.min(10, this.active(i, 'weight') + 1))
    }
    if (id === '1004' && ult) this.timer('weight', 2)
    if (id === '1006' && hits) this.bug(i, 1510, ordinal)
    if (broke && this.has('1006')) this.bug(this.index('1006'), 1512, ordinal)
    if (hits && this.has('1006') && this.star('1006', 2)) this.bug(this.index('1006'), 1514, ordinal)
    if (id === '1006' && ult) {
      if (!secondary) this.silverEnergy = 0
      const n = Math.min(5, h.attacking())
      if (this.star(id, 1)) {
        const bonus = Math.min(n, 5 - this.silverEnergy)
        plus += 7 * bonus
        this.silverEnergy += bonus
      }
      if (this.star(id, 4)) for (let k = 0; k < n; k++) add('反弹端口', 20)
    }
    if (id === '1106' && hits) {
      if (skill && this.star(id, 4) && h.chance(i, 1, 1526)) this.timer('iceDown', 2)
      if (this.star(id, 6) && h.attacking() > 0) add('追歼附伤', 40)
    }
    if (id === '1215' && skill && this.star(id, 2)) this.grant(i, 'hanyaSpeed', 1)
    const sustainRank = this.team[i].eidolon ?? 0
    if (id === '1001' && ult && this.freeze(i, sustainRank >= 3 ? 66 : 60, 0.65) && sustainRank >= 1)
      plus += 6
    if (id === '1104' && skill) this.freeze(i, sustainRank >= 5 ? 66 : 60, sustainRank >= 1 ? 1 : 0.65)
    if (!secondary && id === '1106' && hits && h.attacking() > 0) plus += val(this.team[i], 'talent')
    if (id === '1209') {
      if (skill) this.grant(i, 'link', 1)
      if (hits && star(this.team[i]) >= 1 && this.field.has('冻结')) add('彦卿 · 冻结附伤', 60)
      if (follow) this.freeze(i, pct(this.team[i], 'talent', 4), 0.65)
      if (hits && this.field.gauge.weak('冰')) add('冰弱点附伤', 30)
      if (crits > 0) this.grant(i, 'yqSpeed', 2)
      if (
        !follow &&
        hits &&
        this.active(i, 'link') &&
        favorableProc(
          this.field.cfg,
          'yanqingFollow',
          parameter(this.team[i], 'talent', 2),
          this.rng(i, 1501, ordinal),
        )
      )
        this.field.enqueue('1209', '智剑连心', pct(this.team[i], 'talent', 3), 10)
    }
    if (broke && this.has('1206')) this.grantSushang()
    if (id === '1206') {
      if (skill) {
        const charges = this.active(i, 'sushang') ? 3 : 1
        for (let k = 0; k < charges; k++)
          if (
            this.field.gauge.broken ||
            favorableProc(this.field.cfg, 'sushangStance', 0.33, this.rng(i, 1720 + k, ordinal))
          ) {
            add('剑势', pct(this.team[i], 'skill', 1) * (k === 0 ? 1 : 0.5), this.sword * 2.5)
            if (star(this.team[i]) >= 2) this.field.life.swordStance(i)
            this.sword = Math.min(10, this.sword + 1)
          }
      }
      // 剑势看本次目标，行迹「破敌」看全场。已有队友击破邻位也能触发一次。
      if (
        !secondary &&
        (basic || skill) &&
        this.field.foes.some((x) => !x.retired && x.hp > 0 && x.gauge.broken)
      )
        h.advance(i, 15)
    }
    if (id === '1102' && basic) h.advance(i, 20)
    if (!secondary && id === '1109') {
      if (ult) {
        plus += 5
        h.advance(i, 20)
        this.hookReady = true
      }
      if (hits && this.field.has('灼烧')) {
        plus += 5
        add('火上浇油', pct(this.team[i], 'talent'))
        this.field.life.restore(i, this.field.life.max[i] * 0.05)
      }
    }
    if (id === '1103' && hits && this.field.has('触电')) {
      add('触电附伤', pct(this.team[i], 'talent'))
      if (star(this.team[i]) >= 2) plus += 4
    }
    if (id === '1207' && basic && this.bowReady) {
      add('引弓', pct(this.team[i], 'talent'))
      this.bowReady = false
      this.bowUsed = true
    }
    if (id === '1302' && hits) {
      plus += 3
      this.gainArgenti()
    }
    if (id === '1111') {
      if (ult) this.gainFist(i, 2)
      else if (basic || skill)
        this.gainFist(i, skill && this.star(id, 2) && this.field.gauge.weak('物理') ? 2 : 1)
    }
    const detonateBleed = id === '1111' && basic && this.advancedLuka
    return { extra, plus, detonateBleed }
  }
  afterDamage(
    i: number,
    hits: number,
    ult: boolean,
    follow: boolean,
    autoSkill: boolean,
    amplified: boolean,
    normal: boolean,
    numbyBoosted = false,
  ) {
    if (hits && (!this.field.done || this.field.canReplace)) {
      if (
        this.has('1102') &&
        !this.freeUsed &&
        this.field.hp <= this.field.target.hp * 0.5 &&
        !autoSkill
      ) {
        this.freeUsed = true
        this.field.enqueue(
          '1102',
          '半血自动战技',
          pct(this.team[this.index('1102')], 'skill'),
          0,
          1,
          0,
          0,
          'skill',
        )
      }
      if (this.field.activeDebt) this.field.numbyAdvance(follow, normal, numbyBoosted)
      if (amplified && !this.foe.delayed) this.foe.blessing = true
    }
  }
  hanyaUlt(i: number, carry: number) {
    this.hanyaSpeed = val(this.team[i], 'ult', 2) * this.hooks.speed(i)
    this.grant(carry, 'hanya', has(this.team[i], 4) ? 3 : 2)
    this.hooks.note(
      '寒鸦终结技',
      this.team[carry].c.name +
        ' · 速度 +' +
        Number(this.hanyaSpeed.toFixed(3)) +
        '，攻击力 +' +
        pct(this.team[i], 'ult') +
        '%',
    )
  }
  killed(i: number, action: Action | 'dot' | 'bonus', byResurgence: boolean) {
    const id = this.team[i].id,
      h = this.hooks
    if (this.has('1106') && this.star('1106', 1)) h.energy(this.index('1106'), 5)
    if (this.has('1215') && this.star('1215', 1) && this.active(i, 'hanya') && !this.hanyaTriggered) {
      this.hanyaTriggered = true
      h.advance(this.index('1215'), 15)
    }
    if (this.has('1108') && this.star('1108', 2) && this.field.has('风化'))
      this.field.propagateWind(this.index('1108'), this.field.enemyTurns)
    if (this.foe.burden > 0 && this.has('1215')) h.sp(1)
    if (this.has('1005') && this.field.has('触电')) h.energy(this.index('1005'), 5)
    if (this.has('1103')) this.grant(this.index('1103'), 'bonus', 2)
    if (id === '1003' && action === 'ult') h.energy(i, 5)
    const yan = this.index('1209')
    if (star(this.team[yan]) >= 6)
      for (const key of ['yqUlt', 'link'] as const) {
        if (!this.active(yan, key)) continue
        const buff = this.windows[yan].get(key)!
        buff.turns.set(buff.turns.turns + 1)
      }
    if (id !== '1102') return false
    // 只有亲手击杀才叠加该行迹。乱蝶可单独触发天赋，不重复结算击杀。
    this.grant(i, 'bonus', 3, Math.min(3, this.active(i, 'bonus') + 1))
    return this.resurgence(i, action, byResurgence)
  }
  resurgence(i: number, action: Action | 'dot' | 'bonus', byResurgence: boolean) {
    if (byResurgence || action === 'dot' || action === 'bonus' || action === 'follow') return false
    this.grant(i, 'seele', 3)
    return this.field.hasNext
  }
  newWave() {
    this.opponentStates.length = 0
    if (this.has('1302')) this.hooks.energy(this.index('1302'), 2 * this.field.foes.length)
  }
  newTarget(newUnit = true) {
    for (const t of this.foe.clocks) t.set(0)
    this.foe.activeCount = 0
    this.foe.cold = { slot: -1, mult: 0, byHp: false }
    this.foe.slotted = ''
    this.foe.windCount = 0
    this.foe.burden = 0
    this.foe.burdenHits = 0
    this.foe.delayed = false
    this.foe.blessing = false
    if (newUnit && this.has('1302')) this.hooks.energy(this.index('1302'), 2)
  }
  get meiActive() {
    return this.has('1303')
  }
  canDelay() {
    return (
      this.meiActive &&
      this.field.gauge.broken &&
      this.foe.blessing &&
      !this.foe.delayed &&
      !this.frozen &&
      !this.field.gauge.has('冻结')
    )
  }
  extend() {
    this.foe.blessing = false
    this.foe.delayed = true
    return 10 + this.hooks.impact(this.index('1303')) * 0.2
  }
  recovered() {
    this.foe.blessing = false
    this.foe.delayed = false
  }
  extraBreak(mult: number, shred: number, resistance: number, vulnerable: number) {
    if (!this.meiActive) return 0
    return direct({
      raw:
        3767.5533 *
        (0.5 + this.field.gauge.max / 40) *
        (1 + this.hooks.impact(this.index('1303')) / 100) *
        mult,
      level: 80,
      enemy: this.field.cfg.enemyLevel,
      critExtra: 0,
      bonus: 0,
      shred,
      resistance,
      vulnerability: vulnerable,
      broken: true,
    })
  }
}
