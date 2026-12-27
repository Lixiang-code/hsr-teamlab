import { BossBrain, type BossMove } from './bossActions'
import type { Hooks } from './bossField'
import { Toughness } from './break'
import { asHistoricalIce, asIceToughness, asSilverKnightFloor } from './challengeAS'
import type { EncounterState } from './encounter'
import { shift } from './math'

type Foe = EncounterState['foes'][number]
const ice = '1005010'
const gepard = '1004020'
const silver = '3024010'
const rose = '3021020'
const spear = '3021030'
const shield = '3021040'
const statueDelay: Record<string, number[]> = {
  [spear]: [0.25, 0.5, 0.7, 0.75],
  [shield]: [0.5, 0.7, 0.75, 1],
  [rose]: [0.75, 1, 1.25, 1.25],
}
const icePiece = new Set(['1002013', '1002014', '1002060', '1002061', '1002062', '1002063'])
const elements = ['物理', '火', '冰', '雷', '风', '量子', '虚数']

export class ShadowField {
  private readonly frozen: boolean
  private readonly knight: number
  private readonly taunts = new Map<number, number>()
  private soul = 0
  private ward?: { value: number }
  private wardOwner?: Foe
  private readonly marked = new Map<number, number>()
  private readonly placed = new Set<number>()

  constructor(private readonly f: EncounterState) {
    this.frozen = asHistoricalIce(f.asId)
    this.knight = asSilverKnightFloor(f.asId)
    this.f.foes.forEach((_, j) => this.setup(j, true))
  }

  private adds(unit: Foe, id?: string) {
    return this.f.foes.filter(
      (x) => x.hp > 0 && x.owner === unit.instance && (!id || x.target.enemyId === id),
    )
  }

  setup(j: number, opening = false) {
    const x = this.f.foes[j],
      id = x.target.enemyId
    if (
      x.brain instanceof BossBrain &&
      ((this.frozen && [ice, gepard].includes(id ?? '')) || (this.knight && id === silver))
    )
      x.brain.apocalyptic = true
    if (this.frozen && id === ice && (opening || x.gauge.max === x.target.toughness)) {
      const max = asIceToughness(this.f.asId!, this.f.bossPhase, x.target.toughness)
      x.gauge = new Toughness(max, x.target.weaknesses, this.f.cfg.enemyLevel, x.target.hp)
    }
    if (this.frozen && id && icePiece.has(id) && !this.marked.has(x.instance)) {
      this.syncIce()
      const used = new Set(
        this.f.foes.filter((foe) => foe.hp > 0).map((foe) => this.marked.get(foe.instance)),
      )
      const available = this.f.team.flatMap((_, i) => (this.f.life.alive(i) && !used.has(i) ? [i] : []))
      if (available.length) this.marked.set(x.instance, available[x.instance % available.length])
    }
    if (
      this.knight &&
      x.brain instanceof BossBrain &&
      id &&
      statueDelay[id] &&
      !this.placed.has(x.instance)
    ) {
      const count = this.f.foes.filter(
        (foe) => foe !== x && foe.hp > 0 && foe.owner === x.owner && foe.target.enemyId === id,
      ).length
      x.gap = 10000 * (statueDelay[id][count] ?? 1)
      this.placed.add(x.instance)
      x.brain.apocalyptic = true
      x.brain.empower()
    }
  }

  private syncIce() {
    const boss = this.f.foes.find((x) => x.target.enemyId === ice && x.hp > 0)
    if (!boss) return
    const lent = new Set(this.adds(boss).flatMap((x) => x.target.weaknesses))
    boss.gauge.replaceNatural(boss.target.weaknesses.filter((element) => !lent.has(element)))
  }

  taunt(i: number) {
    const shieldInstance = this.taunts.get(i)
    return shieldInstance === undefined
      ? -1
      : this.f.foes.findIndex((x) => x.instance === shieldInstance && x.hp > 0)
  }

  clearTaunt(i: number) {
    return this.taunts.delete(i)
  }

