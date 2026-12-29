import type { EncounterState, Action } from './encounter'
import type { Unit } from './model'
import { waitLimit, type Tactic } from './tactic'
import { selectForTaunt } from './targets'

type Ready = { ults: number; turns: number; energy: number; gap: number }
export type Opportunity = {
  slot: number
  cast: number
  wave: number
  phase: number
  broken: boolean
  av: number
  near: number
  crowded: boolean
}

// 按分场机制指定的阵形找中心。普通场地使用存活站位，不能隔着不可攻击的敌人扩散。
function center(f: EncounterState, ids: number[]) {
  if (ids.length < 3) return
  const live = f.livingEnemies()
  return ids.find((j) => {
    const k = live.indexOf(j)
    return ids.includes(live[k - 1]) && ids.includes(live[k + 1])
  })
}

// 仅对榜单试探记录短摘要。没有分支的普通战斗不建立观察对象。
export class TacticTrace {
  ults: Opportunity[] = []
  channel = false
  multi = false
  phases = 1
  waves = 1
  firstBreak = Infinity
  changed = 0
  // 记实际到达过的机制门槛，用于给未通关候选安排复核顺序。
  links = 0
  observe(f: EncounterState, av: number) {
    this.multi ||= f.aliveCount > 1
    this.phases = Math.max(this.phases, f.bossPhase)
    this.waves = Math.max(this.waves, f.wave)
    if (f.foes[f.bossSlot]?.gauge.broken) this.firstBreak = Math.min(this.firstBreak, av)
    const a = f.boss.audience()
    if (a) {
      this.channel = true
      if (a.active) {
        this.links = Math.max(this.links, 10 * f.bossPhase + a.hits)
      }
    }
  }
  cast(i: number, av: number, f: EncounterState, states: Ready[], team: Unit[]) {
    this.observe(f, av)
    if (this.ults.length >= 32) return
    const near = states.findIndex((s, k) => k !== i && s.gap <= 2400 && f.life.alive(k))
    this.ults.push({
      slot: i,
      cast: states[i].ults + 1,
      av,
      wave: f.wave,
      phase: f.bossPhase,
      broken: !!f.foes[f.bossSlot]?.gauge.broken,
      near,
      crowded: states.some(
        (s, k) => i !== k && team[k].cap > 0 && s.energy >= team[k].cap && f.life.alive(k),
      ),
    })
  }
}

export class TacticBattle {
  private since = new Map<number, { av: number; turn: number }>()
  constructor(
    private t: Tactic,
    private f: EncounterState,
    private trace?: TacticTrace,
  ) {}
  private reached() {
    switch (this.t.window) {
      case 'channel':
        return this.f.bossPhase >= this.t.at && this.f.boss.audience()?.active
      case 'wave':
        return this.f.wave >= this.t.at
      case 'phase':
        return this.f.bossPhase >= this.t.at
      case 'break':
        return this.f.foes[this.f.bossSlot]?.gauge.broken
      default:
        return false
    }
  }
  order(order: number[], states: Ready[]) {
    const [a, b] = this.t.hold
    if (
      !b ||
      states[a.slot].ults + 1 !== a.cast ||
      states[b.slot].ults + 1 !== b.cast ||
      !this.reached()
    )
      return order
    for (const h of [a, b]) {
      if (!this.f.life.alive(h.slot) || states[h.slot].energy < this.f.team[h.slot].cap) return order
    }
    const first = order.indexOf(a.slot),
      last = order.indexOf(b.slot)
    if (first <= last || last < 0) return order
    if (this.trace) this.trace.changed++
    const out = order.slice()
    out[first] = b.slot
    out[last] = a.slot
    return out
  }
  hold(i: number, states: Ready[], av: number) {
    const t = this.t
    if (!t.hold.some((h) => h.slot === i && h.cast === states[i].ults + 1)) return false
    const target = t.at - 1
    let entry = this.since.get(i)
    if (!entry) {
      entry = { av, turn: states[target]?.turns ?? 0 }
      this.since.set(i, entry)
    }
    if (av - entry.av >= waitLimit(t) || this.reached()) return false
    if (t.window === 'acted' && (!this.f.life.alive(target) || states[target].turns > entry.turn))
      return false
    if (
      t.window === 'ready' &&
      states.some((s, k) => k !== i && this.f.team[k].cap > 0 && s.energy >= this.f.team[k].cap)
    )
      return false
    if (this.trace) this.trace.changed++
    return true
  }
  target(i: number, action: Action, original: number) {
    const f = this.f,
      u = f.team[i]
    if (action === 'follow') return original
    if (action !== 'basic' && !u.p[action] && !u.p[action === 'ult' ? 'ultHp' : 'skillHp'])
      return original
    if (
      this.t.aim === 'auto' ||
      !selectForTaunt(u.id, action) ||
      (f.target.priority ?? 'auto') !== 'auto'
    )
      return original
    const ids = f.selectable()
    if (ids.length < 2 || !ids.includes(original)) return original
    const aimed =
      this.t.aim === 'center'
        ? center(f, ids)
        : this.t.aim === 'focus'
          ? ids.includes(f.bossSlot)
            ? f.bossSlot
            : undefined
          : ids.reduce((a, b) => (f.foes[a].hp <= f.foes[b].hp ? a : b))
    if (aimed === undefined || aimed === original) return original
    if (this.trace) this.trace.changed++
    return aimed
  }
}
