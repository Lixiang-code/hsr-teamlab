import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { test } from 'node:test'
import { SimulationPool, type Request } from '../src/api/runner'
import { analyze } from '../src/engine/analysis'
import { estimate, pilotSize, pilotStart, pilotRequirement, hallPilot } from '../src/engine/estimate'
import {
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
  type Query,
} from '../src/engine/model'
import { hallExample } from '../src/engine/hall'
import { scenarios } from '../src/engine/presets'
import { optimize } from '../src/engine/rotation'
import { sampleBlock } from '../src/engine/samples'

const local = new URL('../src/api/worker-dev.mjs', import.meta.url)
const quick: Config = { ...defaultConfig(), cycles: 1, samples: 6, strategy: 'auto' }
const combat: Config = { ...quick, encounter: { ...defaultEncounter(), rawDamage: 0 } }
const analytic: Config = {
  ...scenarios.find((x) => x.key === 'expectation')!.config,
  cycles: 1,
  strategy: 'auto',
}
const modern: Config = { ...quick, team: [template('1308'), ...quick.team.slice(1)] }
const signal = new AbortController().signal

test('完整推演按总战斗数分块，轻量请求一次投递，编码后的战报和原始 JSON 一致', async (t) => {
  const pool = new SimulationPool(local, 2)
  const sent = t.mock.method(Worker.prototype, 'postMessage')
  try {
    const small = { config: combat, baseline: quick }
    const bytes = await pool.json(small, null, signal)
    assert.deepEqual(new TextDecoder().decode(bytes), JSON.stringify(analyze(small)))
    assert.equal(bytes.buffer.byteLength, bytes.byteLength)
    assert.equal(sent.mock.callCount(), 1)
    sent.mock.resetCalls()
    const multi = { ...small, config: { ...combat, samples: 16 } }
    assert.deepEqual(await pool.analyze(multi), analyze(multi))
    assert.ok(sent.mock.calls.some((c) => (c.arguments[0] as Request).kind === 'block'))
    const { upper, lower } = hallExample()
    const hall = {
      config: { ...upper, samples: 2 },
      hall: { season: '1009' as const, floor: 1, lower },
    }
    assert.equal(
      new TextDecoder().decode(await pool.json(hall, null, signal, true)),
      JSON.stringify(analyze(hall, undefined, true)),
    )
    const team = (ids: string[]): Config => ({
      ...quick,
      samples: 11,
      team: ids.map((id) => ({ ...template(id, 1), hp: 1, def: 1 })),
    })
    const triple: Query = {
      config: team(['1002', '1101', '1202', '1105']),
      hall: {
        season: '1037',
        floor: 12,
        lower: team(['1102', '1103', '1104', '1106']),
        third: team(['1003', '1004', '1005', '1006']),
      },
    }
    assert.equal(
      new TextDecoder().decode(await pool.json(triple, null, signal, true)),
      JSON.stringify(analyze(triple, undefined, true)),
    )
    const first = analyze({ config: { ...combat, samples: 2 } })
    const rows = first.report.typical
    assert.equal(rows.length, 3)
    const repeated = rows.find((r, i) => i > 0 && r.index === rows[i - 1].index)!
    assert.equal(repeated.index, 1)
    assert.strictEqual(repeated.trace, rows.find((r) => r.index === repeated.index)!.trace)
  } finally {
    await pool.close()
  }
})

test('先导分块保持独立编号，正式样本按全局顺序还原，混合对照保留解析路径', async (t) => {
  const pool = new SimulationPool(local, 2)
  const sent = t.mock.method(Worker.prototype, 'postMessage')
  try {
    const q = { config: combat }
    const result = await pool.estimate(q, 5)
    assert.deepEqual(result, estimate(q, 5))
    const tasks = sent.mock.calls.map((c) => c.arguments[0] as Request)
    const indices = tasks.flatMap((x) =>
      x.kind === 'block' ? Array.from({ length: x.count }, (_, i) => x.start + i) : [],
    )
    const ids = (n: number, offset = 0) => Array.from({ length: n }, (_, i) => i + offset)
    assert.deepEqual(indices, [...ids(pilotSize, pilotStart), ...ids(result.sides[0].runs)])
    assert.equal(tasks.filter((x) => x.kind === 'policy').length, 1)
    const { upper, lower } = hallExample()
    const cases: Query[] = [
      { config: modern },
      { config: combat, baseline: modern },
      { config: analytic, baseline: combat },
      { config: combat, baseline: quick },
      { config: analytic, baseline: quick },
      { config: upper, hall: { season: '1009', floor: 1, lower } },
    ]
    for (const input of cases) {
      const encoded = await pool.json(input, 5, signal)
      assert.equal(new TextDecoder().decode(encoded), JSON.stringify(estimate(input, 5)))
    }
    const cancel = new AbortController()
    const active = pool.estimate(q, 2, cancel.signal)
    cancel.abort()
    await assert.rejects(active, /取消/)
    assert.deepEqual(await pool.analyze(q), analyze(q))
  } finally {
    await pool.close()
  }
})

test('抽样预估的先导需求与逐场算法相同，拒绝长度和抽样类型不匹配的表', () => {
  const p = optimize(combat, combat.team.map(resolve))
  const rows = sampleBlock(combat, p, pilotStart, pilotSize)
  assert.equal(pilotRequirement(combat, rows, 2), hallPilot(combat, 2).samples)
  assert.throws(() => pilotRequirement(combat, rows.subarray(1), 2), /长度/)
  assert.throws(() => estimate({ config: combat }, 2, [{ policy: p, rows }]), /长度/)
  assert.throws(() => estimate({ config: analytic }, 2, [{ policy: p, rows }]), /模式/)
})
test('智能策略按候选并行训练，首场、分位及估算结果与串行相同', async () => {
  const pool = new SimulationPool(local, 2)
  const { buildParty } = await import('../src/engine/teamBench')
  const { lineups } = await import('../src/engine/lineups')
  const cfg = buildParty(
    lineups.find((l) => l.id === 'wolf-tide')!,
    'rating-moc',
    '低',
  )
  cfg.strategy = 'smart'
  cfg.cycles = 1
  cfg.samples = 2
  const input = { config: cfg }
  try {
    const encoded = await pool.json(input, null, signal)
    assert.equal(new TextDecoder().decode(encoded), JSON.stringify(analyze(input)))
    const qs = { config: { ...combat, strategy: 'smart' as const } }
    assert.deepEqual(await pool.estimate(qs, 5), estimate(qs, 5))
  } finally {
    await pool.close()
  }
})
