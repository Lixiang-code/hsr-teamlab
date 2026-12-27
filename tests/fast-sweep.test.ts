import assert from 'node:assert/strict'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { SimulationPool, type Request } from '../src/api/runner'
import { analyze } from '../src/engine/analysis'
import { defaultConfig, template, type Config } from '../src/engine/model'
import { scanComparison, scanPair, sweepChunks, sweepChunk } from '../src/engine/sweep'

function simple(): Config {
  return {
    ...defaultConfig(),
    samples: 1,
    cycles: 1,
    strategy: 'auto',
    team: ['1003', '1104', '1105', '1110'].map((id) => template(id, 130.125)),
  }
}
const pair = { x: 0, y: 1, radius: 2, step: 0.05 }
const scan = { slot: 0, min: 129.125, max: 131.125, step: 0.05 }

test('分块扫描保留网格顺序、原速别名、区间外基准及双轴边界，编码后与串行战报逐字节相同', async (t) => {
  const pool = new SimulationPool(new URL('../src/api/worker-dev.mjs', import.meta.url), 2)
  const sent = t.mock.method(Worker.prototype, 'postMessage')
  const tasks = () => sent.mock.calls.map((x) => x.arguments[0] as Request)
  try {
    const one = { config: simple(), scan }
    const result = await pool.analyze(one)
    assert.deepEqual(result, analyze(one))
    assert.equal(result.points.length, 41)
    assert.strictEqual(result.scanCurrent, result.points[20])
    assert.ok(tasks().filter((t) => t.kind === 'sweep').length > 2)
    const other = {
      config: { ...simple(), samples: 32 },
      scan: { ...scan, min: 118.125, max: 120.125 },
    }
    const render = async (q: Parameters<typeof analyze>[0]) =>
      new TextDecoder().decode(await pool.json(q, null, new AbortController().signal))
    assert.equal(await render(other), JSON.stringify(analyze(other)))
    assert.ok(tasks().some((t) => t.kind === 'block'))
    const config = simple()
    config.team[pair.x].spd = 1
    config.team[pair.y].spd = 400
    const expected = analyze({ config, pair })
    assert.equal(expected.pair!.cells.length, 9)
    assert.equal(await render({ config, pair }), JSON.stringify(expected))
    sent.mock.resetCalls()
    const small = { config: simple(), scan: { ...scan, step: 1 } }
    assert.equal(await render(small), JSON.stringify(analyze(small)))
    assert.equal(sent.mock.callCount(), 1)

    const stop = new AbortController()
    sent.mock.resetCalls()
    const cancelled = pool.analyze(
      { ...one, config: { ...one.config, strategy: 'smart' } },
      stop.signal,
    )
    stop.abort()
    await assert.rejects(cancelled, /取消/)
    assert.equal(tasks().filter((t) => t.kind === 'sweep').length, pool.size)
    assert.equal(await render(small), JSON.stringify(analyze(small)))
  } finally {
    await pool.close()
  }
})

test('智能配速每块一档，各档独立训练，错误分块不能静默返回部分网格', () => {
  const config: Config = { ...simple(), strategy: 'smart' }
  const grid = { ...scan, step: 1 }
  const jobs = sweepChunks({ config, scan: grid }, 2)
  assert.equal(jobs.length, 3)
  const pieces = jobs.map((job) => sweepChunk(config, job))
  assert.deepEqual(scanComparison(config, grid, pieces), scanComparison(config, grid))
  assert.throws(() => scanComparison(config, grid, pieces.slice(1)), /不完整/)
  assert.throws(() => scanPair(config, pair, pieces), /类型不符/)
  assert.throws(() => scanComparison(config, grid, [{ cells: [] }]), /类型不符/)
  assert.throws(() => scanPair(config, pair, []), /不完整/)
})
