import { peakAidBase } from './enemyPeakAid'
import { BossBrain, type BossMove } from './bossActions'
import { asConductor, asConductorOpening, asRangerRules } from './challengeAS'
import type { Hooks } from './bossField'
import type { Action, Frame, Segment, EncounterState } from './encounter'
import { FourWeekly } from './enemyWeekly4'
import { Pollution } from './enemyPollution'
import {
  live,
  pom,
  art,
  lotus,
  eye,
  mask,
  moon,
  dawn,
  spiral,
  rock,
  type FourthBrain,
} from './enemyActions4'
import { prep2 as prep, area2 as all, single2 as one } from './enemyActions2'
import { shift } from './math'
import { TurnCounter } from './turns'
import { kingStage } from './challengeKing'

export type Foe4 = EncounterState['foes'][number]
export const brain4 = (x?: Foe4) => (x?.brain instanceof BossBrain ? x.brain.fourth : undefined)
export const phase4 = (x: Foe4) => (x.brain instanceof BossBrain ? x.brain.phase : 1)
export const zeros4 = () => [0, 0, 0, 0]
const id4 = (x: Foe4) => x.target.enemyId ?? ''
const painter = '5013030',
  bird = '5023020',
  sprout = '5032010',
  tower = '8033020',
  book = '5012031',
  helper = '5014011'
const sub = new Set([book, helper]),
  books = new Set([book, '5012030'])
