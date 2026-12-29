import type { BossMove } from './bossActions'
import type { Hooks } from './bossField'
import type { EncounterState, Frame } from './encounter'
import { area2 as all, prep2 as prep, single2 as one } from './enemyActions2'
import { shift } from './math'
import { Toughness } from './break'
import { enemyAccuracy } from './enemyCatalog'

// 兵锋仙客的场地与关卡变体。沿用七位行为编号，但只在这个赛期采用 IF 规则。
// 关卡实际实例、两段血量、召唤物面板和抗性来自 challengeAS3023Data.json。
const warlord = '4014010'
const captive = '4012060'
const deer = '2024010'
const soldier = '2022010'
const archer = '2022060'
const boy = '2023010'
const lady = '2023030'
const wind = '2022070'
const leaf = '2022080'
const flower = '2022090'
const fruit = '2022100'
const branches = [wind, leaf, flower, fruit]
const lieutenants = [boy, lady]
const zenith = '5014010'
const imaginary = '虚数'
// 顺序按脚本的 BeforeCaster / AfterCaster / First / Last 还原。数组下标是实例槽位，
// 值才是场上左右位置。同一位置补位后仍能保留原邻位，首领在内部始终使用 0 号槽。
const armyPosition = [2, 0, 1, 3, 4]
const grovePosition = [
  [2, 1, 3, 4, 0],
  [2, 1, 3, 0, 4],
]
const stagePosition = [1, 0, 2, 4, 3, 5]

type Foe = EncounterState['foes'][number]
const id = (x: Foe) => x.target.enemyId ?? ''

export class Siege3023 {
  readonly war: boolean
  readonly wood: boolean
  readonly stream: boolean
  private readonly floor: number
  private readonly glory = [1, 1, 1, 1]
  private readonly nutrition = [0, 0, 0, 0]
  private readonly plates = new Map<number, number>()
  private readonly brokenInAttack = new Set<number>()
  private kills = 0
  private phaseAV = 0
  private reserves = 0
  private refillCount = 0
  private charges = 0
  private enhanced = false
  private turnCount = 0
  private breakAwarded = false
  private avatar = -1
  private readonly beforeHP = [0, 0, 0, 0]
  private debuffs?: Hooks['afflictions']

  constructor(private readonly f: EncounterState) {
    this.floor = f.stage!.floor!
    this.war = id(this.boss) === warlord
    this.wood = id(this.boss) === deer
    this.stream = id(this.boss) === zenith
    this.newPhase()
  }

  private get boss() {
    return this.f.foes[this.f.bossSlot]
  }
  private get second() {
    return this.f.bossPhase === 2
  }
  // 关卡计时器只累计实际消耗的 AV。换相清除旧层数，召唤物直接读当前层数。
  step(delta: number) {
    this.phaseAV += delta
  }
  formation(slots: number[]) {
    if (slots.length <= 1) return slots
    const order = this.stream
      ? stagePosition
      : this.war
        ? armyPosition
        : grovePosition[Number(this.second)]
    return slots.sort((a, b) => order[a] - order[b])
  }
  get fatigue() {
    return 10 * Math.max(0, Math.min(4, Math.floor((this.phaseAV + 1e-7 - 400) / 200) + 1))
  }
  sharesGuard(j: number) {
    const x = this.f.foes[j]
    if (x.owner !== this.boss.instance) return false
    return this.wood || (this.stream && ['5012070', '5012080'].includes(id(x)))
  }
  get awaitingBreak() {
    return !this.breakAwarded
  }
  breached(av: number) {
    this.breakAwarded = true
    if (!this.stream) return
    // 超偶像守备破除时两个输出端同时击破并延后 150 AV，鹿群只同步守备倍率。
    for (const [j, x] of this.f.foes.entries()) {
      if (!this.sharesGuard(j) || x.hp <= 0) continue
      x.gauge.value = 0
      x.breakAV ??= av
      x.gap += 150 * (x.rate || x.target.spd || this.f.cfg.enemySpd)
      x.brain?.interrupt()
    }
  }
  get hasReserves() {
    return this.reserves > 0
  }
  get breakBonus() {
    return Math.min(5, this.kills) * (this.f.axiom?.breakPerKill ?? 0)
  }
  private adds() {
    return this.f.foes.filter((x) => x.hp > 0 && x.owner === this.boss.instance)
  }
  private active(name: string) {
    return this.f.foes.some((x) => x.hp > 0 && id(x) === name)
  }
  private get aura() {
    return this.floor === 4 && this.f.foes.some((x) => x.hp > 0 && [wind, leaf, flower].includes(id(x)))
  }
  private get maxArmor() {
    return this.second ? (this.floor >= 3 ? 99 : 49) : this.enhanced ? 25 : 12
  }
  armor(j: number) {
    return this.plates.get(this.f.foes[j].instance) ?? 0
  }
  critDamage(i: number) {
    return this.war ? (this.glory[i] ?? 0) * 2 : 0
  }
  bonus(i: number) {
    return this.wood ? (this.nutrition[i] ?? 0) * 10 : 0
  }
  spend(i: number, cost: number) {
    if (this.war && cost > 0 && this.glory[i]) this.glory[i] = Math.min(999, this.glory[i] + cost)
  }
  actor(i: number) {
    this.avatar = i
  }

