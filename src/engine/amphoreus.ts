import { techniques } from './techniques'
// 翁法罗斯跨动作状态。索引对应四名角色；忆灵按主人的槽位绑定，生命周期按实例单独结算。
import type { Unit } from './model'
import { auto3Poem, auto3Recipient, auto3Skill, auto3Target } from './auto3'
import type { Action, EncounterState, Follow } from './encounter'
import type { Choice } from './specialists'
import type { HitInput } from './hits'
import type { Loadout } from './loadout'
import { val, pct, has } from './starNotes'
import { MemoField, Spirit, Timed3, type Stat3, memoNames } from './memosprite'
import { roll, shift } from './math'
import { favorableProc } from './optimistic'

type Hooks = {
  supportTarget?: (owner: number) => number | undefined
  protocolCD?: () => number
  charge: (i: number, n: number) => void
  scaled: (i: number, n: number) => void
  regeneration: (i: number) => number
  point: (n: number) => void
  sp: () => number
  advance: (i: number, n: number) => void
  advanceAll: (n: number, exclude?: number) => void
  speed: (i: number) => number
  atk: (i: number) => number
  cd: (i: number) => number
  impact: (i: number) => number
  fillStacks: (i: number) => void
  focus: (j: number) => void
  clean: (i: number, j: number) => void
  clear: (i: number) => void
  note?: (a: string, b: string) => void
  inflict: (i: number) => void
  direct: (i: number, name: string, raw: number, element?: string, ignoreCrit?: boolean) => number
  oceanEcho: (trigger: string) => void
  trueDamage: (i: number, name: string, n: number) => void
  dot: (i: number, ratio: number) => void
  fixed: (i: number, loss: number, el: string) => void
}
type Row = {
  index: number
  count: number
  delay: number
  damage?: number
  instant?: number
  bonus?: number
}
export type Move3 = Choice &
  Pick<HitInput, 'pattern' | 'lossSplit' | 'universal'> & {
    cost?: number
    factor?: number
    boosted?: boolean
    buffTo?: number
    approximate?: boolean
    pen?: number
    nightSpent?: number
    deferAttack?: boolean
    hpScale?: boolean
    flat?: number
    memo?: Spirit
    basic?: boolean
    kind?: 'skill' | 'joint' | 'talent'
    turn?: boolean
    actual?: Action
    tag?: string
    copy?: boolean
    disclosed?: boolean
    reading?: number
    aim?: number
    offField?: boolean
    oceanBasic?: boolean
    renewBody?: boolean
    forceCrit?: boolean
  }
export type Extra3 = Follow & { third: Move3 }
class Opponent3 extends Timed3 {
  read = 0
  weak = new Map<string, number>()
  used = false
}
const elements = ['量子', '雷', '火', '物理', '风', '冰', '虚数']
const wide = { all: true, splash: 1 }
const equal = (n: number) => Array<number>(n).fill(1 / n)
export const specialResource = (id: string) =>
  id === '1506' ||
  id === '1511' ||
  id === '1407' ||
  id === '1408' ||
  id === '1415' ||
  id === '1308' ||
  id === '1220'
const heirs = new Set(
  '8007 1402 1403 1404 1407 1405 1409 1406 1408 1410 1412 1413 1414 1415'.split(' '),
)
export class Amphoreus {
  readonly memo: MemoField
  readonly ally: Timed3[]
  private slots: Record<string, number>
  private enemies = new Map<number, Opponent3>()
  private empty = new Opponent3()
  private jobs: Extra3[] = []
  private serial = 0
  private opened = false
  private firstMem = true
  private chargeRem = 0
  private memoryRefund = true
  private countDown = Infinity
  private seam = -1
  private kept = 0
  private weave = 0
  private flowers = new Map<number, number>()
  private thorns = 0
  private flames = 0
  private dragonScale = 0
  private finalBreath = false
  private exploding?: Spirit
  private volley = 0
  private dragonReturn = false
  private dragonActs = 0
  private healBank = 0
  private needHealing = new Set<number>()
  private healing = false
  private dark = 0
  private memoria = 0
  private lastNight = -1
  private nightLock = false
  private future = new Set<number>()
  private contributors = new Set<number>()
  private poetry = new Set<number>()
  private story = 0
  private chapters = 0
  private truth = 0
  private earth = 0
  private heaven = 0
  private drakeGift = false
  private epic = 0
  private inspiration = 0
  private solution = 0
  private fieldUses = new Set<number>()
  private pursuitStacks = 0
  private feud = false
  private rage = 0
  private lives = 3
  private received = 0
  private charging = false

  private sageRefund = true
  private study = 0
  private patron = -1
  private ledger = 0
  private cash = 0
  private swipe = true
  private fires = 0
  private power = 0
  private bodyTimer = Infinity
  private bodyTurns = 0
  private extraPillarTurn = false
  private bodySpeed = 0
  private counter = 0

  private kills = 0
  private baseExtraSpeed(i: number) {
    const u = this.team[i]
    return u.c.spd * (has(u, 1) ? Math.min(0.84, 0.66 + 0.015 * this.kills) : val(u, 'ult', 2))
  }
  private healSpark = false

  private resonance = 0
  private resonanceEarned = 0
  private sword = false
  private swordUlt = 0
  private swordRelease = true
  private arrows = 1
  private shots = 0
  private echoes = new Map<number, number>()
  private merit = -1
  private meritCharge = 0
  private meritFirst = true
  private meritHits = 0
  private companion = -1
  private drakeTimer = Infinity
  private empowered = 0
  private partner = -1
  private dahliaReady = true
  private petals = 0
  private shapeLoss = new Set<number>()
  private technique: Set<string>
  private targets = new Map<number, number>()

