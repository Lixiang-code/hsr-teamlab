import assert from 'node:assert/strict'
import test from 'node:test'
import { BattleScheduler, transferList, type Request, type Result } from '../src/engine/scheduler'
import { computeTask, resultTransfers } from '../src/engine/computeTask'
import { defaultConfig, defaultEncounter, type Config } from '../src/engine/model'
import { analyze } from '../src/engine/analysis'
import { estimate, pilotSize } from '../src/engine/estimate'

// 模拟浏览器的消息复制与所有权转移，不依赖 Node 工作线程或 HTTP。
class LocalScheduler extends BattleScheduler {
  tasks: Request['kind'][] = []
  stages: { stage: string; done: number; total: number }[] = []
  protected override get chunked() {
    return true
  }
  protected override progress(stage: string, done: number, total: number) {
    this.stages.push({ stage, done, total })
  }
  protected async send<T extends Request>(task: T, signal: AbortSignal): Promise<Result[T['kind']]> {
    signal.throwIfAborted()
    this.tasks.push(task.kind)
    const value = computeTask(structuredClone(task, { transfer: transferList(task) }))
    return structuredClone(value, { transfer: resultTransfers(value) })
  }
}
const config: Config = { ...defaultConfig(), cycles: 1, samples: 6, strategy: 'auto' }

test('浏览器单线程小任务只发送一次，千场分块反馈进度并原序汇总', async () => {
  const small = new LocalScheduler(1)
  await small.analyze({ config })
  assert.deepEqual(small.tasks, ['analyze'])
  const pool = new LocalScheduler(1)
  const query = { config: { ...config, samples: 1000 } }
  assert.deepEqual(await pool.analyze(query), analyze(query))
  const logs = pool.stages.filter((x) => x.stage === '推演')
  assert.ok(logs.length > 2)
  assert.ok(
    logs.every((x, i) => x.total === 1000 && (i === 0 ? x.done === 0 : x.done > logs[i - 1].done)),
  )
  assert.equal(logs.at(-1)?.done, 999)
  assert.equal(pool.stages.at(-1)?.stage, '汇总战报')
  assert.equal(pool.tasks.at(-1), 'analyze')
})

test('浏览器预估混合两种路径，只对实战组统计先导与正式进度', async () => {
  const pool = new LocalScheduler(2)
  const q = { config, baseline: { ...config, encounter: defaultEncounter() } }
  const actual = await pool.estimate(q, 5)
  assert.deepEqual(actual, estimate(q, 5))
  const pilot = pool.stages.filter((x) => x.stage === '先导抽样')
  assert.equal(pilot.at(-1)?.done, pilotSize)
  const main = pool.stages.filter((x) => x.stage === '推演')
  assert.equal(main.at(-1)?.done, actual.sides[1].runs)
  assert.ok(pool.tasks.includes('pilot'))
  assert.equal(pool.tasks.at(-1), 'estimate')
})

test('浏览器单线程配速按档数报告进度，保留原速和全部候选', async () => {
  const pool = new LocalScheduler(1)
  const q = { config, scan: { slot: 0, min: 125, max: 165, step: 1 } }
  const actual = await pool.analyze(q)
  assert.deepEqual(actual, analyze(q))
  const logs = pool.stages.filter((x) => x.stage === '配速比较')
  assert.ok(logs.length > 1)
  assert.equal(logs.at(-1)?.done, logs[0].total)
  assert.equal(logs[0].total, new Set([...actual.points, actual.scanCurrent]).size)
})
