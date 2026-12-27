import assert from 'node:assert/strict'
import test from 'node:test'
import { analyze, analyzeSummary, type BrowserAnalysis } from '../src/engine/analysis'
import { computeTask, resultTransfers } from '../src/engine/computeTask'
import { hallExample } from '../src/engine/hall'
import { defaultConfig, defaultEncounter, template, type Config, type Query } from '../src/engine/model'
import { BattleScheduler, transferList, type Request, type Result } from '../src/engine/scheduler'
import { TurnLog } from '../src/engine/turns'

const base: Config = {
  ...defaultConfig(),
  strategy: 'auto',
  cycles: 1,
  samples: 6,
  seed: 731,
  team: ['1003', '1104', '1105', '1110'].map((id) => template(id, 130.125)),
}
const combat: Config = { ...base, encounter: defaultEncounter() }

class SummaryScheduler extends BattleScheduler {
  tasks: Request[] = []
  progressLog: { stage: string; done: number; total: number }[] = []
  protected get chunked() {
    return true
  }
  protected get maxBlockSize() {
    return 7
  }
  protected progress(stage: string, done: number, total: number) {
    this.progressLog.push({ stage, done, total })
  }
  protected async send<T extends Request>(task: T, signal: AbortSignal): Promise<Result[T['kind']]> {
    signal.throwIfAborted()
    this.tasks.push(task)
    const value = computeTask(structuredClone(task, { transfer: transferList(task) }))
    return structuredClone(value, { transfer: resultTransfers(value) })
  }
}
function expected(q: Query, includeRounds = false) {
  const full: BrowserAnalysis = analyze(q, undefined, includeRounds)
  for (const report of [full.report, full.reference, full.hall?.lower, full.hall?.third]) {
    if (!report) continue
    assert.ok(report.first?.events.length)
    delete report.first
    for (const row of report.typical) {
      assert.ok(row.trace)
      delete row.trace
    }
  }
  return full
}

test('统计只保留分位编号与标签，首场和分位场均未开启事件日志', async (t) => {
  const spy = t.mock.method(TurnLog.prototype, 'open')
  for (const q of [
    { config: base },
    { config: combat },
    { config: { ...combat, samples: 36 }, baseline: base },
    { config: base, scan: { slot: 0, min: 128, max: 132, step: 0.2 } },
    { config: base, pair: { x: 0, y: 1, radius: 2, step: 0.1 } },
  ]) {
    const target = expected(q)
    assert.ok(spy.mock.callCount() > 0)
    spy.mock.resetCalls()
    assert.deepEqual(analyzeSummary(q), target)
    const pool = new SummaryScheduler(2)
    const actual = await pool.summary(q)
    assert.equal(spy.mock.callCount(), 0)
    assert.deepEqual(actual, target)
    assert.equal(pool.tasks.at(-1)?.kind, 'summary')
    assert.ok(!('first' in actual.report))
    assert.ok(actual.report.typical.every((x) => !('trace' in x)))
    assert.ok(!('rounds' in actual))
  }
})

test('统计分块从样本 0 开始，单双线程的进度、策略与战报严格一致', async (t) => {
  const q = { config: { ...combat, samples: 37, strategy: 'smart' as const } }
  const target = expected(q)
  const spy = t.mock.method(TurnLog.prototype, 'open')
  for (const size of [1, 2]) {
    const pool = new SummaryScheduler(size)
    assert.deepEqual(await pool.summary(q), target)
    const blocks = pool.tasks.filter((r) => r.kind === 'block')
    assert.ok(blocks.every((x) => x.count <= 7))
    const indices = blocks.flatMap((x) => Array.from({ length: x.count }, (_, i) => i + x.start))
    assert.deepEqual(
      indices,
      Array.from({ length: q.config.samples }, (_, i) => i),
    )
    const stages = pool.progressLog.filter((p) => p.stage === '推演')
    assert.equal(stages[0].done, 0)
    assert.equal(stages.at(-1)!.total, q.config.samples)
    assert.equal(stages.at(-1)!.done, q.config.samples)
    assert.equal(spy.mock.callCount(), 0)
  }
})

test('混沌双队和星启三队的逐场配对沿用原种子，仅在需要复用时返回轮次', async (t) => {
  const { upper, lower } = hallExample()
  const hall: Query = {
    config: { ...upper, samples: 2, seed: 12345 },
    hall: { season: '1009', floor: 1, lower },
  }
  const team = (ids: string[]): Config => ({
    ...base,
    samples: 11,
    team: ids.map((id) => ({ ...template(id, 1), hp: 1, def: 1 })),
  })
  const third: Query = {
    config: team(['1002', '1101', '1202', '1105']),
    hall: {
      season: '1037',
      floor: 12,
      lower: team(['1102', '1103', '1104', '1106']),
      third: team(['1003', '1004', '1005', '1006']),
    },
  }
  const spy = t.mock.method(TurnLog.prototype, 'open')
  for (const q of [hall, third]) {
    const target = expected(q, true)
    spy.mock.resetCalls()
    const pool = new SummaryScheduler(3)
    const actual = await pool.summary(q, undefined, true)
    assert.deepEqual(actual, target)
    assert.equal(actual.rounds?.first.length, q.config.samples)
    assert.equal(actual.rounds?.second?.length, q.config.samples)
    if (q.hall?.third) assert.equal(actual.rounds?.third?.length, q.config.samples)
    delete target.rounds
    assert.deepEqual(await pool.summary(q), target)
    assert.equal(spy.mock.callCount(), 0)
  }
})
