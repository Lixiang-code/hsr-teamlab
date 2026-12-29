import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { runTacticSlice } from '../scripts/board-tactic'
import { orderCacheFile } from '../scripts/boardOrder'
import { rollSchema } from '../scripts/boardRound'
import {
  getTacticCache,
  tacticCacheFile,
  tacticPlanFile,
  tacticRunLimit,
  tacticSchema,
} from '../scripts/boardTactic'

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'hsr-tactic-'))
  const lower = process.env.BOARD_LOWER_CACHE
  delete process.env.BOARD_LOWER_CACHE
  t.after(() => {
    if (lower !== undefined) process.env.BOARD_LOWER_CACHE = lower
    rmSync(dir, { force: true, recursive: true })
  })
  const path = (name: string) => join(dir, name)
  const save = (name: string, value: unknown) => writeFileSync(path(name), JSON.stringify(value))
  const status = {
    jobId: 'job',
    schema: rollSchema,
    state: 'done',
    completed: 8,
    total: 8,
    errorCount: 0,
  }
  save('status.json', status)
  save('roster.json', { discoveries: [], history: [], cursor: 0, reviewCursor: 0 })
  const plan = (...keys: string[]) => {
    save('new-plan', { jobId: status.jobId, schema: tacticSchema, tasks: keys.map((key) => ({ key })) })
    renameSync(path('new-plan'), path(tacticPlanFile))
  }
  plan('a', 'b')
  const calls: string[] = []
  const solve = async ({ key }: { key: string }) => {
    calls.push(key)
    return { runs: key === 'a' ? tacticRunLimit : 0 }
  }
  return { dir, path, save, status, plan, calls, solve }
}

test('操作窗口独立记账，未提升和静态剪枝均不重复跑，计划变化只补缺项', async (t) => {
  const { dir, path, save, plan, calls, solve } = fixture(t)
  save('tactic-progress.json', { day: 'old', spent: 30000 })
  save(orderCacheFile, { records: { a: { runs: 18 } } })
  assert.equal((await runTacticSlice({ dir, limit: 1 }, solve))?.complete, false)
  assert.equal((await runTacticSlice({ dir }, solve))?.complete, true)
  assert.equal((await runTacticSlice({ dir }, solve))?.added, 0)
  plan('b', 'c')
  const added = await runTacticSlice({ dir }, solve)
  assert.equal(added?.added, 1)
  assert.equal(added?.done, 2)
  assert.equal(added?.totalRuns, 0)
  assert.deepEqual(calls, ['a', 'b', 'c'])
  assert.deepEqual(Object.keys(getTacticCache(dir).records), calls)
  assert.equal(JSON.parse(readFileSync(path('tactic-progress.json'), 'utf8')).totalRuns, 0)
  assert.equal(JSON.parse(readFileSync(path(orderCacheFile), 'utf8')).records.a.runs, 18)
  assert.equal(existsSync(path('order-progress.json')), false)
})

test('操作计划中途被替换时停止旧任务，不覆盖新进度', async (t) => {
  const { dir, path, plan, status, save, calls, solve } = fixture(t)
  save('status.json', { ...status, state: 'running' })
  assert.equal(await runTacticSlice({ dir }, solve), undefined)
  save('status.json', status)
  await runTacticSlice({ dir }, async (task) => {
    plan('c')
    return solve(task)
  })
  assert.deepEqual(calls, ['a'])
  assert.equal(existsSync(path(tacticCacheFile)), false)
  assert.equal(existsSync(path('tactic-progress.json')), false)
  assert.equal(existsSync(path('idle.lock')), false)
  assert.equal((await runTacticSlice({ dir }, solve))?.complete, true)
  assert.deepEqual(Object.keys(getTacticCache(dir).records), ['c'])
})

test('操作优化与配速共用空闲锁，正式任务可抢占，单项超额拒绝写回', async (t) => {
  const { dir, path, save, calls, solve } = fixture(t)
  save('idle.lock', process.pid)
  await assert.rejects(runTacticSlice({ dir }, solve), /已有调度进程/)
  rmSync(path('idle.lock'))
  await runTacticSlice({ dir }, async (task) => {
    save('control.lock', process.pid)
    return solve(task)
  })
  assert.equal(await runTacticSlice({ dir }, solve), undefined)
  assert.deepEqual(calls, ['a'])
  rmSync(path('control.lock'))
  assert.equal(tacticRunLimit, 12)
  await assert.rejects(
    runTacticSlice({ dir }, async () => ({ runs: tacticRunLimit + 1 })),
    /超过单项预算/,
  )
  assert.deepEqual(Object.keys(getTacticCache(dir).records), ['a'])
  assert.equal(existsSync(path('idle.lock')), false)
})
