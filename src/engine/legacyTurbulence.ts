import type { EncounterState, Action } from './encounter'
import { roll } from './math'
import { TurnCounter } from './turns'
import { mocDamageHP, mocDefaults } from './moc'
import { trotterPool } from './mocPenacony'
import { isAmphoreus } from './mocAmphoreus'
import { MocWeather3 } from './mocWeather3'

import { isPlanarcadia } from './mocPlanarcadia'
import { MocWeather4 } from './mocWeather4'
export type LegacyHooks = {
  punchline?: (n: number) => void
  extraAha?: (n: number, vortex: boolean) => void
  note: (name: string, detail: string) => void
  focus: (i: number) => void
  advance: (i: number) => void
  strike: (amount: number, k: number, n: number) => void
  dots: (ratio: number) => void
  debuffs: () => number
  randomDamage: (i: number, mult: number, element: string) => number
  summon: (id: string) => void
  sp: (n: number) => void
  energy?: (i: number, n: number) => void
  repeatMemos?: () => void
  summonCount?: (i: number) => number
  elementWeak?: (j: number, element: string) => boolean
}
type Hit = { index: number; damage: number; count: number; bonus?: number; instant?: number }
const elements = ['物理', '火', '冰', '雷', '风', '量子', '虚数']
const trotter = '8002050'
const trotterEffects = new Set([
  'trotterSp',
  'trotterDamage',
  'trotterVuln',
  'dotTrotter',
  'breakTrotter',
  'doubleTrotter',
])
const roundMarks = new Set(['vulnerableMarks', 'energyMarks', 'powerMarks'])
const ailments = [
  ['灼烧', '火'],
  ['触电', '雷'],
  ['裂伤', '物理'],
  ['风化', '风'],
] as const
type EnemyState = {
  marks: number
  followRes: TurnCounter
  vuln: TurnCounter
  vulnStacks: number
  freeze: TurnCounter
  dots?: TurnCounter[]
}

