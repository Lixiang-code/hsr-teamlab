// 只在离线更新时跑。普通节点复用动态榜单的轮次、初筛和整套配装记录。
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { lineups } from '../src/engine/lineups'
import { isRetired } from '../src/engine/seasonLife'
import { version } from '../src/engine/model'
import { getStage } from '../src/engine/stages'
import {
  benchGrades,
  benchSamples,
  benchSeed,
  buildParty,
  pressureStages,
  type BenchData,
  type Trial,
} from '../src/engine/teamBench'
import { teamOutfits } from '../src/engine/benchKits'
import { kitIndex, picks, readComparison, seasonLife } from '../src/engine/benchWinners'
import { limitedCones } from '../src/engine/stock'
import { seasonChoices, seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { halfResult, nodeResult, portfolio } from './boardAggregate'
import { pilotCount, runRound, type Log, type Spec } from './boardRound'
import { race } from './benchRuns'

type Result = { row: SeasonRow; runs: number }
type Detail = ((number | null)[] | null)[]
type PressureSource = { bench: BenchData; slots: Record<string, Detail[]> }
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const directory = new URL('../public/season/', import.meta.url)

function readPressure(): PressureSource {
  const load = (name: string) =>
    JSON.parse(readFileSync(new URL('../public/' + name + '.json', import.meta.url), 'utf8'))
  const bench: BenchData = load('team-scores')
  const details = load('outfit-scores')
  assert.equal(bench.version, version, '请先更新常规榜')
  assert.equal(bench.samples, benchSamples)
  assert.equal(bench.seed, benchSeed)
  assert.equal(bench.stamp, picks.stamp)
  assert.equal(details.stamp, picks.stamp)
  assert.equal(details.version, version)
  assert.equal(picks.version, version)
  return { bench, slots: details.scores }
}

// 混沌上下半的压缩成绩已经保留是否通关、轮次、该场 AV 或未通关时最高伤害。
// 按动态发布器相同的顺序和同分规则选每种资源占用的第一名，只对入选者补录实战序列。
export function halfBackups(target: SeasonTarget, s: Spec, slots: Detail, winner: number) {
  assert.ok(pressureStages.some((id) => id === target.id))
  assert.equal(slots.length, s.options.length, '逐套成绩数量与当前配装不一致')
  assert.ok(slots[winner], '常规榜入选配装没有实测')
  if (!s.options.some((o) => Object.keys(o).some((k) => k.startsWith('@')))) return []
  const key = (k: number) => limitedCones(s.line, s.g, s.options[k]).join('/')
  const main = key(winner)
  const best = new Map<string, number>()
  const record = (k: number) => {
    const r = readComparison(slots[k]!, target.id)
    return {
      bestAV: r.passed ? r.value : null,
      bestTurn: r.turn,
      damage300: r.passed ? 0 : r.value,
      score: null,
      sample: 0,
    }
  }
  for (const [k, values] of slots.entries()) {
    if (!values) continue
    const id = key(k)
    if (id === main) continue
    const old = best.get(id)
    if (old === undefined || seasonOrder(target, record(k), record(old)) < 0) best.set(id, k)
  }
  return [...best.values()]
}

export function pressureResult(
  target: SeasonTarget,
  s: Spec,
  slots: Detail,
  winner: number,
  expected: Trial,
  screened = 0,
): Result {
  const { line, g, options } = s
  const half = pressureStages.findIndex((id) => id === target.id)
  const extras = halfBackups(target, s, slots, winner)
  assert.equal(screened, slots.filter((x) => !x).length, '请在常规榜完成后生成静态攻略')
  function replay(k: number) {
    const roles = options[k]
    const trial = race(buildParty({ ...line, roles }, target.id, benchGrades[g]), true)
    const compact = readComparison(slots[k]!, target.id)
    assert.equal(compact.turn, trial.bestTurn)
    assert.equal(compact.value, trial.turnAV ?? trial.bestDamage)
    if (k === winner) {
      for (const field of ['sample', 'bestTurn', 'turnAV', 'clear', 'flawless', 'zero'] as const)
        assert.equal(trial[field], expected[field], line.id + ' ' + target.id + ' ' + field)
    }
    // 复用聚合读回路径。此处仅复核入选的一套，整组的候选数与暂缓数从常规榜恢复。
    const pressure: Trial[] = []
    pressure[half] = trial
    const log: Log = {
      id: line.id,
      tier: g,
      core: [],
      ready: { 0: { roles, modes: [], pressure } },
      nodes: {},
    }
    const row = halfResult(target, { ...s, options: [roles] }, log, 0, trial)
    assert.equal(row.trials?.length, benchSamples)
    return { ...row, candidates: options.length, ...(screened ? { screened } : {}) }
  }
  const row = replay(winner)
  // 动态榜单将常规榜共用的整套实测计在基础关卡，每个半场另记一次最佳场核验。
  return { runs: 1, row: extras.length ? { ...row, alternatives: extras.map(replay) } : row }
}

export function regularResult(target: SeasonTarget, s: Spec): Result {
  assert.ok(!pressureStages.some((id) => id === target.id))
  const log: Log = { id: s.line.id, tier: s.g, core: [], ready: {}, nodes: {} }
  const include = new Set([target.id])
  for (let round = 0; round < benchSamples; round++) {
    const n = round < pilotCount ? s.options.length : 1
    for (let k = 0; k < n; k++) runRound(s, log, round, k, include)
  }
  const row = nodeResult(target, s, log)
  assert.ok(row && !row.pending && row.tested === undefined && row.trials?.length === benchSamples)
  const { sets, extras } = log.nodes[target.id]
  return {
    row: portfolio(target, s, log, row),
    runs: [...sets, ...extras].reduce((n, a) => n + a.length, 0),
  }
}

export function seasonSpecs(
  target: SeasonTarget,
  g: number,
  part = 0,
  total = 1,
  history = seasonLife() ?? [],
) {
  const skip = new Set(
    history
      .filter((e) => e.mode === target.mode && e.tier === g && isRetired(e))
      .map((e) => e.id),
  )
  return lineups.flatMap((line, i) => {
    const index = i * benchGrades.length + g
    if (index % total !== part || skip.has(line.id)) return []
    return [{ line, g, index, options: teamOutfits(line, benchGrades[g]) }]
  })
}

function evaluateNode(target: SeasonTarget, s: Spec, cache?: string, source?: PressureSource): Result {
  const { line, g, options } = s
  function compute() {
    if (!source) return regularResult(target, s)
    const half = pressureStages.findIndex((id) => id === target.id)
    const tier = source.bench.rows.find((row) => row.id === line.id)?.tiers[g]
    assert.ok(tier && !tier.pending && tier.tested === undefined, '常规榜尚未完成 ' + line.id + ' ' + g)
    return pressureResult(
      target,
      s,
      source.slots[line.id][g],
      kitIndex(line.id, g, target.id),
      tier.pressure[half],
      tier.screened,
    )
  }
  if (!cache) return compute()
  const path = cache + '/' + target.id + '-' + line.id + '-' + g + '.json'
  const fingerprint = digest([
    'season-3-relic-step',
    version,
    benchSamples,
    benchSeed,
    pilotCount,
    target,
    getStage(target.id),
    line.team,
    line.ex,
    benchGrades[g],
    options,
    seasonChoices(target, line),
    source?.bench.stamp,
  ])
  if (existsSync(path)) {
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    if (saved.fingerprint === fingerprint) return saved.result
  }
  if (process.env.SEASON_REQUIRE_CACHE) throw Error('缺少赛期数据 ' + path)
  const result = compute()
  const tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify({ fingerprint, result }))
  renameSync(tmp, path)
  return result
}

