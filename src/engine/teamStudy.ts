import { softTargets } from './budget'
import { inDamageWindow } from './math'
import type { Config } from './model'
import { summary, critical95 } from './search'
import type { StudySample } from './studyBudget'

import { difference, type Metric, type TeamGoal } from './teamRanking'
export { difference, metrics, type TeamGoal } from './teamRanking'

function sampleValue(x: StudySample, key: Metric) {
  if (key === 'win') return Number(x.clear !== null)
  if (key === 'zero') return Number(x.clear !== null && inDamageWindow(x.clear))
  if (key === 'clearAV') return x.clear == null ? undefined : -x.clear
  return x[key] ?? 0
}

// 同一编号下逐对相减。双方都过关时才比较通关 AV，避免用超时上限冒充通关时间。
function comparison(a: StudySample[], b: StudySample[], metric: Metric) {
  let n = 0,
    mean = 0,
    square = 0,
    wins = 0,
    losses = 0
  for (let i = 0; i < a.length; i++) {
    const x = sampleValue(a[i], metric),
      y = sampleValue(b[i], metric)
    if (x == null || y == null) continue
    const d = x - y
    if (d > 1e-7) wins++
    else if (d < -1e-7) losses++
    const gap = d - mean
    mean += gap / ++n
    square += gap * (d - mean)
  }
  const margin = n > 1 ? critical95(n - 1) * Math.sqrt(Math.max(0, square) / (n * (n - 1))) : null
  return {
    metric,
    n,
    wins,
    losses,
    mean,
    margin,
    uncertain: n < softTargets.study || margin == null || Math.abs(mean) <= margin,
  }
}

// 加金和候选组队必须用同一套目标、判平规则、样本配对与统计口径。
export function teamStudy(configs: Config[], rows: Map<number, StudySample[]>, goal: TeamGoal) {
  const n = rows.get(0)?.length ?? 0
  if (!n || !configs.length) throw Error('没有可以比较的完整样本。')
  const states = configs.map((config, index) => {
    const series = rows.get(index)
    if (!series || series.length !== n) throw Error('队伍对照样本没有对齐。')
    const stats = {
      ...summary(series),
      flawless: series.filter((s) => s.clear !== null && s.alive).length / n,
      zeroAlive:
        series.filter((s) => s.clear !== null && s.alive && inDamageWindow(s.clear)).length / n,
      zero: series.filter((s) => s.clear !== null && inDamageWindow(s.clear)).length / n,
    }
    const units = config.team.map(() => ({ turns: 0, ults: 0, damage: 0 }))
    for (const sample of series)
      if (sample.teamTotals) {
        for (const [i, t] of sample.teamTotals.entries()) {
          units[i].turns += t.turns / n
          units[i].ults += t.ults / n
          units[i].damage += t.damage / n
        }
      }
    return { team: config.team, stats, units }
  })
  const compare = (a: number, b: number, selected: TeamGoal = goal) =>
    difference(states[a].stats, states[b].stats, selected)
  const best = (list: number[]) => list.reduce((w, i) => (compare(i, w).delta > 0 ? i : w))
  const pair = (a: number, b: number, selected: TeamGoal = goal) => {
    const { key, delta } = compare(a, b, selected)
    const diff = comparison(rows.get(a)!, rows.get(b)!, key)
    // 通关用时的排序取各自过关均值，配对胜负仅在共同过关的编号上计数。
    // 过关样本集合不同或方向相反时，不能把差异解释为稳定领先。
    const differentClears = key === 'clearAV' && diff.n !== Math.round(states[a].stats.win * n)
    return { ...diff, delta, uncertain: diff.uncertain || differentClears || diff.mean * delta <= 0 }
  }
  return { n, states, compare, pair, best }
}
