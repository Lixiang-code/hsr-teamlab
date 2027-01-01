import { FourthBrain } from './enemyActions4'
import { fourthEnemy } from './enemy4'
import { ThirdBrain } from './enemyActions3'
import { thirdEnemy } from './enemy3'
import { EnemyBrain, type EnemyContext, type EnemyMove, type EnemyEffect } from './enemyActions'
import { bossCatalog } from './bossCatalog'
import { secondEnemy } from './enemy2'
import { SecondBrain } from './enemyActions2'
import { roll } from './math'

export type BossMove = EnemyMove & {
  barrier?: { scope: 'team' | 'self' | 'other' | 'owner'; count: number }
  shield?: { scope: 'team' | 'self' | 'owner'; hpPct: number; shared?: boolean }
  teamHealPct?: number
  ownerBuff?: { value: number; turns: number }
  historicalIceEcho?: boolean
  special?:
    | 'concert'
    | 'festival'
    | 'redeploy'
    | 'dominate'
    | 'grip'
    | 'swords'
    | 'shielded'
    | 'bloom'
    | 'fruit'
    | 'soul'
    | 'split'
    | 'lotus'
    | 'core'
    | 'detonate'
}

type Patch = Partial<BossMove>
const prep = (name: string, additional: Patch = {}): BossMove => ({
  name,
  kind: 'prepare',
  mult: 0,
  element: '',
  energy: 0,
  ...additional,
})
const one = (
  name: string,
  element: string,
  mult: number,
  energy?: number,
  additional: Patch = {},
): BossMove => ({ name, kind: 'single', element, mult, energy, ...additional })
const all = (
  name: string,
  element: string,
  mult: number,
  energy?: number,
  additional: Patch = {},
): BossMove => one(name, element, mult, energy, { kind: 'all', ...additional })
const adjacent = (
  name: string,
  element: string,
  main: number,
  side: number,
  energy?: number,
  additional: Patch = {},
): BossMove =>
  one(name, element, main, energy, {
    kind: 'blast',
    adjacent: side / main,
    adjacentEnergy: energy,
    ...additional,
  })
const fx = (type: EnemyEffect['type'], chance: number, turns: number, value: number): EnemyEffect => ({
  type,
  chance,
  turns,
  value,
})
const freeze = (value: number) => fx('freeze', 100, 1, value)
const shock = () => fx('shock', 100, 3, 0.75)
const wind = (stacks = 1) => ({ ...fx('wind', 100, 3, 0.5), stacks, maxStacks: 5 })
const arms = ['8012140', '8013141', '8012142']
const statues = ['3021020', '3021030', '3021040']
const iceLances = ['1002060', '1002061', '1002062', '1002063']