  recover() {
    if (!this.frozen) return
    const x = this.f.foe
    if ((x.target.enemyId === ice || x.target.enemyId === gepard) && x.brain instanceof BossBrain)
      x.brain.resetHistoricalIceTurn()
  }

  immune(j: number) {
    const x = this.f.foes[j]
    return (
      !!this.knight &&
      x.target.enemyId === silver &&
      x.brain instanceof BossBrain &&
      x.brain.silverPose === '授勋' &&
      this.adds(x, rose).length > 0
    )
  }

  locked(j: number) {
    const x = this.f.foes[j]
    return (
      (this.ward !== undefined &&
        x.shield === this.ward &&
        this.ward.value > 0 &&
        x !== this.wardOwner) ||
      (!!this.knight &&
        x.target.enemyId === silver &&
        x.brain instanceof BossBrain &&
        x.brain.silverPose === '枪尖' &&
        this.adds(x, spear).length >= 4)
    )
  }

  defense(j: number, value: number) {
    const x = this.f.foes[j]
    if (this.knight === 4) value *= 1 - 0.05 * Math.max(0, this.f.aliveCount - 1)
    if (
      this.frozen &&
      this.f.asId?.includes('-4-') &&
      (x.target.enemyId === ice || (x.target.enemyId && icePiece.has(x.target.enemyId)))
    ) {
      const weaknesses = elements.filter((element) => x.gauge.weak(element)).length
      value *= 1 - Math.max(0, 0.2 - 0.05 * weaknesses)
    }
    return value
  }

  vulnerability(j: number) {
    const x = this.f.foes[j]
    if (!this.frozen || !this.f.asId?.includes('-4-') || x.target.enemyId !== ice) return 0
    return Math.max(0, 5 * elements.filter((element) => x.gauge.weak(element)).length - 20)
  }

  bonus() {
    return this.soul * 5
  }

  before(m: BossMove, h: Hooks) {
    const f = this.f,
      x = f.foe
    const guardAid = this.knight === 4 ? 1 + 0.03 * Math.max(0, f.aliveCount - 1) : 1
    if (m.name !== '不可抵挡的命运' || !this.knight) m.mult *= guardAid
    if (
      this.frozen &&
      x.target.enemyId === ice &&
      x.brain instanceof BossBrain &&
      x.brain.phase === 2
    ) {
      this.setup(f.index)
      if (m.name === '冷酷灭世者之唤') {
        x.target.spd = x.target.phase2Speed ?? x.target.spd
        const j = f.foes.findIndex((foe) => foe.hp > 0 && foe.target.enemyId === gepard)
        if (j >= 0) f.withdraw(j)
        if (this.ward) {
          this.ward.value = 0
          this.finishHit(h)
        }
      }
    }
    if (!this.knight || x.target.enemyId !== silver) return
    if (m.name === '不可抵挡的命运') {
      const statues = this.adds(x, rose)
      m.note = '桂冠 × ' + (Math.round(m.mult - 3.2) + statues.length)
      m.mult = (m.mult + statues.length) * guardAid
      for (const statue of statues) f.withdraw(f.foes.indexOf(statue))
    }
    const pose =
      m.name === '枪之召唤'
        ? spear
        : m.name === '盾之召唤'
          ? shield
          : m.name === '授勋云集'
            ? rose
            : undefined
    if (pose || m.name === '灵魂回收') {
      for (const [j, child] of f.foes.entries()) {
        if (child.hp <= 0 || child.owner !== x.instance || child.target.enemyId === pose) continue
        f.withdraw(j)
        this.taunts.forEach((instance, i) => {
          if (instance === child.instance) this.clearTaunt(i)
        })
      }
    }
    if (pose) {
      const count = 4 - this.adds(x, pose).length
      m.summon = Array(Math.max(0, count)).fill(pose)
    }
    if (m.name === '盾之奉还') {
      this.taunts.clear()
      this.adds(x, shield).forEach((child, pos) => {
        const i = 3 - pos
        if (!f.life.alive(i)) return
        this.taunts.set(i, child.instance)
        child.gauge.replaceNatural([f.team[i].c.element])
        h.note(m.name, f.team[i].c.name + ' · 盾牌嘲讽 · ' + f.team[i].c.element + '弱点')
      })
    }
  }

