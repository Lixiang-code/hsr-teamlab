import type { Unit } from './model'
import type { Loadout } from './loadout'
import { val } from './starNotes'
import { TurnCounter } from './turns'
import { remaining, shift, roll } from './math'

export const memoNames: Record<string, string> = {
  '1512': '晴空乐手',
  '1402': '衣匠',
  '8007': '迷迷',
  '1407': '死龙',
  '1409': '小伊卡',
  '1413': '长夜',
  '1415': '德谬歌',
}
export type Stat3 = {
  atk?: number
  elation?: number
  atkPct?: number
  defPct?: number
  crit?: number
  cd?: number
  bonus?: number
  spd?: number
  spdPct?: number
  pen?: number
  ignore?: number
  be?: number
  heal?: number
  hp?: number
  hpPct?: number
  res?: number
  eff?: number
  vuln?: number
  reduce?: number
}
// 角色计算攻击面板时一起读取这七项。每次按原插入顺序累加，刷新、删除或原地修改效果后立即生效。
export function offenseTotals(rows: ReadonlyMap<string, { value: Stat3 }>) {
  let crit = 0,
    cd = 0,
    bonus = 0,
    atkPct = 0,
    atk = 0,
    ignore = 0,
    pen = 0
  if (rows.size)
    for (const row of rows.values()) {
      const v = row.value
      crit += v.crit ?? 0
      cd += v.cd ?? 0
      bonus += v.bonus ?? 0
      atkPct += v.atkPct ?? 0
      atk += v.atk ?? 0
      ignore += v.ignore ?? 0
      pen += v.pen ?? 0
    }
  return { crit, cd, bonus, atkPct, atk, ignore, pen }
}
export class Timed3 {
  private rows = new Map<string, { value: Stat3; t: TurnCounter }>()
  set(label: string, n: number, v: Stat3 = {}) {
    if (n <= 0) {
      this.clear(label)
      return
    }
    const row = this.rows.get(label)
    if (row) {
      // set 会更新计时版本。在行动中刷新后，本次离开行动仍不扣回合。
      row.t.set(n)
      row.value = v
    } else {
      const t = new TurnCounter()
      t.set(n)
      this.rows.set(label, { t, value: v })
    }
  }
  offense() {
    return offenseTotals(this.rows)
  }
  sum(k: keyof Stat3) {
    if (!this.rows.size) return 0
    let x = 0
    for (const b of this.rows.values()) x += b.value[k] ?? 0
    return x
  }
  has(k: string) {
    return this.rows.has(k)
  }
  clear(k: string) {
    this.rows.delete(k)
  }
  bonusOf(k: string) {
    return this.rows.get(k)?.value.bonus ?? 0
  }
  duration(k: string) {
    return this.rows.get(k)?.t.turns ?? 0
  }
  tick(k: string) {
    const b = this.rows.get(k)
    if (b) this.set(k, b.t.turns - 1, b.value)
  }
  extend(n: number) {
    for (const b of this.rows.values()) b.t.extend(n)
  }
  enter(exclude: string[] = []) {
    for (const [name, b] of this.rows) if (!exclude.includes(name)) b.t.enter()
  }
  leave() {
    for (const [k, b] of this.rows) {
      b.t.leave()
      if (!b.t.turns) this.rows.delete(k)
    }
  }
  get count() {
    return this.rows.size
  }
  labels() {
    return Array.from(this.rows.keys())
  }
}
export type MemoFrame = {
  owner: number
  id: string
  instance: number
  name: string
  hp: number
  max: number
  shield: number
  spd: number
  wait: number | null
  turns: number
  charge: number
  status: string[]
  outside: boolean
}
export type MemoHit = { owner: number; name: string; damage: number; absorbed: number; energy: number }
export class Spirit {
  gap = 10000
  hp: number
  shield = 0
  shieldSource = -1
  turns = 0
  charge = 0
  repeat = false
  buff = new Timed3()
  readonly outside: boolean
  constructor(
    readonly owner: number,
    readonly id: string,
    readonly instance: number,
    public max: number,
    public baseSpeed: number,
  ) {
    this.hp = max
    this.outside = id === '1415'
  }
  get name() {
    return memoNames[this.id]
  }
  get immune() {
    return (
      this.buff.has('Fever') ||
      this.id === '1409' ||
      this.id === '1413' ||
      this.outside ||
      this.buff.has('至高之姿')
    )
  }
  get disabled() {
    return this.buff.has('冻结') || this.buff.has('禁锢') || this.buff.has('控制')
  }
}
type Hooks = {
  alive: (i: number) => boolean
  hpMax: (i: number) => number
  speed: (i: number) => number
  hpRatio: (i: number) => number
  gain: (i: number, n: number) => void
  loss: (m: Spirit, lost: number, kind: 'hit' | 'cost') => void
  heal: (m: Spirit, source: number, n: number, actual: number) => void
  presence?: (joined: boolean) => void
  retire: (m: Spirit) => void
  note?: (a: string, b: string) => void
}