const attacks = new Set<Segment>(['direct', 'follow', 'breakDamage'])
const timers = () => Array.from({ length: 4 }, () => new TurnCounter())
export const assumed4 = {
  stream: 100,
  sweeper: 100,
  germs: 100,
  disorder: 100,
  curtain: 100,
  guest: 100,
  show: 100,
  knockdown: 100,
  feast: 100,
}
export class FourthField {
  actor = -1
  private readonly shadowStream: boolean
  private isGuest(id: string) {
    return sub.has(id) || (this.shadowStream && id === '5013010')
  }
  private audienceCap() {
    return this.shadowStream && this.f.bossPhase > 1 ? 5 : 4
  }
  private food = new Pollution()
  readonly week: FourWeekly
  readonly king: ReturnType<typeof kingStage>
  private clocks = new Map<string, { id: number; at: number; label: string }>()
  private debuffs?: Hooks['afflictions']
  private energy = 0
  private earnings = 0
  private elated = new Set<number>()
  private flags = ['', '', '', '']
  private endurance = timers()
  private scorch = zeros4()
  private bliss = zeros4()
  private puppet = zeros4()
  private happiness = zeros4()
  private happinessTurns = timers()
  private clarity = timers()
  private poison = timers()
  private paralyzed = zeros4()
  private training = zeros4()
  private hunger = zeros4()
  private rot = zeros4()
  private aging = zeros4()
  private illusion = zeros4()
  private stolen = timers()
  private reward = zeros4()
  private cheer = timers()
  private spray = new Map<number, TurnCounter[]>()
  private cfg(x: Foe4) {
    return this.f.cfg.encounter?.moc ? undefined : x.target.support4
  }
  private conductor(x: Foe4) {
    return id4(x) === pom && asConductor(this.f.cfg.encounter?.challenge ?? '')
  }
  private forcefield(x: Foe4) {
    const s = brain4(x)
    if (!s?.active || x.hp <= 0 || x.retired || !dawn[s.id]) return undefined
    return asRangerRules(this.f.cfg.encounter?.challenge ?? '', s.id)
  }
  immuneElement(type: string) {
    const x = this.f.foe
    if (this.forcefield(x)?.element === type) return true
    return (
      this.conductor(x) &&
      this.f.foes.some((ally) => ally.owner === x.instance && this.forcefield(ally)?.element === type)
    )
  }
  private heroTimers = [
    this.endurance,
    this.happinessTurns,
    this.clarity,
    this.poison,
    this.stolen,
    this.cheer,
  ]
  constructor(readonly f: EncounterState) {
    this.shadowStream = f.asId === 'as-3023-4-3'
    this.king = kingStage(f.cfg.encounter?.challenge)
    this.week = new FourWeekly(this)
  }
  // 吞神子嗣已返还的攻击增益属于角色，换波只保留未过期的角色计时。
  inheritRewards(old: FourthField) {
    this.stolen.splice(0, this.stolen.length, ...old.stolen)
    this.reward = old.reward.slice()
  }
  private seenRoster = -1
  private canGuard = false
  private canCharge = false
  private refreshSources() {
    if (this.seenRoster === this.f.rosterVersion) return
    this.seenRoster = this.f.rosterVersion
    this.canGuard = this.f.foes.some((x) => id4(x) === '5012020')
    this.canCharge = this.f.foes.some((x) => id4(x) === tower)
  }
  find(id: string) {
    // 多段技能频繁查询光环。先检查模板，再读实时共享血量，不能跨死亡或召唤缓存名单。
    const foes = this.f.foes
    for (let i = 0; i < foes.length; i++) {
      const x = foes[i]
      if (id4(x) === id && x.hp > 0) return x
    }
    return undefined
  }
  get(id: string) {
    return brain4(this.find(id))
  }
  allies(x: Foe4, id?: string) {
    return this.f.foes.flatMap((a, j) =>
      a.hp > 0 && a.owner === x.instance && (!id || id4(a) === id) ? [j] : [],
    )
  }
  heroes() {
    return this.f.team.flatMap((_, i) =>
      this.f.life.alive(i) && !this.f.life.hooks.absent?.(i) ? [i] : [],
    )
  }
  choose(s: FourthBrain, group: number[], salt: number) {
    return group[Math.floor(s.random(salt) * group.length)] ?? -1
  }
  select(s: FourthBrain, n: number) {
    const available = this.heroes(),
      result: number[] = []
    while (result.length < n && available.length)
      result.push(this.f.life.drawVictim(available, s.random(31 + result.length), true))
    return result
  }
  spawn(x: Foe4, id: string, h: Hooks) {
    const j = this.f.foes.indexOf(x)
    if (j < 0) return -1
    return h.bossSpawn?.(id, j) ?? -1
  }
  timer(x: Foe4, label: string, at: number) {
    this.clocks.set(x.instance + ':' + label, { id: x.instance, label, at })
  }
  advanceTimer(x: Foe4, label: string, av: number) {
    const clock = this.clocks.get(x.instance + ':' + label)
    if (clock) clock.at = Math.max(0, clock.at - av)
  }
  timerLeft(x: Foe4, label: string) {
    return this.clocks.get(x.instance + ':' + label)?.at
  }
  cancel(x: Foe4, label: string) {
    this.clocks.delete(x.instance + ':' + label)
  }
  get time() {
    let best = Infinity
    for (const [key, c] of this.clocks) {
      if (!this.f.foes.some((x) => x.hp > 0 && x.instance === c.id)) {
        this.clocks.delete(key)
        continue
      }
      if (c.label === '超银河欢愉魔术秀' && this.f.king?.holdMagic) continue
      best = Math.min(best, c.at)
    }
    return best
  }
  step(dt: number) {
    for (const c of this.clocks.values()) c.at = Math.max(0, c.at - dt)
  }
  fire(h: Hooks) {
    for (const [key, c] of this.clocks) {
      if (c.at > 1e-6 || (c.label === '超银河欢愉魔术秀' && this.f.king?.holdMagic)) continue
      this.clocks.delete(key)
      const j = this.f.foes.findIndex((x) => x.hp > 0 && x.instance === c.id),
        x = this.f.foes[j],
        s = brain4(x)
      if (!s) continue
      if (c.label === '连麦倒计时') {
        if (s.active) {
          const watch = s.watch
          this.finishStream(x, s, h, false)
          if (phase4(x) === 1) {
            if (this.f.life.alive(watch))
              this.f.boss.queue(
                j,
                one('开始控评！', '量子', 6, 10, {
                  target: watch,
                  effect: { type: 'entangle', chance: 100, turns: 1, value: 0.5 },
                }),
              )
          } else
            this.f.boss.queue(
              j,
              all('弹幕满载！', '量子', 12 * s.stored, 10, this.shadowStream ? { hits: 4 } : {}),
            )
        }
      } else if (c.label === '维护会场秩序') {
        for (let k = 0; k < 2; k++) this.spawn(x, '5012120', h)
        this.timer(x, c.label, this.sweeperInterval(x))
        if (!s.active) this.timer(x, '合金保姆·普攻', this.nannyInterval(x, true))
        s.active = true
        this.sweep(h)
      } else if (c.label === '合金保姆·普攻') {
        if (this.f.peak) {
          this.nannyHit(x, s, h, false)
          this.gain(5, h)
          h.note(c.label, '获得 5 笑点')
          this.sweep(h)
        } else {
          const n = this.cfg(x)?.basic ?? 0
          if (n) h.collateral(j, n, '合金保姆·普攻')
          h.note(c.label, n ? '校准伤害 ' + n : '未填普攻伤害')
        }
        if (x.hp > 0) this.timer(x, c.label, this.nannyInterval(x, false))
      } else if (c.label === '破胞分生') {
        for (let k = 0; k < 2; k++) this.spawn(x, sprout, h)
        this.timer(x, c.label, assumed4.germs)
      } else if (c.label === '稳态失衡') {
        if (x.shield.value > 0) {
          const rate = this.f.peak?.choice === 84 ? 0.3 : 0.2
          x.shield.value = Math.max(0, x.shield.value - s.stacks * x.target.hp * rate)
          s.stacks = 0
          if (x.shield.value > 0) this.timer(x, c.label, assumed4.disorder)
          else this.breakEye(x, s, h)
        }
      } else if (c.label.startsWith('幻身归还')) {
        const actor = Number(c.label.slice(-1))
        this.release(x, actor, h)
      } else if (c.label.startsWith('幻身攻击')) {
        const actor = Number(c.label.slice(-1))
        if (!this.illusion[actor]) continue
        const k = this.allies(x, sprout)[0],
          cfg = this.cfg(x)
        // 胚芽通常两次幻身普攻可击倒；本体只计入玩家填写的校准伤害。
        const n = k != null ? this.f.foes[k].target.hp * 0.5 : (cfg?.damage ?? 0)
        if (n) h.collateral(k ?? j, n, '幻身 · ' + this.f.team[actor].c.name)
        h.note(
          '幻身出手',
          this.f.team[actor].c.name + (k != null ? ' 攻击胚芽' : ' 攻击本体') + ' · ' + n,
        )
        if (x.hp > 0 && this.illusion[actor]) this.timer(x, c.label, Math.max(1, cfg?.interval ?? 100))
      } else this.week.fire(c.label, x, s, h)
      return c.label
    }
    return '独立计时结束'
  }
  begin() {
    this.food.begin()
    this.elated.clear()
  }
  punch(n: number) {
    this.energy = Math.max(0, this.energy + n)
    if (n > 0 && this.get(pom)?.active) this.earnings += n
    this.week.punch(n)
    for (const x of this.f.foes) {
      const s = brain4(x)
      if (s && books.has(s.id) && this.energy >= (s.id === book ? 10 : 20)) s.active = false
    }
  }
  read(h: Hooks) {
    return h.punchTotal?.() ?? this.energy
  }
  syncKing(h: Hooks) {
    this.week.syncKing(h)
  }
  kingShatter() {
    if (!this.king) return
    const x = this.f.foe
    const s = brain4(x)
    if (s?.id === moon && phase4(x) === 3 && s.charged) {
      s.charged = false
      s.kingPhaseThreeStep = 4
    }
  }
  gain(n: number, h: Hooks) {
    if (h.punch) h.punch(n)
    else this.punch(n)
  }
  // 501402008 的 P2、P5、P6 分别为首次进度、维护时钟与我方保姆相对列车长的速度。
  private sweeperInterval(x: Foe4) {
    return this.f.peak ? 10000 / (0.6 * (x.target.spd ?? this.f.cfg.enemySpd)) : assumed4.sweeper
  }
  private nannyInterval(x: Foe4, first: boolean) {
    if (!this.f.peak)
      return first ? (this.cfg(x)?.first ?? 100) : Math.max(1, this.cfg(x)?.interval ?? 100)
    const spd = (x.target.spd ?? this.f.cfg.enemySpd) * 0.8 * (this.f.peak.choice === 50 ? 1.5 : 1)
    return 10000 / spd
  }
  private nannyHit(x: Foe4, s: FourthBrain, h: Hooks, enhanced: boolean) {
    const j = this.f.foes.indexOf(x)
    // 同等级助战的量子伤害暂按等防、场地抗性与抗菌层数计。额外真实伤害单列。
    const quantum =
      peakAidBase(this.f) *
      (enhanced ? 3 : 4) *
      0.5 *
      (1 - this.f.peak!.res(x, '量子') / 100) *
      (1 - s.stacks * (phase4(x) > 1 ? 0.45 : 0.3))
    h.collateral(j, quantum, enhanced ? '合金保姆·强化普攻' : '合金保姆·普攻')
    if (enhanced && x.hp > 0) h.collateral(j, x.target.hp * 0.015, '泼脏水 · 真实伤害', true, true)
  }
  private enhancedSweep(x: Foe4, s: FourthBrain, h: Hooks) {
    const j = this.f.foes.indexOf(x)
    const n = this.cfg(x)?.damage ?? 0
    if (this.f.peak) this.nannyHit(x, s, h, true)
    else if (n) h.collateral(j, n, '合金保姆·强化普攻')
    if (x.hp <= 0) return false
    if (s.stacks && !--s.stacks) h.collateral(j, x.target.hp * 0.1, '长效抗菌解除')
    return true
  }
  private sweep(h: Hooks) {
    const x = this.find(pom),
      s = brain4(x)
    if (!x || !s?.active) return
    while (this.earnings >= 20 && x.hp > 0) {
      this.earnings -= 20
      if (!this.enhancedSweep(x, s, h)) break
      h.note('合金保姆', '消耗20点累计笑点，剩余抗菌 ' + s.stacks + ' 层')
    }
  }
  aha(h: Hooks) {
    for (const x of this.f.foes.slice()) {
      const s = brain4(x)
      if (!s || x.hp <= 0) continue
      if (rock.has(s.id)) {
        s.active = true
        if (s.charged) {
          s.interrupt()
          s.weakness.set(2)
          this.gain(10, h)
        }
      }
      if (s.id === '5012100') this.sunny(x, s, h)
    }
    this.week.aha(h)
    this.sweep(h)
  }
  keepPunch() {
    return this.week.keepPunch()
  }
  pen(i: number) {
    const l = this.get(live)
    return (
      this.week.pen(i) +
      (l?.active && l.watch === i ? l.stacks * (this.shadowStream ? 30 / this.audienceCap() : 5) : 0)
    )
  }
  crit(i: number) {
    return this.week.crit()
  }
  cd(i: number) {
    return (this.clarity[i]?.turns ? 200 : 0) + (this.cheer[i]?.turns ? 25 : 0)
  }
  atk(i: number) {
    let lost = ((this.debuffs?.attackLoss(i) ?? 0) * (this.f.team[i]?.baseAtk ?? 0)) / 100
    for (const x of this.f.foes) {
      const s = brain4(x)
      if (s?.id === bird && s.active && s.watch === i && x.hp > 0) lost += (s.stored * s.stacks) / 6
    }
    return (this.stolen[i]?.turns ? this.reward[i] : 0) - lost
  }
  bonus(i: number) {
    return this.poison[i]?.turns ? -75 : 0
  }
  heroSpeed(i: number) {
    return -10 * (this.aging[i] ?? 0)
  }
  taken(i: number) {
    return this.endurance[i]?.turns ? -70 : 0
  }
  cap(i: number) {
    let pct = (this.hunger[i] ?? 0) * 5 + this.week.cap(i)
    for (const x of this.f.foes) {
      const s = brain4(x)
      if (s?.id === bird && s.active && s.watch === i && x.hp > 0) pct += (50 * s.stacks) / 6
    }
    return Math.min(100, pct)
  }
  away(i: number) {
    return !!this.illusion[i] || this.week.away(i)
  }
  lost() {
    const life = this.f.life
    for (let i = 0; i < this.f.team.length; i++) if (life.alive(i) && !this.away(i)) return false
    return true
  }
  blocked(i: number) {
    return this.away(i) || !!this.scorch[i] || !!this.puppet[i] || !!this.paralyzed[i]
  }
  noUlt(i: number) {
    return !!this.poison[i]?.turns || this.week.noUlt(i) || this.blocked(i)
  }
  skip(i: number) {
    return this.flags[i] ?? ''
  }
  heroStatus(i: number) {
    const a = this.week.heroStatus(i)
    if (this.scorch[i]) a.push('怨火灼身')
    if (this.poison[i]?.turns) a.push('兽毒')
    if (this.paralyzed[i]) a.push('麻痹')
    if (this.illusion[i]) a.push('幻身', '幻身生命 ' + Math.ceil(this.illusion[i]))
    if (this.rot[i]) a.push('堕神衰腐 ×' + this.rot[i])
    if (this.hunger[i]) a.push('源质吞噬 ×' + this.hunger[i])
    if (this.happiness[i]) a.push('幸福 ×' + this.happiness[i])
    if (this.puppet[i]) a.push('幸福傀儡')
    if (this.clarity[i]?.turns) a.push('颠倒离断')
    if (this.bliss[i]) a.push('极乐')
    if (this.training[i]) a.push('劳动最快乐！')
    const l = this.get(live)
    if (l?.active && l.watch === i) a.push('连麦对决')
    return a
  }
  status(j: number) {
    const x = this.f.foes[j],
      s = brain4(x)
    const a = this.food.labels(x)
    if (!s) return a
    if (s.id === live && s.active) a.push('连麦对决', '涨粉 ' + s.stacks + ' · 掉粉 ' + s.counter)
    if (s.id === live && s.stored) a.push('粉丝的狂欢 · 减伤 ' + Math.round(75 * s.stored) + '%')
    if (this.isGuest(s.id) && s.shielded.turns) a.push('观众涌入')
    if (s.id === pom) a.push('长效抗菌 ×' + s.stacks, '保姆笑点 ' + this.earnings + '/20')
    if (this.conductor(x)) {
      for (const ally of this.f.foes) {
        const field = ally.owner === x.instance ? this.forcefield(ally) : undefined
        if (field) a.push(field.element + '伤害免疫')
      }
    }
    if (s.id === lotus) a.push('笑止 ' + s.stacks + '/6', '邪笑 ×' + s.counter)
    if (s.id === painter)
      a.push(s.active ? '色彩 · ' + s.palette.join('、') : '无色 ' + s.shades.length + '/6')
    if (dawn[s.id] && s.active) {
      const field = this.forcefield(x)
      a.push((field ? '破晓力场 ' : '破晓领域 ') + s.stacks + '/' + (field?.hits ?? 7))
    }
    if (s.id === bird && s.active) a.push('饱食 ' + s.stacks + '/6')
    if (s.id === bird && s.minion) a.push('人外魔境 ×' + s.counter)
    if (s.id === eye)
      a.push('兽瞳 ' + s.counter + '/6', ...(s.shield ? ['血脑屏障 · 失衡 ' + s.stacks] : []))
    if (s.id === tower && s.charged) a.push('众愿 ×' + s.stacks)
    if (books.has(s.id) && s.active) a.push('饱读感')
    if (s.sleep.turns) a.push('陶醉')
    if (s.weakness.turns) a.push('易伤 ' + s.weakness.turns + ' 回合')
    return [...a, ...this.week.status(x, s)]
  }
  res(type: string) {
    const x = this.f.foe,
      s = brain4(x)
    if (!s) return 0
    if (s.id === painter) return (x.gauge.broken ? 0 : 40) - (s.palette.includes(type) ? 60 : 0)
    if (dawn[s.id] === type && s.weakness.turns) return s.asRanger ? -60 : -40
    return 0
  }
  vulnerable(j: number) {
    const s = brain4(this.f.foes[j])
    if (!s) return 0
    const weak =
      s.id === '5012070' || s.id === '5012080'
        ? this.get(live)?.weakness.turns
          ? 50
          : 0
        : s.weakness.turns
          ? rock.has(s.id)
            ? 50
            : dawn[s.id]
              ? 30
              : s.id === live
                ? 50
                : s.id === tower
                  ? 50
                  : 0
          : 0
    return weak + 20 * (this.spray.get(this.f.foes[j].instance)?.length ?? 0) + this.week.vulnerable(s)
  }
  speedOf(j: number) {
    const x = this.f.foes[j],
      s = brain4(x)
    if (!s) return 0
    if (s.id === eye && s.shield) return (x.target.spd ?? this.f.cfg.enemySpd) * 0.5
    return 0
  }
  control() {
    const s = brain4(this.f.foe)
    if (!s) return false
    if (s.id === live || s.id === '5012070' || s.id === '5012080') return !!this.get(live)?.active
    return !!dawn[s.id] && s.active
  }
  locked(j: number) {
    const x = this.f.foes[j],
      s = brain4(x)
    this.refreshSources()
    if (this.shadowStream && s?.id === live && (!s.force || s.active)) return true
    if (this.canCharge && this.get(tower)?.charged) return true
    if (
      this.conductor(x) &&
      !x.gauge.broken &&
      this.f.foes.some((ally) => ally.owner === x.instance && this.forcefield(ally))
    )
      return true
    return (
      !!s &&
      (((s.id === pom || s.id === lotus) && s.charged) ||
        (s.id === eye && s.shield > 0) ||
        (!!dawn[s.id] && s.active) ||
        (s.id === painter && !s.active) ||
        this.week.locked(s))
    )
  }
  audience() {
    const host = this.get(live)
    if (!host || !this.shadowStream) return
    return {
      active: host.active,
      hits: host.active ? host.stacks + this.audienceCap() - host.counter : 0,
    }
  }
  sideHero(i: number) {
    const host = this.get(live)
    return i >= 0 && !!host?.active && host.watch === i
  }
  sideFoe(j: number) {
    const x = this.f.foes[j]
    if (!x || !this.isGuest(id4(x))) return false
    const host = this.find(live)
    return !!host && !!brain4(host)?.active && x.owner === host.instance
  }
  immune(j: number) {
    const x = this.f.foes[j],
      s = brain4(x)
    if (!s) return false
    if (
      this.actor >= 0 &&
      (this.isGuest(s.id) || s.id === live || s.id === '5012070' || s.id === '5012080')
    ) {
      const l = this.get(live)
      if (l?.active) {
        const other = this.f.boss.elation4 || this.actor === l.watch
        return this.isGuest(s.id) ? !other : other
      }
    }
    return this.week.immune(s)
  }
  receive(kind: Segment, n: number, physicalBreak = false) {
    const f = this.f,
      x = f.foe,
      s = brain4(x)
    const field = this.forcefield(x)
    if (f.boss.elation4 && (n > 0 || field)) this.elated.add(x.instance)
    if (kind === 'chain' || kind === 'turbulence') return n
    if (this.shadowStream) {
      const host = this.get(live)
      if (host?.active) {
        const unfinished = Number(host.stacks < this.audienceCap()) + Number(host.counter > 0)
        n *= 1 - 0.1 * unfinished
      }
    }
    if (field) n *= field.damageFactor
    if (!(physicalBreak && x.gauge.unreducedPhysicalBreak)) n *= this.week.factor(x)
    this.refreshSources()
    const t = this.canCharge ? this.get(tower) : undefined
    if (t?.charged) n *= 1 - Math.min(0.9, 0.05 * t.stacks)
    if (!s) return n
    if (s.id === live || s.id === '5012070' || s.id === '5012080')
      n *= 1 - 0.75 * (this.get(live)?.stored ?? 0)
    if (s.id === pom) n *= 1 - s.stacks * (phase4(x) > 1 ? 0.45 : 0.3)
    if (s.id === eye && s.shield && !f.boss.elation4) n *= 0.25
    if (s.id === eye && x.shield.value > 0 && n >= x.shield.value) s.ready = true
    if (books.has(s.id) && s.active) n *= s.id === book ? 0.7 : 0.5
    if (s.id === '5012020') return n
    if (this.canGuard && attacks.has(kind))
      for (const dog of f.foes) {
        const a = brain4(dog)
        if (a?.id === '5012020' && dog.hp > 0 && a.watch === x.instance && !dog.gauge.broken) {
          a.stored += n
          return 0
        }
      }
    return n
  }
  max(j: number) {
    return this.food.max(this.f.foes[j]) ?? this.week.max(this.f.foes[j])
  }
  loss(kind: Segment, n: number) {
    const x = this.f.foe,
      root = x.pool?.controller ?? x
    if (root.target.pollution) return this.food.take(x, n, kind, this.f.boss.elation4)
    return this.week.loss(root, n, kind)
  }
  natural() {
    this.spray.get(this.f.foe.instance)?.forEach((t) => t.enter())
    const s = brain4(this.f.foe)
    if (!s) return
    if (this.shadowStream && s.id === live && s.active) {
      s.stacks = 0
      s.counter = this.audienceCap()
    }
    for (const counter of [s.sleep, s.weakness, s.shielded]) counter.enter()
  }
  end() {
    const key = this.f.foe.instance,
      list = this.spray.get(key)
    if (list) {
      for (const t of list) t.leave()
      const active = list.filter((t) => t.turns)
      if (active.length) this.spray.set(key, active)
      else this.spray.delete(key)
    }
    const s = brain4(this.f.foe)
    if (!s) return
    for (const counter of [s.sleep, s.weakness, s.shielded]) counter.leave()
  }
  prepare(j: number) {
    const x = this.f.foes[j],
      s = brain4(x)
    if (!s) return
    s.moc = !!this.f.cfg.encounter?.moc
    if (s.id === moon) s.kingMoon = !!this.king
    if (this.isGuest(s.id)) s.watch = this.get(live)?.watch ?? -1
  }
  spawned(j: number) {
    const x = this.f.foes[j],
      s = brain4(x)
    if (!s) return
    const owner = this.f.foes.find((q) => q.instance === x.owner)
    if (owner && this.conductor(owner) && asRangerRules(this.f.cfg.encounter?.challenge ?? '', s.id)) {
      s.asRanger = true
      s.active = true
      s.stacks = 0
    }
    if (s.id === bird && owner && id4(owner) === art) s.minion = true
    if (s.id === sprout && owner) s.ready = this.allies(owner, sprout).length % 2 === 0
    if (s.id === '5023011' || s.id === '5023012') x.gauge.value = s.id === '5023011' ? 120 : 80
  }
  private sunny(x: Foe4, s: FourthBrain, h: Hooks) {
    if (s.active) return
    s.active = true
    x.gap = shift(x.gap, -100)
    this.gain(2, h)
  }
  private lessen(i: number) {
    if (i < 0 || !this.happiness[i]) return
    if (!--this.happiness[i]) {
      this.happinessTurns[i].set(0)
      this.clarity[i].set(3)
    }
  }
  private releaseFeast(s: FourthBrain, layers: number) {
    const { life } = this.f
    const i = s.watch
    s.stacks -= layers
    if (!s.stacks) s.active = false
    if (life.alive(i)) {
      const limit = life.max[i] * (1 - this.cap(i) / 100)
      // 返还被占用的生命，不触发治疗事件。
      life.hp[i] = Math.max(life.hp[i], Math.min(limit, life.hp[i] + (life.max[i] * layers) / 12))
    }
  }
  private giveBack(s: FourthBrain, i: number, h: Hooks) {
    this.releaseFeast(s, s.stacks)
    if (i < 0 || !this.f.team[i]) return
    this.stolen[i].set(3)
    this.reward[i] = Math.min(500, s.stored / 2)
    h.note('神圣反刍', this.f.team[i].c.name + ' · 攻击 +' + Math.round(this.reward[i]))
  }
  private cure(i: number, h: Hooks) {
    if (!this.poison[i]?.turns) return
    this.poison[i].set(0)
    h.advance(i, 100)
  }
  heroTurn(i: number, h: Hooks) {
    this.flags[i] = ''
    for (const t of this.heroTimers) t[i].enter()
    this.week.heroTurn(i, h)
    const d = this.find(lotus)
    if (d && this.happiness[i]) {
      this.happiness[i] = Math.min(6, this.happiness[i] + 2)
      for (let n = 0; n < 2; n++) this.spawn(d, '5022010', h)
    }
    if (this.paralyzed[i]) {
      this.paralyzed[i]--
      this.flags[i] = '麻痹'
    }
    if (this.puppet[i]) {
      this.puppet[i]--
      this.flags[i] = '幸福傀儡'
      const s = brain4(d)
      if (s && d) {
        const ally = this.choose(
          s,
          this.f.life.favorHealthy(this.heroes().filter((x) => x !== i)),
          90 + i,
        )
        const salt = 120 + i * 4 + this.puppet[i],
          critical = s.random(salt + 2) < 0.25
        const damage = this.f.team[i].atk * (critical ? 1.75 : 1)
        const name = critical ? '幸福傀儡 · 会心一击' : '幸福傀儡'
        if (ally >= 0 && s.random(salt) < 0.5) h.heroHit(ally, damage, name)
        else h.collateral(this.f.foes.indexOf(d), damage, name)
        this.gain(critical ? 4 : 2, h)
      }
    }
    if (this.scorch[i]) {
      const source = this.find(art)
      const s = brain4(source),
        l = this.f.life
      this.scorch[i] = 0
      if (!s || !source) return
      h.heroHit(i, source.target.rawDamage * 2, '怨火灼身')
      if (!l.alive(i)) return
      // 玩家实测确认扑灭不消耗战技点，失败可重复尝试；忍受结束本回合并恢复 1 点。
      if (l.fraction(i) < 0.33) {
        this.endurance[i].set(1)
        h.point(1)
        this.flags[i] = '忍受怨火'
      } else {
        for (let n = 1; n <= 3 && l.alive(i); n++) {
          if (s.random(131 + i * 4 + n) < n / 3) {
            l.restore(i, 0.3 * l.max[i], i, false)
            h.note('扑灭怨火', '第 ' + n + ' 次成功，继续当前行动')
            break
          }
          h.heroHit(i, l.max[i] * 0.3, '扑灭怨火', true)
          if (l.fraction(i) < 0.33) {
            this.endurance[i].set(1)
            h.point(1)
            this.flags[i] = '忍受怨火'
            break
          }
        }
      }
    }
  }
  fallen(i: number) {
    const x = this.find(live),
      s = brain4(x)
    if (x && s?.active && s.watch === i) this.timer(x, '连麦倒计时', 0)
  }
  heroEnd(i: number) {
    for (const t of this.heroTimers) t[i].leave()
    if (this.happiness[i] >= 6) {
      this.happiness[i] = 0
      this.happinessTurns[i].set(0)
      if (!this.clarity[i].turns) this.puppet[i] = 2
    }
    if (!this.happinessTurns[i].turns) this.happiness[i] = 0
    this.week.heroEnd(i)
  }
  command(i: number, a: Action, targets: number[], h: Hooks) {
    const f = this.f
    for (const [j, x] of f.foes.entries()) {
      const dog = brain4(x)
      if (dog?.id === '5012020' && dog.stored > 0 && x.hp > 0) {
        const value = dog.stored
        dog.stored = 0
        this.gain(3, h)
        h.collateral(j, value, '忠勇')
      }
    }
    if (!f.boss.sprite4 && targets.length) this.lessen(i)
    if (!f.boss.sprite4 && this.rot[i]) this.rot[i]--
    if (this.elated.size) this.cure(i, h)
    if (this.bliss[i] && !f.boss.sprite4 && !f.boss.elation4 && a === 'basic') {
      // 附加时一并抽取普攻清除的回点结果，来源倒下后仍保留这次判定。
      if (this.bliss[i] === 2) h.point(1)
      this.bliss[i] = 0
    }
    if (!f.boss.sprite4 && !f.boss.elation4 && this.training[i] && (a === 'basic' || a === 'skill')) {
      this.training[i] = 0
      if (a === 'skill') h.point(1)
      else {
        for (const j of new Set(targets))
          if (f.foes[j]?.hp > 0) h.collateral(j, f.foes[j].target.hp * 0.02, '劳动最快乐！')
        this.gain(5, h)
      }
    }
    this.week.command(i, a, targets, h)
    this.sweep(h)
  }
  private breakEye(x: Foe4, s: FourthBrain, h: Hooks) {
    if (!s.shield) return
    s.shield = 0
    s.stacks = 0
    s.ready = false
    x.shield.value = 0
    this.cancel(x, '稳态失衡')
    x.gauge.value = 0
    x.gap = shift(x.gap, -25)
    h.collateral(this.f.foes.indexOf(x), x.target.hp * 0.3, '血脑屏障破裂')
  }
  private finishStream(x: Foe4, s: FourthBrain, h: Hooks, won: boolean) {
    const children = this.allies(x).filter((j) => this.isGuest(id4(this.f.foes[j])))
    s.stored = won ? 0 : children.reduce((sum, j) => sum + this.f.foes[j].hp, 0) / Math.max(1, s.tally)
    s.active = false
    s.watch = -1
    this.cancel(x, '连麦倒计时')
    for (const j of this.allies(x)) if (this.isGuest(id4(this.f.foes[j]))) this.f.withdraw(j)
    if (won) {
      x.gap = shift(x.gap, -50)
      s.weakness.set(2)
      h.point(2)
      h.extraAha?.(20)
      if (this.shadowStream && x.hp > 0) {
        if (!x.gauge.broken) {
          x.gauge.value = Math.max(0, x.gauge.value - 200)
          if (x.gauge.broken) {
            x.breakAV ??= h.av
            x.brain?.interrupt()
          }
        }
        h.collateral(this.f.foes.indexOf(x), x.target.hp * 0.1, '超人气偶像 · 副战场清空', true)
      }
    }
  }
  private hitIllusion(x: Foe4, root: Foe4, i: number, m: BossMove, h: Hooks) {
    const amount =
      (x.target.rawDamage * m.mult) / (1 + this.f.life.defense(i) / (10 * (this.f.cfg.enemyLevel + 20)))
    h.note('幻身承伤', this.f.team[i].c.name + ' · ' + Math.round(amount))
    if (this.illusion[i] <= amount) this.release(root, i, h)
    else this.illusion[i] -= amount
  }
  private release(x: Foe4, i: number, h: Hooks) {
    if (!this.illusion[i]) return
    this.illusion[i] = 0
    this.cancel(x, '幻身归还' + i)
    this.cancel(x, '幻身攻击' + i)
    h.advance(i, 100)
    h.note('幻身解除', this.f.team[i].c.name + ' 返回战场')
  }
  private pressure(i: number, h: Hooks) {
    if (this.illusion[i] || ++this.rot[i] < 3) return
    this.rot[i] = 0
    const x = this.find(eye)
    if (!x) return
    this.illusion[i] = this.f.life.max[i]
    const cfg = this.cfg(x)
    this.timer(x, '幻身归还' + i, cfg?.ttl ?? 100)
    this.timer(x, '幻身攻击' + i, cfg?.first ?? 0)
    h.note('幻身', this.f.team[i].c.name + ' 暂时离场')
  }
  struck(i: number, h: Hooks) {
    const f = this.f,
      x = f.foe,
      s = brain4(x),
      t = this.get(tower)
    if (x.hp <= 0) return
    if (t?.charged && --t.stacks <= 0) {
      const light = this.find(tower)!
      t.count = 0
      t.charged = false
      t.stacks = 0
      light.gap = shift(light.gap, -100)
      light.gauge.clearControlAndBreak()
      h.clearControl?.(f.foes.indexOf(light))
      t.weakness.set(2)
    }
    if (!s) return
    const e = f.team[i]?.c.element ?? '',
      joy = this.elated.has(x.instance)
    if (books.has(s.id) && (joy || this.read(h) >= (s.id === book ? 10 : 20))) s.active = false
    if (s.id === '5012010' && !s.active) {
      s.active = true
      this.gain(3, h)
      const n = s.random(19)
      if (n < 0.33) {
        x.selfAtk = 50
        x.atkTimer.set(99)
        h.note('幸福魔咒', '魔仙棒攻击力提高')
      } else if (n < 0.66) {
        for (const j of f.livingEnemies()) f.foes[j].gap = shift(f.foes[j].gap, 50)
        h.note('幸福魔咒', '敌方全体行动提前')
      } else {
        for (const j of f.livingEnemies()) {
          if (j === f.index) continue
          const y = f.foes[j],
            a = brain4(y)
          const resist = (y.target.effectRes ?? 0) + (y.profile?.statusRes?.control ?? 0)
          if (s.random(51 + j) < Math.min(1, resist / 100)) continue
          y.gap = shift(y.gap, -25)
          if (a) a.sleep.set(1)
          else y.gap = shift(y.gap, -100)
        }
        h.note('幸福魔咒', '其余敌方尝试进入强烈震荡')
      }
    }
    if (s.id === '5012090' && s.active) {
      const other = this.choose(
        s,
        [f.index - 1, f.index + 1].filter((k) => f.foes[k]?.hp > 0),
        7,
      )
      if ((joy || s.random(8) < 0.25) && other >= 0) {
        h.collateral(other, f.foes[other].target.hp * 0.5, '敌我识别失灵')
        this.gain(5, h)
        s.active = false
      }
      x.gap = 0
    }
    if (s.id === '5012100' && joy) this.sunny(x, s, h)
    if (s.id === painter && !s.active && e) {
      for (let n = 0; n < (joy ? 3 : 1); n++) s.shades.push(e)
      if (s.shades.length >= 6) {
        s.active = true
        s.palette = [...new Set(s.shades)]
        x.gauge.replaceNatural(s.palette)
        this.gain(5 * Math.max(...s.palette.map((k) => s.shades.filter((t) => k === t).length)), h)
      }
    }
    if (dawn[s.id] && s.active) {
      const field = this.forcefield(x)
      if (field) {
        s.stacks += joy || f.boss.elation4 ? field.elationCharge : field.normalCharge
        if (s.stacks >= field.hits) {
          s.active = false
          f.boss.queue(f.index, prep('破晓退散'))
        }
      } else if (++s.stacks >= 7) {
        s.active = false
        s.ready = true
        x.gap = 0
      } else if (e === dawn[s.id]) {
        x.gap = 0
      }
    }
    if (s.id === bird && s.active) {
      if (s.stacks <= 1 || x.gauge.broken || x.hp <= 0) this.giveBack(s, i, h)
      else this.releaseFeast(s, 1)
    }
    if (s.id === '5033010' && x.gauge.broken) this.heroes().forEach((k) => this.cure(k, h))
    if (s.id === live && !s.force && x.hp < 0.75 * x.target.hp) x.gap = 0
    if (s.id === '5012070' || s.id === '5012080') {
      const b = this.get(live)
      if (b?.active) {
        let reached = false
        if (s.id === '5012070' && b.stacks < this.audienceCap()) {
          reached = ++b.stacks === this.audienceCap()
          x.gap = 0
        }
        if (s.id === '5012080' && b.counter > 0) {
          reached = --b.counter === 0
          x.gap = 0
        }
        if (this.shadowStream && reached) {
          this.gain(5, h)
          h.note('超人气偶像', '人气达到极限，获得 5 笑点')
          for (const k of f.livingEnemies()) {
            if (!this.sideFoe(k)) continue
            h.collateral(k, f.foes[k].target.hp * 0.15, '人气爆发 · 副战场损失生命', true)
          }
        }
      }
    }
    if (s.id === eye) {
      for (const j of this.allies(x, sprout)) {
        const child = f.foes[j]
        brain4(child)!.watch = i
        if (phase4(x) === 1) child.gap = shift(child.gap, 30)
      }
      if (s.ready) {
        this.breakEye(x, s, h)
        return
      }
      if (!s.active && x.hp < 0.7 * x.target.hp) {
        s.active = true
        s.shield = 1
        x.shield.value = x.target.hp * 0.3
        this.timer(x, '稳态失衡', assumed4.disorder)
      }
    }
    this.week.struck(x, s, i, h)
  }
  defeated(j: number, h: Hooks, killer?: number) {
    const f = this.f,
      x = f.foes[j],
      s = brain4(x)
    this.spray.delete(x.instance)
    if (!f.boss.sprite4 && killer != null && killer >= 0) this.lessen(killer)
    if (!s) return
    const owner = f.foes.find((t) => t.hp > 0 && t.instance === x.owner),
      b = brain4(owner)
    if (s.asRanger && owner && b?.active && this.conductor(owner) && killer != null && killer >= 0) {
      this.enhancedSweep(owner, b, h)
      h.note('创新漂白液', '破晓战队退场，合金保姆施放强化普攻')
    }
    if (
      this.isGuest(s.id) &&
      owner &&
      b?.id === live &&
      b.active &&
      !this.allies(owner).some((k) => this.isGuest(id4(f.foes[k])))
    )
      this.finishStream(owner, b, h, true)
    if (s.id === '5012100') {
      if (s.active || this.elated.has(x.instance)) this.heroes().forEach((i) => this.cheer[i].set(2))
      else
        for (let n = 0; n < 2; n++) {
          const i = this.choose(s, this.f.life.favorHealthy(this.heroes()), 21 + n)
          if (i >= 0) {
            h.heroHit(i, x.target.rawDamage, '柔雨❤好想你')
            h.afflictions.apply(
              i,
              { type: 'shock', turns: 2, chance: 100, value: 0.5 },
              '雨天',
              x.instance * 100 + n,
              x.target.rawDamage,
            )
          }
        }
    }
    if (s.id === '5012110' && !(f.fiction?.hasAha && x.target.autoId === '501211002')) this.gain(5, h)
    if (s.id === '5012120') this.gain(5, h)
    if (s.id === '5032040') this.gain(2 * s.stacks, h)
    if (s.id === bird) {
      if (s.active && killer != null) this.giveBack(s, killer, h)
      if (owner && b?.id === art) {
        h.point(1)
        h.collateral(f.foes.indexOf(owner), owner.target.hp * 0.05, '人外魔境')
      }
    }
    if (s.id === '5022010' && owner && b?.id === lotus) {
      this.gain(5, h)
      if (++b.stacks >= 6) {
        b.stacks = 0
        b.counter = 0
        for (const j of f.livingEnemies()) {
          const key = f.foes[j].instance,
            t = new TurnCounter()
          t.set(2)
          this.spray.set(key, [...(this.spray.get(key) ?? []), t])
        }
      }
    }
    if (s.id === '5023010' || s.id === '5023011') {
      this.gain(5, h)
      const id = s.id === '5023010' ? '5023011' : '5023012'
      for (let n = 0; n < 2; n++) this.spawn(x, id, h)
    }
    if (s.id === sprout && owner && b?.id === eye) {
      b.stacks += Number(!!b.shield)
      h.collateral(
        f.foes.indexOf(owner),
        owner.target.hp * (phase4(owner) === 1 ? 0.08 : 0.05),
        '集群连带应激',
      )
    }
    if (s.id === eye) this.illusion.forEach((_, i) => this.release(x, i, h))
    if (s.id === lotus) {
      this.puppet.fill(0)
      this.happiness.fill(0)
    }
    if (s.id === art) this.scorch.fill(0)
    if (s.id === '5033010') this.heroes().forEach((k) => this.cure(k, h))
    this.week.defeated(x, s, h)
  }
  private group(m: BossMove, list: number[]) {
    if (!list.length) {
      m.kind = 'prepare'
      m.mult = 0
      return
    }
    m.divided = list
    m.mult *= list.length
  }
  before(m: BossMove, target: number, h: Hooks) {
    const f = this.f,
      x = f.foe,
      s = brain4(x)
    if (!s) return
    const name = m.name,
      alive = this.heroes()
    if (this.shadowStream && m.name === '节奏带起来！') m.hits = 4
    if (rock.has(s.id) && m.route3 && !this.shadowStream)
      this.group(m, m.route3 === 'left' ? alive.slice(0, 3) : alive.slice(-3))
    if (
      name === '演出彩排' &&
      f.foes.some((a) => a !== x && a.hp > 0 && rock.has(id4(a)) && brain4(a)?.charged)
    ) {
      s.count = 2
      m.name = '左扫弦！'
      m.kind = 'all'
      m.energy = 10
      m.mult = 2.8
      m.element = '虚数'
      if (!this.shadowStream) this.group(m, alive.slice(0, 3))
    }
    if (books.has(s.id) && s.active) m.mult *= s.id === book ? 1.3 : 1.5
    if (this.isGuest(s.id) && this.get(live)?.active) {
      const b = this.get(live)!
      m.mult *= 1 + (this.shadowStream ? 0.6 / this.audienceCap() : 0.1) * b.counter
      if (s.shielded.turns && s.random(229) < 0.25) m.mult *= 1.2
      if (b.watch >= 0 && alive.includes(b.watch)) this.group(m, [b.watch])
    }
    if (s.id === bird) {
      if (s.minion) m.mult *= 1 + 0.1 * s.counter
      if (s.active) m.mult *= 1 + (s.stored * s.stacks) / 6 / Math.max(1, x.target.rawDamage)
    }
    if (spiral.has(s.id) && name === '欢乐笑语') {
      const partners = f.foes.filter(
        (y) =>
          y !== x &&
          y.hp > 0 &&
          !y.retired &&
          spiral.has(id4(y)) &&
          !y.gauge.broken &&
          !brain4(y)?.sleep.turns,
      )
      m.hits = 2 + partners.length
    }
    if (s.id === lotus) {
      if (name === '邪愿散华') {
        s.slots = this.select(s, phase4(x) === 1 ? 2 : 4)
        this.group(m, s.slots)
      }
      if (name === '凶梦汲取') {
        const list = alive.filter((k) => this.happiness[k] || this.puppet[k])
        this.group(m, list)
        m.healPct = 0.5 * list.length
      }
      m.mult *= 1 + 0.1 * s.counter
    }
    if (s.id === pom && s.stacks) m.mult *= 1.3
    if (name === '炼狱无惨绘·艳墨') this.group(m, this.select(s, 2))
    if (s.id === eye) m.mult *= 1 + s.tally * 0.04
    // 幻身替代离场队员受击。原角色的生命、护盾及受击回能均保持不变。
    const root = this.find(eye)
    if (
      root &&
      (s.id === eye || s.id === sprout) &&
      m.kind !== 'prepare' &&
      this.illusion.some(Boolean)
    ) {
      const locked = s.id === sprout && s.watch >= 0 ? s.watch : -1
      if (m.kind === 'single' && this.illusion[locked]) {
        this.hitIllusion(x, root, locked, m, h)
        m.kind = 'prepare'
        m.name = '幻身承伤'
        m.mult = 0
      }
    }
    if (name === '死亡，妙手空空' && s.watch < 0) {
      m.kind = 'prepare'
      m.mult = 0
    }
    this.week.before(x, s, m, h)
  }
  after(m: BossMove, target: number, h: Hooks, frame?: Partial<Frame>) {
    const f = this.f,
      x = f.foe,
      s = brain4(x)
    if (!s || x.hp <= 0) return
    const name = m.name,
      victims = frame?.victims?.filter((t) => f.life.alive(t.target)) ?? []
    if (s.id === eye && m.kind === 'all')
      this.illusion.forEach((hp, i) => {
        if (hp) this.hitIllusion(x, x, i, m, h)
      })
    const t = this.get(tower)
    if (t?.charged && m.kind !== 'prepare' && s !== t) t.stacks = Math.min(12, t.stacks + 1)
    switch (name) {
      case '护卫': {
        const targets = f.livingEnemies().filter((k) => k !== f.index)
        const chosen = this.choose(s, targets, 14)
        if (chosen >= 0) s.watch = f.foes[chosen].instance
        break
      }
      case '力量强化中':
        s.active = true
        break
      case '风车破颜拳':
        s.active = false
        this.gain(2, h)
        break
      case '演出彩排':
      case '破晓意志':
      case '待放':
      case '拟态发光诱饵':
      case '笑蕾':
      case '值日准备中…':
        if (name === '破晓意志') {
          s.active = true
          s.stacks = 0
          if (s.asRanger)
            for (const ally of f.foes) {
              const partner = brain4(ally)
              if (
                ally === x ||
                ally.hp <= 0 ||
                ally.owner !== x.owner ||
                !partner?.asRanger ||
                partner.active ||
                ally.gauge.broken ||
                ally.gauge.has('冻结') ||
                ally.gauge.has('禁锢') ||
                ally.gauge.has('纠缠')
              )
                continue
              partner.active = true
              partner.stacks = 0
              h.note('破晓意志', '同伴协同重启力场 · ' + dawn[partner.id])
            }
        } else s.charged = true
        break
      case '摇滚时刻！':
      case '饱和式大扫除！':
      case '除恶务尽':
        if (name === '饱和式大扫除！') {
          this.gain(8, h)
          this.sweep(h)
        }
        s.charged = false
        break
      case '破晓退散':
        s.weakness.set(2)
        if (s.asRanger) {
          x.gap = 10000
          h.collateral(
            f.index,
            Math.max(0, Math.min(x.hp - 1, x.target.hp * 0.3)),
            '破晓退散 · 力场破裂',
            true,
          )
        }
        break
      case '不屈正义':
        s.charged = true
        s.stacks = 12
        break
      case '燥起来吧！':
        for (const k of f.livingEnemies()) {
          if (k === f.index) continue
          const y = f.foes[k],
            a = brain4(y)
          if (s.active) {
            a?.sleep.set(2)
            h.collateral(k, y.target.hp * 0.1, '陶醉')
          } else {
            y.selfSpeed = 50
            y.spdTimer.set(1)
          }
        }
        if (s.active) {
          this.gain(10, h)
          s.active = false
        }
        break
      case '扫色':
      case '挥舞斑斓':
      case '调色盘溃流': {
        const n = name === '调色盘溃流' ? s.shades.length : Math.min(1, s.shades.length)
        for (let k = 0; k < n; k++) {
          const e = s.shades.splice(Math.floor(s.random(330 + k) * s.shades.length), 1)[0]
          for (const { target: i } of victims)
            h.heroHit(i, x.target.rawDamage * (e === f.team[i].c.element ? 0.5 : 1), '调色艺术 · ' + e)
        }
        if (!s.shades.length) {
          s.active = false
          s.palette = []
          x.gauge.replaceNatural(x.target.weaknesses)
        }
        break
      }
      case '欢乐笑语':
        for (const { target: i } of victims)
          for (let k = 0; k < (m.hitCounts4?.[i] ?? 1); k++)
            if (s.random(350 + i * 10 + k) < 0.5) {
              this.bliss[i] = s.random(700 + i * 10 + k) < 0.7 ? 2 : 1
              break
            }
        break
      case '极乐螺旋':
        s.charged = false
        for (const i of this.heroes())
          if (this.bliss[i]) {
            h.delay?.(i, 30)
            h.point(-2)
            this.bliss[i] = 0
          }
        break
      case '生贽的饱食':
        s.watch = target
        s.stacks = 6
        s.stored = Math.min(f.team[target].baseAtk, 1000)
        s.active = true
        if (f.life.alive(target))
          f.life.hp[target] = Math.min(
            f.life.hp[target],
            Math.max(1, f.life.max[target] * (1 - this.cap(target) / 100)),
          )
        break
      case '饥饿的吐息':
        for (const { target: i } of victims) this.poison[i].set(2)
        break
      case '原初的圣餐':
        s.charged = false
        for (const i of this.heroes())
          if (this.poison[i].turns) {
            this.poison[i].set(0)
            this.paralyzed[i] = 1
            h.energy?.(i, -30)
          }
        break
      case '这并不好笑': {
        const count = Math.min(this.read(h), 3)
        if (count > 0) {
          this.gain(-count, h)
          s.stacks += count
        }
        if (count < 3) h.lose?.(target, (3 - count) * 0.1 * f.life.max[target], name)
        break
      }
      case '抬你上麦！': {
        const people = this.heroes()
        if (!people.length) break
        if (this.shadowStream) {
          // 开播前两个输出端清掉旧状态、重新填满韧性。此时副战场尚未召唤。
          for (const j of this.allies(x)) {
            const port = f.foes[j]
            if (!['5012070', '5012080'].includes(id4(port))) continue
            h.cleanse?.(j)
            h.clearControl?.(j)
            port.gauge.clearControlAndBreak()
            port.gauge.value = port.gauge.max
          }
        }
        s.watch = people.reduce((a, b) => (f.team[a].atk >= f.team[b].atk ? a : b))
        s.active = true
        s.stacks = 0
        s.counter = this.audienceCap()
        s.stored = 1
        s.force = true
        const page = f.cfg.encounter?.moc ? (phase4(x) > 1 ? '501203103' : '501203102') : book
        const side = this.shadowStream && phase4(x) > 1 ? '5013010' : page
        const guests = [phase4(x) > 1 ? helper : page, side, side]
        // 常规场沿用旧队列。末日的中位先于两侧召唤，二阶段两只狂徒里只有第一只带污染。
        const order = this.shadowStream ? guests : [page, phase4(x) > 1 ? helper : page, page]
        for (const [index, id] of order.entries()) {
          const k = this.spawn(x, id, h)
          if (!this.shadowStream || k < 0) continue
          const child = f.foes[k]
          child.gap = index ? 6000 : 3000
          if (index === 2 && id === '5013010') delete child.target.pollution
        }
        s.tally = this.allies(x)
          .filter((j) => this.isGuest(id4(f.foes[j])))
          .reduce((sum, j) => sum + f.foes[j].target.hp, 0)
        if (!s.tally) {
          s.active = false
          s.stored = 0
          break
        }
        // 末日的 20039 是随等级成长的独立倒计时，基础速度 40。用基础速度 120 的
        // 本体静态面板取本场等级系数，不继承实战的减速与行动延后。
        const levelScale = (x.target.spd ?? f.cfg.enemySpd) / 120
        this.timer(x, '连麦倒计时', this.shadowStream ? 10000 / (40 * levelScale) : assumed4.stream)
        h.advance(s.watch, 100)
        break
      }
      case '弹幕满载！': {
        this.debuffs = h.afflictions
        for (const { target: i } of victims) {
          const options = ['atkDown', 'defDown', 'slow', 'weaken', 'entangle'] as const
          const key = options[Math.floor(s.random(410 + i) * options.length)]
          h.afflictions.apply(
            i,
            {
              type: key,
              chance: 100 * s.stored,
              turns: key === 'entangle' ? 1 : 2,
              value: key === 'entangle' ? 0.5 : key === 'slow' ? 10 : 20,
            },
            name,
            x.instance * 1000 + x.action * 4 + i,
            x.target.rawDamage,
          )
        }
        break
      }
      case '推流':
        for (const j of this.allies(x))
          if (this.isGuest(id4(f.foes[j]))) {
            const child = f.foes[j]
            child.gap = shift(child.gap, 25)
            brain4(child)!.shielded.set(2)
          }
        break
      case '洗地机之乱':
        if (this.conductor(x)) {
          for (const id of asConductorOpening(f.cfg.encounter?.challenge ?? '', phase4(x)))
            this.spawn(x, id, h)
          if (!s.active) this.timer(x, '合金保姆·普攻', this.nannyInterval(x, true))
          s.active = true
        } else
          this.timer(
            x,
            '维护会场秩序',
            phase4(x) > 1 ? 0 : this.sweeperInterval(x) * (this.f.peak ? 0.55 : 1),
          )
        break
      case '高温消毒模式':
        s.stacks = 2
        break
      case '强效肥皂泡':
        this.heroes().forEach((i) => (this.training[i] = 1))
        this.gain(1, h)
        break
      case '无死角洗涤':
        this.gain(3, h)
        this.sweep(h)
        break
      case '炼狱无惨绘':
      case '炼狱无惨绘·艳墨':
      case '绝景·吞天无量塔':
        for (const { target: i } of victims) this.scorch[i] = 1
        break
      case '空想异魔画':
        for (const j of this.allies(x, bird)) {
          const y = f.foes[j],
            a = brain4(y)!
          a.minion = true
          if (++a.counter >= 2) y.gap = 0
          const extra = y.phaseHealth[0] * 0.5
          y.target.hp += extra
          y.hp += extra
        }
        break
      case '邪愿散华':
        for (const i of s.slots.splice(0)) {
          if (!f.life.alive(i)) continue
          this.happiness[i] = Math.min(6, this.happiness[i] + 2)
          this.happinessTurns[i].set(3)
        }
        break
      case '极乐之拥':
        s.charged = false
        if (s.counter) for (const i of this.heroes()) if (!this.clarity[i].turns) this.puppet[i] = 2
        break
      case '初绽': {
        const b = this.get(lotus)
        if (b) b.counter = Math.min(10, b.counter + 1)
        break
      }
      case '胎儿之梦':
        this.illusion.forEach((_, i) => this.release(x, i, h))
        if (phase4(x) === 1 && x.profileBoss) x.profileBoss = { ...x.profileBoss, idle: true }
        this.timer(x, '破胞分生', 0)
        break
      case '宏观生态系统': {
        const j = this.allies(x, sprout)[0]
        if (j != null) {
          f.withdraw(j)
          x.hp = Math.min(x.target.hp, x.hp + x.target.hp * 0.1)
          s.tally = Math.min(5, s.tally + 1)
        }
        break
      }
      case '前馈控制操纵': {
        const root = this.find(eye) ?? x
        root.hp = Math.min(root.target.hp, root.hp + root.target.hp * 0.02)
        root.selfAtk = Math.min(50, root.selfAtk + 10)
        root.atkTimer.set(2)
        break
      }
      case '拔芽击仔':
        this.aging[target] = Math.min(5, this.aging[target] + 1)
        if (this.get(eye)) {
          this.hunger[target] = Math.min(5, this.hunger[target] + 1)
          this.pressure(target, h)
        }
        break
      case '猎食标记':
        this.pressure(target, h)
        break
      case '万物于我之中':
        s.counter = 0
        for (const { target: i } of victims) this.hunger[i] = Math.min(5, this.hunger[i] + 1)
        break
    }
    if (
      s.id === eye &&
      phase4(x) > 1 &&
      name !== '胎儿之梦' &&
      name !== '万物于我之中' &&
      ++s.counter >= 6
    ) {
      x.gap = 0
      s.extra = true
    }
    this.week.after(x, s, m, target, h, frame)
  }
}
