import type { EnemyContext } from './enemyActions'
import type { BossMove } from './bossActions'
import { prep2 as prep, single2 as one, area2 as all } from './enemyActions2'
import { roll } from './math'

type Patch = Partial<BossMove>
const side = (name: string, elem: string, main: number, adj: number, energy = 10, patch: Patch = {}) =>
  one(name, elem, main, energy, {
    kind: 'blast',
    adjacent: adj / main,
    adjacentEnergy: energy,
    ...patch,
  })
const divide = (name: string, e: string, total: number, energy: number, patch: Patch = {}) =>
  all(name, e, total, energy, { route3: 'split', ...patch })
const bounce = (name: string, e: string, mult: number, hits: number, energy: number) =>
  one(name, e, mult, energy, { kind: 'bounce', hits, energyPerHit: true })
const repeat = (id: string, n: number): string[] => Array(n).fill(id)
const Imaginary = '虚数',
  Quantum = '量子',
  Physical = '物理'
export const kings = new Set(['4014010', '4014012'])
export const calamity = new Set(['3024030', '3024031', '3024032'])
export const armor: Record<string, [number, number, number, number, number, number]> = {
  // 层数、减伤、延后、破甲反伤、破甲后附伤、破甲者回能
  // 漆黑残响下半。两只斗士同破后充能增量与每只 6% 相符，固定 14 点也可解释。
  '4012010': [3, 0.1, 0.1, 0.3, 0.1, 0.06],
  '4012020': [3, 0.3, 0.1, 0.1, 0.06, 0.3],
  '4012030': [3, 0.3, 0.1, 0.1, 0.06, 0.3],
  '4012040': [2, 0.3, 0.1, 0.1, 0.06, 0.3],
  '4013010': [6, 0.1, 0.1, 0.15, 0.03, 0.15],
  '4014010': [7, 0.1, 0.1, 0.1, 0.01, 0.15],
  '4014012': [7, 0.1, 0.1, 0.1, 0.01, 0.15],
}

