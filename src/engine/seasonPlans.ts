import { limitedCones } from './stock'
import { identity } from './model'
import { lineupById as teams, type Lineup } from './lineups'
import { asStarGoals } from './challengeAS'
import { pfStage } from './challengePF'
import { comparePriority } from './rush'
import type { SeasonRow, SeasonSnapshot, SeasonTrial } from './seasonRanking'
import type { SeasonTarget } from './seasonTargets'

export type PlanBias = 'rush' | 'steady'
export type PlanEntry = {
  line: Lineup
  row: SeasonRow
  target: SeasonTarget
  samples: number
  limited?: string[]
  alternate?: boolean
}
export function planRules(targets: SeasonTarget[]) {
  const last = targets[targets.length - 1]
  const n = targets.length
  const pf = last.mode === 'pf' ? pfStage(last.id) : undefined
  const full =
    last.mode === 'as'
      ? asStarGoals(n === 3).stars[2]
      : last.mode === 'pf'
        ? pf!.starScores[2]
        : last.mode === 'king'
          ? targets.reduce((a, t) => a + (t.maxScore ?? 3), 0)
          : n === 3
            ? 15
            : 10
  return { mode: last.mode, full, pass: pf?.clearScore ?? 0 }
}
type Rules = ReturnType<typeof planRules>

// 各场同号才可以相加。缺失的号码不复制其他场的成绩。
function groupAt({ mode, full, pass }: Rules, parts: SeasonTrial[], sample: number) {
  const score = parts.reduce((s, p) => s + (p[0] ?? 0), 0)
  const turns = parts.reduce((s, p) => s + (p[1] ?? 0), 0)
  const cleared = parts.filter((t) => t[2] !== null).length
  const av = parts.reduce((s, p) => s + (p[2] ?? 0), 0)
  const won =
    mode === 'pf'
      ? score >= pass
      : cleared === parts.length && (mode !== 'moc' || turns < parts.length * 15)
  const reached = won && (mode === 'moc' ? turns <= full && parts.every((t) => t[3]) : score >= full)
  const rank = [
    Number(won),
    mode === 'pf' ? score : cleared,
    mode === 'moc' ? -turns : score,
    ...(mode === 'pf'
      ? [cleared, cleared === parts.length ? -av : 0]
      : [mode === 'king' && cleared !== parts.length ? 0 : -av]),
    Number(reached),
  ]
  return { parts, score, turns, av, won, reached, cleared, rank, sample }
}
export function summarizePlan(targets: SeasonTarget[], trials: SeasonTrial[][], start = 0) {
  if (!targets.length || targets.length !== trials.length || trials.some((t) => !t.length)) return
  const rules = planRules(targets)
  const count = Math.min(...trials.map((t) => t.length))
  let wins = 0,
    hits = 0,
    zero = 0,
    prism = 0
  let best: ReturnType<typeof groupAt> | undefined
  for (let k = 0; k < count; k++) {
    const result = groupAt(
      rules,
      trials.map((t) => t[k]),
      start + k,
    )
    if (result.won) wins++
    if (result.reached) {
      hits++
      if (
        targets.length === 3 &&
        ((rules.mode === 'moc' && result.turns <= 12) ||
          (rules.mode === 'pf' && result.score >= 99000) ||
          (rules.mode === 'as' && result.score >= 10200))
      )
        prism++
    }
    if (result.won && rules.mode === 'moc' && result.turns === 0) zero++
    if (!best || comparePriority(result.rank, best.rank) < 0) best = result
  }
  return { best: best!, wins, hits, count, zero, prism }
}

function series(p: PlanEntry): SeasonTrial[] {
  const r = p.row
  if (r.trials) return r.trials
  // 早期快照只有一场时，可以从该场直接读出四项。聚合数据无法还原整段序列。
  return p.samples === 1 ? [[r.score, r.bestTurn, r.bestAV, r.flawless ? 1 : 0]] : []
}
function peak(p: PlanEntry, trial?: SeasonTrial) {
  const {
    target: { mode },
    row: r,
  } = p
  const [score, turn, av] = trial ?? [r.score, r.bestTurn, r.bestAV]
  const clear = Number(av !== null)
  return [
    mode === 'pf' ? 0 : clear,
    mode === 'moc' ? -(turn ?? 0) : (score ?? 0),
    ...(mode === 'pf' ? [clear] : []),
    -(av ?? 0),
    r.clear / p.samples,
    r.flawless / p.samples,
    clear ? 0 : r.damage300,
  ]
}
function steady(p: PlanEntry) {
  const {
    row: r,
    target: { mode },
    samples: n,
  } = p
  const records = series(p)
  // 通关次数加一、总场次加二，减少 1/1 压过多场全过的情况。
  // 使用对数和作选队偏好，不把独立假设下的乘积展示为整组通关率。
  const clear = Math.log((1 + r.clear) / (n + 2))
  const values = records.map(([points, turn]) => (mode === 'moc' ? -(turn ?? 6) : (points ?? 0)))
  const conservative = values.length
    ? (Math.min(...values) + values.reduce((a, x) => a + x, 0) / n) / 2
    : mode === 'moc'
      ? -(r.bestTurn ?? 6)
      : (r.score ?? 0)
  const pace = records.length ? -records.reduce((a, x) => a + (x[2] ?? 0), 0) / n : -(r.bestAV ?? 0)
  // 虚构按总分过线，不能要求各节点消灭所有敌人。
  return [
    mode === 'pf' ? 0 : Number(r.clear > 0),
    mode === 'pf' ? 0 : clear,
    conservative,
    r.flawless / n,
    pace,
    r.damage300,
  ]
}

