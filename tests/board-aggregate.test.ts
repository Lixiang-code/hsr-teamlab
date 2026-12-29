import assert from 'node:assert/strict'
import test from 'node:test'
import { coreResult, halfResult, nodeResult, nodeCoverage } from '../scripts/boardAggregate'
import { baseStages, runRound, type Log, type Shot, type Spec } from '../scripts/boardRound'
import { evaluate, tasks } from '../scripts/benchRuns'
import { lineups } from '../src/engine/lineups'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import { benchSamples, pressureStages } from '../src/engine/teamBench'

const spec: Spec = {
  line: lineups.find((l) => l.id === 'tide-aeon-breeze')!,
  index: 0,
  g: 1,
  options: [{}, { 1504: 'support' }],
}
const upper = seasonTargets.find((t) => t.id === pressureStages[0])!
const lower = seasonTargets.find((t) => t.id === pressureStages[1])!
const king = seasonTargets.find((t) => t.id === 'king-48-plight')!
const fresh = (): Log => ({
  id: spec.line.id,
  tier: spec.g,
  core: [],
  ready: {},
  nodes: {},
})

function sample(n: number, av: number | null, damage300: number, turn = 0): Shot {
  return {
    sample: n,
    bestAV: av,
    bestTurn: av === null ? null : turn,
    score: null,
    damage300,
    intact: n !== 1,
    wipe: av === null && n === 2,
    kills: n % 2,
  }
}

function round(i: number) {
  return baseStages.map((id, column) => {
    if (id === upper.id)
      return sample(
        i,
        [170, 240, null, 250, null, 178][i],
        [600, 500, 3000, 400, 700, 300][i],
        [1, 0, 0, 0, 0, 1][i],
      )
    if (id === lower.id) return sample(i, null, [150, 300, 700, 600, 700, 50][i])
    if (id.startsWith('sprint-')) return sample(i, [90, null, null, 240, 128, 0][i], 100)
    return sample(i, null, 10 * (i + 1) + column)
  })
}

test('首轮不借用其他配装的分母，已有完整旧统计优先，空日志不出成绩', () => {
  const log = fresh()
  assert.equal(coreResult(spec, log, 0), undefined)
  assert.equal(nodeResult(king, spec, log), undefined)
  log.core[0] = [round(0)]
  const kit = coreResult(spec, log, 0)!
  assert.deepEqual(kit.modes[0], {
    front: 10,
    low: 10,
    high: 10,
    kills: 0,
    alive: 1,
    samples: 1,
    sprint: {
      clear: 1,
      flawless: 1,
      wipe: 0,
      zero: 0,
      meanAV: 90,
      bestAV: 90,
      sample: 0,
      samples: 1,
    },
  })
  assert.equal(kit.pressure[0].samples, 1)
  assert.deepEqual(halfResult(upper, spec, log, 0, kit.pressure[0]), {
    sample: 0,
    bestAV: 170,
    bestTurn: 1,
    score: null,
    damage300: 600,
    id: spec.line.id,
    roles: {},
    candidates: 2,
    clear: 1,
    zero: 0,
    flawless: 1,
    trials: [[null, 1, 170, 1]],
    tested: 1,
    samples: 1,
  })
  log.core[1] = [round(0), round(1)]
  const next = coreResult(spec, log, 1)!
  assert.equal(next.modes[0].samples, 2)
  assert.equal(next.modes[0].front, 15)
  assert.equal(next.modes[0].alive, 1)
  assert.equal(next.modes[0].kills, 0.5)
  assert.equal(next.modes[0].sprint.meanAV, 90)
  assert.equal(halfResult(upper, spec, log, 1, next.pressure[0]).tested, 2)
  log.ready[0] = coreResult(
    spec,
    {
      ...log,
      core: [Array.from({ length: benchSamples }, (_, i) => round(i))],
    },
    0,
  )!
  assert.equal(coreResult(spec, log, 0), log.ready[0])
  const partial = {
    ...log,
    core: [log.core[0], Array.from({ length: benchSamples }, (_, i) => round(i))],
    ready: {},
  }
  const trial = coreResult(spec, partial, 1)!.pressure[0]
  const entry = halfResult(upper, spec, partial, 1, trial)
  assert.equal(entry.samples, benchSamples)
  assert.equal(entry.tested, 2)
})

