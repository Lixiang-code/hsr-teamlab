// 2.x 普通图鉴技能。倍率用攻击力倍数，能量为单个目标整次施放的基础回能。
// 已确认的蓄力、触发与计数优先。没有完整出招表的敌人按 docs/enemies2.md 的循环拟合。
import type { EnemyContext, EnemyEffect } from './enemyActions'
import type { BossMove } from './bossActions'
import { roll } from './math'

type Patch = Partial<BossMove>
export const prep2 = (name: string, patch: Patch = {}): BossMove => ({
  name,
  kind: 'prepare',
  element: '',
  mult: 0,
  energy: 0,
  ...patch,
})
export const single2 = (
  name: string,
  element: string,
  mult: number,
  energy?: number,
  patch: Patch = {},
): BossMove => ({ name, element, mult, energy, kind: 'single', ...patch })
export const area2 = (
  name: string,
  element: string,
  mult: number,
  energy?: number,
  patch: Patch = {},
) => single2(name, element, mult, energy, { kind: 'all', ...patch })
const side = (
  name: string,
  element: string,
  mult: number,
  adj: number,
  energy?: number,
  patch: Patch = {},
) =>
  single2(name, element, mult, energy, {
    kind: 'blast',
    adjacent: adj / mult,
    adjacentEnergy: energy,
    ...patch,
  })
const bounce = (name: string, element: string, mult: number, hits: number, patch: Patch = {}) =>
  single2(name, element, mult, undefined, { kind: 'bounce', hits, ...patch })
const effect = (
  type: EnemyEffect['type'],
  chance: number,
  turns: number,
  value: number,
): EnemyEffect => ({ type, chance, turns, value })
const slow = () => effect('slow', 50, 2, 20)
export const wolves = new Set(['2032010', '2032020', '2033010', '2034010'])
export const monkeys = new Set(['3002011', '3002021', '3002041', '3003013'])
export const performers = new Set(['3003031', '3003041', '3003051'])

