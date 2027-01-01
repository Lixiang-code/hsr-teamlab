import { DiceField } from './enemyDice4'
import { brain4, phase4, assumed4, type FourthField, type Foe4 } from './enemyField4'
import { mask, moon, type FourthBrain } from './enemyActions4'
import { area2 as all, prep2 as prep, single2 as one } from './enemyActions2'
import type { Segment, Action, Frame } from './encounter'
import type { Hooks } from './bossField'
import type { BossMove } from './bossActions'
import { TurnCounter } from './turns'
import { shift } from './math'
import { kingBossTuning, kingRouletteShot, kingShotMultiplier } from './challengeKing'
import { outlook } from './optimistic'
const hand = new Set(['5032022', '5032032'])
const fist = new Set(['5032023', '5032033'])
const side = new Set(['8015040', '8015050'])
const comic = '8012040'
// 王棋 60061 的五个参数依次是总伤害占比、每 AV 充能、击杀喜剧学家充能、初始充能和易伤。
const sword = { hp: 0.08, rate: 0.3, death: 8, initial: 0, vulnerability: 30 }
const zeros = () => [0, 0, 0, 0]

/** 历战余响。归寂与神颅均用主控实例计时，阶段切换后旧实例计时自动失效。 */
export class FourWeekly {
  private bomb = zeros()
  private bitten = zeros()
  private frenzy = 0
  private smile = 0
  private leader = 0
  private pendingOvertake = false
  private penBuff = Array.from({ length: 4 }, () => new TurnCounter())
  // 揭秘期间原本的两只普通手仅被隐藏。恢复显示时保留同一阶段的韧性和鳞甲。
  private hiddenHands = new Map<string, Foe4>()
  private blind = false
  private ruledOut = new Set<number>()
  private revealed = -1
  private blastNo = 0
  private readonly dice: DiceField
  private charge = 0
  private enemyBackfire = 0
  private lastShooter = -1
  private dieRoll = 0
  private shots = 0
  private firstPlayerRoulette = true
  private phaseThreeStarted = false
  private phaseThreeLoss = 0
  constructor(private d: FourthField) {
    this.dice = new DiceField(d)
  }
  private config(x: Foe4) {
    return this.d.f.cfg.encounter?.moc ? undefined : x.target.support4
  }
  chargeSword(amount: number) {
    const x = this.d.find(mask)
    if (x && phase4(x) === 3) this.d.advanceTimer(x, '三面合一', amount / sword.rate)
  }
  private peakSword(x: Foe4, h: Hooks) {
    // 三面各受 1/3，伤害按首领生命上限，整次支援不能直接击杀。
    for (const target of [
      x,
      ...this.d
        .allies(x)
        .map((j) => this.f.foes[j])
        .filter((y) => side.has(y.target.enemyId ?? '')),
    ]) {
      const n = Math.min(x.hp - 1, (x.target.hp * sword.hp) / 3)
      if (n > 0 && target.hp > 0 && !target.retired)
        h.collateral(this.f.foes.indexOf(target), n, '机铠剑界·破空斩', true)
    }
  }
  private support(x: Foe4, h: Hooks, label: string) {
    const n = this.config(x)?.damage ?? 0
    if (!n || !x.hp) return
    // 固定值使用独立受击者逐一扣血，三张面具的共享生命会依次减少。
    const list = this.f
      .livingEnemies()
      .map((j) => this.f.foes[j])
      .filter((y) => y === x || y.owner === x.instance)
    for (const target of list) {
      const j = this.f.foes.indexOf(target)
      if (j >= 0 && target.hp > 0 && !target.retired && !this.f.boss.immune(j))
        h.collateral(j, n, label)
    }
  }
  private get feastInterval() {
    return this.d.king
      ? 10000 / (kingBossTuning.feastBaseSpeed * this.d.king.body.levelSpeed)
      : assumed4.feast
  }
  private timed(x: Foe4) {
    const cfg = this.config(x)
    return cfg?.first != null || cfg?.interval != null
  }
  private reprise(x: Foe4, label: string) {
    const interval = this.config(x)?.interval
    if (interval && x.hp > 0) this.d.timer(x, label, Math.max(1, interval))
  }