  private newPhase() {
    this.breakAwarded = false
    this.phaseAV = this.reserves = this.refillCount = this.turnCount = this.charges = 0
    this.enhanced = false
    if (this.war) {
      this.glory.fill(1)
      this.plates.clear()
      this.brokenInAttack.clear()
      this.plates.set(this.boss.instance, this.maxArmor)
    }
    if (this.wood) {
      this.boss.gauge.setLayers(3, () => {})
      if (this.second) this.boss.gauge.replaceNatural([])
    }
  }

  // 首领开场与转阶段都是插入动作，不消耗自然回合。
  opening(j: number): BossMove[] | undefined {
    if (j !== this.f.bossSlot) return
    if (this.second) this.newPhase()
    if (this.war) {
      const army = prep('或被征服，或死', { summon: Array<string>(4).fill(captive) })
      return this.second ? [army] : [all('斩断归乡之路', imaginary, 0.8, 5), army]
    }
    if (this.wood) {
      return this.second
        ? [prep('鸡犬升天·强化', { summon: [boy, lady, fruit, fruit] })]
        : [prep('鸡犬升天', { summon: [archer, archer, soldier, wind] })]
    }
  }

  spawned(j: number) {
    const x = this.f.foes[j]
    if (this.war && id(x) === captive) {
      this.plates.set(x.instance, this.second ? 15 : 9)
      // 被征服者只在第二阶段获得额外 25% 生命上限。档案静态表是施加状态前的值。
      if (this.second) {
        x.hp = x.target.hp = Math.round(x.target.hp * 1.25)
        x.phaseHealth[0] = x.target.hp
        x.gauge = new Toughness(
          x.target.toughness,
          x.target.weaknesses,
          this.f.cfg.enemyLevel,
          x.target.hp,
          true,
        )
      }
    }
  }

