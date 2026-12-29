import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { coreResult, halfResult, nodeResult, portfolio } from '../scripts/boardAggregate'
import { runRound, type Log, type Spec } from '../scripts/boardRound'
import {
  checkSnapshot,
  halfBackups,
  pressureResult,
  regularResult,
  seasonSpecs,
} from '../scripts/season-scores'
import { teamOutfits } from '../src/engine/benchKits'
import { compactResults, optimalKits } from '../src/engine/benchWinners'
import { lineupById } from '../src/engine/lineups'
import { version } from '../src/engine/model'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'
import { limitedCones } from '../src/engine/stock'
import { benchGrades, benchSamples, pressureStages } from '../src/engine/teamBench'

const line = lineupById.get('wolf-aha')!
const g = benchGrades.indexOf('中')
const options = teamOutfits(line, '中')
const free = options.find((o) => o['@1506'] && !limitedCones(line, g, o).length)!
const spec: Spec = { line, g, index: 0, options: [options[0], free] }
const upper = seasonTargets.find((t) => t.id === pressureStages[0])!
const pf = seasonTargets.find((t) => t.mode === 'pf')!
const blank = (): Log => ({ id: line.id, tier: g, ready: {}, core: [], nodes: {} })

test('静态分片按原站位编号切分，只跳过本档本玩法退役的队，复核中的阵容仍可见', () => {
  const past = {
    id: line.id,
    tier: g,
    mode: pf.mode,
    misses: 3,
    last: { period: 'old', result: 'miss' as const },
  }
  const active = seasonSpecs(pf, g, 0, 1, [past])
  assert.ok(!active.some((s) => s.line.id === line.id))
  const shards = [0, 1, 2].flatMap((p) => seasonSpecs(pf, g, p, 3, [past]))
  assert.deepEqual(
    shards.map((s) => s.index).sort((a, b) => a - b),
    active.map((s) => s.index),
  )
  assert.ok(seasonSpecs(pf, g, 0, 1, [{ ...past, review: true }]).some((s) => s.line.id === line.id))
  assert.ok(seasonSpecs(pf, g, 0, 1, [{ ...past, tier: 0 }]).some((s) => s.line.id === line.id))
  assert.ok(seasonSpecs(upper, g, 0, 1, [past]).some((s) => s.line.id === line.id))
})

test('静态攻略和动态发布对同一队给出相同分支、增益、真实样本和可让出的光锥备选', () => {
  const log = blank()
  const stages = new Set(['bench', pf.id])
  for (let round = 0; round < benchSamples; round++)
    for (let k = 0; k < spec.options.length; k++) runRound(spec, log, round, k, stages)
  const expected = portfolio(pf, spec, log, nodeResult(pf, spec, log)!)
  const actual = regularResult(pf, spec)
  assert.deepEqual(actual.row, expected)
  const node = log.nodes[pf.id]
  assert.equal(
    actual.runs,
    [...node.sets, ...node.extras].reduce((n, x) => n + x.length, 0),
  )
  assert.equal(actual.row.trials?.length, benchSamples)
  assert.equal(actual.row.alternatives?.length, 1)
  const kits = spec.options.map((_, k) => coreResult(spec, log, k)!)
  const best = optimalKits(kits)
  const k = best.picks[8]
  const trial = best.pressure[0]
  const live = portfolio(upper, spec, log, halfResult(upper, spec, log, k, trial))
  const stat = pressureResult(upper, spec, kits.map(compactResults), k, trial)
  assert.equal(stat.runs, 1)
  assert.deepEqual(stat.row, live)
  assert.equal(stat.row.trials?.length, benchSamples)
  assert.equal(stat.row.alternatives?.[0].trials?.length, benchSamples)
})

test('压缩成绩按占用组合分别取最快轮次，未通关比最高伤害，暂缓项不会出现在备选', () => {
  const three: Spec = { ...spec, options: [...spec.options, free] }
  const point = (turn: number | null, av: number) => [0, 0, 0, 0, 0, 0, 0, 0, turn, av, null, 0]
  const champion = point(0, 100)
  const choose = (a: (number | null)[] | null, b: (number | null)[] | null) =>
    halfBackups(upper, three, [champion, a, b], 0)
  assert.deepEqual(choose(point(1, 300), point(0, 320)), [2])
  assert.deepEqual(choose(point(0, 300), point(0, 300)), [1])
  assert.deepEqual(choose(point(null, -123), point(null, -124)), [2])
  assert.deepEqual(choose(null, point(null, -1)), [2])
  assert.deepEqual(choose(null, null), [])
})

test('历史迁移只允许缺失可选的逐场资料或备选，不掩盖错分、篡改或损坏的原始戳', () => {
  const row: SeasonRow = {
    id: line.id,
    roles: options[0],
    candidates: 2,
    clear: 1,
    flawless: 1,
    zero: 0,
    sample: 0,
    samples: 1,
    score: 30000,
    bestTurn: null,
    bestAV: 99,
    damage300: 1024,
    trials: [[30000, null, 99, 1]],
  }
  const wrap = (value: SeasonRow): SeasonSnapshot => {
    const rows = benchGrades.map((_, i) => (i === g ? [value] : []))
    const stamp = createHash('sha256')
      .update(JSON.stringify([version, pf.id, rows]))
      .digest('hex')
      .slice(0, 12)
    return { id: pf.id, version, rows, runs: 1, samples: benchSamples, stamp }
  }
  const full = wrap({ ...row, alternatives: [{ ...row, roles: free }] })
  const old = structuredClone(row)
  delete old.trials
  checkSnapshot(full, wrap(old))
  assert.throws(() => checkSnapshot(full, wrap({ ...old, score: 29999 })))
  assert.throws(() => checkSnapshot(full, wrap({ ...row, trials: [[29999, null, 99, 1]] })))
  assert.throws(() => checkSnapshot(full, { ...full, stamp: 'broken' }))
  assert.throws(() => checkSnapshot(wrap(old), full))
})
