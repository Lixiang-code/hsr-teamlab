import { enemyCatalog } from './enemyCatalog'
import { roll } from './math'
export type EnemyEffect = {
  type:
    | 'resDown'
    | 'atkDown'
    | 'dream'
    | 'fear'
    | 'feastWind'
    | 'feastShock'
    | 'taunt'
    | 'cold'
    | 'doom'
    | 'detonate'
    | 'seed'
    | 'wrath'
    | 'slow'
    | 'freeze'
    | 'stun'
    | 'concussion'
    | 'entangle'
    | 'imprison'
    | 'vulnerability'
    | 'burn'
    | 'shock'
    | 'bleed'
    | 'wind'
    | 'weaken'
    | 'defDown'
    | 'delay'
  chance: number
  turns: number
  value: number
  targetHpPct?: number
  stacks?: number
  maxStacks?: number
}
export type EnemyMove = {
  primaryHit?: { slot: number; mult: number }
  weights?: number[]
  hitCounts4?: number[]
  route3?: 'split' | 'left' | 'right' | 'two' | 'pair' | 'volley'
  allyTarget?: number
  allyAdvance?: number
  allyHealPct?: number
  effectAll?: boolean
  posthumous?: boolean
  kingRecoverBreak?: boolean
  name: string
  kind: 'single' | 'all' | 'blast' | 'bounce' | 'prepare'
  mult: number
  /** 邻位倍率相对于主目标。 */
  adjacent?: number
  hits?: number
  energy?: number
  adjacentEnergy?: number
  energyPerHit?: boolean
  element: string
  note?: string
  effect?: EnemyEffect
  lock?: 'set' | 'use'
  ifUnshielded?: boolean
  divided?: number[]
  sweep?: number[]
  reflected?: number
  windOnly?: boolean
  overdrive?: boolean
  summon?: string[]
  selfBuff?: { type: 'atk' | 'spd'; value: number; turns: number; scope?: 'team' }
  selfDestruct?: boolean
  counter?: boolean
  healPct?: number
  target?: number
}
export type EnemyContext = {
  variant?: 'spiderRam' | 'armWait' | 'deerRebirth'
  sanction?: number
  angry?: boolean
  hpRatio?: number
  allies?: number
  alliedIds?: string[]
  lastSkillUser?: number
}
const single = (
  name: string,
  element: string,
  mult: number,
  extra: Partial<EnemyMove> = {},
): EnemyMove => ({ name, kind: 'single', mult, element, ...extra })
const all = (name: string, element: string, mult: number, extra: Partial<EnemyMove> = {}): EnemyMove =>
  single(name, element, mult, { kind: 'all', ...extra })
