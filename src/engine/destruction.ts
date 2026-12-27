import { pointLimit } from './capacity'
import { star, pct, parameter } from './damageStars'
import { TurnCounter } from './turns'
import type { Action, Follow } from './encounter'
import type { Unit } from './model'
import { toughnessLoss } from './break'

const supported = new Set(['1205', '1212', '1008', '8001', '1214'])
export const usesDestruction = (id: string) => supported.has(id)

/** 实战由 Survival 修改生命，并通过 onLose/onHeal 回调本模块。固定靶使用独立生命副本。 */
type Life = {
  readonly hp: readonly number[]
  readonly max: readonly number[]
  lose(i: number, amount: number): number
  restore(i: number, amount: number, source?: number, scale?: boolean): number
}

export type DestructionAttack = {
  mult: number
  hpMult: number
  pen: number
  extraHp: number
  flat: number
  atkPct: number
  bonus: number
  crit: number
  cd: number
  ignore: number
  energy: number
  sp: number
  toughness: number
  label: string
  hits?: number[]
}

const two = [0.5, 0.5]
const three = [1 / 3, 1 / 3, 1 / 3]
const ice = [0.1, 0.1, 0.1, 0.2, 0.5]

/** 单精英目标，零星魂、满行迹。每个样本独立创建。 */
export class Destruction {
  // 对照计算。未指定时，一次完整追击只回复一次。
  xueyiPerHit = false
  private readonly blade: number
  private readonly jing: number
  private readonly xue: number
  private readonly localHP: number[]
  private readonly queue: Follow[] = []
  private hellscape = 0
  private charge = 0
  private tally = 0
  private spectral = false
  private moonlight = 0
  private syzygy = 0
  private losses = 0
  private ignoreNext = false
  private pendingAdvance = false
  private stacks = 0
  private karma = 0
  private readonly breakUp = new TurnCounter()
  private readonly iceCrit = new TurnCounter()
  private iceNext = false
  private get bladeCap() {
    return star(this.team[this.blade]) >= 6 ? 4 : 5
  }
  private get karmaCap() {
    return star(this.team[this.xue]) >= 6 ? 6 : 8
  }
  private get iceCap() {
    return star(this.team[this.jing]) >= 6 ? 5 : 4
  }
  enter(i: number) {
    if (i === this.xue) this.breakUp.enter()
    if (i === this.jing) this.iceCrit.enter()
  }
  breakBonus(i: number) {
    return i === this.xue && this.breakUp.turns ? 40 : 0
  }

  private readonly maxSP: number
  constructor(
    private readonly team: readonly Unit[],
    private readonly life?: Life | null,
    private readonly onAdvance?: (slot: number, pct: number) => void,
  ) {
    this.maxSP = pointLimit(team)
    this.blade = team.findIndex((u) => u.id === '1205')
    this.jing = team.findIndex((u) => u.id === '1212')
    this.xue = team.findIndex((u) => u.id === '1214')
    this.localHP = team.map((u) => u.hp)
  }

  health(i: number) {
    return this.life?.hp[i] ?? this.localHP[i]
  }
  private max(i: number) {
    return this.life?.max[i] ?? this.team[i].hp
  }
  private alive(i: number) {
    return i >= 0 && this.health(i) > 0
  }
  inHellscape(i: number) {
    return i === this.blade && this.hellscape > 0
  }
  tauntPct(i: number) {
    return this.inHellscape(i) ? 1000 : 0
  }
  transformed(i: number) {
    return i === this.jing && this.spectral
  }
  defPct(i: number) {
    return this.team[i].id === '8001' ? this.stacks * 10 : 0
  }
  opening(i: number) {
    return this.team[i].id === '8001' ? 15 : 0
  }

  /** 仅处理秘技的生命和朔望。攻击伤害、回能、敌方状态交给开场流程。 */
  technique(i: number): string {
    const id = this.team[i].id
    if (!this.alive(i)) return ''
    if (id === '1205') {
      const cost = this.spend(i, 0.2 * this.max(i))
      return '业途风 · 消耗 ' + Number(cost.toFixed(2)) + ' 生命'
    }
    if (id === '1212') {
      this.syzygyUp()
      return '古镜照神 · 朔望 +1'
    }
    if (id === '8001') {
      let restored = 0
      for (let j = 0; j < this.team.length; j++) {
        if (!this.alive(j)) continue
        const amount = Math.min(this.max(j) * 0.15, Math.max(0, this.max(j) - this.health(j)))
        if (!amount) continue
        // 战前固定回复，不把治疗加成、刃战斗内损血账本等套入战前。
        if (this.life) restored += this.life.restore(j, amount, i, false)
        else {
          this.localHP[j] += amount
          restored += amount
        }
      }
      return '战前回复 · 全队实际恢复 ' + Number(restored.toFixed(2)) + ' 生命'
    }
    return ''
  }

