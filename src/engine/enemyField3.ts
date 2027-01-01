import { WeeklyField } from './enemyWeekly3'
import type { EncounterState, Action, Frame, Segment } from './encounter'
import type { Hooks } from './bossField'
import type { Damage2 } from './enemyField2'
import { BossBrain, type BossMove } from './bossActions'
import { armor, kings, calamity, type ThirdBrain } from './enemyActions3'
import { area2 as all, prep2 as prep, single2 as one } from './enemyActions2'
import { shift } from './math'
import { Toughness } from './break'
import { asPolluxFloor } from './challengeAS'

type Unit = EncounterState['foes'][number]
const brain = (x?: Unit) => (x?.brain instanceof BossBrain ? x.brain.third : undefined)
const phase = (x: Unit) => (x.brain instanceof BossBrain ? x.brain.phase : 1)
const dragon = '4014030',
  spear = '4014020',
  slave = '4012060',
  fire = '4034010',
  vessel = '4032020',
  genius = '4044010',
  fate = '4064010',
  bird = '4062010',
  bug = '8022012'
const tidal = new Set(['4032010', '4032050', '4033010', '4033020', '4033030', '4034010'])
const erosion = new Set([
  '破灭的锋芒',
  '恶潮飞矢',
  '凋敝岩流',
  '腐败骤陨',
  '浑流奔涌',
  '慑敌怖军',
  '破心灭道',
  '力拔云石',
  '黑光透射',
  '热寂颂歌',
  '将尽的命数',
  '幽冥的悼念',
  '罪血锯刑',
  '罪血钳刑',
  '罪血涡旋',
  '扭矩反打',
])
const turns: Record<string, number> = { '4052010': 5, '4052020': 4, '4053010': 5, '4053020': 4 }
const riddles = ['basic', 'skill', 'ult'] as const
const zeros = () => [0, 0, 0, 0]
const polluxArm = (id?: string) => id === '4012070' || id === '4012071'
const damageElements = ['物理', '火', '冰', '雷', '风', '量子', '虚数']
// 参数位置或独立时钟实测待核。只调整这里即可用固定种子复核行动顺序。
export const timing3 = { evolution: 100, recursion: 100, antinomyAdvance: 100, sleepDelay: 50 } as const