  after(m: BossMove, h: Hooks, target = -1) {
    const x = this.f.foe
    if (this.frozen && x.target.enemyId === gepard && m.name === '戍卫气场') {
      this.wardOwner = x
      this.ward = x.shield
    }
    if (this.frozen && x.target.enemyId === ice && m.kind === 'single' && !m.historicalIceEcho) {
      for (const piece of this.adds(x)) {
        const victim = this.marked.get(piece.instance)
        if (
          victim === undefined ||
          victim === target ||
          piece.gauge.broken ||
          !this.f.life.alive(victim)
        )
          continue
        this.f.boss.queue(this.f.index, {
          ...m,
          target: victim,
          lock: undefined,
          historicalIceEcho: true,
          note: '逃无可逃 · 追加动作',
        })
      }
    }
    if (!this.knight || x.target.enemyId !== rose || m.name !== '血色女皇授勋') return
    const owner = this.f.foes.find((foe) => foe.instance === x.owner)
    if (owner?.brain instanceof BossBrain) owner.brain.silverLaurels++
    this.f.withdraw(this.f.index)
    h.note('血色女皇授勋', '雕塑退场，银骑士获得一层桂冠')
  }

  finishHit(h: Hooks) {
    const ward = this.ward,
      owner = this.wardOwner
    if (!ward || !owner || (ward.value > 0 && !owner.gauge.broken)) return
    const j = this.f.foes.indexOf(owner)
    const ratio = owner.gauge.broken ? 0.3 : 0.5
    this.ward = this.wardOwner = undefined
    for (const unit of this.f.foes) if (unit.shield === ward) unit.shield = { value: 0 }
    if (owner.hp > 0) {
      owner.gap = 10000
      h.collateral(
        j,
        Math.max(0, Math.min(owner.hp - 1, owner.target.hp * ratio)),
        '戍卫气场消散',
        true,
      )
    }
  }

  defeated(j: number, h: Hooks, killer?: number) {
    const f = this.f,
      x = f.foes[j],
      id = x.target.enemyId
    if (x === this.wardOwner) {
      this.ward!.value = 0
      this.finishHit(h)
    }
    if (this.frozen && id && icePiece.has(id)) {
      this.marked.delete(x.instance)
      this.syncIce()
      const k = f.foes.findIndex((foe) => foe.instance === x.owner && foe.hp > 0)
      const owner = f.foes[k]
      if (!owner || owner.gauge.broken) return
      const value = owner.brain instanceof BossBrain && owner.brain.phase === 1 ? 20 : 10
      owner.gauge.value = Math.max(0, owner.gauge.value - value)
      if (owner.gauge.broken) {
        owner.breakAV ??= h.av
        owner.gap = shift(owner.gap, -25)
        owner.brain?.interrupt()
      }
      h.collateral(k, 0, '冰锋阵亡 · 归还弱点及削韧 ' + value)
    }
    if (
      this.knight &&
      id &&
      [rose, spear, shield].includes(id) &&
      (killer === undefined || killer >= 0)
    ) {
      this.soul += id === rose ? 2 : 1
      h.note('灵魂强化', '我方全体增伤 +' + this.bonus() + '%')
    }
  }

  status(j: number) {
    const x = this.f.foes[j]
    const pose = x.brain instanceof BossBrain ? x.brain.silverPose : undefined
    const mark = this.marked.get(x.instance)
    return [
      ...(pose ? ['战斗姿态 · ' + pose] : []),
      ...(mark === undefined ? [] : ['逃无可逃 · ' + this.f.team[mark].c.name]),
    ]
  }
}
