// 只读已发布的逐场成绩。各玩法只有一个赛期时，用重分样本做压力测试，不向退役名册写记录。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lineupById } from '../src/engine/lineups'
import { meets } from '../src/engine/seasonLife'
import { recommendSeason, type SeasonPlan } from '../src/engine/seasonPlans'
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { getStage } from '../src/engine/stages'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { benchSamples, boardTiers, pressureStages } from '../src/engine/teamBench'
import { comparePriority } from '../src/engine/rush'
import { baseStages, pilotCount } from './boardRound'

const directory = process.argv[2] ?? 'public/season'
assert.equal(benchSamples, 6, '样本数改变后需要重新制定验证划分')
const full = [0, 1, 2, 3, 4, 5]
const pairs = [
  [0, 1],
  [2, 3],
  [4, 5],
]
const folds = [
  { train: [[0], [2], [4]], test: [1, 3, 5] },
  { train: [[1], [3], [5]], test: [0, 2, 4] },
]
type ModeName = SeasonTarget['mode']
function read(target: SeasonTarget) {
  const s: SeasonSnapshot = JSON.parse(readFileSync(join(directory, target.id + '.json'), 'utf8'))
  assert.equal(s.id, target.id)
  assert.equal(s.samples, benchSamples)
  assert.equal(s.rows.length, boardTiers.length)
  for (const rows of s.rows) assert.equal(rows.length, new Set(rows.map((r) => r.id)).size)
  return s
}
function complete(row: SeasonRow | undefined) {
  return (
    !!row &&
    !row.pending &&
    !row.screened &&
    row.tested === undefined &&
    (row.samples ?? benchSamples) === benchSamples &&
    row.trials?.length === benchSamples &&
    row.trials.every((r) => Array.isArray(r) && r.length === 4)
  )
}

// 重新编号后只读指定样本。快照没有逐场 300 AV 伤害，不能借用其他组的最大伤害破平。
function subset(target: SeasonTarget, row: SeasonRow, ids: number[]): SeasonRow {
  const trials = ids.map((i) => row.trials![i])
  const records = trials.map(([score, bestTurn, bestAV], sample) => ({
    score,
    bestTurn,
    bestAV,
    sample,
    damage300: 0,
  }))
  const best = records.reduce((a, b) => (seasonOrder(target, a, b) <= 0 ? a : b))
  const alternatives = row.alternatives?.filter(complete).map((r) => subset(target, r, ids))
  return {
    ...row,
    ...best,
    alternatives,
    trials,
    samples: ids.length,
    clear: trials.filter((r) => r[2] !== null).length,
    zero: trials.filter((r) => r[2] !== null && r[1] === 0).length,
    flawless: trials.filter((r) => r[2] !== null && r[3]).length,
  }
}