  private generalTurn(n: number): BossMove[] {
    const volley = (empowered: boolean) =>
      one(empowered ? '令昼与夜都焚毁' : '那矛尖刺入天帷', imaginary, 1.2, 5, {
        kind: 'bounce',
        hits: empowered ? 10 : 5,
        energyPerHit: true,
      })
    const strike = one('劈断冥河的湍流', imaginary, 3.6, 15)
    const sky = one('曾为苍穹的雷枪', imaginary, 2.4, 10)
    const sweep = all('那战火漫无边际', imaginary, 2.8, 10)
    const charge = all('不磨不灭的灾厄', imaginary, 0.8, 5)
    const army = prep('或被征服，或死', { summon: Array<string>(4).fill(captive) })
    if (!this.second) {
      // 正式 AI 的第一阶段依次为 02、03、04、05、06、01。矛在本体动作后收回残余单位。
      const a = [
        strike,
        sweep,
        volley(false),
        charge,
        all('千邦荡平，万军成灰', imaginary, 22, 15),
        sky,
      ]
      const moves = a.slice((n % 3) * 2, (n % 3) * 2 + 2)
      if (n % 2 === 1) moves.push(army)
      return moves
    }
    const alive = this.adds().filter((x) => (this.plates.get(x.instance) ?? 0) > 0).length
    // AIFlag 1、2 各四动。未破甲单位减少时先撤销靠前动作的强化标记。
    // 第二轮第三动由横扫改为弹射，第四动蓄力。第三轮由天谴之矛协同终结。
    if (n % 3 === 2)
      return [
        all('天谴降，皆奠纷争昂藏', imaginary, 6 + alive, 20, {
          hits: 4,
          weights: [0.1, 0.1, 0.1, 0.7],
        }),
        army,
      ]
    const attacks = [
      alive === 4
        ? one('撕裂大地的脊髓', imaginary, 2.2, 10, {
            kind: 'blast',
            adjacent: 1.8 / 2.2,
            adjacentEnergy: 10,
          })
        : sky,
      alive >= 3 ? one('将生者掀入死水', imaginary, 4, 15, { hits: 2, weights: [0.4, 0.6] }) : strike,
    ]
    const absorb = prep('畏怖溃军皆成铠仗')
    return n % 3 === 1
      ? [...attacks, volley(alive >= 2), charge, absorb, army]
      : [
          ...attacks,
          alive >= 2 ? all('点燃高山的坟堆', imaginary, 3.2, 10, { hits: 5 }) : sweep,
          volley(alive >= 1),
          absorb,
          army,
        ]
  }

  turn(j: number): BossMove[] | undefined {
    const x = this.f.foes[j]
    if (this.war && j === this.f.bossSlot) return this.generalTurn(this.turnCount++)
    if (!this.wood) return
    if (j === this.f.bossSlot) {
      if (this.charges >= 3) {
        this.charges = 0
        const n = this.adds().filter((y) => branches.includes(id(y))).length
        return [
          all('斑龙触', '雷', 4 * (1 + n * 0.2), 20, {
            hits: 6,
            weights: [0.15, 0.17, 0.17, 0.17, 0.17, 0.17],
          }),
        ]
      }
      const attack = () => one('呦鸣', '雷', 3.5, 20)
      const sweep = () => all('绾风', '风', 2.8, 15)
      const cycle = this.turnCount++ % 3
      if (!cycle) return [attack(), sweep()]
      if (cycle === 1) return [attack(), prep('蕉覆')]
      return [sweep(), prep('回生')]
    }
    if (id(x) === boy) {
      return [
        one('震击', '雷', 3.5, 15),
        x.turns % 2 === 1
          ? one('霆罚', '雷', 3, 10, { kind: 'blast', adjacent: 1, adjacentEnergy: 10 })
          : one('劫雷', '雷', 5, 20, { hits: 8, weights: [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.3] }),
      ]
    }
    if (id(x) === lady) {
      const effect = { type: 'wind' as const, chance: 100, turns: 3, value: 1, maxStacks: 5 }
      const n = (x.turns - 1) % 3
      return [
        one('若木棘', '风', 3, 15, { effect }),
        n === 0
          ? prep('玄气噬身', {
              effect: { type: 'doom', chance: 100, turns: 2, value: 20 },
              effectAll: true,
            })
          : n === 1
            ? one('导引巽风', '风', 1.5, 10, { kind: 'blast', adjacent: 1, adjacentEnergy: 5, effect })
            : one('若木化生仪祷', '风', 1, 5, { kind: 'bounce', hits: 5, effect }),
      ]
    }
  }

