import type { FourthBrain } from './enemyActions4'
import type { Foe4, FourthField } from './enemyField4'
import type { Hooks } from './bossField'
import type { BossMove } from './bossActions'
import { shift } from './math'

// 归寂骰面。候选种类来自历战余响的逐招记录；未读到权重时等概率不放回抽取。
const faces = [
  '提前',
  '屏障',
  '回复',
  '净化',
  '阿哈',
  '延后',
  '裂伤',
  '震荡',
  '护盾',
  '嘲讽',
  '引爆',
] as const
type Face = (typeof faces)[number]
export const dice4 = (s: FourthBrain, ordinal: number) => {
  const left: Face[] = [...faces],
    set: Face[] = []
  for (let k = 0; k < 3; k++)
    set.push(left.splice(Math.floor(s.random(2700 + ordinal * 3 + k) * left.length), 1)[0])
  return set
}
export class DiceField {
  private draws = 0
  private marked = new Map<number, number>()
  private dizzy = new Set<number>()
  constructor(private d: FourthField) {}
  private get f() {
    return this.d.f
  }
  private choices(s: FourthBrain) {
    const set = dice4(s, this.draws++)
    const l = this.f.life
    const critical = this.d.heroes().some((i) => l.fraction(i) <= 0.35)
    const priority: Face[] = [
      '阿哈',
      '提前',
      '屏障',
      '护盾',
      '净化',
      '回复',
      '引爆',
      '嘲讽',
      '延后',
      '裂伤',
      '震荡',
    ]
    if (critical) priority.unshift('回复', '屏障')
    return { set, best: priority.find((k) => set.includes(k))! }
  }
  draw(x: Foe4, s: FourthBrain, h: Hooks) {
    const { set, best } = this.choices(s)
    h.note(
      '归寂的骰子',
      '候选 ' +
        set.join('、') +
        ' · 我方 ' +
        best +
        ' · 敌方 ' +
        set.filter((k) => k !== best).join('、'),
    )
    for (const key of set) {
      if (x.hp <= 0 || this.f.done) return
      if (key === best) this.ours(key, x, h)
      else this.theirs(key, x, h)
    }
  }
  private ours(key: Face, x: Foe4, h: Hooks) {
    const l = this.f.life
    if (key === '阿哈') {
      h.extraAha?.(10)
      return
    }
    if (key === '护盾') {
      l.collectiveShield += x.target.rawDamage * 4
      return
    }
    for (const i of this.d.heroes()) {
      if (!l.alive(i)) continue
      const apply = (type: 'stun' | 'bleed' | 'taunt', turns: number, value: number, chance = 100) =>
        h.afflictions.apply(
          i,
          { type, turns, chance, value },
          '归寂骰子 · ' + key,
          x.instance * 10000 + this.draws * 4 + i,
          x.target.rawDamage,
        )
      switch (key) {
        case '提前':
          h.advance(i, 100)
          break
        case '延后':
          h.delay?.(i, 50)
          break
        case '回复':
          l.restore(i, l.max[i] * 0.25, i, false)
          break
        case '净化':
          h.afflictions.clean(i)
          break
        case '屏障':
          h.heroBarrier(i)
          break
        case '震荡':
          h.heroHit(i, x.target.rawDamage, '归寂骰子 · 震荡')
          apply('stun', 1, 25, 60)
          break
        case '裂伤':
          apply('bleed', 2, 0.5)
          break
        case '嘲讽':
          apply('taunt', 1, x.instance)
          break
        case '引爆':
          for (const tick of h.afflictions.instantDots(i))
            if (l.alive(i)) h.heroHit(i, tick.raw, '归寂骰子 · 引爆' + tick.name)
          break
      }
    }
  }
  private theirs(key: Face, x: Foe4, h: Hooks) {
    const f = this.f
    if (key === '阿哈') {
      this.d.timer(x, '好戏开场', 0)
      return
    }
    const partners = this.d.heroes()
    const source = partners.reduce((j, i) => (f.team[j].atk < f.team[i].atk ? i : j), partners[0])
    const pools = new Set<Foe4>()
    for (const j of f.livingEnemies()) {
      const y = f.foes[j]
      if (!y?.hp || y.retired) continue
      const root = y.pool?.controller ?? y
      switch (key) {
        case '回复':
          if (!pools.has(root)) root.hp = Math.min(root.target.hp, root.hp + root.target.hp * 0.25)
          pools.add(root)
          break
        case '净化': {
          // 每名敌人只移除一个负面，施加者、属性及持续时间由该实例持有。
          const k = y.dots.keys().next().value
          if (k != null) y.dots.delete(k)
          else if (y.defense.turns) y.defense.set(0)
          else if (y.slow.turns) y.slow.set(0)
          else h.clearControl?.(j)
          break
        }
        case '屏障':
          y.barrier = Math.max(1, y.barrier)
          break
        case '护盾':
          y.shield.value += y.target.rawDamage * 4
          break
        case '提前':
          y.gap = 0
          break
        case '延后':
          y.gap = shift(y.gap, -50)
          break
        case '震荡':
          h.collateral(j, x.target.rawDamage, '归寂骰子 · 震荡')
          if (y.hp > 0 && (this.d.get('8015030')?.random(5700 + this.draws * 13 + j) ?? 1) < 0.6) {
            this.dizzy.add(y.instance)
            y.gap = shift(y.gap, -25)
          }
          break
        case '裂伤': {
          if (source == null) break
          // 场景施加的裂伤独立于角色同名效果，不写入队员的施技计数。
          const k = '归寂骰子 · 裂伤'
          y.dots.set(k, { key: k, name: '裂伤', turns: 2, slot: source, mult: 50, stacks: 1, limit: 1 })
          break
        }
        case '嘲讽':
          if (source != null) this.marked.set(y.instance, source)
          break
        case '引爆':
          h.tickDots4?.(j)
          break
      }
    }
  }
  labels(x: Foe4) {
    return [
      ...(this.marked.has(x.instance) ? ['骰子 · 嘲讽'] : []),
      ...(this.dizzy.has(x.instance) ? ['骰子 · 震荡'] : []),
    ]
  }
  before(x: Foe4, m: BossMove, h: Hooks) {
    if (m.kind === 'prepare') return
    if (this.dizzy.delete(x.instance)) {
      m.kind = 'prepare'
      m.mult = 0
      m.name = '骰子震荡'
      h.note('归寂骰子', '震荡中断该次攻击')
      return
    }
    const k = this.marked.get(x.instance)
    if (k == null || m.kind !== 'single') return
    this.marked.delete(x.instance)
    if (this.d.heroes().includes(k)) {
      m.divided = [k]
      h.note('归寂骰子', '嘲讽令本次攻击改为指向' + this.f.team[k].c.name)
    }
  }
}
