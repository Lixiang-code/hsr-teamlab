// 每个战斗样本一份。敌人复用同一位置时，以实例编号区分前后两个个体。
import type { EncounterState, Action } from './encounter'
import type { EnemyMove } from './enemyActions'
import { direct, shift } from './math'
import { TurnCounter } from './turns'

type Turn = Action | 'dot' | 'bonus' | 'chain'
type DeathHit = {
  source: string
  name: string
  element: string
  raw: number
  loss: number
  defense?: number
  vulnerable?: number
}
export type Reaction = { index: number; instance: number; move?: EnemyMove; chain?: DeathHit }
type Ban = 'basic' | 'skill' | 'target' | ''
function initial(id: string) {
  return {
    points: 0,
    deerHeals: 0,
    barrier: id === '1012030',
    angry: id === '2022110',
    fervor: 0,
    wind: 0,
    windTime: new TurnCounter(),
    frost: 0,
    frostDown: 0,
    lostDrain: false,
    cover: -1,
    marked: new Set<number>(),
    ban: '' as Ban,
    rate: 0,
    penalty: 0,

    defense: new TurnCounter(),
    fragile: new TurnCounter(),
    vulnerable: 0,
  }
}
const employee = (id: string) => id === '8032010' || id === '8032020'
const company = (id: string) => employee(id) || id === '8033010'
const deny: Record<string, Ban> = { 宁静禁令: 'target', 缴械禁令: 'basic', 缄默禁令: 'skill' }
export class EnemyPassives {
  // instance 是对局内单调分配的编号，换位不会复用旧状态。
  private readonly rows: (ReturnType<typeof initial> | undefined)[] = []
  private readonly points = [0, 0, 0, 0]
  private readonly queue: Reaction[] = []
  private lock?: { source: number; target: number }
  constructor(private readonly f: EncounterState) {}
  private id(j = this.f.index) {
    return this.f.foes[j]?.target.enemyId ?? ''
  }
  private row(j = this.f.index) {
    const id = this.f.foes[j].instance
    return (this.rows[id] ??= initial(this.id(j)))
  }
  private push(j: number, x: { move: EnemyMove } | { chain: DeathHit }) {
    this.queue.push({ index: j, instance: this.f.foes[j].instance, ...x })
  }
  get pending() {
    return this.queue.length > 0
  }
  next() {
    while (this.queue.length) {
      const q = this.queue.shift()!
      const foe = this.f.foes[q.index]
      if (foe?.instance !== q.instance) continue
      if (q.move?.posthumous || foe.hp > 0) return q
    }
  }
  newWave() {
    this.rows.length = 0
    this.queue.length = 0
    this.lock = undefined
  }
  private variant(j = this.f.index) {
    return this.f.cfg.encounter?.moc ? undefined : this.f.foes[j]?.target.variant
  }
  rebirthCount(j = this.f.index) {
    return this.id(j) === '2024010' ? this.row(j).deerHeals : 0
  }
  willRebirth(j = this.f.index) {
    const x = this.f.foes[j]
    return (
      this.variant(j) === 'deerRebirth' &&
      this.id(j) === '2024010' &&
      !x.retired &&
      !x.killed &&
      x.phaseHealth.length === 1 &&
      this.rebirthCount(j) < 2
    )
  }
  /** 剧情实验只改变两个濒死窗口，不把恢复记成新的阶段或击杀。 */
  deerRebirth() {
    const f = this.f
    if (f.hp > 0 || !this.willRebirth()) return false
    this.row().deerHeals++
    f.foe.killAV = null
    f.clearAV = null
    f.hp = f.target.hp
    return true
  }
  status(j: number) {
    const s = this.row(j),
      id = this.id(j),
      a: string[] = []
    if (id === '2024010' && this.variant(j) === 'deerRebirth') a.push('回生实验 ' + s.deerHeals + '/2')
    if (s.points) a.push('绩效点 × ' + s.points)
    if (s.barrier) a.push('屏障')
    if (s.angry) a.push('嗔恚')
    if (id === '2023010' && !s.lostDrain && this.f.foes.some((x) => x.hp > 0 && x.rebirth))
      a.push('采气')
    if (s.cover >= 0) a.push('掩护支援')
    if (s.fervor) a.push('熔解 × ' + s.fervor)
    if (s.wind) a.push('风浪急旋 × ' + s.wind)
    if (s.frost) a.push('超限')
    if (s.frostDown) a.push('吞噬失败 · 降防')
    if (s.defense.turns) a.push('烛花 · 降防')
    if (s.fragile.turns) a.push('亡语易伤 ' + s.vulnerable + '%')
    if (s.marked.size) a.push('种丹')
    if (s.ban) a.push({ basic: '缴械禁令', skill: '缄默禁令', target: '宁静禁令' }[s.ban])
    if (id === '2013010')
      a.push(
        s.penalty
          ? '罚恶 · 弱点保护 ' + s.penalty + ' 回合'
          : '惩戒度 ' + Math.round((100 * s.rate) / 3) + '%',
      )
    if (id === '8002010') a.push('虚数护甲')
    if (id === '8003040') a.push('流年盾纱')
    return a
  }
  ally(i: number) {
    return this.points[i] ? ['绩效点 × ' + this.points[i]] : []
  }
  enter() {
    const s = this.row()
    s.ban = ''
    s.cover = -1
    s.defense.enter()
    s.fragile.enter()
    s.windTime.enter()
  }
  leave() {
    const s = this.row()
    s.defense.leave()
    s.fragile.leave()
    s.windTime.leave()
    if (!s.fragile.turns) s.vulnerable = 0
    if (!s.windTime.turns) s.wind = 0
  }
  interrupt() {
    const s = this.row()
    s.ban = ''
    s.cover = -1
    s.wind = 0
    s.fervor = 0
    if (this.lock?.source === this.f.foe.instance) this.lock = undefined
  }
  dispel() {
    const s = this.row()
    if (this.draining()) {
      s.lostDrain = true
      return '采气'
    }
    if (s.angry) {
      s.angry = false
      return '嗔恚'
    }
    if (s.frost) {
      s.frost = 0
      return '超限'
    }
    if (s.wind) {
      s.wind = 0
      return '风浪急旋'
    }
    return ''
  }
  draining() {
    return (
      this.id() === '2023010' && !this.row().lostDrain && this.f.foes.some((x) => x.hp > 0 && x.rebirth)
    )
  }
  bonus(i: number) {
    return 50 * (this.points[i] ?? 0)
  }
  pointsOf(j = this.f.index) {
    return this.row(j).points
  }
  shred() {
    const s = this.row()
    return (s.defense.turns ? 30 : 0) + (s.frostDown ? 50 : 0)
  }
  vulnerability() {
    return this.row().vulnerable
  }
  extraDebuffs() {
    const s = this.row()
    return Number(s.defense.turns > 0) + Number(s.frostDown > 0) + Number(s.fragile.turns > 0)
  }
  canReduce() {
    if (this.f.fiction && this.id() === '8002050' && this.f.foe.rooted) return false
    // 仅金人司阍的「奉辞罚罪」会写入该计数，其余模板无需逐段查状态表。
    return this.id() !== '2013010' || !this.row().penalty
  }
  shielded() {
    return this.id() === '1012030' && this.row().barrier
  }
  damageScale(type: string) {
    if (this.id() === '8003040') return 0.9
    // 图鉴没有给出虚数护甲减伤幅度。0.5 为可替换假设。
    if (this.id() === '8002010' && !this.f.gauge.weak(type)) return 0.5
    return 1
  }
  speed() {
    return this.row().penalty ? 30 : 0
  }
  enemyAttack() {
    const s = this.row()
    return 1 + s.frost * 0.5 + s.wind * 0.08
  }
  enemyBonus() {
    const s = this.row()
    return 1 + 0.5 * s.points + 0.06 * s.fervor
  }
  context() {
    const s = this.row()
    return { sanction: s.penalty, angry: s.angry, variant: this.variant() }
  }
  get focusTarget() {
    if (this.lock && this.f.foes.some((x) => x.hp > 0 && x.instance === this.lock?.source))
      return this.lock.target
    return undefined
  }
  private raise(j: number) {
    const s = this.row(j),
      foe = this.f.foes[j]
    if (s.penalty || foe.hp <= 0 || foe.gauge.broken || foe.gauge.has('冻结') || foe.gauge.has('禁锢'))
      return
    if (++s.rate === 3) {
      s.rate = 0
      s.penalty = 2
      this.push(j, {
        move: {
          name: '奉辞罚罪',
          kind: 'prepare',
          element: '',
          mult: 0,
          summon: ['2012010', '2012010'],
          note: '惩戒度已满，进入罚恶模式',
        },
      })
    }
  }
  command(i: number, action: Action, targets: number[]) {
    if (targets.length) this.points[i] = 0
    const foes = this.f.foes
    for (let j = 0; j < foes.length; j++) {
      const foe = foes[j]
      if (foe.hp <= 0) continue
      const s = this.row(j)
      const hit = targets.includes(j)
      if (hit && s.barrier) s.barrier = false
      if (this.id(j) === '2013010' && targets.length && (action === 'skill' || action === 'ult'))
        this.raise(j)
      if (s.ban && (s.ban === action || (s.ban === 'target' && hit)) && !foe.gauge.broken) {
        this.push(j, {
          move: {
            name: '不可违逆之责罚',
            target: i,
            kind: 'single',
            mult: 3.5,
            energy: 10,
            element: '雷',
          },
        })
      }
    }
  }
  private seize(i: number) {
    const s = this.row()
    if (i >= 0 && i < 4 && s.points > 0) {
      this.points[i] += s.points
      s.points = 0
    }
  }
  broken(i: number) {
    this.seize(i)
    this.interrupt()
  }
  /** 命中后入队。死亡效果的邻位取仍在场的相邻单位，源位置保留在这次判定中。 */
  defeated(i: number, _action: Turn) {
    const f = this.f,
      j = f.index,
      id = this.id(),
      s = this.row()
    this.seize(i)
    const dog = id === '3002030'
    const spider = id === '1012020' || id === '1012021'
    // 仅计算依赖邻位的死亡效果。
    const near: number[] = []
    if (spider || dog || id === '2022040') {
      for (let k = j - 1; k >= 0; k--)
        if (f.foes[k].hp > 0) {
          near.push(k)
          break
        }
      for (let k = j + 1; k < f.foes.length; k++)
        if (f.foes[k].hp > 0) {
          near.push(k)
          break
        }
      if (id === '2022040') for (const k of near) f.foes[k].gap = shift(f.foes[k].gap, 100)
    }
    if (dog) {
      for (const k of near) {
        f.foes[k].selfSpeed = 30
        f.foes[k].spdTimer.set(2)
        this.push(k, {
          chain: { source: f.name, name: '泼洒甜蜜', element: '物理', raw: f.target.hp * 2, loss: 0 },
        })
      }
    }
    if (id === '2022020') {
      for (const target of s.marked)
        if (f.life.alive(target))
          this.push(j, {
            move: {
              name: '丹毁',
              element: '雷',
              kind: 'single',
              mult: 4.5,
              target,
              posthumous: true,
            },
          })
      s.marked.clear()
    }
    if (id === '8001030') return 15
    const fish = id === '2012010'
    // 仅最终血条造成真正死亡。首领退场带走的召唤物不在存活名单内。
    const queen = id === '8024010' || id === '8024011'
    if (queen && (f.hasMoreBars() || f.foe.retired || f.hp > 0)) return 0
    const bug = queen || id === '8022010' || id === '8022020' || id === '8022030'
    if (spider || fish || bug) {
      const death: DeathHit = {
        source: f.name,
        name: spider ? '毁灭连锁' : fish ? '烛花' : id === '8022030' ? '蚀亡语' : '蛰亡语',
        element: spider || fish ? '火' : id === '8022030' ? '量子' : '风',
        raw: f.target.hp * (spider ? 1.2 : fish || queen ? 0.4 : id === '8022010' ? 0.5 : 0.6),
        loss: spider ? 20 : 10,
        defense: fish ? 30 : 0,
        vulnerable: bug ? 10 : 0,
      }
      for (const k of spider ? near : f.livingEnemies()) this.push(k, { chain: death })
    }
    return 0
  }
  chain(hit: DeathHit, av: number) {
    const f = this.f,
      s = this.row()
    const resistance = f.target.resistance ?? f.foe.profile?.elemental[hit.element] ?? f.cfg.resistance
    const shred = this.shred(),
      vulnerability = this.vulnerability()
    const damage = f.deal(
      'chain',
      direct({
        raw: hit.raw,
        level: f.cfg.enemyLevel,
        enemy: f.cfg.enemyLevel,
        critExtra: 0,
        bonus: 0,
        shred,
        resistance,
        vulnerability,
        broken: f.gauge.broken,
      }),
      av,
    )
    let extra = 0
    if (f.hp > 0 && this.canReduce()) {
      const effect = f.gauge.apply({
        id: 'chain',
        slot: -1,
        action: 'basic',
        element: hit.element,
        baseLoss: hit.loss,
        breakEffect: 0,
        efficiency: 0,
        shred,
        resistance,
        vulnerability,
        statusApplied: false,
      })
      if (effect.broke) {
        f.breakAV ??= av
        f.foe.breakAV ??= av
        f.foe.gap = shift(f.foe.gap, -effect.delay)
        extra = f.deal('chain', effect.damage, av)
        f.interrupt()
      }
    }
    if (f.hp > 0) {
      if (hit.defense) s.defense.set(2)
      if (hit.vulnerable) {
        s.vulnerable = Math.min(100, s.vulnerable + hit.vulnerable)
        s.fragile.set(3)
      }
    }
    return damage + extra
  }
  supportTarget() {
    const j = this.f.index,
      pool = this.f.livingEnemies().filter((k) => k !== j)
    return pool.sort(
      (a, b) =>
        Number(this.f.foes[b].target.rank === 'elite') -
          Number(this.f.foes[a].target.rank === 'elite') ||
        this.f.foes[b].target.rawDamage - this.f.foes[a].target.rawDamage,
    )[0]
  }
  before(move: EnemyMove, target: number) {
    const f = this.f,
      s = this.row(),
      id = this.id()
    if (move.name === '720度考核') {
      for (const k of f.livingEnemies())
        if (employee(this.id(k))) {
          s.points += this.row(k).points
          this.row(k).points = 0
        }
    }
    if (move.name === '掩护支援' && move.kind === 'prepare') {
      const other = this.supportTarget()
      if (other !== undefined) s.cover = f.foes[other].instance
    }
    if (move.name === '虚无命意' || move.name === '围攻打援')
      this.lock = { source: f.foe.instance, target }
    if (move.name === '无影虚击' || move.name === '霜之惩击') this.lock = undefined
    if (move.name === '种丹') s.marked.add(target)
    if (id === '8003030' && deny[move.name]) s.ban = deny[move.name]
    if (id === '1023020' && move.name === '吞噬衍生物') {
      const k = f.livingEnemies().find((k) => this.id(k) === '1022010')
      s.frost = Number(k !== undefined)
      s.frostDown = Number(k === undefined)
      return k
    }
  }
  after(move: EnemyMove, target: number, burning: boolean, windy: boolean) {
    const f = this.f,
      s = this.row(),
      id = this.id()
    if (move.name === '召遣') s.lostDrain = false
    if (move.name === '团建') {
      for (const k of f.livingEnemies()) if (employee(this.id(k))) this.row(k).points++
    }
    if (move.kind === 'prepare') return
    if (company(id)) s.points = 1
    if (id === '2013010' && move.name === '儆惧') this.raise(f.index)
    if (id === '2013010' && move.name === '缚束') s.penalty = Math.max(0, s.penalty - 1)
    if (id === '1012030') s.barrier = true
    if (id === '1023010' && burning) s.fervor = Math.min(3, s.fervor + 1)
    if (id === '8003050' && windy) {
      s.wind = Math.min(5, s.wind + 1)
      s.windTime.set(2)
    }
    if (move.posthumous || move.selfDestruct || move.name === '掩护支援' || !f.life.alive(target))
      return
    for (let j = 0; j < f.foes.length; j++) {
      if (f.foes[j].hp <= 0) continue
      const r = this.row(j)
      if (r.cover !== f.foe.instance || f.foes[j].gauge.broken) continue
      this.push(j, {
        move: {
          name: '掩护支援',
          kind: 'blast',
          mult: 2.2,
          adjacent: 1.5 / 2.2,
          target,
          element: '物理',
        },
      })
    }
  }
}