  private spend(i: number, amount: number) {
    if (!this.alive(i) || amount <= 0) return 0
    if (this.life) return this.life.lose(i, amount)
    const cost = Math.min(Math.max(0, this.localHP[i] - 1), amount)
    this.localHP[i] -= cost
    this.lost(i, cost)
    return cost
  }

  private heal(i: number, amount: number, scale = true) {
    if (!this.alive(i) || amount <= 0) return
    if (this.life) {
      const actual = this.life.restore(i, amount, i, scale)
      // 固定设定生命值不触发 Survival 的治疗钩子，刃的损血账本仍记录这次回升。
      if (!scale) this.healed(i, actual)
      return
    }
    const factor = scale ? (1 + this.team[i].heal / 100) * (i === this.blade ? 1.2 : 1) : 1
    const actual = Math.min(amount * factor, this.max(i) - this.localHP[i])
    this.localHP[i] += actual
    this.healed(i, actual)
  }

  private syzygyUp() {
    if (this.syzygy === this.iceCap) this.ignoreNext = true
    else this.syzygy++
    if (this.spectral || this.syzygy < 2) return
    this.spectral = true
    this.syzygy = this.iceCap === 5 ? 5 : this.syzygy + 1
    if (this.onAdvance) this.onAdvance(this.jing, 100)
    else this.pendingAdvance = true
  }

  /** 受击、分摊、主动消耗都按实际损血计；同一次受击的多段损血应由生存层合并。 */
  lost(i: number, amount: number) {
    if (!(amount > 0)) return
    if (i === this.blade && this.alive(i)) {
      this.tally = Math.min(this.max(i) * 0.9, this.tally + amount)
      if (this.charge < this.bladeCap && ++this.charge === this.bladeCap) {
        this.queue.push({ slot: i, name: '倏忽恩赐', mult: 0, hits: 3, energy: 25, bonus: 0, cd: 0 })
      }
    }
    if (this.alive(this.jing)) {
      if (this.spectral) this.moonlight = Math.min(5, this.moonlight + 1)
      if (++this.losses === 20) {
        this.losses = 0
        this.syzygyUp()
      }
    }
  }

  healed(i: number, amount: number) {
    if (i === this.blade && amount > 0)
      this.tally = Math.min(this.max(i) * 0.9, this.tally + amount * 0.25)
  }

  /** 在常规决策后、正式出手前调用一次。刃的战技只做准备，不占一个新回合。 */
  prepare(i: number, wantsSkill: boolean, sp: number) {
    if (i === this.blade) {
      if (this.hellscape === 0 && sp >= 1) {
        this.hellscape = 4 // 施放回合以及之后三个回合
        const cost = this.spend(i, 0.3 * this.max(i))
        return {
          skill: false,
          sp: sp - 1,
          note: '地狱变 · 战技点 −1，消耗 ' + Number(cost.toFixed(2)) + ' 生命',
        }
      }
      return { skill: false, sp, note: '' }
    }
    if (this.transformed(i)) return { skill: true, sp, note: '' }
    return { skill: wantsSkill, sp, note: '' }
  }

