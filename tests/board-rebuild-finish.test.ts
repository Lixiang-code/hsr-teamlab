import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { BoardManifest } from '../src/engine/liveBoard'
import { checkOrderBaseline, finishRebuild } from '../scripts/board-rebuild-finish'

function snapshot(patch: Partial<BoardManifest> = {}): BoardManifest {
  return {
    jobId: 'current',
    jobDone: 7,
    jobTarget: 7,
    state: 'done',
    active: true,
    revision: '1798593455540-abc123af',
    errors: 0,
    kind: 'full',
    stamp: 'stamp',
    version: 'test',
    publishedAt: 0,
    round: 5,
    kit: 2,
    covered: 4,
    expected: 4,
    completed: 10,
    total: 10,
    orderDone: 2,
    orderTotal: 2,
    tacticDone: 1,
    tacticTotal: 1,
    tacticMismatch: 0,
    warehouseDone: 1,
    warehouseTotal: 1,
    warehouseStale: 0,
    ...patch,
  }
}

test('先完成配速再做操作，按新计划复查下档，乐观补测能触发下一批仓库技', async () => {
  const queue = [
    snapshot({ orderDone: 0, tacticDone: 0, warehouseDone: 0 }),
    snapshot({ tacticDone: 0, warehouseDone: 0 }),
    snapshot({ tacticTotal: 2, warehouseDone: 0 }),
    snapshot({ warehouseDone: 0 }),
    snapshot(),
    snapshot({ warehouseTotal: 2 }),
    snapshot(),
  ]
  const calls: string[] = []
  let current: BoardManifest
  let projections = 0
  const result = await finishRebuild('current', {
    async publish() {
      return (current = queue.shift()!)
    },
    async optimize(stage) {
      calls.push(stage)
      const done = ++current[`${stage}Done`]!
      const total = current[`${stage}Total`]!
      return { done, added: 1, total, complete: done === total }
    },
    async outlook() {
      calls.push('outlook')
      const complete = projections++ !== 0
      return {
        revision: current.revision,
        total: 2,
        ready: complete ? 2 : 1,
        written: Number(projections <= 2),
        complete,
      }
    },
  })
  assert.equal(result.passes, 7)
  assert.equal(result.outlook, 2)
  assert.deepEqual(calls, [
    'order',
    'order',
    'tactic',
    'tactic',
    'warehouse',
    'outlook',
    'outlook',
    'warehouse',
    'outlook',
  ])
})

test('重启复用已完成的优化，只核对当前批次的乐观覆盖', async () => {
  const m = snapshot()
  const result = await finishRebuild('current', {
    publish: async () => m,
    optimize: async () => assert.fail(),
    outlook: async () => ({ revision: m.revision, ready: 10, total: 10, written: 0, complete: true }),
  })
  assert.equal(result.passes, 1)
})

test('不可接纳跑榜错误、缺项、基线冲突或卡住的任务', async () => {
  for (const patch of [
    { errors: 1 },
    { covered: 3 },
    { completed: 5 },
    { jobId: 'previous' },
    { tacticMismatch: 1 },
    { warehouseStale: 1 },
    { orderDone: undefined },
    { tacticTotal: 0 },
    { warehouseDone: 0 },
    {},
  ]) {
    await assert.rejects(
      finishRebuild('current', {
        publish: async () => snapshot(patch),
        optimize: async () => ({ done: 0, total: 1, added: 0, complete: false }),
        outlook: async () => ({ revision: 'other', ready: 1, total: 1, written: 0, complete: true }),
      }),
      /批次|正式榜|基线|进度/,
    )
  }
})

test('配速必须排查当前计划里跳过的旧基线，历史项不影响验收', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rebuild-finish-'))
  try {
    const cache = {
      schema: 'v',
      records: { old: { skipped: 'baseline' }, fresh: { skipped: 'no-gear' } },
    }
    writeFileSync(join(dir, 'order-cache.json'), JSON.stringify(cache))
    const check = (key: string) => {
      writeFileSync(
        join(dir, 'order-plan.json'),
        JSON.stringify({ jobId: 'current', schema: 'v', tasks: [{ key }] }),
      )
      checkOrderBaseline(dir, snapshot({ orderTotal: 1, orderDone: 1 }))
    }
    check('fresh')
    assert.throws(() => check('old'), /基线/)
    assert.throws(() => check('missing'), /基线/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('同一计划反复补写却不推进时中止，避免空转', async () => {
  const m = snapshot()
  let calls = 0
  await assert.rejects(
    finishRebuild('current', {
      publish: async () => m,
      optimize: async () => assert.fail(),
      async outlook() {
        assert.ok(++calls <= 2)
        return { revision: m.revision, ready: 1, total: 2, written: 1, complete: false }
      },
    }),
    /未推进/,
  )
  assert.equal(calls, 2)
})
