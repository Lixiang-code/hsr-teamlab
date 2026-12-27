// 只在离线更新时跑。每个节点可独立重建；样本比较使用相同的种子和编号。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { lineups, type Lineup } from '../src/engine/lineups'
import { resolve, version } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { stageSetup } from '../src/engine/stageSetup'
import { getStage } from '../src/engine/stages'
import { kingRounds } from '../src/engine/challengeKing'
import {
  benchGrades,
  benchSamples,
  benchSeed,
  buildParty,
  pressureStages,
} from '../src/engine/teamBench'
import { teamOutfits, type Outfit } from '../src/engine/benchKits'
import { winningLine, picks } from '../src/engine/benchWinners'
import type { BenchData } from '../src/engine/teamBench'
import { seasonChoices, seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { savedTrials, trialSeries } from './boardAggregate'
import {
  seasonOrder,
  type SeasonRow,
  type StageRecord,
  type SeasonSnapshot,
} from '../src/engine/seasonRanking'

const pilots = 2
const cache = process.env.SEASON_CACHE
if (cache) mkdirSync(cache, { recursive: true })
const directory = new URL('../public/season/', import.meta.url)
const total = Number(process.env.PARTS ?? 1),
  part = Number(process.env.PART ?? 0)
assert.ok(Number.isInteger(total) && Number.isInteger(part) && total > 0 && part >= 0 && part < total)
if (total > 1) assert.ok(cache, '分片汇总需要 SEASON_CACHE')
const requested = process.env.SEASON_NODES?.split(',')
const selected = seasonTargets.filter((t) => !requested || requested.includes(t.id))
assert.ok(selected.length && (!requested || requested.length === selected.length), '请核对赛期节点编号')
const index = new Set(lineups.map((l) => l.id))
assert.equal(index.size, lineups.length)
type Sample = StageRecord & { intact: boolean }
type Result = { row: SeasonRow; runs: number }

function simulate(target: SeasonTarget, l: Lineup, g: number, roles: Outfit, choice?: string) {
  const cfg = buildParty({ ...l, roles }, target.id, benchGrades[g])
  const input = choice ? stageSetup(cfg, target.id, choice) : cfg
  const team = input.team.map(resolve),
    plan = optimize(input, team)
  const records: Sample[] = []
  function one(sample: number): Sample {
    const sim = run(input, team, plan, sample, false)
    const battle = sim.combat!
    const bestAV = battle.clearAV
    const bestTurn =
      bestAV === null
        ? null
        : target.mode === 'moc'
          ? battle.spentCycles
          : target.mode === 'king'
            ? kingRounds(bestAV)
            : null
    assert.ok(Number.isFinite(sim.damage300))
    return {
      sample,
      bestAV,
      bestTurn,
      score: battle.stageScore ?? null,
      damage300: sim.damage300,
      intact: battle.alive,
    }
  }
  return { roles, choice, one, records }
}

// 上下半和既有实关共用六场全测，取同一份数据，避免两页给出不同答案。
let bench: BenchData | undefined
function pressure(target: SeasonTarget, l: Lineup, g: number, i: number): Result {
  bench ??= JSON.parse(
    readFileSync(new URL('../public/team-scores.json', import.meta.url), 'utf8'),
  ) as BenchData
  assert.equal(bench.stamp, picks.stamp)
  const trial = bench.rows.find((row) => row.id === l.id)!.tiers[g].pressure[i]
  const roles = winningLine(l, g, target.id).roles ?? {}
  const best = simulate(target, l, g, roles).one(trial.sample!)
  assert.equal(best.bestAV, trial.turnAV)
  assert.equal(best.bestTurn, trial.bestTurn)
  const { intact, ...record } = best
  return {
    runs: 1,
    row: {
      ...record,
      id: l.id,
      roles,
      candidates: teamOutfits(l, benchGrades[g]).length,
      clear: trial.clear,
      zero: trial.zero,
      flawless: trial.flawless,
      ...savedTrials(trial),
      ...(trial.samples === undefined ? {} : { samples: trial.samples }),
    },
  }
}
function compute(target: SeasonTarget, l: Lineup, g: number): Result {
  const half = pressureStages.findIndex((s) => s === target.id)
  if (half >= 0) return pressure(target, l, g, half)
  const kits = teamOutfits(l, benchGrades[g])
  const choices = seasonChoices(target, l)
  let runs = 0
  function best(records: Sample[]) {
    return records.reduce((a, b) => (seasonOrder(target, a, b) <= 0 ? a : b))
  }
  type Attempt = ReturnType<typeof simulate>
  function more(a: Attempt, n: number) {
    while (a.records.length < n) {
      a.records.push(a.one(a.records.length))
      runs++
    }
    return a
  }
  function better(a: Attempt, b: Attempt) {
    return seasonOrder(target, best(a.records), best(b.records)) <= 0 ? a : b
  }
  // 先固定一个契合队伍的增益，所有分支都试前两场。再固定入选配装比较其它增益。
  // 初筛样本保留在最终六场内，保证录到的一次成功不会因复核而消失。
  let winner = kits
    .map((roles) => more(simulate(target, l, g, roles, choices[0]), pilots))
    .reduce(better)
  for (const choice of choices.slice(1)) {
    winner = better(winner, more(simulate(target, l, g, winner.roles, choice), pilots))
  }
  const { records, roles, choice } = more(winner, benchSamples)
  const { intact, ...record } = best(records)
  const passed = records.filter((r) => r.bestAV !== null)
  const row: SeasonRow = {
    ...record,
    id: l.id,
    roles,
    ...(choice ? { choice } : {}),
    candidates: kits.length,
    clear: passed.length,
    zero: passed.filter((r) => r.bestTurn === 0).length,
    flawless: passed.filter((r) => r.intact).length,
    ...trialSeries(records),
  }
  return { row, runs }
}
function evaluateNode(target: SeasonTarget, line: Lineup, g: number): Result {
  if (!cache || pressureStages.some((s) => s === target.id)) return compute(target, line, g)
  const path = cache + '/' + target.id + '-' + line.id + '-' + g + '.json'
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        'season-1',
        version,
        benchSamples,
        benchSeed,
        pilots,
        target,
        getStage(target.id),
        line.team,
        line.ex,
        benchGrades[g],
        teamOutfits(line, benchGrades[g]),
        seasonChoices(target, line),
      ]),
    )
    .digest('hex')
  if (existsSync(path)) {
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    if (saved.fingerprint === fingerprint) return saved.result
  }
  if (process.env.SEASON_REQUIRE_CACHE) throw Error('缺少赛期数据 ' + path)
  const result = compute(target, line, g)
  const tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify({ fingerprint, result }))
  renameSync(tmp, path)
  return result
}
for (const t of selected) {
  let runs = 0
  const rows = benchGrades.map((_, g) =>
    lineups.flatMap((l, i) => {
      if ((i * benchGrades.length + g) % total !== part) return []
      const result = evaluateNode(t, l, g)
      runs += result.runs
      if (i % 25 === 0) console.log(t.id, g, i, l.id, runs)
      return [result.row]
    }),
  )
  if (total === 1) {
    const stamp = createHash('sha256')
      .update(JSON.stringify([version, t.id, rows]))
      .digest('hex')
      .slice(0, 12)
    const out: SeasonSnapshot = {
      stamp,
      version,
      id: t.id,
      samples: benchSamples,
      runs,
      rows,
    }
    const path = new URL(t.id + '.json', directory)
    if (process.argv.includes('--check')) assert.deepEqual(out, JSON.parse(readFileSync(path, 'utf8')))
    else {
      mkdirSync(directory, { recursive: true })
      writeFileSync(path, JSON.stringify(out) + '\n')
    }
  }
  console.log('节点完成', t.id, runs)
}
