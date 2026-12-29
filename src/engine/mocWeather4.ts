import type { EncounterState, Action } from './encounter'
import type { LegacyHooks } from './legacyTurbulence'
import { TurnCounter } from './turns'
import { roll } from './math'
import { outlook } from './optimistic'
import { mocDamageHP, mocDefaults } from './moc'

type Rules = NonNullable<NonNullable<EncounterState['cfg']['encounter']>['moc']>

// 紊流的充能和队伍持有的笑点相互独立。只在轮次边界清空前者。
export class MocWeather4 {
  stacks = 0
  private round = -1
  private hooks?: LegacyHooks
  private gains = 0
  private boosts = [new TurnCounter(), new TurnCounter(), new TurnCounter(), new TurnCounter()]
  constructor(
    private f: EncounterState,
    private rule: Rules,
  ) {}
  get maxStacks() {
    switch (this.rule.effect) {
      case 'pointSurge':
        return 50
      case 'hitSurge':
      case 'ultimateRain':
        return 20
      default:
        return 15
    }
  }
  private add(n: number) {
    const prev = this.stacks
    this.stacks = Math.min(this.maxStacks, prev + n)
    return this.stacks - prev
  }
  punchline(n: number) {
    if (n <= 0 || this.rule.effect !== 'pointSurge') return 0
    return this.add(n)
  }
  private give(n: number) {
    // 开战先攻有机会早于首个轮初结算。此时先记账，等首个轮初挂接接口再发放。
    if (this.hooks) this.hooks.punchline?.(n)
    else this.gains += n
  }
  register(a: Action, hit: boolean, isFua: boolean, isMemo: boolean, ult: boolean) {
    const e = this.rule.effect
    if (e === 'hitSurge' && hit) {
      this.give(1)
      return this.add(1)
    }
    if (e === 'ahaEncore' && ult) this.give(5)
    if (e === 'ultimateRain' && ult) return this.add(2)
    if (e === 'pursuitRain' && !isMemo && (ult || isFua)) return this.add(1)
    if (e === 'basicRain' && !isMemo && a === 'basic') return this.add(1)
    return 0
  }
  critBonus(a: Action) {
    return this.rule.effect === 'ultimateRain' && a === 'ult' ? 50 : 0
  }
  attackBonus(i: number, a: Action, isFua: boolean) {
    const e = this.rule.effect
    if (e === 'pursuitRain' && (a === 'ult' || isFua)) return 50
    if (e === 'basicRain' && a === 'basic') return 50
    return e === 'pathEncore' && this.boosts[i]?.turns ? 80 : 0
  }
  enter(i: number) {
    this.boosts[i]?.enter()
  }
  leave(i: number) {
    this.boosts[i]?.leave()
  }
  private release(cycle: number, h: LegacyHooks) {
    const n = this.stacks
    this.stacks = 0
    const f = this.f,
      e = this.rule.effect
    const pct = this.rule.pct ?? mocDefaults(this.rule.season, this.rule.floor).pct ?? 0
    if (!n || !pct) return
    const back = f.index
    if (e === 'pointSurge' || e === 'hitSurge') {
      h.note(
        '记忆紊流',
        n + ' 点充能，按生命上限的 ' + Number((n * pct).toFixed(4)) + '% 对每名目标结算一次',
      )
      const targets = f.selectable().map((j) => ({ j, instance: f.foes[j].instance }))
      for (const { j, instance } of targets) {
        if (f.foes[j]?.instance !== instance || !f.foes[j].hp || f.done) continue
        h.focus(j)
        h.strike((mocDamageHP(f) * pct * n) / 100, 1, 1)
      }
    } else {
      h.note('记忆紊流', n + ' 段，按当前可选目标重新抽取')
      for (let k = 0; k < n; k++) {
        const pool = f.selectable()
        if (!pool.length || f.done) break
        const focus = k === 0 && outlook(f.cfg)?.stage.includes('focusFirstRain')
        h.focus(
          focus
            ? pool.reduce((a, b) => (f.foes[a].hp >= f.foes[b].hp ? a : b))
            : pool[Math.floor(roll(f.cfg.seed, f.sample, -24001, cycle, k) * pool.length)],
        )
        h.strike((mocDamageHP(f) * pct) / 100, k + 1, n)
      }
    }
    h.focus(back)
  }
  begin(cycle: number, wave: boolean, h: LegacyHooks) {
    const prev = this.round
    const newRound = prev !== cycle
    this.round = cycle
    this.hooks = h
    if (this.gains) {
      this.give(this.gains)
      this.gains = 0
    }
    if (newRound && prev >= 0 && this.stacks) this.release(cycle, h)
    else if (wave && !newRound && this.stacks)
      h.note('跨波保留', this.stacks + ' 点紊流充能将在下一轮开始时结算')
    const e = this.rule.effect
    if (e === 'pointSurge' && (wave || newRound)) {
      this.give(5)
      this.add(5)
      h.note('记忆紊流', '获得 5 个笑点，当前充能 ' + this.stacks + ' / 50')
    }
    if (!newRound) return
    if (e === 'vortex' || e === 'ahaEncore') {
      h.note('记忆紊流', '阿哈额外回合，固定计入 20 个笑点，不消耗已攒笑点')
      h.extraAha?.(20, e === 'vortex')
    }
    if (e === 'pathEncore') {
      const f = this.f
      const list = f.team.flatMap((u, i) =>
        f.life.alive(i) && !f.life.hooks.absent?.(i) && (u.c.path === '巡猎' || u.c.path === '智识')
          ? [i]
          : [],
      )
      if (list.length) {
        const i = list[Math.floor(roll(f.cfg.seed, f.sample, -24002, cycle, 0) * list.length)]
        this.boosts[i].set(1)
        h.advance(i)
        h.note('记忆紊流', f.team[i].c.name + ' 立即行动，增伤 80%，持续一回合')
      }
    }
  }
}
