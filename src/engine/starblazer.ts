import { has, pct, val } from './starNotes'
import { protocol4 } from './auto4'
import type { Unit } from './model'

export type Protocol = '裁决' | '歼破'
export type AssistUse = '本人' | '队友' | Protocol
export type OrbitStep = {
  name: string
  mult: number
  loss: number
  all: boolean
  parts: number
  source: number
  beams: number
}
export type OrbitPlan = {
  steps: OrbitStep[]
  finish: (completed: number) => void
}
export type NavigatorFrame = {
  active: boolean
  charges: number
  max: number
  flag: number
  mode?: Protocol
  verdict: number
  ultThreshold: number
  decimation: number
  hitThreshold: number
  remaining: number
  extraMax: number
  source: number
  cap: number
  beams: number
}

// 普通助战的共享额度、两份协议进度、额外助战限次与大招源能相互独立。
export class Starblazer {
  readonly max: number
  readonly extraMax: number
  readonly cap: number
  readonly ultThreshold: number
  readonly hitThreshold: number
  mode?: Protocol
  charges = 1
  verdict = 0
  decimation = 0
  remaining: number
  source = 0
  beams = 0
  empowered = false
  private used = new Set<number>()
  constructor(
    readonly owner: Unit,
    private pulseFirst = false,
  ) {
    this.max = has(owner, 2) ? 2 : 1
    this.cap = has(owner, 6) ? 6 : 3
    this.extraMax = this.remaining = has(owner, 1) ? 3 : 2
    this.ultThreshold = has(owner, 1) ? 1 : 2
    this.hitThreshold = has(owner, 1) ? 6 : 9
  }
  frame(flag: number, active: boolean): NavigatorFrame {
    const {
      mode,
      charges,
      max,
      verdict,
      ultThreshold,
      decimation,
      hitThreshold,
      remaining,
      extraMax,
      source,
      cap,
      beams,
    } = this
    return {
      active,
      mode,
      flag,
      charges,
      max,
      verdict,
      ultThreshold,
      decimation,
      hitThreshold,
      remaining,
      extraMax,
      source,
      cap,
      beams,
    }
  }
  get provided() {
    return this.used as ReadonlySet<number>
  }
  start(i: number, self: boolean, flag: boolean) {
    this.used.delete(i)
    if (!self) return false
    if (flag) this.refill()
    return this.charges === this.max
  }
  refill() {
    this.charges = this.max
    this.used.clear()
  }
  use(i: number, id: string): AssistUse | undefined {
    if (this.used.has(i)) return
    if (id !== '1510' && !this.charges) return
    this.used.add(i)
    if (id === '1510') return '本人'
    this.charges--
    this.mode = protocol4(id) ?? this.mode
    return '队友'
  }
  // 同一攻击按不同目标计数。额外次数耗尽后仍能蓄满，额度恢复后才释放。
  register(allyUlt: boolean, targets: number, from?: AssistUse): Protocol | undefined {
    if (!this.mode) return
    if (this.mode === '裁决') {
      if (allyUlt) this.verdict = Math.min(this.ultThreshold, this.verdict + 1)
      if (!this.remaining || this.verdict < this.ultThreshold) return
      this.verdict = 0
    } else {
      if (from === '歼破') return
      this.decimation = Math.min(this.hitThreshold, this.decimation + targets)
      if (!this.remaining || this.decimation < this.hitThreshold) return
      this.decimation = 0
    }
    this.remaining--
    return this.mode
  }
  attack(from: AssistUse) {
    const u = this.owner,
      enhanced = from !== '队友'
    const n = (enhanced ? 4 : 3) + Number(has(u, 1))
    return {
      front: pct(u, '22', enhanced ? 3 : 0),
      part: pct(u, '22', enhanced ? 5 : 2),
      n,
      energy: 18,
    }
  }
  launchAssist() {
    this.empowered = true
    if (has(this.owner, 6)) this.source = Math.min(this.cap, this.source + 1)
  }
  refreshExtras() {
    this.remaining = this.extraMax
  }
  // 生成的是同一行动内的分段。伤害层按当前可用目标逐段结算，仅提交真正完成的组。
  orbit(continued = false) {
    const u = this.owner,
      high = has(u, 6)
    if (!continued) {
      this.source = Math.min(this.cap, this.source + 3)
      this.beams = 6
    }
    const steps: OrbitStep[] = []
    let source = this.source,
      beams = this.beams
    function step(name: string, mult: number, loss: number, all: boolean, parts = 1) {
      steps.push({ name, mult, loss, all, parts, source, beams })
    }
    function pulse() {
      const spent = source
      if (!spent) return
      source = 0
      const hits = spent > 1 ? spent : 0
      const name = '脉冲 · ' + spent + ' 源能'
      for (let k = 1; k <= hits; k++)
        step(name + ' · 弹射 ' + k, pct(u, '09', 2) + (spent >= 3 ? 30 : 0), 2, false)
      step(name + ' · 全体', pct(u, '09'), 2, true)
      if (spent === 6) step('六魂 · 额外全体', 160, 0, true)
    }
    // 对照参数只改变首次开炮的选择。跨波继续时不再次执行开场决策。
    if (high && this.pulseFirst && !continued) pulse()
    while (beams > 0) {
      if (source >= this.cap) pulse()
      const number = 7 - beams
      beams--
      source = Math.min(this.cap, source + (high ? 2 : 1))
      step('光束 ' + number + ' · 源能 ' + source, pct(u, '08'), 2, true, number % 3 === 2 ? 4 : 1)
    }
    pulse()
    for (let n = 1; n <= val(u, '14'); n++) step('最后一击 · ' + n, pct(u, '14', 1), 4, false)
    const finish = (completed: number) => {
      const last = steps[completed - 1]
      if (!last) return
      this.source = last.source
      this.beams = last.beams
      if (completed === steps.length) {
        this.source = 0
        this.beams = 0
      }
    }
    const mult = steps.reduce((v, r) => v + r.mult, 0)
    const toughness = steps.reduce((v, r) => v + r.loss, 0)
    return {
      mult,
      toughness,
      hits: steps.flatMap((r) => Array<number>(r.parts).fill(r.mult / r.parts / mult)),
      lossSplit: steps.flatMap((r) => Array<number>(r.parts).fill(r.loss / r.parts / toughness)),
      pattern: { orbit: { steps, finish } },
      universal: 1,
      energy: continued ? 0 : 5,
      factor: has(u, 2) ? 1.3 : 1,
    }
  }
}
