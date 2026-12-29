import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { budgetRule, highBudgetRule } from '../src/engine/liveBoard'
import { runOrderSlice } from '../scripts/board-order'
import {
  getOrderCache,
  orderCacheFile,
  orderRunLimit,
  orderSchema,
  saveOrderPlan,
  type OrderTask,
} from '../scripts/boardOrder'
import { battleSchema, rollSchema } from '../scripts/boardRound'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'hsr-order-'))
  const lower = process.env.BOARD_LOWER_CACHE
  const sprint = process.env.BOARD_SPRINT_CACHE
  delete process.env.BOARD_LOWER_CACHE
  delete process.env.BOARD_SPRINT_CACHE
  t.after(() => {
    if (lower !== undefined) process.env.BOARD_LOWER_CACHE = lower
    else delete process.env.BOARD_LOWER_CACHE
    if (sprint !== undefined) process.env.BOARD_SPRINT_CACHE = sprint
    else delete process.env.BOARD_SPRINT_CACHE
    rmSync(dir, { force: true, recursive: true })
  })
  const path = (name: string) => join(dir, name)
  const save = (name: string, value: unknown) => writeFileSync(path(name), JSON.stringify(value))
  const status = {
    jobId: 'job1',
    schema: rollSchema,
    state: 'done',
    completed: 20,
    total: 20,
    errorCount: 0,
  }
  save('status.json', status)
  save('roster.json', { discoveries: [], history: [], cursor: 0, reviewCursor: 0 })
  const plan = (keys: string[], jobId = status.jobId) =>
    saveOrderPlan(dir, {
      jobId,
      schema: orderSchema,
      tasks: keys.map((key, i) => ({
        key,
        id: 'sample',
        tier: 1,
        stage: 'moc',
        roles: {},
        rank: i + 1,
      })),
    })
  const calls: string[] = []
  const solve = async ({ key }: OrderTask) => {
    calls.push(key)
    return { runs: orderRunLimit }
  }
  const records = () => getOrderCache(dir).records
  plan(['a', 'b', 'c'])
  return { dir, path, save, plan, status, calls, solve, records }
}

test('配速分片按计划顺序增量执行，已测未提升的任务换名次和批次也不重跑', async (t) => {
  const { dir, path, plan, status, save, calls, solve, records } = fixture(t)
  plan(['b', 'b', 'a'])
  const first = await runOrderSlice({ dir, limit: 1 }, solve)
  assert.equal(first?.added, 1)
  assert.equal(first?.complete, false)
  const second = await runOrderSlice({ dir }, solve)
  assert.equal(second?.complete, true)
  assert.deepEqual(calls, ['b', 'a'])
  const stamp = statSync(path(orderCacheFile)).ino
  assert.equal((await runOrderSlice({ dir }, solve))?.added, 0)
  assert.equal(statSync(path(orderCacheFile)).ino, stamp)
  assert.deepEqual(JSON.parse(readFileSync(path('status.json'), 'utf8')), status)
  save('status.json', { ...status, jobId: 'job2' })
  plan(['a', 'b', 'c'], 'job2')
  const last = await runOrderSlice({ dir }, solve)
  assert.equal(last?.done, 3)
  assert.equal(last?.totalRuns, 3 * orderRunLimit)
  assert.deepEqual(calls, ['b', 'a', 'c'])
  assert.deepEqual(Object.keys(records()), calls)
  assert.equal(existsSync(path('idle.lock')), false)
})

test('配速忽略旧日限额，超过三万场后仍按批次继续，完成后停止', async (t) => {
  const { dir, path, save, plan, calls, solve } = fixture(t)
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  save('order-progress.json', { day, spent: 30000 })
  const count = Math.ceil(30000 / orderRunLimit)
  const keys = Array.from({ length: count }, (_, i) => 'old-' + i)
  save(orderCacheFile, {
    schema: orderSchema,
    records: Object.fromEntries(keys.map((k) => [k, { runs: orderRunLimit }])),
  })
  plan([...keys, 'a', 'b'])
  const options = { dir, limit: 1 }
  const first = await runOrderSlice(options, solve)
  assert.equal(first?.totalRuns, (count + 1) * orderRunLimit)
  assert.equal(first?.complete, false)
  const last = await runOrderSlice(options, solve)
  assert.equal(last?.complete, true)
  assert.equal(last?.runs, orderRunLimit)
  assert.equal(last?.totalRuns, (count + 2) * orderRunLimit)
  assert.equal(JSON.parse(readFileSync(path('order-progress.json'), 'utf8')).totalRuns, last?.totalRuns)
  assert.equal((await runOrderSlice(options, solve))?.added, 0)
  assert.deepEqual(calls, ['a', 'b'])
})

