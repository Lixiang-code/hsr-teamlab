import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { budgetPair, finishMirror } from '../scripts/boardBudgetMirror'
import { budgetRule, highBudgetRule } from '../src/engine/liveBoard'

test('高配独立补测只接受同源低中配，完成后不再依赖旧目录', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'board-budget-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const high = join(root, 'new')
  const low = join(root, 'lower')
  mkdirSync(high)
  mkdirSync(low)
  function put(dir: string, changes: Record<string, unknown> = {}) {
    writeFileSync(
      join(dir, 'status.json'),
      JSON.stringify({
        kind: 'incremental',
        state: 'running',
        schema: 'test',
        jobId: 'same',
        errorCount: 0,
        updatedAt: 10,
        total: 100,
        completed: 20,
        budget: true,
        budgetRule: dir === high ? highBudgetRule : budgetRule,
        selector: { tiers: dir === high ? [1] : [0, 3] },
        ...changes,
      }),
    )
  }
  put(high, { completed: 100, state: 'done' })
  put(low, { jobId: 'other' })
  assert.throws(() => budgetPair(high, low))
  put(low, { schema: 'incompatible' })
  assert.throws(() => budgetPair(high, low))
  put(low, { selector: { tiers: [0, 1, 3] } })
  assert.throws(() => budgetPair(high, low))
  put(low, { budgetRule: 'high-16-1' })
  put(high, { budgetRule: 'high-16-1' })
  assert.throws(() => budgetPair(high, low))
  put(high, { completed: 100, state: 'done' })
  const a = budgetPair(high, low)
  assert.equal(a.status.state, 'running')
  assert.equal(a.status.total, 200)
  assert.equal(a.status.completed, 120)
  finishMirror(high, a)
  put(low, { completed: 100, state: 'done' })
  const b = budgetPair(high, low)
  assert.equal(b.status.state, 'done')
  assert.equal(b.status.completed, 200)
  finishMirror(high, b)
  put(low, { jobId: 'other' })
  assert.equal(budgetPair(high, low).source, undefined)
  assert.equal(budgetPair(high, low).status.completed, 200)
})
