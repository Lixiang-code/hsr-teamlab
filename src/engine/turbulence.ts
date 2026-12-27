import { LegacyTurbulence, type LegacyHooks } from './legacyTurbulence'
import { roll } from './math'
import { TurnCounter } from './turns'
import type { EncounterState, Action } from './encounter'
import { mocDamageHP, mocDefaults } from './moc'

const labels = ['降攻', '减防', '减速', '效果抵抗降低', '追击易伤']
type Hooks = LegacyHooks & {
  note: (name: string, detail: string) => void
  focus: (i: number) => void
  advance: (i: number) => void
  energy: (i: number, n: number) => void
  strike: (amount: number, k: number, n: number) => void
}
// 每一侧各自持有。轮边界是有明确来源的时点，不可在两个时点之间任意插入。
export class Turbulence {
  private readonly rows: ({ stacks: number; turn: TurnCounter }[] | undefined)[] = []
  private calls = 0
  private stored = 0
  get stacks() {
    return this.legacy.fourth?.stacks ?? this.legacy.third?.stacks ?? this.stored
  }
  set stacks(n: number) {
    if (this.legacy.fourth) this.legacy.fourth.stacks = n
    else if (this.legacy.third) this.legacy.third.stacks = n
    else this.stored = n
  }
  get maxStacks() {
    return (
      this.legacy.fourth?.maxStacks ??
      this.legacy.third?.maxStacks ??
      (this.rule?.effect === 'lastingVolley' ? 15 : 10)
    )
  }
  punchline(n: number) {
    return this.legacy.fourth?.punchline(n) ?? 0
  }
  attackBonus(i: number, a: Action, isFua = false) {
    return this.legacy.fourth?.attackBonus(i, a, isFua) ?? 0
  }
  critBonus(a: Action) {
    return this.legacy.fourth?.critBonus(a) ?? 0
  }
  actionStart() {
    this.legacy.third?.actionStart()
  }
  hurt(i: number, kind: 'cost' | 'hit') {
    return this.legacy.third?.hurt(i, kind) ?? 0
  }
  summonBonus(i: number, isMemo = false) {
    return this.legacy.third?.bonus(i, isMemo) ?? 0
  }
  memoEnter(i: number) {
    this.legacy.third?.enter(i, true)
  }
  memoLeave(i: number) {
    this.legacy.third?.leave(i, true)
  }
  cycle = 0
  readonly legacy: LegacyTurbulence
  constructor(private f: EncounterState) {
    this.legacy = new LegacyTurbulence(f)
  }
  get rule() {
    const r = this.f.cfg.encounter?.moc
    return r?.enabled === false ? undefined : r
  }
  get enabled() {
    return !!this.rule
  }
  private row(j = this.f.index) {
    return this.rows[this.f.foes[j].instance]
  }
  loss(k: number) {
    return (this.row()?.[k].stacks ?? 0) * (k === 4 ? 20 : 8)
  }
  get count() {
    const row = this.row()
    if (!row) return 0
    let count = 0
    for (let k = 0; k < row.length; k++) if (row[k].stacks > 0) count++
    return count
  }
  status(j: number) {
    return this.legacy
      .status(j)
      .concat(this.row(j)?.flatMap((s, k) => (s.stacks ? [labels[k] + ' × ' + s.stacks] : [])) ?? [])
  }
  enter() {
    this.legacy.enter()
    this.row()?.forEach((s) => s.turn.enter())
  }
  leave() {
    this.legacy.leave()
    this.row()?.forEach((s) => {
      s.turn.leave()
      if (!s.turn.turns) s.stacks = 0
    })
  }
  /** 只接收实际消耗量，返还、免费技能和抵扣用的逆鳞都不计入。 */
  consume(n: number) {
    if (this.legacy.third) return this.legacy.third.consume(n)
    if (this.rule?.effect !== 'spVolley' || n <= 0) return 0
    const old = this.stacks
    this.stacks = Math.min(10, old + n)
    return this.stacks - old
  }
  /** 每条被击破的韧性各通知一次。击破扑满时由调用方按施击者发起击杀结算。 */
  onBreak(j: number, _virtual = false): boolean {
    if (this.legacy.third) {
      this.legacy.third.broken(j)
      return false
    }
    const effect = this.rule?.effect
    const enemy = this.f.foes[j]?.target
    if (!enemy) return false
    if (effect === 'breakTrotter') return enemy.enemyId === '8002050'
    if (effect === 'exoVolley' || effect === 'lastingVolley') {
      const extra = enemy.rank === 'normal' ? 1 : effect === 'exoVolley' ? 3 : 2
      this.stacks = Math.min(effect === 'exoVolley' ? 10 : 15, this.stacks + extra)
    }
    return false
  }
  breakBonus(_i: number) {
    return this.legacy.breakBonus()
  }
  register(
    a: Action,
    hits: { index?: number; count: number; gauge: number; delay: number }[],
    isFua = a === 'follow',
    i = -1,
    isMemo = false,
    element?: string,
    castUlt = a === 'ult' && !isMemo,
  ) {
    if (this.legacy.fourth)
      return this.legacy.fourth.register(
        a,
        hits.some((x) => x.count > 0),
        isFua,
        isMemo,
        castUlt,
      )
    if (this.legacy.third) return this.legacy.third.register(a, hits, i, isMemo, element)
    const r = this.rule
    if (!r) return 0
    const old = this.stacks
    if (r.effect === 'skill' && (a === 'skill' || a === 'ult') && hits.some((t) => t.count > 0))
      this.stacks++
    if (r.effect === 'energy' && a === 'ult') this.stacks++
    if (r.effect === 'followVolley' && (a === 'skill' || isFua) && hits.some((t) => t.count > 0))
      this.stacks++
    if (r.effect === 'break') {
      // 按动作判定，击破与命中破韧各有一次机会。不会按弹射段数反复叠层。
      const broke = hits.some((t) => t.delay > 0)
      if (broke) this.stacks++
      if (broke || hits.some((t) => t.count > 0 && t.gauge === 0)) this.stacks++
    }
    this.stacks = Math.min(r.effect === 'lastingVolley' ? 15 : 10, this.stacks)
    return this.stacks - old
  }
  begin(cycle: number, wave: boolean, h: Hooks) {
    const sameRound = this.calls > 0 && wave && cycle === this.cycle
    this.cycle = cycle
    const f = this.f,
      r = this.rule
    if (!r) return
    this.legacy.begin(cycle, wave, h)
    if (this.legacy.third || this.legacy.fourth) return
    const rand = (k: number) => roll(f.cfg.seed, f.sample, -1960, this.calls, k)
    this.calls++
    if (wave) this.rows.length = 0
    if (r.effect === 'debuff') {
      const pool = f.livingEnemies()
      if (!pool.length) return
      for (let k = 0; k < 10; k++) {
        const index = pool[Math.floor(rand(2 * k) * pool.length)],
          v = Math.floor(5 * rand(2 * k + 1))
        const instance = f.foes[index].instance
        const data = (this.rows[instance] ??= Array.from({ length: 5 }, () => ({
          stacks: 0,
          turn: new TurnCounter(),
        })))
        const s = data[v]
        s.stacks = Math.min(3, s.stacks + 1)
        s.turn.set(3)
      }
      h.note(
        '记忆紊流',
        '随机负面 10 次 · ' + pool.map((i) => i + 1 + ' 号 ' + this.status(i).join('、')).join(' / '),
      )
      const picks: number[] = []
      for (let i = 0; i < f.team.length; i++) {
        const path = f.team[i].c.path
        if (f.life.alive(i) && (path === '巡猎' || path === '毁灭')) picks.push(i)
      }
      if (picks.length) {
        const i = picks[Math.floor(rand(30) * picks.length)]
        h.advance(i)
        h.note('立即行动', f.team[i].c.name + ' · 记忆紊流')
      }
      return
    }
    if (!this.stacks) return
    if (sameRound) {
      h.note('跨波保留', '沿用第 ' + cycle + ' 轮 · ' + this.stacks + ' 层，下一次跨轮时结算')
      return
    }
    const n = this.stacks
    if (r.effect === 'energy') {
      h.note('记忆印记', '当前 ' + n + ' 层 · 全队每人恢复 ' + 10 * n + ' 点，保留溢出')
      for (let i = 0; i < 4; i++) if (f.life.alive(i)) h.energy(i, 10 * n)
      return
    }
    if (r.effect !== 'lastingVolley') this.stacks = 0
    const defaults = mocDefaults(r.season, r.floor)
    const fixed =
      r.effect === 'exoVolley' || r.effect === 'lastingVolley'
        ? (r.fixed ?? defaults.fixed ?? 0)
        : undefined
    if (fixed === 0) {
      h.note('固定伤害待核', n + ' 段 · 本层未提供每段固定值，跳过伤害')
      return
    }
    h.note('记忆紊流', n + ' 段 · 逐段从存活敌人中抽取')
    for (let k = 0; k < n; k++) {
      const pool = f.selectable()
      if (!pool.length) break
      h.focus(pool[Math.floor(rand(k) * pool.length)])
      h.strike(fixed ?? (mocDamageHP(f) * (r.pct ?? defaults.pct ?? 5)) / 100, k + 1, n)
    }
  }
}
