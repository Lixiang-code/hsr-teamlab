import type { EncounterState, Action } from './encounter'
import type { LegacyHooks } from './legacyTurbulence'
import { TurnCounter } from './turns'
import { roll } from './math'
import { mocDefaults, mocDamageHP } from './moc'

const types = ['物理', '火', '冰', '雷', '风', '量子', '虚数']
type Contact = { index?: number; count: number }
type Rules = NonNullable<NonNullable<EncounterState['cfg']['encounter']>['moc']>

/** 每一侧独立持有，命中按完整攻击、状态按持有者的完整回合、释放按轮次维护。 */
export class MocWeather3 {
  stacks = 0
  private ownerMark = new TurnCounter()
  private memoMark = new TurnCounter()
  private nextWeakness = 0
  private prevCycle = -1
  private boundary = 0
  private activeBurn = -1
  private spCounted = false
  private healed = 0
  private paidCost = false
  private hits = new Set<number>()
  private hooks?: LegacyHooks
  constructor(
    private f: EncounterState,
    private rule: Rules,
  ) {}
  get maxStacks() {
    switch (this.rule.effect) {
      case 'healthVolley':
        return 20
      case 'spSurge':
        return 15
      default:
        return 10
    }
  }
  private add(n: number) {
    const prior = this.stacks
    this.stacks = Math.min(prior + n, this.maxStacks)
    return this.stacks - prior
  }
  /** 一次施放同时满足消耗点数与使用战技，只叠一次。第二次强化选择是另一笔操作。 */
  actionStart() {
    this.spCounted = false
    this.healed = 0
    this.paidCost = false
  }
  consume(n: number) {
    if (n <= 0 || this.rule.effect !== 'spSurge' || this.spCounted) return 0
    this.spCounted = true
    return this.add(1)
  }
  hurt(i: number, kind: 'hit' | 'cost') {
    if (this.rule.effect !== 'healthVolley' || !this.f.team[i]) return 0
    const cost = kind === 'cost'
    const slotBit = 1 << (i + (cost ? 8 : 0))
    if (this.healed & slotBit) return 0
    this.healed |= slotBit
    // 群攻按不同受击者分别记一段。一次攻击同时消耗多人生命，暂合并为两段。
    if (!cost) this.add(1)
    else if (!this.paidCost) {
      this.paidCost = true
      this.add(2)
    }
    const life = this.f.life
    const cap = (life.max[i] * (life.hooks.healCap?.(i) ?? 100)) / 100
    const amount = Math.min(Math.max(0, cap - life.hp[i]), life.max[i] * (cost ? 0.1 : 0.05))
    const actual = life.restore(i, amount, i, false)
    life.healed += actual
    this.hooks?.note(
      '记忆紊流',
      this.f.team[i].c.name +
        ' · ' +
        (cost ? '耗血' : '受击') +
        '回复 ' +
        Math.round(actual) +
        ' · ' +
        this.stacks +
        ' / 20 段',
    )
    return actual
  }
  private countSummons(i: number) {
    if (!this.f.life.alive(i)) return 0
    return this.hooks?.summonCount?.(i) ?? Number(['1204', '1112'].includes(this.f.team[i]?.id))
  }
  bonus(i: number, memo = false) {
    const e = this.rule.effect
    if (e === 'firstMark' && i === 0 && (memo ? this.memoMark : this.ownerMark).turns) return 40
    if (e === 'summonWave' && this.countSummons(i) > 0) return 40
    return 0
  }
  enter(i: number, memo = false) {
    if (i === 0) (memo ? this.memoMark : this.ownerMark).enter()
  }
  leave(i: number, memo = false) {
    if (i === 0) (memo ? this.memoMark : this.ownerMark).leave()
  }
  private weak(j: number, el: string) {
    return this.f.foes[j].gauge.weak(el) || !!this.hooks?.elementWeak?.(j, el)
  }
  private spread() {
    const f = this.f,
      seq = this.nextWeakness++
    const draw = (k: number) => roll(f.cfg.seed, f.sample, -23023, seq, k)
    const pool = [...this.hits].filter((j) => f.foes[j].hp > 0 && types.some((el) => !this.weak(j, el)))
    if (!pool.length) return
    const j = pool[Math.floor(draw(0) * pool.length)]
    const missing = types.filter((el) => !this.weak(j, el))
    const added = missing[Math.floor(draw(1) * missing.length)]
    const gauge = f.foes[j].gauge
    // 不把银狼等临时植入的弱点永久化。回合临时植入仍由各自状态控制。
    gauge.replaceNatural([...types.filter((el) => gauge.natural(el)), added])
    this.hooks?.note('紊流添加弱点', j + 1 + ' 号敌人 · ' + added)
  }
  broken(j: number) {
    const enemy = this.f.foes[j]
    if (this.rule.effect === 'weakVolley' && enemy && enemy.target.rank !== 'normal') this.add(1)
  }
  register(a: Action, contacts: readonly Contact[], i: number, memo: boolean, element?: string) {
    const e = this.rule.effect
    if (e === 'spSurge') return a === 'skill' && !memo ? this.consume(1) : 0
    if (e !== 'firstMark' && e !== 'weaknessWave' && e !== 'memoVolley' && e !== 'weakVolley') return 0
    this.hits.clear()
    for (const hit of contacts)
      if (hit.count > 0) {
        const j = hit.index ?? this.f.index
        if (this.f.foes[j]) this.hits.add(j)
      }
    const before = this.stacks
    if (e === 'firstMark' && i === 0) {
      if (this.hits.size && this.bonus(i, memo)) this.add(2)
      if (a === 'ult' && !memo) {
        this.ownerMark.set(1)
        if (this.countSummons(0) > 0) this.memoMark.set(1)
        this.hooks?.note('记忆印记', '一号位增伤 40%，持续一回合')
      }
    }
    if (this.hits.size) {
      if (e === 'weaknessWave' && a === 'skill') this.spread()
      if (e === 'memoVolley' && (a === 'skill' || memo)) this.add(1)
      if (e === 'weakVolley') {
        const el = element ?? this.f.team[i]?.c.element
        for (const j of this.hits)
          if (
            this.f.foes[j].target.rank !== 'normal' &&
            !this.f.boss.locked(j) &&
            el &&
            this.weak(j, el)
          ) {
            this.add(1)
            break
          }
      }
    }
    return this.stacks - before
  }
  private get fixed() {
    return this.rule.fixed ?? mocDefaults(this.rule.season, this.rule.floor).fixed ?? 0
  }
  private damage() {
    const { effect, season, floor } = this.rule
    const pct = this.rule.pct ?? mocDefaults(season, floor).pct
    if (pct === undefined) return this.fixed
    const x = this.f.foe
    const boss = !!x.pool?.controller.profileBoss?.boss || !!x.profileBoss?.boss
    const normal = x.target.rank === 'normal'
    let amount = pct
    if (!boss) {
      if (effect === 'healthVolley') amount = (pct * 5) / 3
      if (effect === 'weakVolley') amount = this.rule.elitePct ?? 2.5
      if (effect === 'spSurge' && normal) amount = pct * 10
    }
    return mocDamageHP(this.f) * Math.min(1, amount / 100)
  }
  private field(h: LegacyHooks) {
    const f = this.f
    if (!this.fixed) {
      h.note('固定伤害待核', '本层未提供单段固定值，仅计算其他紊流效果')
      return
    }
    let summoned = 0
    if (this.rule.effect === 'summonWave') {
      for (let i = 0; i < f.team.length; i++) summoned += this.countSummons(i)
      h.note('记忆紊流', '当前召唤物 ' + summoned + ' 个，群攻 ' + (1 + Math.min(2, summoned)) + ' 段')
    }
    // 先记录初始成员和各自弱点数，死亡引发的新召唤不继承之前的命中。
    const targets = f.selectable().map((j) => ({
      j,
      instance: f.foes[j].instance,
      n:
        this.rule.effect === 'summonWave'
          ? 1 + Math.min(2, summoned)
          : 1 + Math.max(0, types.filter((el) => this.weak(j, el)).length - 3),
    }))
    const back = f.index
    for (const { j, instance, n } of targets) {
      h.focus(j)
      for (let k = 1; k <= n && f.foes[j]?.hp > 0 && f.foes[j].instance === instance; k++)
        h.strike(this.fixed, k, n)
    }
    h.focus(back)
  }
  private get burn() {
    return this.activeBurn >= 0 && this.f.foe.instance === this.activeBurn
  }
  get count() {
    return Number(this.burn)
  }
  status(j: number) {
    return this.activeBurn >= 0 && this.activeBurn === this.f.foes[j]?.instance
      ? ['记忆印记 · 特殊灼烧']
      : []
  }
  burnTick(ratio = 1, element?: string) {
    if (
      !this.hooks ||
      !this.burn ||
      this.f.targetGone ||
      (element && element !== '火') ||
      ratio <= 0 ||
      !this.fixed
    )
      return
    this.hooks.note('特殊灼烧', '记忆印记 · ' + Number((ratio * 100).toFixed(2)) + '%')
    this.hooks.strike(this.fixed * ratio, 1, 1)
  }
  after(i: number, a: Action, contacts: readonly Contact[], h: LegacyHooks) {
    if (this.rule.effect !== 'burnMark' || a !== 'skill' || this.activeBurn < 0 || !this.f.team[i])
      return
    const f = this.f,
      back = f.index
    const marked = f.foes.findIndex((x) => x.instance === this.activeBurn)
    if (marked < 0 || !contacts.some((x) => x.count > 0 && (x.index ?? f.index) === marked)) return
    const live = f.livingEnemies().filter((j) => j !== marked)
    const adjacent = [live.filter((j) => j < marked).at(-1), marked, live.find((j) => j > marked)]
    h.note('记忆印记', '命中灼烧目标，追加 220% 攻击力的扩散伤害')
    for (const j of adjacent) {
      if (j === undefined || !f.foes[j]?.hp || f.boss.immune(j)) continue
      h.focus(j)
      h.strike(h.randomDamage(i, 220, f.team[i].c.element), 1, 1)
    }
    h.focus(back)
  }
  begin(cycle: number, wave: boolean, h: LegacyHooks) {
    const f = this.f,
      e = this.rule.effect,
      sameRound = this.prevCycle === cycle
    this.hooks = h
    this.prevCycle = cycle
    const seq = this.boundary++
    const rand = (n: number) => roll(f.cfg.seed, f.sample, -23001, seq, n)
    if (wave && e === 'spSurge') {
      h.sp(4)
      h.note('记忆紊流', '本波恢复 4 个战技点，不超过队伍上限')
    }
    if (e === 'burnMark' && (wave || !sameRound)) {
      const pool = f.selectable().filter((j) => f.foes[j].target.rank !== 'normal')
      const pick = pool[Math.floor(rand(0) * pool.length)]
      this.activeBurn = pick === undefined ? -1 : f.foes[pick].instance
      if (pick !== undefined) {
        h.note('记忆印记', pick + 1 + ' 号精英或首领 · 特殊灼烧')
        if (!this.fixed) h.note('固定伤害待核', '暂不计算特殊灼烧伤害，保留战技附伤')
      }
      return
    }
    if (sameRound) {
      if (wave && this.stacks) h.note('跨波保留', this.stacks + ' 段将在下轮释放')
      return
    }
    if (e === 'memoEncore') {
      for (const [i, u] of f.team.entries())
        if (f.life.alive(i) && u.cap > 0) h.energy?.(i, u.cap * 0.2)
      h.repeatMemos?.()
      h.note('记忆紊流', '角色回能 20%，场上忆灵下次行动后再动')
      return
    }
    if (e === 'weaknessWave' || e === 'summonWave') {
      this.field(h)
      return
    }
    // 入场秘技可能先于首轮结算，不能在积累的同一轮结算这些段数。
    if (seq === 0 || !this.stacks) return
    const n = this.stacks,
      back = f.index
    this.stacks = 0
    h.note('记忆紊流', n + ' 段 · 从可攻击目标中逐段抽取')
    for (let k = 0; k < n; k++) {
      const pool = f.selectable()
      if (!pool.length) break
      h.focus(pool[Math.floor(rand(k) * pool.length)])
      const amount = this.damage()
      if (amount > 0) h.strike(amount, k + 1, n)
    }
    h.focus(back)
  }
}