const memoControls = new Map([
  ['freeze', '冻结'],
  ['stun', '控制'],
  ['dream', '控制'],
  ['fear', '控制'],
  ['imprison', '禁锢'],
])

export class MemoField {
  onControl?: () => boolean
  private seq = 0
  readonly slots: (Spirit | undefined)[] = []
  constructor(
    private team: Unit[],
    private load: Loadout,
    private h: Hooks,
    private seed: number,
    private sample: number,
  ) {}
  get(i: number) {
    return this.slots[i]
  }
  active(i: number) {
    return !!this.get(i) && this.h.alive(i)
  }
  all() {
    return this.slots.filter((m): m is Spirit => !!m && this.h.alive(m.owner))
  }
  get count() {
    let n = 0
    for (const x of this.slots) if (x && this.h.alive(x.owner)) n++
    return n
  }
  spawn(i: number, fraction = 1) {
    const u = this.team[i],
      id = u.id
    const old = this.get(i)
    if (old) {
      this.load.memoSpawn(i, true)
      return old
    }
    const hp = this.h.hpMax(i)
    let max = hp,
      spd = 0
    switch (id) {
      case '1512':
        max = hp * val(u, 'talent')
        break
      case '1402':
        spd = this.h.speed(i) * val(u, 'talent', 3)
        max = hp * val(u, 'talent', 4) + val(u, 'talent', 5)
        break
      case '8007':
        spd = val(u, 'talent')
        max = hp * val(u, 'talent', 1) + val(u, 'talent', 3)
        break
      case '1407':
        spd = 165
        max = 34000
        break
      case '1409':
        max = hp * val(u, 'talent')
        break
      case '1413':
        spd = 160
        max = hp * 0.5
        break
      case '1415':
        max = hp
        break
      default:
        throw Error('当前角色没有忆灵')
    }
    const m = new Spirit(i, id, ++this.seq, max, spd)
    m.hp = max * fraction
    this.slots[i] = m
    this.h.presence?.(true)
    this.load.memoSpawn(i, false)
    const gear = this.load.memoStats(i)
    if (gear.hpPct && id !== '1407') {
      m.max += (u.baseHp * gear.hpPct) / 100
      m.hp = m.max * fraction
    }
    if (['1402', '1407', '1413'].includes(id)) m.gap = 0
    this.h.note?.('忆灵召唤', u.c.name + ' → ' + m.name + ' · ' + Math.round(m.hp) + ' 生命')
    return m
  }
  exit(i: number, death = false) {
    const m = this.get(i)
    if (!m) return
    this.slots[i] = undefined
    this.h.presence?.(false)
    this.load.memoExit(i)
    this.h.note?.('忆灵离场', m.name + (death ? ' · 忆师退场' : ' · 结算离场效果'))
    if (!death) this.h.retire(m)
  }
  removeDead() {
    for (const m of this.slots) if (m && !this.h.alive(m.owner)) this.exit(m.owner, true)
  }
  speed(i: number) {
    const m = this.get(i)
    if (!m?.baseSpeed) return 0
    const g = this.load.memoSpeed(i)
    return Math.max(
      1,
      m.baseSpeed * (1 + (g.spdPct + m.buff.sum('spdPct')) / 100) +
        m.buff.sum('spd') +
        g.spd +
        (m.id === '1402' ? m.charge * val(this.team[i], 'm03') : 0),
    )
  }
  advance(i: number, pct: number) {
    const m = this.get(i)
    if (m && m.baseSpeed) m.gap = shift(m.gap, pct)
  }
  next() {
    let dt = Infinity,
      index = -1
    for (const m of this.slots)
      if (m && this.h.alive(m.owner) && m.baseSpeed) {
        const t = m.gap / this.speed(m.owner)
        if (t < dt) {
          dt = t
          index = m.owner
        }
      }
    return { dt, index }
  }
  step(dt: number) {
    for (const m of this.slots) if (m && m.baseSpeed) m.gap = remaining(m.gap, this.speed(m.owner), dt)
  }
  enter(m: Spirit) {
    m.turns++
    m.gap = 10000
    m.buff.enter()
    this.load.memoEnter(m.owner)
  }
  leave(m: Spirit) {
    if (this.get(m.owner) !== m) return
    m.buff.leave()
    if (!m.buff.has('护盾')) m.shield = 0
    this.load.memoLeave(m.owner)
    if (m.repeat && m.baseSpeed) {
      m.repeat = false
      m.gap = 0
    }
  }
  shield(i: number, source: number, n: number, turns: number, cap = n) {
    const m = this.get(i)
    if (!m || m.outside) return
    m.shield = Math.max(m.shield, Math.min(cap, n + (source === m.shieldSource ? m.shield : 0)))
    m.shieldSource = source
    m.buff.set('护盾', turns)
  }
  restore(i: number, n: number, source: number) {
    const m = this.get(i)
    if (!m || m.outside || n <= 0 || m.hp <= 0) return 0
    const gain = Math.max(0, Math.min(n, m.max - m.hp))
    m.hp += gain
    this.h.heal(m, source, n, gain)
    return gain
  }
  lose(i: number, n: number, lethal = false, kind: 'hit' | 'cost' = 'cost') {
    const m = this.get(i)
    if (!m || m.outside || m.hp <= 0) return 0
    const loss = Math.max(0, Math.min(m.hp - (lethal ? 0 : 1), n))
    if (!loss) return 0
    m.hp -= loss
    this.load.memoLoss(i, loss)
    this.h.loss(m, loss, kind)
    if (m.hp <= 0) this.exit(i)
    return loss
  }
  snapshot(): MemoFrame[] {
    return this.all().map((m) => {
      const spd = this.speed(m.owner)
      return {
        owner: m.owner,
        id: m.id,
        name: m.name,
        instance: m.instance,
        hp: m.outside ? this.h.hpRatio(m.owner) * m.max : m.hp,
        max: m.max,
        shield: m.shield,
        spd,
        wait: spd ? m.gap / spd : null,
        turns: m.turns,
        charge: m.charge,
        status: m.buff.labels(),
        outside: m.outside,
      }
    })
  }
  // 仅在单次攻击期间使用 4+主人站位 的内部编号。不会扩充或污染四人队伍的存档。
  lineup(live: number[]) {
    const slots: number[] = []
    for (const i of live) {
      slots.push(i)
      const m = this.get(i)
      if (m && !m.outside && m.hp > 0) slots.push(i + 4)
    }
    return slots
  }
  draw(live: number[], hero: number, weight: (i: number) => number, ordinal: number) {
    const pool = this.lineup(live)
    if (pool.length === live.length) return hero
    const body = live.reduce((sum, i) => sum + weight(i), 0)
    let mass = 0
    for (const i of pool)
      if (i >= 4) mass += this.team[i - 4].c.taunt * (this.team[i - 4].id === '1413' ? 4 : 1)
    let draw = roll(this.seed, this.sample, -390, ordinal, 12) * (body + mass)
    if (draw >= mass) return hero
    for (const k of pool)
      if (k >= 4) {
        draw -= this.team[k - 4].c.taunt * (this.team[k - 4].id === '1413' ? 4 : 1)
        if (draw < 0) return k
      }
    return hero
  }
  strike(i: number, raw: number, level: number, en: number, ignore = false): MemoHit | undefined {
    const m = this.get(i)
    if (!m || m.hp <= 0 || m.outside) return
    const u = this.team[i],
      def = ignore
        ? 0
        : u.def + (u.baseDef * (m.buff.sum('defPct') + this.load.memoStats(i).defPct)) / 100
    const reduced = (raw * (level + 20)) / (level + 20 + def / 10)
    const absorbed = Math.min(m.shield, reduced)
    m.shield -= absorbed
    const damage = this.lose(i, reduced - absorbed, true, 'hit')
    this.h.gain(i, en)
    return { owner: i, name: m.name, absorbed, damage, energy: en }
  }
  // 只覆盖触发时存活的忆灵，新召唤实例不继承旧实例的防火墙。
  firewall() {
    for (const m of this.all()) {
      if (m.hp <= 0) continue
      m.buff.clear('冻结')
      m.buff.clear('控制')
      m.buff.clear('禁锢')
      m.buff.set('防火墙', 1)
    }
  }
  control(i: number, name: string, chance: number, turns: number, ordinal: number) {
    const m = this.get(i)
    if (!m || m.immune || m.buff.has('防火墙')) return
    const label = memoControls.get(name)
    if (!label) return
    if (
      roll(this.seed, this.sample, -380 - i, ordinal, 45) <
      (chance / 100) * (1 - this.team[i].res / 100)
    ) {
      if (m.hp <= 0 || !this.h.alive(i) || this.onControl?.()) return
      m.buff.set(label, turns)
    }
  }
}