const source = seasonTargets.map(read)
function study(mode: ModeName, tier: number) {
  const targets = seasonTargets.filter((t) => t.mode === mode)
  const data = source.filter((s) => targets.some((t) => t.id === s.id))
  const maps = data.map((s) => new Map(s.rows[tier].map((r) => [r.id, r])))
  const observed = new Set(maps.flatMap((m) => [...m.keys()]))
  const omitted = { unknownTeam: 0, absentNode: 0, incomplete: 0, noTrials: 0 }
  const eligible = [...observed].filter((id) => {
    const rows = maps.map((m) => m.get(id))
    if (!lineupById.has(id)) omitted.unknownTeam++
    else if (rows.some((r) => !r)) omitted.absentNode++
    else if (
      rows.some(
        (r) =>
          r!.pending ||
          r!.screened ||
          r!.tested !== undefined ||
          (r!.samples ?? benchSamples) !== benchSamples,
      )
    )
      omitted.incomplete++
    else if (!rows.every(complete)) omitted.noTrials++
    else return true
    return false
  })
  assert.ok(eligible.length, mode + ' 档位 ' + tier + ' 缺少完整逐场数据')
  const workload = new Map(
    [...observed].map((id) => {
      let n = 0
      targets.forEach((t, i) => {
        // 混沌上下半已在常规评分时同时结算，只退役展示不能省去其模拟。
        if (pressureStages.some((x) => x === t.id) || !maps[i].has(id)) return
        const choices = getStage(t.id)?.choices?.filter((c) => c.key !== 'none').length || 1
        n += pilotCount * (maps[i].get(id)!.candidates + choices - 1) + benchSamples - pilotCount
      })
      return [id, n]
    }),
  )
  const cost = (ids: Iterable<string>) => [...ids].reduce((n, id) => n + workload.get(id)!, 0)
  const coreRuns =
    mode === 'moc'
      ? [...maps[0].values()].reduce(
          (n, row) => n + row.candidates * baseStages.length * benchSamples,
          0,
        )
      : 0
  const groups = mode === 'king' ? [3] : [2, 3]
  const cache = new Map<string, ReturnType<typeof evaluate>>()
  let primarySolves = 0,
    backupSolves = 0
  function evaluate(ids: number[], exclude?: Set<string>) {
    const pass = new Set<string>()
    const kept = new Set<string>()
    const backup = new Set<string>()
    const snaps = data.map((s, i) => {
      const rows = eligible
        .filter((id) => !exclude?.has(id))
        .map((id) => {
          const row = subset(targets[i], maps[i].get(id)!, ids)
          if (meets(targets[i], row)) pass.add(id)
          return row
        })
      return { ...s, samples: ids.length, rows: s.rows.map((_, g) => (g === tier ? rows : [])) }
    })
    const plans: (SeasonPlan | undefined)[] = []
    for (const n of groups)
      for (const bias of ['rush', 'steady'] as const) {
        const plan = recommendSeason(targets.slice(0, n), snaps.slice(0, n), tier, bias)
        plans.push(plan)
        if (!exclude && ids.length <= 2) primarySolves++
        if (!plan?.summary?.wins) continue
        for (const p of plan.picks) {
          kept.add(p.line.id)
          // 仅初判组试验扩展保护。留出检验使用统一的原始推荐标准。
          if (exclude || ids.length > 2) continue
          const blocked = snaps
            .slice(0, n)
            .map((s) => ({ ...s, rows: s.rows.map((rows) => rows.filter((r) => r.id !== p.line.id)) }))
          const reserve = recommendSeason(targets.slice(0, n), blocked, tier, bias)
          backupSolves++
          if (reserve?.summary?.wins) for (const q of reserve.picks) backup.add(q.line.id)
        }
      }
    return { pass, kept, backup, plans }
  }
  function evaluateOnce(ids: number[]) {
    const key = ids.join(',')
    if (!cache.has(key)) cache.set(key, evaluate(ids))
    return cache.get(key)!
  }
  function compare(blocks: number[][], holdout: number[], expand = false) {
    assert.equal(blocks.length, 3)
    const prior = blocks.map(evaluateOnce)
    const below = eligible.filter((id) => prior.every((p) => !p.pass.has(id)))
    const paused = new Set(
      below.filter((id) => prior.every((p) => !p.kept.has(id) && !(expand && p.backup.has(id)))),
    )
    const before = evaluateOnce(holdout)
    const after = evaluate(holdout, paused)
    const passed = [...paused].filter((id) => before.pass.has(id))
    const needed = [...paused].filter((id) => before.kept.has(id))
    const falseStops = new Set([...passed, ...needed])
    const loss = { plans: 0, successful: 0, lostPass: 0, lostGoal: 0, fewerWins: 0, worseBest: 0 }
    before.plans.forEach((p, i) => {
      const a = p?.summary,
        b = after.plans[i]?.summary
      if (!a) return
      loss.plans++
      if (!a.wins) return
      loss.successful++
      if (!b?.wins) loss.lostPass++
      if (a.hits && !b?.hits) loss.lostGoal++
      if (a.wins > (b?.wins ?? 0)) loss.fewerWins++
      if (!b || comparePriority(a.best.rank, b.best.rank) < 0) loss.worseBest++
    })
    return {
      below: below.length,
      protected: below.length - paused.size,
      paused: paused.size,
      saved: cost(paused),
      passed: passed.length,
      needed: needed.length,
      falseStops: falseStops.size,
      examples: [...falseStops].slice(0, 6),
      ...loss,
    }
  }
  return {
    mode,
    tier,
    observed: observed.size,
    eligible: eligible.length,
    omitted,
    excluded: observed.size - eligible.length,
    nodeRuns: cost(observed),
    eligibleNodeRuns: cost(eligible),
    coreRuns,
    stress: compare(pairs, full),
    holdout: folds.map(({ train, test }) => compare(train, test)),
    expandedStress: compare(pairs, full, true),
    expandedHoldout: folds.map(({ train, test }) => compare(train, test, true)),
    primarySolves,
    backupSolves,
  }
}

const rows = (['moc', 'pf', 'as', 'king'] as const).flatMap((mode) =>
  boardTiers.map((tier) => study(mode, tier)),
)
function totals(values: typeof rows) {
  const combined = (items: (typeof rows)[number]['stress'][]) => {
    const result: Record<string, number> = {}
    for (const r of items)
      for (const [name, v] of Object.entries(r))
        if (typeof v === 'number') result[name] = (result[name] ?? 0) + v
    return result
  }
  const sum = (fn: (row: (typeof rows)[number]) => number) => values.reduce((n, row) => n + fn(row), 0)
  return {
    eligible: sum((r) => r.eligible),
    excluded: sum((r) => r.excluded),
    omitted: {
      unknownTeam: sum((r) => r.omitted.unknownTeam),
      absentNode: sum((r) => r.omitted.absentNode),
      incomplete: sum((r) => r.omitted.incomplete),
      noTrials: sum((r) => r.omitted.noTrials),
    },
    nodeRuns: sum((r) => r.nodeRuns),
    eligibleNodeRuns: sum((r) => r.eligibleNodeRuns),
    coreRuns: sum((r) => r.coreRuns),
    stress: combined(values.map((r) => r.stress)),
    holdout: combined(values.flatMap((r) => r.holdout)),
    expandedStress: combined(values.map((r) => r.expandedStress)),
    expandedHoldout: combined(values.flatMap((r) => r.expandedHoldout)),
    primarySolves: sum((r) => r.primarySolves),
    backupSolves: sum((r) => r.backupSolves),
  }
}
console.log(
  JSON.stringify(
    {
      method: 'single-season-stress-only',
      pairs,
      folds,
      source: source.map(({ id, version, stamp }) => ({ id, version, stamp })),
      totals: totals(rows),
      modes: Object.fromEntries(
        [...new Set(rows.map((r) => r.mode))].map((m) => [m, totals(rows.filter((r) => r.mode === m))]),
      ),
      tiers: Object.fromEntries(boardTiers.map((t) => [t, totals(rows.filter((r) => r.tier === t))])),
      rows,
    },
    null,
    2,
  ),
)
