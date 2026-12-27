import { kingRounds, kingFirstRound } from './challengeKing'
import type { Config } from './model'
import { getStage } from './stages'

type Health = { remaining: number; total: number; phase: number; phases: number }
type Finish = {
  clearAV: number | null
  endAV: number
  spentCycles: number
  alive: boolean
  defeat: boolean
  mechanicLoss?: boolean
  remainingHP: number
  bossProgress?: Health
  bossAtZero?: Health
}
type RecordTime = { index: number; av: number; cycles: number }
export type HealthRecord = {
  index: number
  av: number
  wipe: boolean
  remaining: number
  total?: number
  phase?: number
  phases?: number
}

function timing() {
  // 排序只使用成功场的耗时，输出不携带数组。样本编号从 0 开始，显示时才加一。
  const times: number[] = []
  let sum = 0
  let fastest: RecordTime | undefined
  function add(index: number, av: number, cycles: number) {
    times.push(av)
    sum += av
    if (!fastest || av < fastest.av || (av === fastest.av && index < fastest.index))
      fastest = { index, av, cycles }
  }
  function finish() {
    const n = times.length
    times.sort((a, b) => a - b)
    return {
      clears: n,
      fastest,
      meanAV: n ? sum / n : null,
      medianAV: n ? (times[(n - 1) >> 1] + times[n >> 1]) / 2 : null,
      slowestAV: n ? times[n - 1] : null,
    }
  }
  return { add, finish }
}

function health() {
  let count = 0,
    remaining = 0,
    ratios = 0,
    av = 0
  let closest: HealthRecord | undefined
  return {
    add(index: number, end: number, wipe: boolean, hp: number, boss?: Health) {
      const value = boss?.remaining ?? hp
      count++
      remaining += value
      av += end
      if (boss) ratios += value / boss.total
      if (
        !closest ||
        value < closest.remaining ||
        (value === closest.remaining && index < closest.index)
      )
        closest = { index, av: end, wipe, remaining: value, ...boss }
    },
    finish(boss: boolean) {
      if (!count || !closest) return
      return {
        count,
        boss,
        closest,
        meanRemaining: remaining / count,
        meanRatio: boss ? ratios / count : null,
        meanEndAV: av / count,
      }
    },
  }
}

// 一个关卡中如果只有部分样本见到主首领，不能拿全场存活敌人的总血量混算首领均值。
function progress() {
  const all = health(),
    body = health()
  return {
    add(index: number, c: Finish) {
      all.add(index, c.endAV, c.defeat && !c.mechanicLoss, c.remainingHP)
      if (c.bossProgress)
        body.add(index, c.endAV, c.defeat && !c.mechanicLoss, c.remainingHP, c.bossProgress)
    },
    finish() {
      const total = all.finish(false),
        boss = body.finish(true)
      return boss && boss.count === total?.count ? boss : total
    },
  }
}
export function createOutcome(cfg: Config) {
  const stage = getStage(cfg.encounter?.challenge)
  if (!cfg.encounter || stage?.ratingTarget) return
  const rule = cfg.encounter.moc ? 'moc' : stage?.peak ? 'peak' : undefined
  const clear = timing(),
    early = timing(),
    failures = progress(),
    miss = health()
  const wipes = progress(),
    timeouts = progress(),
    mechanisms = progress()
  let samples = 0,
    flawless = 0,
    earlyDefeats = 0
  let bestTurn: RecordTime | undefined
  function add(index: number, c: Finish) {
    samples++
    const av = c.clearAV
    if (av !== null) {
      clear.add(index, av, c.spentCycles)
      if (c.alive) flawless++
      if (
        !bestTurn ||
        c.spentCycles < bestTurn.cycles ||
        (c.spentCycles === bestTurn.cycles &&
          (av < bestTurn.av || (av === bestTurn.av && index < bestTurn.index)))
      )
        bestTurn = { index, av, cycles: c.spentCycles }
    } else {
      failures.add(index, c)
      const reason = c.mechanicLoss ? mechanisms : c.defeat ? wipes : timeouts
      reason.add(index, c)
    }
    if (rule) {
      if (av === null && c.defeat && (rule === 'moc' ? c.spentCycles === 0 : kingRounds(c.endAV) === 0))
        earlyDefeats++
      if (av !== null && (rule === 'moc' ? c.spentCycles === 0 : kingRounds(av) === 0))
        early.add(index, av, c.spentCycles)
      else if (rule === 'peak' && c.bossAtZero)
        miss.add(
          index,
          Math.min(c.endAV, kingFirstRound),
          c.defeat && !c.mechanicLoss && c.endAV < kingFirstRound,
          0,
          c.bossAtZero,
        )
    }
  }
  function finish() {
    const wipe = wipes.finish(),
      timeout = timeouts.finish(),
      mechanic = mechanisms.finish()
    const zero = rule ? { rule, ...early.finish(), earlyDefeats, miss: miss.finish(true) } : undefined
    return {
      samples,
      ...clear.finish(),
      bestTurn,
      flawless,
      zero,
      wipes: wipe?.count ?? 0,
      timeouts: timeout?.count ?? 0,
      mechanicLosses: mechanic?.count ?? 0,
      failure: failures.finish(),
      reasons: { wipe, timeout, mechanic },
    }
  }
  return { add, finish }
}
export type Outcome = ReturnType<NonNullable<ReturnType<typeof createOutcome>>['finish']>
export type Progress = NonNullable<Outcome['failure']>