export class SecondBrain {
  private count = 0
  private pending: BossMove[] | null = null
  favorable = false
  study = 0
  conductor = false
  heat = 0
  enraged = 0
  resonating = false
  hidden = false
  moon = 0
  rage = 0
  stack = 0
  exposed = 0
  burning = 0
  dream: 'day' | 'night' | null = null
  chosen: number[] = []
  marks = 0
  timer = 0
  wager = 0
  scores = new Map<number, number>()
  constructor(
    readonly id: string,
    private seed: number,
    private sample: number,
    private slot: number,
  ) {}
  get charging() {
    return !!this.pending
  }
  roll(salt: number) {
    return roll(this.seed, this.sample, +this.id, this.slot, this.count * 400 + salt)
  }
  interrupt() {
    const old = !!this.pending
    this.pending = null
    this.heat = 0
    if (
      ['8034010', '3024020', '3003030', '3003031', '3003040', '3003041', '3003050', '3003051'].includes(
        this.id,
      )
    )
      this.count = 0
    this.moon = 0
    this.enraged = 0
    this.rage = 0
    this.hidden = false
    if (this.dream === 'day') {
      this.dream = null
      this.marks = 0
    }
    return old
  }
  restart() {
    this.count = 0
    this.pending = null
  }
  opening(p: number): BossMove[] {
    switch (this.id) {
      case '3025010':
        if (p < 3)
          return [
            prep2('有如大梦', { summon: Array(4).fill('3022010') }),
            ...(p === 2
              ? [area2('暴风骤雨的', '虚数', 2.25, 0, { note: '转阶段按群攻部分近似' })]
              : []),
          ]
        return [prep2('造物的工', { note: '九层韧性，全部属性均可削韧' })]
      case '2035010':
        if (p > 1) return [prep2('守备', { summon: ['2032040', '2032050', '2032060'] })]
        break
    }
    return []
  }
  private prime(m: BossMove, ...next: BossMove[]) {
    this.pending = next
    return [m]
  }
  next(c: EnemyContext, p: number): BossMove[] {
    if (this.pending) {
      const turn = this.pending
      this.pending = null
      return turn
    }
    const n = this.count++
    const room = Math.max(0, 5 - (c.allies ?? 1))
    const summon = (name: string, ids: string[]) =>
      prep2(name, room ? { summon: ids.slice(0, room) } : {})
    const has = (id: string) => c.alliedIds?.includes(id)
    switch (this.id) {
      case '3001010':
        return [single2('掷点', '物理', 2.5, 10, { effect: effect('resDown', 100, 1, 20) })]
      case '3001020':
        return [
          single2('邀舞', '物理', 2.5, undefined, {
            hits: 2,
            effect: { ...effect('bleed', 50, 2, 5), targetHpPct: 20 },
          }),
        ]
      case '3002010':
        return this.favorable ? [prep2('惊喜综艺')] : [area2('惊吓播报', '量子', 1.6)]
      case '3002020':
        return [single2('摇奖热身', '物理', 3, 15)]
      case '3002030':
        return [single2('邀饮', '物理', 2.5, 10)]
      case '3002040':
        return n % 2 === 0
          ? this.prime(prep2('预定闹钟'), prep2('起床铃声'))
          : [single2('清醒铁拳', '物理', 2.5, 10)]
      case '3002050':
        return [single2('桶的锤炼', '物理', 4), prep2('桶的磨砺')]
      case '3003010': {
        if (n % 3 === 1 || this.heat >= 6) {
          this.heat = 0
          return this.prime(prep2('点燃炉灶'), area2('烈焰爆炒', '火', 6.2, 20, { effect: slow() }))
        }
        return n % 3 === 2
          ? [side('旋风翻锅', '火', 2.8, 2.2, 10, { effect: slow() })]
          : [single2('大力颠勺', '火', 3.2, 10, { effect: slow() })]
      }
      case '3003020':
        if (n % 2) return this.prime(prep2('酬宾喷泉'), bounce('无限畅饮', '冰', 3.6, 4))
        return [
          ...(room && !has('3002030') ? [summon('苏乐达派对', ['3002030', '3002030'])] : []),
          single2('限量赠饮', '冰', 3.8),
        ]
      case '3003030':
      case '3003031': {
        const solo = this.id === '3003030'
        const slash = single2('鞭伤除净恶', '物理', solo ? 3.6 : 3.2, 10)
        const hit = side('责打入人心', '物理', solo ? 3 : 2.8, solo ? 3 : 2.8, 10)
        if (solo || this.conductor) {
          if (n % 2 === 0) return [slash, hit]
          this.pending = [
            single2('笼中传福音', '物理', solo ? 15 : 12, undefined, { lock: 'use' }),
            slash,
          ]
          return [hit, prep2('使者带锁链', { lock: 'set' })]
        }
        return [n % 2 ? hit : slash]
      }
      case '3003040':
      case '3003041': {
        const solo = this.id === '3003040'
        const ray = single2('光华射', '虚数', solo ? 3 : 2.8, 5)
        const dark = prep2('万暗中', { effect: effect('dream', 120, 2, 0) })
        if (solo || this.conductor) {
          if (n % 2 === 0) return [ray, dark]
          this.pending = [
            prep2('静享天赐安眠', { effectAll: true, effect: effect('dream', 50, 2, 0) }),
            ray,
          ]
          return [single2('救赎恩典', '虚数', solo ? 4.2 : 3.6, 15), prep2('圣善夜')]
        }
        return [n % 2 ? dark : ray]
      }
      case '3003050':
      case '3003051': {
        const solo = this.id === '3003050'
        const dot = () => ({
          ...effect(this.roll(55) < 0.5 ? 'feastWind' : 'feastShock', 100, 2, solo ? 1.2 : 0.9),
          maxStacks: 3,
        })
        const one = prep2('为你倾流宝血', { effect: dot() })
        const group = prep2('为你摆设筵席', { effect: dot(), effectAll: true })
        if (solo || this.conductor) {
          this.pending = [prep2('为你洗去一切罪'), one]
          return [group, prep2('使你福杯满溢', { effect: dot(), effectAll: true })]
        }
        return [n % 2 ? group : one]
      }
      case '3004010':
      case '3004012':
        return p === 1
          ? [prep2('律起，神恩独作')]
          : [
              area2('为同一律献舞', '物理', 1.75, undefined, {
                special: 'concert',
                note: '主控伤害系数拟合，异梦和宴罪逐人判定',
              }),
            ]
      case '3004020':
        return p === 1
          ? [prep2('猴群荣誉感')]
          : [
              area2('致博士：蕉学成果汇演', '量子', 1.8, undefined, {
                special: 'festival',
                note: '汇演两种属性合并近似，能量及战技点按档案参数推算',
              }),
            ]
      case '3002011':
      case '3002021':
      case '3002041':
      case '3003013': {
        const good = this.favorable
        if (this.study > 0) this.study = 0
        if (this.id === '3002011') return good ? [prep2('蕉喜假期')] : [area2('蕉吓学期', '量子', 1.5)]
        if (this.id === '3002021') return [prep2(good ? '好猴来了有学分' : '坏猴来了记大过')]
        if (this.id === '3002041') return [prep2(good ? '下课铃，冲冲冲!' : '上课铃，都坐好！')]
        if (good) return [prep2('猴啊，假期活动！'), prep2('不猴，紧急补课！')]
        if (n % 2)
          return [
            area2('连坐，尝尝焦训！', '火', 2.5, undefined, { effect: effect('burn', 100, 3, 0.5) }),
          ]
        return [
          side('体罚，尝尝蕉训！', '火', 2.6, 2, undefined, { effect: effect('burn', 80, 3, 0.5) }),
        ]
      }
      case '3011010':
        return [single2('他者凝视', '量子', 2.5, 10, { effect: effect('delay', 100, 1, 20) })]
      case '3012010':
        return [prep2('镜像认同')]
      case '3012020':
        return [single2('排异', '物理', 3, 10)]
      case '3012030':
        return [prep2('一切逝去的时间')]
      case '3012040':
        return [prep2('浮名加封')]
      case '3013010': {
        const hit = single2('怀恨礼', '量子', 3, 10)
        const all = area2('宿怨如浪翻涌', '量子', 1.8, 10)
        if (this.stack >= 5) {
          this.stack = 0
          return [bounce('痛恶如刺剔骨', '量子', 2, 3)]
        }
        return n % 2 ? [all] : [hit, prep2('怒叱如雷轰鸣')]
      }
      case '3014020': {
        const kiss = single2('葬仪之吻', '物理', 4, 15)
        const rain = area2('沦没黑雨', '物理', 2.5, 10)
        const buff = prep2('锋锐悼词', { selfBuff: { type: 'atk', value: 100, turns: 1 } })
        if (p === 1)
          return n % 3 === 0 ? [kiss, rain] : n % 3 === 1 ? [kiss, prep2('光明消歇')] : [rain, buff]
        if (n % 4 === 0) return [prep2('步入良夜')]
        if (n % 4 === 1) return [prep2('如水逝于水中'), kiss]
        return n % 4 === 2 ? [kiss, buff] : [rain, kiss]
      }
      case '3024020': {
        const punch = single2('BHF-轰炎推进', '火', 2, 10)
        const fire = side('BHF-天火', '火', n === 0 ? 2.2 : 2.4, 1.6, 10)
        if (n === 0) return [fire]
        if (n === 1) return [prep2('DHGDR-次级燃烧'), fire]
        if (n % 2 === 0)
          return [
            punch,
            area2('DHGDR-超新星过载', '火', 2.7, 20, { effect: effect('burn', 120, 3, 0.8) }),
          ]
        return [area2('BBHF-焦土作战', '火', 1.8, 15), fire]
      }
      case '2032010':
        return [
          side(
            '厮杀',
            '物理',
            1.8,
            1.8,
            10,
            this.moon ? { effect: { ...effect('bleed', 100, 2, 5), targetHpPct: 30 } } : {},
          ),
        ]
      case '2032020':
        return [single2('啃噬', '物理', 2.8, 10, this.moon ? { healPct: 40 } : {})]
      case '2033010': {
        if (this.moon)
          return n % 2
            ? [area2('合成狼毒', '物理', 1.2, undefined, { effect: effect('fear', 100, 1, 0) })]
            : [side('杀戮算法', '物理', 3.2, 1.8)]
        return n % 2 ? [side('电震咆哮', '物理', 2.6, 1.8)] : [single2('仿生利爪', '物理', 3.2, 10)]
      }
      case '2034010': {
        const bite = single2('碎剑为牙', '雷', 2, 10)
        const claw = side('斩铁成爪', '雷', 1.8, 1.5, 15)
        const thunder = area2('雷动风咆，摧枯灭朽', '雷', 2, 15, { hits: 5 })
        if (p === 2 && this.moon) {
          const phase = this.enraged++ % 3
          if (!phase)
            return [
              area2('裂地三舍，寸草不留', '雷', 0.5, undefined, {
                effect: effect('delay', 100, 1, 20),
                note: '总伤分段与固定附伤待核',
              }),
              claw,
            ]
          return [bite, phase === 1 ? claw : thunder]
        }
        return [bite, n % 2 ? thunder : claw]
      }
      case '8034010': {
        const toss = bounce('分散投资', '虚数', 1.1, p === 1 ? 5 : 8, { energy: 5, energyPerHit: true })
        const heavy = single2('押以重注', '虚数', 3.5, 10)
        const fountain = area2('点数喷泉', '虚数', 2.5, 0)
        if (this.wager) {
          const lost = [...this.scores.values()].some((n) => n < this.wager)
          return [prep2('诡弈赌约'), ...(lost ? [] : [heavy]), toss]
        }
        if (n % 2 === 1 && room)
          return [
            p === 1 ? toss : fountain,
            summon(p === 1 ? '对赌时刻' : '豪赌盛宴', Array(p === 1 ? 2 : 4).fill('8032030')),
          ]
        return p === 1 ? [heavy, fountain] : [toss, heavy]
      }
      case '8032030':
        return [prep2('运数莫测')]
      case '3025010': {
        const simple = single2('幽雅的', '虚数', 3, 10)
        const solemn = single2('庄严的', '虚数', 4, 10)
        const dream = prep2('在梦中的', { effect: effect('dream', 200, 2, 0.05) })
        if (p === 3)
          return n % 8 === 7
            ? [area2('太初有为', '虚数', 9.1, 15, { note: '无视防御力，保留抗性及减伤' })]
            : [prep2('太初有道', { note: '第 ' + ((n % 8) + 1) + ' 日' })]
        if (p === 1) {
          if (n % 3 === 0) return [simple, prep2('渐快')]
          if (n % 3 === 1) return [single2('翩翩起舞的', '虚数', 1.2, 0), solemn]
          return [simple, dream]
        }
        if (n % 4 === 0) return [simple, prep2('渐宽广', { shield: { scope: 'self', hpPct: 12.5 } })]
        if (n % 4 === 1) return [solemn, dream]
        if (n % 4 === 2) return [solemn, prep2('渐强')]
        return [area2('暴风骤雨的', '虚数', 2.25, 10), single2('暴风骤雨的', '虚数', 2.75, 0)]
      }
      case '3022010':
        return [single2('受折磨的', '虚数', 3, 10, { effect: effect('delay', 100, 1, 5) })]
      case '2035010': {
        const strike = single2('枪刃·剑牙', '风', 3.5, 10)
        const heavy = single2('巨钺·铁爪', '风', 4, 10, { effect: effect('weaken', 100, 2, 20) })
        if (p === 3) {
          if (n % 3 === 1) return [strike, prep2('风胄雷鞮')]
          if (n % 3 === 2)
            return [
              area2('席卷乾圜，气吞坤矩', '风', 3.6, 20, {
                note: '基准取喰云之首强化值，未击破部件加成待核',
              }),
              heavy,
            ]
          return [strike, prep2('束身天除')]
        }
        if (n % 2 === 0) return [p === 1 ? heavy : strike, prep2('束身天除')]
        return p === 1 ? [area2('寸飚', '风', 3.6, 10), strike] : [strike, heavy]
      }
      case '2032040':
        return this.resonating
          ? [area2('吐纳太虚', '风', 3.6, undefined, { effect: effect('wrath', 100, 1, 0) })]
          : [area2('喰云', '风', 2.4)]
      case '2032050':
        return this.resonating ? [side('裂决天维', '风', 4.8, 4.8)] : [side('裂维', '风', 3, 3)]
      case '2032060':
        return this.resonating
          ? [area2('荡涤尘寰', '风', 3.6, undefined, { effect: effect('weaken', 100, 2, 20) })]
          : [area2('辟尘', '风', 2.4)]
      default:
        throw new RangeError('缺少二期敌人行动 ' + this.id)
    }
  }
}