export function checkSnapshot(current: SeasonSnapshot, previous: SeasonSnapshot) {
  // 日志迁移时只有聚合记录的旧行可能缺少逐场成绩和备选。核对旧文件的原始戳及所有已有字段。
  // 新生成的行不会借用旧成绩，也不把缺失场次伪造为最佳一场。
  const stamp = (d: SeasonSnapshot) => digest([d.version, d.id, d.rows]).slice(0, 12)
  assert.equal(previous.stamp, stamp(previous))
  assert.equal(current.stamp, stamp(current))
  const comparable = JSON.parse(JSON.stringify(current)) as SeasonSnapshot
  for (const [g, rows] of comparable.rows.entries())
    for (const [i, row] of rows.entries()) {
      const old = previous.rows[g]?.[i]
      if (old && !old.trials) delete row.trials
      if (old && !old.alternatives) delete row.alternatives
    }
  assert.deepEqual({ ...comparable, stamp: undefined }, { ...previous, stamp: undefined })
}

function main() {
  const cache = process.env.SEASON_CACHE
  if (cache) mkdirSync(cache, { recursive: true })
  const total = Number(process.env.PARTS ?? 1),
    part = Number(process.env.PART ?? 0)
  assert.ok(Number.isInteger(total) && Number.isInteger(part) && total > 0 && part >= 0 && part < total)
  if (total > 1) assert.ok(cache, '分片汇总需要 SEASON_CACHE')
  const requested = process.env.SEASON_NODES?.split(',')
  const selected = seasonTargets.filter((t) => !requested || requested.includes(t.id))
  assert.ok(
    selected.length && (!requested || requested.length === selected.length),
    '请核对赛期节点编号',
  )
  assert.equal(new Set(lineups.map((l) => l.id)).size, lineups.length)
  let pressure: PressureSource | undefined
  for (const t of selected) {
    const source = pressureStages.some((id) => id === t.id) ? (pressure ??= readPressure()) : undefined
    let runs = 0
    const rows = benchGrades.map((_, g) =>
      seasonSpecs(t, g, part, total).map((s) => {
        const result = evaluateNode(t, s, cache, source)
        runs += result.runs
        if (Math.floor(s.index / benchGrades.length) % 25 === 0) console.log(t.id, g, s.line.id, runs)
        return result.row
      }),
    )
    if (total === 1) {
      const stamp = digest([version, t.id, rows]).slice(0, 12)
      const out: SeasonSnapshot = { stamp, version, id: t.id, samples: benchSamples, runs, rows }
      const path = new URL(t.id + '.json', directory)
      if (process.argv.includes('--check')) checkSnapshot(out, JSON.parse(readFileSync(path, 'utf8')))
      else {
        mkdirSync(directory, { recursive: true })
        writeFileSync(path, JSON.stringify(out) + '\n')
      }
    }
    console.log('节点完成', t.id, runs)
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main()
