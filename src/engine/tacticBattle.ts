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
  const live = f.enemyPositions()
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
  private firstReady?: number
  private trailTurn?: number
  private waitSince?: number
  private saveSince?: number
  private savedTurn?: number
  private nextShowSince?: number
  private finishSince?: number
  private trailFinish?: { av: number; turn: number }
  private sawFeastShow = false
  private sawThirdShow = false
  private trailUltAtEntry?: number
  private thirdBurst?: { turn: number; ults: number; av: number }
  private aidWindow = false
  private magicAfterTrail?: number
  private secondShow = false
  private closingBurst?: {
    foxTurn: number
    foxUlts: number
    starTurn: number
    av: number
    aidUsed: boolean
  }
  private pearlWait?: { av: number; turn: number }
  constructor(
    private t: Tactic,
    private f: EncounterState,
    private trace?: TacticTrace,
  ) {
    if (f.king) f.king.firstShots = t.firstShots
  }
  naturalShowSettled(states: Ready[], av: number) {
    if (this.f.king?.beforeFeast) this.sawFeastShow = true
    if (this.f.bossPhase !== 3) return
    if (this.sawThirdShow) {
      if (!this.secondShow && this.t.relay?.thirdRelay && this.t.firstUlt) {
        const fox = states[this.t.firstUlt.slot]
        this.closingBurst = {
          foxTurn: fox.turns,
          foxUlts: fox.ults,
          starTurn: states[this.t.team.indexOf('1511')].turns,
          av,
          aidUsed: false,
        }
      }
      this.secondShow = true
      return
    }
    this.sawThirdShow = true
    if (this.t.relay?.thirdRelay && this.t.firstUlt) {
      const fox = states[this.t.firstUlt.slot]
      this.thirdBurst = { turn: fox.turns, ults: fox.ults, av }
      this.aidWindow = true
      this.magicAfterTrail = states[this.t.team.indexOf('8009')].turns + 2
    }
  }
  takeAidWindow(states: Ready[]) {
    if (this.aidWindow) {
      this.aidWindow = false
      return true
    }
    if (this.magicAfterTrail == null || !this.f.king) return false
    const trail = this.t.team.indexOf('8009')
    this.f.king.holdMagic =
      !this.secondShow && this.f.life.alive(trail) && states[trail].turns < this.magicAfterTrail
    if (this.f.king.holdMagic) return false
    this.magicAfterTrail = undefined
    return true
  }
  // 第二次自然时刻后，等欢愉主与星神的联动都结算，再检查支援是否已满。
  aidAfterUlt(i: number) {
    if (!this.closingBurst || this.closingBurst.aidUsed || this.t.team[i] !== '8009') return false
    this.closingBurst.aidUsed = true
    return true
  }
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
    if (this.t.relay && this.t.firstUlt && states[this.t.firstUlt.slot].ults < 2) {
      // 星神还没升格时也按此顺序检查，同一个窗口内每次开大都会重新结算能量。
      const ids = ['1511', '8009', '1503', '1505']
      return order.slice().sort((a, b) => ids.indexOf(this.t.team[a]) - ids.indexOf(this.t.team[b]))
    }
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
  hold(i: number, states: Ready[], av: number, beforeAction = -1) {
    const t = this.t
    if (
      t.relay?.thirdRelay &&
      this.sawThirdShow &&
      !this.secondShow &&
      this.thirdBurst &&
      t.firstUlt &&
      this.f.life.alive(t.firstUlt.slot)
    ) {
      if (t.team[i] === '8009') return true
      if (
        i === t.firstUlt.slot &&
        this.magicAfterTrail != null &&
        states[i].ults >= this.thirdBurst.ults + 2
      )
        return true
    }
    if (this.closingBurst && t.firstUlt && av - this.closingBurst.av < 45) {
      const { foxTurn, foxUlts, starTurn } = this.closingBurst
      const star = t.team.indexOf('1511')
      if (t.team[i] === '8009' && this.f.life.alive(star) && states[star].turns === starTurn)
        return true
      if (i === t.firstUlt.slot && states[i].turns === foxTurn && states[i].ults > foxUlts) return true
    }
    if (this.thirdBurst && t.firstUlt) {
      const fox = t.firstUlt.slot
      const first = this.thirdBurst
      if (this.f.life.alive(fox) && states[fox].turns === first.turn && av - first.av < 45) {
        if (i === fox) return states[i].ults > first.ults
        if (t.team[i] === '1511') return beforeAction !== fox
      }
    }
    if (t.relay?.thirdRelay && this.f.bossPhase === 3 && !this.sawThirdShow) {
      const trail = t.team.indexOf('8009')
      this.trailUltAtEntry ??= states[trail].ults
      if (i === t.firstUlt?.slot && this.f.life.alive(trail))
        return states[trail].ults === this.trailUltAtEntry
    }
    if (
      t.relay?.finishOnTrail &&
      i === t.firstUlt?.slot &&
      states[i].ults === 5 &&
      this.f.king &&
      this.f.bossPhase === 2 &&
      !this.f.king.beforeFeast
    ) {
      // 出手前的插大窗口只在该队员进入自然回合时打开。
      const j = t.team.indexOf('8009')
      this.trailFinish ??= { av, turn: states[j].turns }
      return (
        beforeAction !== j &&
        this.f.life.alive(j) &&
        states[j].turns === this.trailFinish.turn &&
        av - this.trailFinish.av < 45
      )
    }
    if (t.relay?.controlFeast && this.f.king?.beforeFeast) {
      const boss = this.f.foes[this.f.bossSlot]
      if (t.relay.afterAction && i === t.firstUlt?.slot && states[i].ults === 4 && !this.sawFeastShow) {
        this.nextShowSince ??= av
        if (av - this.nextShowSince < 75) return true
      }
      if (t.relay.afterAction && i === t.firstUlt?.slot && states[i].ults === 5 && this.sawFeastShow) {
        // 升格回能可能让绯英连开两次。控伤手法将第二次留给饕噬后的血条。
        this.finishSince ??= av
        if (av - this.finishSince < 45) return true
      }
      if (t.team[i] === '1503' && states[i].ults === 2) {
        const j = t.team.indexOf('8009')
        this.pearlWait ??= { av, turn: states[j].turns }
        return (
          this.f.life.alive(j) && states[j].turns === this.pearlWait.turn && av - this.pearlWait.av < 45
        )
      }
      if (
        t.team[i] === '1511' ||
        (t.team[i] === '1505' && this.f.king.controlFinish(boss.hp, boss.target.hp))
      )
        return true
    }
    if (t.firstUlt?.slot === i && !states[i].ults) {
      this.firstReady ??= av
      const j = t.firstUlt.turnOf
      const wait = beforeAction !== j && this.f.life.alive(j) && av - this.firstReady < 45
      if (wait && this.trace) this.trace.changed++
      return wait
    }
    if (t.relay && t.firstUlt?.slot === i && states[t.at - 1].ults > 0) {
      const trail = t.team.indexOf('8009')
      if (states[i].ults === 1) this.trailTurn = states[trail].turns
      if (
        states[i].ults === 2 &&
        t.relay.waitForSkill &&
        this.trailTurn === states[trail].turns &&
        this.f.life.alive(trail)
      ) {
        this.waitSince ??= av
        return av - this.waitSince < 45
      }
      if (states[i].ults === 3 && t.relay.saveNext) {
        this.saveSince ??= av
        this.savedTurn ??= states[i].turns
        // 额外回合不增加 turns。自然行动后先清追击队列，再回到开大窗口。
        const waiting = t.relay.afterAction ? states[i].turns === this.savedTurn : beforeAction !== i
        return waiting && av - this.saveSince < 45
      }
    }
    if (!t.hold.some((h) => h.slot === i && h.cast === states[i].ults + 1)) return false
    const target = t.at - 1
    let entry = this.since.get(i)
    if (!entry) {
      entry = { av, turn: states[target]?.turns ?? 0 }
      this.since.set(i, entry)
    }
    if (av - entry.av >= waitLimit(t) || this.reached()) return false
    if (t.window === 'afterUlt' && (states[target].ults > 0 || !this.f.life.alive(target))) return false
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
