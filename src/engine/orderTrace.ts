import type { EncounterState } from './encounter'

// from、av 是整场的累计行动值。waits、foeWait 是从 from 到各单位自然回合的预计等待。
// 拉条或变速可能改变下一次实际顺序，不可把预测当作该单位已经出手。
export type OrderStep = {
  from: number
  av: number
  wave: number
  actor: number // 队员槽位，敌方为 -1
  enemy?: string
  enemyId?: string
  waits: number[]
  speeds: number[]
  foeWait: number
  foe?: string
  foeId?: string
}

/** 只在配速试算时挂载，每场独立使用。静默模式也可记录，不保留战报和战斗对象。 */
export class OrderTrace {
  readonly steps: OrderStep[] = []
  private pending?: OrderStep

  // 此刻仍聚焦最近的敌人。推进时钟、选定我方攻击目标之后，焦点和剩余路程都会变化。
  prepare(
    from: number,
    av: number,
    wave: number,
    next: { kind: 'turn' | 'enemy' | 'summon'; slot: number },
    waits: number[],
    speeds: number[],
    fight: EncounterState | null,
    enemyWait: number,
    controller: ReturnType<EncounterState['controller']>,
    groupTime: number,
  ) {
    this.pending = undefined
    if (this.steps.length >= 96 || (next.slot < 0 && !fight)) return
    // 共血主控也有自然行动条，调度器借用独立行动分支处理。其余召唤物均不参与比较。
    if (next.kind === 'summon' && !controller) return
    const step: OrderStep = {
      from,
      av,
      wave,
      actor: next.slot,
      waits: waits.slice(),
      speeds: speeds.slice(),
      foeWait: Infinity,
    }
    if (fight) {
      const group =
        next.kind === 'summon' || (next.slot >= 0 && groupTime <= enemyWait) ? controller : undefined
      const unit = group ?? fight.foe
      const wait = group ? groupTime : enemyWait
      if (Number.isFinite(wait)) {
        // 普通补位沿用对象，按序号区分。召唤、转阶段和同名多目标用引擎分配的实体编号。
        const serial = !group && !fight.multiple && fight.targetCount > 1 ? fight.targetNumber : 1
        step.foeWait = wait
        step.foe = group ? unit.profile!.name : fight.name
        step.foeId = [wave, unit.target.enemyId ?? 'custom', unit.instance, serial].join('/')
        if (next.slot < 0) {
          step.enemy = step.foe
          step.enemyId = step.foeId
        }
      }
    }
    this.pending = step
  }

  // 只有真正出手才提交。冻结、跳过、回合初倒下等情况由下一次调度覆盖。
  commit() {
    if (this.pending) this.steps.push(this.pending)
    this.pending = undefined
  }
}