/** 角色状态跟随槽位，敌人状态跟随实体，不能把前一波的减益交给新目标。 */
export class LegacyTurbulence {
  readonly third?: MocWeather3
  readonly fourth?: MocWeather4
  private readonly rowByInstance: (EnemyState | undefined)[] = []
  private readonly guards: number[]
  private readonly boosts: TurnCounter[]
  private hooks?: LegacyHooks
  private lastCycle = -1
  private boundary = 0
  private action = 0
  private marked = -1
  private actor = -1
  private consecutive = 0
  private paid = new Set<number>()
  private teamMarks = 0
  private proc = 0
  constructor(private f: EncounterState) {
    const r = f.cfg.encounter?.moc
    if (r && r.enabled !== false && isAmphoreus(r.season)) this.third = new MocWeather3(f, r)
    if (r && r.enabled !== false && isPlanarcadia(r.season)) this.fourth = new MocWeather4(f, r)
    this.guards = f.team.map(() => 0)
    this.boosts = f.team.map(() => new TurnCounter())
  }
  private get rule() {
    const m = this.f.cfg.encounter?.moc
    return m?.enabled === false ? undefined : m?.effect
  }
  private get row() {
    return this.rowByInstance[this.f.foe.instance]
  }
  private get tag() {
    return this.f.foe.instance === this.marked
  }
  private get fixedValue() {
    const r = this.f.cfg.encounter?.moc
    return r ? (r.fixed ?? mocDefaults(r.season, r.floor).fixed ?? 0) : 0
  }
  private ensure(j: number) {
    const id = this.f.foes[j].instance
    let state = this.rowByInstance[id]
    if (!state) {
      state = {
        marks: 0,
        followRes: new TurnCounter(),
        vuln: new TurnCounter(),
        vulnStacks: 0,
        freeze: new TurnCounter(),
      }
      this.rowByInstance[id] = state
    }
    return state
  }
  private all(h: LegacyHooks, fn: (j: number) => void) {
    const back = this.f.index
    for (const j of this.f.livingEnemies()) {
      if (!this.f.foes[j].hp) continue
      h.focus(j)
      fn(j)
    }
    h.focus(back)
  }
  private fixed(h: LegacyHooks, stacks: number) {
    if (stacks <= 0) return
    const unit = this.f.cfg.encounter?.moc?.fixed ?? 0
    if (!unit) {
      h.note('固定伤害待核', stacks + ' 层 · 未提供固定数值，本次不计固定伤害')
      return
    }
    this.all(h, () => h.strike(unit * stacks, 1, 1))
  }
  private summonTrotter(h: LegacyHooks, boundary: number, k: number) {
    const r = this.f.cfg.encounter!.moc!
    let id = trotter
    if (r.effect === 'breakTrotter' && r.floor === 12)
      id = r.side === 'upper' ? '800205064' : '800205052'
    if (r.effect === 'doubleTrotter') {
      const pool = trotterPool(r.floor, r.side === 'lower' ? 'lower' : 'upper')
      id = pool[Math.floor(roll(this.f.cfg.seed, this.f.sample, -1620, boundary, k) * pool.length)]
    }
    const last = this.f.foes.reduce((x, y) => Math.max(x, y.instance), -1)
    h.summon(id)
    if (id === trotter) return
    // 敌人模板在队伍、样本和关卡间共享，只在新生成的这个个体上覆盖抗性。
    const foe = this.f.foes.find((x) => x.instance > last && x.target.autoId === id)
    if (!foe?.profile) return
    const elemental = Object.fromEntries(
      elements.map((el) => [el, foe.target.weaknesses.some((w) => w === el) ? 0 : 20]),
    )
    foe.profile = { ...foe.profile, weaknesses: foe.target.weaknesses, elemental }
  }
  begin(cycle: number, wave: boolean, h: LegacyHooks) {
    if (this.fourth) return this.fourth.begin(cycle, wave, h)
    if (this.third) return this.third.begin(cycle, wave, h)
    const effect = this.rule
    if (!effect) return
    this.hooks = h
    const boundary = this.boundary++
    const newCycle = cycle !== this.lastCycle
    this.lastCycle = cycle
    if (wave) {
      this.rowByInstance.length = 0
      this.paid.clear()
      this.marked = -1
      this.actor = -1
      this.consecutive = 0
    }
    const pick = (ids: number[]) =>
      ids[Math.floor(roll(this.f.cfg.seed, this.f.sample, -1600, boundary, 0) * ids.length)]
    if (!wave && !newCycle) return
    if (roundMarks.has(effect)) {
      if (this.teamMarks) h.note('记忆印记', '清除上轮或上一波的 ' + this.teamMarks + ' 层印记')
      this.teamMarks = 0
      return
    }
    // 扑满在每个新波或轮初召唤。击破扑满的队伍增益在换波后继续保留。
    if (trotterEffects.has(effect)) {
      const n = effect === 'doubleTrotter' ? 2 : 1
      for (let k = 0; k < n; k++) {
        if (this.f.aliveCount > 0 && this.f.aliveCount < 5) this.summonTrotter(h, boundary, k)
        else {
          h.note('记忆紊流', '场上无可用位置，跳过扑满召唤')
          break
        }
      }
      return
    }
    if (effect === 'splash') {
      const elite = this.f.livingEnemies().filter((j) => this.f.foes[j].target.rank === 'elite')
      const choice = pick(elite)
      this.marked = choice == null ? -1 : this.f.foes[choice].instance
      if (this.marked >= 0) h.note('记忆印记', choice + 1 + ' 号敌人受伤时向其他目标传递 30%')
      return
    }
    if (!newCycle) return
    if (effect === 'advance') {
      const eligible = this.f.team.flatMap((u, i) =>
        this.f.life.alive(i) && ['巡猎', '智识'].includes(u.c.path) ? [i] : [],
      )
      if (!eligible.length) return
      const i = pick(eligible)
      this.boosts[i].set(1)
      h.advance(i)
      h.note('记忆紊流', this.f.team[i].c.name + ' 立即行动，增伤 50% 持续 1 回合')
    } else if (effect === 'healthy') {
      const recipients: string[] = []
      for (const [i, u] of this.f.team.entries()) {
        if (this.f.life.fraction(i) <= 0.8) continue
        this.boosts[i].set(1)
        recipients.push(u.c.name)
      }
      if (recipients.length) h.note('记忆紊流', recipients.join('、') + ' 攻击力提高 50% 持续 1 回合')
    } else if (effect === 'weakMarks' || effect === 'defMarks') {
      this.all(h, (j) => {
        const state = this.ensure(j)
        state.marks = 0
        state.marks = Math.min(5, 1 + h.debuffs())
        h.note('记忆印记', j + 1 + ' 号敌人 · ' + state.marks + ' 层')
      })
    } else if (effect === 'guard') {
      const stacks = Math.max(0, ...this.guards)
      this.guards.fill(0)
      this.fixed(h, stacks)
    } else if (effect === 'dots') {
      this.all(h, () => h.dots(2))
    }
  }
  before(i: number) {
    if (this.rule !== 'dissociation') return
    this.consecutive = this.actor === i ? this.consecutive + 1 : 0
    this.actor = i
  }
  after(i: number, a: Action, targets: Hit[], _atk: number, h: LegacyHooks) {
    if (this.third) return this.third.after(i, a, targets, h)
    const effect = this.rule
    if (!effect) return
    // 先推进随机序号，然后跳过这次动作不涉及的紊流。换波不重置该序号。
    const ordinal = this.action++
    if (roundMarks.has(effect)) {
      // 以完整攻击为单位，弹射段、多个受击者以及附加伤害都不另计一次。
      if (this.teamMarks >= 6 || !targets.some((t) => t.count > 0)) return
      ++this.teamMarks
      h.note('记忆印记', this.teamMarks + ' / 6 层')
      if (this.teamMarks < 6) return
      if (effect === 'energyMarks') {
        for (const [i, u] of this.f.team.entries())
          if (this.f.life.alive(i) && u.cap > 0) h.energy?.(i, u.cap * 0.25)
        h.note('印记回能', '全队各回复能量上限的 25%，保留溢出')
        return
      }
      const cfg = this.f.cfg.encounter!.moc!
      const rate = cfg.pct ?? mocDefaults(cfg.season, cfg.floor).pct ?? 0
      this.all(h, () => {
        const normal = effect === 'vulnerableMarks' && this.f.target.rank === 'normal'
        if (rate > 0) h.strike(mocDamageHP(this.f) * Math.min(1, (rate * (normal ? 4 : 1)) / 100), 1, 1)
      })
      return
    }
    if (
      effect !== 'splash' &&
      !(effect === 'followRes' && a === 'follow') &&
      !(effect === 'rainbow' && (a === 'ult' || a === 'follow')) &&
      !(effect === 'dissociation' && this.actor === i && this.consecutive > 0)
    )
      return
    const back = this.f.index
    const visited = new Set<number>()
    for (const t of targets) {
      const j = t.index
      if (!t.count || visited.has(j) || !this.f.foes[j]) continue
      visited.add(j)
      if (effect === 'splash' && this.f.foes[j].instance === this.marked) {
        this.transfer(t.damage + (t.bonus ?? 0) + (t.instant ?? 0), h, j)
        continue
      }
      if (!this.f.foes[j].hp) continue
      if (effect === 'followRes' && a === 'follow') {
        this.ensure(j).followRes.set(2)
        h.note('记忆紊流', j + 1 + ' 号敌人全属性抗性降低 30%，持续 2 回合')
      }
      if (effect === 'rainbow' && (a === 'ult' || a === 'follow')) {
        h.focus(j)
        for (let k = 0; k < 4 && this.f.foes[j].hp > 0; k++) {
          const r = roll(this.f.cfg.seed, this.f.sample, -1601, ordinal, j * 100 + k)
          const elem = elements[Math.floor(r * elements.length)]
          h.strike(h.randomDamage(i, 60, elem), k + 1, 4)
        }
      }
      if (effect === 'dissociation' && this.actor === i && this.consecutive > 0) {
        // 每一层各有一次固定判定。同一目标一次攻击最多施加一次离神。
        for (let k = 0; k < this.consecutive; k++) {
          if (roll(this.f.cfg.seed, this.f.sample, -1602, ordinal, j * 1000 + k) >= 0.4) continue
          this.ensure(j).freeze.set(1)
          h.note('离神', j + 1 + ' 号敌人 · 1 回合')
          break
        }
      }
    }
    if (this.f.index !== back) h.focus(back)
  }
  /** 直接攻击由 after 调用。持续伤害单独调用一次，记忆紊流本身不会递归触发。 */
  transfer(damage: number, h: LegacyHooks, j = this.f.index) {
    if (this.rule !== 'splash' || damage <= 0 || this.f.foes[j]?.instance !== this.marked) return
    this.all(h, (k) => {
      if (k !== j) h.strike(0.3 * damage, 1, 1)
    })
  }
  /** 仅处理本期扑满施加的四类状态，角色与击破的持续伤害按原来源单独结算。 */
  environmentDots(ratio: number, element?: string) {
    if (this.third) return this.third.burnTick(ratio, element)
    const timers = this.row?.dots
    if (!timers || !this.hooks || this.f.targetGone || ratio <= 0) return
    const active = timers.filter((t, k) => t.turns && (!element || ailments[k][1] === element)).length
    const damage = (this.fixedValue * active * ratio) / 4
    if (damage > 0) {
      this.hooks.note('扑满持续伤害', active + ' 项 · ' + Number((ratio * 100).toFixed(2)) + '%')
      this.hooks.strike(damage, 1, 1)
    }
  }
  private trotterDots(h: LegacyHooks) {
    const seq = this.proc++
    this.all(h, (j) => {
      h.dots(0.5)
      this.environmentDots(0.5)
      if (this.f.targetGone) return
      const timers = (this.ensure(j).dots ??= ailments.map(() => new TurnCounter()))
      const landed: string[] = []
      for (const [k, [name]] of ailments.entries()) {
        // 公开文案只给出高概率。独立用 100% 基础概率，经效果抵抗和状态抗性折减。
        const p = (1 - this.f.resistance / 100) * this.f.statusChance(name)
        if (roll(this.f.cfg.seed, this.f.sample, -1612, seq, j * 10 + k) >= p) continue
        timers[k].set(3)
        landed.push(name)
      }
      if (landed.length) h.note('扑满被击败', j + 1 + ' 号敌人 · ' + landed.join('、') + ' 3 回合')
    })
    if (!this.fixedValue) h.note('固定伤害待核', '已引爆既有持续伤害，新增四类状态仅计负面与持续时间')
  }
  kill(i: number, h: LegacyHooks) {
    const effect = this.rule
    if (
      !effect ||
      !trotterEffects.has(effect) ||
      this.f.target.enemyId !== trotter ||
      this.paid.has(this.f.foe.instance)
    )
      return
    this.paid.add(this.f.foe.instance)
    if (effect === 'breakTrotter') {
      if (i >= 0 && this.f.life.alive(i)) h.advance(i)
      this.teamMarks = Math.min(5, this.teamMarks + 1)
      h.note(
        '扑满被击败',
        (i >= 0 ? '击杀者行动提前 100% · ' : '') +
          '全队攻击力 +' +
          15 * this.teamMarks +
          '% · 击破特攻 +' +
          30 * this.teamMarks +
          '%',
      )
    } else if (effect === 'doubleTrotter') {
      const amount = this.fixedValue
      if (!amount) h.note('固定伤害待核', '本次扑满击杀未计固定伤害')
      else
        this.all(h, () => {
          if (this.f.target.rank === 'elite') h.strike(amount, 1, 1)
        })
    } else if (effect === 'dotTrotter') this.trotterDots(h)
    else if (effect === 'trotterSp') {
      h.sp(2)
      h.note('扑满被击败', '回复 2 点战技点')
    } else if (effect === 'trotterDamage') this.fixed(h, 1)
    else if (effect === 'trotterVuln') {
      for (const j of this.f.livingEnemies()) {
        const state = this.ensure(j)
        state.vulnStacks = Math.min(2, state.vulnStacks + 1)
        state.vuln.set(2)
      }
      h.note('扑满被击败', '场上敌人易伤增加 30%，至多 2 层，持续 2 回合')
    }
  }
  shred() {
    return this.rule === 'defMarks' ? (this.row?.marks ?? 0) * 6 : 0
  }
  resPen() {
    return this.row?.followRes.turns ? 30 : 0
  }
  enemyReduction() {
    return this.rule === 'weakMarks' ? (this.row?.marks ?? 0) * 4 : 0
  }
  vuln(a?: Action | 'dot') {
    let amount = (this.row?.vulnStacks ?? 0) * 30
    if (this.rule === 'vulnerableMarks') amount += 5 * this.teamMarks
    if (this.f.target.enemyId !== trotter) return amount
    const e = this.rule
    if (
      ((e === 'trotterSp' || e === 'dotTrotter') && (a === 'basic' || a === 'dot')) ||
      (e === 'trotterDamage' && (a === 'basic' || a === 'ult')) ||
      (e === 'trotterVuln' && (a === 'skill' || a === 'ult'))
    )
      amount += 200
    return amount
  }
  atkPct(i: number) {
    if (this.rule === 'breakTrotter') return 15 * this.teamMarks
    return this.rule === 'healthy' && this.boosts[i]?.turns ? 50 : 0
  }
  breakBonus() {
    return this.rule === 'breakTrotter' ? 30 * this.teamMarks : 0
  }
  bonus(i: number, a?: Action | 'dot') {
    if (this.third) return this.third.bonus(i)
    if (this.rule === 'energyMarks') return 5 * this.teamMarks
    if (this.rule === 'powerMarks') return 8 * this.teamMarks
    if (this.rule === 'spVolley' && (a === 'basic' || a === 'skill')) return 50
    if (this.rule === 'advance' && this.boosts[i]?.turns) return 50
    return this.rule === 'dissociation' && this.actor === i && this.consecutive > 0 ? 40 : 0
  }
  mitigation(i: number) {
    return (this.guards[i] ?? 0) * 12
  }
  lost(i: number) {
    if (this.rule === 'guard' && this.f.life.alive(i)) this.guards[i] = Math.min(3, this.guards[i] + 1)
  }
  // 提前解控只移除离神，不扣除这个目标持有的其他回合效果。
  cleanseFreeze() {
    if (!this.row?.freeze.turns) return false
    this.row.freeze.set(0)
    this.thaw()
    return true
  }
  private thaw() {
    if (this.f.targetGone || !this.hooks) return
    this.hooks.note('离神解除', '按目标当前阶段生命上限的 15% 结算')
    this.hooks.strike(this.f.target.hp * 0.15, 1, 1)
  }
  frozen() {
    return !!this.row?.freeze.turns
  }
  get count() {
    if (this.third) return this.third.count
    const state = this.row
    return (
      (state?.dots?.filter((d) => d.turns).length ?? 0) +
      Number(this.rule === 'vulnerableMarks' && this.teamMarks > 0) +
      Number(!!state?.marks) +
      Number(!!state?.followRes.turns) +
      Number(!!state?.vulnStacks) +
      Number(!!state?.freeze.turns) +
      Number(this.tag)
    )
  }
  status(j: number): string[] {
    if (this.third) return this.third.status(j)
    const id = this.f.foes[j]?.instance
    const state = this.rowByInstance[id]
    const out: string[] = []
    if (this.rule === 'vulnerableMarks' && this.teamMarks)
      out.push('印记易伤 +' + 5 * this.teamMarks + '%')
    state?.dots?.forEach((t, k) => {
      if (t.turns) out.push('扑满' + ailments[k][0] + ' · ' + t.turns + ' 回合')
    })
    if (this.marked === id) out.push('伤害传递 30%')
    if (state?.marks) out.push('记忆印记 × ' + state.marks)
    if (state?.freeze.turns) out.push('离神')
    if (state?.followRes.turns) out.push('全抗降低 30%')
    if (state?.vulnStacks) out.push('扑满易伤 × ' + state.vulnStacks)
    return out
  }
  enter() {
    if (this.third) return this.third.burnTick()
    this.actor = -1
    this.consecutive = 0
    const state = this.row
    if (!state) return
    state.followRes.enter()
    state.vuln.enter()
    state.freeze.enter()
    if (state.dots) {
      state.dots.forEach((d) => d.enter())
      this.environmentDots(1)
    }
  }
  leave() {
    const state = this.row
    if (!state) return
    state.followRes.leave()
    state.dots?.forEach((d) => d.leave())
    state.vuln.leave()
    if (!state.vuln.turns) state.vulnStacks = 0
    const before = state.freeze.turns
    state.freeze.leave()
    if (before && !state.freeze.turns) this.thaw()
  }
  allyEnter(i: number) {
    if (this.fourth) return this.fourth.enter(i)
    if (this.third) return this.third.enter(i)
    this.boosts[i]?.enter()
  }
  allyLeave(i: number) {
    if (this.fourth) return this.fourth.leave(i)
    if (this.third) return this.third.leave(i)
    this.boosts[i]?.leave()
  }
}