  private get f() {
    return this.d.f
  }
  private get captured() {
    const x = this.d.find(moon)
    return x && phase4(x) === 1 ? (brain4(x)?.watch ?? -1) : -1
  }
  private arms(x: Foe4, group: Set<string>) {
    return this.d.allies(x).filter((j) => group.has(this.f.foes[j].target.enemyId ?? ''))
  }
  private replace(x: Foe4) {
    if (x.hp <= 0 || phase4(x) > 2) return
    for (const v of hand) if (!this.d.allies(x, v).length) this.spawnPending.push([x, v])
  }
  private spawnPending: [Foe4, string][] = []
  private flush(h: Hooks) {
    for (const [x, id] of this.spawnPending.splice(0)) {
      if (x.hp <= 0 || this.d.allies(x, id).length) continue
      const old = this.hiddenHands.get(id)
      const j = this.d.spawn(x, id, h)
      if (old && j >= 0 && old.owner === x.instance) {
        const restored = this.f.foes[j]
        restored.gauge = old.gauge
        this.f.king?.restoreHand(old.instance, restored.instance)
        this.hiddenHands.delete(id)
      }
    }
  }
  private rescue(x: Foe4, s: FourthBrain, h: Hooks, done: boolean) {
    s.watch = s.target = -1
    for (const j of this.arms(x, fist)) this.f.withdraw(j)
    if (done) {
      this.d.gain(this.d.king ? kingBossTuning.rescuePunchline : s.counter * 10, h)
      for (const i of this.d.heroes()) this.penBuff[i].set(2)
      h.note('魔术助理的提示', '成功救出，2 回合全属性抗性穿透提高 20%')
    }
    this.replace(x)
  }
  private queue(x: Foe4, m: BossMove) {
    this.f.boss.queue(this.f.foes.indexOf(x), m)
  }
  fire(label: string, x: Foe4, s: FourthBrain, h: Hooks) {
    const d = this.d,
      j = this.f.foes.indexOf(x)
    if (label === '华丽登场') {
      for (let k = 0; k < 4; k++) if (d.spawn(x, comic, h) < 0) break
      d.timer(x, '谢幕', assumed4.curtain)
    }
    if (label === '谢幕') {
      for (const k of d.allies(x, comic)) this.f.boss.queue(k, one('笑点分析', '量子', 2, 10))
      d.timer(x, '华丽登场', assumed4.guest)
    }
    if (label === '好戏开场' || label === '贪欢时刻') {
      const list = label === '贪欢时刻' ? this.f.livingEnemies() : [j]
      for (const k of list) {
        this.f.foes[k].gauge.clearControlAndBreak()
        h.clearControl?.(k)
      }
      this.queue(
        x,
        label === '好戏开场'
          ? all(phase4(x) === 3 ? '令欢愉终归死寂' : '愿此行终抵毁灭', '量子', 5.6, 20)
          : all(
              '神的餐前甜点',
              '量子',
              d.king ? kingBossTuning.feastAttack : 6,
              d.king ? kingBossTuning.feastEnergy : 20,
            ),
      )
      d.timer(x, label, label === '好戏开场' ? assumed4.show : this.feastInterval)
    }
    if (label === '三面合一') {
      if (s.extra) {
        // 击倒期间可继续充能，但必须等到击倒解除才可再次施放。
        this.d.timer(x, '三面合一', this.f.peak ? (this.d.timerLeft(x, '击倒解除') ?? 1) : 1)
        return
      }
      for (const k of d.allies(x, comic)) this.f.withdraw(k)
      x.gauge.value = 0
      s.extra = true
      if (this.f.peak) this.peakSword(x, h)
      else this.support(x, h, '破空斩 · 虚数支援')
      if (x.hp <= 0) return
      if (x.profileBoss) x.profileBoss = { ...x.profileBoss, idle: true }
      for (const l of ['好戏开场', '华丽登场', '谢幕', '成面', '住面']) d.cancel(x, l)
      for (const i of d.heroes()) {
        h.advance(i, 100)
        h.pullCompanion?.(i)
      }
      d.timer(x, '击倒解除', assumed4.knockdown)
      h.note(
        '三面合一',
        this.f.peak
          ? '机铠剑界·破空斩 · 击倒并使全队立即行动，易伤 30%'
          : '击倒期间额外两面可被选中，易伤 30% · 单体支援 ' + (this.config(x)?.damage ?? 0),
      )
      const interval = this.config(x)?.interval
      if (this.f.peak) d.timer(x, label, 100 / sword.rate)
      else if (interval) d.timer(x, label, Math.max(interval, assumed4.knockdown))
    }
    if (label === '击倒解除') {
      s.extra = false
      x.gauge.clearControlAndBreak()
      if (x.profileBoss) x.profileBoss = { ...x.profileBoss, idle: false }
      x.gap = 0
      d.timer(x, '华丽登场', 0)
      this.faces(x)
    }
    if (label === '成面' || label === '住面') {
      if (label === '成面') {
        this.queue(x, prep(s.counter++ % 2 ? '爆梗狂欢' : '埋梗时刻'))
      } else this.queue(x, prep('收束命运的博弈'))
      d.timer(x, label, 10000 / (x.target.spd ?? 140))
    }
    if (label === '超银河欢愉魔术秀') {
      this.charge = 0
      if (d.king) {
        const aid = kingBossTuning.magicAid
        for (const k of this.f.livingEnemies()) h.kingAid?.(k, aid.hp, aid.toughness, aid.hits, label)
        this.d.gain(aid.punchline, h)
        h.note(label, `量子支援 · 各敌人生命上限的 4% · 我方获得 ${aid.punchline} 笑点`)
        this.lead(x, h)
      } else {
        this.d.gain(66, h)
        h.note(label, '我方获得 66 笑点 · 支援伤害 ' + (this.config(x)?.damage ?? 0))
        this.lead(x, h)
        this.support(x, h, label + ' · 量子支援')
      }
      this.reprise(x, label)
    }
  }
  private faces(x: Foe4) {
    this.d.timer(x, '好戏开场', assumed4.show)
    for (const label of ['成面', '住面']) this.d.timer(x, label, 10000 / (x.target.spd ?? 140))
  }
  punch(n: number) {
    if (!this.d.king && this.keepPunch()) this.smile = Math.max(0, this.smile + n)
  }
  syncKing(h: Hooks) {
    if (!this.d.king || !this.phaseThreeStarted) return
    const boss = this.d.find(moon)
    if (!boss || phase4(boss) !== 3) return
    this.smile = this.d.read(h)
    this.lead(boss, h)
  }
  aha(h: Hooks) {
    const x = this.d.find(moon)
    if (!x || this.captured < 0) return
    const s = brain4(x)!,
      arms = this.arms(x, fist)
    const revealed = arms.find((j) => this.f.foes[j].instance === this.revealed)
    const j =
      revealed ??
      this.d.choose(
        s,
        arms.filter((j) => !this.ruledOut.has(this.f.foes[j].instance)),
        s.tally + 240,
      )
    if (j < 0) return
    if (this.d.king) {
      // Part1_Phase01 两条分支均对选中的手执行 ForceKill。空手只让其余紧握手受伤；
      // 真手执行解救。机制退场本身不经鳞甲，也不能产生攻击、伤害或击杀回能。
      const chosen = this.f.foes[j]
      const correct = chosen.instance === s.target
      h.note('啊哈！揭秘环节', correct ? '选中藏人的手，直接解救' : '选中空手，其余紧握手受到量子伤害')
      this.f.withdraw(j)
      if (correct) this.rescue(x, s, h, true)
      else {
        for (const k of this.arms(x, fist)) {
          const other = this.f.foes[k]
          if (other.hp <= 0) continue
          h.collateral(k, other.target.hp * 0.25, '揭秘 · 错误的手')
          this.f.king?.afterAttack([{ instance: other.instance, phase: 1 }])
        }
      }
      this.flush(h)
      return
    }
    this.blind = true
    try {
      h.collateral(j, this.f.foes[j].hp, '啊哈！揭秘环节')
    } finally {
      this.blind = false
    }
    this.flush(h)
  }
  keepPunch() {
    const x = this.d.find(moon)
    return !!x && phase4(x) === 3
  }
  pen(i: number) {
    return this.penBuff[i]?.turns ? 20 : 0
  }
  crit() {
    return this.leader === 1 ? 100 : 0
  }
  factor(x: Foe4) {
    const perPoint = this.d.king ? kingBossTuning.laughDamagePerPoint : 0.003
    return (x.pool?.controller ?? x).target.enemyId === moon && this.keepPunch()
      ? 1 + (this.f.king?.attackPunch ?? this.smile) * perPoint
      : 1
  }
  cap(i: number) {
    return this.bitten[i] ?? 0
  }
  away(i: number) {
    return this.captured === i
  }
  noUlt(i: number) {
    return !!this.bomb[i]
  }
  heroStatus(i: number) {
    const a: string[] = []
    if (this.bomb[i]) a.push('爆梗 ×' + this.bomb[i])
    if (this.bitten[i]) a.push('可回复生命上限 -' + Math.ceil(this.bitten[i]) + '%')
    if (this.away(i)) a.push('紧握 · 离场')
    if (this.pen(i)) a.push('魔术助理 · 穿透 +20%')
    if (this.leader === 1) a.push('欢畅')
    return a
  }
  status(x: Foe4, s: FourthBrain) {
    const a: string[] = this.dice.labels(x)
    if (s.id === moon && phase4(x) === 2 && this.shots) a.push('轮盘 · 我方 ' + this.shots + ' 枪')
    const third = s.id === moon && phase4(x) === 3 && (!this.d.king || this.phaseThreeStarted)
    if (third && !this.timed(x)) a.push('超银河充能 ' + this.charge + '%')
    if (fist.has(s.id))
      a.push(
        this.revealed === x.instance
          ? '发现被藏角色'
          : this.ruledOut.has(x.instance)
            ? '空手'
            : '猜猜看？',
      )
    if (s.id === mask && phase4(x) === 3) {
      a.push(s.extra ? '击倒' : '三面分立')
      if (this.f.peak) {
        const left = this.d.timerLeft(x, '三面合一')
        if (left != null)
          a.push('机铠剑界·破空斩 ' + Number((100 - left * sword.rate).toFixed(1)) + '%')
      }
    }
    if (s.id === moon && phase4(x) === 2 && s.active)
      a.push('贪食 ' + Math.round((s.stored / x.target.hp) * 100) + '%')
    if (third)
      a.push('疯狂 ' + this.frenzy + ' · 笑点 ' + this.smile, ...(this.leader === -1 ? ['疯狂'] : []))
    return a
  }
  vulnerable(s: FourthBrain) {
    return (s.id === mask || side.has(s.id)) && this.d.get(mask)?.extra ? sword.vulnerability : 0
  }
  locked(s: FourthBrain) {
    // 王棋被击破时有专门的藏人中断回调。
    return !this.d.king && s.id === moon && s.watch >= 0
  }
  immune(s: FourthBrain) {
    return side.has(s.id) && !!this.d.get(mask) && !this.d.get(mask)?.extra
  }
  max(x: Foe4) {
    const root = x.pool?.controller ?? x,
      s = brain4(root)
    if (s?.id === moon && phase4(root) === 2 && s.active)
      return Math.max(0, root.target.hp - s.stored - (this.f.kingDebt?.(root.instance, 0) ?? 0))
  }
  loss(x: Foe4, n: number, kind: Segment): number | undefined {
    if (x.target.enemyId !== moon || x.hp <= 0 || n <= 0) return
    if (phase4(x) === 3) {
      const s = brain4(x)!
      if (this.d.king) {
        if (!s.ready && n < x.hp) {
          this.phaseThreeLoss += n
          if (this.phaseThreeLoss >= x.target.hp * kingBossTuning.phaseThreeInsertLoss - 1e-6) {
            // 阈值触发后清除累计值，插入动作结算前的额外伤害不带给下一次触发。
            this.phaseThreeLoss = 0
            this.queueCry(x, s)
          }
        }
      } else if (n < x.hp) this.trigger(x, s, x.hp - n)
      return
    }
    if (phase4(x) !== 2) return
    const s = brain4(x)!
    if (x.blockCurrent && kind !== 'dot' && kind !== 'turbulence') return 0
    // 二阶段首次击空后进入贪食。额外压低的生命上限单独结算。
    const enhanced = this.f.boss.elation4 || (this.d.king && kind === 'direct' && this.f.kingBasic)
    const ratio = !s.active ? 0 : enhanced ? 3 : 1
    const loss = Math.min(x.hp, n * (1 + ratio)),
      effective = loss / (1 + ratio)
    x.hp = Math.max(0, x.hp - loss)
    if (s.active) s.stored += loss - effective
    if (this.d.king) this.f.king?.recordSuppression(loss - effective)
    if (x.hp <= 1e-6) {
      x.hp = 0
      if (!s.active) {
        x.target.hp *= this.d.king ? kingBossTuning.rebirthHpRatio : 1.6
        if (x.pool) {
          x.pool.max = x.target.hp
          for (const t of this.f.foes) if (t.pool === x.pool) t.target.hp = x.target.hp
        }
        s.active = true
      }
      const threshold = this.d.king ? kingBossTuning.hungerThreshold : 0.77
      // 饕噬会同时读取其他来源的生命占用。轮盘和战场支援不属于队员的伤害。
      const own = kind !== 'chain' && kind !== 'turbulence'
      const debt = this.f.kingDebt?.(x.instance, own ? effective : 0) ?? 0
      if (s.stored + debt < threshold * x.target.hp - 1e-6) {
        x.hp = x.target.hp - s.stored - debt
        this.f.king?.recordRevival(x.hp)
        x.blockCurrent = true
        this.d.timer(x, '贪欢时刻', 0)
      }
    }
    return effective
  }
  heroTurn(i: number, h: Hooks) {
    this.penBuff[i].enter()
    // 有保护时优先移除一层，避免强制引爆使无盾角色同时叠加多层噬命。
    if (
      this.bomb[i] &&
      (this.f.life.shield[i] || this.f.life.collectiveShield || h.barrier4?.(i, false))
    ) {
      const x = this.d.find(mask)
      if (x) this.explode(x, i, h)
    }
  }
  heroEnd(i: number) {
    this.penBuff[i].leave()
  }
  command(i: number, _a: Action, list: number[], h: Hooks) {
    this.flush(h)
    const x = this.d.find(moon)
    if (!x || phase4(x) !== 3 || (this.d.king && !this.phaseThreeStarted)) return
    if (!this.timed(x)) {
      const prev = this.charge
      this.charge = Math.min(100, this.charge + kingBossTuning.magicAid.charge)
      if (prev < 100 && this.charge === 100) this.d.timer(x, '超银河欢愉魔术秀', 0)
    }
    if (list.length && this.leader === 1)
      for (const k of this.d.heroes()) this.bitten[k] = Math.max(0, this.bitten[k] - 2)
    this.lead(x, h)
  }
  private crazy(x: Foe4, n: number, h: Hooks, firstAttack = false) {
    const elationLeads = this.d.king ? this.leader === 1 : this.smile > this.frenzy
    this.frenzy = Math.min(9999, this.frenzy + n * (elationLeads ? 2 : 1))
    this.lead(x, h, firstAttack)
  }
  private lead(x: Foe4, h: Hooks, firstAttack = false) {
    const lead = Math.sign(this.smile - this.frenzy) || this.leader
    if (!lead || (lead === this.leader && !this.pendingOvertake)) return
    this.leader = lead
    // 神颅的 ElationPointOvertake 是可取消的插入动作。疯狂反超会先撤销待执行的提前。
    this.pendingOvertake = lead > 0 && !!this.f.king?.deferOvertake
    if (this.pendingOvertake) return
    // 4.8 普通王棋实录中第一次群攻使疯狂反超，首领在同一行动值再动。
    const immediate =
      firstAttack &&
      lead < 0 &&
      this.f.king?.stage.id === 'king-48-normal' &&
      !this.f.cfg.encounter?.rules?.kingThirdCredit &&
      this.f.cfg.encounter?.rules?.kingFirstRetake
    const advance = immediate ? 100 : lead > 0 || !this.d.king ? 50 : kingBossTuning.madnessAdvance
    if (lead > 0) {
      // 同时归零时保留提前前的行动顺序，不能按队伍槽位倒序插队。
      const heroes = this.d.heroes()
      if (h.advanceAll && heroes.length === this.f.team.length) h.advanceAll(advance)
      else for (const i of heroes) h.advance(i, advance)
    } else x.gap = shift(x.gap, advance)
    h.note(
      '衡量欢笑的准绳',
      (lead > 0 ? '欢笑 · 全队' : '疯狂 · 本体') +
        '提前 ' +
        advance +
        '% · 笑点 ' +
        this.smile +
        ' / 疯狂 ' +
        this.frenzy,
    )
  }
  struck(x: Foe4, s: FourthBrain, i: number, h: Hooks) {
    if (fist.has(s.id)) {
      const m = this.d.get(moon)
      if (m && m.watch >= 0) {
        if (m.target === x.instance) {
          this.revealed = x.instance
          const loss = this.f.life.max[m.watch] * 0.01
          if (this.d.king) {
            const r = this.f.life.nonlethalHit(m.watch, loss)
            h.note(
              '大手发力咯！',
              '护盾抵挡 ' + Math.round(r.absorbed) + '，被藏队员损失 ' + Math.round(r.damage) + ' 生命',
            )
          } else h.lose?.(m.watch, loss, '大手发力咯！')
        } else this.ruledOut.add(x.instance)
      }
    }
    if (this.d.king && s.id === moon && phase4(x) === 1 && s.watch >= 0 && x.gauge.broken) {
      this.rescue(x, s, h, false)
      this.flush(h)
      h.note('大手发力咯！', '本体被击破，藏人中断，队员归队')
    }
    if (!this.d.king && s.id === moon && phase4(x) === 3 && x.hp > 0) {
      this.trigger(x, s)
    }
  }
  private trigger(x: Foe4, s: FourthBrain, hp = x.hp) {
    // 每次跨过一条线只排一个事件，下一条线等前一次结算更新无常/狂乱状态后再选招。
    if (s.tally < 2 && !s.ready && hp > 0 && hp <= x.target.hp * (s.tally ? 0.3 : 0.65)) {
      s.tally++
      this.queueCry(x, s)
    }
  }
  private queueCry(x: Foe4, s: FourthBrain) {
    s.ready = true
    if (this.d.king) s.kingPhaseThreeStep = s.charged ? 4 : s.active ? 5 : 3
    const mult = this.d.king ? kingBossTuning.phaseThreeBurst : 7
    const move = s.charged
      ? all('谵妄痴愚，寰宇笑剧', '量子', mult, this.d.king ? 0 : 20)
      : prep('为死而生的啼哭')
    if (this.d.king) move.kingRecoverBreak = true
    this.queue(x, move)
  }
  defeated(x: Foe4, s: FourthBrain, h: Hooks) {
    if (s.id === comic) {
      this.f.life.collectiveShield += x.target.rawDamage * 1.5
      if (this.f.peak) this.chargeSword(sword.death)
    }
    if (s.id === mask) {
      h.afflictions.clearMaskDoom()
      this.bomb.fill(0)
      this.bitten.fill(0)
    }
    if (s.id === moon) {
      this.leader = 0
      this.bitten.fill(0)
    }
    if (fist.has(s.id)) {
      const root = this.d.find(moon)
      if (!root) return
      const b = brain4(root)!
      if (b.watch < 0) return
      if (x.instance === b.target) this.rescue(root, b, h, true)
      else if (this.blind) {
        for (const j of this.arms(root, fist))
          h.collateral(j, this.f.foes[j].target.hp * 0.25, '揭秘 · 错误的手')
      } else {
        const mult = this.d.king ? kingBossTuning.emptyHandAttack : 2.5
        for (const k of this.d.heroes()) h.heroHit(k, root.target.rawDamage * mult, '错误的手')
      }
    }
  }
  before(x: Foe4, s: FourthBrain, m: BossMove, h: Hooks) {
    if (s.id === mask || s.id === comic || side.has(s.id)) this.dice.before(x, m, h)
    if (s.id === moon && phase4(x) === 3) {
      if (m.kingRecoverBreak) {
        x.gauge.clearControlAndBreak()
        h.clearControl?.(this.f.foes.indexOf(x))
      }
      if (m.name === '乐园坠落的嗤笑' || m.name === '谵妄痴愚，寰宇笑剧')
        this.crazy(x, 20, h, m.name === '乐园坠落的嗤笑' && this.frenzy === 50)
      if (m.name === '为死而生的啼哭') this.crazy(x, 50, h)
      if (this.leader === -1) m.mult *= 1.1
    }
    if (s.id === moon && m.name === '命运，轮盘豪赌') {
      // 之前角色打空旧血条的溢出保护不应延续至独立的轮盘行动。
      x.blockCurrent = false
      this.beginRoulette(s, m, h)
    }

    if (m.name === '死亡，妙手空空' && s.watch >= 0) {
      m.target = s.watch
      s.slots = [s.watch]
      s.watch = -1
      m.kind = 'prepare'
      m.mult = 0
    }
  }
  private explode(x: Foe4, i: number, h: Hooks) {
    if (!this.bomb[i]) return
    this.bomb[i]--
    const l = this.f.life
    for (const k of this.d.heroes()) {
      if (h.barrier4?.(k, true)) {
        h.note('爆梗', this.f.team[k].c.name + ' 的屏障抵消本次伤害')
        continue
      }
      if (l.shield[k] <= 0 && l.collectiveShield <= 0) h.afflictions.maskDoom(k)
      h.heroHit(k, x.target.rawDamage * 5.6, '爆梗')
    }
    if (l.alive(i))
      h.afflictions.apply(
        i,
        { type: 'stun', chance: 60, turns: 1, value: 25 },
        '爆梗',
        x.instance * 1000 + ++this.blastNo,
        x.target.rawDamage,
      )
  }
  private beginRoulette(s: FourthBrain, m: BossMove, h: Hooks) {
    this.dieRoll++
    this.enemyBackfire = 0
    const pattern: number[] = []
    const shotAttack = this.d.king ? kingBossTuning.enemyShotAttack : 1.5
    const favor = outlook(this.f.cfg)?.stage.includes('roulette')
    for (let n = 1; n <= 5; n++) {
      if ((favor && n === 2) || s.random(1101 + this.dieRoll * 21 + n) < Math.min(1, 0.33 * (n - 1))) {
        this.enemyBackfire = n
        break
      }
      pattern.push((this.d.king ? kingShotMultiplier(n) : n) * shotAttack)
    }
    const total = pattern.reduce((v, x) => v + x, 0)
    m.hits = pattern.length
    m.mult = total
    m.weights = pattern.map((t) => t / total)
    if (this.d.king) m.energy = kingBossTuning.enemyShotEnergy * pattern.length
    h.note(
      '命运，轮盘豪赌',
      '连续命中 ' +
        pattern.length +
        ' 次' +
        (this.enemyBackfire ? ' · 第 ' + this.enemyBackfire + ' 枪炸膛' : ''),
    )
  }
  private playerRoulette(x: Foe4, s: FourthBrain, target: number, h: Hooks) {
    if (this.d.king) {
      this.kingPlayerRoulette(x, s, target, h)
      return
    }
    const max = this.config(x)?.shots ?? 4,
      l = this.f.life
    this.shots = 0
    const i = this.lastShooter >= 0 && l.alive(this.lastShooter) ? this.lastShooter : target
    if (!max) h.note('轮到你了！', '选择放弃')
    for (let n = 1; n <= max && l.alive(i) && x.hp > 0 && !x.blockCurrent; n++) {
      this.shots = n
      const chance = Math.min(1, Math.max(0, 0.33 * (n - 1) - Math.min(0.4, 0.005 * this.d.read(h))))
      if (s.random(1701 + this.dieRoll * 21 + n) < chance) {
        h.heroHit(i, l.max[i] * 0.3 * n, '轮盘炸膛 · 第 ' + n + ' 枪', true)
        h.energy?.(i, -Infinity)
        h.note('轮盘炸膛', '护盾先抵挡，清空' + this.f.team[i].c.name + '的常规能量')
        return
      }
      h.collateral(this.f.foes.indexOf(x), x.target.hp * 0.035 * n, '轮盘命中 · 第 ' + n + ' 枪')
    }
  }
  private kingPlayerRoulette(x: Foe4, s: FourthBrain, target: number, h: Hooks) {
    const l = this.f.life
    const manual = this.firstPlayerRoulette ? this.f.king?.firstShots : undefined
    const marked = this.firstPlayerRoulette ? [target] : this.d.heroes()
    this.firstPlayerRoulette = false
    this.shots = 0
    const markedAlive = marked.filter((i) => l.alive(i))
    if (!markedAlive.length) return
    const j = this.f.foes.indexOf(x)
    const maxShots = Math.min(this.config(x)?.shots ?? 10, manual ?? 10)
    const favor = outlook(this.f.cfg)?.stage.includes('roulette')
    for (let n = 1; n <= maxShots && x.hp > 0 && !x.blockCurrent; n++) {
      const { enemyFraction, friendlyFraction, risk } = kingRouletteShot(n, this.d.read(h))
      // 正式服自动战斗在炸膛可使任何标记角色倒下时停枪，预判只比较当前生命。
      // 手法只改变玩家的停枪决策，保留每枪独立随机判定、炸膛损失与后续自动停枪。
      if (manual == null && risk > 0 && markedAlive.some((i) => l.hp[i] <= l.max[i] * friendlyFraction))
        break
      this.shots = n
      if ((!favor || risk >= 1) && s.random(1701 + this.dieRoll * 21 + n) < risk) {
        const label = `轮盘炸膛 · 第 ${n} 枪`
        for (const i of markedAlive) {
          h.shieldedLoss?.(i, l.max[i] * friendlyFraction, label)
          h.energy?.(i, -Infinity)
        }
        h.note(label, '标记角色由护盾先抵扣生命流失，并清空常规能量')
        return
      }
      h.collateral(j, x.target.hp * enemyFraction, `轮盘命中 · 第 ${n} 枪`)
    }
    h.note('轮到你了！', `已开 ${this.shots} 枪` + (x.hp > 0 && !x.blockCurrent ? ' · 选择放弃' : ''))
  }
  after(x: Foe4, s: FourthBrain, m: BossMove, target: number, h: Hooks, frame?: Partial<Frame>) {
    const d = this.d,
      l = this.f.life,
      p = phase4(x)
    if (s.id === mask)
      switch (m.name) {
        case '三面化身':
          d.timer(x, '华丽登场', 0)
          if (p === 2) d.timer(x, '好戏开场', assumed4.show)
          if (p === 3) {
            this.faces(x)
            d.timer(
              x,
              '三面合一',
              this.f.peak
                ? (100 - sword.initial) / sword.rate
                : (this.config(x)?.first ?? assumed4.show),
            )
          }
          break
        case '埋梗时刻':
          for (let q = 0; q < 4; q++) {
            const k = d.choose(s, this.f.life.favorHealthy(d.heroes()), 220 + q)
            if (k >= 0) this.bomb[k]++
          }
          break
        case '爆梗狂欢':
          for (let k = 0; k < 4; k++) while (this.bomb[k]) this.explode(x, k, h)
          break
        case '清除存在的球戏': {
          const k = d.choose(s, this.f.life.favorHealthy(d.heroes()), 128)
          if (k >= 0)
            h.afflictions.apply(
              k,
              { type: 'stun', chance: 60, turns: 1, value: 25 },
              m.name,
              x.action,
              x.target.rawDamage,
            )
          break
        }
        case '收束命运的博弈':
          this.dice.draw(x, s, h)
          break
      }
    if (s.id !== moon) return
    switch (m.name) {
      case '魔术助理的提示':
        if (p === 2) {
          this.firstPlayerRoulette = true
          d.timer(x, '贪欢时刻', this.feastInterval)
        }
        break
      case '大手发力咯！': {
        const list = d.heroes()
        if (list.length < 2) break
        this.hiddenHands.clear()
        for (const j of this.arms(x, hand)) {
          const part = this.f.foes[j]
          if (this.d.king) this.hiddenHands.set(part.target.enemyId!, part)
          this.f.withdraw(j)
        }
        for (let k = 0; k < (s.count === 1 ? 2 : 4); k++) d.spawn(x, k % 2 ? '5032033' : '5032023', h)
        this.ruledOut.clear()
        this.revealed = -1
        const arms = this.arms(x, fist)
        s.counter = arms.length
        if (!s.counter) break
        // 普通王棋实录中首抓后下一次行动相距约两个基础间隔。原因未定，单独供对照。
        const encounter = this.f.cfg.encounter
        if (
          s.count === 1 &&
          encounter?.challenge === 'king-48-normal' &&
          encounter.rules?.kingFirstGrab
        ) {
          x.gap += 10000
          h.note('首次藏人时序对照', '下一次行动额外等待一个首领回合')
        }
        s.watch = d.choose(s, list, 33)
        s.target = this.f.foes[d.choose(s, arms, 91)].instance
        h.note('大手发力咯！', this.f.team[s.watch].c.name + ' 暂时离场')
        break
      }
      case '死亡，妙手空空': {
        const slot = s.slots.shift()
        if (slot != null) {
          h.heroHit(slot, x.target.rawDamage * (d.king ? kingBossTuning.trappedAttack : 15), m.name)
          this.rescue(x, s, h, false)
        }
        this.flush(h)
        break
      }
      case '命运，轮盘豪赌':
        this.lastShooter = target
        if (this.enemyBackfire && (!d.king || l.alive(target))) {
          this.d.gain(kingBossTuning.misfirePunchline, h)
          // 同一枪的命中与炸膛都用本枪倍率。第 4 枪炸膛自损 8%，不计入我方四枪。
          const factor = d.king ? kingShotMultiplier(this.enemyBackfire) : this.enemyBackfire
          const raw = x.target.hp * kingBossTuning.enemyMisfireHp * factor
          const damage = d.king ? Math.min(raw, Math.max(0, x.hp - 1) / (s.active ? 2 : 1)) : raw
          if (damage > 0) h.collateral(this.f.foes.indexOf(x), damage, '敌方轮盘炸膛')
        }
        this.enemyBackfire = 0
        break
      case '轮到你了！':
        this.playerRoulette(x, s, target, h)
        break
      case '衡量欢笑的准绳': {
        this.smile = d.read(h)
        this.frenzy = 50
        this.phaseThreeStarted = true
        // 录像可独立读出物理击破后的裂伤。对照只绑定这一阶段的本体韧性条。
        x.gauge.unreducedPhysicalBreak =
          this.f.king?.stage.id === 'king-48-normal' && !!this.f.cfg.encounter?.rules?.kingThirdBreak
        this.phaseThreeLoss = 0
        this.leader = d.king ? (this.smile >= this.frenzy ? 1 : -1) : 0
        x.target.spd = this.d.king?.phaseSpeed[2] ?? 200
        const cfg = this.config(x)
        this.charge = cfg?.initial ?? 0
        if (this.timed(x) || this.charge >= 100)
          d.timer(x, '超银河欢愉魔术秀', this.timed(x) ? (cfg?.first ?? assumed4.feast) : 0)
        break
      }
      case '为死而生的啼哭':
        if (s.active) s.charged = true
        else s.active = true
        break
      case '谵妄痴愚，寰宇笑剧':
        s.charged = false
        for (const i of d.heroes())
          h.energy?.(i, -this.f.team[i].cap * (d.king ? kingBossTuning.phaseThreeDrain : 0.2))
        break
    }
    if (p === 3) {
      if (this.leader === -1)
        for (const { target: i } of frame?.victims ?? [])
          this.bitten[i] = Math.min(90, this.bitten[i] + (d.king ? kingBossTuning.madnessHealthCap : 6))
      if (s.ready && (m.name === '为死而生的啼哭' || m.name === '谵妄痴愚，寰宇笑剧')) {
        s.ready = false
        if (!d.king) this.trigger(x, s)
      }
      this.lead(x, h)
    }
  }
}
