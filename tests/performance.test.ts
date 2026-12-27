import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultConfig, defaultEncounter, querySchema, type Query } from '../src/engine/model'
import { scenarios } from '../src/engine/presets'
import { hallExample, analysisConfigs } from '../src/engine/hall'
import { analyze, stats } from '../src/engine/analysis'
import { estimate, planningSize, proportion } from '../src/engine/estimate'
import { sampleBlock, width } from '../src/engine/samples'
import { resolve } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { SimulationPool } from '../src/api/runner'
import { hallRequest } from '../src/ui/hallRequest'
const pick = (key: string) => structuredClone(scenarios.find((x) => x.key === key)!.config)
function plan(n: number = 2) {
  const { upper, lower } = hallExample()
  upper.samples = n
  return { config: upper, hall: { season: '1009' as const, floor: 12, lower } }
}
function verify(q: Query) {
  const prepared = analysisConfigs(q).map((c) => {
    const policy = optimize(c, c.team.map(resolve))
    const rows = new Float64Array(width(c) * c.samples)
    for (let start = c.samples - 1; start >= 1; start--)
      rows.set(sampleBlock(c, policy, start, 1), start * width(c))
    return { rows, policy }
  })
  const a = analyze(q),
    b = analyze(q, prepared)
  assert.deepEqual(a, b)
  assert.equal(JSON.stringify(a), JSON.stringify(b))
}
test('分块乱序完成仍按原顺序逐样本汇总，包括混沌分组、双队、分位回放和配对差', () => {
  const config = { ...defaultConfig(), samples: 9 }
  verify({ config, baseline: { ...config, seed: 23, team: config.team.slice().reverse() } })
  for (const key of [
    'swarm',
    'swords',
    'wave',
    'bounce',
    'chains',
    'expectation',
    'tiles',
    'core',
    'rebloom',
    'ram',
  ])
    verify({ config: { ...pick(key), samples: 7 } })
  verify(plan(7))
  const old = plan(5)
  verify({ ...old, hall: { ...old.hall, season: '117', floor: 2, separate: true } })
  verify({ config: { ...config, encounter: { ...defaultEncounter(), targets: 3 } } })
})
test('两个真实工作线程返回与串行逐字段相同的报告，任务取消后可继续接单', async () => {
  const pool = new SimulationPool(new URL('../src/api/worker-dev.mjs', import.meta.url), 2)
  try {
    const a = { config: { ...pick('expectation'), samples: 97 } }
    const b = { config: { ...pick('wave'), samples: 100 } }
    const controller = new AbortController()
    const canceled = pool.analyze(plan(120), controller.signal)
    controller.abort()
    await assert.rejects(canceled, /取消/)
    const [x, y] = await Promise.all([pool.analyze(a), pool.analyze(b)])
    assert.deepEqual(x, analyze(a))
    assert.deepEqual(y, analyze(b))
    assert.deepEqual(await pool.estimate(a), estimate(a))
  } finally {
    await pool.close()
  }
})
test('单边队员调整只重算修改的一侧。换种子、换关、换样本、跨版本都不得沿用旧结果', async () => {
  const q = plan(4),
    signal = new AbortController().signal
  const asked: Query[] = []
  const request = async (query: Query) => {
    asked.push(query)
    return analyze(query, undefined, true)
  }
  let last = await hallRequest(q, null, signal, request)
  assert.equal(asked.length, 1)
  const changed = structuredClone(q)
  changed.hall.lower.team[0].spd += 0.25
  last = await hallRequest(changed, last.memo, signal, request)
  assert.equal(asked.at(-1)?.config.encounter?.moc?.side, 'lower')
  assert.deepEqual(last.result, analyze(changed, undefined, true))
  changed.config.team[1].atk += 0.5
  last = await hallRequest(changed, last.memo, signal, request)
  assert.equal(asked.at(-1)?.config.encounter?.moc?.side, 'upper')
  assert.deepEqual(last.result, analyze(changed, undefined, true))
  const copies = asked.length
  await hallRequest(changed, last.memo, signal, request)
  assert.equal(asked.length, copies)
  for (const field of ['seed', 'floor', 'samples', 'version']) {
    if (field === 'seed') changed.config.seed++
    if (field === 'floor') changed.hall.floor--
    if (field === 'samples') changed.config.samples++
    if (field === 'version') last.memo.result.rounds!.version = '旧版'
    last = await hallRequest(changed, last.memo, signal, request)
    assert.ok(asked.at(-1)?.hall, field)
    assert.deepEqual(last.result, analyze(changed, undefined, true))
  }
})
test('固定靶按条件选用解析、条件期望和普通抽样。重复计算不修改输入', () => {
  const input = { config: pick('expectation') },
    copy = structuredClone(input)
  const fast = estimate(input)
  assert.equal(fast.sides[0].mode, 'analytic')
  assert.equal(fast.sides[0].runs, 1)
  assert.equal(fast.sides[0].pilot, 0)
  assert.ok(Math.abs(fast.sides[0].mean - 128535.70198969761) < 1e-6)
  assert.deepEqual(estimate(input), fast)
  assert.deepEqual(copy, input)
  const q = { config: defaultConfig(), baseline: input.config }
  const delta = estimate(q)
  assert.equal(delta.sides[0].mode, 'conditional')
  assert.equal(delta.sides[1].mode, 'analytic')
  assert.equal(delta.delta, delta.sides[0].mean - fast.sides[0].mean)
  assert.ok(delta.sides[0].sampled > 0 && delta.sides[0].integrated > 0)
  assert.throws(() => estimate(input, 4))
  assert.throws(() => estimate({ ...q, scan: { slot: 0, min: 130, max: 150, step: 1 } }))
})
test('300 AV 解析期望按暴击事件时点截取，短战斗沿用已有窗口', () => {
  const config = { ...pick('expectation'), cycles: 5 }
  const units = config.team.map(resolve)
  const side = estimate({ config }).sides[0]
  const expected = run(config, units, side.policy, 0, false, true)
  assert.equal(side.mode, 'analytic')
  assert.ok(Math.abs(side.damage300.mean - expected.damage300) < 1e-6)
  assert.ok(side.damage300.mean < side.mean)
  assert.ok(side.damage300.variance < side.variance)
  assert.equal(side.damage300.halfWidth, 0)
  const short = estimate({ config: { ...config, cycles: 2 } }).sides[0]
  assert.ok(Math.abs(short.damage300.mean - short.mean) < 1e-6)
  assert.ok(Math.abs(short.damage300.variance - short.variance) < 1e-6)
})
test('300 AV 完整推演的差值与置信区间来自同号样本', () => {
  const config = { ...pick('expectation'), cycles: 5, samples: 24 }
  const baseline = { ...config, cycles: 2, seed: 123, samples: 1 }
  const query = { config, baseline }
  const [now, before] = analysisConfigs(query).map((c) => {
    const units = c.team.map(resolve)
    const policy = optimize(c, units)
    return Array.from({ length: c.samples }, (_, i) => run(c, units, policy, i).damage300)
  })
  const result = analyze(query)
  assert.deepEqual(result.report.damage300, stats(now))
  assert.deepEqual(result.reference!.damage300, stats(before))
  assert.deepEqual(result.delta300, stats(now.map((value, i) => value - before[i])))
  verify(query)
})
test('快速实战保留击杀、换波、双方完整配对。先导样本不参与最终均值', () => {
  const q = plan(1000),
    r = estimate(q)
  assert.ok(r.hall)
  const n = r.hall.n
  assert.ok(n >= 64 && n <= 384)
  q.config.samples = n
  const full = analyze(q)
  for (const [i, s] of r.sides.entries()) {
    assert.equal(s.mode, 'sample')
    assert.equal(s.runs, n)
    assert.equal(s.pilot, 32)
    const side = i ? full.hall!.lower : full.report
    assert.equal(side.mean, s.mean)
    assert.equal(side.sd, s.sd)
    assert.equal(side.damage300.mean, s.damage300.mean)
    assert.equal(side.damage300.sd, s.damage300.sd)
    assert.ok(Math.abs(side.damage300.ci! - s.damage300.halfWidth) < 1e-6)
    assert.equal(side.combat!.winRate, s.clears!.rate)
  }
  assert.deepEqual(r.hall.counts, full.hall!.summary.counts)
  assert.equal(r.hall.mean, full.hall!.summary.mean)
  assert.equal(r.hall.three.rate, full.hall!.summary.threeRate)
})
test('零伤害、极宽分布和全胜/全败都有保守输出，不将观察零次当作不可能', () => {
  const base = { mean: 1, runs: 32, mode: 'sample' as const, meanSE: 1 }
  assert.equal(planningSize({ ...base, mean: 0 }, 2), 384)
  assert.equal(planningSize(base, 5), 384)
  assert.equal(planningSize({ ...base, meanSE: 0 }, 1), 64)
  assert.ok(proportion(0, 64).hi > 0)
  assert.ok(proportion(64, 64).lo < 1)
  const c = querySchema.parse({
    config: {
      ...pick('expectation'),
      team: pick('expectation').team.map((m) => ({ ...m, spd: 1, start: 0 })),
      cycles: 1,
      encounter: defaultEncounter(),
    },
  })
  assert.equal(estimate(c).sides[0].met, false)
})
