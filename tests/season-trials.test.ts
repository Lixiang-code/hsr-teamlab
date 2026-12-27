import assert from 'node:assert/strict'
import test from 'node:test'
import { nodeResult, savedTrials, trialSeries } from '../scripts/boardAggregate'
import type { Log, Shot, Spec } from '../scripts/boardRound'
import { lineups } from '../src/engine/lineups'
import { seasonTargets } from '../src/engine/seasonTargets'

const shot = (sample: number, score: number, bestAV: number | null, intact: boolean): Shot => ({
  sample,
  score,
  bestAV,
  intact,
  bestTurn: null,
  damage300: 100,
  kills: 0,
  wipe: !intact && bestAV === null,
})

test('赛期逐场分数保留未击杀的得分、减员和 0 AV，禁止用最佳成绩替代缺号样本', () => {
  const zero = shot(0, 900, null, true)
  const one = shot(1, 4000, 0, false)
  assert.deepEqual(trialSeries([zero, one]), {
    trials: [
      [900, null, null, 1],
      [4000, null, 0, 0],
    ],
  })
  assert.deepEqual(trialSeries([]), {})
  assert.deepEqual(trialSeries([one]), {})
  assert.deepEqual(trialSeries([zero, zero]), {})
  assert.deepEqual(trialSeries([zero, { ...one, sample: 2 }]), {})
})

test('赛期选装只收获选增益的原始样本，旧完成快照没有明细仍然可读', () => {
  const spec: Spec = { line: lineups[0], index: 0, g: 0, options: [{}] }
  const target = seasonTargets.find((t) => t.mode === 'as')!
  const node = {
    sets: [[shot(0, 3000, 1000, true), shot(1, 1100, null, false)]],
    extras: [[shot(0, 1700, null, true), shot(1, 3450, 550, true), shot(2, 2800, 1200, false)]],
  }
  const log: Log = {
    id: spec.line.id,
    tier: 0,
    core: [],
    ready: {},
    nodes: { [target.id]: node },
  }
  const row = nodeResult(target, spec, log)!
  assert.equal(row.samples, 3)
  assert.equal(row.sample, 1)
  assert.deepEqual(row.trials, [
    [1700, null, null, 1],
    [3450, null, 550, 1],
    [2800, null, 1200, 0],
  ])
  const { trials, ...complete } = row
  log.nodes[target.id] = { sets: [], extras: [], complete }
  assert.deepEqual(nodeResult(target, spec, log), complete)
})

test('上下半复用明细必须匹配总场次和最佳编号，旧聚合值不推断逐场成绩', () => {
  const trial = {
    sample: 1,
    samples: 2,
    bestTurn: 0,
    turnAV: 0,
    bestAV: 0,
    meanAV: 0,
    clear: 1,
    flawless: 1,
    zero: 1,
    wipe: 0,
  }
  const series = trialSeries([shot(0, 0, null, true), { ...shot(1, 0, 0, true), bestTurn: 0 }])
  assert.deepEqual(savedTrials(trial), {})
  assert.deepEqual(savedTrials({ ...trial, ...series }), series)
  assert.deepEqual(savedTrials({ ...trial, ...series, samples: 3 }), {})
  assert.deepEqual(savedTrials({ ...trial, ...series, sample: 0 }), {})
})
