import { bestRecord, compareLocal, scopes, type TestRow } from './boxGuide'
import { getStage } from './stages'
import { guidePlan } from './boxSearch'
import { trialStatus } from './boxGuideEvidence'
import type { PersonalBox } from './personalBox'
import type { SeasonTarget } from './seasonTargets'
export function isPlight(t: SeasonTarget) {
  return t.mode === 'king' && getStage(t.id)?.peak?.role === 'plight'
}
export type FarmPlan = {
  rows: TestRow[]
  sample: number
  count: number
  hits: number
  wins: number
  score: number
  turns: number
  won: boolean
}
export function farmPlan(
  box: PersonalBox,
  targets: SeasonTarget[],
  rows: TestRow[],
): FarmPlan | undefined {
  const lists = targets.map((t) =>
    rows.filter((r) => r.stage === t.id && r.trials.length >= scopes.quick.samples),
  )
  if (!targets.length || lists.some((l) => !l.length)) return
  if (targets.length === 1) {
    const target = targets[0]
    const row = lists[0].sort(
      (a, b) => b.trials.length - a.trials.length || compareLocal(target, a, b),
    )[0]
    const { score, bestTurn, bestAV, sample } = bestRecord(row, target)
    return {
      rows: [row],
      sample,
      score: score ?? 0,
      turns: bestTurn ?? 0,
      won: bestAV !== null,
      count: row.trials.length,
      wins: row.trials.filter((t) => t[2] !== null).length,
      hits: row.trials.filter((t) => trialStatus(target, t) === 'pass').length,
    }
  }
  const joint = guidePlan(targets, lists, box)
  if (!joint) return
  const { best, count, hits, wins } = joint.summary
  return {
    rows: joint.keys.map((key, i) => lists[i].find((r) => r.key === key)!),
    count,
    hits,
    wins,
    sample: best.sample,
    score: best.score,
    turns: best.turns,
    won: best.won,
  }
}

// 同场全部清场才有整套用时。没有清场记录的分路不能按零行动值累计。
export function planAV(p: FarmPlan, sample = p.sample) {
  let total = 0
  for (const row of p.rows) {
    const av = row.trials[sample]?.[2]
    if (av == null) return null
    total += av
  }
  return total
}

// 同一编号下两套各自的主要指标。达标次数、整套峰值和各路详情仍按各自的原始成绩展示。
export function pairedResults(nodes: SeasonTarget[], a: FarmPlan, b: FarmPlan) {
  const first = nodes[0]
  const metric = (p: FarmPlan, i: number) => {
    const parts = p.rows.map((r) => r.trials[i])
    if (first.mode === 'moc' || first.maxScore === 1) {
      if (parts.some((t) => t[2] === null)) return -Infinity
      return -parts.reduce((sum, t) => sum + (first.mode === 'moc' ? t[1]! : t[2]!), 0)
    }
    return parts.reduce((sum, t) => sum + (t[0] ?? 0), 0)
  }
  let better = 0,
    worse = 0
  const count = Math.min(a.count, b.count)
  for (let i = 0; i < count; i++) {
    const before = metric(a, i),
      after = metric(b, i)
    let change = after === before ? 0 : after > before ? 1 : -1
    if (!change && (first.mode === 'pf' || first.mode === 'moc' || first.mode === 'king')) {
      const x = planAV(a, i),
        y = planAV(b, i)
      if (x != null && y != null) change = +(x - y).toFixed(1)
    }
    if (change > 0) better++
    if (change < 0) worse++
  }
  return { better, worse, same: count - better - worse, count }
}