const blast = (
  name: string,
  element: string,
  mult: number,
  adjacent: number,
  extra: Partial<EnemyMove> = {},
): EnemyMove => single(name, element, mult, { kind: 'blast', adjacent: adjacent / mult, ...extra })
const bounce = (
  name: string,
  element: string,
  mult: number,
  hits: number,
  extra: Partial<EnemyMove> = {},
): EnemyMove => single(name, element, mult, { kind: 'bounce', hits, ...extra })
const prepare = (name: string, extra: Partial<EnemyMove> = {}): EnemyMove => ({
  name,
  kind: 'prepare',
  mult: 0,
  element: '',
  energy: 0,
  ...extra,
})
const effect = (
  type: EnemyEffect['type'],
  chance: number,
  turns: number,
  value: number,
): EnemyEffect => ({ type, chance, turns, value })
const wind = (value: number, turns: number, stacks = 1) => ({
  ...effect('wind', 100, turns, value),
  maxStacks: 5,
  stacks,
})
// 回合顺序只使用明确的蓄力依赖与拟合的常规循环，不读取未来的随机结果。
// 每个实体单独创建一个状态机。只在获得实际出手机会时调用 next。
export class EnemyBrain {
  private turns = 0
  private countering = false
  private pending: EnemyMove[] | null = null
  private repeats = 0
  private growth = 0
  private pendingHits = 0
  constructor(
    readonly id: string,
    private readonly seed = 0,
    private readonly sample = 0,
    private readonly slot = 0,
  ) {
    if (!Object.hasOwn(enemyCatalog, id)) throw new RangeError('未知敌方模板 ' + id)
  }
  get charging() {
    return this.pending !== null
  }
  /** 击破时清除排队中的蓄力招。普通行动不会因打断而多算一次。 */
  interrupt() {
    // 齿狼的目标锁定不因削韧归零而解除。
    if (this.id === '1013020' && this.charging) return false
    const charged = this.charging || this.countering
    this.countering = false
    this.pending = null
    this.pendingHits = 0
    this.growth = 0
    return charged
  }
  /** 蚕食者之影的追忆深度按一次攻击减一，不能用伤害段数代替。 */
  attacked(): EnemyMove | undefined {
    if (this.countering) {
      this.countering = false
      return single('穿刺', '物理', 6.5, { note: '盾反被命中后触发，仅反击一次' })
    }
    if (this.id === '8003040' && this.charging) this.pendingHits = Math.max(0, this.pendingHits - 1)
  }
  private prime(start: EnemyMove[], ...end: EnemyMove[]) {
    this.pending = end
    return start
  }
  next(context: EnemyContext = {}): EnemyMove[] {
    if (this.pending) {
      const pending = this.pending
      this.pending = null
      if (this.id === '8003040') {
        if (this.pendingHits === 0) return [prepare('黄金年代的解放', { note: '追忆深度已耗尽' })]
        pending[0].hits = this.pendingHits
        this.pendingHits = 0
      }
      return pending
    }
    const n = this.turns++
    const room = (context.allies ?? 1) < 5
    const has = (id: string) => context.alliedIds?.includes(id) ?? false
    const low = (context.hpRatio ?? 1) <= 0.5
    switch (this.id) {
      // 雅利洛
      case '1002020':
        if ((context.allies ?? 1) > 1 && n % 3 === 0) return [prepare('鼓舞', { allyAdvance: 100 })]
        return [single('铲击', '物理', 2.5, { energy: 10 })]
      case '1002030':
        if ((context.allies ?? 1) > 1 && n % 2 === 0) return [prepare('掩护支援')]
        return [blast('炮击', '物理', 1.3, 1, { energy: 10, adjacentEnergy: 10 })]
      case '1002040':
        return [single('奔袭', '物理', 3, { effect: effect('defDown', 100, 2, 50) })]
      case '1002050':
        return [
          single('破甲榴弹', '物理', 3, {
            energy: 10,
            effect: { ...effect('bleed', 100, 2, 5), targetHpPct: 15 },
          }),
        ]
      case '1003010': {
        this.countering = n % 2 === 0
        if (!this.countering) return [single('突击', '物理', 3, { energy: 10 })]
        const stance = prepare('盾反', { counter: true })
        if (room && !has('1002040'))
          return [prepare('增援', { summon: ['1002040', '1002040'] }), stance]
        return [stance]
      }
      case '1012010':
        if (low && this.repeats === 0) {
          this.repeats++
          return [prepare('自愈模块', { healPct: 25, note: '仅计自身回复' })]
        }
        return [single('垂直打击', '物理', 2.5, { energy: 15 })]
      case '1012020':
      case '1012021':
        // 101202101 有公开倍率与受击能量。召唤后是否先冲撞只在指定对照中改变。
        if (n === 0 && (this.id === '1012020' || context.variant === 'spiderRam'))
          return [single('冲撞', '物理', 2, { energy: 15 })]
        return this.prime(
          [prepare('定时模块')],
          blast('自爆模块', '火', 5, 5, { energy: 15, adjacentEnergy: 15, selfDestruct: true }),
        )
      case '1012030':
        return [single('不稳定力场', '物理', 3, { energy: 15 })]
      case '1013010': {
        const basic = single('破坏指令', '物理', 3, { energy: 10, hits: 5 })
        if (n % 2 === 0) {
          if (room && !has('1012021'))
            return [
              prepare('爆裂指令', { summon: ['1012021', '1012021'] }),
              prepare('愤怒指令', { effect: effect('taunt', 50, 2, 0), effectAll: true }),
              basic,
            ]
          return [basic]
        }
        return this.prime(
          [prepare('过载指令', { selfBuff: { type: 'atk', value: 50, turns: 1 } })],
          all('剿灭指令', '物理', 4, { energy: 20 }),
        )
      }
      case '1013020': {
        // 三招共用裂伤，每段分别投骰。4 倍攻击上限的归属仍待实录验证。
        const bleed = (chance: number) => ({
          ...effect('bleed', chance, 2, 4),
          targetHpPct: 5,
          maxStacks: 10,
        })
        return this.prime(
          [
            single('解体指令', '物理', 2.5, { energy: 10, effect: bleed(100) }),
            prepare('目标锁定', { lock: 'set' }),
          ],
          single('砍伐指令', '物理', 4, {
            energy: 20,
            hits: 10,
            effect: bleed(50),
            lock: 'use',
            note: '每段 40% 攻击，裂伤独立判定',
          }),
          single('解体拆除', '物理', 2.5, { energy: 10, effect: bleed(100), ifUnshielded: true }),
        )
      }
      case '1022010':
        return [single('霜冻重击', '冰', 3, { energy: 15, effect: effect('delay', 100, 1, 50) })]
      case '1022020':
        return [single('灼炎重击', '火', 3, { energy: 15, effect: effect('burn', 100, 3, 0.5) })]
      case '1023010': {
        const turns = this.growth++
        if (turns % 3 === 2) return [all('飞舞烬火', '火', 3)]
        if (turns % 3 === 1) {
          const slash = blast('燃焰斩击', '火', 4, 2.5, { energy: 15, adjacentEnergy: 15 })
          if (turns === 1) return [slash, prepare('高温运转', { overdrive: true })]
          return [slash]
        }
        return [single('赤红刀锋', '火', 3, { energy: 10, effect: effect('burn', 100, 3, 0.5) })]
      }
      case '1023020': {
        const cold = { ...effect('cold', 100, 3, 12), maxStacks: 3 }
        if (n % 2 === 0) {
          const punch = single('冰轮铁拳', '冰', 3, { energy: 10, hits: 5 })
          return room && !has('1022010')
            ? [prepare('召来衍生物', { summon: ['1022010', '1022010'] }), punch]
            : [punch]
        }
        return this.prime(
          [
            all('冻结风暴', '冰', 1, { energy: 5, effect: cold }),
            prepare('吞噬衍生物', { lock: 'set' }),
          ],
          single('冰轮碎碾', '冰', 5, { energy: 20, hits: 10, lock: 'use', effect: cold }),
        )
      }
      // 仙舟
      case '2002010':
        return [single('云刃', '风', 2.5, { energy: 15, effect: effect('vulnerability', 100, 2, 25) })]
      case '2002030':
        return [single('锯恶', '物理', 2.5, { energy: 15, effect: effect('concussion', 35, 2, 0) })]
      case '2011010':
        return [single('狮子吼', '火', 2, { energy: 10, effect: effect('weaken', 100, 2, 30) })]
      case '2011020':
        return [single('霏雾', '虚数', 2, { energy: 10, effect: effect('slow', 100, 2, 25) })]
      case '2012010':
        return [all('宵明', '火', 1.5, { energy: 5, effect: effect('defDown', 80, 2, 30) })]
      case '2013010': {
        if (context.sanction)
          return [
            single('戒退', '虚数', 3, { energy: 10 }),
            single('缚束', '虚数', 5, { energy: 15, effect: effect('imprison', 100, 1, 50) }),
          ]
        return [all('儆惧', '虚数', 1.5, { energy: 5, effect: effect('weaken', 60, 2, 20) })]
      }
      case '2013020': {
        if (n % 2 === 0)
          return [
            single('剖判', '物理', 3, { energy: 10 }),
            all('转阴阳', '物理', 3, { energy: 10, effect: effect('concussion', 35, 2, 0) }),
          ]
        return this.prime(
          [
            single('镇魂', '物理', 3.6, { energy: 10, effect: effect('concussion', 70, 2, 0) }),
            prepare('拘魂令', { lock: 'set' }),
          ],
          single('天坠', '物理', 4, { energy: 10, lock: 'use' }),
        )
      }
      case '2022010':
        return [single('梢杀', '风', 2, { energy: 15, effect: wind(0.5, 3, 2) })]
      case '2022020':
        if (n % 3 === 0) return [prepare('种丹', { effect: effect('seed', 100, 3, 0) })]
        return [single('役雷', '雷', 2.5)]
      case '2022040':
        return [single('角牴', '风', 2.5, { energy: 10 })]
      case '2022050':
        if (n === 0 && room && !has('2022051')) return [prepare('啸聚', { summon: ['2022051'] })]
        return [single('狼餐', '雷', 2, { energy: 10, effect: effect('shock', 100, 3, 1.5) })]
      case '2022051':
        return [single('狼餐', '雷', 2, { energy: 10, effect: effect('shock', 100, 3, 1.5) })]
      case '2022060':
        return [bounce('犀弩', '雷', 1, 6)]
      case '2022110':
        if (context.angry === false) return [single('锯恶·斫', '风', 2, { energy: 10 })]
        return [single('锯恶·斩', '风', 4.4, { energy: 20, hits: 2 })]
      case '2023010': {
        const drain = has('2022010') ? 2.5 : undefined
        if (n % 3 === 0 && room && !has('2022010'))
          return [
            prepare('召遣', { summon: ['2022010', '2022010'] }),
            single('震击', '雷', 3.5, { energy: 15, healPct: 2.5 }),
          ]
        if (n % 3 === 1)
          return [blast('霆罚', '雷', 3, 3, { energy: 10, adjacentEnergy: 10, healPct: drain })]
        return [single('劫雷', '雷', 5, { energy: 20, hits: 8, healPct: drain && drain * 8 })]
      }
      case '2023020': {
        if (n % 4 === 0) {
          this.growth = 0
          return [prepare('怒啸', { lock: 'set' })]
        }
        this.growth = Math.min(3, this.growth + 1)
        const focus = context.lastSkillUser
        return [
          prepare('奋威', {
            selfBuff: { type: 'atk', value: this.growth * 20, turns: 2 },
            note: '按攻击力近似增伤',
          }),
          single('猱击', '量子', 4.75, {
            energy: 15,
            target: focus,
            lock: 'use',
            note: focus == null ? '无新战技使用者，优先此前锁定目标' : '监视最近的战技使用者',
          }),
        ]
      }
      case '2023030':
        if (n % 3 === 1)
          return this.prime(
            [prepare('玄气咒厌法')],
            prepare('玄气噬身', { effect: effect('doom', 100, 2, 30), effectAll: true }),
          )
        if (n % 3 === 2) return [bounce('若木化生仪祷', '风', 1, 5, { effect: wind(0.7, 3) })]
        return n % 2 === 0
          ? [single('若木棘', '风', 3, { energy: 15, effect: wind(0.7, 3) })]
          : [blast('导引巽风', '风', 2, 2, { energy: 10, adjacentEnergy: 5, effect: wind(0.7, 3) })]
      // 裂界与反物质军团
      case '8001010':
        return [single('扰乱', '火', 2.5, { energy: 10 })]
      case '8001020':
        return [single('扰乱', '冰', 2.5, { energy: 10 })]
      case '8001030':
        return n % 3 === 0 && (context.allies ?? 1) > 1
          ? [prepare('聚焦充能', { selfBuff: { type: 'atk', value: 30, turns: 2, scope: 'team' } })]
          : [single('虹彩光束', '虚数', 2.5, { energy: 10 })]
      case '8001040':
        return [single('雷腾', '雷', 2.5, { effect: effect('shock', 100, 2, 0.8) })]
      case '8001050':
        return [single('风色', '风', 2.5, { effect: wind(0.8, 2) })]
      case '8002010':
        if (n % 2 === 0) return [single('颂歌光束', '虚数', 2.5, { energy: 10 })]
        return this.prime(
          [blast('颂歌震荡', '虚数', 2.5, 2.5, { energy: 10, adjacentEnergy: 10, lock: 'set' })],
          single('颂歌爆发', '虚数', 2.5, { energy: 15, lock: 'use' }),
        )
      case '8003010': {
        const first = single('叹息之寒', '冰', 2.5)
        const cold = single('叹息之寒', '冰', 2.5, { effect: effect('freeze', 100, 1, 0) })
        const rain = () => all('永冬之雨', '冰', 2, { energy: 15, effect: effect('freeze', 60, 1, 1) })
        if (this.growth) return [cold, rain()]
        this.growth = 1
        return this.prime([first, prepare('汲取霜晶')], first, rain())
      }
      case '8003020': {
        const burn = { ...effect('burn', 100, 2, 0.5), maxStacks: 999 }
        this.growth = Math.min(3, this.growth + 1)
        const opening = single('咆哮之火', '火', 2.5, {
          effect: burn,
          selfBuff: { type: 'atk', value: this.growth * 30, turns: 2 },
          note: '熔聚 · 每层攻击提高 30%',
        })
        if (this.growth === 1) return [opening, prepare('汲取炎华')]
        return [opening, bounce('净炎之雨', '火', 1, 5, { effect: { ...burn } })]
      }
      case '8003030': {
        const ban = ['宁静禁令', '缴械禁令', '缄默禁令'][n % 3]
        const attack =
          n % 3 === 2
            ? bounce('谴罚雷暴', '雷', 1, 8, { effect: effect('shock', 50, 2, 0.5) })
            : n % 3 === 1
              ? blast('谴罚闪电', '雷', 2, 1.5, { energy: 15, adjacentEnergy: 7.5 })
              : single('追忆闪电', '雷', 3, { energy: 10 })
        return [attack, prepare(ban)]
      }
      case '8003040': {
        const prison = effect('imprison', 20, 1, 50)
        if (n % 4 === 0) return [single('流年金刺', '虚数', 3, { energy: 10, effect: prison })]
        if (n % 4 === 2) return [single('流年谴罚', '虚数', 5, { energy: 15, effect: prison })]
        this.pendingHits = 9
        return this.prime(
          [prepare('黄金年代的绸缪')],
          bounce('黄金年代的解放', '虚数', 2.25, 9, { effect: prison }),
        )
      }
      case '8003050':
        if (n % 2 === 0)
          return [
            single('巡风光陨', '风', 3, { energy: 10, effect: wind(0.75, 2) }),
            blast('踏风而行', '风', 2.2, 2.2, {
              energy: 10,
              adjacentEnergy: 10,
              effect: wind(0.75, 2),
            }),
          ]
        return this.prime(
          [
            blast('踏风而行', '风', 2.2, 2.2, {
              energy: 10,
              adjacentEnergy: 10,
              effect: wind(0.75, 2),
            }),
            prepare('拈风张弩'),
          ],
          all('风落暴矢', '风', 4.5, { windOnly: true, note: '仅选取风化目标' }),
        )
      case '8011010':
        return [single('湮灭', '量子', 2.5, { energy: 10 })]
      case '8011020':
        return [single('湮灭', '虚数', 2.5, { energy: 10 })]
      case '8012010':
        return n % 2 === 0
          ? [single('狩猎之刃', '虚数', 2.5, { energy: 10 })]
          : [blast('涡旋跃袭', '虚数', 1.5, 1.5, { energy: 5, adjacentEnergy: 5 })]
      case '8012020':
        return this.prime(
          [prepare('虚无命意', { lock: 'set' })],
          single('无影虚击', '量子', 5, { lock: 'use' }),
        )
      case '8012030':
        return n % 2 === 0
          ? [
              single('虚灼炮攻', '虚数', 4, {
                hits: 3,
                effect: { ...effect('detonate', 75, 2, 0.4), maxStacks: 5 },
              }),
            ]
          : [prepare('热障阻塞')]
      case '8013010': {
        if (n % 2 === 0)
          return [
            single('虚实的投影', '量子', 3, { energy: 10 }),
            blast('战争的践踏', '量子', 2.5, 2.5, { energy: 10, adjacentEnergy: 10 }),
          ]
        return this.prime(
          [single('侵略的铁蹄', '量子', 4, { energy: 15 }), prepare('螺旋的弓矢', { lock: 'set' })],
          single('强弩的终结', '量子', 6, {
            energy: 25,
            lock: 'use',
            effect: effect('entangle', 100, 1, 0.8),
          }),
        )
      }
      // 虫群与星际和平公司
      case '8022010':
        if (n % 3 === 1 && room) return [prepare('次分裂', { summon: ['8022010'] })]
        return [single('振翅', '风', 2, { energy: 10, effect: wind(0.5, 3) })]
      case '8022020':
        return this.prime(
          [prepare('预备兵器')],
          blast('引爆扩散', '风', 3, 3, {
            energy: 10,
            adjacentEnergy: 10,
            selfDestruct: true,
            effect: effect('wrath', 100, 2, 0),
          }),
        )
      case '8022030':
        return [single('角击', '量子', 3.2, { energy: 10 })]
      case '8032010':
        return [single('打卡', '物理', 2.8, { energy: 10 })]
      case '8032020':
        return [blast('申诉', '物理', 2, 1.6, { energy: 10, adjacentEnergy: 10 })]
      case '8033010': {
        if (n % 2 === 0 && room && !has('8032010') && !has('8032020')) {
          const ids =
            roll(this.seed, this.sample, +this.id, this.slot, n) < 0.5
              ? ['8032010', '8032020']
              : ['8032020', '8032010']
          return [prepare('团建', { summon: ids }), single('处分', '物理', 3.2, { energy: 10 })]
        }
        return this.prime(
          [single('降本增效', '物理', 3.8, { energy: 15 }), prepare('培训中…')],
          prepare('720度考核'),
          all('企业文化冲击', '物理', 3.6, { energy: 20, hits: 8 }),
        )
      }
      default:
        throw new RangeError('缺少行动脚本 ' + this.id)
    }
  }
}