  enter() {
    const f = this.f
    if (this.wood && f.foe !== this.boss && id(f.foe) !== flower && this.active(flower))
      f.hp = Math.min(f.target.hp, f.hp + f.target.hp * 0.05)
  }
  finish(j: number) {
    if (
      this.war &&
      j === this.f.bossSlot &&
      !this.boss.gauge.broken &&
      (!this.second || !this.armor(j))
    ) {
      this.plates.set(this.boss.instance, this.maxArmor)
    }
  }
  recover() {
    // 守备减伤只在阶段开始时重建。末法余烬监听实际击破，可在复韧后再次触发。
    if (this.f.foe === this.boss) this.breakAwarded = false
    if (this.war && this.f.foe === this.boss) {
      this.turnCount = 0
      if (!this.second) this.glory.fill(1)
      this.enhanced = false
      this.plates.set(this.boss.instance, this.maxArmor)
    }
    if ((this.wood || this.stream) && this.f.foe === this.boss) {
      for (const [j, child] of this.f.foes.entries())
        if (this.sharesGuard(j) && child.gauge.broken) child.gauge.clearControlAndBreak()
    }
  }
  locked(j: number) {
    return this.war && this.second && j === this.f.bossSlot && this.armor(j) > 0
  }

  status(j: number): string[] {
    const x = this.f.foes[j]
    if (this.war) return [(this.second ? '百炼战甲' : '战甲') + ' × ' + this.armor(j)]
    if (this.wood) {
      if (lieutenants.includes(id(x))) return ['得力干将']
      if (j === this.f.bossSlot) return ['鸡犬升天', ...(this.aura ? ['仙光夺目'] : [])]
    }
    return []
  }
  heroStatus(i: number) {
    if (this.war) return ['荣耀 × ' + this.glory[i]]
    if (this.nutrition[i]) return ['滋养之力 × ' + this.nutrition[i]]
    return []
  }
  private get companions() {
    return this.floor === 4 ? this.adds().length : 0
  }
  defense(j: number, n: number) {
    const x = this.f.foes[j]
    if (this.war) {
      if (this.armor(j)) n *= j === this.f.bossSlot && !this.enhanced ? 0.75 : 0.5
      n *= 1 - this.companions * 0.1
    }
    if (this.wood) {
      if (this.aura && !x.gauge.broken) n *= 0.8
      if (j === this.f.bossSlot && this.second)
        n *= 1 - this.adds().filter((y) => lieutenants.includes(id(y))).length * 0.45
      if (
        id(x) !== wind &&
        this.active(wind) &&
        this.avatar >= 0 &&
        this.debuffs?.forced(this.avatar) === -1
      )
        n *= 0.3
    }
    return n
  }