  /** 按本次行动开始前的战技点、敌方剩余韧性和韧性上限取值，返回完整倍率与额外乘区。 */
  before(
    i: number,
    action: Action,
    sp: number,
    value = 0,
    max = 0,
    efficiency = 0,
    breakEffect = this.team[i].break,
  ): DestructionAttack | undefined {
    const u = this.team[i]
    if (!usesDestruction(u.id)) return undefined
    const basic = action === 'basic',
      skill = action === 'skill',
      ult = action === 'ult',
      follow = action === 'follow'
    const e = star(u)
    const hit: DestructionAttack = {
      pen: 0,
      extraHp: 0,
      mult: follow ? 0 : u.p[action],
      hpMult: 0,
      flat: 0,
      atkPct: 0,
      bonus: 0,
      crit: 0,
      cd: 0,
      ignore: 0,
      energy: basic ? 20 : skill ? 30 : ult ? 5 : 0,
      sp: basic ? Math.min(this.maxSP, sp + 1) : skill ? sp - (u.p.skillCost ?? 1) : sp,
      toughness: toughnessLoss(u.id, action),
      label: basic ? '普攻' : skill ? '战技' : ult ? '终结技' : '追加攻击',
    }
    switch (u.id) {
      case '1205': {
        const hp = this.max(i)
        hit.mult = 0
        if (this.inHellscape(i)) {
          hit.bonus += pct(u, 'skill', 3)
          if (e >= 2) hit.crit += 15
        }
        if (follow) {
          hit.label = '倏忽恩赐'
          hit.hpMult = pct(u, 'talent', 1) + (e >= 6 ? 50 : 0)
          hit.bonus += 20
          hit.energy = 25
          hit.hits = three
        } else if (ult) {
          const excess = this.health(i) - hp * 0.5
          if (excess > 0) this.spend(i, excess)
          else if (excess < 0) this.heal(i, -excess, false)
          hit.hpMult = pct(u, 'ult')
          hit.flat = (parameter(u, 'ult', 4) + (e >= 1 ? 1.5 : 0)) * Math.min(this.tally, 0.9 * hp)
          hit.hits = [1]
        } else if (basic) {
          hit.hits = two
          hit.hpMult = pct(u, 'basic')
          if (this.hellscape > 0) {
            this.spend(i, 0.1 * hp)
            hit.label = '强化普攻'
            hit.hpMult = pct(u, '08', 1)
            if (e >= 1) hit.flat = 1.5 * Math.min(this.tally, this.max(i) * 0.9)
            hit.energy = 30
            hit.toughness = 20
            hit.sp = sp
          }
        }
        break
      }
      case '1212': {
        hit.mult = 0
        hit.hpMult = pct(u, basic ? 'basic' : ult ? 'ult' : this.spectral ? '09' : 'skill')
        if (e >= 1 && (ult || (skill && this.spectral))) {
          this.iceCrit.set(1)
          hit.extraHp = 80
        }
        if (this.iceCrit.turns) hit.cd += 36
        if (ult && e >= 2) this.iceNext = true
        hit.hits = basic ? two : [1]
        if (this.ignoreNext) {
          hit.ignore = 25
          this.ignoreNext = false
        }
        if (skill) hit.energy = 35
        if (this.spectral) {
          if (skill) {
            hit.label = '强化战技'
            hit.sp = sp
            hit.energy = 38
            hit.hits = ice
            if (this.iceNext) {
              hit.bonus += 80
              this.iceNext = false
            }
            this.syzygy = Math.max(0, this.syzygy - 1)
          }
          if (ult) hit.bonus += 20
          // 本次消耗先触发月色，再计算本次攻击的暴伤。
          for (let j = 0; j < this.team.length; j++)
            if (j !== i && this.alive(j)) this.spend(j, 0.05 * this.max(j))
          hit.crit = pct(u, 'talent', 6)
          hit.cd += this.moonlight * (pct(u, 'talent', 2) + (e >= 4 ? 20 : 0))
          if (e >= 6) hit.pen = 30
        }
        break
      }
      case '1008':
        hit.hits = basic ? two : ult ? three : [1]
        if (skill) {
          this.spend(i, 0.15 * this.max(i))
          hit.sp = sp
        }
        hit.bonus = pct(u, 'talent') * Math.min(1, Math.max(0, 1 - this.health(i) / this.max(i)))
        if (this.health(i) <= this.max(i) * 0.5)
          hit.bonus += skill && e >= 1 ? 10 : ult && e >= 6 ? 20 : 0
        break
      case '8001':
        hit.atkPct = this.stacks * pct(u, 'talent')
        if (e >= 4 && max > 0 && value === 0) hit.crit = 25
        if (skill) hit.bonus = 25
        // 单靶固定采用全胜·再见安打，不享受扩散分支的 25%。
        if (ult) hit.label = '终结技·单攻'
        break
      case '1214':
        if (ult && e >= 4) {
          if (!this.breakUp.turns) breakEffect += 40
          this.breakUp.set(2)
        }
        hit.bonus = Math.min(240, breakEffect)
        if (basic) hit.hits = two
        if (ult && max > 0) {
          const actual = Math.min(Math.max(0, value), 40 * (1 + efficiency / 100))
          hit.bonus +=
            Math.min(pct(u, 'ult', 2), (actual * pct(u, 'ult', 1)) / 10) + (value >= max * 0.5 ? 10 : 0)
        }
        if (follow) {
          hit.label = '恶报追击'
          hit.mult = 3 * pct(u, 'talent', 1)
          if (e >= 1) hit.bonus += 40
          hit.hits = three
          hit.energy = 6
        }
        break
    }
    return hit
  }