  constructor(
    private team: Unit[],
    private f: EncounterState | null,
    private h: Hooks,
    private load: Loadout,
    private states: { gap: number; energy: number }[],
    private seed: number,
    private sample: number,
    private carry: number,
    tech: string[],
    private smart = false,
  ) {
    this.slots = Object.fromEntries(team.map((u, i) => [u.id, i]))
    this.ally = team.map(() => new Timed3())
    this.technique = new Set(tech)
    this.memo = new MemoField(
      team,
      load,
      {
        alive: (i) => this.alive(i),
        hpMax: (i) => this.max(i),
        hpRatio: (i) => this.f?.life.fraction(i) ?? 1,
        speed: h.speed,
        gain: h.scaled,
        loss: (m, n, k) => this.loss(m.owner, n, k, m),
        heal: (m, s, n, x) => this.heal(s, m.owner, x, n, m),
        presence: (joined) => this.f?.boss.memo3(joined),
        retire: (m) => this.retire(m),
        note: h.note,
      },
      seed,
      sample,
    )
  }
  private get life() {
    return this.f?.life
  }
  private alive(i: number) {
    return !!this.team[i] && (!this.life || this.life.alive(i))
  }
  private owner(id: string) {
    const i = this.slots[id]
    return i !== undefined && this.alive(i) ? i : -1
  }
  private e(id: string, n = 0) {
    const i = this.slots[id]
    return i !== undefined && this.alive(i) && has(this.team[i], n)
  }
  private unit(id: string) {
    return this.team[this.slots[id]]
  }
  private max(i: number) {
    return this.life?.max[i] ?? this.team[i]?.hp ?? 1
  }
  private get key() {
    return this.f?.foe.instance ?? -1
  }
  private get o() {
    return this.enemies.get(this.key) ?? this.empty
  }
  private get n() {
    return Math.max(1, this.f?.aliveCount ?? 1)
  }
  private get scholars() {
    return this.team.filter((u) => u.c.path === '智识').length
  }
  private get memoryCount() {
    return this.team.filter((u) => u.c.path === '记忆').length
  }
  private get transform() {
    return this.bodyTurns > 0 && this.slots['1408'] != null
  }
  private on(id: string, label: string) {
    const i = this.owner(id)
    return i >= 0 && this.ally[i].has(label)
  }
  private spirit(id: string) {
    return this.memo.get(this.owner(id))
  }
  private at(i: number) {
    return this.ally[i]
  }
  private get cast() {
    return this.spirit('1407')
  }
  private get night() {
    return this.spirit('1413')
  }
  private get rain() {
    return this.on('1409', '雨过天晴')
  }
  private get zone() {
    return this.on('1403', '缇宝结界')
  }
  private get vow() {
    return this.meritCharge >= 6 && this.e('1412')
  }
  private get memory() {
    return this.spirit('8007')
  }
  private lands(i: number, p = 1, event?: 'cipherVulnerability' | 'sirenVulnerability') {
    const chance = p * (1 + this.team[i].ehr / 100) * (1 - (this.f?.resistance ?? 0) / 100)
    const draw = roll(this.seed, this.sample, -718, this.serial++, 840)
    return event ? favorableProc(this.f?.cfg, event, chance, draw) : draw < chance
  }
  private index(key: number) {
    return this.f?.foes.findIndex((x) => x.instance === key && x.hp > 0) ?? -1
  }
  private target(j: number) {
    return this.enemies.get(this.f?.foes[j]?.instance ?? -1)
  }
  private all(cb: (j: number) => void) {
    if (!this.f) return
    const old = this.f.index
    for (const j of this.f.livingEnemies()) {
      this.h.focus(j)
      cb(j)
    }
    this.h.focus(old)
  }
  private living() {
    return this.team.flatMap((_, i) =>
      this.alive(i) && !this.absent(i) && !this.f?.boss.gripped(i) ? [i] : [],
    )
  }
  private best(i: number) {
    const available = this.living().filter((k) => k !== i)
    if (!this.smart && available.length) {
      const preferred = auto3Recipient(this.team, i, available, this.carry)
      if (preferred !== undefined && preferred >= 0) return preferred
    }
    return available.includes(this.carry) && this.team[this.carry].p.role === '输出'
      ? this.carry
      : (available.sort(
          (a, b) =>
            Number(this.team[b].p.role === '输出') - Number(this.team[a].p.role === '输出') ||
            this.team[b].atk - this.team[a].atk,
        )[0] ?? i)
  }
  private partnerFor() {
    const i = this.owner('1321')
    return (
      this.living()
        .filter((k) => k !== i)
        .sort((a, b) => this.team[b].break - this.team[a].break)[0] ?? -1
    )
  }
  private group(k: string, t: number, v: Stat3, except = -1) {
    for (const i of this.living()) if (i !== except) this.at(i).set(k, t, v)
    for (const m of this.memo.all()) if (!m.outside) m.buff.set(k, t, v)
  }
  private charge(id: string, n: number) {
    const i = this.owner(id)
    if (i >= 0) this.h.scaled(i, n)
  }
  tribbieEnergy(attacker: number, targets: number) {
    if (this.team[attacker].id !== '1403') this.charge('1403', targets * 1.5)
  }
  private advance(id: string, n: number) {
    const i = this.owner(id)
    if (i >= 0) this.h.advance(i, n)
  }
  private queue(i: number, name: string, m: Move3, first = false) {
    if (!this.alive(i)) return
    const job: Extra3 = {
      slot: i,
      name,
      mult: m.mult ?? 0,
      hits: m.hits?.length ?? 1,
      energy: m.energy ?? 0,
      bonus: 0,
      cd: 0,
      targetIndex: m.aim ?? this.f?.index,
      third: { label: name, actual: 'skill', cost: 0, energy: 0, ...m },
    }
    if (first) this.jobs.unshift(job)
    else this.jobs.push(job)
  }
  get queuedMemoUltimate() {
    const move = this.jobs[0]?.third
    return move?.memo?.id === '8007' && move.kind === 'talent'
  }
  next() {
    // 受击、击杀及装备回能也会经过这个时点。只修改路程，不在攻击分段中插入行动。
    if (this.swordRelease && this.resonance) this.releaseSword()
    while (this.jobs.length) {
      const x = this.jobs.shift()!
      if (!this.alive(x.slot)) continue
      const m = x.third.memo
      if (m && this.memo.get(x.slot) !== m && x.third.tag !== '龙息终结') continue
      return x
    }
  }
  private memoJob(m: Spirit, name: string, move: Move3, first = false) {
    this.queue(m.owner, name, { memo: m, kind: 'skill', turn: true, actual: 'skill', ...move }, first)
  }
  private summon(i: number, fraction = 1) {
    const old = this.memo.get(i)
    const m = this.memo.spawn(i, fraction)
    if (old) return m
    this.future.add(i + 4)
    switch (m.id) {
      case '8007':
        m.charge = 50 + (this.firstMem ? 40 : 0)
        this.firstMem = false
        break
      case '1402':
        m.charge = this.kept
        break
      case '1407':
        this.flames = 0
        this.dragonActs = 0
        this.group('死龙降临', 3, { bonus: 10 })
        this.thorns = this.e('1407', 2) ? 2 : 0
        if (this.thorns) {
          this.dragonReturn = true
          this.h.advance(i, 100)
        }
        break
      case '1409':
        this.h.scaled(i, this.at(i).has('曾召唤小伊卡') ? 15 : 45)
        this.at(i).set('曾召唤小伊卡', 999)
        break
      case '1415':
        for (const j of this.living()) this.h.clear(j)
        this.story = 1
        break
    }
    this.resize()
    return m
  }
  private retire(m: Spirit) {
    const i = m.owner
    this.needHealing.delete(i + 4)
    if (m.id === '1402') {
      this.at(i).clear('浪漫')
      this.at(i).clear('诗篇回能')
      this.kept = Math.min(1, m.charge)
      this.countDown = Infinity
      this.h.scaled(i, 20)
      this.seam = -1
    }
    if (m.id === '8007') this.h.advance(i, 25)
    if (m.id === '1409') {
      this.h.advance(i, 30)
      this.needHealing.clear()
    }
    if (m.id === '1413') this.nightLock = false
    if (m.id === '1407' && this.exploding !== m) this.detonate(m, false)
  }
  private detonate(m: Spirit, active: boolean) {
    const i = m.owner
    const n = has(this.team[i], 6) ? 9 : 6
    if (active) this.exploding = m
    this.memoJob(
      m,
      '死龙 · 离场冲击',
      {
        kind: 'talent',
        tag: '龙息终结',
        turn: false,
        bonus: active ? Math.min(180, this.volley * 30) : 0,
        // 主动尾爆时境界仍在场，仅被动退场需要补回已移除的减抗。
        pen: active ? 0 : pct(this.team[i], 'ult', 3),
        flat: this.max(i) * (val(this.team[i], 'm06') + this.dragonScale) * n,
        hits: equal(n),
        lossSplit: equal(n),
        pattern: { bounce: n, random: true, loss: 5 },
        toughness: n * 5,
        universal: has(this.team[i], 6) ? 1 : 0,
      },
      true,
    )
  }
  supportRatio(i: number) {
    return this.at(i).has('迷迷的声援') ? (this.targets.get(i) ?? 28) / 100 : 0
  }
  private addMem(n: number) {
    const m = this.memory
    if (!m || m.charge >= 100) return
    m.charge = Math.min(100, m.charge + n)
    if (m.charge >= 100) {
      m.gap = 0
      this.h.note?.('迷迷充能完成', '下一次行动施放声援')
    }
  }
  energy(i: number, n: number) {
    if (this.memory && n > 0 && !specialResource(this.team[i].id)) {
      this.chargeRem += n
      const count = Math.floor((this.chargeRem + 1e-8) / 10)
      if (count) {
        this.chargeRem -= 10 * count
        this.addMem(count)
      }
    }
  }
  private addNight(n: number) {
    if (!this.e('1413')) return
    this.memoria += n + (this.e('1413', 2) ? 2 : 0)
    if (this.memoria >= 16) {
      this.h.clear(this.owner('1413'))
      if (!this.nightLock && this.night) {
        this.night.gap = 0
        this.nightLock = true
      }
    }
  }
  private remember(n: number) {
    const i = this.owner('1415')
    if (i < 0) return
    this.states[i].energy = Math.min(27, this.states[i].energy + n)
    if (this.states[i].energy >= this.ultCost(i)) this.h.clear(i)
  }
  private addFire(n: number) {
    if (!this.e('1408') || this.transform) return
    const i = this.slots['1408']
    this.fires = Math.min(this.e('1408', 6) ? Infinity : 15, this.fires + n)
    this.states[i].energy = Math.min(this.fires, 12)
  }
  private sprout(n: number) {
    const i = this.owner('1407')
    if (i < 0 || n <= 0) return
    if (this.cast) this.cast.hp = Math.min(this.cast.max, this.cast.hp + n)
    else this.states[i].energy = Math.min(this.poetry.has(i) ? 68000 : 34000, this.states[i].energy + n)
  }
  enemyAction() {
    this.weave = 0
  }
  enemyHit(i: number) {
    if (i === this.owner('1408')) this.addFire(1)
  }
  private recordResonance(n: number) {
    this.resonance += n
    this.resonanceEarned += n
  }
  private gainMerit(n: number) {
    if (this.merit < 0) return
    const before = this.meritCharge
    this.meritCharge = Math.min(8, before + n)
    if (before < 6 && this.meritCharge >= 6) {
      this.h.clear(this.merit)
      this.h.note?.('军功晋升', '下一次对敌战技触发奇袭')
    }
  }
  private command(i: number, j: number) {
    if (j !== this.merit) {
      this.meritCharge = 0
      if (this.merit >= 0) this.at(this.merit).clear('律法')
      if (this.poetry.has(i)) this.at(j).set('律法', 999, { cd: pct(this.unit('1415'), 'm23') })
    }
    this.merit = j
    this.gainMerit(1)
    for (const k of new Set([i, j])) this.at(k).set('军功提速', 3, { spd: 20 })
    if (this.e('1412', 1)) this.h.charge(j, 2)
  }
  private appoint(i: number, j: number) {
    this.companion = j
    if (!Number.isFinite(this.drakeTimer)) this.drakeTimer = 10000 / 165
    this.drakeShield(i, false)
  }
  private drakeShield(i: number, passive: boolean) {
    if (!this.life) return
    const u = this.team[i],
      atk = this.h.atk(i),
      max = atk * val(u, 'skill') + val(u, 'skill', 1)
    const n = passive
      ? (atk * val(u, 'talent') + val(u, 'talent', 1)) *
        ((this.empowered || this.drakeGift) && has(u, 2) ? 2 : 1) *
        (this.drakeGift ? val(this.unit('1415'), 'm25', 4) : 1)
      : max
    const min = this.living().sort((a, b) => this.life!.shield[a] - this.life!.shield[b])[0]
    for (const j of this.living())
      this.life.drake(i, j, n + (passive && j === min ? atk * 0.05 + 100 : 0), max * 3)
    for (const m of this.memo.all()) this.memo.shield(m.owner, i, n, 3, max * 3)
  }
  private healAll(i: number, amount: number, tag: 'skill' | 'ult' | 'talent', skip = -1) {
    for (const k of this.living()) if (k !== skip) this.life?.heal(i, k, amount, tag)
    for (const m of this.memo.all())
      if (i !== m.owner || (m.id !== '1409' && m !== this.exploding))
        this.memo.restore(m.owner, amount * (1 + (this.team[i].heal + this.healBonus(i)) / 100), i)
  }
  private resize() {
    if (!this.life) return
    for (let j = 0; j < this.team.length; j++) this.life.resize(j)
    const song = this.spirit('1415')
    if (song) {
      song.max = this.max(song.owner)
      song.hp = song.max * this.life.fraction(song.owner)
    }
  }
  private dahlia(n: number) {
    const i = this.owner('1321')
    if (i < 0) return
    this.group('共舞', n, { be: 0.24 * this.h.impact(i) + 50 }, i)
  }
  private shell(i: number) {
    if (this.feud) return
    this.feud = true
    this.rage = Math.max(0, this.rage - 100)
    this.resize()
    this.life?.heal(i, i, this.max(i) * val(this.team[i], 'talent'), 'talent')
    this.h.advance(i, 100)
  }
  private wrath(n: number) {
    if (!this.e('1404') || this.charging) return
    const i = this.slots['1404'],
      cost = this.e('1404', 6) ? 100 : 150
    this.rage = Math.min(200, this.rage + n)
    if (!this.feud && this.rage >= 100) this.shell(i)
    if (this.feud && this.rage >= cost && !this.jobs.some((x) => x.third.tag === '弑神')) {
      this.rage -= cost
      this.autoSmash(i)
    }
  }
  private autoSmash(i: number, bonus = 0) {
    this.queue(i, '血仇 · 弑神登神', {
      aim: this.smart ? undefined : this.aim('1404', 'skill'),
      tag: '弑神',
      hpScale: true,
      hits: equal(2),
      approximate: true,
      mult: pct(this.team[i], '11') + (this.e('1404', 1) ? 30 : 0),
      cd: bonus,
      pattern: this.e('1404', 1) ? { ...wide, loss: 20 } : { splash: 0.6, loss: 20 },
      toughness: 30,
      energy: 10,
    })
  }
  open() {
    for (const [i, u] of this.team.entries()) {
      if (!this.alive(i)) continue
      const id = u.id,
        tech = this.technique.has(id),
        b = this.at(i)
      switch (id) {
        case '1401':
          this.inspiration = Number(has(u, 2))
          break
        case '1402':
          this.states[i].energy = Math.max(u.cap * 0.5, this.states[i].energy)
          if (tech) this.summon(i)
          break
        case '8007':
          this.h.advance(i, 30)
          break
        case '1403':
          this.h.scaled(i, 30)
          if (tech) b.set('神启', 3)
          break
        case '1404':
          if (has(u, 6)) this.shell(i)
          if (tech) this.wrath(50)
          break
        case '1407':
          this.states[i].energy = 0
          if (tech) this.summon(i, 0.5)
          else this.sprout(10200)
          break
        case '1409':
          if (tech) {
            this.group('晴日', 2, { hpPct: 20 })
            this.resize()
            this.healAll(i, this.max(i) * 0.3 + 600, 'talent')
          }
          break
        case '1408':
          this.fires = 0
          this.addFire(1 + 6 * Number(has(u, 6)))
          b.set('创世', 999, { atkPct: 50 })
          if (tech) {
            for (const k of this.living()) if (k !== i) this.h.charge(k, 25)
            this.power = 2
            this.h.point(1)
          }
          break
        case '1014':
          this.states[i].energy = Math.max(0.6 * u.cap, this.states[i].energy)
          this.recordResonance(1 + 2 * Number(tech))
          break
        case '1015':
          this.arrows = 1 + Number(tech)
          break
        case '1410':
          b.set('潮汐', 3)
          this.h.point(1)
          break
        case '1412':
          if (tech) this.command(i, this.opener() >= 0 ? this.opener() : this.best(i))
          break
        case '1413':
          this.summon(i)
          this.h.charge(i, 70)
          this.addNight(1)
          if (tech) {
            b.set('夜幕', 2)
            this.addNight(1)
          }
          break
        case '1414':
          this.h.advance(i, 40)
          if (tech) this.appoint(i, this.opener() >= 0 ? this.opener() : this.best(i))
          break
        case '1415': {
          this.states[i].energy = 0
          const n = this.team.filter(
            (x, k) => k !== i && (heirs.has(x.id) || x.c.path === '记忆'),
          ).length
          this.remember([0, 2, 3, 6][n] + (has(u, 2) ? 12 : 0))
          if (tech) b.set('昔涟结界', 2)
          break
        }
        case '1321':
          this.h.scaled(i, 35)
          this.partner = this.partnerFor()
          this.dahlia(1)
          if (tech) b.set('大丽花结界', 3)
          break
      }
    }
    if (this.e('1407') && this.technique.has('1407')) this.drainHP(0.4)
    this.setFuture()
    this.resize()
  }
  private setFuture() {
    if (this.e('1415'))
      this.team.forEach((_, j) => {
        if (j !== this.slots['1415']) this.future.add(j)
      })
  }
  private nextElite() {
    const f = this.f
    if (!f) return 0
    return (
      f
        .livingEnemies()
        .sort(
          (a, b) =>
            Number(f.foes[b].target.rank === 'elite') - Number(f.foes[a].target.rank === 'elite') ||
            f.foes[b].target.hp - f.foes[a].target.hp,
        )[0] ?? 0
    )
  }
  private read(o: Opponent3 | undefined, n: number) {
    if (!o) return
    this.solution = Math.min(99, this.solution + n)
    o.read = Math.min(42, o.read + n)
  }
  wave() {
    this.enemies.clear()
    this.patron = -1
    this.seam = -1
    this.all(() => this.spawn(true))
    if (this.f && this.e('1401')) this.read(this.target(this.nextElite()), 25)
    if (this.f && this.technique.has('1402') && !this.opened)
      this.seam = this.f.foes[this.nextElite()]?.instance ?? -1
    this.opened = true
  }
  spawn(wave = false) {
    if (!this.f) return
    const o = new Opponent3()
    this.enemies.set(this.key, o)
    if (this.e('1401')) this.read(o, 1)
    if (this.e('1405', 2)) this.implant(this.slots['1405'])
    if (this.e('1321', 2)) this.wilt(3)
    if (!this.opened && this.technique.has('8007')) this.f.foe.gap = shift(this.f.foe.gap, -50)
    if (!this.opened && this.technique.has('1405'))
      this.implant(this.slots['1405'], this.team[Math.max(0, this.opener())].c.element)
    if (!this.opened && this.technique.has('1410')) this.dotAttack(2)
  }
  opener() {
    const initiator = this.f?.cfg.encounter?.initiator
    if (initiator) return this.team.findIndex((u) => u.id === initiator)
    return this.team.findIndex((x) => this.technique.has(x.id) && techniques[x.id]?.kind === 'attack')
  }
  // 闭包按目标、按本次攻击保存面板中已有的量。弹射回来时只加新出现的差值。
  perHit(
    i: number,
    a: Action,
    move: Move3 | undefined,
    primary: boolean,
  ): Pick<HitInput, 'prepare3' | 'afterHit3' | 'cash3'> {
    const u = this.team[i],
      o = this.o
    if (!this.f) return {}
    if (u.id === '1405') {
      const start = this.weakCount(),
        already = o.has('学者减防')
      let marked = ''
      return {
        prepare3: () => {
          const count = this.weakCount()
          const labels: string[] = ['已有弱点 ' + count + ' 种']
          if (marked) labels.push('上段植入' + marked)
          if (a === 'skill' && has(u, 1)) o.set('学者减防', 2, { ignore: 16 })
          if (o.has('学者减防')) labels.push('学者减防 16%')
          if (count >= 5) labels.push('质性揭露')
          return {
            shred: (count - start) * 4 + (!already && o.has('学者减防') ? 16 : 0),
            bonus: count >= 5 && start < 5 ? pct(u, 'talent') : 0,
            vulnerability: 0,
            weak: this.weak('风'),
            labels,
          }
        },
        afterHit3: () => {
          if (this.f?.hp) marked = this.implant(i) ?? ''
        },
      }
    }
    if (u.id === '1406') {
      const already = o.has('怪盗易伤')
      let first = true
      return {
        prepare3: () => {
          if (first && has(u, 2) && this.lands(i, 1.2, 'cipherVulnerability'))
            o.set('怪盗易伤', 2, { vuln: 30 })
          first = false
          const active = o.has('怪盗易伤')
          return {
            shred: 0,
            bonus: 0,
            vulnerability: !already && active ? 30 : 0,
            weak: false,
            labels: active ? ['怪盗易伤 30%'] : [],
          }
        },
        cash3: a === 'ult' && primary ? this.cash * 0.25 : undefined,
      }
    }
    if (u.id === '1401' && move?.reading !== undefined) {
      const stack = move.reading
      return {
        prepare3: () => ({
          shred: 0,
          bonus: 0,
          vulnerability: 0,
          weak: false,
          labels: ['解读 ' + stack + ' 层' + (stack >= 42 ? ' · 增伤 50%' : '')],
        }),
      }
    }
    return {}
  }
  private implant(i: number, el?: string) {
    if (!this.f) return
    const possible = elements.filter((t) => !this.weak(t) && !this.f!.gauge.weak(t))
    const pool = possible.length ? possible : elements
    const type =
      el ??
      pool[Math.floor(roll(this.seed, this.sample, +this.team[i].id, this.serial++, 480) * pool.length)]
    this.o.weak.set(type, 3)
    this.load.weakness(i)
    this.h.inflict(i)
    this.addWeak(i)
    return type
  }
  private wilt(turns: number) {
    this.o.set('败谢', turns, { ignore: pct(this.unit('1321'), 'ult', 2) })
    for (const i of [this.owner('1321'), this.partner])
      if (i >= 0) this.o.weak.set(this.team[i].c.element, turns)
  }
  private addWeak(i: number) {
    if (this.e('1321')) this.at(i).set('弱点加速', 2, { spdPct: 30 })
  }
  weak(el: string, j = this.f?.index ?? 0) {
    const o = this.target(j)
    return !!o?.weak.has(el) || !!o?.has('升华') || (this.transform && el === '物理')
  }
  weakCount() {
    return elements.filter((t) => this.weak(t) || this.f?.gauge.weak(t)).length
  }
  ownDebuffs(i: number) {
    return this.team[i].id === '1405'
      ? this.o.weak.size
      : this.team[i].id === '1410' && this.f
        ? [...this.f.foe.dots.values()].filter((t) => t.slot === i).length
        : 0
  }
  get negatives() {
    return this.o.weak.size + this.o.count + Number(this.on('1410', '潮汐'))
  }
  status(j: number) {
    const o = this.enemies.get(j)
    if (!o) return []
    return [
      ...o.labels(),
      ...Array.from(o.weak.keys(), (t) => t + '弱点'),
      ...(o.read ? ['解读 × ' + o.read] : []),
      ...(j === this.patron ? ['老主顾'] : []),
      ...(j === this.seam ? ['间隙织线'] : []),
    ]
  }
  actor(i: number) {
    const id = this.team[i].id
    const s: Record<string, string> = {
      '8007': '史诗 ' + this.epic + ' / 2',
      '1401': '解读谜底 ' + this.solution + ' · 灵感 ' + this.inspiration,
      '1404': (this.feud ? '血仇 · ' : '') + '充能 ' + Math.floor(this.rage),
      '1406': '记录 ' + Math.round(this.ledger),
      '1407': '新蕊 ' + Math.floor(this.states[i].energy),
      '1408': this.transform
        ? '剩 ' + this.bodyTurns + ' 回合 · 毁伤 ' + this.power
        : '火种 ' + this.fires,
      '1014': '炉心共鸣 ' + this.resonance,
      '1015': '追击充能 ' + this.arrows,
      '1412': '充能 ' + this.meritCharge + ' / 8',
      '1413': '忆质 ' + this.memoria + ' · 至暗 ' + this.dark,
      '1415': '追忆 ' + this.states[i].energy + ' · 故事 ' + this.story,
      '1414': this.companion >= 0 ? '龙灵强化 ' + this.empowered + ' 次' : '',
      '1409': this.heaven ? '天空 · ' + this.heaven + ' 层' : '',
    }
    return [
      ...this.at(i)
        .labels()
        .filter((k) => k !== '曾召唤小伊卡'),
      ...(s[id] ? [s[id]] : []),
      ...(i === this.merit ? [this.vow ? '爵位' : '军功'] : []),
      ...(i === this.companion ? ['同袍'] : []),
      ...(this.partner === i ? ['共舞者'] : []),
    ]
  }
  // 龙灵附属于同袍。白厄变身后，属于他的龙灵仍在队列里，腾荒本人暂离。
  private get drakeInDomain() {
    return this.transform && this.e('1414') && this.companion === this.owner('1408')
  }
  get time() {
    if (this.transform && this.extraPillarTurn) return 0
    if (this.transform) return Math.min(this.bodyTimer, this.drakeInDomain ? this.drakeTimer : Infinity)
    return Math.min(
      this.memo.next().dt,
      this.e('1414') && this.alive(this.companion) ? this.drakeTimer : Infinity,
      this.e('1402') ? this.countDown : Infinity,
    )
  }
  step(dt: number) {
    if (this.transform) {
      this.bodyTimer -= dt
      if (this.drakeInDomain) this.drakeTimer = Math.max(0, this.drakeTimer - dt)
      return
    }
    this.memo.step(dt)
    if (this.alive(this.companion)) this.drakeTimer -= dt
    this.countDown -= dt
  }
  get clockName() {
    const t = this.time
    if (this.transform) return this.extraPillarTurn || t === this.bodyTimer ? '卡厄斯兰那' : '龙灵'
    if (Number.isFinite(t) && this.e('1402') && t === this.countDown) return '至高之姿结束'
    if (Number.isFinite(t) && this.e('1414') && this.alive(this.companion) && t === this.drakeTimer)
      return '龙灵'
    return this.memo.get(this.memo.next().index)?.name ?? '忆灵'
  }
  fire(music?: (m: Spirit) => Move3) {
    const t = this.time
    if (this.transform && (this.extraPillarTurn || t === this.bodyTimer)) {
      this.flameTurn()
      return
    }
    // 前一个同刻事件可能已移除召唤者。失效时钟不能因相同剩余时间抢走忆灵的行动。
    if (!Number.isFinite(t)) return
    if (!this.transform && this.e('1402') && t === this.countDown) {
      this.memo.exit(this.slots['1402'])
      return
    }
    if (t === this.drakeTimer && this.e('1414') && this.alive(this.companion)) {
      const i = this.owner('1414')
      this.drakeTimer = 10000 / 165
      this.drakeShield(i, true)
      for (const j of this.living()) this.h.clean(i, j)
      if (this.empowered > 0 || this.drakeGift)
        this.queue(i, '龙灵 · 强化行动', {
          actual: 'follow',
          mult: pct(this.team[i], 'ult', 1),
          pattern: wide,
          tag: '龙灵',
          offField: this.drakeInDomain,
          toughness: 20,
          follow: true,
        })
      else this.h.note?.('龙灵', '净化并为全队叠盾')
      return
    }
    const m = this.memo.get(this.memo.next().index)
    if (!m) return

    if (m.disabled && !m.immune) {
      this.memo.enter(m)
      this.h.note?.('忆灵 · 跳过行动', m.name + ' 受到控制')
      this.memo.leave(m)
      return
    }
    const i = m.owner,
      u = this.team[i]
    if (m.id === '1512' && music) this.memoJob(m, '晴空乐手 · 合奏', music(m))
    if (m.id === '1402')
      this.memoJob(m, '衣匠 · 独立行动', {
        mult: pct(u, 'm01'),
        energy: 10,
        toughness: 10,
        pattern: { splash: val(u, 'm01', 1) / val(u, 'm01'), loss: 5 },
        aim: this.index(this.seam),
      })
    if (m.id === '8007') {
      if (m.charge >= 100) {
        const j = this.h.supportTarget?.(i) ?? this.best(i)
        if (!this.alive(j)) throw new Error('录像声援目标已离场')
        m.charge = 0
        const ratio =
          pct(u, 'm07') +
          (specialResource(this.team[j].id)
            ? has(u, 4)
              ? 6
              : 0
            : Math.min(20, Math.max(0, Math.floor((this.team[j].cap - 100) / 10) * 2)))
        this.targets.set(j, ratio)
        this.at(j).set('迷迷的声援', 3, { crit: has(u, 1) ? 10 : 0 })
        if (i !== j) this.h.advance(j, 100)
        this.memoJob(m, '迷迷 · 声援', { buffTo: j, mult: 0, energy: 10, tag: '声援' })
      } else {
        const main = pct(u, 'm01', 2),
          single = pct(u, 'm01'),
          mult = main + 4 * single
        this.memoJob(m, '迷迷 · 连续攻击', {
          mult,
          energy: 10,
          toughness: 30,
          lossSplit: [...Array(4).fill(5 / 30), 10 / 30],
          hits: [...Array(4).fill(single / mult), main / mult],
          pattern: { ...wide, bounce: 4, extra: single / mult, loss: 10, firstBounce: true },
        })
      }
    }
    if (m.id === '1407') {
      this.dragonActs++
      this.breath(m, true)
    }
    if (m.id === '1413') {
      const aim = this.index(this.lastNight)
      if (this.memoria >= 16) {
        this.memoJob(m, '长夜 · 消耗忆质', {
          pattern: { ...wide, splash: 0.5, loss: 10 },
          aim,
          tag: '长夜消失',
          toughness: 30,
          energy: 10,
        })
      } else
        this.memoJob(m, '长夜 · 独立行动', {
          aim,
          tag: '长夜',
          energy: 20,
          toughness: 10,
        })
    }
  }
  private breath(m: Spirit, turn: boolean) {
    const u = this.team[m.owner]
    const free = this.thorns > 0
    if (free) this.thorns--
    const finish = !free && m.hp <= m.max * 0.25 + 1e-6
    if (!free) this.memo.lose(m.owner, m.max * 0.25)
    this.finalBreath = finish
    this.flames++
    this.volley = turn ? 1 : this.volley + 1
    this.memoJob(
      m,
      '死龙 · 焰息 ' + this.flames,
      {
        tag: '焰息',
        hits: equal(10),
        lossSplit: equal(10),
        approximate: true,
        flat: this.max(m.owner) * val(u, 'm02', Math.min(3, this.flames)),
        turn,
        pattern: wide,
        toughness: 10,
        universal: has(u, 6) ? 1 : 0,
        bonus: Math.min(180, this.volley * 30),
      },
      true,
    )
  }
  // 连喷时 SkillPerformFinish 跳过攻击结算。仍能攻击才接下一喷或尾爆。
  continuesBreath() {
    return !this.f || (!this.f.pendingPhase && !this.f.done && this.f.selectable().length > 0)
  }
  private flameTurn() {
    const i = this.slots['1408'],
      u = this.team[i]
    const extra = this.extraPillarTurn
    this.extraPillarTurn = false
    if (this.counter) this.retaliate()
    // 八个倒计时铺在同一条行动距离的两端和中间六点。二魂额外回合不消耗倒计时。
    const poet = this.poetry.has(i) ? this.unit('1415') : undefined
    if (extra) this.h.note?.('白厄 · 二魂', '支柱追加回合，不消耗倒计时')
    else {
      const count = val(u, 'ult', 3)
      this.bodyTimer = 10000 / (this.bodySpeed * (count - 1))
      if (this.bodyTurns === 1) {
        // 赠诗保留末击。等该次攻击及附伤结算后，才在同一个 AV 开始下一组。
        this.finalStrike(i, true)
        return
      }
      this.bodyTurns--
    }
    if (poet) this.life?.lose(i, this.life.hp[i] * val(poet, 'm21', 1))
    if (this.power >= 4) {
      // 爵位第一发保留毁伤，第二发才支付。二魂只在实际消耗四点时追加回合。
      if (!(this.vow && i === this.merit)) this.payPillar(i)
      this.queue(i, '支柱 · 死星天裁', this.pillar(i))
      this.h.clear(i)
    } else if (this.f && this.n >= (this.smart ? 2 : 3)) {
      this.counter = 1 + (has(u, 4) ? 4 : 0)
      this.power = Math.min(7, this.power + this.n)
      this.h.note?.('白厄 · 灾厄', '敌人进入立即行动队列，等待反击')
      this.all(() => (this.f!.foe.gap = 0))
    } else {
      this.power = Math.min(7, this.power + 2)
      this.queue(i, '创生 · 血棘渡亡', {
        actual: 'basic',
        mult: pct(u, '08'),
        pattern: { splash: 0.3, loss: 20 },
        toughness: 30,
        tag: '创生',
      })
    }
  }
  private pillar(i: number): Move3 {
    const u = this.team[i],
      aoe = pct(u, '11') / this.n,
      part = pct(u, '11', 1),
      mult = aoe + part * 16
    return {
      mult,
      tag: '支柱',
      pattern: {
        ...wide,
        bounce: 16,
        extra: part / mult,
        extraLoss: 10 / 3,
        loss: 20,
        firstBounce: true,
      },
      hits: [...Array(16).fill(part / mult), aoe / mult],
      toughness: 220 / 3,
      lossSplit: [...Array(16).fill(1 / 22), 6 / 22],
      universal: 1,
    }
  }
  private payPillar(i: number) {
    this.power = Math.max(0, this.power - 4)
    if (has(this.team[i], 2)) this.extraPillarTurn = true
    this.h.note?.('毁伤结算', '消耗 4 点' + (has(this.team[i], 2) ? ' · 额外回合 +1' : ''))
  }
  private retaliate() {
    const i = this.owner('1408')
    if (i < 0) return
    const u = this.team[i],
      scale = 1 + 0.2 * this.counter
    const mult = (pct(u, '09') + 4 * pct(u, '09', 3)) * scale
    this.queue(i, '灾厄 · 反击', {
      mult,
      pattern: { ...wide, bounce: 4, extra: (pct(u, '09', 3) * scale) / mult },
      toughness: 30,
      tag: '反击',
    })
    this.counter = 0
  }
  private finalStrike(i: number, natural = false) {
    const u = this.team[i]
    // 自然末击已用完最后一个倒计时。若提前濒死，则所有尚未到来的倒计时都要扣减倍率。
    const scale = natural ? 1 : Math.max(0, 1 - this.bodyTurns * val(u, '05', 2))
    this.queue(i, '卡厄斯兰那 · 最后一击', {
      actual: 'ult',
      tag: '最后一击',
      renewBody: natural && this.poetry.has(i),
      mult: (pct(u, 'ult') * scale) / this.n,
      pattern: wide,
      toughness: 20,
    })
  }
  private endTransform() {
    this.bodyTurns = 0
    this.extraPillarTurn = false
    this.bodyTimer = Infinity
    this.counter = 0
    this.resize()
    this.addFire(3)
    this.group('变身结束', 1, { spdPct: 15 })
    this.at(this.slots['1408']).set('创世', 999, { atkPct: 100 })
  }
  private song(i: number) {
    const u = this.team[i],
      m = this.spirit('1415')
    if (!m) return
    const available = this.living().filter((k) => k !== i)
    // 持续伤害队的拟合手法。卡芙卡的通用赐福可重复，不能让她一直抢走海洋之诗。
    // 暖流在下一次攻击后才消耗，首大连放期间不重复覆盖。保留白厄的变身优先级。
    const ocean = available.find((j) => this.team[j].id === '1410')
    const renew =
      ocean !== undefined &&
      !this.at(ocean).has('暖流') &&
      !this.e('1408') &&
      (this.e('1005') || this.e('1307') || ocean === 0)
    const k = renew
      ? ocean
      : this.smart
        ? ([this.best(i), ...available].find(
            (j) => !this.poetry.has(j) && heirs.has(this.team[j].id),
          ) ?? this.best(i))
        : this.autoPoem(i, available)
    if (k < 0) this.dance(i, false)
    else this.gift(i, k, m)
    if (++this.story >= 3) {
      this.story -= 3
      this.dance(i, true)
    }
  }
  private gift(i: number, k: number, m: Spirit) {
    const u = this.team[i],
      id = this.team[k].id,
      b = this.at(k)
    this.poetry.add(k)
    this.h.note?.('德谬歌 · 诗篇', '向 ' + this.team[k].c.name + ' 施放')
    switch (id) {
      case '8007':
        b.set('创世之诗', 999, {
          atk: m.max * val(u, 'm13'),
          crit: (u.crit + pct(u, 'ult', 2)) * val(u, 'm13', 1),
        })
        break
      case '1402':
        if (this.spirit(id)) this.spirit(id)!.charge = this.e(id, 4) ? 7 : 6
        b.set('浪漫', 999, { bonus: pct(u, 'm14', 1), ignore: pct(u, 'm14', 2) })
        b.set('诗篇回能', 999)
        break
      case '1403':
        b.set('门径', 999, { ignore: pct(u, 'm15', 1) })
        break
      case '1404':
        this.h.clear(k)
        if (this.feud) this.autoSmash(k, pct(u, 'm16'))
        else this.h.advance(k, 100)
        break
      case '1407':
        b.set('生死', 999)
        break
      case '1405':
        this.h.point(1)
        this.h.advance(k, 100)
        b.set('真知', 1)
        break
      case '1409':
        this.h.charge(k, val(u, 'm19', 1))
        this.heaven = 2
        break
      case '1406':
        b.set('诡计', 999, { bonus: pct(u, 'm20') })
        break
      case '1408':
        this.addFire(val(u, 'm21', 7))
        break
      case '1410':
        b.set('海洋', 999, { bonus: pct(u, 'm22') })
        b.set('暖流', 999)
        break
      case '1412':
        if (this.merit >= 0) this.at(this.merit).set('律法', 999, { cd: pct(u, 'm23') })
        break
      case '1413':
        b.set('岁月', 999)
        break
      case '1414':
        this.earth = 3
        this.drakeGift = true
        if (this.companion >= 0) this.drakeTimer = 0
        break
      default:
        b.set('献诗', 2, { bonus: pct(u, 'm02', 1) })
        this.memo.get(k)?.buff.set('献诗', 2, { bonus: pct(u, 'm02', 1) })
    }
    this.memoJob(m, '德谬歌 · 赠诗', { mult: 0, buffTo: k, tag: '献诗' })
  }
  private dance(i: number, trigger: boolean) {
    const m = this.spirit('1415'),
      u = this.team[i]
    if (!m) return
    // 主动花与箭只有群攻。只有消耗故事施放的真我之诗才触发一魂与六魂。
    const n = trigger ? this.contributors.size + (has(u, 1) ? 12 : 0) : 0
    const part = pct(u, 'm26') + (has(u, 4) ? Math.min(24, this.chapters) * 6 : 0)
    const front = pct(u, 'm01')
    const mult = front + n * part
    this.memoJob(m, trigger ? '德谬歌 · 花与箭（真我）' : '德谬歌 · 花与箭', {
      flat: (m.max * mult) / 100,
      tag: trigger ? '真我' : '主动花与箭',
      pattern: n
        ? { ...wide, bounce: n, extra: part / mult, extraLoss: 5 / 3, front: 10, loss: 10 }
        : wide,
      toughness: 10 + (5 * n) / 3,
      hits: [front / mult, ...Array(n).fill(part / mult)],
      lossSplit: [10, ...Array(n).fill(5 / 3)].map((x) => x / (10 + (5 * n) / 3)),
    })
  }
  actionStart() {
    this.flowers.clear()
    this.received = 0
    this.healSpark = false
    this.shapeLoss.clear()
    this.echoes.clear()
  }
  enter(i: number) {
    const b = this.at(i),
      id = this.team[i].id
    const timed = ['神启', '缇宝结界', '雨过天晴', '夜幕', '大丽花结界', '昔涟结界', '潮汐']
    b.enter(timed)
    for (const key of timed) if (b.has(key) && !(key === '昔涟结界' && this.spirit('1415'))) b.tick(key)
    if (id === '1405') b.clear('真知共享')
    if (id === '1406') this.swipe = true
    if (id === '8007') this.memoryRefund = true
    if (id === '1321') this.dahliaReady = true
    if (id === '1405' && !this.f?.foes.some((_, j) => this.countWeak(j) >= 5)) this.h.scaled(i, 30)
    if (id === '1413') {
      b.clear('长夜离场')
      if (this.dark <= 0) b.clear('至暗之谜')
    }
    if (id === '1015') {
      this.shots = 0
      if (this.e(id, 6)) this.h.point(1)
    }
    this.resize()
  }
  leave(i: number) {
    this.at(i).leave()
    this.resize()
    this.emergency()
  }
  enemyEnter() {
    this.o.enter()
    this.actionStart()
    if (this.o.has('升华')) this.o.clear('升华')
  }
  enemyLeave() {
    const o = this.o
    o.leave()
    for (const [t, n] of o.weak)
      if (n <= 1) o.weak.delete(t)
      else o.weak.set(t, n - 1)
    if (this.counter) {
      this.counter++
      if (!this.f?.foes.some((x) => x.hp > 0 && x.gap < 1e-5)) this.retaliate()
    }
    this.emergency()
  }
  kill() {
    this.kills++
    if (this.transform && this.e('1408', 1)) {
      const next = this.baseExtraSpeed(this.slots['1408'])
      if (this.bodySpeed && Number.isFinite(this.bodyTimer)) this.bodyTimer *= this.bodySpeed / next
      this.bodySpeed = next
    }
    if (this.o.read && this.f?.aliveCount) this.read(this.target(this.nextElite()), this.o.read)
    if (this.key === this.patron) this.patron = -1
    if (this.key === this.seam) this.seam = -1
  }
  private countWeak(j: number) {
    return elements.filter((t) => this.weak(t, j) || this.f?.foes[j].gauge.weak(t)).length
  }
  private checkSword(i: number) {
    // 战技本身的基础回能吃恢复效率，共鸣每点固定 8，判定和实际扣层分开。
    const skill = (30 * this.h.regeneration(i)) / 100
    return (
      this.resonance > 0 &&
      this.states[i].energy + skill + this.resonance * 8 >= this.team[i].cap - 1e-8
    )
  }
  private releaseSword() {
    const i = this.owner('1014')
    if (
      i < 0 ||
      this.sword ||
      !this.swordRelease ||
      this.absent(i) ||
      this.f?.done ||
      this.states[i].energy >= this.team[i].cap ||
      !this.checkSword(i)
    )
      return
    this.swordRelease = false
    this.h.point(1)
    this.h.advance(i, 100)
    this.h.note?.('魔力放出', '战技与炉心共鸣足以充满能量，恢复 1 点战技点并立即行动')
  }
  private drainHP(fraction: number) {
    if (!this.life) return
    for (const i of this.living()) this.life.lose(i, this.life.hp[i] * fraction)
    for (const m of this.memo.all()) if (m.id !== '1407') this.memo.lose(m.owner, m.hp * fraction)
  }
  loss(i: number, n: number, kind: string, m?: Spirit) {
    if (n <= 0 || (!this.opened && !this.cast)) return
    const u = this.team[i],
      v = m?.buff ?? this.at(i)
    if (this.e('1407') && m?.id !== '1407') {
      this.sprout(n)
      const b = this.at(this.slots['1407'])
      this.castBonus = Math.min(3, (b.has('荒芜') ? this.castBonus : 0) + 1)
      b.set('荒芜', 3, { bonus: this.castBonus * pct(this.unit('1407'), 'talent', 1) })
    }
    if (this.e('1409', 2)) v.set('风堇提速', 2, { spdPct: 30 })
    if (i === this.owner('1413') && (kind === 'cost' || !this.shapeLoss.has(i + (m ? 4 : 0)))) {
      if (kind !== 'cost') this.shapeLoss.add(i + (m ? 4 : 0))
      this.at(i).set('忆质暴伤', 2, { cd: pct(u, 'talent', 1) })
      this.night?.buff.set('忆质暴伤', 2, { cd: pct(u, 'talent', 1) })
      this.addNight(2)
    }
    if (u.id === '1404' && !m)
      this.wrath(((100 * n) / this.max(i)) * (kind === 'cost' ? 1 : 1 + 0.025 * this.mydeiStacks(i)))
    if (this.spirit('1409') && m?.id !== '1409' && !this.healing) this.needHealing.add(m ? i + 4 : i)
  }
  private castBonus = 0
  heal(source: number, j: number, actual: number, n: number, m?: Spirit) {
    if (!this.opened || n <= 0) return
    const k = m ? j + 4 : j
    if (this.e('1407') && m?.id !== '1407' && !this.exploding) {
      const prev = this.flowers.get(k) ?? 0,
        amount = Math.max(0, Math.min(n, 4080 - prev))
      this.flowers.set(k, prev + amount)
      this.sprout(amount)
    }
    if (j === this.owner('1404') && this.feud && this.e('1404', 2) && !m) {
      const extra = Math.min(40 - this.received, (40 * n) / this.max(j))
      this.received += extra
      this.wrath(extra)
    }
    if (source === this.owner('1409')) {
      this.healBank += n * (this.heaven > 0 ? 1 + val(this.unit('1415'), 'm19') : 1)
      const pony = this.spirit('1409')
      if (pony) {
        pony.charge = Math.min(3, (pony.buff.has('疗愈') ? pony.charge : 0) + 1)
        pony.buff.set('疗愈', 2, { bonus: pony.charge * pct(this.team[source], 'talent', 2) })
      }
    }
    if (!m) this.allyAid(source, j)
  }
  private allyAid(source: number, j: number) {
    if (source === j) return
    if (j === this.owner('1321')) this.dahlia(3)
    if (j === this.owner('1408') && !this.healSpark) {
      this.healSpark = true
      this.at(j).set('护持', 4, { bonus: 45 })
    }
  }
  shield(source: number, j: number, n: number) {
    this.allyAid(source, j)
    if (['1104', '1304', '8003'].includes(this.team[source].id))
      this.memo.shield(j, source, n, 3, this.team[source].id === '1304' ? 2 * n : n)
  }
  emergency() {
    const pony = this.spirit('1409')
    if (!pony || !this.life || this.healing || this.exploding || !this.needHealing.size) return
    this.healing = true
    const i = pony.owner,
      n = this.max(i) * val(this.team[i], 'm03', 1) + val(this.team[i], 'm03', 2),
      slots = [...this.needHealing]
    this.needHealing.clear()
    this.memo.lose(i, 0.04 * pony.max, true)
    for (const j of slots)
      if (j < 4) this.life.heal(i, j, n, 'talent')
      else this.memo.restore(j - 4, n, i)
    if (this.rain) this.healAll(i, n, 'talent')
    this.load.memoHeal(i, -1, n)
    this.h.note?.('小伊卡 · 应急治疗', '本次覆盖 ' + slots.length + ' 个损血目标')
    this.healing = false
  }
  private mydeiStacks(i: number) {
    return Math.min(40, Math.max(0, Math.floor((this.team[i].hp - 4000) / 100)))
  }
  hpBonus(i: number) {
    const u = this.team[i],
      b = this.at(i)
    let n = b.sum('hp') + (u.baseHp * (b.sum('hpPct') + this.load.hpPct(i))) / 100
    if (this.rain)
      n +=
        u.baseHp * (val(this.unit('1409'), 'ult', 2) + (this.e('1409', 1) ? 0.5 : 0)) +
        val(this.unit('1409'), 'ult', 3)
    if (u.id === '1409' && this.h.speed(i) > 200) n += u.baseHp * 0.2
    if (u.id === '1404' && this.feud) n += u.hp * 0.5
    if (u.id === '1403' && this.zone) n += this.team.reduce((s, x) => s + x.hp, 0) * 0.09
    if (u.id === '1408' && this.transform) n += u.baseHp * val(u, '05', 4)
    if (u.id === '1415' && this.spirit('1415')) n += u.baseHp * val(u, 'm03')
    return n
  }
  protected(i: number) {
    const id = this.team[i].id
    return (
      (id === '1408' && this.transform) ||
      (id === '1404' && this.feud) ||
      (id === '1413' && (this.dark > 0 || this.memoria >= 16))
    )
  }
  divert(i: number, incoming: number) {
    if (!this.life || !this.cast) return incoming
    const extra = Math.max(0, incoming - (this.life.hp[i] - 1))
    if (!extra) return incoming
    const diverted = this.memo.lose(this.cast.owner, extra * 5, true, 'hit')
    return Math.max(0, incoming - diverted / 5)
  }
  rescue(i: number) {
    if (!this.life) return false
    const id = this.team[i].id
    if (id === '1404' && this.feud) {
      if (this.lives-- <= 0) {
        this.feud = false
        this.rage = 0
        this.resize()
      }
      this.life.hp[i] = this.max(i) * 0.5
      return true
    }
    if (id === '1408' && this.transform) {
      this.life.hp[i] = this.max(i) * 0.25
      this.finalStrike(i)
      return true
    }
    return false
  }
  absent(i: number) {
    return this.transform && i !== this.slots['1408']
  }
  blocked(i: number) {
    return this.transform
  }
  hasSummon(i: number) {
    return this.summonCount(i) > 0
  }
  summonCount(i: number) {
    return Number(this.memo.active(i)) + Number(i === this.companion && this.e('1414') && this.alive(i))
  }
  get frozenClock() {
    return this.transform
  }
  pushSummon(i: number) {
    if (i === this.companion) this.drakeTimer = 0
    this.memo.advance(i, 100)
  }
  shieldFrom(i: number, j: number) {
    return this.life?.shieldSource(i, j) ?? false
  }
  get active() {
    return this.opened
  }
  speed(i: number) {
    const u = this.team[i],
      id = u.id,
      b = this.at(i)
    let pctSpeed = b.sum('spdPct')
    if (this.e('1401', 4) && u.c.path === '智识') pctSpeed += 12
    if (id === '1407' && (this.life?.fraction(i) ?? 1) >= 0.5) pctSpeed += 40
    if (id === '1402' && this.spirit(id) && this.countDown < Infinity)
      pctSpeed += this.spirit(id)!.charge * pct(u, 'ult')
    return b.sum('spd') + (pctSpeed * u.c.spd) / 100
  }
  healBonus(i: number) {
    return this.team[i].id === '1409' ? Math.min(200, Math.max(0, this.h.speed(i) - 200)) : 0
  }
  incoming(i: number) {
    return (this.e('1407', 4) ? 20 : 0) + (this.team[i].id === '1404' ? 0.75 * this.mydeiStacks(i) : 0)
  }
  reduce(i: number) {
    return (
      (i === this.companion && this.e('1414', 4) ? 20 : 0) +
      (i === this.owner('1408') && this.counter ? 75 : 0)
    )
  }
  get enemyAttack() {
    return 1 - (this.o.sum('reduce') + (this.on('1410', '潮汐') ? 15 : 0)) / 100
  }
  get penalize() {
    return this.feud ? this.owner('1404') : -1
  }
  res(i: number) {
    return (
      (this.cast ? pct(this.unit('1407'), 'ult', 3) : 0) +
      (this.e('1405', 2) ? 20 : 0) +
      (this.on('1410', '潮汐') && this.e('1410', 4) ? 20 : 0) +
      (this.e('1321', 2) ? 20 : 0) +
      this.o.sum('pen') +
      (this.o.has('量子减抗') && this.team[i].c.element === '量子' ? 20 : 0)
    )
  }
  get vulnerability() {
    return (
      this.o.sum('vuln') +
      (this.zone ? pct(this.unit('1403'), 'ult', 1) : 0) +
      (this.e('1406') ? 40 : 0) +
      (this.on('1413', '至暗之谜') ? pct(this.unit('1413'), 'ult', 3) : 0) +
      (this.companion >= 0 && this.e('1414', 6) ? 20 : 0) +
      (this.seam === this.key && this.seam >= 0 && this.e('1402', 1) ? 15 : 0)
    )
  }
  get shred() {
    return (
      this.o.sum('ignore') +
      (this.on('1410', '潮汐') ? pct(this.unit('1410'), 'ult', 2) : 0) +
      (this.truth && this.spirit('1415') && this.e('1415', 6) ? 20 : 0) +
      (this.poetry.has(this.owner('1406'))
        ? this.patron === this.key
          ? pct(this.unit('1415'), 'm20', 1)
          : pct(this.unit('1415'), 'm20', 2)
        : 0)
    )
  }
  impact(i: number) {
    return (
      this.at(i).sum('be') +
      ((i === this.owner('1321') || i === this.partner) && this.e('1321', 6) ? 150 : 0)
    )
  }
  get unbroken() {
    return this.on('1321', '大丽花结界')
  }
  breaking(i: number, job?: Move3) {
    const ally = i === this.owner('1321') || i === this.partner
    return {
      efficiency:
        (this.unbroken ? 50 : 0) +
        (job?.memo && this.e('1413', 4) ? (job.memo.id === '1413' ? 50 : 25) : 0),
      superRatio:
        (this.e('1321') && (ally || this.e('1321', 1))
          ? val(this.unit('1321'), 'talent', 4) + (ally && this.e('1321', 1) ? 0.4 : 0)
          : 0) + (job?.tag === '大丽花' ? val(this.unit('1321'), 'talent', 2) : 0),
    }
  }
  private get scholarCD() {
    return this.e('1401') && this.scholars >= 2 ? 80 : 0
  }
  private memCD() {
    const m = this.memory
    if (!m) return 0
    const u = this.team[m.owner]
    return (
      pct(u, 'm03', 1) +
      (u.cd +
        m.buff.sum('cd') +
        this.load.memoStats(m.owner).cd +
        this.scholarCD +
        (this.h.protocolCD?.() ?? 0)) *
        val(u, 'm03')
    )
  }
  private aether() {
    if (!this.e('1410')) return 0
    return Math.min(90, Math.max(0, Math.floor((this.unit('1410').ehr - 60) / 10) * 15))
  }
  stats(i: number, a?: Action | 'dot', m?: Spirit) {
    const u = this.team[i],
      id = u.id,
      b = m?.buff ?? this.at(i)
    let { crit, cd, bonus, atkPct, atk, ignore, pen } = b.offense()
    cd += this.memCD()
    // 声援挂在受益角色上。已离场的忆灵不保留计时，后来召出的忆灵仍可共享。
    if (m && this.e('8007', 1) && this.at(i).has('迷迷的声援')) crit += 10
    if (m?.id === '8007' && this.poetry.has(i) && this.spirit('1415')) {
      const poet = this.unit('1415')
      atk += this.spirit('1415')!.max * val(poet, 'm13')
      crit += (poet.crit + pct(poet, 'ult', 2)) * val(poet, 'm13', 1)
    }
    cd += this.scholarCD
    if (this.on('1403', '神启')) {
      pen += pct(this.unit('1403'), 'skill')
      if (this.e('1403', 4)) ignore += 18
    }
    if (this.e('1405') && (this.scholars >= 2 || this.e('1405', 6))) bonus += 50
    if (this.on('1405', '真知共享') && u.c.path === '智识' && !m) {
      const poet = this.unit('1415')
      atkPct += pct(poet, 'm18', 2)
      if (a === 'skill') bonus += pct(poet, 'm18', 1)
    }
    if (this.e('1413', 6)) pen += 20
    if (this.spirit('1409') && this.e('1409', 6)) pen += 20
    if (this.e('1415')) {
      bonus += pct(this.unit('1415'), 'talent', 1)
      if (this.h.speed(this.slots['1415']) >= 180) bonus += 20
    }
    if (id === '1410' || (this.on('1410', '潮汐') && this.e('1410', 2))) bonus += this.aether()
    if (this.e('1412') && this.merit >= 0) {
      const source = this.unit('1412')
      if (i === this.merit && !m) {
        atk += source.atk * val(source, 'talent', 1)
        if (this.e('1412', 2)) bonus += 40
        if (this.e('1412', 1)) ignore += 16
        if (this.e('1412', 6)) pen += 20
        if (this.vow && a === 'skill') {
          cd += pct(source, 'skill')
          pen += pct(source, 'skill', 4)
          if (this.e('1412', 1)) ignore += 20
        }
      }
      if (id === '1412') {
        if (has(u, 2)) bonus += 160
        if (has(u, 6)) pen += 20
      }
    }
    if (i === this.companion && !m && this.e('1414')) {
      atk += 0.15 * this.unit('1414').atk
      if (this.earth > 0) bonus += pct(this.unit('1415'), 'm25')
      if (this.e('1414', 6)) ignore += 12
    }
    if (m && this.on('1413', '夜幕')) {
      const moon = this.unit('1413')
      cd +=
        moon.cd * val(moon, this.poetry.has(this.slots['1413']) ? '09' : 'skill') +
        [0, 5, 15, 50, 65][this.memoryCount]
    }
    switch (id) {
      case '1401':
        if (has(u, 6)) pen += 20
        break
      case '1402': {
        ignore += this.weave * 14
        const garment = this.spirit(id)
        if (garment && this.countDown < Infinity) {
          atk += this.h.speed(i) * 7.2 + this.memo.speed(i) * 3.6
          if (has(u, 6)) pen += 20
        }
        if (m && this.at(i).has('浪漫')) {
          bonus += pct(this.unit('1415'), 'm14', 1)
          ignore += pct(this.unit('1415'), 'm14', 2)
        }
        break
      }
      case '1404':
        crit += 1.2 * this.mydeiStacks(i)
        if (this.feud) {
          if (has(u, 2)) ignore += 15
          if (has(u, 4)) cd += 30
        }
        break
      case '1407':
        if (has(u, 6)) pen += 20
        if (m && this.at(i).has('荒芜')) bonus += this.castBonus * pct(u, 'talent', 1)
        break
      case '1405':
        if (has(u, 6) || this.scholars === 1) cd += 140
        ignore += 4 * this.weakCount()
        if (this.weakCount() >= 5) bonus += pct(u, 'talent')
        break
      case '1409':
        crit += 100
        if (has(u, 4)) cd += this.healBonus(i) * 2
        break
      case '1406':
        crit += this.h.speed(i) >= 170 ? 50 : this.h.speed(i) >= 140 ? 25 : 0
        if (a === 'follow') {
          cd += 100
          if (has(u, 6)) bonus += 350
        }
        break
      case '1408':
        if (this.transform) {
          atkPct += pct(u, '05', 3)
          if (has(u, 2)) pen += 20
          if (this.poetry.has(i)) {
            const poet = this.unit('1415')
            crit += pct(poet, 'm21')
            cd += Math.min(pct(poet, 'm21', 6), this.fires * pct(poet, 'm21', 5))
          }
        }
        break
      case '1014':
        crit += 20
        cd += Math.min(8, this.resonanceEarned) * 4
        if (has(u, 1) && a === 'ult') bonus += 60
        if (has(u, 2)) ignore += Math.min(15, this.resonanceEarned)
        if (has(u, 4)) pen += 8 + 4 * Math.min(3, this.swordUlt)
        if (has(u, 6) && a === 'ult') pen += 20
        break
      case '1015':
        if (has(u, 4) && a === 'ult') bonus += 150
        if (has(u, 6) && a === 'skill') ignore += 20
        break
      case '1412':
        crit += 100
        cd += Math.min(360, Math.max(0, Math.floor((u.atk - 2000) / 100) * 18))
        break
      case '1413':
        crit += 35
        if (this.night) bonus += pct(u, 'm03')
        if (this.on('1413', '至暗之谜')) bonus += pct(u, 'ult', 2)
        if (has(u, 2)) cd += 40
        break
      case '1415':
        if (this.spirit(id)) crit += pct(u, 'ult', 2)
        pen += Math.min(120, Math.max(0, this.h.speed(i) - 180) * 2)
        break
    }
    return { crit, cd, bonus, atkPct, pen, ignore, atk }
  }
  memoPanel(m: Spirit, basic: boolean) {
    const i = m.owner,
      u = this.team[i],
      g = this.load.memoStats(i, basic),
      p = this.stats(i, 'skill', m)
    return {
      atk: u.atk + (u.baseAtk * (p.atkPct + g.atkPct)) / 100 + p.atk,
      rate: Math.min(1, (u.crit + g.crit + p.crit) / 100),
      cd: u.cd + g.cd + p.cd,
      pen: g.pen + p.pen,
      ignore: g.ignore + p.ignore,
      bonus: g.bonus + p.bonus,
      affinity: 0,
      basic: 0,
      skill: 0,
      ult: 0,
      followBonus: 0,
      tier: 0,
      transferCD: u.cd,
    }
  }
  private factor3(i: number, m?: Spirit) {
    if (m && this.e('1413', 1)) return [1, 1.5, 1.3, 1.25, 1.2][Math.min(4, this.n)]
    return this.team[i].id === '1405' && this.e('1405', 6) ? 1.3 : 1
  }
  aim(id: string, action: Action) {
    if (!this.f?.multiple || (this.f.target.priority ?? 'auto') !== 'auto') return
    const ids = this.f.selectable()
    if (!ids.length) return
    if (!this.smart && this.team[this.slots[id]]?.c.release.startsWith('3.'))
      return auto3Target(this.f, id, action, {
        read: (j) => this.target(j)?.read ?? 0,
        weak: (j) => this.countWeak(j),
        patron: this.index(this.patron),
        inspiration: this.inspiration,
        linked: this.countDown < Infinity && !!this.spirit('1402'),
      })
    if (id === '1401' && action === 'skill' && this.inspiration)
      return ids.sort((a, b) => (this.target(b)?.read ?? 0) - (this.target(a)?.read ?? 0))[0]
    if (id === '1406' && action === 'basic' && this.index(this.patron) >= 0)
      return this.index(this.patron)
    if (id === '1405') return ids.sort((a, b) => this.countWeak(b) - this.countWeak(a))[0]
    if (
      id === '1401' ||
      id === '1402' ||
      id === '1404' ||
      id === '1407' ||
      id === '1408' ||
      id === '1014' ||
      id === '1321'
    )
      return ids[Math.floor(ids.length / 2)]
  }
  autoDecision(i: number, sp: number, reserveHeal: boolean, limit: number) {
    const u = this.team[i],
      id = u.id
    const recipient = id === '1412' || id === '1414' ? this.best(i) : -1
    return auto3Skill(u, sp, this.skill(i, sp, false), {
      enemies: this.n,
      reserveHeal,
      limit,
      feud: this.feud,
      active: this.unbroken,
      scholars: id === '1405' ? this.scholars : undefined,
      recipient: recipient !== i || id === '1414' ? this.team[recipient]?.c.name : undefined,
      companion: this.alive(this.companion),
      memo: this.memo.active(i),
      missingShield:
        id === '1414' && !!this.life && this.living().some((j) => this.life!.shield[j] <= 0),
      injured: id === '1409' && !!this.life && this.life.fraction(this.life.lowest()) < 0.65,
      enhanced:
        id === '1401'
          ? !!this.inspiration
          : id === '1402'
            ? this.countDown < Infinity
            : id === '8007'
              ? this.epic > 0 && !!this.memory
              : id === '1014' && this.sword,
    })
  }
  private autoPoem(i: number, available: number[]) {
    return auto3Poem(this.team, available, heirs, this.poetry, this.best(i), (j) => {
      switch (this.team[j].id) {
        case '1402':
          return !this.at(j).has('浪漫')
        case '1404':
          return true
        case '1405':
          return !this.at(j).has('真知')
        default:
          return false
      }
    })
  }
  skill(i: number, sp: number, smart: boolean, reserve = 0) {
    const u = this.team[i],
      id = u.id,
      b = this.at(i)
    if (this.transform) return false
    if (u.p.skillCost === 0) return true
    if (id === '1015') return sp >= 2
    if (id === '1014' && this.sword) return false
    if (!sp) return false
    if (smart && i !== this.carry && sp <= reserve && u.p.role === '输出') return false
    switch (id) {
      case '1402':
        return !this.memo.active(i)
      case '1403':
        return !b.has('神启')
      case '1409':
        return (
          !this.memo.active(i) ||
          (!!this.life && this.life.fraction(this.life.lowest()) < 0.65) ||
          sp >= 3
        )
      case '1406':
        return sp >= 3 || !this.o.has('虚弱')
      case '1410':
        return !this.o.has('海妖') || sp >= 3
      case '1412':
        return this.merit < 0 || sp >= 2
      case '1414':
        return (
          this.companion < 0 ||
          !this.alive(this.companion) ||
          (!!this.life && this.life.shield.some((x, k) => this.alive(k) && x < this.max(k) * 0.15))
        )
      case '1415':
        return !this.spirit(id)
      case '1321':
        return !this.unbroken || sp >= 3
      case '8007':
        return !this.memory || (!this.epic && sp >= 2)
      default:
        return true
    }
  }
  repeatArcher(i: number, sp: number) {
    return (
      this.team[i].id === '1015' &&
      this.shots > 0 &&
      this.shots < 5 &&
      sp >= 2 &&
      !this.f?.pendingWave &&
      !this.transform
    )
  }
  canUlt(i: number) {
    const id = this.team[i].id
    if (this.transform) return false
    if (id === '1407' && this.cast) return false
    if (id === '1408' && !this.smart && this.e('1415') && !this.poetry.has(i)) return false
    if (id === '1014' && this.sword) return false
    return true
  }
  // 首次激活需要24点，实际始终扣12点。溢出的追忆用于同点下一次施放。
  ultSpend(i: number) {
    return this.team[i].id === '1415' ? 12 : this.ultCost(i)
  }
  ultCost(i: number) {
    const u = this.team[i]
    if (u.id === '1415' && this.memo.active(i)) return 12
    return u.cap
  }
  restoreEnergy(i: number, n: number) {
    if (this.team[i].id === '1408') this.fires = n
    this.states[i].energy = n
  }
  readyUlt(i: number) {
    const need = this.ultCost(i) - this.states[i].energy
    if (need <= 0) return
    if (this.team[i].id === '1408') this.addFire(need)
    else if (this.team[i].id === '1415') this.remember(need)
    else if (this.team[i].id === '1407') this.states[i].energy += need
  }
  energyCap(i: number) {
    const u = this.team[i]
    return u.id === '1014' ? u.cap + (has(u, 6) ? 200 : 120) : u.cap
  }
  specialTag(i: number) {
    return specialResource(this.team[i].id)
  }
  openTurn(i: number) {
    if (this.team[i].id === '1408' && this.transform) return false
    return !this.absent(i)
  }
  private double(
    m: Spirit,
    mult: number,
    pattern: Move3['pattern'],
    loss: number,
    flat = false,
    basic = true,
  ) {
    this.memoJob(
      m,
      m.name + ' · 连携',
      {
        kind: 'joint',
        turn: false,
        basic,
        tag: '连携',
        bonus: m.id === '1402' ? this.jointBonus(m.owner) : 0,

        aim: this.f?.index,
        pattern,
        toughness: loss,
        ...(flat ? { flat: mult } : { mult }),
      },
      true,
    )
  }
  private startBody(i: number) {
    const u = this.team[i]
    this.fires = Math.max(0, this.fires - 12)
    this.bodyTurns = val(u, 'ult', 3)
    this.power = Math.min(7, this.power + val(u, '05'))
    this.bodyTimer = 0
    this.bodySpeed = this.baseExtraSpeed(i)
    if (has(u, 1)) this.at(i).set('负世', 3, { cd: 50 })
    this.resize()
  }
  private zoneSort() {
    if (!this.f) return
    const ids = this.f.livingEnemies()
    // 同级目标的排序以当前生命作判据。只在大招重排时比较。
    ids.sort(
      (a, b) =>
        Number(this.f!.foes[b].target.rank === 'elite') -
          Number(this.f!.foes[a].target.rank === 'elite') || this.f!.foes[b].hp - this.f!.foes[a].hp,
    )
    const list = ids.map((j) => this.target(j)?.read ?? 0).sort((a, b) => b - a)
    ids.forEach((j, k) => {
      const o = this.target(j)
      if (o) o.read = list[k]
    })
  }
  private studyAttack(i: number) {
    if (has(this.team[i], 4))
      this.at(i).set('学者' + (this.study++ % 2 === 0 ? '一' : '二'), 2, { atkPct: 30 })
  }
  private maxRead() {
    if (!this.f) return 1
    const seq = this.f.livingEnemies(),
      p = seq.indexOf(this.f.index)
    return Math.max(...seq.slice(Math.max(0, p - 1), p + 2).map((j) => this.target(j)?.read ?? 0))
  }
  before(i: number, a: Action, sp: number, job?: Extra3, recasting = false): Move3 | undefined {
    const u = this.team[i],
      id = u.id,
      b = this.at(i),
      skill = a === 'skill',
      ult = a === 'ult',
      basic = a === 'basic',
      k = this.best(i)
    const t = job?.third,
      m = t?.memo
    // 长夜月监听施技，和「攻击结束」是两个时点。连喷仍逐次获得能量与忆质。
    if (this.e('1413') && (id === '1413' || m) && t?.kind !== 'joint') {
      this.charge('1413', 5)
      this.addNight(1)
    }
    if (id === '1413' && (!job || m)) {
      if (m) this.memo.lose(i, m.hp * 0.05)
      else if (this.life) this.life.lose(i, this.life.hp[i] * 0.05)
      b.set('夜色', 2, { cd: 15 })
      this.night?.buff.set('夜色', 2, { cd: 15 })
      if (!job && a === 'basic') this.lastNight = this.key
      // 先结算施技和 5% 耗血，再锁定长夜本次实际使用的忆质。
      if (m && t?.tag === '长夜消失') {
        t.nightSpent = this.memoria
        t.flat = m.max * this.memoria * val(u, 'm07')
      } else if (m && t?.tag === '长夜') {
        t.flat = m.max * (val(u, 'm01') + Math.floor(this.memoria / 4) * val(u, 'm01', 1))
      }
    }
    if (m) {
      if (t?.turn) {
        this.memo.enter(m)
        this.f?.weather.memoEnter(i)
        // 先重置自然行动路程，再让本次充满的迷迷立即行动。
        if (m.id === '8007' && t.buffTo == null) this.addMem(5)
      }
      if (m.id !== '1402' && t?.turn) this.weave = 0
      if (m.id === '1402' && this.e('1402', 2) && t?.kind !== 'joint')
        this.weave = Math.min(3, this.weave + 1)
      this.load.memoAttack(i, t?.kind ?? 'skill', t?.buffTo == null ? 1 : 0, t?.buffTo, t?.basic)
    } else if (!job) {
      if (id === '1402' && has(u, 2)) this.weave = Math.min(3, this.weave + 1)
      else if (id !== '1402') this.weave = 0
    }
    if (id === '1402' && this.weave > 0)
      this.h.note?.('织线 · 二魂', this.weave + ' 层 · 无视防御 ' + this.weave * 14 + '%')
    if (t) {
      if (t.tag === '长夜消失' && this.poetry.has(i))
        t.bonus = (t.bonus ?? 0) + pct(this.unit('1415'), 'm24')
      if (t.tag === '真我') {
        this.truth++
        if (has(u, 1)) this.remember(6)
        if (has(u, 6) && this.truth >= 2) this.h.advanceAll(24)
        this.h.note?.(
          '真我之诗',
          '第 ' +
            this.truth +
            ' 次 · 弹射 ' +
            (t.pattern?.bounce ?? 0) +
            ' 次' +
            (has(u, 1) ? ' · 追忆 +6' : ''),
        )
      }
      if (t.copy) {
        if (t.tag === '支柱') {
          this.payPillar(i)
          // 首发可能清掉部分目标，甚至换波。复制动作按当前人数重算均分段。
          Object.assign(t, this.pillar(i))
        }
        if (id === '1401' || id === '1405') {
          // 第二次施放重新读取当前解读与质性揭露。不能沿用前一次的主目标快照。
          const next = this.before(i, 'skill', sp, undefined, true)
          if (next) Object.assign(t, next, { cost: 0, copy: true })
        }
        if (id === '1407') this.drainHP(t.boosted ? 0.4 : 0.3)
        if (id === '1404' && t.tag !== '弑神' && this.life)
          this.life.lose(i, this.life.hp[i] * (t.boosted ? 0.35 : 0.5))
        this.h.note?.('爵位 · 原战技', '再次施放，不重复扣战技点')
      } else if (id === '1405' && a === 'skill') this.studyAttack(i)
      if (t.tag === '弑神') this.charging = true
      if (t.tag === '赛飞儿' && has(u, 1)) b.set('追袭加攻', 2, { atkPct: 80 })
      if (t.tag === '大丽花' && has(u, 4)) this.all(() => this.o.set('共舞易伤', 2, { vuln: 12 }))
      t.factor = (t.factor ?? 1) * this.factor3(i, m)
      return t
    }
    const r: Move3 = { cost: skill ? (u.p.skillCost ?? 1) : basic ? -1 : 0, factor: this.factor3(i) }
    const set = (v: Move3) => Object.assign(r, v)
    if (!u.c.release.startsWith('3.')) return undefined
    switch (id) {
      case '1401':
        if (skill) {
          const boosted = this.inspiration > 0
          if (boosted && !(this.vow && i === this.merit && !recasting)) this.inspiration--
          const read = this.o.read + (has(u, 1) ? this.maxRead() / 2 : 0)
          const bonus = boosted ? read * pct(u, 'talent') * (this.scholars >= 2 ? 2 : 1) : 0
          const stage = boosted ? pct(u, '09') : pct(u, 'skill'),
            end = boosted ? pct(u, '09', 2) + bonus : 0,
            mult = stage * 3 + end
          set({
            label: boosted ? '强化战技' : '战技',
            boosted,
            mult,
            hits: [stage, stage, stage, ...(end ? [end] : [])].map((v) => v / mult),
            toughness: boosted ? 20 : 15,
            lossSplit: equal(boosted ? 4 : 3),
            reading: boosted ? read : undefined,
            bonus: boosted && read >= 42 ? 50 : 0,
            pattern: { herta: { stage, last: boosted ? pct(u, '09', 2) + bonus * 0.5 : 0 } },
            energy: 30,
          })
        }
        if (ult) {
          this.zoneSort()
          b.set('魔法', 3, { atkPct: pct(u, 'ult', 3) })
          set({
            pattern: wide,
            mult:
              u.p.ult +
              this.solution +
              (has(u, 6) ? (this.n === 1 ? 400 : this.n === 2 ? 250 : 140) : 0),
          })
        }
        break
      case '1402':
        if (skill) {
          if (this.memo.active(i)) this.memo.restore(i, this.memo.get(i)!.max * val(u, 'skill'), i)
          else {
            this.summon(i)
            r.boosted = true
          }
          r.energy = 20
        }
        if (ult) {
          const x = this.summon(i)
          x.hp = x.max
          x.buff.set('至高之姿', 999)
          this.countDown = 100
        }
        if (basic && this.countDown < Infinity && this.spirit(id)) {
          const pattern = { splash: val(u, '08', 1) / val(u, '08'), loss: 5 }
          set({
            label: '连携普攻',
            cost: 0,
            mult: pct(u, '08'),
            boosted: true,
            pattern,
            toughness: 10,
            energy: 20,
            bonus: this.jointBonus(i),
          })
        }
        if (basic && this.spirit(id)) this.seam = this.key
        break
      case '8007':
        if (skill) {
          const exist = this.memory
          const x = this.summon(i)
          if (exist) {
            this.memo.restore(i, x.max * val(u, 'skill'), i)
            this.addMem(10)
          }
        }
        if (ult) {
          const x = this.summon(i)
          this.addMem(40)
          this.memoJob(x, '迷迷 · 终结技', {
            kind: 'talent',
            turn: false,
            forceCrit: has(u, 6),
            mult: pct(u, 'ult'),
            pattern: wide,
            toughness: 20,
          })
        }
        if (basic && this.epic && this.memory) {
          for (const k of ['冻结', '控制', '禁锢']) this.memory.buff.clear(k)
          set({
            label: '连携普攻',
            cost: 0,
            boosted: true,
            mult: pct(u, '08'),
            pattern: wide,
            toughness: 10,
            energy: 30,
            bonus: this.load.boundBasic(i),
          })
        }
        break
      case '1403':
        if (basic) r.pattern = { splash: 0.5, loss: 5 }
        if (skill) {
          b.set('神启', 3)
          r.buffTo = -1
        }
        if (ult) {
          b.set('缇宝结界', 2)
          this.fieldUses.clear()
          this.resize()
          r.pattern = wide
        }
        break
      case '1404':
        if (skill) {
          const strong = this.feud
          this.life?.lose(i, this.life.hp[i] * (strong ? 0.35 : 0.5))
          set({
            label: strong ? '血仇 · 弑王成王' : '战技',
            boosted: strong,
            cost: 0,
            hpScale: true,
            mult: strong ? pct(u, '09') : pct(u, 'skill'),
            pattern: { splash: strong ? 0.6 : val(u, 'skill', 1) / val(u, 'skill'), loss: 10 },
          })
        }
        if (ult) {
          this.life?.heal(i, i, this.max(i) * val(u, 'ult', 2), 'ult')
          this.wrath(20)
          r.pattern = { splash: val(u, 'ult', 1) / val(u, 'ult'), loss: 20 }
          b.set('嘲讽', 2)
        }
        break
      case '1407':
        if (skill) {
          const boosted = !!this.cast
          this.drainHP(boosted ? 0.4 : 0.3)
          set({
            label: boosted ? '冥龙连携' : '战技',
            boosted,
            mult: boosted ? pct(u, '09', 1) : pct(u, 'skill', 1),
            hpScale: true,
            pattern: boosted ? wide : { splash: val(u, 'skill', 2) / val(u, 'skill', 1), loss: 10 },
          })
        }
        if (ult) {
          this.dragonScale = this.poetry.has(i)
            ? (Math.max(0, this.states[i].energy) / 340) *
              (val(this.unit('1415'), 'm17', 1) + (this.n <= 2 ? val(this.unit('1415'), 'm17', 4) : 0))
            : 0
          this.states[i].energy = 0
          this.summon(i)
        }
        break
      case '1405':
        if (skill || basic) {
          r.disclosed = this.weakCount() >= 5
          if (b.has('真知')) b.set('真知共享', 999)
        }
        if (skill) {
          const n = b.has('真知') ? 8 : 5
          set({
            mult: n * pct(u, 'skill'),
            pattern: { bounce: n, loss: 5, unique: true },
            hits: equal(n),
            toughness: 10 + 5 * (n - 1),
            lossSplit: [10, ...Array(n - 1).fill(5)].map((v) => v / (5 + 5 * n)),
            bonus: Math.min(5, this.n) * pct(u, 'skill', 2),
          })
          this.studyAttack(i)
        }
        if (ult) {
          this.all(() => this.o.set('升华', 1))
          r.pattern = wide
        }
        break
      case '1409':
        if (skill || ult) {
          this.summon(i)
          if (ult) {
            b.set('雨过天晴', 3)
            this.resize()
          }
          for (const j of this.living()) this.h.clean(i, j)
          this.healAll(i, this.max(i) * val(u, a) + val(u, a, 1), a)
          this.memo.restore(i, this.max(i) * val(u, a, ult ? 5 : 2) + val(u, a, ult ? 6 : 3), i)
          r.buffTo = -1
        }
        break
      case '1406':
        if (skill || ult) {
          this.patron = this.key
          if (skill) b.set('怪盗', 2, { atkPct: pct(u, 'skill', 4) })
          if (ult) {
            this.cash = this.ledger
            this.ledger = 0
            r.pattern = { splash: pct(u, 'ult', 3) / u.p.ult, loss: 20 }
          } else r.pattern = { splash: 0.5, loss: 10 }
        }
        break
      case '1408':
        if (skill) {
          this.addFire(2)
          r.pattern = { splash: 0.4, loss: 10 }
        }
        if (ult) this.startBody(i)
        break
      case '1014':
        if (skill) {
          b.set('风王', 2, { cd: 50 })
          const spend = this.checkSword(i)
          // 每层给主目标和邻位增加相同的倍率点数。录像中的 12 层时两者分别为 318 与 243。
          const extra = spend ? this.resonance * (pct(u, 'skill', 3) + (has(u, 2) ? 7 : 0)) : 0
          if (spend) {
            r.mult = u.p.skill + extra
            r.tag = '共鸣释放'
          } else this.recordResonance(3)
          r.pattern = { splash: (pct(u, 'skill', 1) + extra) / (u.p.skill + extra), loss: 10 }
        }
        if (ult) {
          b.set('炉心', 2, { bonus: pct(u, 'talent', 2) })
          this.sword = true
          const n = val(u, 'ult', 2)
          r.pattern = {
            ...wide,
            bounce: n,
            extra: pct(u, 'ult', 1) / u.p.ult,
            loss: 40,
            extraLoss: 2,
            front: 40,
          }
          r.hits = [pct(u, 'ult') / u.p.ult, ...Array(n).fill(pct(u, 'ult', 1) / u.p.ult)]
          r.toughness = 40 + n * 2
          r.lossSplit = [40, ...Array(n).fill(2)].map((v) => v / (40 + n * 2))
        }
        if (basic && this.sword) {
          this.sword = false
          this.swordRelease = true
          this.recordResonance(2)
          set({
            label: '强化普攻',
            mult: pct(u, '08') + (this.n === 1 ? pct(u, '08', 3) : this.n === 2 ? pct(u, '08', 2) : 0),
            pattern: wide,
            toughness: 20,
            energy: 30,
            approximate: true,
          })
        }
        break
      case '1015':
        if (skill) {
          r.cost = 2
          r.bonus = Math.min(this.shots, has(u, 6) ? 3 : 2) * pct(u, 'skill', 1)
          this.shots++
        }
        if (ult) {
          this.arrows = Math.min(4, this.arrows + 2)
          if (has(u, 2)) {
            this.o.set('量子减抗', 2)
            this.implant(i, '量子')
            this.o.weak.set('量子', 2)
          }
        }
        break
      case '1410':
        if (skill || ult) {
          r.pattern = wide
          if (skill)
            this.all(() => {
              if (this.lands(i, 1, 'sirenVulnerability'))
                this.o.set('海妖', 3, { vuln: pct(u, 'skill', 2) })
            })
          if (ult) {
            b.set('潮汐', 3)
            this.h.point(1)
          }
        }
        break
      case '1412':
        if (skill) {
          this.command(i, k)
          r.buffTo = k
        }
        if (ult) {
          if (this.merit < 0) this.merit = this.living()[0] ?? i
          this.gainMerit(2)
          this.meritHits = 0
          r.pattern = wide
          r.mult = u.p.ult + (has(u, 4) ? 240 : 0)
        }
        break
      case '1413':
        if (skill) {
          if (this.life) this.life.lose(i, this.life.hp[i] * 0.1)
          const prior = this.night,
            x = this.summon(i)
          if (prior) this.memo.restore(i, x.max * 0.5, i)
          b.set('夜幕', 2)
          this.addNight(2 + (b.has('至暗之谜') ? 12 : 0))
          if (this.memoria >= 16) {
            x.gap = 0
            this.nightLock = true
          }
        }
        if (ult) {
          const x = this.summon(i)
          this.dark += has(u, 2) ? 4 : 2
          b.set('至暗之谜', 999)
          this.memoJob(x, '长夜 · 至暗之谜', {
            flat: x.max * val(u, 'ult'),
            kind: 'talent',
            turn: false,
            pattern: wide,
            toughness: 30,
          })
        }
        break
      case '1414':
        if (skill) {
          this.appoint(i, k)
          r.buffTo = k
        }
        if (ult) {
          this.drakeShield(i, false)
          this.empowered += has(u, 2) ? 4 : 2
          if (has(u, 1)) {
            this.h.point(1)
            this.at(this.companion)?.set('同袍穿透', 3, { pen: 18 })
          }
          if (has(u, 2) && this.companion >= 0) this.drakeTimer = 0
          r.pattern = wide
        }
        break
      case '1415':
        if (skill) {
          this.remember(3)
          b.set('昔涟结界', 2)
          r.buffTo = -1
        }
        if (ult)
          this.h.note?.(
            '昔涟 · 追忆',
            (this.memo.active(i) ? '后续门槛 12' : '首次门槛 24') +
              ' · 消耗 12 · 剩余 ' +
              this.states[i].energy,
          )
        if (ult && !this.memo.active(i)) {
          r.tag = '初次追忆'
          this.summon(i)
          b.set('昔涟结界', 999)
        }
        if (basic) {
          this.remember(this.memo.active(i) ? 3 : 1)
          if (this.memo.active(i))
            set({
              label: '强化普攻',
              oceanBasic: this.oceanActive,
              afterHitBroken:
                this.oceanActive && this.f?.cfg.encounter?.rules?.oceanPerHit ? [] : undefined,
              mult: pct(u, '08') + pct(u, '08', 2),
              hpScale: true,
              toughness: 15,
              pattern: { ...wide, splash: 0.5, loss: 5 },
              cost: 0,
            })
        }
        break
      case '1321':
        if (skill) {
          b.set('大丽花结界', 3)
          r.pattern = { splash: 1, loss: 10 }
        }
        if (ult) {
          this.all(() => this.wilt(4))
          r.pattern = wide
          r.mult = u.p.ult / this.n
          r.toughness = 20 / this.n
        }
        break
    }
    return r
  }
  private jointBonus(i: number) {
    const m = this.memo.get(i)
    if (!m || !this.e('1402', 6)) return 0
    const v = Math.max(this.h.speed(i), this.memo.speed(i))
    return v > 320 ? 60 : v > 240 ? 30 : v > 160 ? 10 : 0
  }
  private dotAttack(n = 1) {
    const i = this.owner('1410')
    if (i < 0 || !this.f || !this.f.hp) return
    for (let j = 0; j < n; j++) {
      if (!this.lands(i)) continue
      const types = ['触电', '风化', '灼烧', '裂伤'],
        pool = types.filter((x) => !this.f!.foe.dots.has(i + x)),
        available = pool.length ? pool : types
      const effect =
        available[Math.floor(roll(this.seed, this.sample, 1410, this.serial++, 80) * available.length)]
      if (this.f.statusChance(effect) <= 0) continue
      const mult = pct(this.team[i], 'talent', 1)
      this.f.openingEffect(i, effect, mult, 2)
      if (has(this.team[i], 1) && this.lands(i)) this.f.echoDot(i, effect, mult)
      this.h.inflict(i)
    }
  }
  dotType(effect: string) {
    return (
      ({ 触电: '雷', 风化: '风', 灼烧: '火', 裂伤: '物理' } as Record<string, string>)[effect] ?? '物理'
    )
  }
  get dotFactor() {
    return this.e('1410', 1) ? 1.16 : 1
  }
  get oceanActive() {
    return this.e('1415') && this.on('1410', '海洋') && this.on('1410', '潮汐')
  }
  dotEcho(effect: string) {
    const i = this.owner('1410'),
      n = this.echoes.get(this.key) ?? 0
    if (
      i < 0 ||
      !this.on('1410', '潮汐') ||
      n >= (this.e('1410', 6) ? 12 : 8) ||
      effect === '海瑟音 · 结界'
    )
      return
    this.echoes.set(this.key, n + 1)
    return { slot: i, ratio: pct(this.team[i], 'ult', 3) + (has(this.team[i], 6) ? 20 : 0) }
  }
  private snapshotPatron() {
    if (this.e('1406') && this.f && this.index(this.patron) < 0) {
      const ids = this.f
        .livingEnemies()
        .sort((a, b) => this.f!.foes[b].target.hp - this.f!.foes[a].target.hp)
      if (ids.length) this.patron = this.f.foes[ids[0]].instance
    }
  }
  beforeDamage() {
    this.snapshotPatron()
  }
  record(i: number, n: number, allow = true) {
    if (!n || !this.e('1406') || !allow) return
    const j = this.owner('1406'),
      u = this.team[j],
      speed = this.h.speed(j)
    const rate = this.patron === this.key ? val(u, 'talent', 1) : 0.08
    this.ledger += n * rate * (speed >= 170 ? 2 : speed >= 140 ? 1.5 : 1) * (has(u, 1) ? 1.5 : 1)
  }
  private chargeStory(i: number, a: Action, m?: Spirit) {
    if (!this.e('1415')) return
    if (i === this.slots['1415']) {
      if (!m) this.setFuture()
      return
    }
    const slot = m ? i + 4 : i
    if (this.future.has(slot)) {
      if (!m) this.future.delete(slot)
      this.remember(1)
      this.contributors.add(slot)
    }
  }
  private addSword(i: number) {
    if (i !== this.owner('1014') && !this.e('1014')) return
    this.at(this.slots['1014']).set('炉心', 2, { bonus: pct(this.unit('1014'), 'talent', 2) })
    this.recordResonance(3)
  }
  after(
    i: number,
    a: Action,
    rows: Row[],
    r: Move3 | undefined,
    hit: boolean,
    job?: Follow,
    allied = -2,
  ) {
    const id = this.team[i].id,
      u = this.team[i],
      b = this.at(i),
      m = r?.memo,
      main = this.f?.index ?? 0
    const affected = rows.filter((x) => x.count),
      n = Math.max(1, affected.length),
      actorUlt = a === 'ult' && !job,
      skill = a === 'skill' && !job
    if (!m && actorUlt) {
      this.addSword(i)
      if (
        this.e('1403') &&
        ((id !== '1403' && !this.fieldUses.has(i)) || (id === '1403' && has(u, 6)))
      ) {
        this.fieldUses.add(i)
        const t = this.owner('1403')
        this.queue(t, '缇宝 · 追击', {
          actual: 'follow',
          follow: true,
          tag: '缇宝',
          mult: pct(this.team[t], 'talent'),
          hpScale: true,
          bonus: this.e('1403', 6) ? 729 : 0,
          pattern: wide,
          toughness: 5,
          energy: 5,
        })
      }
    }
    if (
      !m &&
      i !== this.owner('1408') &&
      this.e('1408') &&
      (allied === this.slots['1408'] || (allied === -1 && !['1309', '1403', '1415'].includes(id)))
    ) {
      // 回能技能还会触发行迹。特殊能量角色在通用 charge 入口不直接增加能量。
      const grantsEnergy =
        (actorUlt && ['1202', '1217', '1313', '1512'].includes(id)) ||
        (skill && id === '1412' && has(u, 1))
      this.addFire(1 + Number(grantsEnergy))
      this.at(this.slots['1408']).set('受援', 3, { cd: pct(this.unit('1408'), 'talent') })
    }
    if (this.e('1415') && (!job || (m && r?.turn) || a === 'follow')) this.chargeStory(i, a, m)
    if (m && m.id !== '8007' && r?.turn && this.memoryRefund && this.e('8007', 2)) {
      this.charge('8007', 8)
      this.memoryRefund = false
    }
    if (m?.id === '1415') {
      if (r?.tag === '真我' || r?.tag === '主动花与箭') this.chapters++
      // 天空与大地由德谬歌的任意忆灵技刷新，不能要求风堇或腾荒先成为赠诗目标。
      if (this.e('1409')) this.heaven = 2
      if (this.e('1414')) this.earth = 3
    }
    if (this.e('8007', 4) && specialResource(id) && !job) this.addMem(3)
    if (!m) {
      if (id === '1401') {
        if (actorUlt) {
          this.h.advance(i, 100)
          this.inspiration = Math.min(4, this.inspiration + 1 + Number(has(u, 2)))
        }
        if ((skill || r?.copy) && r?.boosted) {
          this.inspiration = Math.max(0, this.inspiration)
          if (has(u, 2)) this.h.advance(i, 35)
        }
      }
      if (id === '1402') {
        if (actorUlt || (skill && r?.boosted)) this.h.advance(i, 100)
        if (a === 'basic' && r?.boosted && this.spirit(id))
          this.double(this.spirit(id)!, pct(u, '08', 2), r.pattern!, 10)
      }
      if (id === '8007' && actorUlt) this.epic = Math.min(2, this.epic + 1)
      if (id === '8007' && r?.boosted && this.memory) {
        this.double(this.memory, pct(u, '08', 1), wide, 5)
        this.addMem(10)
        this.epic--
        if (this.poetry.has(i) && this.e('1415')) this.dance(this.slots['1415'], false)
      }
      if (id === '1407' && (skill || r?.copy) && r?.boosted && this.cast) {
        this.double(this.cast, this.max(i) * val(u, '09', 2), wide, 10, true, false)
        if (this.dragonReturn) {
          this.states[i].energy = Math.min(34000, this.states[i].energy + 10200)
          this.dragonReturn = false
        }
      }
      if (id === '1403' && r?.tag === '缇宝') {
        this.pursuitStacks = Math.min(3, (b.has('追击增伤') ? this.pursuitStacks : 0) + 1)
        b.set('追击增伤', 3, { bonus: this.pursuitStacks * 72 })
      }
      if (id === '1405' && a === 'skill' && has(u, 1) && this.sageRefund) {
        this.h.point(1)
        this.sageRefund = false
      }
      if (id === '1409' && this.heaven && (skill || actorUlt)) this.heaven--
      if (id === '1409' && this.rain && this.spirit(id)) {
        const x = this.spirit(id)!
        this.memoJob(x, '小伊卡 · 治疗转伤', {
          flat: Math.max(0, this.healBank * val(u, 'm01')),
          pattern: wide,
          toughness: 10,
          tag: '小伊卡',
          forceCrit: true,
          energy: 5,
        })
        this.healBank *= has(u, 6) ? 0.88 : 0.5
      }
      if (id === '1014') {
        if (actorUlt) {
          this.swordUlt++
          if (has(u, 6) && (this.swordUlt - 1) % 3 === 0) this.h.charge(i, 300)
        }
        if (r?.tag === '共鸣释放') {
          this.h.charge(i, this.resonance * 8)
          this.resonance = 0
        }
        if (!job && !actorUlt && has(u, 1)) this.recordResonance(1)
      }
      if (id === '1015') {
        if (skill && this.shots === 3 && has(u, 1)) this.h.point(2)
        if (r?.tag === '弓') this.h.point(1)
      }
      if (id === '1410' && b.has('暖流') && hit) {
        this.h.scaled(i, 60)
        b.clear('暖流')
      }
      if (id === '1413' && this.poetry.has(i) && (skill || actorUlt)) this.addNight(1)
      if (id === '1415' && actorUlt) {
        if (r?.tag === '初次追忆') {
          for (const k of this.living())
            if (k !== i) {
              const v = this.team[k]
              if (v.id === '1408') this.addFire(Math.max(0, 12 - this.fires))
              else if (v.id === '1308' || v.id === '1220') this.h.fillStacks(k)
              else
                this.states[k].energy = Math.max(this.states[k].energy, v.id === '1221' ? 120 : v.cap)
            }
          if (has(u, 6)) this.h.advanceAll(100)
        }
        this.song(i)
      }
      if (r?.tag === '弑神') this.charging = false
    }
    if (hit && !r?.deferAttack) {
      if (this.e('1401')) {
        const extra = this.scholars >= 2
        this.h.charge(this.slots['1401'], 3 * Math.min(5, Math.max(extra ? 3 : 1, n)))
        let top: Opponent3 | undefined
        for (const row of affected) {
          const o = this.target(row.index)
          // 强化战技收尾后先重置主目标，再结算本次攻击的通用解读与双智识行迹。
          if (o && id === '1401' && a === 'skill' && row.index === main) {
            this.read(o, 1)
            if (r?.boosted) o.read = has(u, 1) ? 15 : 1
          }
          this.read(o, 1)
          // 两名精英并存时，额外层数优先给还可获得解读的最高层目标。
          if (o && (!top || (o.read < 42 && (top.read === 42 || o.read > top.read)))) top = o
        }
        if (extra) this.read(top, u.c.path === '智识' ? 3 : 1)
      }
      this.tribbieEnergy(i, n)
      if (this.e('1015') && id !== '1015' && this.arrows) {
        this.arrows--
        this.queue(this.slots['1015'], '心眼 · 追击', {
          actual: 'follow',
          follow: true,
          tag: '弓',
          mult: pct(this.unit('1015'), 'talent'),
          energy: 5,
          toughness: 10,
        })
      }
      if (i === this.companion && this.e('1414')) {
        this.charge('1414', 6)
        this.drakeTimer = Math.max(0, this.drakeTimer - 1500 / 165)
      }
      if (this.partner === i && this.e('1321') && this.dahliaReady) {
        this.dahliaReady = false
        const d = this.slots['1321'],
          x = this.team[d],
          hits = has(x, 4) ? 10 : 5
        this.queue(d, '大丽花 · 共舞追击', {
          tag: '大丽花',
          actual: 'follow',
          follow: true,
          mult: pct(x, 'talent') * hits,
          hits: equal(hits),
          lossSplit: equal(hits),
          toughness: 3 * hits,
          pattern: { bounce: hits, random: true, loss: 3 },
          energy: 2 * hits,
        })
      }
      if (r?.tag === '大丽花') {
        if (this.petals++ % 2 === 0) this.h.point(1)
        if (has(u, 6)) {
          this.h.advance(i, 20)
          if (this.partner >= 0) this.h.advance(this.partner, 20)
        }
      }
      for (const x of affected) {
        this.h.focus(x.index)
        const o = this.o
        const damage = (x.damage ?? 0) + (x.instant ?? 0) + (x.bonus ?? 0)
        this.record(i, damage, !(id === '1406' && actorUlt))
        if (r?.tag === '赛飞儿' && has(u, 6)) this.ledger += 0.16 * damage
        if (this.f?.hp === 0) continue
        if (id === '1406' && skill && this.lands(i, 1.2)) o.set('虚弱', 2, { reduce: 10 })
        if (this.e('1406') && id !== '1406' && this.swipe && this.key === this.patron) {
          this.swipe = false
          this.queue(this.slots['1406'], '老主顾 · 追击', {
            tag: '赛飞儿',
            actual: 'follow',
            follow: true,
            mult: pct(this.unit('1406'), 'talent'),
            toughness: 20,
            energy: 5,
            aim: x.index,
          })
        }
        if (this.e('1410')) this.dotAttack()
      }
      this.h.focus(main)
      if (id === '1405' && (!job || r?.copy) && r?.disclosed && this.f?.aliveCount) {
        const hits = b.has('真知') ? 8 : 5
        this.queue(i, '质性揭露 · 额外战技', {
          tag: '质性',
          aim: this.f.foes[main].hp
            ? main
            : this.f.selectable()[
                Math.floor(
                  roll(this.seed, this.sample, 1405, this.serial++, 514) * this.f.selectable().length,
                )
              ],
          mult: hits * pct(u, 'skill'),
          pattern: { bounce: hits, loss: 5, unique: true },
          hits: equal(hits),
          lossSplit: [10, ...Array(hits - 1).fill(5)].map((v) => v / (5 + 5 * hits)),
          toughness: 5 + 5 * hits,
          energy: 30,
          bonus: pct(u, 'skill', 2) * this.n,
        })
      }
      if (
        id === '1402' &&
        this.spirit(id) &&
        this.seam >= 0 &&
        affected.some((x) => this.f?.foes[x.index].instance === this.seam)
      ) {
        if (m || has(u, 4)) {
          const garment = this.spirit(id)!
          garment.charge = Math.min(has(u, 4) ? 7 : 6, garment.charge + 1)
        }
        if (has(u, 1)) this.h.scaled(i, 20)
        if (b.has('诗篇回能')) {
          b.clear('诗篇回能')
          this.h.scaled(i, 70)
        }
      }
      if (this.transform && id === '1408')
        this.life?.heal(i, i, this.max(i) * val(u, '05', 6), 'talent')
      if (this.rain && this.e('1409', 1) && r?.tag !== '龙息终结' && r?.tag !== '长夜消失') {
        const source = this.slots['1409'],
          amount = 0.08 * this.max(source)
        if (m) {
          if (this.memo.get(i) === m && !m.outside) this.memo.restore(i, amount, source)
        } else this.life?.heal(source, i, amount, 'talent')
      }
    }
    // 先完成本次招式的回能、扣层和重新武装。队友开大也可能让 Saber 进入可释放状态。
    if (this.swordRelease && this.resonance) this.releaseSword()
    const directedSkill =
      a === 'skill' &&
      (!job || r?.tag === '支柱' || r?.tag === '弑神' || r?.tag === '质性' || r?.tag === '助战')
    if (
      this.e('1412') &&
      i === this.merit &&
      !m &&
      !r?.copy &&
      (!job || directedSkill || r?.tag === '创生')
    ) {
      if (this.vow && directedSkill && hit && !['1315', '1223'].includes(id)) {
        const copied: Move3 = {
          mult: u.p.skill,
          ...r,
          copy: true,
          actual: 'skill',
          energy: r?.energy ?? u.p.skillEnergy ?? 30,
          cost: 0,
          aim: main,
        }
        // 首发与复制的两段均享受爵位。连携后半归属第一发，其后才施放第二发。
        if (id === '1407' && r?.boosted && this.jobs[0]?.third.kind === 'joint') {
          const half = this.jobs.shift()!
          this.queue(i, '爵位 · 奇袭', copied, true)
          this.jobs.unshift(half)
        } else this.queue(i, '爵位 · 奇袭', copied, true)
        this.charge('1412', 5)
        this.h.note?.('爵位 · 奇袭', '本次复制保留爵位，第二次施放后消耗 6 点充能')
      } else if (actorUlt && this.meritFirst && this.meritCharge < 8) {
        this.meritFirst = false
        this.gainMerit(1)
      } else if (!actorUlt) {
        this.gainMerit(1)
        this.charge('1412', 5)
      }
    }
    if (r?.copy) {
      this.charge('1412', 5)
      this.meritCharge = Math.max(0, this.meritCharge - 6)
      if (this.poetry.has(this.slots['1412'])) this.gainMerit(1)
    }
    if (m && r?.turn && r.tag !== '焰息') {
      if (m.id === '1413' && r.tag === '长夜') {
        this.addNight(1)
        if (this.memoria >= 16) m.gap = 0
      }
    }
    if (this.e('1015') && this.h.sp() >= 4 && a === 'basic' && !job)
      this.at(this.slots['1015']).set('充盈', 1, { cd: 120 })
    if (!r?.deferAttack && r?.tag !== '长夜消失') this.emergency()
  }
  overlays(i: number, a: Action, rows: Row[], r: Move3 | undefined, damage: number, bonusFromMemo = 0) {
    const f = this.f,
      u = this.team[i],
      id = u.id
    const main = f?.index ?? 0,
      valid = rows.filter((t) => t.count && (!f || f.foes[t.index]?.hp))
    if (f && valid.length) {
      const biggest = valid.reduce((x, y) => (f.foes[x.index].hp >= f.foes[y.index].hp ? x : y)).index
      const n = rows.filter((x) => x.count).length
      if (this.zone) {
        const source = this.slots['1403'],
          s = this.team[source]
        this.h.focus(biggest)
        const count =
          n + Number(has(s, 2)) + Number(this.poetry.has(source) && i === source && a === 'follow')
        for (let k = 0; k < count && f.hp > 0; k++)
          this.h.direct(
            source,
            '结界 · 附加伤害',
            this.max(source) * val(s, 'ult', 2) * (has(s, 2) ? 1.2 : 1),
          )
        if (has(s, 1) && f.hp > 0) this.h.trueDamage(source, '缇宝 · 真实伤害', damage * 0.24)
      }
      if (i === this.merit && this.e('1412') && this.meritHits < 20 && !r?.memo) {
        this.meritHits++
        const s = this.slots['1412']
        this.h.focus(biggest)
        this.h.direct(
          s,
          '军功',
          this.h.atk(s) * (val(this.team[s], 'talent', 2) + (this.e('1412', 6) ? 3 : 0)),
        )
      }
      if (id === '1408' && this.transform && this.poetry.has(i)) {
        for (let z = 0; z < 5; z++) {
          const candidates = f.selectable()
          if (!candidates.length) break
          this.h.focus(
            candidates[
              Math.floor(roll(this.seed, this.sample, 1408, this.serial++, 149) * candidates.length)
            ],
          )
          this.h.direct(i, '永续的燃烧', this.h.atk(i) * val(this.unit('1415'), 'm21', 3), '火')
        }
      }
      if (r?.tag === '支柱' && has(u, 6)) {
        this.h.focus(
          f.livingEnemies().reduce((a, b) => (f.foes[a].hp >= f.foes[b].hp ? a : b), biggest),
        )
        this.h.trueDamage(i, '白厄 · 真实伤害', damage * 0.36)
      }
      for (const x of valid) {
        this.h.focus(x.index)
        const hit = (x.damage ?? 0) + (x.instant ?? 0) + (x.bonus ?? 0)
        if (this.on('1415', '昔涟结界'))
          this.h.trueDamage(
            this.slots['1415'],
            '昔涟 · 真实伤害',
            hit *
              (val(this.unit('1415'), 'skill') +
                (this.e('1415', 2) ? 0.06 * Math.min(4, this.poetry.size) : 0)),
          )
        if ((!r?.memo || this.e('8007', 1)) && this.at(i).has('迷迷的声援'))
          this.h.trueDamage(i, '迷迷的声援', (hit * (this.targets.get(i) ?? 28)) / 100)
        if (this.e('1406', 4) && this.key === this.patron)
          this.h.direct(this.slots['1406'], '赛飞儿 · 老主顾', this.h.atk(this.slots['1406']) * 0.5)
        if (id === '1406' && a === 'ult') this.h.trueDamage(i, '赛飞儿 · 清账', this.cash * (0.75 / n))
        if (id === '1402' && this.key === this.seam)
          this.h.direct(i, '间隙织线', this.h.atk(i) * val(u, 'talent'))
        if (id === '1410' && (a === 'ult' || this.poetry.has(i)))
          this.h.dot(i, a === 'ult' ? 1.5 : val(this.unit('1415'), 'm22', a === 'skill' ? 2 : 1))
        if (id === '1414' && this.companion >= 0 && this.alive(this.companion)) {
          if (r?.tag === '龙灵') {
            const instance = f.foe.instance
            const dealt = this.h.direct(
              this.companion,
              '龙灵 · 同袍',
              this.h.atk(this.companion) * val(u, 'ult', 7) * (has(u, 2) ? 2 : 1),
            )
            if (
              dealt > 0 &&
              this.team[this.companion].id === '1415' &&
              this.oceanActive &&
              f.foe.instance === instance
            )
              this.h.oceanEcho('昔涟 · 龙灵同袍')
          }
          if (r?.tag === '龙灵' && this.earth > 0)
            this.h.direct(
              this.companion,
              '献予大地之诗',
              (this.life?.shield[this.companion] ?? 0) * val(this.unit('1415'), 'm25', 3),
            )
          if (a === 'ult' && has(u, 6))
            this.h.direct(this.companion, '同袍 · 额外伤害', this.h.atk(this.companion) * 3.3)
        }
        if (this.e('1321', 1) && !this.o.used && (i === this.partner || id === '1321')) {
          this.o.used = true
          this.h.fixed(i, Math.min(300, Math.max(10, f.gauge.max * 0.25)), u.c.element)
        }
        if (this.e('1321') && id === '1310' && r?.boosted && a === 'skill') {
          this.addWeak(i)
          this.h.fixed(i, 20, '火')
          if (this.states[i].energy < u.cap / 2)
            this.h.charge(i, Math.min(0.1 * u.cap, u.cap / 2 - this.states[i].energy))
        }
        if (bonusFromMemo) this.h.direct(i, '忆灵光锥', bonusFromMemo)
      }
    }
    this.h.focus(main)
    if (id === '1406' && a === 'ult') this.ledger = has(u, 6) ? this.cash * 0.2 : 0
    if (r?.tag === '龙灵') {
      if (this.drakeGift) this.drakeGift = false
      else this.empowered = Math.max(0, this.empowered - 1)
      if (this.earth > 0) this.earth--
    }
    if (r?.tag === '最后一击') {
      if (r.renewBody) {
        this.bodyTimer = 0
        this.bodyTurns = val(u, 'ult', 3)
        this.power = Math.min(7, this.power + val(this.unit('1415'), 'm21', 8))
        this.h.note?.('永续的燃烧', '刷新额外回合，获得 4 点毁伤')
      } else this.endTransform()
    }
    const m = r?.memo
    if (r?.tag === '龙息终结' && m) {
      // Skill23 先弹射、群疗，再移除境界与死龙。收尾的治疗不积累下一轮新蕊。
      this.exploding = m
      this.healAll(i, this.max(i) * val(u, 'm06', 2) + val(u, 'm06', 3), 'talent')
      if (this.cast === m) {
        this.memo.leave(m)
        this.f?.weather.memoLeave(i)
        this.memo.exit(i)
      }
      this.exploding = undefined
    }
    if (m) {
      if (m.id === '1413' && r?.tag === '长夜消失') {
        const old = r.nightSpent ?? this.memoria
        this.memoria = Math.max(0, this.memoria - old) + (has(u, 6) ? Math.floor(old * 0.3) : 0)
        this.dark = Math.max(0, this.dark - 1)
        this.nightLock = false
        this.at(i).set('长夜离场', 1, { spdPct: 10 + Math.min(40, old) })
        this.h.point(1)
        // 舍命发生在消耗忆质之后，计入下一轮的忆质与新蕊，已离场的长夜不再获得应急治疗。
        this.memo.lose(i, m.hp, true)
        this.emergency()
      }
      if (r?.tag === '焰息' && this.cast) {
        if (r.deferAttack && this.continuesBreath()) {
          if (this.finalBreath) this.detonate(m, true)
          else this.breath(m, false)
        } else {
          this.memo.leave(m)
          this.f?.weather.memoLeave(i)
          m.buff.set('倒置的火炬', 1, { spdPct: 100 })
          if (this.dragonActs >= 3) this.memo.exit(i)
          this.emergency()
        }
      } else if (r.turn) {
        this.memo.leave(m)
        this.f?.weather.memoLeave(i)
      }
    }
  }
}