  before(m: BossMove, h: Hooks) {
    this.debuffs = h.afflictions
    if (this.war) {
      if (m.name === '畏怖溃军皆成铠仗') {
        this.boss.gauge.clearControlAndBreak()
        h.clearControl?.(this.f.bossSlot)
      }
      if (m.name === '或被征服，或死' || m.name === '畏怖溃军皆成铠仗') {
        for (const x of this.adds()) {
          this.plates.delete(x.instance)
          this.f.withdraw(this.f.foes.indexOf(x))
        }
      }
      if (m.name === '千邦荡平，万军成灰') {
        const players = this.f.team.flatMap((_, i) =>
          this.f.life.alive(i) && !this.f.life.hooks.absent?.(i) ? [i] : [],
        )
        const n = this.f.life.hooks.sprites?.lineup(players).length ?? players.length
        m.mult /= Math.max(1, n)
        if (this.enhanced && this.armor(this.f.bossSlot)) m.mult *= 1.5
      }
      m.mult *= 1 + 0.05 * this.companions
    } else if (this.wood) {
      if (m.kind !== 'prepare' && this.active(lady))
        this.f.life.hp.forEach((hp, i) => {
          this.beforeHP[i] = hp / this.f.life.max[i]
        })
      if (this.aura && !this.f.gauge.broken) m.mult *= 1.1
      if (id(this.f.foe) === wind && m.name === '怒噪') m.mult *= 1.2 / 2
      if (m.special === 'fruit') m.special = undefined
      if (id(this.f.foe) === leaf) {
        if (m.name === '繁生') {
          m.selfBuff = undefined
          m.ownerBuff = { value: 30, turns: 2 }
        }
        if (m.name === '折叶') {
          m.mult = 1.5
          m.energy = 10
          m.effect = { type: 'shock', chance: 100, turns: 2, value: 0.5 }
        }
      }
    }
  }
  after(m: BossMove, h: Hooks, frame?: Partial<Frame>) {
    const f = this.f
    if (this.war) {
      if (m.name === '不磨不灭的灾厄' && !this.second) {
        this.enhanced = true
        this.plates.set(this.boss.instance, this.maxArmor)
      }
      if (m.name === '千邦荡平，万军成灰') {
        this.glory.fill(1)
        this.enhanced = false
      }
      const delay =
        m.name === '将生者掀入死水'
          ? 15
          : ['撕裂大地的脊髓', '点燃高山的坟堆', '令昼与夜都焚毁'].includes(m.name)
            ? 10
            : 0
      if (delay) for (const v of frame?.victims ?? []) h.delay?.(v.target, delay)
    }
    if (!this.wood) return
    if (frame?.victims?.length) {
      if (this.active(lady))
        for (const { target: i } of frame.victims)
          if (f.life.alive(i))
            h.afflictions.extendDoom(i, this.beforeHP[i] - f.life.hp[i] / f.life.max[i])
      if (m.name === '怒噪' && id(f.foe) === wind) {
        const i = frame.victims[0].target
        if (f.life.alive(i))
          h.afflictions.apply(
            i,
            {
              type: 'wind',
              chance: 100 + enemyAccuracy(wind, f.cfg.enemyLevel),
              turns: 2,
              value: 0.5,
              maxStacks: 1,
            },
            f.foe.instance + '-wind',
            f.foe.instance * 100000 + f.foe.action + 543,
            f.target.rawDamage,
          )
      }
    }
    if (m.name.startsWith('鸡犬升天')) {
      const offsets = this.second ? [0.25, 0.5, 0, 0.75] : [0, 0.5, 0.75, 0.25]
      this.adds().forEach((x, i) => {
        x.gap = 10000 * (offsets[i] ?? 1)
      })
      if (this.second) this.redistribute()
    }
    if (m.name === '蕉覆') this.boss.rooted = true
    if (m.name === '回生') {
      this.boss.rooted = false
      for (const x of this.adds()) x.hp = Math.min(x.target.hp, x.hp + this.boss.target.hp * 0.015)
    }
    // 三层后将本体行动值归零，斑龙触占用一次正式回合，不额外插一次自然行动。
    if (
      id(f.foe) === fruit &&
      ['初实', '重实'].includes(m.name) &&
      !this.boss.gauge.broken &&
      ++this.charges >= 3
    )
      this.boss.gap = 0
  }

  private bossLoss(h: Hooks, ratio: number, toughness: number, reason: string, killer = -1) {
    const x = this.boss
    if (x.hp <= 0) return
    if (!x.gauge.broken && toughness > 0) {
      x.gauge.value = Math.max(0, x.gauge.value - toughness)
      if (x.gauge.broken) {
        x.breakAV ??= h.av
        x.gap = shift(x.gap, -25)
        x.brain?.interrupt()
        x.rooted = false
        this.charges = 0
        this.onBreak(killer, h, this.f.bossSlot)
      }
    }
    h.collateral(this.f.bossSlot, x.target.hp * ratio, reason, true)
  }

