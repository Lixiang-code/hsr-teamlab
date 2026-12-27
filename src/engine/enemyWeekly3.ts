import type { EncounterState, Frame, Action } from './encounter'
import type { Hooks } from './bossField'
import { BossBrain, type BossMove } from './bossActions'
import { prep2, single2, area2 } from './enemyActions2'
import { shift } from './math'
import { RainbowField } from './enemyRainbow3'

const sky = '4015011',
  tomb = '4035010',
  crow = '4012080',
  myth = '4032060',
  logos = '4032070'
const wings = new Set(['4012090', '4012091', '4012092', '4012093'])
const ironParts = new Set([myth, logos])
const parts = new Set([...wings, crow, ...ironParts])
type Unit = EncounterState['foes'][number]
const id = (x?: Unit) => x?.target.enemyId ?? ''
const phase = (x: Unit) => (x.brain instanceof BossBrain ? x.brain.phase : 1)
const brain = (x: Unit) => (x.brain instanceof BossBrain ? x.brain.third : undefined)
const zeros = () => [0, 0, 0, 0]

/** 周本部件保留自己的血量。同步只扣本体余额，不二次结算伤害乘区或奖励。 */
export class WeeklyField {
  private down = new Set<number>()
  private broken = new Set<number>()
  private pending = new Set<number>()
  private lock = new Map<number, { charge: number; advance: number }>()
  private mirrored = -1
  private hate = 0
  private story = 0
  private applause = Infinity
  private tide = Infinity
  private decay = zeros()
  private inUse = false
  private failed = false
  readonly rain: RainbowField
  get lost() {
    return this.failed || this.rain.wiped
  }
  eclipse(i: number) {
    return this.rain.eclipse(i)
  }
  constructor(private f: EncounterState) {
    this.rain = new RainbowField(f)
  }
  natural() {
    if (!this.inUse) return
    const x = this.find(sky)
    if (x && phase(x) === 1) {
      const s = brain(x)!
      s.gauge = Math.min(120, s.gauge + 1)
    }
  }
  reset() {
    this.down.clear()
    this.broken.clear()
    this.pending.clear()
    this.lock.clear()
    this.decay.fill(0)
    this.mirrored = -1
    this.hate = this.story = 0
    this.failed = this.inUse = false
    this.rain.reset()
    this.applause = this.tide = Infinity
  }
  private find(key: string) {
    return this.f.foes.find((x) => x.hp > 0 && id(x) === key)
  }
  private parent(x: Unit) {
    if (x.owner < 0 || !parts.has(id(x))) return undefined
    return this.f.foes.find(
      (t) => t.instance === x.owner && id(t) === (ironParts.has(id(x)) ? tomb : sky),
    )
  }
  private owned(x: Unit) {
    return this.f.foes.filter((y) => y.hp > 0 && y.owner === x.instance)
  }
  private heroes() {
    return this.f.team.flatMap((_, i) =>
      this.f.life.alive(i) && !this.f.life.hooks.absent?.(i) ? [i] : [],
    )
  }
  get spLoss() {
    return this.hate >= 85 ? 4 : this.hate >= 60 ? 2 : this.hate >= 35 ? 1 : 0
  }
  private hateChange(n: number, h: Hooks) {
    if (
      n > 0 &&
      this.f.team.some(
        (t, i) =>
          t.id === '1408' &&
          this.f.life.alive(i) &&
          this.f.team.some((_, j) => this.f.life.hooks.absent?.(j)),
      )
    )
      return
    const prev = this.spLoss
    this.hate = Math.max(0, Math.min(100, this.hate + n))
    if (this.hate >= 100) {
      this.failed = true
      h.note('万有成灰', '恨达到 100%，本次战斗失败')
    }
    if (this.spLoss !== prev) {
      h.point(0)
      h.note('「智识」的陨落', '恨 ' + this.hate + '%，战技点上限减少 ' + this.spLoss)
    }
  }
  takeKill() {
    const target = this.mirrored
    this.mirrored = -1
    return target
  }
  release(i: number, energy: number, advance = 0) {
    const mark = this.lock.get(i)
    if (!mark) return
    mark.charge += Math.max(0, energy)
    mark.advance += Math.max(0, advance)
    if (mark.charge >= 20 || mark.advance >= 20) this.lock.delete(i)
  }
  private bind(i: number, h: Hooks) {
    if (!this.f.life.alive(i)) return
    this.lock.set(i, { charge: 0, advance: 0 })
    h.note('行动锁定', this.f.team[i].c.name + ' · 冻结剩余路程')
  }
  isPart(j: number) {
    return !!this.parent(this.f.foes[j])
  }
  locked(i: number) {
    return this.lock.has(i) && !!this.find(tomb)
  }
  immune(j: number) {
    if (!this.inUse) return false
    const x = this.f.foes[j]
    return (wings.has(id(x)) && this.down.has(x.instance)) || (id(x) === tomb && !!brain(x)?.charged)
  }
  noToughness(j: number) {
    const x = this.f.foes[j]
    return ironParts.has(id(x)) || this.down.has(x.instance)
  }
  status(j: number) {
    const x = this.f.foes[j],
      s = brain(x)
    if (!s) return []
    if (id(x) === sky)
      return [
        phase(x) === 1
          ? '温度 ' + s.gauge
          : phase(x) === 2
            ? '雷云 ' + s.gauge
            : '黑潮同步率 ' + s.gauge + '%',
        ...(phase(x) === 3
          ? [this.rain.label, ...(!this.rain.hasChargeInfo ? ['虹彩充能待校准'] : [])]
          : []),
        ...(s.charged
          ? [phase(x) === 1 ? '氦闪 ×' + s.stacks : phase(x) === 2 ? '电离' : '黑潮蓄力']
          : []),
      ]
    if (id(x) === tomb)
      return [
        '恨 ' + this.hate + '%',
        '声援充能 ' + this.story,
        '减伤 ' + Math.round(this.mitigation(x) * 100) + '%',
      ]
    if (this.down.has(x.instance)) return [wings.has(id(x)) ? '等待修复' : '重创']
    if (this.parent(x)) return ['同步损血', ...(id(x) === crow && s.active ? ['振翼'] : [])]
    return []
  }
  hpPenalty(i: number) {
    if (this.rain.isDark(i)) return 100
    return this.spLoss * 10 + (this.decay[i] / Math.max(1, this.f.life.max[i])) * 100
  }
  private mitigation(x: Unit) {
    const n = this.owned(x).filter((t) => ironParts.has(id(t)) && this.down.has(t.instance)).length
    return n === 0 ? 0.5 : n === 1 ? 0.35 : 0
  }
  receive(x: Unit, n: number) {
    if (!this.inUse) return n
    const root = id(x) === tomb ? x : this.parent(x)
    if (root && id(root) === tomb) return Math.max(0, n * (1 - this.mitigation(root)))
    return n
  }
  mirror(n: number, av: number): number | undefined {
    const x = this.f.foe,
      root = this.parent(x)
    if (!root) return
    if (!(root.hp > 0) || n <= 0) return 0
    const iron = ironParts.has(id(x))
    if (!iron && this.down.has(x.instance)) return 0
    const amount = Math.min(n, root.hp, iron ? Infinity : x.hp)
    root.hp -= amount
    if (!this.down.has(x.instance)) {
      x.hp = Math.max(0, x.hp - amount)
      if (!x.hp) {
        if (id(x) !== crow) {
          this.down.add(x.instance)
          x.hp = iron ? 1 : x.target.hp
        }
        this.pending.add(x.instance)
      }
    }
    if (!root.hp) {
      const j = this.f.foes.indexOf(root)
      if (!this.f.hasMoreBars(j)) {
        root.killAV = av
        this.mirrored = j
      }
      // 当前攻击结束后已没有该阶段的可攻击部件，不能让后续段继续削韧或计次。
      for (const child of this.owned(root)) this.f.withdraw(this.f.foes.indexOf(child))
    }
    return amount
  }
  private repair(x: Unit, h: Hooks) {
    if (!this.down.delete(x.instance)) return false
    this.pending.delete(x.instance)
    x.hp = x.target.hp
    x.gauge.value = x.gauge.max
    x.gauge.clearControlAndBreak()
    h.clearControl?.(this.f.foes.indexOf(x))
    h.note('修复', x.profile?.name ?? id(x))
    return true
  }
  private partsLost(x: Unit, h: Hooks) {
    if (!this.pending.delete(x.instance)) return
    const owner = this.parent(x),
      s = owner && brain(owner)
    if (!owner || !s || owner.hp <= 0) return
    if (id(owner) === sky) {
      if (!owner.gauge.broken) {
        owner.gauge.value = Math.max(0, owner.gauge.value - 40)
        if (owner.gauge.broken) this.rootBreak(owner, h)
      }
      s.gauge = Math.max(0, s.gauge - (phase(owner) === 1 ? 10 : phase(owner) === 2 ? 5 : 10))
      if (phase(owner) === 2 && s.charged) s.stock += 5
      h.note('阳雷部件失效', '本体削韧 40，降低场地数值')
    } else {
      for (const i of this.heroes()) {
        if (id(x) === myth) {
          h.advance(i, 20)
        } else {
          h.energy?.(i, 20)
          this.release(i, 20)
        }
      }
      h.note('部件重创', id(x) === myth ? '全体行动提前 20%' : '全体回复 20 点能量')
      if (
        s.charged &&
        this.owned(owner).filter((t) => ironParts.has(id(t)) && this.down.has(t.instance)).length >= 2
      ) {
        owner.gauge.value = 0
        this.rootBreak(owner, h)
        h.note('蓄力中断', '两个部件均被重创，反造物主进入弱点击破')
      }
    }
  }
  private rootBreak(x: Unit, h: Hooks) {
    if (this.broken.has(x.instance)) return
    this.broken.add(x.instance)
    const s = brain(x)!
    if (s.charged) {
      x.brain?.interrupt()
      x.gap = shift(x.gap, -25)
    }
    if (id(x) === sky) {
      if (phase(x) === 2) {
        s.stock += s.gauge
        s.gauge = 0
        this.storm(x, h)
      }
      for (const y of this.owned(x)) if (wings.has(id(y))) this.repair(y, h)
    }
    x.breakAV ??= h.av
    this.f.breakAV ??= h.av
  }
  recover(x: Unit) {
    this.broken.delete(x.instance)
  }
  resolve(h: Hooks) {
    for (const x of this.f.foes) if (this.pending.has(x.instance)) this.partsLost(x, h)
  }
  struck(x: Unit, h: Hooks) {
    this.partsLost(x, h)
    if (x.hp <= 0 || !x.gauge.broken) return
    const s = brain(x)
    if (!s) return
    if (id(x) === crow && s.active) {
      s.active = false
      const root = this.parent(x),
        owner = root && brain(root)
      if (owner) owner.gauge = Math.max(0, owner.gauge - 10)
    }
    if (id(x) === sky || id(x) === tomb) this.rootBreak(x, h)
  }
  spawned(x: Unit) {
    if (id(x) === sky || id(x) === tomb) this.inUse = true
    if (wings.has(id(x)) && this.parent(x)) this.down.add(x.instance)
  }
  prepare(x: Unit) {
    const s = brain(x)
    if (!s) return
    if (id(x) === crow) {
      const owner = this.parent(x)
      s.enhanced = !!owner && (phase(owner) === 1 || !!brain(owner)?.charged)
    }
    if (id(x) === tomb) {
      s.risk = s.hit = 0
      for (const v of this.owned(x))
        if (this.down.has(v.instance)) {
          if (id(v) === logos) s.risk = 1
          if (id(v) === myth) s.hit = 1
        }
      if (!this.owned(x).some((t) => ironParts.has(id(t)))) s.risk = s.hit = 1
    }
  }
  get time() {
    if (!this.inUse) return Infinity
    if (!this.find(sky)) this.tide = Infinity
    if (!this.find(tomb)) this.applause = Infinity
    return Math.min(this.tide, this.applause, this.rain.time)
  }
  step(dt: number) {
    if (this.inUse) {
      this.rain.step(dt)
      this.tide = Math.max(0, this.tide - dt)
      this.applause = Math.max(0, this.applause - dt)
    }
  }
  fire(h: Hooks) {
    const f = this.f
    if (this.rain.time < 1e-6) {
      this.rain.fire(h)
      return '治愈的虹彩'
    }
    if (this.applause <= this.tide) {
      this.applause = Infinity
      if (!this.find(tomb)) return '声援结束'
      this.applause = this.iron(this.find(tomb)!).interval ?? 100
      const candidate = this.heroes().sort(
        (a, b) => Number(this.lock.has(b)) - Number(this.lock.has(a)) || f.team[b].cap - f.team[a].cap,
      )[0]
      if (candidate != null) {
        this.lock.delete(candidate)
        if (h.readyUlt) h.readyUlt(candidate)
        else h.energy?.(candidate, f.team[candidate].cap)
        h.note('昔涟的声援', f.team[candidate].c.name + ' · 行动解锁与充能')
      }
      return '昔涟的声援'
    }
    const x = this.find(sky)
    if (!x || phase(x) !== 3) {
      this.tide = Infinity
      return '黑潮结束'
    }
    this.tide = 100
    const s = brain(x)!
    s.gauge = Math.min(300, s.gauge + 30)
    for (const i of this.heroes()) this.decay[i] += 150
    h.note('黑潮', '同步率 ' + s.gauge + '%，施加全体腐化')
    return '黑潮'
  }
  bonus(i: number) {
    const x = this.inUse && this.find(sky)
    return x && phase(x) === 1 ? Math.max(0, (brain(x)?.gauge ?? 0) - 30) : this.rain.bonus(i)
  }
  heroTurn(i: number, h: Hooks) {
    if (!this.inUse) return
    this.rain.enter(i, h)
    const x = this.find(sky)
    if (x && phase(x) === 1) {
      const s = brain(x)!
      s.gauge = Math.min(120, s.gauge + 1)
      h.lose?.(i, x.target.rawDamage * 0.05 * s.gauge, '日冕风暴')
    }
    this.resolve(h)
  }
  private iron(x: Unit): { first?: number; interval?: number; single?: number; all?: number } {
    return this.f.cfg.encounter?.moc ? {} : (x.target.ironAid ?? {})
  }
  private support(stone: Unit, h: Hooks) {
    const f = this.f,
      opts = this.iron(stone),
      end = phase(stone) === 3
    const label = end ? '铁墓支援 · 群体真实伤害' : '铁墓支援 · 单体冰伤'
    const amount = end ? opts.all : opts.single
    if (!amount) {
      h.note(label, '未提供伤害记录，本次仅降低恨')
      return
    }
    const pool = [stone, ...this.owned(stone).filter((y) => ironParts.has(id(y)))]
    // 单体选本体，免选时才回退至可攻击部件。群体逐个命中，部件照常同步损血。
    for (const x of pool) {
      if (!stone.hp) break
      const j = f.foes.indexOf(x)
      if (j < 0 || x.hp <= 0 || this.immune(j)) continue
      const n = end ? amount : this.receive(x, amount)
      if (h.support) h.support(j, n, label, end ? 'true' : 'ice')
      else h.collateral(j, n, label)
      if (!end) break
    }
    this.resolve(h)
  }
  command(action: Action, targets: number[], h: Hooks) {
    if (!this.inUse) return
    this.resolve(h)
    const root = this.find(sky),
      stone = this.find(tomb)
    if (root && phase(root) === 3) this.rain.act(h)
    if (stone && action === 'ult') {
      this.story = Math.min(8, this.story + 1)
      if (this.story >= 4) {
        this.story -= 4
        this.hateChange(-30, h)
        h.note('声援释放', '消耗四层声援，恨降低 30%')
        this.support(stone, h)
      }
    }
    if (!root || !targets.length) return
    const s = brain(root)!
    const n = new Set(
      targets.filter((j) => this.f.foes[j] === root || this.parent(this.f.foes[j]) === root),
    ).size
    if (phase(root) === 1 && s.charged) s.stacks = Math.max(0, s.stacks - n)
    if (phase(root) === 2 && s.charged) {
      const reduced = Math.min(n, s.gauge)
      s.gauge -= reduced
      s.stock += reduced
      if (!s.gauge) {
        root.gauge.value = 0
        this.rootBreak(root, h)
      }
    }
    if (phase(root) === 3) {
      for (const j of new Set(targets)) {
        const y = this.f.foes[j]
        if (y && y.hp > 1 && !this.down.has(y.instance) && (root === y || this.parent(y) === root)) {
          h.collateral(
            j,
            Math.min(y.hp - 1, root.hp - 1, root.target.hp * s.gauge * 0.00007),
            '黑潮 · 同步伤害',
          )
        }
      }
    }
  }
  before(m: BossMove, target: number, h: Hooks) {
    const x = this.f.foe,
      s = brain(x)
    if (!s) return
    const title = m.name
    if (title === '酷阳' || title === '雷暴' || title === '黑潮' || title === '翁法罗斯的「恨」') {
      this.inUse = true
      h.afflictions.weeklyCap = (i) => this.hpPenalty(i)
      if (id(x) === tomb) {
        if (phase(x) === 2) this.hate = Math.max(35, this.hate)
        if (this.applause === Infinity) {
          const config = this.iron(x)
          this.applause = config.first ?? 100
          h.note(
            '昔涟的声援',
            '首次等待 ' +
              this.applause +
              ' AV，间隔 ' +
              (config.interval ?? 100) +
              ' AV' +
              (config.interval == null || config.first == null ? ' · 缺值使用拟合' : ''),
          )
        }
        h.point(0)
      } else {
        s.gauge = phase(x) === 1 ? 40 : phase(x) === 3 ? 17 : 0
        if (phase(x) === 3) {
          this.tide = 100
          if (this.f.peak) this.rain.openPeak(x.instance, x.target.rawDamage, h)
          else this.rain.open(x.instance, this.f.cfg.encounter?.moc ? undefined : x.target.rainbow, h)
        }
      }
      return
    }
    if (!this.inUse || id(x) !== sky) return
    const stage = phase(x)
    const left = stage === 3 ? '4012092' : '4012091',
      right = stage === 3 ? '4012093' : '4012090'
    const first = title === '击三千里之火' || title === '鸣三千里之雷',
      second = title === '抟九万里之炎' || title === '策九万里之电'
    const repairLeft = !(second || title === '自灰烬彼岸'),
      repairRight = !(first || title === '落灭死残星')
    for (const other of this.owned(x)) {
      if ((repairLeft && id(other) === left) || (repairRight && id(other) === right))
        this.repair(other, h)
    }
    if (stage === 1) {
      if (title === '怒，焚晨昏日星') {
        m.mult = Math.max(1, (12 * s.stacks) / 40)
        s.gauge = Math.min(120, s.gauge + s.stacks)
      } else if (m.kind !== 'prepare') {
        s.gauge = Math.min(120, s.gauge + 2)
        m.mult += 0.03 * s.gauge
      }
    } else if (stage === 2) {
      if (title === '愤，破昼夜长空') {
        m.mult = 3 + Math.min(20, s.gauge) * 0.075
        s.gauge = Math.max(0, s.gauge - 20)
      } else if (m.kind !== 'prepare') s.gauge += 5
    } else {
      s.gauge = Math.min(300, s.gauge + 6)
      // 末阶段为固定伤害，先将拟合绝对量换算成本次攻击的倍率。
      if (x.target.rawDamage > 0) m.mult *= (500 + 6 * s.gauge) / x.target.rawDamage
    }
    if (first) {
      const players = this.heroes(),
        seq = players.slice(0, 5)
      while (seq.length < 5 && players.length)
        seq.push(players[Math.floor(s.random(44 + seq.length) * players.length)])
      if (seq.length) m.divided = seq
    }
  }
  private followParts(x: Unit, h: Hooks) {
    const s = brain(x)!,
      k = (s.count - 1) % (phase(x) === 3 ? 8 : 3)
    if (phase(x) === 3 && [0, 1, 4, 5].includes(k)) return
    const lock = phase(x) === 3 ? k === 6 : k === 1
    const charge = phase(x) === 3 ? k === 2 : phase(x) === 2 && k === 0
    const actors = this.heroes()
    for (const key of [myth, logos]) {
      const part = this.owned(x).find((y) => id(y) === key)
      if (!part) continue
      const j = this.f.foes.indexOf(part)
      if (this.down.has(part.instance)) {
        if (phase(x) >= 2) this.f.boss.queue(j, prep2('永劫回归'))
        continue
      }
      if (key === myth && lock) {
        const list = actors.slice(),
          marked: number[] = []
        while (marked.length < (phase(x) === 1 ? 1 : 2) && list.length)
          marked.push(...list.splice(Math.floor(s.random(21 + marked.length) * list.length), 1))
        s.marked = marked
        this.f.boss.queue(
          j,
          prep2(phase(x) === 1 ? '亵渎的咒诅' : '亿年苦厄燃放', { target: marked[0] }),
        )
      } else if (key === logos && charge) this.f.boss.queue(j, prep2('一场愚者的忤逆'))
      else if (key === logos && phase(x) === 1 && !k) {
        const target = actors[Math.floor(s.random(28) * actors.length)]
        s.marked = [target]
        this.f.boss.queue(j, prep2('痴愚的求索', { target }))
      } else if (key === myth)
        this.f.boss.queue(j, single2(phase(x) === 1 ? '致狂乱' : '徒留悲剧残响', '虚数', 3, 10))
      else if (lock && phase(x) >= 2) this.f.boss.queue(j, area2('大破大立', '量子', 4, 10))
      else
        this.f.boss.queue(
          j,
          single2(phase(x) === 1 ? '敬混沌' : '抹除谬误虚妄', '量子', 2.5, 10, {
            kind: 'blast',
            adjacent: 0.8,
            adjacentEnergy: 5,
          }),
        )
    }
  }
  after(m: BossMove, target: number, h: Hooks, frame?: Partial<Frame>) {
    if (!this.inUse) return
    const f = this.f,
      x = f.foe,
      s = brain(x)
    if (!s) return
    const healing = f.life.healed
    if (m.name !== '黑潮') this.rain.afterSkill()
    this.rain.resolve(h)
    if (frame && f.life.healed > healing) frame.healing = (frame.healing ?? 0) + f.life.healed - healing
    const title = m.name
    if (id(x) === tomb && title !== '翁法罗斯的「恨」') {
      this.hateChange(title === '掷下血与伤' ? 5 : 8, h)
      if (title === '去反抗，去毁灭') {
        for (const t of this.owned(x)) this.repair(t, h)
        s.charged = true
        x.gap = shift(x.gap, -100)
      }
      if (title === '烧尽神国，弃绝世界') {
        s.charged = false
        if (!s.hit) this.bind(target, h)
        if (!s.risk) for (const i of this.heroes()) h.energy?.(i, -f.team[i].cap * 0.5)
      }
      if (title === '莫要臣服暴政' || title === '神的冠冕将要粉碎')
        for (const t of frame?.victims ?? []) h.energy?.(t.target, -f.team[t.target].cap * 0.5)
      if (title === '灵的囚笼必遭焚毁' || title === '莫要困毙洞中')
        for (const t of frame?.victims ?? []) this.bind(t.target, h)
      this.followParts(x, h)
    } else if (ironParts.has(id(x)) && this.parent(x)) {
      if (title === '永劫回归') this.repair(x, h)
      else if (title === '致狂乱' || title === '徒留悲剧残响') {
        h.delay?.(target, 25)
        this.hateChange(5, h)
      } else if (title === '大破大立') {
        h.point(-1)
        this.hateChange(8, h)
      } else if (m.kind !== 'prepare') this.hateChange(5, h)
    } else if (id(x) === sky) {
      if (title === '烜，若垂天之云' || title === '霆，如山摇海倾' || title === '张怖寂魔眼') {
        s.charged = true
        s.stacks = 40
        if (phase(x) === 2) s.gauge += 20
      }
      if (title === '止长昼月之息') for (const t of frame?.victims ?? []) h.delay?.(t.target, 5)
      if (title === '怒，焚晨昏日星' || title === '愤，破昼夜长空' || title === '烬灰死寂·诸神屠灭') {
        s.charged = false
        s.stacks = 0
        if (phase(x) === 3) x.lock = target
        if (phase(x) === 2) this.storm(x, h)
      }
      if (title === '落灭死残星') this.decay[target] += 150
    } else if (id(x) === crow && title === '升温') {
      s.active = true
      const r = this.parent(x),
        parent = r && brain(r)
      if (parent) parent.gauge += 10
    }
  }
  defeated(x: Unit, h: Hooks) {
    if (id(x) === tomb) {
      this.lock.clear()
      this.hate = 0
      this.applause = Infinity
    } else if (id(x) === sky) {
      this.tide = Infinity
      this.rain.reset()
      this.decay.fill(0)
    }
    this.resolve(h)
  }
  private storm(x: Unit, h: Hooks) {
    const s = brain(x)!
    if (!s.stock || !x.hp) return
    const damage = x.target.hp * s.stock * 0.005
    s.stock = 0
    h.collateral(this.f.foes.indexOf(x), damage, '电离 · 雷云返还')
  }
}
