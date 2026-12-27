import type { Action, EncounterState, Frame, Segment } from './encounter'
import type { Hooks } from './bossField'
import { BossBrain, type BossMove } from './bossActions'
import { monkeys, performers, single2, wolves, type SecondBrain } from './enemyActions2'
import { EnemyTimers, beastParts } from './enemyTimers2'
import { EnemyBrain } from './enemyActions'
import { roll, shift } from './math'

type Opponent = EncounterState['foes'][number]
export type Damage2 = { index: number; damage: number; bonus?: number; instant?: number }
function brain(x: Opponent | undefined): SecondBrain | undefined {
  return x?.brain instanceof BossBrain ? x.brain.second : undefined
}
const dreamId = '3014020',
  sam = '3024020',
  die = '8032030',
  stone = '3012030',
  gambler = '8034010'

/** 依赖场上多实体的敌方机制。所有状态都以当次战斗实体为键。 */
export class SecondField {
  private dreams = new Map<number, number>()
  private hitOnce = new Set<number>()
  private broken = new Set<number>()
  private priorShield = new Set<number>()
  private crowns = new Map<number, number>()
  private leaders = new Map<number, number>()
  private paid = new Set<number>()
  private clock = 0
  readonly timers: EnemyTimers
  private frenzy = 0
  private dieOrdinal = 0
  constructor(private f: EncounterState) {
    this.timers = new EnemyTimers(f)
  }
  resonance(j: number) {
    return !!brain(this.f.foes[j])?.resonating
  }
  interrupt() {
    const x = this.f.foe
    this.timers.cancel(x)
    if (x.target.enemyId === dreamId) x.atkTimer.set(0)
  }
  reset() {
    this.crowns.clear()
    this.leaders.clear()
    this.dreams.clear()
    this.hitOnce.clear()
    this.broken.clear()
    this.paid.clear()
    this.clock = this.frenzy = this.dieOrdinal = 0
    this.timers.reset()
  }
  private actors() {
    return this.f.foes
  }
  private id(j: number) {
    return this.f.foes[j]?.target.enemyId
  }
  private own(j: number, code: string) {
    const owner = this.f.foes[j]
    return this.f
      .livingEnemies()
      .filter((k) => this.id(k) === code && this.f.foes[k].owner === owner.instance)
  }
  private players() {
    return this.f.team.flatMap((_, i) => (this.f.life.alive(i) && !this.dreams.has(i) ? [i] : []))
  }
  private choose(list: number[], k: number) {
    return list[Math.floor(roll(this.f.cfg.seed, this.f.sample, -2020, this.clock, k) * list.length)]
  }
  begin() {
    this.hitOnce.clear()
  }
  asleep(i: number) {
    return this.dreams.has(i)
  }
  spectating(i: number) {
    return this.f.foes.some((x) => {
      if (x.hp <= 0 || x.target.enemyId !== gambler) return false
      const s = brain(x)
      return !!s?.wager && (x.brain as BossBrain).phase === 1 && !s.scores.has(i)
    })
  }
  lostAll() {
    return this.dreams.size > 0 && !this.players().length
  }
  releaseOwner(owner: number) {
    this.timers.remove(owner)
    for (const [i, id] of this.dreams) {
      const stone = this.f.foes.find((x) => x.instance === id)
      if (!stone || stone.owner === owner || id === owner) this.dreams.delete(i)
    }
  }
  healPenalty() {
    return this.f.foes.some((x) => x.hp > 0 && x.target.enemyId === sam && brain(x)?.burning) ? 90 : 0
  }
  prepare(j: number) {
    const x = this.f.foes[j],
      b = brain(x)
    if (b && performers.has(b.id)) b.conductor = this.leader(x)
  }
  private leader(x: Opponent) {
    if (!x.pool?.hidden || !performers.has(x.target.enemyId!)) return false
    if ((x.pool.controller.brain as BossBrain).phase === 2) return true
    const key = x.pool.controller.instance
    const last = this.leaders.get(key)
    const ready = this.f.foes.filter((t) => t.pool === x.pool && t.hp > 0 && !t.gauge.broken)
    const picked =
      ready.find((t) => t.instance === last) ??
      ready.find((t) => t.target.enemyId === '3003041') ??
      ready[0]
    if (picked) this.leaders.set(key, picked.instance)
    else this.leaders.delete(key)
    return picked === x
  }
  speed(j: number) {
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return 0
    if (s.id === sam && s.burning) return (x.target.spd ?? this.f.cfg.enemySpd) * 0.5
    if (this.leader(x)) return (x.target.spd ?? this.f.cfg.enemySpd) * 0.1
    if (s.moon)
      return (
        (x.target.spd ?? this.f.cfg.enemySpd) *
        (s.id === '2034010' ? ((x.brain as BossBrain).phase === 2 ? 0.8 : 0.4) : 0.3)
      )
    return 0
  }
  immune(j: number) {
    const s = brain(this.f.foes[j])
    if (this.crowns.has(this.f.foes[j].instance)) return true
    if (s?.hidden && this.f.foes.some((t) => t.owner === this.f.foes[j].instance && t.hp > 0))
      return true
    return s?.id === gambler && !!s.wager && this.own(j, die).length > 0
  }
  locked(j: number) {
    const s = brain(this.f.foes[j])
    if (!s) return false
    if (s.id === sam) return !s.burning && !s.exposed
    if (s.id === '3003020' && s.charging) return true
    return false
  }
  vulnerable(j: number) {
    const s = brain(this.f.foes[j])
    if (!s) return 0
    if (s.id === sam && s.exposed) return 50
    if (performers.has(s.id) && s.exposed) return 50
    return 0
  }
  defenseLoss(j: number) {
    const s = brain(this.f.foes[j])
    if (!s?.exposed) return 0
    return s.id === '3003010' ? 50 : s.id === '3003020' ? 20 : 0
  }
  receive(k: Segment, value: number) {
    const x = this.f.foe,
      id = x.target.enemyId
    if (value <= 0) return value
    if (id === die && x.owner >= 0) return 0
    if (k === 'breakDamage' && [...this.crowns.values()].includes(x.instance)) return value * 2
    if (id === stone) {
      if (k === 'dot' || k === 'breakDamage' || k === 'chain' || k === 'turbulence') return 1
      if (this.hitOnce.has(x.instance)) return 0
      this.hitOnce.add(x.instance)
      return 1
    }
    if (id === '2035010' || beastParts.has(id ?? '')) return value * (x.gauge.broken ? 1.5 : 0.6)
    if (id === '3012020' || id === '3013010') return value * (x.gauge.broken ? 1.75 : 0.4)
    return value
  }
  spawned(j: number) {
    const x = this.f.foes[j]
    if (x.target.enemyId === stone) {
      x.hp = x.target.hp = x.phaseHealth[0] = 5
    }
  }
  status(j: number): string[] {
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return []
    const out: string[] = []
    if (s.hidden) out.push('风胄雷鞮 · 暂离')
    if (s.resonating) out.push('共鸣 · 削韧量 +200%')
    if (s.id === '3002010') out.push(s.favorable ? '惊喜频道' : '惊吓频道')
    if (monkeys.has(s.id)) out.push(s.study ? '补课' : s.favorable ? '课间频道' : '课堂频道')
    if (this.leader(x)) out.push('司律')
    if (s.id === sam) {
      if (s.burning) out.push('次级燃烧 · 熔火能量 ' + s.burning)
      if (s.exposed) out.push('易伤 50%')
    }
    if (s.id === '3003010') out.push('炉灶加温 ' + s.heat + '/6')
    if (s.dream)
      out.push(s.dream === 'day' ? '白日西沉 ' + s.marks + '/3' : '夜幕将临 ' + s.chosen.length + '/2')
    if (s.wager) out.push('赌局 ' + s.wager + ' 点')
    if (wolves.has(s.id)) {
      out.push(s.moon ? '月狂' : '嗜血 ' + this.frenzy)
      if (s.id === '2034010' && s.moon) out.push('怒意 ' + s.rage + '/8')
    }
    if (s.id === stone) out.push('梦死 · 剩余 ' + x.hp + ' 格')
    return out
  }
  private bury(owner: number, i: number, h: Hooks) {
    if (!this.f.life.alive(i) || this.asleep(i) || this.f.aliveCount >= 5 || !h.bossSpawn) return
    const j = h.bossSpawn(stone, owner)
    if (j < 0) return
    this.dreams.set(i, this.f.foes[j].instance)
    h.note('梦死', this.f.team[i].c.name + ' 被封入 ' + (j + 1) + ' 号墓碣')
  }
  private resolveDice(j: number, s: SecondBrain, h: Hooks) {
    const boss = this.f.foes[j]
    if (!s.wager) return
    for (const [i, score] of s.scores) {
      if (!this.f.life.alive(i)) continue
      const won = score > s.wager
      h.note('诡弈赌约', this.f.team[i].c.name + ' · ' + score + ' 对 ' + s.wager)
      if (won) {
        h.energy?.(i, this.f.team[i].cap)
        h.heroBonus(i, 50, 2)
      }
      if (score < s.wager) {
        h.afflictions.apply(
          i,
          { type: 'vulnerability', chance: 10000, turns: 2, value: 20 },
          '诡弈赌约',
          this.clock * 100 + i,
          boss.target.rawDamage,
        )
        this.f.boss.queue(
          j,
          single2((boss.brain as BossBrain).phase === 1 ? '败者退席' : '胜者通杀', '虚数', 5.7, 20, {
            target: i,
            effect: { type: 'imprison', chance: 100, turns: 1, value: 30 },
          }),
        )
      }
    }
    for (const k of this.own(j, die)) this.f.withdraw(k)
    s.wager = 0
    s.scores.clear()
  }
  private endFire(x: Opponent, s: SecondBrain, h: Hooks) {
    if (!s.burning) return
    s.burning = 0
    s.exposed = 1
    s.restart()
    if (!x.gauge.broken) {
      x.gauge.value = 0
      x.gap = shift(x.gap, -25)
    }
    h.point(5)
    h.note('熔火引擎', '次级燃烧解除，战技点回满，弱点击破恢复前易伤 50%')
  }
  recover() {
    const x = this.f.foe,
      s = brain(x)
    if (s && (s.id === sam || performers.has(s.id))) s.exposed = 0
    this.broken.delete(x.instance)
    if (x.pool) this.paid.delete(x.pool.controller.instance)
  }
  private blood(av: number, attacking: number, h: Hooks) {
    const living = this.f.livingEnemies().filter((k) => wolves.has(this.id(k)!))
    if (!living.length) return
    if (!this.timers.raging) {
      this.frenzy++
      const threshold = living.some((k) => this.id(k) === '2033010') ? 4 : 6
      if (this.frenzy < threshold) return
      this.timers.beginMoon()
      this.frenzy = 0
      for (const j of living) {
        const s = brain(this.f.foes[j])!
        if (this.f.foes[j].gauge.broken) continue
        s.moon = 1
        s.enraged = 0
        s.rage = 3
      }
      h.note('月狂', '步离人进入月狂，持续窗口按 100 行动值拟合')
      return
    }
    for (const j of living) {
      const x = this.f.foes[j],
        b = brain(x)!
      if (b.id !== '2034010' || !b.moon || x.gauge.broken) continue
      b.rage += j === attacking ? 2 : 1
      if (b.rage >= 8) {
        b.rage = 0
        this.f.boss.queue(
          j,
          single2('贪狼逐驰，血色临照', '雷', 5, 15, {
            effect: { type: 'fear', value: 0, chance: 100, turns: 1 },
          }),
        )
      }
    }
  }
  before(m: BossMove, target: number, h: Hooks) {
    const f = this.f,
      x = f.foe,
      s = brain(x)
    if (!s) return
    this.clock++
    this.priorShield.clear()
    if (s.id === '3003020')
      f.life.shield.forEach((n, i) => {
        if (n > 0) this.priorShield.add(i)
      })
    if (s.exposed && ['3003010', '3003020'].includes(s.id)) s.exposed--
    if (m.name === 'DHGDR-次级燃烧') {
      s.burning = 5
      s.exposed = 0
    } else if (s.id === sam && s.burning && m.kind !== 'prepare') {
      x.hp = Math.max(1, x.hp - x.target.hp * 0.01)
    }
    if (m.name === '束身天除') this.timers.prepare(x, false)
    if (m.name === '风胄雷鞮') {
      s.hidden = true
      this.timers.prepare(x, true)
    }
    if (m.name === '席卷乾圜，气吞坤矩') {
      s.hidden = false
      const parts = f.foes.filter((t) => t.owner === x.instance && t.hp > 0 && !t.gauge.broken)
      const claw = parts.some((t) => t.target.enemyId === '2032050')
      m.mult = (claw ? 4.8 : 3.6) * (1 + 0.25 * parts.length)
      m.note = '未击破部件 ' + parts.length + ' 个，按部件共鸣伤害与 25% 增幅近似'
      this.timers.discharge(x)
    }
    if (m.name === '使者带锁链') s.chosen = [target]
    if (m.name === '笼中传福音') {
      const ids = s.chosen.filter((i) => f.life.alive(i))
      if (ids.length) m.divided = ids
      s.chosen = []
    }
    if (m.name === '使你福杯满溢') {
      const code = m.effect?.type === 'feastWind' ? 'feastShock' : 'feastWind'
      for (const i of this.players())
        this.effect(
          i,
          { type: code, chance: 100, turns: 2, value: s.id === '3003051' ? 0.9 : 1.2, maxStacks: 3 },
          h,
          120 + i,
        )
    }
    if (m.name === '光明消歇') {
      s.dream = 'day'
      s.marks = 0
    }
    if (m.name === '步入良夜') {
      s.chosen = []
      s.dream = 'night'
      for (const i of this.players()) h.energy?.(i, f.team[i].cap)
    }
    if (m.name === '如水逝于水中') {
      const chosen = s.chosen.filter((i) => f.life.alive(i) && !this.asleep(i))
      const victims = chosen.length
        ? chosen
        : this.players()
            .map((i) => ({ i, order: s.roll(500 + i) }))
            .sort((a, b) => a.order - b.order)
            .slice(0, 2)
            .map((t) => t.i)
      s.dream = null
      s.chosen = []
      for (const i of victims) this.bury(f.index, i, h)
    }
    if (m.name === '诡弈赌约') this.resolveDice(f.index, s, h)
    if (m.name === '连坐，尝尝焦训！' || m.name === '体罚，尝尝蕉训！')
      this.effect(target, { type: 'slow', chance: 50, value: 20, turns: 2 }, h, 201)
    if (m.name === '点数喷泉') for (const i of this.players()) h.energy?.(i, -10)
    if (m.name === '惊喜综艺' || m.name === '蕉喜假期') h.energy?.(target, f.team[target].cap * 0.5)
    if (m.name === '惊吓播报' || m.name === '蕉吓学期') {
      for (const i of this.players()) h.energy?.(i, m.name === '惊吓播报' ? -0.2 * f.team[i].cap : -15)
    }
    if (m.name === '好猴来了有学分') h.point(2)
    if (m.name === '坏猴来了记大过') h.point(-1)
    if (m.name === '下课铃，冲冲冲!') for (const i of this.players()) h.advance(i, 50)
    if (m.name === '上课铃，都坐好！')
      for (const k of f.livingEnemies()) f.foes[k].gap = shift(f.foes[k].gap, 50)
    if (m.name === '猴啊，假期活动！') for (const i of this.players()) h.heroAttack?.(i, 20, 2)
    if (m.name === '不猴，紧急补课！') {
      const candidates = f.livingEnemies().filter((k) => k !== f.index && monkeys.has(this.id(k)!))
      const other = this.choose(candidates, 10)
      if (other != null) {
        const t = brain(f.foes[other])!
        t.favorable = false
        t.study = 1
      }
      s.study = 1
    }
    if (m.name === '起床铃声') for (const j of f.livingEnemies()) if (j !== f.index) f.foes[j].gap = 0
    if (m.name === '为你洗去一切罪') {
      const ratio = s.id === '3003051' ? 1 : 1.25
      for (const i of this.players()) {
        const amount = h.afflictions.detonateAndClear(i)
        if (amount > 0) h.heroHit(i, amount * ratio, m.name)
      }
    }
    if (m.special === 'festival') {
      h.point(-1)
      for (const i of this.players()) h.energy?.(i, -15)
      for (const actor of f.foes) {
        const b = brain(actor)
        if (b && monkeys.has(b.id)) b.favorable = false
      }
    }
  }
  after(m: BossMove, target: number, h: Hooks, frame?: Partial<Frame>) {
    const f = this.f,
      x = f.foe,
      s = brain(x)
    if (m.kind !== 'prepare' && m.name !== '贪狼逐驰，血色临照') this.blood(h.av, f.index, h)
    if (!s) return
    if (beastParts.has(s.id) && m.kind !== 'prepare') s.resonating = false
    if (m.name === '席卷乾圜，气吞坤矩') {
      const live = f.foes.filter((t) => t.owner === x.instance && t.hp > 0 && !t.gauge.broken)
      for (const i of this.players()) {
        if (live.some((t) => t.target.enemyId === '2032040'))
          this.effect(i, { type: 'wrath', chance: 100, value: 0, turns: 1 }, h, 50 + i)
        if (live.some((t) => t.target.enemyId === '2032060'))
          this.effect(i, { type: 'weaken', chance: 100, value: 20, turns: 2 }, h, 80 + i)
      }
    }
    if (m.name === '烈焰爆炒') s.heat = 0
    if (m.name === '桶的磨砺') x.power += 100
    if (m.name === '浮名加封' && !this.crowns.has(x.instance)) {
      const k = f
        .livingEnemies()
        .find((k) => k !== f.index && this.id(k) !== '3012040' && !this.crowns.has(f.foes[k].instance))
      if (k != null) {
        const victim = f.foes[k]
        this.crowns.set(x.instance, victim.instance)
        h.clearControl?.(k)
        victim.gauge.clearControlAndBreak()
        victim.gauge.value = victim.gauge.max
        victim.target.weaknesses = [
          ...new Set([...victim.target.weaknesses, '物理' as const, '火' as const]),
        ]
        victim.gauge.replaceNatural(victim.target.weaknesses)
      }
    }
    if (m.name === '镜像认同') {
      const sample = f
        .livingEnemies()
        .find(
          (j) =>
            j !== f.index &&
            this.id(j) !== '3012010' &&
            !f.foes[j].profileBoss?.boss &&
            !f.foes[j].pool &&
            !!f.foes[j].brain,
        )
      if (sample != null) {
        const role = f.foes[sample]
        const id = role.brain!.id
        x.brain =
          role.brain instanceof BossBrain
            ? new BossBrain(id, f.cfg.seed, f.sample, x.instance)
            : new EnemyBrain(id, f.cfg.seed, f.sample, x.instance)
        h.note('镜像认同', '复制 ' + role.profile?.name + ' 的技能，保留面板')
      }
    }
    if (m.name === '对赌时刻' || m.name === '豪赌盛宴') {
      s.wager = m.name === '对赌时刻' ? 2 + Math.floor(s.roll(2) * 8) : 4 + Math.floor(s.roll(2) * 6)
      const ids = m.name === '对赌时刻' ? [target] : this.players()
      for (const i of ids) {
        s.scores.set(i, 0)
        h.advance(i, 100)
      }
      if (m.name === '对赌时刻') for (const i of this.players()) if (i !== target) h.delay?.(i, 70)
      h.note('对赌时刻', '砂金目标点数 ' + s.wager + ' · 抽样分布拟合')
    }
    if (s.id === '3002010' || monkeys.has(s.id)) s.favorable = false
    if (s.id === '3013010') s.stack = Math.min(5, s.stack + 1)
    if (s.id === '3003020') {
      const times =
        m.reflected ?? frame?.victims?.filter((hit) => this.priorShield.has(hit.target)).length ?? 0
      for (let n = 0; n < times; n++) {
        s.exposed = 2
        h.collateral(f.index, x.target.hp * 0.08, '甜猿泰山 · 护盾反弹')
        if (x.hp <= 0) break
      }
    }
    if (m.special === 'concert') {
      for (const i of this.players()) {
        this.effect(
          i,
          {
            type: s.roll(20 + i) < 0.5 ? 'feastWind' : 'feastShock',
            chance: 120,
            turns: 2,
            value: 0.9,
            maxStacks: 3,
          },
          h,
          20 + i,
        )
        this.effect(i, { type: 'dream', chance: 50, turns: 1, value: 0 }, h, 50 + i)
      }
    }
    if (m.special === 'festival')
      for (const i of this.players())
        this.effect(i, { type: 'burn', chance: 110, turns: 2, value: 0.5 }, h, 80 + i)
  }
  private effect(i: number, e: Parameters<Hooks['afflictions']['apply']>[1], h: Hooks, k: number) {
    const x = this.f.foe
    h.afflictions.apply(
      i,
      { ...e, chance: e.chance * (1 + Math.max(0, this.f.cfg.enemyLevel - 50) * 0.008) },
      x.instance + '-' + e.type,
      this.clock * 100 + k,
      x.target.rawDamage,
    )
  }
  command(
    i: number,
    action: Action,
    targets: number[],
    spCost: number,
    h: Hooks,
    damage: Damage2[] = [],
    specialCost = spCost,
  ) {
    const f = this.f
    for (const j of f.livingEnemies()) {
      const x = f.foes[j],
        s = brain(x)
      if (!s) continue
      if (s.id === '2034010' && targets.includes(j)) h.afflictions.clearFear(i)
      if (s.id === sam && s.burning > 0) {
        if (spCost > 0) {
          const base = 10 * (f.cfg.enemyLevel + 20)
          h.lose?.(i, (1.6 * x.target.rawDamage * base) / (base + f.life.defense(i)), '熔火垓心')
        }
        if (specialCost > 0 && targets.length) {
          s.burning = Math.max(0, s.burning - specialCost)
          for (const d of damage) {
            const amount = (d.damage + (d.bonus ?? 0) + (d.instant ?? 0)) * 0.3
            if (amount > 0 && f.foes[d.index]?.hp > 0)
              h.collateral(d.index, amount, '熔火垓心 · 固定附伤')
          }
          if (!s.burning && x.hp > 0) {
            s.burning = 1
            this.endFire(x, s, h)
          }
        }
      }
      if (s.id === gambler && s.wager && s.scores.has(i)) {
        for (const k of new Set(targets))
          if (this.id(k) === die && f.foes[k].owner === x.instance) {
            const draw = 1 + Math.floor(6 * roll(f.cfg.seed, f.sample, -2080, ++this.dieOrdinal, k))
            s.scores.set(i, (s.scores.get(i) ?? 0) + draw)
            h.note('掷骰', f.team[i].c.name + ' · ' + draw + ' 点')
          }
      }
      if (s.id === dreamId && action !== 'follow' && !x.gauge.broken) {
        if (s.dream === 'day' && ++s.marks >= 3) {
          s.dream = null
          this.bury(j, i, h)
        } else if (s.dream === 'night' && s.chosen.length < 2 && !s.chosen.includes(i)) s.chosen.push(i)
      }
      if (s.id === '2034010' && s.moon && targets.length && !x.gauge.broken) {
        s.rage = Math.max(0, s.rage - 1)
        if (!s.rage) {
          x.gauge.value = Math.max(0, x.gauge.value - 60)
          x.gap = shift(x.gap, -25)
          if (x.gauge.broken) {
            s.moon = 0
            x.breakAV ??= h.av
            f.breakAV ??= h.av
          }
          s.rage = 3
          h.note('怒意清空', '呼雷韧性减少 60')
        }
      }
    }
  }
  heroTurn(_i: number, _h: Hooks) {}
  onHeroEnd(i: number, h: Hooks) {
    for (const j of this.f.livingEnemies()) {
      const x = this.f.foes[j],
        s = brain(x)
      if (s?.id === gambler && s.wager && s.scores.has(i) && (x.brain as BossBrain).phase === 1)
        this.resolveDice(j, s, h)
    }
  }
  struck(i: number, h: Hooks) {
    const f = this.f,
      x = f.foe,
      s = brain(x)
    if (x.hp <= 0) return
    if (!s) {
      if (x.gauge.broken) this.removeCrown(x.instance, h)
      return
    }
    if ((s.id === '3003030' || s.id === '3003031') && s.charging && !s.chosen.includes(i) && i >= 0)
      s.chosen.push(i)
    if (x.gauge.broken && monkeys.has(s.id)) s.study = 0
    if (s.id === '3002010') s.favorable = !s.favorable
    if (monkeys.has(s.id) && s.study === 0) s.favorable = true
    if (s.id === '3002030') x.power = Math.min(200, x.power + 50)
    if (s.id === '3002050') {
      if (!x.gauge.natural(f.team[i].c.element) && x.target.weaknesses.length < 2) {
        x.target.weaknesses = [
          ...x.target.weaknesses,
          f.team[i].c.element as (typeof x.target.weaknesses)[number],
        ]
        x.gauge.replaceNatural(x.target.weaknesses)
      }
      if (x.gauge.broken) h.collateral(f.index, x.hp, '桶的信条')
    }
    if (s.id === '3003010' && ++s.heat >= 6) {
      if (s.charging) {
        s.interrupt()
        s.exposed = 2
        for (const j of f.livingEnemies())
          h.collateral(j, x.target.hp * (j === f.index ? 0.05 : 0.3), '厨房事故')
      } else x.gap = 0
    }
    for (const [source, victim] of this.crowns) {
      if (x.instance !== victim) continue
      if (x.gauge.broken) this.removeCrown(victim, h)
      else x.hp = Math.min(x.target.hp, x.hp + x.target.hp * 0.35)
    }
    if (x.gauge.broken && !this.broken.has(x.instance)) {
      this.broken.add(x.instance)
      if (s.id === sam && s.burning) this.endFire(x, s, h)
      if (s.resonating) {
        s.resonating = false
        for (const hero of this.players()) h.advance(hero, 50)
        h.note('共鸣击破', '我方全体行动提前，幅度按 50% 拟合')
      }
      if (s.id === '2035010' || beastParts.has(s.id)) x.gap = shift(x.gap, -50)
      if (s.id === '3012020' || s.id === '3013010') x.gap = shift(x.gap, -50)
      if (performers.has(s.id) && x.pool?.hidden) {
        const members = f.foes.filter((t) => t.pool === x.pool)
        if (members.every((t) => t.gauge.broken) && !this.paid.has(x.pool.controller.instance)) {
          this.paid.add(x.pool.controller.instance)
          for (const t of members) {
            const b = brain(t)
            if (b) b.exposed = 1
            t.gap = shift(t.gap, -50)
          }
          h.collateral(f.index, x.target.hp * 0.15, '律落，天民和鸣 · 全体击破')
        }
      }
    }
  }
  private removeCrown(victim: number, h: Hooks) {
    for (const [source, host] of this.crowns)
      if (host === victim) {
        this.crowns.delete(source)
        const j = this.f.foes.findIndex((t) => t.instance === source && t.hp > 0)
        if (j >= 0) h.collateral(j, this.f.foes[j].hp, '本真沉沦')
      }
  }
  defeated(j: number, h: Hooks, action?: Action | 'dot' | 'bonus' | 'chain') {
    if (this.id(j) === '3002020') {
      if (action === 'basic' || action === 'dot' || action === 'ult') h.point(2)
      if (action === 'skill' || action === 'follow' || action === 'ult')
        for (const i of this.players()) h.energy?.(i, 20)
    }
    const x = this.f.foes[j]
    this.removeCrown(x.instance, h)
    for (const [i, instance] of this.dreams)
      if (instance === x.instance) {
        this.dreams.delete(i)
        this.f.life.restore(i, this.f.life.max[i] * 0.5)
        h.energy?.(i, this.f.team[i].cap)
        h.note('惊醒无声的长眠', this.f.team[i].c.name + ' 脱离梦死，恢复量待核')
      }
  }
}