/** 每个首领或专属召唤物各自持有一份状态。事件驱动的动作不消耗自然行动。 */
export class BossBrain extends EnemyBrain {
  second?: SecondBrain
  third?: ThirdBrain
  fourth?: FourthBrain
  private stage = 1
  private parentStage = 1
  inheritStage(phase: number) {
    this.parentStage = phase
  }
  private index = 0
  private activated = false
  private enhanced = false
  private retaliation = false
  apocalyptic = false
  neutralKafka = false
  // 1037 下半的前台实体使用强化招式，换阶段不重放首个单攻。
  spearSequence = false
  silverPose: '枪尖' | '盾' | '授勋' | undefined
  silverLaurels = 0
  private prepared: BossMove[] | null = null
  private readonly stream: number[]
  readonly maxPhase: number
  constructor(id: string, seed = 0, sample = 0, slot = 0, phases?: number) {
    super(id, seed, sample, slot)
    if (fourthEnemy(id)) this.fourth = new FourthBrain(id, seed, sample, slot)
    if (thirdEnemy(id)) this.third = new ThirdBrain(id, seed, sample, slot)
    if (secondEnemy(id)) this.second = new SecondBrain(id, seed, sample, slot)
    const p = bossCatalog[id]
    if (!p) throw new RangeError('未知首领或召唤物 ' + id)
    this.maxPhase = phases ?? p.phases
    if (!Number.isSafeInteger(this.maxPhase) || this.maxPhase < 1)
      throw new RangeError('首领阶段数必须是正整数')
    this.stream = [seed, sample, slot, +id]
  }
  get phase() {
    return this.stage
  }
  resetHistoricalIceTurn() {
    this.index = this.id === '1005010' && this.stage === 2 ? -1 : 0
    this.prepared = null
    this.retaliation = false
  }
  override get charging() {
    return (
      this.fourth?.charging ?? this.third?.charging ?? this.second?.charging ?? this.prepared !== null
    )
  }
  get empowered() {
    return this.enhanced
  }
  empower() {
    this.enhanced = true
  }
  disarm() {
    this.enhanced = false
  }
  override interrupt() {
    if (this.fourth) return this.fourth.interrupt()
    if (this.third) return this.third.interrupt()
    if (this.second) return this.second.interrupt()
    const changed = this.charging || this.retaliation
    this.prepared = null
    this.retaliation = false
    return changed
  }
  override attacked(): BossMove | undefined {
    if (!this.retaliation) return
    this.retaliation = false
    if (this.id === '1004020' && this.apocalyptic) return one('霜之惩击', '冰', 3.6, 10)
    return one('折叶', '雷', 2.5)
  }
  private charge(first: BossMove[], ...after: BossMove[]) {
    this.prepared = after
    return first
  }
  private choose(turn: number, ordinal: number, length: number) {
    const [seed, sample, slot, tag] = this.stream
    return Math.floor(
      roll(seed, sample, tag, slot, this.stage * 1000000 + turn * 100 + ordinal) * length,
    )
  }
  /** 当前阶段开场只触发一次，避免恢复存档或读预览时重复召唤。 */
  opening(): BossMove[] {
    if (this.activated) return []
    this.activated = true
    if (this.fourth) return this.fourth.opening(this.stage)
    if (this.third) return this.third.opening(this.stage)
    if (this.second) return this.second.opening(this.stage)
    if (this.id === '1005010' && this.stage === 2) {
      if (this.apocalyptic) return [prep('冷酷灭世者之唤', { summon: iceLances })]
      return [prep('创世者的决意', { element: '虚数' })]
    }
    if (this.id === '3024010' && this.apocalyptic && this.stage === 2) {
      this.silverPose = '授勋'
      return [prep('授勋云集', { summon: Array(4).fill('3021020') }), prep('授勋之力')]
    }
    if (this.id === '8015010') return [prep('古兽余威', { special: 'core', summon: [...arms] })]
    if (this.id === '8015020') {
      const abundance = ['8012200', '8012200'],
        destruction = ['8012210', '8012210']
      const summon =
        this.stage === 1 ? abundance : this.stage === 2 ? destruction : [...abundance, ...destruction]
      return [prep(this.stage === 2 ? '劫数将至' : '生花', { special: 'lotus', summon })]
    }
    return []
  }
  advance(): BossMove[] {
    if (this.stage >= this.maxPhase) return []
    this.interrupt()
    this.stage++
    if (this.fourth)
      this.fourth = new FourthBrain(this.id, this.stream[0], this.stream[1], this.stream[2])
    if (this.third) this.third = new ThirdBrain(this.id, this.stream[0], this.stream[1], this.stream[2])
    if (this.second)
      this.second = new SecondBrain(this.id, this.stream[0], this.stream[1], this.stream[2])
    this.index = 0
    this.activated = false
    this.enhanced = false
    this.silverPose = undefined
    this.silverLaurels = 0
    return this.opening()
  }
  deerStrike(branches: number): BossMove {
    const count = Math.max(0, Math.min(4, Math.trunc(branches)))
    return all('斑龙触', '雷', 3.5 * (1 + count * 0.25), 20, {
      note: '枝梢 ' + count + ' 株，倍率增幅按乘算拟合',
    })
  }
  override next(context: EnemyContext = {}): BossMove[] {
    if (this.fourth) return this.fourth.next(context, this.stage)
    if (this.third) {
      if (this.spearSequence && this.stage === 2 && !this.third.count) this.third.count = 1
      return this.third.next(context, this.spearSequence ? 2 : this.stage)
    }
    if (this.second) return this.second.next(context, this.stage)
    if (this.prepared) {
      const list = this.prepared
      this.prepared = null
      // 指挥准备后虫群数量仍可能改变，按实际出手时仍存活的虫群计数。
      if (context.alliedIds && list[0]?.name === '虫群突袭') {
        const n = context.alliedIds.filter((x) =>
          ['8024010', '8024011', '8022010', '8022020'].includes(x),
        ).length
        list[0].hits = Math.min(5, Math.max(1, n))
      }
      return list
    }
    const n = this.index++
    const p = this.stage
    const allies = context.alliedIds ?? []
    const room = Math.max(0, 5 - (context.allies ?? (allies.length || 1)))
    const has = (...ids: string[]) => allies.some((id) => ids.includes(id))
    const summon = (name: string, ids: string[], props: Patch = {}) =>
      prep(name, { ...props, ...(room ? { summon: ids.slice(0, room) } : {}) })
    switch (this.id) {
      case '1004010': {
        const spike = one('刺骨凝血的寒芒', '冰', 3, 10)
        if (n % 3 === 0 && room && !has('1002011', '1002012'))
          return [summon('漫长冰期的预兆', ['1002011', '1002012']), spike]
        if (n % 3 === 1) return [one('永囚于此的白霜', '冰', 1.5, undefined, { effect: freeze(1.5) })]
        return this.charge([spike, prep('雪国圣徒的烈怒')], all('无尽长冬的绝罚', '冰', 5, 20))
      }
      case '1004020': {
        if (this.apocalyptic) {
          this.retaliation = false
          const jab = one('一意之拳', '冰', 3, 10)
          const smite = one('霜之惩击', '冰', 3.6, 10)
          if (n === 0) return [smite, jab]
          if (n === 1)
            return [jab, prep('戍卫气场', { shield: { scope: 'team', hpPct: 48, shared: true } })]
          if (n % 2 === 0) {
            this.retaliation = true
            return [prep('以牙还牙')]
          }
          return [smite, { ...smite }]
        }
        if (n % 3 === 0 && room && !has('1002050', '1002030'))
          return [
            summon('围攻打援', ['1002050', '1002030'], { lock: 'set' }),
            prep('戍卫气场', { barrier: { scope: 'other', count: 1 } }),
          ]
        if (n % 3 === 1)
          return [one('一意之拳', '冰', 3, 10), one('霜之惩击', '冰', 4.5, 15, { lock: 'use' })]
        return [all('极寒瀑流', '冰', 3.5, 15)]
      }
      case '1004030': {
        if (room && !has('1002040', '1002050') && n % 3 === 0)
          return [summon('增援协同', ['1002040', '1002050'])]
        const shot = one('驭风的子弹', '风', 3)
        if (n % 2 && (context.allies ?? allies.length) > 1)
          return [shot, prep('作战再部署', { special: 'redeploy' })]
        return n % 2
          ? [shot]
          : [one('压制射击', '风', 5, undefined, { effect: fx('delay', 100, 1, 50) })]
      }
      case '1014010': {
        const punch = one('驱逐拳击', '物理', 3, 15)
        if (room && !has('1012040') && n % 3 === 0) return [punch, summon('增效部署', ['1012040'])]
        const ray = one('延烧光束', '物理', 3, 15, { effect: fx('delay', 100, 1, 30) })
        if (n % 3 === 1)
          return [
            ray,
            all('高效轰炸', '物理', 0.2, undefined, {
              effect: fx('defDown', 100, 2, 30),
              note: '仅确认单段倍率，整招段数待核',
            }),
          ]
        return [punch, ray]
      }
      case '2004010': {
        const single = one('夜间喧嚣不止', '雷', 2.5, 10, { effect: shock() })
        const blast = adjacent('月光摩挲连绵', '雷', 3, 2, 10, { effect: shock() })
        // 校准靶保留同一出招位置，换成无控制、无额外触电的普通单攻。
        if (n % 3 === 0)
          return [
            single,
            this.neutralKafka ? one('基础雷击', '雷', 2.5, 10) : prep('言灵', { special: 'dominate' }),
          ]
        if (n % 3 === 1) return [blast]
        return [single, all('缄默厉声嘲笑', '雷', 2.5, 15)]
      }
      case '2004020': {
        const base = one('快哉风', '冰', 3.5, 10)
        if (n % 3 === 0 && room && !has('2002020', '2002021'))
          return [
            base,
            summon('燕归来', ['2002020', '2002021', '2002020', '2002021'], { special: 'swords' }),
          ]
        const slash = adjacent('破阵歌', '冰', 4, 2.5, 10)
        if (n % 3 === 1) return [one('三尺水', '冰', 4, 15, { effect: freeze(1.2) }), slash]
        return this.charge([base, prep('剑气近')], all('天河泻', '冰', 6.25, 15))
      }
      case '2024010': {
        const cry = one('呦鸣', '雷', 3.5, 20)
        const gust = all('绾风', '风', 2.8, 15)
        if (p > 1) {
          if (room && !has('2022100'))
            return [summon('衔枝·嘉实', ['2022100', '2022100']), prep('蕉覆', { special: 'shielded' })]
          if (room && !has('2022090')) return [summon('衔枝·繁花', ['2022090']), gust]
        }
        if (room && !has('2022070')) return [summon('衔枝·肃风', ['2022070']), cry]
        if (room && !has('2022080')) return [summon('衔枝·缃叶', ['2022080']), gust]
        return n % 2 ? [cry] : [gust]
      }
      case '2024020':
        return [prep(n % 2 ? '举棋不定' : '棋快一着', { note: '剧情进度和次数按循环拟合' })]
      case '3024010': {
        if (this.apocalyptic) {
          if (this.silverPose === '授勋') {
            const extra = this.silverLaurels
            this.silverLaurels = 0
            this.silverPose = undefined
            return [all('不可抵挡的命运', '物理', 3.2 + extra, 10, { note: '桂冠 × ' + extra })]
          }
          const cycle = p === 1 ? n % 8 : (n + 4) % 8
          if (cycle === 0) {
            this.silverPose = '枪尖'
            return [summon('枪之召唤', Array(4).fill('3021030'))]
          }
          if (cycle === 1 || cycle === 2) {
            return allies.filter((id) => id === '3021030').length >= 4
              ? [all('枪之横扫', '物理', 10, 10)]
              : [summon('枪之召唤', Array(4).fill('3021030'))]
          }
          if (cycle === 3) {
            this.silverPose = '授勋'
            return [summon('授勋云集', Array(4).fill('3021020')), prep('授勋之力')]
          }
          if (cycle === 5) {
            this.silverPose = '盾'
            return [summon('盾之召唤', Array(4).fill('3021040'))]
          }
          if (cycle === 6 && has('3021040')) return [prep('盾之奉还')]
          if (cycle === 7) return [prep('灵魂回收'), all('纯美的勇气赞歌', '物理', 4.5, 10)]
          return this.silverPose === '盾'
            ? [adjacent('渐臻虔诚', '物理', 3.5, 2.5, 10)]
            : [one('虔诚', '物理', 3.6, 10)]
        }
        const jab = one('虔诚', '物理', 4, 15)
        if (room && (!has(...statues) || n % 3 === 0)) {
          const count = Math.min(room, p === 1 ? 2 : 4)
          const adds = Array.from(
            { length: count },
            (_, j) => statues[this.choose(n, j, statues.length)],
          )
          return [summon('枪与盾', adds), jab]
        }
        if (n % 3 === 1)
          return [prep('坚韧灵魂', { special: 'soul' }), adjacent('渐臻虔诚', '物理', 3.6, 1.8, 10)]
        return [all('纯美的勇气赞歌', '物理', 3.6, 10)]
      }
      case '8024010':
      case '8024011': {
        const spawn = one('作战时刻', '风', 2.5, 10, { effect: wind(2) })
        if (n % 3 === 0 && room)
          return [summon('繁殖', p === 1 ? ['8022010', '8022010'] : ['8022010', '8022020']), spawn]
        const hurricane = all('飓风', '风', this.id === '8024010' ? 1.5 : 2, 10, { effect: wind() })
        if (p > 1 && n % 3 === 2) {
          const count = Math.min(5, Math.max(1, allies.filter((id) => id.startsWith('802')).length))
          return this.charge(
            [prep('指挥准备')],
            one('虫群突袭', '风', this.id === '8024010' ? 2 : 1.8, 10, {
              kind: 'bounce',
              hits: count,
              effect: wind(),
              note: '按场上虫群数拟合攻击次数',
            }),
          )
        }
        return [one('战争兵器', '风', 3, 20), hurricane]
      }
      case '8025010': {
        const shell = one('王虫炮', '量子', 3.5)
        if (n % 2 === 0) {
          const poison = one('辐裂蛰毒', '量子', 3, undefined, {
            effect: fx('entangle', 100, 1, 1.2),
            ...(room ? { summon: ['8022030'] } : {}),
          })
          return [shell, poison]
        }
        const armor = prep(p === 1 ? '孳孽虫甲' : '孕灾虫甲', { special: 'split' })
        return this.charge(
          [armor],
          p === 1 ? adjacent('热解死光', '量子', 4.8, 4) : all('坍星之卵', '量子', 6.6),
        )
      }
      case '8015010':
        return [prep('古兽余威', { note: '等待部件结算' })]
      case '8015020': {
        if (p === 1)
          return n % 2
            ? [one('盘根', '风', 3, 15, { effect: fx('delay', 100, 1, 30) })]
            : [one('弹指·成风', '风', 3, 10), all('扫尽尘云', '风', 2.8)]
        if (p === 2)
          return n % 2
            ? [prep('劫数将至', { lock: 'set', special: 'bloom' }), one('弹指·鸣雷', '雷', 3.8, 10)]
            : [all('悬星碎月', '雷', 4.5)]
        return n % 2
          ? [
              adjacent('盛怒', '虚数', 3, 2, 25, { adjacentEnergy: 12.5 }),
              one('盘根', '虚数', 3, 30, { effect: fx('delay', 100, 1, 30) }),
            ]
          : [prep('劫数将至', { special: 'bloom' }), all('玄根化生', '虚数', 3.6, 30)]
      }
      case '1005010': {
        if (this.apocalyptic) {
          if (p === 1) {
            const absent = ['1002013', '1002014'].filter((id) => !has(id))
            if (!n && room && absent.length) return [summon('漫长冰期的预兆', absent)]
            if (n % 6 === 4)
              return this.charge([prep('雪国圣徒的烈怒')], all('无尽长冬的绝罚', '冰', 3.8, 10))
            return n % 2
              ? [one('刺骨凝血的寒芒', '冰', 3, 10)]
              : [one('永囚于此的白霜', '冰', 1.8, 10, { effect: freeze(0.5) })]
          }
          if (n === -1)
            return [
              summon(
                '冷酷灭世者之唤',
                iceLances.filter((id) => !has(id)),
              ),
            ]
          if (!n)
            return this.charge(
              [prep('灭世纪的预兆', { lock: 'set' })],
              one('裂魂寒流', '冰', 3.5, 10, { lock: 'use' }),
            )
          if (n === 1) return [prep('创世者的决意', { element: '虚数' })]
          if (n % 2 === 0) return this.charge([prep('创世纪的前奏')], all('创世绝响', '虚数', 5, 20))
          return [adjacent('创世和弦', '虚数', 2, 1, 10, { effect: fx('imprison', 100, 1, 30) })]
        }
        if (p === 1) {
          const opening =
            room && !has('1002013', '1002014')
              ? summon('冷酷灭世者之唤', ['1002013', '1002014'])
              : one('碎骨寒流', '冰', 3.5)
          return this.charge(
            [opening, prep('灭世纪的预兆', { lock: 'set' })],
            one('裂魂寒流', '冰', 2.375, undefined, { lock: 'use' }),
            all('灭世冰雨', '冰', 2.5, 10),
          )
        }
        return this.charge(
          [
            one('创世和弦', '虚数', 3, undefined, { effect: fx('imprison', 100, 1, 50) }),
            prep('创世纪的前奏'),
          ],
          all('创世绝响', '虚数', 6.5, 20),
        )
      }
      case '1002011':
      case '1002012':
        return [all('冰风', '冰', 2)]
      case '1002013':
      case '1002014':
        return [all('永冬余响', '冰', 2.4, 10)]
      case '1002060':
      case '1002061':
      case '1002062':
      case '1002063':
        return [all('永冬余响', '冰', 2.5, 10)]
      case '1012040': {
        // 等待只占实验分支的一次自然行动，后续拘束、解除及蓄力仍按原顺序。
        const turn = n - Number(context.variant === 'armWait' && p === 1)
        if (turn < 0) return [prep('等待指令', { note: '实验分支 · 首动等待一次' })]
        if (turn === 0) return [prep('巨掌之间', { lock: 'set', special: 'grip' })]
        if (turn === 1) return [prep('失能电场', { lock: 'use' })]
        return this.charge(
          [prep('过载警告', { special: 'detonate' })],
          one('控场起爆', '物理', 15, 25, { selfDestruct: true }),
        )
      }
      case '2002020':
      case '2002021':
        return [one('琢玉击', '冰', 2.4)]
      case '2022070':
        return [one('怒噪', '风', 2, 15, { effect: fx('wrath', 100, 2, 0) })]
      case '2022080':
        this.retaliation = true
        return [
          prep('繁生', { selfBuff: { type: 'atk', value: 20, turns: 2, scope: 'team' } }),
          prep('复还', { counter: true }),
        ]
      case '2022090':
        return [prep('驻春', { teamHealPct: 25 })]
      case '2022100':
        return [prep(n === 0 ? '初实' : '重实', { special: 'fruit' })]
      case '3021020':
        if (this.apocalyptic) return [prep('血色女皇授勋')]
        return [prep('血色女皇授勋', { ownerBuff: { value: this.enhanced ? 24 : 12, turns: 3 } })]
      case '3021030':
        if (this.apocalyptic) return [all('纯美骑士之踵', '物理', this.enhanced ? 2.5 : 1.2)]
        return [all('纯美骑士之踵', '物理', this.enhanced ? 4 : 2.4)]
      case '3021040':
        if (this.apocalyptic)
          return [prep('捍卫的冕旒', { shield: { scope: 'self', hpPct: this.enhanced ? 25 : 15 } })]
        return [prep('捍卫的冕旒', { barrier: { scope: this.enhanced ? 'team' : 'owner', count: 1 } })]
      case '8002050':
        return [prep(['害…害怕', '跑…跑啊', '呼…逃走了'][Math.min(n, 2)])]
      case '8012140':
        if (this.enhanced && this.parentStage > 1) {
          this.disarm()
          return [all('劫虐崩裂之时', '虚数', 1, undefined, { effect: fx('imprison', 25, 1, 30) })]
        }
        if (this.enhanced) {
          this.disarm()
          return [all('荒难的割扯', '虚数', 1.5, 5, { effect: fx('imprison', 20, 1, 30) })]
        }
        return n % 2
          ? [all('荒难的割扯', '虚数', 1.5, 5, { effect: fx('imprison', 20, 1, 30) })]
          : [all('灾殃的撕裂', '虚数', 1.35, 5)]
      case '8012142':
        if (this.enhanced && this.parentStage > 1) {
          this.disarm()
          return [one('曙光黯然之时', '量子', 3.2, 15, { effect: fx('entangle', 50, 1, 0.5) })]
        }
        if (this.enhanced) {
          this.disarm()
          return [one('坠星的叩问', '量子', 3.15, 10, { effect: fx('entangle', 30, 1, 0.5) })]
        }
        return n % 2
          ? [one('坠星的叩问', '量子', 3.15, 10, { effect: fx('entangle', 30, 1, 0.5) })]
          : [one('陨落的锤锻', '量子', 3, 10)]
      case '8013141':
        if (this.parentStage === 1 || n % 2 === 0) {
          const out = [one('顺逆湮灭', '虚数', 4.8, 15)]
          if (has('8012140', '8012142')) {
            const right = has('8012140') && (!has('8012142') || n % 2 === 0)
            out.unshift(prep(this.parentStage > 1 ? '引擎升变' : right ? '虚明裂变' : '灾厄侵袭'))
          }
          return out
        }
        return this.charge([prep('灾虐前兆')], all('末日临空', '量子', 3.6, 15, { hits: 8 }))
      case '8012200':
        return [prep('锁元', { healPct: 50 })]
      case '8012210':
        if (this.enhanced) {
          this.enhanced = false
          return [prep('破灭', { lock: 'use' })]
        }
        return [prep('玄气噬身', { effect: fx('doom', 100, 2, 40) })]
      default:
        throw new RangeError('缺少首领行为 ' + this.id)
    }
  }
}
