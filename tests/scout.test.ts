import assert from 'node:assert/strict'
import test from 'node:test'
import { type Lineup } from '../src/engine/lineups'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { type Shot, type shot } from '../scripts/boardRound'
import { Groups, enumerate, propose, rosterKey, validatePool } from '../scripts/scoutGroups'
import { scout, initialVariants, pilotSample, realSample } from '../scripts/scoutSearch'
import { holdOut, hiddenBenchmark, compareSearch } from '../scripts/scoutBenchmark'
import { teamOutfits } from '../src/engine/benchKits'

const start = propose(['1510', '1004', '1313', '1414'])
const extra = ['1224', '1512']
const pool = [...start.team, ...extra]
const wanted = propose(['1510', '1414', '1224', '1512'])
const request = {
  node: 'hall-1037-upper',
  tier: 1,
  pool,
  required: ['1510'],
  source: [start],
  budget: 200,
}

const fixture: typeof shot = (l, g, o, node, sample, choice, optimistic): Shot => {
  const best = rosterKey(l.team) === rosterKey(wanted.team) && o['1510'] === 'active'
  const pass = best || optimistic
  return {
    sample,
    bestAV: pass ? (optimistic ? (best ? 1 : 10) : 92) : null,
    bestTurn: pass ? 0 : null,
    damage300: best ? 6000 : 1000,
    score: null,
    intact: !!pass,
    wipe: !pass,
    kills: pass ? 1 : 0,
  }
}

test('定向六选四完整覆盖单换和双换，遵守必选、互斥与站位', () => {
  const groups = new Groups(pool, [], [start], 1, 0, 'directed')
  const next = groups.next([])!
  assert.deepEqual(next.seed, start.team)
  assert.deepEqual(next.extra, extra)
  assert.equal(next.teams.length, 15)
  assert.equal(next.teams.filter((team) => extra.every((id) => team.includes(id))).length, 6)
  assert.equal(groups.next([]), undefined)
  const aliases = [...pool, '1001']
  const expected = [...enumerate(aliases, ['1510'])]
  assert.equal(expected.length, 16)
  assert.ok(expected.every((t) => t[0] === '1510' && !(t.includes('1001') && t.includes('1224'))))
  assert.throws(() => validatePool(aliases, ['1001', '1224']), /必选/)
  assert.throws(() => validatePool([...pool, '1224'], []), /候选/)
})

test('先试关键配装，再验证双换。乐观样本不得进入发现成绩', () => {
  const outfits = initialVariants(wanted, 1, teamOutfits(wanted, '高'))
  assert.ok(outfits.some((o) => o['1510'] === 'active'))
  assert.ok(outfits.some((o) => o['1510'] === 'energy'))
  const runs: number[] = []
  const result = scout(request, (...args) => {
    runs.push(args[4])
    return fixture(...args)
  })
  assert.equal(result.stats.teams, 10)
  assert.equal(result.stats.doubleSwaps, 3)
  assert.equal(result.stats.runs, runs.length)
  assert.ok(runs.includes(pilotSample))
  assert.ok(result.verified.every((v) => v.trials.every((t) => t.sample >= realSample)))
  assert.equal(result.best.best.bestAV, 92)
  assert.equal(result.best.roles['1510'], 'active')
  assert.deepEqual(result.candidates, [wanted])
  assert.deepEqual(
    result.verified.map((v) => v.line.id).length,
    new Set(result.verified.map((v) => v.line.id)).size,
  )
  const short = scout({ ...request, budget: 1 }, fixture)
  assert.equal(short.stats.pending, 1)
  assert.deepEqual(short.candidates, [])
  assert.equal(short.stats.runs, 0)
})

test('隐藏队的换位、其他档记录和原始分数同时隔离，裁判复测开销单列', () => {
  const alias: Lineup = { ...wanted, id: 'alternate-id', team: ['1510', '1224', '1512', '1414'] }
  const row = (l: Lineup, av: number): SeasonRow => ({
    id: l.id,
    clear: 6,
    zero: 6,
    flawless: 6,
    roles: { '1510': 'active' },
    candidates: 2,
    sample: 0,
    bestTurn: 0,
    bestAV: av,
    score: null,
    damage300: 8000,
  })
  const rows = [row(wanted, 3), row(alias, 4), row(start, 120)]
  const history: SeasonSnapshot = {
    id: request.node,
    samples: 6,
    version: 'fixture',
    rows: [rows, rows, rows, rows],
    runs: 72,
  }
  const ask = { ...request, source: [start, wanted, alias], history }
  const { hidden, blind } = holdOut(ask, 1)
  assert.equal(hidden[0].line.id, wanted.id)
  assert.deepEqual(
    blind.source.map((l) => l.id),
    [start.id],
  )
  assert.deepEqual(
    blind.history.rows.map((group) => group.map((row) => row.id)),
    [[], [start.id], [], []],
  )
  assert.deepEqual(blind.history.rows[1][0].roles, {})
  const result = hiddenBenchmark(ask, 1, fixture)
  assert.equal(result.recoveryRate, 1)
  assert.equal(result.cases[0].original?.bestAV, 92)
  assert.equal(result.cases[0].recovered?.bestAV, 92)
  assert.equal(result.judgeRuns, 12)
  assert.ok(result.results.stats.runs <= request.budget)
})

test('小池对照给四种策略相同场次上限；只比较有真实记录的组合', () => {
  const report = compareSearch({ ...request, budget: 30 }, fixture)
  assert.equal(report.legal, 10)
  assert.equal(report.reference.stats.teams, 10)
  assert.equal(report.reference.stats.optimistic, 0)
  assert.ok(report.reference.stats.real > 20)
  assert.deepEqual(
    report.methods.map((m) => m.method),
    ['five', 'random', 'full', 'directed'],
  )
  assert.ok(
    report.methods.every(
      (r) => r.stats.runs <= 30 && r.stats.real + r.stats.optimistic === r.stats.runs,
    ),
  )
  const guarded = scout({ ...request, avoid: ['1001'] }, fixture)
  assert.ok(guarded.screened.every((t) => !t.includes('1224')))
  assert.equal(guarded.candidates.length, 0)
})

test('定向复核优胜队的辅助先手分支，记录第一次找到四人的成本', () => {
  const team = ['1510', '1313', '1512', '1306']
  const baseline = scout({ ...request, pool: team, budget: 120, refine: false }, fixture)
  assert.equal(baseline.stats.refinements, 0)
  const report = scout({ ...request, pool: team, budget: 120 }, (...args) => {
    const shot = fixture(...args)
    const boost = !args[6] && args[2]['1306'] === 'eagle-first'
    return { ...shot, bestTurn: 0, bestAV: boost ? 80 : 120, intact: true, wipe: false }
  })
  assert.equal(report.stats.teams, 1)
  assert.ok(report.stats.refinements > 0)
  assert.equal(report.best.best.bestAV, 80)
  assert.ok(report.best.cost < report.stats.runs)
  assert.equal(report.verified.length, 1)
})