  private reward(i: number, h: Hooks) {
    h.point(1)
    if (this.f.axiom?.armorPunch) h.punch?.(this.f.axiom.armorPunch)
    if (this.second && i >= 0 && i < this.glory.length) this.glory[i] = Math.min(999, this.glory[i] + 1)
  }
  beginAttack() {
    this.brokenInAttack.clear()
  }
  // OnBeingBreak 与 OnAfterBeingAttacked 分开。真实韧性归零立即碎甲，
  // 同一攻击不能再扣甲或触发一次破甲后的附伤。锁韧只限制普通削韧来源。
  onBreak(i: number, h: Hooks, j = this.f.index) {
    const x = this.f.foes[j]
    if (!this.war || x.hp <= 0 || !x.gauge.broken || !this.armor(j)) return
    this.brokenInAttack.add(x.instance)
    this.shatterArmor(j, i, h)
  }
  struck(i: number, h: Hooks) {
    const f = this.f,
      x = f.foe
    if (this.wood && x === this.boss && x.gauge.broken) {
      this.charges = 0
      x.rooted = false
    }
    if (this.wood && x.hp > 0 && id(x) !== leaf && this.active(leaf)) x.gap = shift(x.gap, 6)
    if (!this.war || x.hp <= 0 || this.brokenInAttack.has(x.instance)) return
    const boss = x === this.boss
    const armor = this.armor(f.index)
    if (!armor) {
      h.collateral(f.index, x.target.hp * (boss ? 0.003 : 0.03), '战甲破坏后附伤', true)
      return
    }
    const left = x.gauge.broken ? 0 : Math.max(0, armor - (this.glory[i] ?? 1))
    if (left) this.plates.set(x.instance, left)
    else this.shatterArmor(f.index, i, h)
  }
  private shatterArmor(j: number, i: number, h: Hooks) {
    const x = this.f.foes[j]
    this.plates.set(x.instance, 0)
    this.reward(i, h)
    const name = j === this.f.index ? this.f.name : '兵戈扰攘的常胜军'
    h.note('破坏战甲', name + ' · 恢复 1 战技点')
    if (x === this.boss) {
      x.gap = shift(x.gap, this.second ? -50 : -10)
      this.bossLoss(h, 0.03, this.second ? 320 : 80, '战甲破坏')
    } else {
      x.gauge.value = Math.max(0, x.gauge.value - (this.second ? 240 : 40))
      if (x.gauge.broken) x.breakAV ??= h.av
      h.collateral(j, x.target.hp * 0.35, '被征服者 · 战甲破坏', true)
    }
  }

  private redistribute() {
    // 两名精英各持两种弱点。击杀后原弱点转交给首领和仍在场的另一名精英。
    const active = this.adds().filter((x) => lieutenants.includes(id(x)))
    const returned: string[] = []
    if (!active.some((x) => id(x) === boy)) returned.push('火', '物理')
    if (!active.some((x) => id(x) === lady)) returned.push('冰', '量子')
    this.boss.gauge.replaceNatural(returned)
    for (const x of active)
      x.gauge.replaceNatural([...(id(x) === boy ? ['火', '物理'] : ['冰', '量子']), ...returned])
  }
  defeated(j: number, h: Hooks, killer?: number) {
    const x = this.f.foes[j]
    if (x === this.boss || this.boss.hp <= 0 || x.owner !== this.boss.instance) return
    if (this.war && id(x) === captive) {
      if (this.armor(j) > 0) this.reward(killer ?? -1, h)
      this.plates.delete(x.instance)
      this.bossLoss(h, 0.02, 40, '被征服者阵亡', killer)
    }
    if (!this.wood) return
    this.kills++
    if (branches.includes(id(x)) && killer != null && killer >= 0 && killer < this.nutrition.length)
      this.nutrition[killer]++
    const elite = lieutenants.includes(id(x))
    if (elite) this.redistribute()
    this.bossLoss(h, elite ? 0.08 : 0.008, elite ? 160 : 20, elite ? '得力干将阵亡' : '鸡犬升天')
    if (this.boss.hp > 0) this.reserves++
  }

  // 敌方行动结束前可以有整组同时死亡，先处理全部击杀，再替换空槽。
  refill(h: Hooks) {
    while (this.reserves > 0) {
      this.reserves--
      if (this.boss.hp <= 0) continue
      const n = this.refillCount++
      // 一阶段每三只孽物后补一枝。二阶段仅按缃叶、繁花、肃风、嘉实轮换。
      const next = this.second
        ? [leaf, flower, wind, fruit][n % 4]
        : n % 4 === 3
          ? [leaf, flower, wind][Math.floor(n / 4) % 3]
          : [archer, soldier, archer][n % 4]
      const j = h.bossSpawn?.(next, this.f.bossSlot) ?? -1
      if (j >= 0) this.f.foes[j].gap = this.floor >= 3 ? 2500 : 5000
    }
  }
}