/** 状态只跟随单个实体。行动在真正轮到该单位时推进，不按全局轮数。 */
export class ThirdBrain {
  count = 0
  armor = 0
  titan = 0
  glory = [0, 0, 0, 0]
  stacks = 0
  stock = 0
  watch = -1
  marked: number[] = []
  bonus = 0
  cooldown = 0
  risk = 0
  gauge = 0
  charged = false
  enhanced = false
  active = false
  vulnerable = false
  hit = 0
  ready = false
  shifted = false
  didBreak = false
  cap = 5
  empoweredStrike = false
  sacrifice: 'blast' | 'all' | undefined
  linked = -1
  wind = 0
  evolution = 0
  shadows = 8
  base = 0
  doomed = new Set<number>()
  actors = [0, 1, 2, 3]
  constructor(
    readonly id: string,
    private seed: number,
    private sample: number,
    private instance: number,
  ) {
    this.armor = armor[id]?.[0] ?? 0
  }
  get charging() {
    return this.charged
  }
  random(salt: number) {
    return roll(this.seed, this.sample, +this.id, this.instance, this.count * 320 + salt)
  }
  interrupt() {
    const old = this.charged
    this.charged = false
    if (this.id === '4032040' && this.active) this.vulnerable = true
    if (['4032040', '4033020', '4053010', '4053020', '4052020', '4063010'].includes(this.id))
      this.active = false
    if (
      [
        '4013010',
        '4023010',
        '4023020',
        '4033010',
        '4033020',
        '4033030',
        '4053010',
        '4053020',
        '4063010',
      ].includes(this.id)
    ) {
      this.count = 0
      this.stacks = 0
      this.marked = []
      this.watch = -1
    }
    if (this.id === '4062010') this.active = false
    if (this.id === '4015011' && old) {
      this.count = Math.ceil(this.count / 3) * 3
      this.stacks = 0
    }
    if (this.id === '4035010' && old) this.count++
    if (this.id === '4034010' && old) {
      this.count = 0
      this.stacks = 0
    }
    return old
  }
  opening(phase: number): BossMove[] {
    if (this.id === '4015011') {
      if (phase === 3) return [prep('黑潮', { summon: ['4012092', '4012093'], lock: 'set' })]
      return [
        prep(phase === 1 ? '酷阳' : '雷暴', { summon: ['4012091', '4012090', '4012080', '4012080'] }),
      ]
    }
    if (this.id === '4035010') return [prep('翁法罗斯的「恨」', { summon: ['4032060', '4032070'] })]
    if (this.id === '4014030') return [prep('濒死之梦，浓烟似墨', { summon: ['4012070', '4012071'] })]
    if (this.id === '4044010') return [prep('秘所思公理', { summon: repeat('4012010', 2) })]
    if (this.id === '4012040') return [prep('礼赞尼卡多利')]
    if (this.id === '4012050') return [prep('复诵谜面的双关语')]
    if (this.id === '4064010') return [prep('决狱从速')]
    return []
  }
  private solar(n: number, stage: number): BossMove[] {
    const cycle = n % 3
    if (stage === 3) {
      if (cycle === 2) return [all('烬灰死寂·诸神屠灭', Imaginary, 3, 20)]
      return [
        divide('自灰烬彼岸', Imaginary, 5, 10),
        cycle === 0 ? one('落灭死残星', Imaginary, 2, 10, { lock: 'use' }) : prep('张怖寂魔眼'),
      ]
    }
    const sunny = stage === 1,
      elem = sunny ? '火' : '雷'
    if (cycle === 0)
      return [
        bounce(sunny ? '击三千里之火' : '鸣三千里之雷', elem, 2, 5, 5),
        all(sunny ? '抟九万里之炎' : '策九万里之电', elem, sunny ? 2 : 2.5, 10),
      ]
    if (cycle === 1)
      return [
        all(sunny ? '止长昼月之息' : '落机缘月之光', elem, sunny ? 2 : 2.5, 10),
        prep(sunny ? '烜，若垂天之云' : '霆，如山摇海倾', { summon: ['4012080', '4012080'] }),
      ]
    return [sunny ? divide('怒，焚晨昏日星', elem, 1, 20) : all('愤，破昼夜长空', elem, 3, 20)]
  }
  private antiCreator(n: number, stage: number): BossMove[] {
    // 依次调用本体、秘所思、逻各斯。两次联动由战场按实时部件状态派发。
    const turn = stage === 3 ? n % 8 : n % 3
    const strike = one('掷下血与伤', Physical, 4.5, 10)
    if (stage === 3) {
      if (turn === 0 || turn === 4) return [prep('去反抗，去毁灭')]
      if (turn === 1 || turn === 5) return [all('烧尽神国，弃绝世界', Physical, 9, 20)]
    }
    const normal = stage === 3 ? [2, 6].includes(turn) : turn === 0
    if (normal) return [n === 0 ? strike : all('编织受难与死亡', Physical, 4.5, 10)]
    const logos = stage === 3 ? turn === 3 : turn === 1
    if ((logos ? this.risk : this.hit) > 0) return [strike]
    if (stage === 1)
      return [
        one(logos ? '莫要臣服暴政' : '莫要困毙洞中', logos ? Quantum : Imaginary, logos ? 4.5 : 5, 10, {
          target: this.marked[0],
        }),
      ]
    if (logos) return [all('神的冠冕将要粉碎', Quantum, 5, 10)]
    return [all('灵的囚笼必遭焚毁', Imaginary, 5, 10, { route3: 'pair' })]
  }
  private king(n: number, second: boolean) {
    const alt = this.id === '4014012'
    const k = n % (second ? 3 : 2)
    const attacks: BossMove[] =
      k === 0
        ? [
            one(
              second ? '将生者掀入死水' : '劈断冥河的湍流',
              Imaginary,
              second ? (alt ? 2.8 : 4) : alt ? 2.6 : 3.6,
              15,
            ),
            all(
              second ? '点燃高山的坟堆' : '那战火漫无边际',
              Imaginary,
              second ? (alt ? 1.8 : 3.2) : alt ? 1.6 : 2.8,
              10,
            ),
          ]
        : k === 1
          ? [
              bounce(second ? '令昼与夜都焚毁' : '那矛尖刺入天帷', Imaginary, alt ? 0.9 : 1.2, 5, 5),
              all('不磨不灭的灾厄', Imaginary, 0.8, 5),
            ]
          : [
              divide('千邦荡平，万军成灰', Imaginary, alt ? 14 : 22, 15),
              side('撕裂大地的脊髓', Imaginary, alt ? 1.6 : 2.2, alt ? 1.4 : 1.8),
            ]
    if (this.empoweredStrike || this.titan > 0) {
      attacks[0].effect = { type: 'imprison', chance: 100, turns: 1, value: 30 }
      this.empoweredStrike = false
    }
    return attacks
  }
  private dragon(n: number, phase: number) {
    if (this.gauge >= 1 && !this.active) {
      this.active = true
      this.gauge = 1
      this.charged = phase > 1
      this.enhanced = true
      this.count--
      return [prep('于痛苦的芬芳中死去')]
    }
    if (this.charged) {
      this.charged = false
      this.count--
      return [prep('死亡想要更多的死亡')]
    }
    this.ready = false
    const oneHit = one('沦殁者攫手挽留', Quantum, 3, 5)
    const divided = divide('长眠者厚土安葬', Quantum, 8, 5)
    const three = prep('辞世者临别哀悼')
    return n % 3 === 0
      ? [oneHit, three]
      : n % 3 === 1
        ? [divided, prep('苦涩送来迟到的死讯')]
        : [three, divided]
  }
  private reaver(n: number, p2: boolean, adds: number) {
    const blast = side('亡死的黑云', Physical, 4, 2)
    const aoe = all('将尽的命数', Physical, 3, 10)
    const t = n % 3
    if (!p2) {
      if (!t || (t === 1 && !adds)) {
        this.count = 1
        return [
          { ...blast, summon: repeat('4032020', 2) },
          { ...aoe, summon: repeat('4032020', 2) },
        ]
      }
      if (t === 1) return [prep('相混的道途'), { ...blast, name: '幽冥的悼念' }]
      return [{ ...aoe, name: '幽冥的悼念' }, all('却是必要的苦难', Physical, 2, 20)]
    }
    if (!t) return [{ ...aoe, summon: repeat('4032020', 4) }, prep('相混的道途')]
    if (t === 1) {
      this.charged = true
      return [{ ...aoe, name: '幽冥的悼念' }, prep('沉默的悲叹', { summon: repeat('4032020', 4) })]
    }
    this.charged = false
    return [all('莫因舍弃而哭泣', Physical, 3, 20)]
  }
  private lyggus(n: number, adds: number) {
    if (!this.active && this.stacks >= 4) {
      this.active = true
      this.count = 0
      this.stacks = 0
      this.evolution++
      return [prep('SET论证方法=黑潮')]
    }
    if (this.active && this.stacks >= 10) {
      this.active = false
      this.count = 0
      this.stacks = 0
      this.evolution++
      return [
        divide('求解：第一因之果', Quantum, 18 * (1 + 0.4 * this.stock), 10),
        prep('秘所思公理', { summon: repeat('4012010', 2) }),
      ]
    }
    if (!this.active) {
      const random = bounce('虚数几何演绎法', Quantum, 0.48, 5, 5)
      return n % 2 === 0
        ? [side('天球偏移论', Quantum, 2, 2), adds ? prep('潜能实现猜想') : random]
        : [random, one('智识的二律背反', Quantum, 2, 10)]
    }
    return [
      !n ? prep('DEFRAG生命优化') : side('DEL入侵变量', Quantum, 2.5, 2),
      n % 2
        ? bounce('FORMAT故障空间', Quantum, 0.6, 5, 5)
        : all('创生&&毁灭', Quantum, 3, 10, { route3: 'two' }),
    ]
  }
  private fate(n: number, p2: boolean, amount: number) {
    const strike = all('罪血钳刑', Imaginary, 4, 10)
    const spawn = () => (amount >= 4 ? strike : prep('执刑就位', { summon: repeat('4062010', 2) }))
    if (p2 && !n) return [strike, spawn()]
    if (p2 && n % 4 === 1) return [prep('指名祸首'), all('罪血枭首', Imaginary, 4.5, 10)]
    const k = p2 ? (n - 2) % 4 : n % 3
    if (!k)
      return [
        prep('罪血眈视', { lock: 'set' }),
        one('罪血嚼齿', Imaginary, 4.5, 10, { lock: 'use' }),
        spawn(),
      ]
    if (k === 1) return [one('罪血嚼齿', Imaginary, 4.5, 10, { target: this.watch }), spawn()]
    return [one('罪血锯刑', Imaginary, 6, 10, { target: this.watch }), strike]
  }
  private plague(n: number, amount: number, phase: number) {
    const early = this.id === '3024032' && phase === 1
    this.cap = this.id === '3024032' && phase === 3 ? 3 : 5
    const add = amount * 0.3
    const first = one('恶变鞘翅', '火', 2.4 + add, 10)
    if (!this.active) {
      this.count = 1
      return [first, prep('分裂，腐化，吞吃', { summon: repeat('8022012', early ? 2 : 4) })]
    }
    if (this.stacks >= this.cap) {
      this.stacks = 0
      this.count--
      return [all('荒潮到临，蝗灾示死', '火', 3 + amount * 0.5, 10)]
    }
    if (n % 2)
      return [
        one('侵掠，撕碎，进食', '火', 3 + amount * 0.4, 10),
        early ? side('饕虐外肢', '火', 2.4 + add, 1.8 + add) : prep('原始饥饿'),
      ]
    return [first, side('饕虐外肢', '火', 2.4 + add, 1.8 + add)]
  }
  next(c: EnemyContext = {}, phase = 1): BossMove[] {
    const n = this.count++,
      p2 = phase > 1
    const count = (id: string) => c.alliedIds?.filter((x) => x === id).length ?? 0
    const turn = n % 3
    if (kings.has(this.id)) return this.king(n, p2)
    if (calamity.has(this.id)) return this.plague(n, count('8022012'), phase)
    switch (this.id) {
      case '4015011':
        return this.solar(n, phase)
      case '4035010':
        return this.antiCreator(n, phase)
      case '4012080':
        return this.active ? [] : this.enhanced ? [prep('升温')] : [one('放电', '雷', 2.5, 10)]
      case '4012090':
      case '4012091':
      case '4012092':
      case '4012093':
      case '4035020':
      case '4032060':
      case '4032070':
        return []
      case '4014020':
        return !p2
          ? [prep('受征伐者皆见灾殃')]
          : n % 2 === 0
            ? [prep('受征伐者皆见灾殃'), prep('殊死御侮皆临荣光')]
            : [prep('畏怖溃军皆成铠仗'), prep('天谴降，皆奠纷争昂藏')]
      case '4014030':
        return this.dragon(n, phase)
      case '4034010':
        return this.reaver(n, p2, count('4032020'))
      case '4044010':
        return this.lyggus(n, (c.allies ?? 1) - 1)
      case '4064010':
        return this.fate(n, p2, count('4062010'))
      case '4012010':
        return [
          one('第三轨道的冲撞', Physical, 3, 15, {
            effect: { type: 'concussion', chance: 40, turns: 1, value: 0 },
          }),
        ]
      case '4012020':
        return n === 0 && (c.allies ?? 1) > 1
          ? [prep('「斗争即正义」')]
          : [one('「战是万物父」', Physical, 3, 15)]
      case '4012030':
        return [
          one('送出哀泣的飞矢', '雷', 1, 5, {
            kind: 'bounce',
            hits: this.armor ? 5 : 3,
            route3: 'volley',
          }),
        ]
      case '4012040':
        return !this.active ? [prep('礼赞尼卡多利')] : [side('投进柔软的火焰', Imaginary, 3, 2)]
      case '4012050':
        return [prep('复诵谜面的双关语')]
      case '4012060':
      case '4032020':
        return []
      case '4012070':
      case '4012071':
        return this.stacks > 0
          ? (this.stacks--, [side('死者不应躲避', Quantum, 1, 1, 5)])
          : [one('生者不应逃离', Quantum, 1.5, 5)]
      case '4013010':
        if (!turn)
          return [
            all('从天帷斩向黎明', Imaginary, 2.8, 10, { route3: 'right' }),
            prep('快从坟墓中苏生', { summon: repeat('4012010', 2) }),
          ]
        if (turn === 1) {
          this.charged = true
          return [
            all('从黎明杀往天帷', Imaginary, 2.8, 10, { route3: 'left' }),
            prep('像威猛暴怒的雄狮'),
          ]
        }
        this.charged = false
        return [
          divide('在滔滔血海中沉溺', Imaginary, 12, 20, {
            effect: { type: 'vulnerability', chance: 100, turns: 2, value: 120 },
          }),
        ]
      case '4022010':
        return n % 2 === 0 ? [one('划破夜空', '风', 2, 5)] : [prep('如流星闪耀')]
      case '4023010': {
        const single = one('穿透黑暗', '火', 3, 5)
        if (!turn)
          return [
            single,
            all('降示黎明', '火', 2.6, 5, { route3: 'left', summon: repeat('4022010', 4) }),
          ]
        if (turn === 1) {
          this.charged = true
          return [single, prep('点亮未来', { lock: 'set' })]
        }
        this.charged = false
        return [side('赞美艾格勒', '火', 4, 3, 20, { lock: 'use' })]
      }
      case '4023020': {
        const single = one('创造月光', Quantum, 3, 5)
        if (!turn) {
          this.charged = true
          return [single, prep('两倍上弦月', { lock: 'set' })]
        }
        if (turn === 1) {
          this.charged = false
          return [all('六倍满月', Quantum, 4.5, 20, { route3: 'pair' })]
        }
        return [single, all('三倍下弦月', Quantum, 2.6, 5, { route3: 'right' })]
      }
      case '4032010':
        return [side('破灭的锋芒', Physical, 3.5, 2.4)]
      case '4032028':
        return [
          n % 2 ? all('共祭·将尽的命数', Physical, 2, 5) : side('共祭·亡死的黑云', Physical, 2, 1, 5),
        ]
      case '4032030':
        return [one('怒潮炽斧', '火', 3, 10)]
      case '4032040':
        if (this.active) return [one('阴谋的躁动', Physical, 4.5, 10)]
        return [one('破灭的理性', Physical, 2.5, 10), prep('潜伏')]
      case '4032050':
        return [all('恶潮飞矢', Physical, 2.5, 10)]
      case '4033010': {
        if (this.charged) {
          this.charged = false
          this.stacks = 0
          return [all('浑流奔涌', Physical, 4.5, 15)]
        }
        if (this.stacks >= 3) {
          this.charged = true
          return [prep('堕化')]
        }
        return [
          !n ? one('凋敝岩流', Physical, 3, 10) : prep('吞浊纳污'),
          bounce('腐败骤陨', Physical, 2.4, 4, 10),
        ]
      }
      case '4033020': {
        const hit = one('力拔云石', Physical, 4, 10, { target: this.watch })
        return n % 5 === 0
          ? [side('慑敌怖军', Physical, 3.5, 3)]
          : n % 5 === 1
            ? [prep('死斗绝命', { lock: 'set' }), { ...hit, lock: 'use', target: undefined }]
            : n % 5 === 4
              ? [all('破心灭道', Physical, 5, 10)]
              : [hit]
      }
      case '4033030':
        if (turn === 2) {
          this.charged = false
          return [all('热寂颂歌', '风', 4.5, 10)]
        }
        this.charged = turn === 1
        return [
          all('黑光透射', '风', 3, 10),
          turn === 0 ? prep('永夜颁示', { summon: repeat('4032050', 2) }) : prep('日蚀预言'),
        ]
      case '4052010':
        return [all('海的裙摆飘荡', '冰', 1.8, 10)]
      case '4052020':
        return this.active || this.watch >= 0
          ? [one('反刍腐烂的梦', Quantum, 4, 10, { target: this.watch })]
          : [prep('向蜃楼冲锋', { lock: 'set' })]
      case '4053010':
        if (this.active) return [all('波涛与你相拥', '冰', 2.5, 10)]
        return n % 2 === 0
          ? [
              side('摆袖醉意袭人', '冰', 2.5, 1.5),
              all('蜜酿泼洒如星', '冰', 2, 10, {
                effect: { type: 'defDown', chance: 100, turns: 2, value: 15 },
              }),
            ]
          : [prep('高歌邀客入席', { summon: repeat('4052010', 2) }), prep('聆听海的礼赠')]
      case '4053020':
        if (this.enhanced && count('4052020')) return [all('雨自初生便落坠', Quantum, 4.2, 10)]
        if (this.active) return [one('唾弃深渊的黑', Quantum, 3.5, 10)]
        return [
          one('唾弃深渊的黑', Quantum, 3.5, 10),
          n % 2 ? prep('风雨雷的妊娠') : side('啼哭落在岸上', Quantum, 3, 3),
        ]
      case '4062010':
        return this.active || n % 2 === 0
          ? [one('罪血啄食', Imaginary, this.active ? 2.8 : 1.2, 10, { target: this.watch })]
          : [prep('罪血共鸣')]
      case '4062020':
        return [one('罪血啃噬', Imaginary, 2.5, 10)]
      case '4063010':
        if (this.charged && this.stacks) {
          this.charged = false
          return [all('罪血涡旋', Imaginary, 3.5, 10)]
        }
        this.charged = true
        return [
          this.hit++ % 2 === 0
            ? side('罪血呛吐', Imaginary, 3, 2.5)
            : one('罪血鞭笞', Imaginary, 3.5, 10),
          prep('威慑警戒'),
        ]
      case '8022012':
        return [
          one('振翅', '风', 2, 10, {
            target: this.watch,
            effect: { type: 'wind', chance: 100, turns: 3, value: 0.5, maxStacks: 5 },
          }),
        ]
      default:
        throw new RangeError('缺少敌方行动 ' + this.id)
    }
  }
}