test('配速和探索共用空闲锁，正式任务可在整项间抢占', async (t) => {
  const { dir, path, save, solve, calls, records } = fixture(t)
  save('idle.lock', process.pid)
  await assert.rejects(runOrderSlice({ dir }, solve), /已有调度进程/)
  rmSync(path('idle.lock'))
  const result = await runOrderSlice({ dir }, async (task) => {
    save('control.lock', process.pid)
    return solve(task)
  })
  assert.equal(result?.added, 1)
  assert.equal(await runOrderSlice({ dir }, solve), undefined)
  assert.deepEqual(calls, ['a'])
  assert.deepEqual(Object.keys(records()), ['a'])
  assert.equal(existsSync(path('idle.lock')), false)
  assert.equal(existsSync(path('control.lock')), true)
})

test('不在旧计划和未完成的正式任务上计算，中途切换批次也不写回旧结果', async (t) => {
  const { dir, path, status, save, solve, calls } = fixture(t)
  for (const delta of [
    { state: 'running' },
    { errorCount: 1 },
    { completed: 19 },
    { jobId: 'other' },
  ]) {
    save('status.json', { ...status, ...delta })
    assert.equal(await runOrderSlice({ dir }, solve), undefined)
  }
  save('status.json', status)
  await runOrderSlice({ dir }, async (task) => {
    save('status.json', { ...status, jobId: 'next' })
    return solve(task)
  })
  assert.deepEqual(calls, ['a'])
  assert.equal(existsSync(path(orderCacheFile)), false)
  assert.equal(existsSync(path('order-progress.json')), false)
})

test('求解异常仅保存前面已完成的任务，并释放锁', async (t) => {
  const { dir, path, solve, records } = fixture(t)
  await assert.rejects(
    runOrderSlice({ dir }, async (task) =>
      task.key === 'a' ? solve(task) : { runs: orderRunLimit + 1 },
    ),
    /超过单项预算/,
  )
  assert.deepEqual(Object.keys(records()), ['a'])
  assert.equal(existsSync(path('idle.lock')), false)
})

test('旧版计算目录须同时启用速通补测，分金镜像也必须全部完成', async (t) => {
  const { dir, path, status, save, solve, calls } = fixture(t)
  const common = { ...status, budget: true, schema: battleSchema }
  const lower = { ...common, budgetRule, selector: { tiers: [0, 3] } }
  save('status.json', { ...common, budgetRule: highBudgetRule, selector: { tiers: [1] } })
  process.env.BOARD_LOWER_CACHE = path('sealed-mirror')
  save('lower-finished.json', lower)
  assert.equal(await runOrderSlice({ dir }, solve), undefined)
  process.env.BOARD_SPRINT_CACHE = path('sprint')
  save('lower-finished.json', { ...lower, state: 'running' })
  assert.equal(await runOrderSlice({ dir }, solve), undefined)
  save('lower-finished.json', lower)
  assert.equal((await runOrderSlice({ dir, limit: 1 }, solve))?.added, 1)
  assert.deepEqual(calls, ['a'])
})

test('空计划不写缓存，异步停机保留已完成的一项', async (t) => {
  const { dir, path, plan, solve, calls, records } = fixture(t)
  plan([])
  assert.equal((await runOrderSlice({ dir }, solve))?.complete, true)
  assert.equal(existsSync(path(orderCacheFile)), false)
  plan(['a', 'b'])
  let stopping = false
  const result = await runOrderSlice({ dir, stop: () => stopping }, async (task) => {
    setImmediate(() => {
      stopping = true
    })
    return solve(task)
  })
  assert.equal(result?.complete, false)
  assert.deepEqual(calls, ['a'])
  assert.deepEqual(Object.keys(records()), ['a'])
})