test('完整汇总区分快速通关、最少轮和最高伤害，半场只读同一条最佳记录', () => {
  const log = fresh()
  log.core = [0, 1].map(() => Array.from({ length: benchSamples }, (_, i) => round(i)))
  const kit = coreResult(spec, log, 1)!
  assert.deepEqual(kit.modes[0], {
    front: 35,
    low: 10,
    high: 60,
    kills: 0.5,
    alive: 5,
    sprint: {
      clear: 4,
      flawless: 4,
      wipe: 1,
      zero: 0,
      meanAV: (90 + 240 + 128) / 4,
      bestAV: 0,
      sample: 5,
    },
  })
  const [a, b] = kit.pressure
  assert.deepEqual(a, {
    bestTurn: 0,
    turnAV: 240,
    sample: 1,
    bestDamage: 3000,
    damage300: 5500 / 6,
    meanCycles: 0.5,
    clear: 4,
    flawless: 3,
    wipe: 1,
    zero: 2,
    meanAV: 209.5,
    bestAV: 170,
  })
  assert.deepEqual(halfResult(upper, spec, log, 1, a), {
    sample: 1,
    bestAV: 240,
    bestTurn: 0,
    score: null,
    damage300: 500,
    id: spec.line.id,
    roles: spec.options[1],
    candidates: 2,
    clear: 4,
    zero: 2,
    flawless: 3,
    trials: [
      [null, 1, 170, 1],
      [null, 0, 240, 0],
      [null, null, null, 1],
      [null, 0, 250, 1],
      [null, null, null, 1],
      [null, 1, 178, 1],
    ],
  })
  assert.deepEqual(halfResult(lower, spec, log, 1, b), {
    sample: 2,
    bestAV: null,
    bestTurn: null,
    score: null,
    damage300: 700,
    id: spec.line.id,
    roles: spec.options[1],
    candidates: 2,
    clear: 0,
    zero: 0,
    flawless: 0,
    trials: [
      [null, null, null, 1],
      [null, null, null, 0],
      [null, null, null, 1],
      [null, null, null, 1],
      [null, null, null, 1],
      [null, null, null, 1],
    ],
  })
  assert.throws(() => halfResult(upper, spec, log, 1, { ...a, turnAV: 170 }))
})

test('赛期初筛只比较头两场。仅统计胜出配装与增益的样本，跑满后省去进度字段', () => {
  const log = fresh()
  const first = [sample(0, null, 100)]
  log.nodes[king.id] = { sets: [first], extras: [] }
  const node = log.nodes[king.id]
  const choices = seasonChoices(king, spec.line)
  assert.ok(choices.length >= 2)
  assert.deepEqual(nodeResult(king, spec, log), {
    sample: 0,
    bestAV: null,
    bestTurn: null,
    score: null,
    damage300: 100,
    id: spec.line.id,
    roles: spec.options[0],
    choice: choices[0],
    candidates: 2,
    clear: 0,
    zero: 0,
    flawless: 0,
    trials: [[null, null, null, 1]],
    samples: 1,
    tested: 1,
  })
  first.push(sample(1, 160, 400))
  node.sets.push([sample(0, 150, 360), sample(1, 260, 490)])
  const winner = [sample(0, 120, 300), sample(1, null, 390)]
  node.extras = [winner, [sample(0, 130, 800), sample(1, 180, 390)]]
  const interim = nodeResult(king, spec, log)!
  assert.equal(interim.tested, 2)
  assert.equal(interim.samples, 2)
  assert.equal(interim.choice, choices[1])
  assert.equal(interim.clear, 1)
  // 即使某份工作记录已有更多样本，初筛赢家也不因第三场以后出现的好成绩而变化。
  first.push(sample(2, 10, 1))
  node.extras[1].push(sample(2, 20, 50))
  winner.push(sample(2, 350, 490, 1), sample(3, 80, 310), sample(4, 80, 350), sample(5, null, 400))
  const full = nodeResult(king, spec, log)!
  assert.deepEqual(full, {
    sample: 3,
    bestAV: 80,
    bestTurn: 0,
    score: null,
    damage300: 310,
    id: spec.line.id,
    roles: spec.options[1],
    choice: choices[1],
    candidates: 2,
    clear: 4,
    zero: 3,
    flawless: 4,
    trials: [
      [null, 0, 120, 1],
      [null, null, null, 0],
      [null, 1, 350, 1],
      [null, 0, 80, 1],
      [null, 0, 80, 1],
      [null, null, null, 1],
    ],
  })
  node.complete = full
  node.sets = []
  assert.equal(nodeResult(king, spec, log), full)
})

test('逐场核心日志与完整六场重算逐字段一致，旧缓存也能补回最佳样本的真实伤害', () => {
  const log = fresh()
  const job = tasks(spec.line).find((t) => t.g === spec.g && t.k === 0)!
  const one = { ...spec, options: [job.roles] }
  const bench = new Set(['bench'])
  for (let i = 0; i < benchSamples; i++) runRound(one, log, i, 0, bench)
  const full = evaluate(job)
  const current = coreResult(one, log, 0)!
  // 静态制表在两项实关传递逐场记录，动态通用榜只需聚合量，发布赛期时读取原始日志。
  const pressure = full.pressure.map((trial) => {
    const { trials, ...stats } = trial as typeof trial & { trials?: unknown[] }
    assert.equal(trials?.length, benchSamples)
    return stats
  })
  assert.deepEqual(current, { ...full, pressure })
  const expected = halfResult(upper, one, log, 0, current.pressure[0])
  const cached = { ...log, core: [], ready: { 0: full } }
  assert.deepEqual(halfResult(upper, one, cached, 0, full.pressure[0]), expected)
})

test('晋升带入多套完整样本，只把当前胜者的后四场记入进度', () => {
  const shots = (n: number) => Array.from({ length: 6 }, (_, i) => sample(i, n, 10))
  const a = shots(400),
    b = shots(200)
  assert.deepEqual(nodeCoverage(king, { sets: [a, b], extras: [] }), { runs: 12, covered: 8 })
  assert.deepEqual(nodeCoverage(king, { sets: [a, b.slice(0, 2)], extras: [] }), {
    runs: 8,
    covered: 4,
  })
  assert.deepEqual(nodeCoverage(king, { sets: [a, b], extras: [shots(100)] }), {
    runs: 18,
    covered: 10,
  })
})
