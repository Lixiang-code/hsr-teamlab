import type { EnemyContext } from './enemyActions'
import type { BossMove } from './bossActions'
import { prep2 as prep, single2 as one, area2 as all } from './enemyActions2'
import { roll } from './math'
import { TurnCounter } from './turns'
import { kingBossTuning } from './challengeKing'

export const live = '5014010',
  pom = '5014020',
  art = '5014030',
  lotus = '5024010',
  eye = '5034010',
  moon = '5035012',
  mask = '8015030'
export const dawn: Record<string, string> = {
  '5013040': '量子',
  '5013050': '火',
  '5013060': '虚数',
  '5013070': '物理',
}
export const rock = new Set(['5013010', '5013011'])
export const spiral = new Set(['5023010', '5023011', '5023012', '5022020'])
export const repeat4 = (id: string, n: number) => Array<string>(n).fill(id)
const Q = '量子',
  P = '物理',
  I = '虚数',
  F = '火',
  L = '雷',
  W = '风'
const blast = (name: string, element: string, mult: number, side: number, energy = 10) =>
  one(name, element, mult, energy, { kind: 'blast', adjacent: side / mult, adjacentEnergy: energy })
const action = (name: string, ids: string[]) => prep(name, { summon: ids })

/** 实例级状态。自然行动才调用 next，定时器和连携沿用战场队列。 */
export class FourthBrain {
  count = 0
  charged = false
  active = false
  stacks = 0
  shield = 0
  counter = 0
  watch = -1
  target = -1
  ready = false
  extra = false
  tally = 0
  stored = 0
  force = false
  minion = false
  moc = false
  kingMoon = false
  kingPhaseThreeStep: 1 | 2 | 3 | 4 | 5 = 1
  asRanger = false
  slots: number[] = []
  shades: string[] = []
  palette: string[] = []
  weakness = new TurnCounter()
  sleep = new TurnCounter()
  shielded = new TurnCounter()
  constructor(
    readonly id: string,
    private seed: number,
    private sample: number,
    private slot: number,
  ) {
    if (id === '5012030' || id === '5012031') this.active = true
  }
  get charging() {
    return this.charged
  }
  random(salt: number) {
    return roll(this.seed, this.sample, +this.id, this.slot, 10000 + this.count * 777 + salt)
  }
  interrupt() {
    const old = this.charged
    this.charged = false
    if (old) {
      if (rock.has(this.id)) this.count = 2
      if (spiral.has(this.id)) this.count = 1
      if (this.id === pom || this.id === '8033020' || this.id === '5033010') this.count = 0
    }
    return old
  }
  opening(p: number): BossMove[] {
    switch (this.id) {
      case live:
        return [action('好感度调整', ['5012070', '5012080'])]
      case pom:
        return [prep('洗地机之乱'), ...(p >= 2 ? [prep('高温消毒模式')] : [])]
      case eye:
        return [prep('胎儿之梦')]
      case mask:
        return [
          prep('三面化身', { summon: p >= 3 ? ['8015040', '8015050'] : undefined }),
          ...(p === 2 ? [prep('收束命运的博弈')] : []),
        ]
      case moon:
        return [p < 3 ? action('魔术助理的提示', ['5032022', '5032032']) : prep('衡量欢笑的准绳')]
      case '5012020':
        return [prep('护卫')]
      case '5012090':
        return [prep('力量强化中')]
      default:
        return []
    }
  }
  private stream(n: number, later: boolean) {
    const single = one('网络对线！', Q, 3.5, 10),
      aoe = all('节奏带起来！', Q, 3.5, 10)
    if (this.active) {
      this.count--
      return [prep('推流')]
    }
    const first = later ? aoe : single
    return n % 2 === 0 ? [first, prep('抬你上麦！')] : [first, later ? single : aoe]
  }
  private king(n: number, later: boolean) {
    const q = one('灵魂修正剪', Q, 3, 10),
      a = all('无死角洗涤', Q, 3, 10)
    if (!later) return [q, n ? a : prep('高温消毒模式')]
    if (n % 3 === 0) return [n ? q : all('强效肥皂泡', Q, 1.5, 10), a]
    if (n % 3 === 1) return [a, prep('值日准备中…')]
    return [all('饱和式大扫除！', Q, 5, 15)]
  }
  private paint(n: number, later: boolean) {
    const basic = one('余烬赤绘', F, 3, 10),
      two = action('空想异魔画', repeat4('5023020', 2))
    if (!later) return n % 2 ? [two, basic] : [basic, one('炼狱无惨绘', F, 4, 15)]
    if (!n)
      return [
        this.moc ? basic : action('空想异魔画', repeat4('5023020', 4)),
        all('绝景·吞天无量塔', F, 4, 15),
      ]
    return n % 2 ? [two, basic] : [basic, all('炼狱无惨绘·艳墨', F, 4, 15)]
  }
  private flower(n: number, later: boolean) {
    const sword = one('空裂刺蕊', L, 4, 10),
      k = n % (later ? 3 : 2)
    if (!k) return [sword, all('邪愿散华', L, 2, 10)]
    if (k === 1) return [all('凶梦汲取', L, 0.2, 10), later ? prep('待放') : sword]
    return [all('极乐之拥', L, 6, 20)]
  }
  private blood(n: number, p: number, adds: number) {
    if (p === 1) return []
    const bite = one('猎食标记', Q, 5, 10),
      roar = all('饥饿的鸣响', Q, 1.8, 10)
    if (!n || this.extra) {
      if (n) this.count--
      this.extra = false
      return [all('万物于我之中', Q, 5, 20)]
    }
    return n % 3 === 1 ? [bite, roar] : [adds ? prep('宏观生态系统') : roar, bite]
  }
  private comedy(n: number, p: number) {
    const hit = one('讥讽的目光', Q, 3.5, 10),
      light = all('存在的闹剧', Q, 2.5, 10),
      bomb = prep('埋梗时刻'),
      blast = prep('爆梗狂欢'),
      dice = prep('收束命运的博弈')
    if (p === 1) return !n ? [hit, light] : n % 2 ? [light, bomb] : [blast, hit]
    if (p === 2)
      return [
        [hit, bomb],
        [hit, dice],
        [blast, light],
        [light, dice],
      ][n % 4]
    return [all('虚无的愉悦', Q, 2.5, 10), all('清除存在的球戏', I, 3, 10)]
  }
  private hunger(n: number, p: number) {
    const basic = all('命运手偶演出', Q, 2.5, this.kingMoon ? kingBossTuning.normalAttackEnergy : 10)
    // 首次藏人从 Skill01 开始。藏人解除时 AIFlag 回到 4，改为 Skill02 后再藏人。
    // 仅仍有被抓队员的回合施放 Skill04，不能对早已归队的角色继续结算惩罚。
    if (this.kingMoon && p === 1 && this.watch < 0)
      return [n ? all('咀嚼圣餐仪式', Q, 3, 5) : basic, prep('大手发力咯！')]
    if (p === 1)
      return this.kingMoon || n % 2
        ? [
            one('死亡，妙手空空', Q, this.kingMoon ? kingBossTuning.trappedAttack : 15, 10, {
              target: this.watch,
            }),
          ]
        : [basic, prep('大手发力咯！')]
    if (p === 2)
      return n % 2
        ? this.kingMoon
          ? [all('惊喜，礼赠众生', Q, 3, 10), basic]
          : [all('咀嚼圣餐仪式', Q, 3, 5), all('惊喜，礼赠众生', Q, 3, 10)]
        : [
            one('命运，轮盘豪赌', Q, this.kingMoon ? kingBossTuning.enemyShotAttack : 1.5, 5),
            prep('轮到你了！'),
          ]
    if (this.kingMoon) return this.kingPhaseThree()
    if (this.charged) {
      this.count--
      return [all('谵妄痴愚，寰宇笑剧', Q, 7, 20)]
    }
    return n % 2 ? [prep('为死而生的啼哭')] : [all('乐园坠落的嗤笑', Q, this.active ? 5.5 : 4, 10)]
  }
  private kingPhaseThree() {
    const step = this.kingPhaseThreeStep
    switch (step) {
      case 1:
      case 3:
        this.kingPhaseThreeStep = step === 1 ? 2 : 4
        return [
          all(
            '乐园坠落的嗤笑',
            Q,
            step === 1 ? kingBossTuning.phaseThreeBasic : kingBossTuning.phaseThreeEmpowered,
            10,
            { hits: kingBossTuning.phaseThreeBasicHits },
          ),
        ]
      case 2:
      case 4:
        this.kingPhaseThreeStep = step === 2 ? 3 : 5
        return [prep('为死而生的啼哭')]
      case 5:
        this.kingPhaseThreeStep = 4
        return [all('谵妄痴愚，寰宇笑剧', Q, kingBossTuning.phaseThreeBurst, 0)]
    }
  }
  next(ctx: EnemyContext = {}, p = 1): BossMove[] {
    if (this.sleep.turns) return []
    const n = this.count++,
      id = this.id,
      second = p > 1
    if (rock.has(id)) {
      const sweep = (right: boolean) =>
        all(right ? '右扫弦！' : '左扫弦！', I, 2.8, 10, { route3: right ? 'right' : 'left' })
      return n % 3 === 0
        ? [sweep(true), prep('演出彩排')]
        : n % 3 === 1
          ? [all('摇滚时刻！', I, 5, 20)]
          : [sweep(false), prep('燥起来吧！')]
    }
    if (dawn[id]) {
      const e = dawn[id],
        disc = blast(
          '破晓飞轮',
          e,
          this.asRanger && (id === '5013040' || id === '5013060') ? 5 : 6,
          3,
          this.asRanger ? 5 : 10,
        )
      if (this.ready) {
        this.ready = false
        this.count = 0
        return [prep('破晓退散')]
      }
      return this.active
        ? [one('破晓剑影舞', e, 8, this.asRanger ? 10 : 15)]
        : n % 2
          ? [disc, prep('破晓意志')]
          : [one('破晓战刃', e, 4, 10), disc]
    }
    if (spiral.has(id)) {
      const last = id === '5023012',
        mid = id === '5023011',
        base = id === '5023010'
      const hit = one('狂喜吐息', W, base ? 3.5 : last ? 2.5 : 3, 10)
      const k = (ctx.alliedIds ?? [id]).filter((i) => spiral.has(i)).length
      const bounce = one('欢乐笑语', W, base ? 3 : mid ? 2 : last ? 1.3 : 1, 5, {
        kind: 'bounce',
        hits: 2 + Math.max(0, k - 1),
        energyPerHit: true,
      })
      if (base && !n) return [hit, bounce]
      if ((n + (base ? 0 : 1)) % 2) return [bounce, prep('笑蕾')]
      return [all('极乐螺旋', W, base ? 5 : mid ? 3.8 : last ? 2.5 : 3, 15), hit]
    }
    switch (id) {
      case live:
        return this.stream(n, second)
      case pom:
        return this.king(n, second)
      case art:
        return this.paint(n, second)
      case lotus:
        return this.flower(n, second)
      case eye:
        return this.blood(n, p, ctx.alliedIds?.filter((k) => k === '5032010').length ?? 0)
      case mask:
        return this.comedy(n, p)
      case moon:
        return this.hunger(n, p)
      case '5012010':
        return [one('噼啪魔弹', Q, 2, 10)]
      case '5012020':
        return [one('缉拿', P, 2.5, 10)]
      case '5012030':
      case '5012031':
        return [one('读或死！', P, 2.5, 10)]
      case '5012040':
        return [
          one('拖？再拖啊！', '冰', 2, 10, {
            effect: { type: 'vulnerability', chance: 100, turns: 2, value: 30 },
          }),
        ]
      case '5012050':
        return [
          one('快！再快点！', W, 2, 10, {
            effect: { type: 'wind', chance: 100, turns: 2, value: 0.5, maxStacks: 5 },
          }),
        ]
      case '5012060':
        return [
          one('动！动起来！', L, 2, 10, {
            effect: { type: 'shock', chance: 100, turns: 2, value: 0.7 },
          }),
        ]
      case '5012090':
        return this.active
          ? [
              one('风车破颜拳', P, 3.5, 10, {
                effect: { type: 'concussion', chance: 50, turns: 1, value: 0 },
              }),
            ]
          : [prep('力量强化中')]
      case '5012100':
        return [one('恋爱❤雷暴天', L, 2.8, 10)]
      case '5012110':
        return [one('抓拍', I, 2.8, 10)]
      case '5012120':
        return [
          n % 2
            ? one('扫除', Q, 3, 10)
            : one('泼脏水', Q, 2, 10, {
                effect: { type: 'defDown', chance: 100, turns: 2, value: 50 },
              }),
        ]
      case '5013030':
        if (!this.active) {
          this.count = 0
          return [one('妙手', Q, 2, 15)]
        }
        return [
          one('扫色', Q, 2, 15),
          n % 2 ? all('调色盘溃流', Q, 2, 15) : all('挥舞斑斓', Q, 2.5, 10),
        ]
      case '5014011':
        return [n % 2 ? all('节奏带起来！', Q, 3.5, 10) : one('网络对线！', Q, 2.5, 10)]
      case '5022010':
        return [prep('初绽')]
      case '5023020': {
        const hit = one('暴食祭', F, 2, 10, {
          effect: { type: 'defDown' as const, chance: 80, turns: 1, value: 20 },
        })
        return this.minion
          ? [hit]
          : [hit, this.active ? all('群兽的飨宴', F, 2.4, 5) : prep('生贽的饱食')]
      }
      case '5032010':
        return (n + Number(this.ready)) % 2
          ? [one('拔芽击仔', Q, 2.2, 10, { target: this.watch })]
          : [prep('前馈控制操纵')]
      case '5032040':
        return [one('这并不好笑', P, 1.2, 5)]
      case '5033010':
        return n % 2
          ? [all('原初的圣餐', W, 1, 10), all('截击捕食行为', W, 2.4, 5)]
          : [blast('饥饿的吐息', W, 3.5, 2), prep('拟态发光诱饵')]
      case '8032040':
        return [n % 2 ? one('正义！正义！正义！', P, 2, 10) : one('何物从天而降？', P, 1.5, 5)]
      case '8033020': {
        const sweep = blast('光辉扫击', P, 2, 1, 15)
        return n % 2
          ? [
              all('除恶务尽', P, 3.6 + 0.2 * this.stacks, 15, {
                effect: { type: 'delay', chance: 100, turns: 1, value: 50 },
              }),
              sweep,
            ]
          : [
              (ctx.allies ?? 1) >= 5 ? sweep : action('正道战线', repeat4('8032040', 4)),
              prep('不屈正义'),
            ]
      }
      case '5012070':
      case '5012080':
      case '8015040':
      case '8015050':
      case '8012040':
      case '5032022':
      case '5032032':
      case '5032023':
      case '5032033':
        return []
      default:
        throw new RangeError('缺少4.x敌方行动 ' + id)
    }
  }
}
