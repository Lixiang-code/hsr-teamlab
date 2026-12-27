import type { EncounterState } from './encounter'
import type { Hooks } from './bossField'
import { BossBrain } from './bossActions'
import { area2, single2 } from './enemyActions2'
import { EPS, roll } from './math'

type Body = EncounterState['foes'][number]
export const beastParts = new Set(['2032040', '2032050', '2032060'])
const packPeriod = 100
const moonPeriod = 100
const stats = (x: Body) => (x.brain instanceof BossBrain ? x.brain.second : undefined)

/** 狼群和飞霄的额外行动使用独立时间，不增加单位的自然回合数。 */
export class EnemyTimers {
  private howls = new Map<number, number>()
  private attacks = new Map<number, number[]>()
  private draws = 0
  private moon = Infinity
  constructor(private f: EncounterState) {}
  reset() {
    this.attacks.clear()
    this.howls.clear()
    this.moon = Infinity
    this.draws = 0
  }
  remove(instance: number) {
    this.attacks.delete(instance)
    this.howls.delete(instance)
  }
  get raging() {
    return Number.isFinite(this.moon)
  }
  beginMoon() {
    this.moon = moonPeriod
    for (const [id, left] of this.howls) {
      const actor = this.f.foes.find((x) => x.instance === id)
      const delay = this.f.cfg.encounter?.moc ? undefined : actor?.target.wolfTiming?.delay
      this.howls.set(id, left + (delay ?? packPeriod * 0.15))
    }
  }
  private parts(x: Body) {
    return this.f.foes.filter(
      (t) => t.hp > 0 && t.owner === x.instance && beastParts.has(t.target.enemyId ?? ''),
    )
  }
  private bind(t: Body) {
    const s = stats(t)
    if (!s) return
    s.resonating = true
    t.gauge.value = Math.min(t.gauge.max, t.gauge.value + t.gauge.max * 0.5)
  }
  prepare(x: Body, all: boolean) {
    const b = x.brain as BossBrain
    const slot = this.parts(x)
    if (all) {
      for (const t of slot) this.bind(t)
      return
    }
    // 两次额外行动分布在下一个自然回合之前，尚无可靠的固定行动值表。
    const dt = 10000 / Math.max(1, x.rate || x.target.spd || 120) / 3
    const timing = this.f.cfg.encounter?.moc ? undefined : x.target.shadowTiming
    if (timing) {
      const pending = this.attacks.get(x.instance) ?? []
      pending.push(timing.first, timing.first + timing.interval)
      this.attacks.set(
        x.instance,
        pending.sort((a, b) => a - b),
      )
    } else this.attacks.set(x.instance, [dt, dt * 2])
    if (b.phase === 2) {
      const head = slot.find((t) => t.target.enemyId === '2032040')
      if (head) this.bind(head)
    } else if (b.phase === 3) {
      for (let n = 0; n < 2 && slot.length; n++) {
        const pos = Math.floor(
          roll(this.f.cfg.seed, this.f.sample, 2035010, x.instance, ++this.draws) * slot.length,
        )
        this.bind(slot.splice(pos, 1)[0])
      }
    }
  }
  cancel(x: Body) {
    this.attacks.delete(x.instance)
    if (x.target.enemyId === '2035010') this.discharge(x)
  }
  discharge(x: Body) {
    for (const t of this.parts(x)) {
      const s = stats(t)
      if (s) s.resonating = false
    }
  }
  get time() {
    let next = Infinity,
      livingWolf = false
    for (const x of this.f.foes) {
      if (x.hp <= 0) continue
      const id = x.target.enemyId
      if (id === '2034010') {
        if (!this.howls.has(x.instance)) {
          const first = this.f.cfg.encounter?.moc ? undefined : x.target.wolfTiming?.first
          this.howls.set(x.instance, first ?? packPeriod)
        }
        next = Math.min(next, this.howls.get(x.instance)!)
      }
      if (id === '2035010' && !x.gauge.broken)
        next = Math.min(next, this.attacks.get(x.instance)?.[0] ?? Infinity)
      if (stats(x)?.moon) livingWolf = true
    }
    if (!livingWolf) this.moon = Infinity
    return Math.min(next, this.moon)
  }
  step(delta: number) {
    if (this.raging) this.moon = Math.max(0, this.moon - delta)
    for (const [id, left] of this.howls) this.howls.set(id, Math.max(0, left - delta))
    for (const times of this.attacks.values())
      for (let n = 0; n < times.length; n++) times[n] = Math.max(0, times[n] - delta)
  }
  fire(h: Hooks) {
    if (this.moon <= EPS) {
      this.moon = Infinity
      for (const x of this.f.foes) {
        const s = stats(x)
        if (s) {
          s.moon = 0
          s.rage = 0
          s.enraged = 0
        }
      }
      return '月狂倒计时 · 狼群退出月狂'
    }
    for (const j of this.f.livingEnemies()) {
      const x = this.f.foes[j]
      if ((this.howls.get(x.instance) ?? Infinity) <= EPS) {
        const interval = this.f.cfg.encounter?.moc ? undefined : x.target.wolfTiming?.interval
        this.howls.set(x.instance, interval ?? packPeriod)
        let summoned = 0
        for (let n = 0; n < (x.brain as BossBrain).phase && this.f.aliveCount < 5; n++) {
          const code =
            roll(this.f.cfg.seed, this.f.sample, 2034010, x.instance, ++this.draws) < 0.5
              ? '2032010'
              : '2032020'
          const k = h.bossSpawn?.(code, j)
          if (k == null || k < 0) break
          summoned++
        }
        return '召集狼群 · 召唤 ' + summoned + ' 名狼卒'
      }
      const times = this.attacks.get(x.instance)
      if (!times?.length || times[0] > EPS) continue
      times.shift()
      if (!times.length) this.attacks.delete(x.instance)
      if (x.gauge.broken) continue
      const part = this.parts(x).find((t) => stats(t)?.resonating && !t.gauge.broken)
      if (!part) {
        this.f.boss.queue(j, single2('寸飚', '风', 3.6, 10))
        return '束身天除 · 寸飚'
      }
      stats(part)!.resonating = false
      const code = part.target.enemyId
      const effect =
        code === '2032040'
          ? { type: 'wrath' as const, chance: 100, turns: 1, value: 0 }
          : code === '2032060'
            ? { type: 'weaken' as const, chance: 100, turns: 2, value: 20 }
            : undefined
      this.f.boss.queue(
        j,
        area2('心兽合击', '风', code === '2032050' ? 4.8 : 3.6, undefined, {
          effect,
          note: '合击倍率按对应强化部件近似',
        }),
      )
      return '束身天除 · ' + part.profile?.name + '共鸣'
    }
    return '独立行动取消'
  }
}