  /** 每次攻击只调用一次。物理开拓者的群攻按实际击破、击杀的敌人数叠加天赋。 */
  after(
    i: number,
    action: Action,
    loss: number,
    broke: boolean | number,
    killed: boolean | number,
    actualHits = 1,
  ): number {
    const id = this.team[i].id
    if (i === this.blade) {
      if (action === 'ult') this.tally = this.max(i) * 0.5
      if (action === 'follow') {
        this.charge = 0
        this.heal(i, this.max(i) * 0.25)
      }
    }
    if (i === this.jing && (action === 'ult' || (action === 'skill' && !this.spectral))) this.syzygyUp()
    if (id === '1008' && killed && this.health(i) <= this.max(i) * 0.3) this.heal(i, this.max(i) * 0.2)
    if (id === '8001')
      this.stacks = Math.min(
        2,
        this.stacks + Number(broke) + (star(this.team[i]) >= 6 ? Number(killed) : 0),
      )
    if (this.alive(this.xue)) {
      if (i === this.xue && action === 'follow') {
        this.karma = Math.max(0, this.karma - this.karmaCap)
        if (star(this.team[i]) >= 2) {
          const procs = Math.min(this.xueyiPerHit ? 3 : 1, Math.trunc(actualHits))
          for (let h = 0; h < procs; h++) this.heal(i, this.max(i) * 0.05)
        }
      } else if (!killed && loss > 0) {
        const gain = i === this.xue ? Math.floor((loss + 1e-8) / 10) : 1
        const old = this.karma
        this.karma = Math.min(this.karmaCap + 6, this.karma + gain)
        if (old < this.karmaCap && this.karma >= this.karmaCap)
          this.queue.push({
            slot: this.xue,
            name: '恶报追击',
            mult: 3 * pct(this.team[this.xue], 'talent', 1),
            hits: 3,
            energy: 6,
            bonus: 0,
            cd: 0,
          })
      }
    }
    if (this.pendingAdvance && i === this.jing) {
      this.pendingAdvance = false
      return 100
    }
    return 0
  }

  /** 只在自然回合末、所有可插入动作结束后调用。 */
  end(i: number) {
    if (i === this.xue) this.breakUp.leave()
    if (i === this.jing) this.iceCrit.leave()
    if (i === this.blade && this.hellscape > 0) this.hellscape--
    if (i === this.jing && this.spectral && this.syzygy === 0) {
      this.spectral = false
      this.moonlight = 0
    }
  }

  next(): Follow | undefined {
    while (this.queue.length) {
      const job = this.queue.shift()!
      if (this.alive(job.slot)) return job
      if (job.slot === this.xue) this.karma = 0
      if (job.slot === this.blade) this.charge = 0
    }
    return undefined
  }

  describe(i: number) {
    const u = this.team[i]
    switch (u.id) {
      case '1205':
        return (
          '地狱变剩余 ' +
          this.hellscape +
          ' 动 · 充能 ' +
          this.charge +
          '/' +
          this.bladeCap +
          ' · 累计损血 ' +
          Number(this.tally.toFixed(2))
        )
      case '1212':
        return (
          (this.spectral ? '转魄 · ' : '') +
          '朔望 ' +
          this.syzygy +
          '/' +
          this.iceCap +
          ' · 月色 ' +
          this.moonlight +
          '/5 · 损血计数 ' +
          this.losses +
          '/20'
        )
      case '1214':
        return (
          '恶报 ' +
          Math.min(this.karmaCap, this.karma) +
          '/' +
          this.karmaCap +
          ' · 溢出 ' +
          Math.max(0, this.karma - this.karmaCap)
        )
      case '1008':
        return '已损生命 ' + Number((100 * (1 - this.health(i) / this.max(i))).toFixed(1)) + '%'
      case '8001':
        return '击破叠层 ' + this.stacks + '/2'
      default:
        return ''
    }
  }
}
