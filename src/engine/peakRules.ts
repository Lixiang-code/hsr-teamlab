import { peakResistances, peakRow } from './challengePeak'
import type { Stage } from './stageTypes'
import { kingRounds } from './challengeKing'
import type { EncounterState, Segment } from './encounter'
import { TurnCounter } from './turns'
import { roll } from './math'
type Foe = EncounterState['foes'][number]
type Peak = NonNullable<Stage['peak']>
const empty = () => ({
  chained: 2,
  cracks: 0,
  attacks: 0,
  kills: 0,
  nextSkill: false,
  first: true,
  aid: new TurnCounter(),
  exhausted: new TurnCounter(),
  joy: new TurnCounter(),
})
function enemy() {
  return {
    hits: 0,
    armor: 0,
    cracked: 0,
    shields: 0,
    angry: 0,
    provoked: 0,
    follow: 0,
    duration: new TurnCounter(),
  }
}
export function peakSpeed(peak: Peak, speeds: number[]) {
  const top = peak.tags.includes(52) ? 2 : peak.tags.includes(51) ? 1 : 0
  if (!top) return speeds.map(() => 0)
  const order = speeds.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v || a.i - b.i)
  return speeds.map((_, i) =>
    order.at(-1)?.i === i ? 15 : order.slice(0, top).some((q) => q.i === i) ? -20 : 0,
  )
}
/** 历期仲裁按关卡标签组合规则。敌方效果绑定出场实例，不传给同一槽位的候补。 */
export class PeakRules {
  private readonly row
  readonly choice: number
  readonly tags: Set<number>
  private readonly seen = new Map<string, number>()
  private readonly actors = Array.from({ length: 4 }, empty)
  private readonly targets = new Map<number, ReturnType<typeof enemy>>()
  elationSkill = false
  private current = -1
  private energyReady = true
  private sword = 10
  private ordinal = 0
  readonly exhaustion: number
  readonly openingLoss: number
  readonly hasAid: boolean
  memo = () => 0
  constructor(
    readonly peak: Peak,
    chosen?: string,
  ) {
    this.row = peakRow(peak)
    this.choice = chosen ? Number(chosen.slice(1)) : (this.row.choices[0] ?? 0)
    this.tags = new Set(peak.tags)
    this.exhaustion = this.has(40) ? 100 : this.has(38) ? 50 : 0
    this.openingLoss = this.has(94) ? 0.7 : this.has(93) ? 0.5 : 0
    this.hasAid = peak.role !== 'plight'
    if (this.exhaustion) for (const a of this.actors) a.exhausted.set(2)
  }
  has(k: number) {
    return this.tags.has(k)
  }
  summon(wave: number, id: string) {
    const pool = this.row.waves[wave - 1]?.units
    if (!pool) return
    const spec = Object.values(pool).find((u) => u.enemyId === id || u.autoId === id)
    if (!spec) return
    const mid = spec.autoId!,
      mask = this.row.masks?.[mid]
    const n = this.seen.get(mid) ?? 0
    this.seen.set(mid, n + 1)
    return {
      ...spec,
      ...(mask && (!mask.length || mask[n % mask.length]) ? { pollution: this.row.invasion } : {}),
    }
  }
  private state(x: Foe) {
    let s = this.targets.get(x.instance)
    if (!s) {
      s = enemy()
      this.targets.set(x.instance, s)
    }
    return s
  }
  protected(x: Foe) {
    return this.has(4) && x.target.rank === 'normal'
  }
  prepare(x: Foe) {
    x.gauge.locked = this.has(88) || this.protected(x)
    if (this.protected(x)) x.target.effectRes = (x.target.effectRes ?? 0) + 100
    if (this.choice === 61 && this.swarm(x))
      x.gauge.replaceNatural([...x.target.weaknesses, '火', '雷'])
  }
  private swarm(x: Foe) {
    return ['8025010', '8022030', '8022020'].includes(x.target.enemyId ?? '')
  }
  res(x: Foe, type: string) {
    const raw =
      peakResistances[x.target.autoId ?? '']?.[type] ??
      x.profile?.elemental[type as keyof typeof x.profile.elemental] ??
      0
    if (this.choice === 61 && this.swarm(x) && (type === '火' || type === '雷')) return raw - 60
    if (this.choice === 55 && ['5024010', '5022010'].includes(x.target.enemyId ?? '')) return raw - 20
    return raw
  }
  phase() {
    for (const q of this.targets.values()) q.hits = 0
  }
  private dampen() {
    return this.has(35) || this.has(63) ? 2 : this.has(36) || this.has(64) ? 3 : 0
  }
  private count(f: EncounterState) {
    return f.life.hp.filter((h) => h > 0).length + this.memo()
  }
  damage(f: EncounterState, value: number, kind: Segment, av: number) {
    const x = f.foe,
      s = this.state(x)
    if (this.protected(x)) return 0
    const crack = this.has(1) ? 2 : this.has(28) ? 3 : this.has(29) ? 4 : 0
    const scales = this.has(71) ? 2 : this.has(72) ? 3 : 0
    const outnumber = this.has(85) ? Math.max(0, 60 - 20 * Math.max(0, this.count(f) - 4)) : 0
    const reduce =
      15 * Math.max(0, crack - s.cracked) +
      scales * Math.max(0, 20 - s.hits) +
      s.armor * this.dampen() +
      outnumber
    value *= Math.max(0, 1 - reduce / 100)
    if (this.choice === 44 && f.boss.peakSideFoe()) value *= 1.3
    if (this.hasAid) value *= 1 + 0.5 * Math.max(0, kingRounds(av) - 1)
    if (kind === 'breakDamage') {
      if (this.has(88)) value *= 0.5
      if (this.choice === 54) value *= 1.3
      if (this.choice === 32) value *= 1 + 0.15 * Math.min(4, s.cracked)
    }
    if (s.shields && value > 0) {
      const n = Math.min(value, s.shields)
      value -= n
      s.shields -= n
    }
    return value
  }
  status(x: Foe) {
    const s = this.state(x)
    return [
      ...(this.has(71) || this.has(72) ? ['鳞甲 ×' + Math.max(0, 20 - s.hits)] : []),
      ...(s.armor ? [(this.has(63) || this.has(64) ? '破势' : '百炼') + ' ×' + s.armor] : []),
      ...(s.shields ? ['不屈护盾 ' + Math.round(s.shields)] : []),
      ...(s.angry ? ['激怒 ×' + s.angry] : []),
      ...(x.gauge.locked ? ['锁韧'] : []),
    ]
  }
  enterEnemy(x: Foe) {
    const s = this.state(x)
    s.provoked = s.angry = 0
    s.duration.enter()
    if (this.has(35) || this.has(36)) s.armor = 0
  }
  leaveEnemy(x: Foe) {
    const s = this.state(x)
    s.duration.leave()
    if (!s.duration.turns) s.follow = 0
  }
  angry(x: Foe) {
    return this.state(x).angry * (this.has(70) ? 0.5 : 0.3)
  }
  vulnerability(x: Foe) {
    return 15 * this.state(x).follow
  }
  broken(x: Foe, n = 1) {
    const s = this.state(x)
    s.cracked += n
    if (this.has(35) || this.has(36)) s.armor = 0
  }
  enter(i: number) {
    const a = this.actors[i]
    a.attacks = 0
    this.current = i
    a.aid.enter()
    a.exhausted.enter()
    a.joy.enter()
    if (this.energyReady && this.choice === 74) {
      this.energyReady = false
      return true
    }
    return false
  }
  leave(i: number) {
    const a = this.actors[i]
    a.aid.leave()
    a.exhausted.leave()
    a.joy.leave()
    this.current = -1
  }
  spend(n: number) {
    this.sword = Math.max(0, this.sword - n)
  }
  regen(i: number) {
    return i !== this.current && this.actors[i]?.exhausted.turns ? this.exhaustion : 0
  }
  assist(source: number, i: number) {
    if (source === i || !this.actors[i] || !this.actors[source]) return
    if (this.actors[i].cracks > 0) this.actors[i].cracks = this.actors[source].cracks = 0
    if (this.choice === 8) this.actors[i].aid.set(2)
  }
  mitigation(i: number) {
    return (this.actors[i]?.aid.turns ? 25 : 0) + (this.has(56) || this.has(57) ? 10 : 0)
  }
  received(f: EncounterState, i: number) {
    const a = this.actors[i]
    if (!a || !f.life.alive(i)) return 0
    const crack = this.has(17) ? 0.008 : this.has(18) ? 0.012 : this.has(19) ? 0.016 : 0
    if (crack) f.life.decay(i, ++a.cracks * f.life.max[i] * crack, false)
    if (!this.has(25) && !this.has(26)) return 0
    return roll(f.cfg.seed, f.sample, 74420, this.ordinal++, i) < 0.5 ? 5 : this.has(26) ? 20 : 10
  }
  shieldPenalty(f: EncounterState, i: number) {
    return f.life.shield[i] || f.life.collectiveShield
      ? this.has(78)
        ? 200
        : this.has(79)
          ? 400
          : 0
      : 0
  }
  bonus(f: EncounterState, i: number, action?: string) {
    const ch = this.choice,
      a = this.actors[i]
    let bonus =
      (this.has(57) ? -20 : this.has(56) ? -10 : 0) -
      (a?.chained ?? 0) * (this.has(41) ? 10 : this.has(42) ? 20 : this.has(46) ? 30 : 0)
    if (ch === 6 && this.count(f) !== 4) bonus += 60
    if (ch === 21 && ['basic', 'skill', 'ult'].includes(action ?? '')) bonus += 80
    if (ch === 34 || ch === 45 || ch === 50 || ch === 55) bonus += 40
    if (ch === 62) bonus += 30 + 3 * (a?.kills ?? 0)
    if (ch === 74 && (action === 'skill' || action === 'ult')) bonus += 40
    if (ch === 87) bonus += [0, 20, 25, 30, 50][Math.min(4, this.memo())]
    return bonus
  }
  cd(sprite = false) {
    return (
      (this.choice === 20 ? 50 : 0) -
      (this.has(47) ? this.sword * 15 : 0) -
      (sprite && this.has(90) ? 150 : 0)
    )
  }
  cdLoss(x: Foe) {
    return (
      2 * this.dampen() * this.state(x).armor +
      (this.has(2) ? 3 * Math.floor(100 * Math.max(0, 1 - x.hp / x.target.hp) + 1e-8) : 0)
    )
  }
  penetration(i: number, kind?: string, joySkill = this.elationSkill) {
    const a = this.actors[i],
      ch = this.choice
    return (
      (a?.aid.turns ? 20 : 0) +
      (a?.joy.turns ? 10 : 0) +
      (ch === 22 && kind === 'dot' ? 40 : 0) +
      (ch === 67 ? (kind === 'elation' ? 40 : 20) : 0) +
      (ch === 73 && kind === 'elation' ? (joySkill ? 40 : 20) : 0) +
      ((ch === 66 || ch === 83) && i === 0 && (kind === 'skill' || kind === 'ult') ? 50 : 0)
    )
  }
  ignore(i: number, kind?: string) {
    return this.choice === 7 && (kind === 'ult' || (kind === 'skill' && this.actors[i]?.nextSkill))
      ? 40
      : 0
  }
  kill(i: number) {
    if (this.actors[i]) this.actors[i].kills++
    return this.has(5) || this.has(12) || this.has(13) ? 10 : 0
  }
  // 不屈在每个目标本次第一次受击前授盾，不在同一次弹射的后续段补回护盾。
  beforeHit(x: Foe) {
    if (this.has(80)) this.state(x).shields = x.target.hp * 0.01
  }
  firstUltimate(i: number) {
    const a = this.actors[i]
    if (this.choice !== 95 || !a?.first) return 0
    a.first = false
    return 30
  }
  after(
    f: EncounterState,
    i: number,
    targets: number[],
    ult: boolean,
    skill: boolean,
    follow: boolean,
  ) {
    const a = this.actors[i]
    let lost = 0,
      lock = false
    if (ult) {
      a.chained = Math.max(0, a.chained - 1)
      if (this.has(69) || this.has(70))
        for (const x of f.foes)
          if (x.hp > 0) {
            const q = this.state(x)
            q.angry = Math.min(4, q.angry + 1)
          }
    }
    if (this.choice === 7) {
      if (skill) a.nextSkill = false
      if (ult && targets.length) a.nextSkill = true
    }
    if (targets.length && this.has(76) && ++a.attacks >= 6) {
      a.attacks = 0
      lock = true
    }
    for (const j of new Set(targets)) {
      const x = f.foes[j]
      if (!x) continue
      const s = this.state(x)
      s.hits++
      if (this.has(3) || this.has(10)) f.life.lose(i, f.life.max[i] * (this.has(10) ? 0.03 : 0.02))
      lost += this.has(5) ? 2 : this.has(12) ? 3 : this.has(13) ? 4 : 0
      if (x.hp <= 0) continue
      if (this.has(23) || this.has(24)) if (++s.provoked >= (this.has(24) ? 5 : 6)) x.gap = 0
      if ((this.has(35) || this.has(36)) && !x.gauge.broken) s.armor = Math.min(10, s.armor + 1)
      if (this.has(63) || this.has(64))
        s.armor = follow ? Math.max(0, s.armor - 5) : Math.min(10, s.armor + 1)
      if (follow && (this.choice === 49 || this.choice === 68)) {
        s.follow = Math.min(this.choice === 49 ? 4 : 3, s.follow + 1)
        s.duration.set(2)
      }
      if (this.choice === 34) (x.gauge.peakWeakness ??= new Set()).add(f.team[i].c.element)
    }
    return { lost, lock }
  }
  ahaEnd() {
    if (this.has(63) || this.has(64))
      for (const q of this.targets.values()) q.armor = Math.max(0, q.armor - 5)
    if (this.choice === 43) for (const a of this.actors) a.joy.set(2)
  }
}