/** 3.x 队伍、主控、共享血条和关联单位的事件。状态归属以实例号区分重复同名敌人。 */
export class ThirdField {
  actor = -1
  private tarnish = zeros()
  private instinct = 0
  private renew = zeros()
  private speedBuff = zeros()
  private sun = zeros()
  private moon = zeros()
  private endless = zeros()
  private death = zeros()
  private rot = zeros()
  private antinomy = zeros()
  private eligible = zeros()
  private heroActive = -1
  private dream = -1
  private beforeGrant: (number | undefined)[] = []
  private releaseEnergy?: Hooks['restoreEnergy']
  private progress(joined: boolean, h?: Hooks) {
    const x = this.find(genius),
      s = brain(x)
    if (!x || !s || joined === s.active) return
    const goal = s.active ? 10 : 4
    if (s.stacks < goal && ++s.stacks === goal) {
      x.gap = 0
      x.gauge.clearControlAndBreak()
      h?.clearControl?.(this.f.foes.indexOf(x))
    }
  }
  memorize(joined: boolean) {
    this.progress(joined)
  }
  fallen(i: number) {
    this.antinomy[i] = 0
    this.beforeGrant[i] = undefined
    this.progress(false)
  }
  avoidRival() {
    const s = brain(this.f.foe)
    return s?.active && calamity.has(s.id) ? s.watch : -1
  }
  private clearGrant(i: number, h?: Hooks) {
    if (!this.antinomy[i]) return
    this.antinomy[i] = 0
    const old = this.beforeGrant[i]
    this.beforeGrant[i] = undefined
    if (old != null && this.f.life.alive(i)) {
      const restore = h?.restoreEnergy ?? this.releaseEnergy
      restore?.(i, old)
      h?.note('二律背反', this.f.team[i].c.name + ' 未施放，恢复原有终结技进度')
    }
  }
  useUlt(i: number) {
    if (!this.antinomy[i]) return
    this.antinomy[i] = 0
    this.beforeGrant[i] = undefined
    const life = this.f.life
    const { damage, absorbed } = life.nonlethalHit(i, life.max[i] * 0.5)
    life.hooks.note?.(
      '二律背反',
      this.f.team[i].c.name +
        ' · 护盾吸收 ' +
        Math.round(absorbed) +
        ' · 消耗生命 ' +
        Math.round(damage),
    )
  }
  private fever = zeros()
  private speed = 0
  private riddle = 0
  private clocks = new Map<number, { at: number; label: string }>()
  private axeAt = -1
  private retaliated = new Map<number, Set<number>>()
  private lost = new Set<number>()
  private polluxArmGuardSpent = new Set<number>()
  private readonly polluxFloor: number
  readonly weekly: WeeklyField
  constructor(private f: EncounterState) {
    this.weekly = new WeeklyField(f)
    this.polluxFloor = asPolluxFloor(f.asId)
    if (this.polluxFloor) {
      this.syncPolluxWeaknesses()
      f.life.enablePolluxOverload()
    }
  }
  reset() {
    this.f.team.forEach((_, i) => this.clearGrant(i))
    this.releaseEnergy = undefined
    this.weekly.reset()
    this.actor = this.heroActive = this.dream = -1
    this.clocks.clear()
    this.axeAt = -1
    this.lost.clear()
    this.retaliated.clear()
    this.riddle = this.speed = this.instinct = 0
    for (const list of [
      this.tarnish,
      this.renew,
      this.speedBuff,
      this.sun,
      this.moon,
      this.endless,
      this.death,
      this.rot,
      this.eligible,
      this.antinomy,
      this.fever,
    ])
      list.fill(0)
  }
  private players() {
    const l = this.f.life
    return this.f.team.flatMap((_, i) => (l.alive(i) && !l.hooks.absent?.(i) ? [i] : []))
  }
  private find(id: string) {
    return this.f.foes.find((x) => x.hp > 0 && x.target.enemyId === id)
  }
  private hero(id: string) {
    return brain(this.find(id))
  }
  private linked(x: Unit) {
    return this.f.foes.findIndex((t) => t.hp > 0 && t.instance === x.owner)
  }
  private allies(x: Unit, id?: string) {
    return this.f.foes.flatMap((y, j) =>
      y.hp > 0 && y.owner === x.instance && (!id || y.target.enemyId === id) ? [j] : [],
    )
  }
  private syncPolluxWeaknesses() {
    const boss = this.find(dragon)
    if (!boss) return
    const arms = this.allies(boss)
      .map((j) => this.f.foes[j])
      .filter((x) => polluxArm(x.target.enemyId))
    for (const unit of [boss, ...arms]) {
      const base = unit === boss ? [] : unit.target.weaknesses
      const extra = arms.filter((arm) => arm !== unit && arm.gauge.broken)
      unit.gauge.replaceNatural([...base, ...extra.flatMap((arm) => arm.target.weaknesses)])
    }
  }
  private polluxWeaknessReduction(x: Unit) {
    return this.polluxFloor === 4 && (x.target.enemyId === dragon || polluxArm(x.target.enemyId))
      ? 20 - 5 * damageElements.filter((element) => x.gauge.weak(element)).length
      : 0
  }
  private king() {
    return this.hero('4014010') ?? this.hero('4014012')
  }
  private swarm() {
    return brain(this.f.foes.find((x) => x.hp > 0 && calamity.has(x.target.enemyId ?? '')))
  }
  private choose(s: ThirdBrain, items: number[], salt: number) {
    return items[Math.floor(s.random(salt) * items.length)] ?? -1
  }
  private partySelection(s: ThirdBrain, size: number, start?: number) {
    const list = this.players()
    const out: number[] = []
    if (start != null && list.includes(start)) {
      out.push(start)
      list.splice(list.indexOf(start), 1)
    }
    while (list.length && out.length < size)
      out.push(this.f.life.drawVictim(list, s.random(60 + out.length), true))
    return out
  }
  private decay(i: number, value: number, label: string, h: Hooks, soft = false) {
    if (!this.f.life.alive(i) || !(value > 0)) return
    if (h.decay) h.decay(i, value, label, soft)
    else if (soft) h.lose?.(i, value, label)
    else h.heroHit(i, value, label, true)
  }
  private polluxDecay(i: number, value: number, label: string, h: Hooks) {
    if (!this.f.life.alive(i)) return
    const actual = this.f.life.decay(i, value, false, 'unshared')
    h.note('衰亡', label + ' · ' + this.f.team[i].c.name + ' 扣除生命 ' + Math.round(actual))
  }
  private apply(
    i: number,
    h: Hooks,
    type: 'imprison' | 'entangle' | 'resDown',
    value: number,
    turns = 1,
  ) {
    const f = this.f,
      x = f.foe
    h.afflictions.apply(
      i,
      { type, chance: 100, turns, value },
      x.instance + '-' + type,
      x.instance * 100000 + x.action,
      x.target.rawDamage,
    )
  }
  glory(i: number) {
    return this.king()?.glory[i] ?? 0
  }
  rival(i: number) {
    const s = this.swarm()
    return !!s?.active && s.watch === i
  }
  canCrit(i: number) {
    return this.f.foe.target.enemyId !== bug || !this.swarm()?.active || this.rival(i)
  }
  bonus(i: number) {
    const duel = this.hero('4033020')
    return (
      this.weekly.bonus(i) +
      this.glory(i) * 30 +
      (this.speedBuff[i] ? 30 : 0) +
      (this.renew[i] ? 50 : 0) +
      (duel?.active && duel.watch === i ? duel.hit * 20 : 0) +
      this.riddle
    )
  }
  heroSpeed(i: number) {
    const duel = this.hero('4033020')
    return (this.speedBuff[i] ? 30 : 0) + (duel?.active && duel.watch === i ? 50 : 0)
  }
  taken(i: number) {
    const d = this.hero('4033020')
    return d?.active && d.watch === i && this.f.foe.target.enemyId !== '4033020' ? -50 : 0
  }
  heroStatus(i: number) {
    const a: string[] = []
    a.push(...this.weekly.rain.status(i))
    if (this.weekly.locked(i)) a.push('行动锁定')
    if (this.glory(i)) a.push('荣耀 ×' + this.glory(i))
    if (this.tarnish[i]) a.push('侵蚀 ' + Math.ceil(this.tarnish[i]))
    if (this.renew[i]) a.push('焕新')
    if (this.endless[i] && this.hero(dragon)) a.push('沉沦于长眠')
    if (this.death[i] && this.hero(dragon)) a.push('谒见死神')
    const overload = this.f.life.polluxStatus(i)
    if (overload) a.push(overload)
    if (this.rival(i)) a.push('天敌')
    if (this.rot[i]) a.push('罪血的腐蚀 ' + Math.ceil(this.rot[i]))
    if (this.sun[i]) a.push('艾格勒印记')
    if (this.moon[i]) a.push('欧洛尼斯印记')
    if (this.antinomy[i]) a.push('二律背反')
    if (this.conquest(i)) a.push('受征服')
    return a
  }
  status(j: number) {
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return []
    const a: string[] = []
    a.push(...this.weekly.status(j))
    if (armor[s.id]) a.push(s.titan ? '泰坦神躯 ×' + s.titan : '战甲 ×' + s.armor)
    if (s.id === fire) a.push('减伤 ×' + s.shadows, '灾难之力 ×' + s.stacks)
    if (s.id === dragon) a.push(s.active ? '死亡的芬芳' : '濒死梦泡', Math.round(s.gauge * 100) + '%')
    if (s.id === genius)
      a.push(
        (s.active ? '论证 ' : '演化 ') + s.stacks + '/' + (s.active ? 10 : 4),
        '化形 ×' + s.evolution,
      )
    if (s.id === vessel) a.push(s.enhanced ? '镣锁' : s.sacrifice === 'blast' ? '扩散共祭' : '群攻共祭')
    if ((s.id === '4032010' || s.id === '4032030') && s.enhanced) {
      a.push('「律法」的惩戒')
      if (s.shifted) a.push('风行')
    }
    if (s.id === '4012010' && s.bonus) a.push('潜能实现')
    if (s.id === fate && s.stacks) a.push('追打 ×' + s.stacks)
    if (s.id === slave && s.linked >= 0) a.push('受征服 · ' + this.f.team[s.linked].c.name)
    if (s.id === '4012050') a.push('谜题 · ' + ['普攻', '战技', '终结技'][s.stock])
    if (s.id === '4033020' && s.active) a.push('决斗 · 士气 ×' + s.stacks)
    if (s.id === '4063010' && s.charged) a.push('旋绕 ×' + s.stacks)
    if (s.id === '4033010') a.push('污垢 ×' + s.stacks)
    if (s.id === '4053020' && s.active) a.push('孵育狂潮 ×' + s.stacks)
    if (s.id === '4053020' && s.enhanced) a.push('海洪胎动')
    if (s.id === '4052020' && s.vulnerable) a.push('弱子')
    if ((s.id === '4053010' || s.id === '4052010') && s.risk) a.push('黑潮热 ' + Math.ceil(s.risk))
    if (s.id === '4032040' && s.active) a.push('潜伏')
    if (calamity.has(s.id) && s.active) a.push('基因复制', '死灭本能 ×' + s.stacks)
    return a
  }
  noDelay(j = this.f.index) {
    const x = this.f.foes[j],
      s = brain(x)
    return s?.id === dragon && s.shifted && phase(x) > 1
  }
  locked(j: number) {
    const x = this.f.foes[j],
      s = brain(x)
    return (
      this.weekly.noToughness(j) ||
      (!!this.polluxFloor && (s?.id === dragon || polluxArm(s?.id)) && !this.hero(dragon)?.enhanced) ||
      this.noDelay(j) ||
      (s?.id === '4053020' && s.enhanced && this.allies(x, '4052020').length > 0) ||
      (s?.id === '4014012' && !!brain(x.pool?.controller)?.active)
    )
  }
  defenseLoss(j: number) {
    const s = brain(this.f.foes[j])
    return s?.id === '4052020' && s.vulnerable ? 30 : 0
  }
  vulnerable(j: number) {
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return 0
    if (this.polluxFloor && (s.id === dragon || polluxArm(s.id))) {
      const bossBroken = !!this.find(dragon)?.gauge.broken
      return Math.max(0, -this.polluxWeaknessReduction(x)) + (polluxArm(s.id) && bossBroken ? 100 : 0)
    }
    if (s.id === genius) return Math.min(150, 50 * s.evolution)
    if (s.id === fate) return this.f.foes[j].gauge.broken ? 50 : 0
    if (s.id === '4032040') return s.active || s.vulnerable ? 50 : 0
    if (calamity.has(s.id)) return (s.vulnerable ? 50 : 0) + 10 * s.hit
    return 0
  }
  speedOf(j: number) {
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return 0
    const base = x.target.spd ?? this.f.cfg.enemySpd
    if (
      (s.id === '4033020' && s.active) ||
      (s.id === fate && s.stacks) ||
      (calamity.has(s.id) && s.active)
    )
      return base * 0.5
    if (s.id === dragon) return base * this.speed * 0.05
    if (s.id === bug && s.cooldown > 0) return 20
    return 0
  }
  receive(kind: Segment, n: number) {
    const x = this.f.foe,
      s = brain(x)
    if (!s || kind === 'chain') return n
    n = this.weekly.receive(x, n)
    if (s.titan) n *= 0.7
    else if (s.armor) n *= 1 - armor[s.id][1]
    const activeHit = kind === 'direct' || kind === 'follow' || kind === 'breakDamage'
    if (activeHit && s.id === slave && s.linked === this.actor) n *= 2.2
    if (s.id === fire) n *= 1 - 0.05 * s.shadows
    if (activeHit && s.id === '4033020' && s.active && this.actor !== s.watch) n *= 0.5
    if (s.id === fate && !x.gauge.broken) n *= 0.5
    if (s.id === '4053020' && s.active) n *= 1 - 0.1 * s.stacks
    if (s.id === dragon || polluxArm(s.id)) {
      const d = brain(x.pool?.controller) ?? s
      if (d.id === dragon) {
        if (this.polluxFloor) {
          const boss = this.find(dragon)
          const armGuard =
            polluxArm(s.id) &&
            boss &&
            !boss.gauge.broken &&
            !this.polluxArmGuardSpent.has(boss.instance)
              ? 0.5
              : 1
          n *= armGuard * (1 - Math.max(0, this.polluxWeaknessReduction(x)) / 100)
        }
        if (!d.enhanced) n *= 0.1
        if (!this.polluxFloor && activeHit && this.endless[this.actor])
          n *=
            1 - Math.max(0, 0.9 * (1 - (2 * this.f.life.hp[this.actor]) / this.f.life.max[this.actor]))
      }
    }
    if (calamity.has(s.id) && s.active) s.risk = Math.min(0.1, s.risk + (n / x.target.hp) * 0.1)
    return n
  }
  lose(i: number, n: number, kind: string) {
    if (n <= 0) return
    this.weekly.rain.lose(i, n)
    const x = this.find(dragon),
      s = brain(x)
    if (s && x && !s.active && !s.ready && !x.gauge.broken) {
      const total = this.f.life.max.reduce((a, b) => a + b, 0)
      const charge = this.polluxFloor
        ? (0.2 * n) / this.f.life.max[i]
        : n / Math.max(1, total * (phase(x) > 1 ? 0.45 : 0.6))
      s.gauge = Math.min(1, s.gauge + charge)
      if (s.gauge >= 1) x.gap = 0
    }
    if (kind === 'cost' && this.f.foes.some((t) => t.hp > 0 && tidal.has(t.target.enemyId ?? '')))
      this.infect(i, n)
  }
  heal(i: number, n: number) {
    if (n <= 0) return
    if (this.tarnish[i] > 0) {
      this.tarnish[i] = Math.max(0, this.tarnish[i] - n)
      if (!this.tarnish[i]) this.renew[i] = 1
    }
    if (this.f.life.hp[i] >= this.f.life.max[i] * 0.5) this.endless[i] = 0
    if (this.f.life.hp[i] >= this.f.life.max[i] - 1e-5) this.fever[i] = 0
  }
  private infect(i: number, n: number) {
    this.tarnish[i] = Math.max(0, Math.min(this.f.life.max[i] - this.f.life.hp[i], this.tarnish[i] + n))
  }
  private conquest(i: number) {
    const x = this.find('4014012') ?? this.find(spear)
    if (!x) return 0
    const slaveUnit = this.f.foes.find(
      (t) => t.hp > 0 && t.target.enemyId === slave && brain(t)?.linked === i,
    )
    return Math.min(
      95,
      (brain(x.pool?.controller)?.glory[i] ?? 0) +
        (slaveUnit ? (50 * slaveUnit.hp) / slaveUnit.target.hp : 0),
    )
  }
  private turnClock(x: Unit, av: number, label: string) {
    this.clocks.set(x.instance, { at: av, label })
  }
  get time() {
    let n = this.weekly.time
    for (const [id, t] of this.clocks) {
      if (!this.f.foes.some((x) => x.instance === id && x.hp > 0)) {
        this.clocks.delete(id)
        continue
      }
      n = Math.min(n, t.at)
    }
    return n
  }
  step(dt: number) {
    this.weekly.step(dt)
    for (const t of this.clocks.values()) t.at = Math.max(0, t.at - dt)
  }
  fire(h: Hooks) {
    if (this.weekly.time < 1e-6) return this.weekly.fire(h)
    for (const [id, t] of this.clocks) {
      if (t.at > 1e-6) continue
      this.clocks.delete(id)
      const j = this.f.foes.findIndex((x) => x.instance === id && x.hp > 0),
        x = this.f.foes[j],
        s = brain(x)
      if (!s) continue
      if (s.id === genius) {
        if (s.active) {
          s.stock++
          h.note(t.label, '无限递归 ×' + s.stock)
        } else for (let n = 0; n < 2; n++) h.bossSpawn?.('4012010', j)
        this.turnClock(x, s.active ? timing3.recursion : timing3.evolution, t.label)
      } else if (s.id === '4053020' && s.active) {
        for (let n = 0; n < s.stacks; n++) {
          const k = h.bossSpawn?.('4052020', j) ?? -1
          if (k >= 0) this.f.foes[k].barrier = 1
        }
        s.active = false
        s.stacks = 0
        s.enhanced = true
        x.gap = 0
        s.count = 0
      } else if (s.id === '4053010') {
        s.active = false
        s.count = 0
        s.risk = 0
        for (const k of this.allies(x, '4052010')) {
          const a = brain(this.f.foes[k])
          if (a) a.risk = 0
        }
      }
      return t.label
    }
    return '独立行动结束'
  }
  natural() {
    this.weekly.natural()
    const s = brain(this.f.foe)
    if (s?.id === dragon) s.shifted = false
    if (s && kings.has(s.id)) {
      s.glory.fill(0)
      if (s.titan) {
        s.empoweredStrike = true
        s.titan = 0
        s.armor = armor[s.id][0]
      }
    }
  }
  prepare(j: number) {
    this.weekly.prepare(this.f.foes[j])
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return
    if (s.id === bug) s.watch = this.swarm()?.watch ?? -1
    if (s.id === '4052020' && !s.active)
      s.watch =
        brain(this.f.foes.find((a) => a.hp > 0 && a.target.enemyId === '4052020' && brain(a)?.active))
          ?.watch ?? -1
    if (s.id === bird) s.watch = this.hero(fate)?.watch ?? -1
  }
  finish(j: number) {
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return
    if (armor[s.id] && !s.titan)
      s.armor = armor[s.id][0] + (s.id !== '4012040' && this.hero('4012040')?.active ? 2 : 0)
    if (kings.has(s.id) && !s.titan) s.glory.fill(0)
    if (s.id === bug && s.cooldown) s.cooldown--
    if (s.id === dragon && s.enhanced) this.speed++
    if (s.wind > 0 && !x.gauge.broken) {
      x.gap = 0
      s.wind--
    }
  }
  spawned(j: number) {
    this.weekly.spawned(this.f.foes[j])
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return
    const k = this.linked(x),
      owner = this.f.foes[k],
      p = brain(owner)
    if (this.polluxFloor && p?.id === dragon && polluxArm(s.id)) this.syncPolluxWeaknesses()
    if (armor[s.id] && s.id !== '4012040' && this.hero('4012040')?.active && x.owner >= 0) s.armor += 2
    if (!p) return
    if (s.id === vessel && p.id === fire) {
      const loss = Math.min(Math.max(0, owner.hp - 1), owner.hp * (p.charged ? 0.05 : 0.02))
      owner.hp -= loss
      s.base = loss
      s.sacrifice = p.sacrifice
      if (p.charged) {
        s.enhanced = true
        x.target.toughness = 40
        x.gauge = new Toughness(
          40,
          x.target.weaknesses,
          this.f.cfg.enemyLevel,
          x.target.hp,
          x.target.rank === 'normal',
        )
      }
    }
    if (p.id === genius) {
      if (!p.active && s.id === '4012010') this.progress(true)
      if (p.active && (s.id === '4032010' || s.id === '4032030')) {
        x.hp = x.target.hp * 0.6
        if (p.enhanced) {
          s.enhanced = true
          s.shifted = true
        }
      }
    }
    if (p.id === '4033030' && s.id === '4032050' && x.profileBoss)
      x.profileBoss = { ...x.profileBoss, idle: true }
  }
  interrupt() {
    const f = this.f,
      x = f.foe,
      s = brain(x)
    if (!s) return
    if (this.polluxFloor && polluxArm(s.id) && x.gauge.broken) this.syncPolluxWeaknesses()
    if (x.gauge.broken && (s.id === '4032010' || s.id === '4032030')) s.shifted = false
    if (s.id === '4032040' && s.active && x.gauge.broken) x.gap = shift(x.gap, -50)
    if (s.id === '4053020' && x.gauge.broken && s.active) {
      s.stock = s.stacks
      s.ready = true
    }
  }
  recover() {
    this.weekly.recover(this.f.foe)
    const s = brain(this.f.foe)
    if (!s) return
    if (this.polluxFloor && s.id === dragon) {
      const boss = this.f.foe
      this.polluxArmGuardSpent.add(boss.instance)
      for (const j of this.allies(boss))
        if (polluxArm(this.f.foes[j].target.enemyId)) this.f.foes[j].gauge.clearControlAndBreak()
    }
    if (this.polluxFloor && (s.id === dragon || polluxArm(s.id))) this.syncPolluxWeaknesses()
    s.didBreak = false
    if (calamity.has(s.id)) s.vulnerable = false
    if (s.id === '4032040') s.vulnerable = false
  }
  heroTurn(i: number, h: Hooks) {
    this.heroActive = i
    this.eligible[i] = this.antinomy[i]
    this.weekly.heroTurn(i, h)
    if (this.polluxFloor) this.f.life.polluxStartTurn(i)
    if (this.rot[i] > 0) {
      this.decay(i, this.rot[i], '罪血的腐蚀', h)
      this.rot[i] = 0
    }
    if (this.death[i] && this.hero(dragon)) {
      if (this.polluxFloor) {
        const boss = this.find(dragon)!
        if (this.f.life.alive(i)) {
          const dot = this.f.life.dot(
            i,
            boss.target.rawDamage * 0.8 * (1 + this.f.life.fraction(i)),
            this.f.cfg.enemyLevel,
          )
          h.note('谒见死神', this.f.team[i].c.name + ' · 持续伤害 ' + Math.round(dot.damage))
        }
      } else this.decay(i, this.f.life.hp[i] * 0.05, '谒见死神', h, true)
    }
    if (this.fever[i]) h.heroHit(i, this.fever[i] * 0.5, '黑潮热病')
    this.retaliated.clear()
  }
  heroEnd(i: number, h: Hooks) {
    this.weekly.rain.leave(i)
    if (this.speedBuff[i]) this.speedBuff[i]--
    if (this.eligible[i] === this.antinomy[i]) this.clearGrant(i, h)
    this.heroActive = -1
    this.releaseDream(h)
  }
  private releaseDream(h: Hooks) {
    if (this.dream < 0) return
    const j = this.f.foes.findIndex((t) => t.instance === this.dream && t.hp > 0)
    this.dream = -1
    if (j < 0) return
    const d = this.f.foes[j],
      s = brain(d)!
    s.active = s.charged = false
    s.ready = true
    if (this.polluxFloor) {
      d.gauge.value = 0
      for (const k of this.allies(d))
        if (polluxArm(this.f.foes[k].target.enemyId)) this.f.foes[k].gauge.value = 0
      this.syncPolluxWeaknesses()
      h.collateral(j, d.target.hp * 0.15, '濒死梦泡清空 · 弱点击破', true)
      return
    }
    for (const k of this.players()) {
      const actual = this.f.life.restore(k, this.f.life.max[k], k, false)
      this.heal(k, actual)
    }
    h.collateral(j, d.target.hp * 0.12, '濒死梦泡清空')
  }
  command(i: number, action: Action, targets: number[], h: Hooks, rows?: Damage2[]) {
    this.weekly.command(action, targets, h)
    const f = this.f
    const king = this.king()
    if (king && king.glory[i] && (action === 'skill' || action === 'ult')) king.glory[i] = 2
    if (action === 'ult') {
      this.moon[i] = 0
      this.useUlt(i)
    }
    const r = this.hero('4012050')
    if (r && action === riddles[r.stock] && f.life.alive(i)) {
      const j = f.foes.indexOf(this.find('4012050')!)
      r.stock = (r.stock + 1 + Math.floor(r.random(33 + r.hit++) * 2)) % 3
      h.collateral(j, f.foes[j].target.hp * 0.35, '阐释循环往复 · 谜题命中')
    }
    if (targets.length) {
      this.renew[i] = 0
      if (this.tarnish[i] && f.life.alive(i))
        f.life.restore(i, this.tarnish[i] * Math.min(1, 0.2 * targets.length), i, false)
    }
    const d = this.find(dragon),
      s = brain(d)
    if (this.polluxFloor && d && s && !s.active && !d.gauge.broken && f.life.alive(i)) {
      for (const j of new Set(targets)) {
        if (!polluxArm(f.foes[j]?.target.enemyId) || f.foes[j].gauge.broken) continue
        this.polluxDecay(i, 600, '腐败反噬', h)
      }
    }
    if (d && s?.active) {
      const current =
        rows?.reduce(
          (a, v) =>
            a + (f.foes[v.index]?.pool === d.pool ? v.damage + (v.bonus ?? 0) + (v.instant ?? 0) : 0),
          0,
        ) ?? 0
      const amount = Math.min(
        s.gauge,
        current / Math.max(1, d.target.hp * (this.polluxFloor ? 0.3 : 0.65)),
      )
      if (amount > 0) {
        s.gauge = Math.max(0, s.gauge - amount)
        for (const k of this.players()) {
          const restored = f.life.restore(
            k,
            amount * (this.polluxFloor ? 0.3 : 0.5) * f.life.max[k],
            k,
            false,
          )
          this.heal(k, restored)
        }
        if (!s.gauge) {
          this.dream = d.instance
          if (this.heroActive < 0) this.releaseDream(h)
        }
      }
    }
    for (const j of new Set(targets)) {
      const x = f.foes[j],
        a = brain(x)
      if (!a || x.hp <= 0) continue
      if (a.id === '4033020' && a.active && a.watch === i) {
        a.hit++
        a.gauge += (rows?.find((v) => v.index === j)?.damage ?? 0) / x.target.hp
        if (a.gauge >= 0.3 || x.gauge.broken) {
          a.active = false
          a.count = 0
          a.watch = -1
          x.gap = shift(x.gap, -50)
        }
      }
      if (turns[a.id] && action !== 'follow') {
        const feast = this.hero('4053010')?.active
        const lim = feast ? Math.max(1, turns[a.id] - 1) : turns[a.id]
        if (++a.hit >= lim) {
          a.hit = 0
          x.gap = 0
          if (a.id === '4053020' && a.active && !x.gauge.broken && a.stacks > 0) this.hatchWeak(j, h)
        }
        if (feast && (a.id === '4053010' || a.id === '4052010')) {
          const amount = rows?.find((r) => r.index === j)?.damage ?? 0
          a.risk += amount * 0.7
        }
      }
      if (a.id === '4063010' && a.charged && a.stacks > 0 && !x.gauge.broken) {
        const set = this.retaliated.get(x.instance) ?? new Set<number>()
        if (!set.has(i)) {
          this.retaliated.set(x.instance, set)
          set.add(i)
          if (--a.stacks === 0) a.charged = false
          f.boss.queue(j, all('扭矩反打', '虚数', 1.5, 10))
        }
      }
    }
  }
  private hatchWeak(j: number, h: Hooks) {
    const x = this.f.foes[j],
      s = brain(x)!
    for (let n = 0; n < 2 && s.stacks > 0; n++) {
      const k = h.bossSpawn?.('4052020', j) ?? -1
      if (k < 0) break
      s.stacks--
      const child = this.f.foes[k]
      child.hp *= 0.5
      brain(child)!.vulnerable = true
    }
    const clock = this.clocks.get(x.instance)
    if (clock) clock.at += 10
    h.collateral(j, x.target.hp * 0.05, '孵育狂潮 · 提前孵化')
  }
  private transform(m: BossMove, s: ThirdBrain, targets: number[]) {
    const list = targets.filter((k) => this.f.life.alive(k))
    if (!list.length) {
      m.kind = 'prepare'
      m.mult = 0
      return
    }
    m.divided = list
    if (m.kind !== 'bounce') m.mult *= list.length
  }
  private releaseCrowd(x: Unit, s: ThirdBrain, h: Hooks) {
    const f = this.f
    for (const j of this.allies(x, slave)) {
      const a = f.foes[j],
        c = brain(a)!
      if (c.linked >= 0) s.glory[c.linked] += (a.hp / a.target.hp) * 15
      f.withdraw(j)
    }
    h.afflictions.conquest = (i) => this.conquest(i)
  }
  before(m: BossMove, target: number, h: Hooks) {
    this.weekly.before(m, target, h)
    const f = this.f,
      x = f.foe,
      s = brain(x)
    if (!s) return
    if ((s.id === '4053010' || s.id === '4052010') && s.risk > 0 && s.cooldown !== x.turns) {
      s.cooldown = x.turns
      h.collateral(f.index, s.risk * 0.5, '黑潮热')
      if (x.hp <= 0) return
    }
    const name = m.name,
      players = this.players(),
      size = Math.max(
        1,
        m.route3 === 'split'
          ? (f.life.hooks.sprites?.lineup(players).length ?? players.length)
          : players.length,
      )
    if (this.polluxFloor) {
      if (name === '沦殁者攫手挽留') m.mult = 4
      if (name === '长眠者厚土安葬') m.mult = 12
      if (name === '生者不应逃离') m.mult = 3
      if (name === '死者不应躲避') {
        m.mult = 3
        m.adjacent = 0.5
      }
    }
    switch (m.route3) {
      case 'split':
        m.mult /= size
        if (m.effect) m.effect.value /= size
        break
      case 'left':
      case 'right': {
        // 先锋按战场位置横扫三名目标，召出的忆灵也占一个位置。
        const lineup = s.id === '4013010' ? (f.life.hooks.sprites?.lineup(players) ?? players) : players
        const group = m.route3 === 'left' ? lineup.slice(0, 3) : lineup.slice(-3)
        if (s.id === '4013010') {
          m.sweep = group
        } else this.transform(m, s, group)
        break
      }
      case 'pair':
        this.transform(m, s, s.marked.length ? s.marked : this.partySelection(s, 2))
        break
      case 'two':
        this.transform(m, s, this.partySelection(s, 2))
        break
      case 'volley': {
        const seq = players.reverse().slice(0, m.hits)
        while (seq.length < (m.hits ?? 0) && players.length)
          seq.push(this.f.life.drawVictim(players, s.random(10 + seq.length)))
        this.transform(m, s, seq)
        break
      }
    }
    if (!this.polluxFloor && (s.id === dragon || polluxArm(s.id))) {
      const selected =
        m.kind === 'all'
          ? players
          : m.kind === 'blast'
            ? players.filter((i) => Math.abs(target - i) <= 1)
            : m.kind === 'single'
              ? [target]
              : []
      const percent =
        name === '沦殁者攫手挽留'
          ? 0.15
          : name === '长眠者厚土安葬'
            ? 0.1
            : name === '死者不应躲避'
              ? 0.05
              : 0
      if (percent) {
        const ordinary: number[] = []
        for (const k of selected) {
          if (f.life.hp[k] / f.life.max[k] < 0.5) {
            ordinary.push(k)
            continue
          }
          this.death[k] = 1
          this.decay(k, f.life.max[k] * percent, name, h)
          if (f.life.alive(k)) h.energy?.(k, m.energy ?? 5)
        }
        if (ordinary.length !== selected.length) this.transform(m, s, ordinary)
      }
    }
    if (s.id === '4013010' && name === '在滔滔血海中沉溺')
      for (const j of this.allies(x, '4012010')) {
        m.mult += 4 / size
        f.withdraw(j)
      }
    if (name === '两倍上弦月') s.marked = this.partySelection(s, 2, target)
    if (name === '死斗绝命' || name === '罪血眈视' || name === '向蜃楼冲锋') {
      s.watch = target
      s.active = true
      s.hit = s.stacks = s.gauge = 0
      if (s.id === fate) s.stacks = 3
    }
    if (s.id === '4033020') m.mult *= 1 + s.stacks * 0.2
    if (name === '指名祸首')
      s.watch = players.reduce(
        (a, b) => (f.life.hp[b] + f.life.shield[b] > f.life.hp[a] + f.life.shield[a] ? b : a),
        target,
      )
    if (name === '罪血枭首' && s.watch >= 0 && f.life.alive(s.watch))
      m.primaryHit = { slot: s.watch, mult: 14 }
    if (name === '阴谋的躁动') s.active = false
    if (name === '原始饥饿') for (const j of this.allies(x, bug)) brain(f.foes[j])!.cooldown = 2
    if (name === '受征伐者皆见灾殃') {
      this.releaseCrowd(x, s, h)
      m.summon = players.map(() => slave)
      s.active = false
    }
    if (name === '畏怖溃军皆成铠仗') {
      s.active = true
      this.releaseCrowd(x, s, h)
    }
    if (s.id === fire && m.summon?.includes(vessel))
      s.sacrifice = m.kind === 'blast' ? 'blast' : m.kind === 'all' ? 'all' : undefined
    if (name === '幽冥的悼念' || name === '莫因舍弃而哭泣') {
      const group = this.allies(x, vessel).filter(
        (j) => name === '莫因舍弃而哭泣' || brain(f.foes[j])?.sacrifice === m.kind,
      )
      for (const j of group) {
        const v = f.foes[j]
        x.hp = Math.min(x.target.hp, x.hp + (brain(v)?.base ?? 0))
        if (name === '幽冥的悼念') {
          m.mult += 0.5
          s.stacks++
        }
        f.withdraw(j)
      }
    }
    if (name === '却是必要的苦难' || name === '莫因舍弃而哭泣') {
      // 前者先按存量追加小段再收尾，后者主段在先。回能按一招计。
      const weights = Array<number>(s.stacks).fill(name === '却是必要的苦难' ? 1 : 1.6)
      if (name === '却是必要的苦难') weights.push(m.mult)
      else weights.unshift(m.mult)
      m.weights = weights
      m.hits = weights.length
      m.mult = weights.reduce((a, b) => a + b, 0)
      s.stacks = 0
    }
    if (name === '吞浊纳污') {
      for (const i of players)
        if (this.tarnish[i]) {
          this.tarnish[i] = 0
          s.stacks++
        }
    }
    if (s.id === '3024032' && m.kind !== 'prepare') m.mult *= 1 + this.instinct * 0.03
    if (name === '分裂，腐化，吞吃') {
      s.active = true
      s.stacks = 1
      if (s.id === '3024032') this.instinct++
      s.watch = players.reduce((a, b) => (f.team[b].atk > f.team[a].atk ? b : a), target)
    }
    if (name === '潜能实现猜想') {
      const j = this.choose(s, this.allies(x), 5)
      if (j >= 0) {
        m.allyTarget = j
        m.allyAdvance = 100
        const a = f.foes[j]
        brain(a)!.bonus = 30
      }
    }
    if (s.id === '4012010' && s.bonus) {
      m.mult *= 1 + s.bonus / 100
      m.healPct = 50
    }
    if (name === '罪血嚼齿' || name === '罪血锯刑')
      s.ready = f.life.shield[target] > 0 || f.life.collectiveShield > 0
    if (name === '罪血涡旋') s.stacks = 0
    if (s.id === genius && name === '秘所思公理') {
      s.enhanced = false
      for (const j of this.allies(x)) f.withdraw(j)
    }
    if (name === 'SET论证方法=黑潮' && !m.note) {
      for (const j of this.allies(x)) f.withdraw(j)
      m.summon = ['4032010', '4032030', '4032010', '4032030']
      x.gap = 0
      h.clearControl?.(f.index)
    }
  }
  private mark(i: number, s: ThirdBrain, h: Hooks, solar: boolean) {
    const f = this.f
    if (solar) this.sun[i]++
    else this.moon[i]++
    if (this.sun[i] + this.moon[i] < 2) return
    const mixed = this.sun[i] && this.moon[i]
    if (mixed) this.decay(i, f.life.max[i] * 0.25, '日月印记', h)
    if (this.sun[i]) {
      h.energy?.(i, -40)
      if (!mixed) h.heroHit(i, f.foe.target.rawDamage * 1.5, '艾格勒印记')
    }
    if (this.moon[i]) this.apply(i, h, 'entangle', 1)
    this.sun[i] = this.moon[i] = 0
  }
  private exhaust(x: Unit, s: ThirdBrain, h: Hooks) {
    const f = this.f
    if (s.didBreak || !x.gauge.broken || x.hp <= 0) return
    s.didBreak = true
    s.stacks = 0
    s.watch = -1
    h.collateral(f.foes.indexOf(x), x.target.hp * 0.2, '决狱从速 · 击破')
  }
  after(m: BossMove, target: number, h: Hooks, frame?: Partial<Frame>) {
    this.weekly.after(m, target, h, frame)
    const f = this.f,
      j = f.index,
      x = f.foe,
      s = brain(x)
    if (!s || x.hp <= 0) return
    const name = m.name,
      players = this.players()
    if (name === '礼赞尼卡多利' && !s.active) {
      s.active = true
      for (const other of f.foes) {
        const t = brain(other)
        if (t && t.id !== '4012040' && armor[t.id] && !t.titan) t.armor += 2
      }
    }
    if (name === '复诵谜面的双关语') s.stock = Math.floor(s.random(35) * 3)
    if (name === '不磨不灭的灾厄') {
      s.armor = 0
      s.titan = 12
      s.glory.fill(1)
    } else if (kings.has(s.id) && s.titan) {
      s.titan = 0
      s.armor = 7
    }
    if (name === '受征伐者皆见灾殃') {
      const adds = this.allies(x, slave)
      adds.forEach((k, r) => {
        const i = players[r]
        if (i == null) return
        brain(f.foes[k])!.linked = i
        h.lose?.(i, Math.max(0, f.life.hp[i] - f.life.max[i] * (1 - this.conquest(i) / 100)), name)
      })
    }
    if (name === '天谴降，皆奠纷争昂藏') {
      for (const i of players) {
        h.heroHit(i, f.life.max[i] * 0.9, name, true)
        if (f.life.alive(i)) {
          h.energy?.(i, 10)
          if (s.glory[i]) this.apply(i, h, 'imprison', 30)
        }
      }
      s.active = false
    }
    if (name === '濒死之梦，浓烟似墨') {
      this.endless.fill(0)
      this.death.fill(0)
      this.speed = 0
      this.polluxArmGuardSpent.delete(x.instance)
      if (this.polluxFloor) this.syncPolluxWeaknesses()
    }
    if (name === '辞世者临别哀悼') {
      for (const i of this.partySelection(s, 3)) {
        this.death[i] = 1
        if (this.polluxFloor) this.polluxDecay(i, f.life.max[i] * 0.3, name, h)
        else this.decay(i, f.life.max[i] * 0.3, name, h)
        if (f.life.alive(i)) h.energy?.(i, 5)
      }
    }
    if (name === '苦涩送来迟到的死讯') {
      const arms = this.allies(x)
      const affected = this.polluxFloor
        ? arms.filter((j) => f.foes[j].gauge.broken)
        : [this.choose(s, arms, 17)]
      for (const j of affected)
        if (j >= 0) {
          const arm = f.foes[j]
          brain(arm)!.stacks = 3
          arm.gap = 0
          if (this.polluxFloor) arm.gauge.clearControlAndBreak()
        }
      if (this.polluxFloor) this.syncPolluxWeaknesses()
    }
    if (name === '于痛苦的芬芳中死去') {
      s.shifted = !this.polluxFloor && phase(x) > 1
      if (!this.speed) this.speed = 1
      for (const i of players) {
        this.death[i] = this.endless[i] = 1
        if (this.polluxFloor) this.polluxDecay(i, f.life.max[i] * 1.2, name, h)
        else this.decay(i, f.life.max[i], name, h, true)
        h.energy?.(i, 5)
      }
      for (const k of this.allies(x)) f.foes[k].gap = shift(f.foes[k].gap, -100)
    }
    if (name === '死亡想要更多的死亡') {
      for (const i of players) {
        if (this.polluxFloor && f.life.polluxFatal(i)) continue
        if (this.polluxFloor) this.polluxDecay(i, f.life.max[i] * 0.8, name, h)
        else this.decay(i, f.life.max[i] * (0.3 + (this.endless[i] ? 0.15 : 0)), name, h)
        if (f.life.alive(i)) {
          h.energy?.(i, 5)
          if (!this.polluxFloor && this.endless[i]) {
            h.delay?.(i, timing3.sleepDelay)
            this.apply(i, h, 'entangle', 1)
          }
        }
      }
    }
    const own = f.foes[this.linked(x)]
    if (own?.target.enemyId === genius && brain(own)?.active && s.enhanced && m.kind !== 'prepare') {
      h.collateral(j, Math.max(0, Math.min(x.hp - 1, x.target.hp * 0.2)), '「律法」的惩戒')
      if (s.shifted && !m.note && x.hp > 0 && !x.gauge.broken)
        f.boss.queue(j, { ...m, note: '风行 · 额外行动' })
    }
    if (name === '潜伏') s.active = true
    if (name === '相混的道途' && phase(x) > 1) x.gap = shift(x.gap, -50)
    if (name === '沉默的悲叹' && !m.note) {
      s.stacks = 8
      x.gap = shift(x.gap, -150)
    }
    if (name === '聆听海的礼赠') {
      s.active = true
      this.turnClock(x, 100, '在毁灭中狂欢结束')
    }
    if (name === '风雨雷的妊娠') {
      s.active = true
      s.stacks = 4
      s.ready = false
      s.hit = 0
      this.turnClock(x, 100, '孵化')
      x.gap = Math.max(x.gap, (x.target.spd ?? f.cfg.enemySpd) * 100)
    }
    if (name === '分裂，腐化，吞吃') {
      h.advance(s.watch, 100)
      h.pullCompanion?.(s.watch)
    }
    if (name === '荒潮到临，蝗灾示死') {
      const healed = Math.min(x.target.hp - x.hp, x.target.hp * s.risk)
      if (frame) frame.enemyHeal = healed
      x.hp += healed
      s.risk = 0
    }
    if (name === '破心灭道') {
      s.active = false
      s.watch = -1
    }
    if (s.id === '4033020' && s.active && m.kind !== 'prepare') s.stacks++
    if (s.id === '4033030' && m.kind !== 'prepare')
      for (const k of this.allies(x, '4032050')) {
        const a = f.foes[k]
        if (a.gauge.broken || ['冻结', '纠缠', '禁锢'].some((effect) => a.gauge.has(effect))) {
          a.gauge.clearControlAndBreak()
          h.clearControl?.(k)
        } else f.boss.queue(k, all('恶潮飞矢', '物理', 2.5, 10))
      }
    if (name === '如流星闪耀' || name === '「斗争即正义」') {
      const k = this.choose(
        s,
        f.livingEnemies().filter((i) => i !== j && !!brain(f.foes[i]) && !f.foes[i].profileBoss?.idle),
        25,
      )
      if (k >= 0) {
        const a = f.foes[k]
        if (name === '如流星闪耀') brain(a)!.wind = 1
        else {
          a.selfSpeed = 30
          a.selfAtk = 30
          a.atkTimer.set(2)
          a.spdTimer.set(2)
        }
      }
    }
    if (s.id === bird && s.active && name === '罪血啄食' && !m.note)
      for (const k of f.livingEnemies()) {
        const a = f.foes[k],
          t = brain(a)
        if (k !== j && t?.id === bird && t.active && !a.gauge.broken)
          f.boss.queue(k, one('罪血啄食', '虚数', 2.8, 10, { target, note: '罪血共鸣' }))
      }
    if (name === '罪血共鸣')
      for (const a of f.foes) if (a.target.enemyId === bird && a.hp > 0) brain(a)!.active = true
    if (name === '威慑警戒') {
      s.stacks = 5
      x.gap = shift(x.gap, -50)
    }
    if (name === '罪血嚼齿' || name === '罪血锯刑') {
      s.stacks = Math.max(0, s.stacks - 1)
      if (!x.gauge.broken && s.ready) x.gauge.value = Math.max(1, x.gauge.value - 60)
    }
    if (name === '决狱从速') {
      x.gauge.extraDelay = 200
      x.gauge.setLayers(4, () => {})
    }
    if (name === '秘所思公理') {
      s.stock = 0
      this.turnClock(x, timing3.evolution, '神话生命演化系统')
    }
    if (name === 'SET论证方法=黑潮' && !m.note) this.turnClock(x, timing3.recursion, 'CALL_毁灭论证法')
    if (name === 'DEFRAG生命优化') {
      s.enhanced = true
      for (const k of this.allies(x)) {
        const minion = brain(f.foes[k])!
        minion.enhanced = true
        minion.shifted = true
      }
    }
    if (name === '求解：第一因之果')
      for (const i of this.partySelection(s, s.stock)) this.apply(i, h, 'entangle', 1)
    if (s.id === bug && m.kind !== 'prepare') {
      const owner = f.foes[this.linked(x)],
        b = brain(owner)
      if (b?.active && b.stacks < b.cap) {
        if (b.id === '3024032') this.instinct++
        if (++b.stacks === b.cap) owner.gap = 0
      }
    }
    for (const { target: i, damage } of frame?.victims ?? []) {
      if (!f.life.alive(i)) continue
      if (erosion.has(name) && !(name === '幽冥的悼念' && m.kind === 'blast'))
        this.infect(i, damage * (s.id === fire ? (phase(x) > 1 ? 0.8 : 0.6) : 0.5))
      if (name === '热寂颂歌' && this.tarnish[i]) {
        const value = this.tarnish[i]
        this.tarnish[i] = 0
        this.decay(i, value, name, h)
      }
      if (name === '浑流奔涌') {
        const amount = f.life.max[i] * 0.2
        h.lose?.(i, amount, name)
        this.infect(i, amount)
      }
      if (name === '送出哀泣的飞矢' && (m.divided?.filter((t) => t === i).length ?? 0) > 1)
        h.heroHit(i, x.target.rawDamage * 2, '送出哀泣的飞矢 · 重复命中')
      if (name === '罪血枭首' && i === s.watch) this.rot[i] += damage * 0.5
      if (name === '蜜酿泼洒如星') this.apply(i, h, 'resDown', 15, 2)
      if (['降示黎明', '赞美艾格勒', '六倍满月', '三倍下弦月'].includes(name))
        this.mark(i, s, h, s.id === '4023010')
      if (
        (name === '智识的二律背反' && target === i) ||
        (name === '创生&&毁灭' && m.divided?.includes(i))
      ) {
        h.afflictions.releaseControls(i)
        h.advance(i, timing3.antinomyAdvance)
        if (!this.antinomy[i]) this.beforeGrant[i] = h.readEnergy?.(i)
        this.releaseEnergy = h.restoreEnergy
        this.antinomy[i]++
        if (h.readyUlt) h.readyUlt(i)
        else h.energy?.(i, f.team[i].cap)
      }
      if (s.id === dragon || polluxArm(s.id)) {
        this.death[i] = 1
        if (this.polluxFloor && this.hero(dragon)?.active) {
          const ratio =
            name === '沦殁者攫手挽留' || name === '长眠者厚土安葬'
              ? 0.15
              : name === '死者不应躲避'
                ? 0.08
                : 0
          if (ratio) this.polluxDecay(i, f.life.max[i] * ratio, name, h)
        }
      }
      if ((s.id === '4053010' || s.id === '4052010') && this.hero('4053010')?.active)
        this.fever[i] += damage * 0.7
    }
  }
  struck(i: number, h: Hooks) {
    this.weekly.struck(this.f.foe, h)
    const f = this.f,
      x = f.foe,
      s = brain(x),
      j = f.index
    if (!s || x.hp <= 0) return
    const info = armor[s.id]
    if (info) {
      if (s.titan > 0) {
        s.titan = Math.max(0, s.titan - (s.glory[i] || 1))
        if (!s.titan) {
          x.gap = shift(x.gap, -30)
          for (const p of this.players()) h.energy?.(p, f.team[p].cap * 0.15)
          h.collateral(j, x.target.hp * 0.1, '泰坦神躯破坏')
        }
      } else if (s.armor > 0) {
        if (--s.armor === 0) {
          if (s.id === '4012040') this.silence(s)
          x.gap = shift(x.gap, -info[2] * 100)
          if (i >= 0 && i < f.team.length) h.energy?.(i, f.team[i].cap * info[5])
          h.collateral(j, x.target.hp * info[3], '战甲破坏')
        }
      } else h.collateral(j, x.target.hp * info[4], '城邦守护者 · 破甲附伤')
    }
    if (s.id === fate) this.exhaust(x, s, h)
    if (s.id === '4053020' && s.ready) {
      s.ready = false
      s.active = true
      s.stacks = s.stock
      this.hatchWeak(j, h)
    }
  }
  private silence(s: ThirdBrain) {
    if (!s.active) return
    s.active = false
    for (const other of this.f.foes) {
      const t = brain(other)
      if (t && t.id !== '4012040' && armor[t.id]) t.armor = Math.min(t.armor, armor[t.id][0])
    }
  }
  defeated(j: number, h: Hooks, killer?: number) {
    this.weekly.defeated(this.f.foes[j], h)
    const f = this.f,
      x = f.foes[j],
      s = brain(x),
      k = this.linked(x),
      owner = f.foes[k],
      b = brain(owner)
    if (this.lost.has(x.instance)) return
    this.lost.add(x.instance)
    if (this.sun.some(Boolean)) {
      const p = killer != null && this.sun[killer] ? killer : this.sun.findIndex(Boolean)
      if (p >= 0) this.sun[p] = 0
    }
    if (s?.id === '4012040') this.silence(s)
    if (s?.id === '4012020' && killer != null && killer >= 0) this.speedBuff[killer] = 2
    if (s?.id === '4012050') this.riddle = 20
    if (s?.id === '4014012' && x.pool) f.boss.dismiss(x.pool.controller.instance)
    if (s?.id === slave && x.owner >= 0) {
      const p = f.foes.findIndex((t) => t.pool?.controller.instance === x.owner && t.hp > 0)
      if (p >= 0) h.collateral(p, f.foes[p].target.hp * 0.135, '独负此世全部的残伤')
    }
    if (s?.id === vessel && b?.id === fire) {
      b.shadows = Math.max(0, b.shadows - 1)
      const refresh = s.enhanced && b.charged && b.stacks > 0
      if (refresh) b.stacks--
      if (!s.enhanced) h.collateral(k, owner.target.hp * 0.05, '分离的哀痛')
      if (refresh && owner.hp > 0)
        f.boss.queue(k, prep('沉默的悲叹', { summon: [vessel], note: '残破容器补位' }))
    }
    if (s?.id === '4032050' && b?.id === '4033030') h.collateral(k, owner.target.hp * 0.12, '永夜颁示')
    if (s?.id === bird && b?.id === fate && !owner.gauge.broken) {
      owner.gauge.value = Math.max(0, owner.gauge.value - 60)
      if (owner.gauge.broken) {
        owner.gap = shift(owner.gap, -225)
        this.exhaust(owner, b, h)
      }
    }
    if (s?.id === bug && b && calamity.has(b.id)) {
      b.hit = Math.min(10, b.hit + 1)
      if (!this.allies(owner, bug).length) {
        b.active = false
        b.stacks = 0
        b.risk = 0
        b.vulnerable = true
        b.watch = -1
        owner.gap = shift(owner.gap, -200)
        owner.gauge.value = 0
      }
      for (const l of f.livingEnemies()) h.collateral(l, x.target.hp * 0.15, '蛰亡语')
    }
    if (s?.id === '4052020' || s?.id === '4052010') {
      if (b?.id === '4053020' && !this.allies(owner, '4052020').length) b.enhanced = false
      const targets = s.id === '4052020' ? [j - 1, j + 1] : f.livingEnemies()
      for (const p of targets)
        if (f.foes[p]?.hp > 0)
          h.collateral(p, x.target.hp * (s.id === '4052020' ? 0.2 : 0.15), '冥河余波')
    }
    if (s?.id === genius) f.team.forEach((_, i) => this.clearGrant(i, h))
    else if (b?.id === genius && b.active && (s?.id === '4032010' || s?.id === '4032030')) {
      this.progress(false, h)
      if (b.stacks < 10) f.boss.queue(k, prep('SET论证方法=黑潮', { summon: [s.id], note: '黑潮补位' }))
    }
    if (this.axeAt !== h.av) {
      const p = f.foes.findIndex((t) => t.hp > 0 && t.target.enemyId === '4032030' && !t.gauge.broken)
      if (p >= 0) {
        this.axeAt = h.av
        f.boss.queue(p, all('仇心忿火', '火', 14, 10, { route3: 'split' }))
      }
    }
  }
}