type Option = { p: PlanEntry; ids?: string[]; key: number[] }
// 只给尚有机会胜出的候选分配单份光锥。空数组表示队内冲突，跨样本仍不可用。
function resources(opt: Option, tier: number) {
  if (opt.ids) return opt.ids
  const { p } = opt
  const limited = limitedCones(p.line, tier, p.row.roles)
  p.limited = limited
  opt.ids =
    limited.length > 1 && new Set(limited).size !== limited.length
      ? []
      : [...p.line.team.map(identity), ...limited.map((id) => 'cone:' + id)]
  return opt.ids
}
function sum(a: number[], b: number[]) {
  return a.map((x, i) => x + b[i])
}
// 与 comparePriority(sum(sum(total, candidate), rest), best) 同序，提前剪枝不分配两组数组。
function canBeat(total: number[], candidate: number[], rest: number[], best: number[]) {
  for (let i = 0; i < total.length; i++) {
    const upper = total[i] + candidate[i] + rest[i]
    if (upper !== best[i]) return upper > best[i]
  }
  return false
}
function optimal(candidates: Option[][], tier: number, value: (p: PlanEntry) => number[] | undefined) {
  const lists = candidates.map((group) => {
    const list: Option[] = []
    for (const opt of group) {
      const key = value(opt.p)
      if (!key) continue
      opt.key = key
      list.push(opt)
    }
    return list.sort((a, b) => comparePriority(a.key, b.key) || (a.p.line.id < b.p.line.id ? -1 : 1))
  })
  if (lists.some((l) => !l.length)) return
  const zero = lists[0][0].key.map(() => 0)
  // 后续关均能取各自第一是乐观上界。已不能超过当前解时，后面的低分队也不必再查。
  const bounds: number[][] = [...lists.map(() => zero), zero]
  for (let i = lists.length - 1; i >= 0; i--) bounds[i] = sum(bounds[i + 1], lists[i][0].key)
  const chosen: Option[] = []
  let best: { picks: PlanEntry[]; key: number[] } | undefined
  function walk(i: number, total: number[]) {
    for (const opt of lists[i]) {
      if (best && !canBeat(total, opt.key, bounds[i + 1], best.key)) break
      const ids = resources(opt, tier)
      if (!ids.length || chosen.some((x) => ids.some((id) => x.ids!.includes(id)))) continue
      const key = sum(total, opt.key)
      chosen.push(opt)
      if (i + 1 === lists.length) {
        best = { picks: chosen.map((c) => c.p), key }
        chosen.pop()
        break
      }
      walk(i + 1, key)
      chosen.pop()
    }
  }
  walk(0, zero)
  return best
}

// 仅查询缺失的老记录，配装、成绩、样本数任一不符即留空。补录只用于显示，不改变选队排序。
export function trialKey(tier: number, { target, row: r, samples: n }: PlanEntry) {
  return JSON.stringify([
    target.id,
    tier,
    r.id,
    Object.entries(r.roles).sort(),
    r.choice,
    n,
    r.sample,
    r.bestAV,
    r.bestTurn,
    r.score,
    r.clear,
    r.flawless,
    r.damage300,
  ])
}

export type SeasonPlan = {
  picks: PlanEntry[]
  summary: ReturnType<typeof summarizePlan>
}

export function recommendSeason(
  targets: SeasonTarget[],
  snapshots: SeasonSnapshot[],
  tier: number,
  bias: PlanBias,
  locks: Record<string, string> = {},
  archive: Record<string, SeasonTrial[]> = {},
): SeasonPlan | undefined {
  if (!targets.length || targets.some((t, i) => t.id !== snapshots[i]?.id)) return
  const candidates = targets.map((target, i) => {
    const entries: Option[] = []
    const data = snapshots[i]
    for (const row of data.rows[tier] ?? []) {
      const line = teams.get(row.id)
      if (!line || (locks[target.id] && locks[target.id] !== row.id)) continue
      for (const variant of [row, ...(row.alternatives ?? [])]) {
        entries.push({
          p: {
            line,
            row: variant,
            target,
            samples: variant.samples ?? data.samples,
            alternate: variant !== row,
          },
          key: [],
        })
      }
    }
    return entries
  })
  if (candidates.some((l) => !l.length)) return
  // 不合法的旧配装缺少明细时，不能迫使其他队改用聚合成绩。
  const complete = candidates.every((list) =>
    list.every((o) => o.p.row.trials || o.p.samples === 1 || !resources(o, tier).length),
  )
  let winner: ReturnType<typeof optimal>
  // 有逐场数据时，冲分要按每个编号分别求合法最优，避免将不同场次的峰值直接拼接。
  if (complete && bias === 'rush') {
    let exact: ReturnType<typeof optimal>
    const n = Math.min(...candidates.map((l) => Math.max(...l.map(({ p }) => p.samples))))
    for (let i = 0; i < n; i++) {
      const choice = optimal(candidates, tier, (p) =>
        i < p.samples ? peak(p, series(p)[i]) : undefined,
      )
      if (choice && (!exact || comparePriority(choice.key, exact.key) < 0)) exact = choice
    }
    winner = exact
  } else winner = optimal(candidates, tier, bias === 'steady' ? steady : peak)
  if (!winner) return
  const picks = winner.picks
  const summary = summarizePlan(
    targets,
    picks.map((p) => {
      const observed = series(p)
      return observed.length ? observed : (archive[trialKey(tier, p)] ?? [])
    }),
  )
  // 有时各关的成功编号恰好错开。稳定方案没有一次共同通关时，保留已观察到通关的组合。
  if (bias === 'steady' && complete && summary && !summary.wins) {
    const passed = recommendSeason(targets, snapshots, tier, 'rush', locks, archive)
    if (passed?.summary?.wins) return passed
  }
  return { picks, summary }
}
