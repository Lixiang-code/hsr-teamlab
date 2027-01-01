// 4.x 只保存随战斗变化的部分。每个状态由实际持有者的进入和离开回合驱动。
import type { Unit } from './model'
import type { Action } from './encounter'
import type { LoadoutHooks } from './loadout'
import type { MemoStats } from './amphoreusGear'
import { TurnCounter } from './turns'
import { planarcadiaItem, planarcadiaParams, isTrailCompanion } from './planarcadiaItems'

export function requiresPlanarcadia(u: Unit) {
  return u.mode === 'gear' && [u.passive, u.set1, u.set2, u.planar].some(planarcadiaItem)
}
type Key =
  | '上上签'
  | '影噬'
  | '王冠'
  | '启航'
  | '王之娱乐'
  | '新声'
  | '零食'
  | '冰饮'
  | '旋律'
  | '好戏'
  | '向着地平线'
  | '星城'
  | '普攻'
  | '戏梦'
  | '伶人'
  | '助燃'
  | '同伴'
  | '菇菇'
  | '真珠'
  | '花季'
  | '炼狱'
type Mark = { timer: TurnCounter; amount: number; source: number; key: Key }
function byCaster(key: Key) {
  return key === '菇菇' || key === '戏梦' || key === '伶人'
}
class Marks {
  // 不同装备者的同类效果相加。同一人再次触发只刷新自己的倒计时。
  private slots = new Map<string, Mark>()
  private totals?: Partial<Record<Key, number>>
  get size() {
    return this.slots.size
  }
  amount(key: Key) {
    return this.totals?.[key] ?? this.slots.get(key)?.amount ?? 0
  }
  owner(key: Key) {
    return this.slots.get(key)?.source
  }
  set(key: Key, turns: number, amount: number, source: number) {
    const slot = byCaster(key) ? key + source : key
    const prior = this.slots.get(slot)
    if (prior && prior.amount > amount && prior.source !== source) return
    if (byCaster(key)) {
      this.totals ??= {}
      this.totals[key] = (this.totals[key] ?? 0) + amount - (prior?.amount ?? 0)
    }
    const timer = prior?.timer ?? new TurnCounter()
    timer.set(turns)
    this.slots.set(slot, { timer, amount, source, key })
  }
  enter() {
    for (const { timer } of this.slots.values()) timer.enter()
  }
  leave() {
    for (const [name, { timer, amount, key }] of this.slots) {
      timer.leave()
      if (!timer.turns) {
        this.slots.delete(name)
        if (this.totals && byCaster(key)) this.totals[key] = (this.totals[key] ?? 0) - amount
      }
    }
  }
  clear() {
    this.totals = undefined
    this.slots.clear()
  }
}
function player(u: Unit) {
  return {
    p: planarcadiaParams(u.passive, u.rank),
    set: u.mode === 'gear' && u.set1 === u.set2 ? u.set1 : '',
    planar: u.mode === 'gear' ? u.planar : '',
    self: new Marks(),
    pet: new Marks(),
    ownTurn: 0,
    spent: 0,
    spentTotal: 0,
    onceReady: 0,
    galaxy: true,
    basics: 0,
    attacks: 0,
    echo: false,
    elationCount: 0,
    previous: '',
    wind: false,
    trend: false,
    elation: false,
    assist: false,
    orbit: 0,
    critGate: 0,
    advanced: false,
    charged: false,
    energyCost: 0,
    ignition: true,
    pendingAlly: undefined as number | undefined,
    original: undefined as Action | undefined,
  }
}
export type ElationStats = { elation: number; ignore: number; vulnerability: number }
export const noElation: ElationStats = { elation: 0, ignore: 0, vulnerability: 0 }
export class PlanarcadiaGear {
  private readonly members
  private readonly collection = new Map<number, Marks>()
  private readonly elationSize
  private readonly trailCount
  private turn = -1
  private inAha = false
  private punch = 0
  private enchantment = false
  private city = false
  private entered = false
  private subspace = false
  private blessing = 0
  private readonly affect: number[]
  private readonly auraSources: number[] = []
  private readonly speedSources: number[] = []
  private readonly shadowSources: number[] = []
  private readonly streamSources: number[] = []
  constructor(
    private team: Unit[],
    private h: LoadoutHooks,
  ) {
    this.members = team.map(player)
    this.elationSize = team.filter((m) => m.c.path === '欢愉').length
    this.trailCount = team.filter((m) => isTrailCompanion(m.id)).length
    this.affect = team.map((_, j) => j)
    // 只预选可能施加效果的装备来源，保留站位顺序。持有者生死和各自计时仍逐次判断。
    for (const j of this.affect) {
      switch (team[j].passive) {
        case '23054':
        case '23061':
        case '23062':
        case '23067':
          this.auraSources.push(j)
          break
        case '23063':
          this.speedSources.push(j)
          break
        case '23056':
          this.shadowSources.push(j)
          break
        case '23053':
          this.streamSources.push(j)
          break
      }
    }
  }
  private alive(i: number) {
    return !!this.team[i] && (!this.h.fight || this.h.fight.life.alive(i))
  }
  private get current() {
    return this.h.fight?.foe.instance ?? 0
  }
  private marks(id = this.current) {
    id = this.h.fight?.king?.markOwner(id) ?? id
    let mark = this.collection.get(id)
    if (!mark) {
      mark = new Marks()
      this.collection.set(id, mark)
    }
    return mark
  }
  private note(i: number, detail: string) {
    this.h.note?.('装备触发', this.team[i].c.name + ' · ' + detail)
  }
  private grant(i: number, key: Key, turns: number, amount: number) {
    for (const j of this.affect)
      if (this.alive(j)) {
        this.members[j].self.set(key, turns, amount, i)
        if (this.h.memoActive?.(j)) this.members[j].pet.set(key, turns, amount, i)
      }
    this.note(i, key + ' · ' + amount + '% · ' + turns + ' 回合')
  }
  private markAll(i: number, key: Key, turns: number, amount: number) {
    const f = this.h.fight
    if (f) {
      for (const j of f.livingEnemies()) this.marks(f.foes[j].instance).set(key, turns, amount, i)
    } else this.marks().set(key, turns, amount, i)
    this.h.debuff?.(i)
    this.note(i, key + ' · 全体敌人 ' + amount + '% · ' + turns + ' 回合')
  }
  private wave() {
    this.team.forEach((u, i) => {
      if (!this.alive(i)) return
      const s = this.members[i]
      s.charged = false
      if (u.passive === '23054') {
        this.h.charge(i, s.p[5])
        this.note(i, '上上签 · 波初固定回能 ' + s.p[5])
      }
      if (u.passive === '23064') {
        this.h.skillPoint(1)
        this.note(i, '向浪花掷下盛夏 · 波初战技点 +1')
      }
    })
  }
  open() {
    if (this.entered) return
    this.entered = true
    this.team.forEach((u, i) => {
      if (!this.alive(i)) return
      const s = this.members[i],
        p = s.p
      if (s.set === '131') s.orbit = 1
      switch (u.passive) {
        case '23054':
          s.self.set('上上签', p[3], 1, i)
          break
        case '23056':
          s.self.set('影噬', p[2], 1, i)
          break
        case '23062':
          s.self.set('王之娱乐', p[3], p[4], i)
          break
        case '23063':
          s.self.set('新声', p[3], p[2], i)
          this.h.advance?.(i, p[1])
          this.note(i, '新声 · 提前 ' + p[1] + '%')
          break
        case '23066':
          s.self.set('冰饮', p[4], p[5], i)
          break
      }
    })
    this.wave()
  }
  // 轮到每名角色的第一次进场面板判定时，常驻、全队和进场加速已经全部登记。
  gate(i: number, total: number) {
    const s = this.members[i]
    if (s.planar === '325') {
      const next = total >= 80 - 1e-8 ? 32 : total >= 40 - 1e-8 ? 20 : 0
      if (next > s.critGate) {
        s.critGate = next
        this.note(i, '零号关卡 · 暴击伤害 +' + next + '%')
      }
    }
    if (this.entered && !s.advanced && this.alive(i)) {
      s.advanced = true
      if (s.planar === '329' && total >= 40 - 1e-8) {
        this.h.advance?.(i, 40)
        this.note(i, '神的瞬息欢愉 · 入场提前 40%')
      }
      if (
        s.planar === '330' &&
        !this.subspace &&
        (this.h.speed?.(i) ?? this.team[i].spd) >= 145 - 1e-8
      ) {
        this.subspace = true
        this.note(i, '亚空异容所 · 全队击破特攻 +18%')
      }
    }
  }
  newWave() {
    this.collection.clear()
    this.wave()
  }
  resetFoe() {
    this.collection.delete(this.current)
  }
  enemyEnter() {
    this.turn = -1
    this.marks().enter()
  }
  enemyLeave() {
    this.marks().leave()
  }
  memoEnter(i: number) {
    this.members[i].pet.enter()
  }
  memoLeave(i: number) {
    this.members[i].pet.leave()
  }
  memoExit(i: number) {
    this.members[i].pet.clear()
  }
  enter(i: number) {
    const u = this.team[i],
      s = this.members[i]
    this.turn = i
    s.ownTurn++
    s.spent = 0
    s.self.enter()
    if (s.set === '131') s.orbit = Math.max(0, s.orbit - 1)
    if (u.passive === '23059' && !s.charged) {
      s.charged = true
      this.h.charge(i, s.p[1])
      this.note(i, '灼尽炼狱的新骸 · 本波首次回合回能 ' + s.p[1])
    }
  }
  leave(i: number) {
    this.members[i].self.leave()
    this.turn = -1
  }
  spent(i: number, n: number) {
    if (n <= 0 || !this.members[i]) return
    const s = this.members[i]
    if (this.team[i].passive === '23053') s.spentTotal = Math.min(s.p[4], s.spentTotal + n)
    if (this.turn !== i) return
    const before = s.spent
    s.spent += n
    if (before < 4 && s.spent >= 4) {
      if (this.team[i].passive === '23053' && !s.echo) {
        s.echo = true
        this.note(i, '推流 · 全队欢愉度 +' + s.p[3] + '%')
      }
      for (const k of this.affect)
        if (this.team[k].passive === '23061' && this.alive(k)) {
          const z = this.members[k]
          z.self.set('王冠', z.p[3], z.p[4], k)
          this.note(k, '闪耀王冠 · 3 回合')
        }
    }
  }
  ultCost(i: number, n: number) {
    this.members[i].energyCost = n
  }
  onKill() {
    if (!this.city && this.members.some((s, i) => s.planar === '326' && this.alive(i))) {
      this.city = true
      this.h.note?.('装备触发', '千星荟萃之城 · 全队暴击伤害 +12%')
    }
  }
  before(i: number, a: Action, original: Action) {
    const u = this.team[i],
      s = this.members[i],
      p = s.p
    s.original = original
    if (s.elation || s.assist) return
    if (original === 'basic') {
      if (s.set === '134') s.self.set('普攻', 2, 20, i)
      if (u.passive === '23066') s.self.set('零食', p[3], p[2], i)
    }
    if (original === 'skill') this.stackNavigator(i)
    if (a === 'follow' && s.planar === '326') s.self.set('星城', 2, 24, i)
    if (original === 'ult') {
      if (u.passive === '23062') s.self.set('王之娱乐', p[3], p[4], i)
      if (u.passive === '23066') s.self.set('冰饮', p[4], p[5], i)
      if (u.passive === '23054' && ['1502', '1503', '8009'].includes(u.id))
        s.self.set('上上签', p[3], 1, i)
      if (u.id === '1506' && u.passive === '23057') this.galaxy(i)
    }
  }
  private galaxy(i: number) {
    const s = this.members[i]
    if (!s.galaxy) return
    s.galaxy = false
    s.basics = 0
    this.h.addPunchline?.(s.p[2])
    this.note(i, '银河城 · 笑点 +' + s.p[2])
  }
  buffTarget(i: number, a: 'skill' | 'ult', target: number) {
    const u = this.team[i],
      s = this.members[i],
      p = s.p
    if (a === 'ult' && u.passive === '23054') s.self.set('上上签', p[3], 1, i)
    if (target < 0 || !this.alive(target)) return
    if (u.passive === '24006') s.pendingAlly = target
    if (target === i) {
      if (a === 'ult' && u.passive === '23057') this.galaxy(i)
      return
    }
    if (s.set === '133') {
      this.members[target].self.set('戏梦', 3, 16, i)
      if ((this.h.punchAward?.(i) ?? 0) >= 10) this.grant(i, '伶人', 3, 12)
    }
    if (a === 'skill' && u.passive === '23065' && s.ownTurn >= s.onceReady) {
      s.onceReady = s.ownTurn + 2
      this.blessing = Math.max(this.blessing, p[3])
      this.h.addPunchline?.(p[1])
      this.note(i, '当第一声阿哈响起 · 笑点 +' + p[1])
    }
  }
  private markFurnace(i: number) {
    if (!this.h.fight?.targetGone) {
      const p = this.members[i].p
      this.marks().set('炼狱', p[2], p[3], i)
      this.h.debuff?.(i)
    }
  }
  other(i: number, a: Action) {
    if (this.team[i].passive === '23059' && a === 'skill') this.markFurnace(i)
  }
  after(i: number, a: Action, hits: number) {
    const s = this.members[i],
      u = this.team[i],
      p = s.p,
      original = s.original ?? a
    if (s.assist || s.elation) return
    if (s.pendingAlly !== undefined) {
      const j = s.pendingAlly
      s.pendingAlly = undefined
      this.members[j].self.set('同伴', p[2], p[1], i)
    }
    if (original === 'basic' && u.passive === '23057' && !s.galaxy && ++s.basics >= p[3])
      s.galaxy = true
    if (original === 'skill' && hits > 0 && u.passive === '23059') this.markFurnace(i)
    if (a === 'follow' && hits > 0) {
      if (u.passive === '22008')
        s.self.set('向着地平线', p[2], Math.min(p[1] * p[3], s.self.amount('向着地平线') + p[1]), i)
      if (u.passive === '23056' && ++s.attacks % p[1] === 0) s.self.set('影噬', p[2], 1, i)
    }
    if (original === 'ult') {
      s.orbit = Math.max(0, s.orbit - 1)
      if (u.passive === '22007') this.grant(i, '好戏', p[2], p[1])
      if (u.passive === '23063') this.h.skillPoint(1)
      if (u.passive === '23067') {
        s.self.set('旋律', p[3], p[2], i)
        for (const j of this.affect)
          if (this.alive(j)) {
            this.h.advance?.(j, p[1])
            if (this.h.memoActive?.(j)) this.h.memoAdvance?.(j, p[1])
          }
        this.note(i, '你我的旋律 · 全队提前 ' + p[1] + '%')
      }
    }
    if (hits > 0 && s.set === '132') s.ignition = true
    s.original = undefined
  }
  defenseDown(i: number) {
    const s = this.members[i]
    if (!s?.ignition || s.set !== '132') return
    this.grant(i, '助燃', 2, 15)
    s.ignition = false
  }
  inflict(i: number) {
    if (this.members[i]?.set === '132' && this.h.defDown?.()) this.defenseDown(i)
  }
  gainPunch(n: number) {
    if (n > 0) this.punch += n
  }
  aha(active: boolean) {
    this.inAha = active
  }
  elationSkill(i: number, key: string, allAllies: boolean) {
    const s = this.members[i],
      u = this.team[i],
      p = s.p
    s.elation = true
    s.elationCount++
    if (s.set === '130' && !this.enchantment) {
      this.enchantment = true
      this.note(i, '卜者 · 全队欢愉度 +10%')
    }
    switch (u.passive) {
      case '21064':
        this.markAll(i, '菇菇', p[2], p[1])
        break
      case '23055':
        if (allAllies) {
          this.markAll(i, '真珠', p[2], p[3])
          this.h.charge(i, p[1])
          this.h.gearHeal?.(i, ((this.h.defense?.(i) ?? u.def) * p[4]) / 100)
        }
        break
      case '23058':
        this.markAll(i, '花季', p[2], p[1])
        break
      case '23064':
        s.wind = true
        if (s.previous && s.previous !== key) s.trend = true
        break
    }
    s.previous = key
  }
  endElationSkill(i: number) {
    const s = this.members[i]
    if (s.elation && this.team[i].passive === '23064' && s.elationCount % s.p[3] === 0)
      this.h.skillPoint(1)
    s.elation = false
    s.original = undefined
  }
  // 领航员按施放战技叠层。助战同时保留专属标签，普通战技入口会跳过它。
  stackNavigator(i: number) {
    const s = this.members[i]
    if (s.set === '131') s.orbit = Math.min(3, s.orbit + 1)
  }
  assistSkill(i: number) {
    const s = this.members[i]
    this.stackNavigator(i)
    s.assist = true
    if (this.team[i].passive === '23060') {
      const n = Math.min(s.p[2], s.self.amount('启航') + 1)
      s.self.set('启航', 2, n, i)
      this.h.charge(i, (s.p[1] * this.h.regenerate(i)) / 100)
      this.note(i, '启航 · ' + n + ' 层')
    }
  }
  endAssistSkill(i: number) {
    this.members[i].assist = false
    this.members[i].original = undefined
  }
  speedPct(i: number, pet = false) {
    let amount = 0
    for (const j of this.speedSources) if (this.alive(j)) amount += this.members[j].self.amount('新声')
    if (!pet && this.members[i].wind) amount += this.members[i].p[1]
    return amount
  }
  regen(i: number) {
    const s = this.members[i]
    if (s.self.amount('上上签')) return s.p[4]
    if (this.team[i].passive === '23058')
      return Math.floor(Math.min(s.p[6], Math.max(0, this.team[i].cap - s.p[4])) / 10) * s.p[5]
    return 0
  }
  breakBonus() {
    return this.subspace ? 18 : 0
  }
  get statuses() {
    return this.marks().size
  }
  get vulnerability() {
    const foe = this.marks()
    let shadow = 0
    for (const k of this.shadowSources) {
      const s = this.members[k]
      if (this.alive(k) && s.self.amount('影噬')) shadow = Math.max(shadow, s.p[4])
    }
    return shadow + foe.amount('真珠') + foe.amount('花季')
  }
  targetCD(i: number, down: boolean) {
    const s = this.members[i],
      m = this.marks()
    return (
      (s.set === '132' && (down || this.h.defDown?.()) ? 28 : 0) +
      m.amount('炼狱') +
      (m.owner('炼狱') === i ? (s.p[4] ?? 0) : 0)
    )
  }
  elationStats(i: number): ElationStats {
    const u = this.team[i],
      s = this.members[i],
      p = s.p
    let elation =
      (this.enchantment ? 10 : 0) +
      s.self.amount('好戏') +
      s.self.amount('同伴') +
      s.self.amount('戏梦')
    let stream = 0
    for (const j of this.streamSources) {
      const z = this.members[j]
      if (z.echo && this.alive(j)) stream = Math.max(stream, z.p[3])
    }
    elation += stream
    let ignore = s.set === '129' ? 10 + Math.min(10, Math.floor(this.punch / 5)) : 0
    switch (u.passive) {
      case '20023':
        if (this.inAha) elation += p[0]
        break
      case '21065':
        elation += p[1] * Math.min(p[2], s.elationCount)
        break
      case '21066':
        if (s.elation) ignore += p[1]
        break
      case '23053':
        ignore += p[5] * s.spentTotal
        break
      case '23057':
        ignore += p[1]
        break
      case '23064':
        if (s.trend) elation += p[2]
        break
    }
    return { elation, ignore, vulnerability: this.marks().amount('菇菇') }
  }
  stats(i: number, a?: Action | 'dot', pet = false) {
    const s = this.members[i],
      u = this.team[i],
      p = s.p,
      b = pet ? s.pet : s.self
    let crit = 0,
      cd = (this.city ? 12 : 0) + b.amount('伶人'),
      bonus = b.amount('助燃'),
      atkPct = 0,
      ignore = this.blessing
    let crown = 0,
      king = 0
    for (const j of this.auraSources) {
      if (!this.alive(j)) continue
      const z = this.members[j],
        t = z.self
      if (t.amount('上上签')) {
        crit += z.p[1]
        cd += z.p[2]
      }
      crown = Math.max(crown, t.amount('王冠'))
      king = Math.max(king, t.amount('王之娱乐'))
      cd += t.amount('旋律')
    }
    ignore += crown
    cd += king
    if (pet) return { crit, cd, bonus, atkPct, ignore }
    atkPct += b.amount('普攻') + b.amount('星城') + b.amount('零食')
    cd += s.critGate + b.amount('向着地平线')
    if (s.planar === '327' && this.trailCount >= 2 && isTrailCompanion(u.id)) cd += 32
    if (s.planar === '328') bonus += Math.min(32, Math.max(0, (u.c.maxEnergy ?? 0) - 200) * 0.2)
    if (!s.elation && (a === 'skill' || a === 'ult')) bonus += s.orbit * 18
    switch (u.passive) {
      case '20024':
        if ((this.h.punchline?.() ?? 0) >= p[0]) cd += p[1]
        break
      case '22009':
        cd += this.elationSize * p[0]
        if (this.team.some((x, j) => x.id === '1511' && this.alive(j))) cd += p[1]
        break
      case '23056':
        if (b.amount('影噬')) atkPct += p[3]
        break
      case '23060': {
        const n = b.amount('启航')
        if (s.assist) bonus += p[3] * n
        else if (n >= p[4] && a === 'ult') bonus += p[5] * n
        break
      }
      case '23061':
        if (a === 'skill' && b.amount('王冠') && !s.assist) bonus += p[1]
        break
      case '23062':
        if (a === 'ult') bonus += Math.min(p[5], p[2] * s.energyCost)
        break
      case '23066':
        if (a === 'basic' || a === 'ult' || (a === 'follow' && u.id === '1213' && u.exRank))
          ignore += b.amount('冰饮') * (b.amount('零食') ? 2 : 1)
        break
    }
    return { crit, cd, bonus, atkPct, ignore }
  }
  memoTeam(i: number, result: MemoStats) {
    const shared = this.stats(i, undefined, true)
    result.crit += shared.crit
    result.cd += shared.cd + this.marks().amount('炼狱')
    result.bonus += shared.bonus
    result.ignore += shared.ignore
    result.spdPct += this.speedPct(i, true)
    result.break += this.breakBonus()
  }
}
