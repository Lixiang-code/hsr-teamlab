import test from 'node:test'
import assert from 'node:assert/strict'
import { publishedTargets } from '../src/engine/seasonTargets'
import { benchGrades } from '../src/engine/teamBench'
import { lineupById } from '../src/engine/lineups'
import type { SeasonIndex } from '../src/engine/benchWinners'
import type { SeasonRow } from '../src/engine/seasonRanking'
import { IdleRotation, idleCommand } from '../scripts/boardIdle'
import { warehouseFeed, needsExtra } from '../scripts/boardWarehouseFeed'
import { warehouseVersion, type WarehouseRecord } from '../scripts/boardWarehouse'

const line = lineupById.get('moze-ash')!
const target = publishedTargets().find((t) => t.mode === 'as')!
const top = benchGrades.indexOf('极高')
const make = (points: number): SeasonRow => ({
  id: line.id,
  roles: {},
  sample: 0,
  bestAV: 4000 - points,
  score: points,
  bestTurn: null,
  damage300: 888,
  candidates: 1,
  clear: 6,
  flawless: 6,
  zero: 0,
})
function fixture() {
  const index: SeasonIndex = { ids: [line.id], targets: {} }
  const records: Record<string, WarehouseRecord> = {}
  return {
    index,
    records,
    feed: () => warehouseFeed('a', index, { schema: warehouseVersion, records }),
  }
}

test('顶配仓库技即使降分也按正式结果和同号乐观一并发布，0 表示无锥', () => {
  const { feed, index, records } = fixture()
  const row = make(3390)
  const a = feed()
  a.node(target, line, top, row)
  const key = a.plan().tasks[0].key
  const shots = Array.from({ length: 6 }, (_, i) => ({
    score: 3200 + i,
    sample: i,
    bestAV: 800 - i,
    bestTurn: null,
    damage300: 123,
    intact: true,
    wipe: false,
    kills: 1,
  }))
  records[key] = {
    runs: 7,
    winner: { shots, choice: { moon: true, wall: true, aha: 0 }, optimistic: shots[5] },
  }
  const b = feed()
  b.node(target, line, top, row)
  assert.equal(row.score, 3205)
  assert.equal(row.sample, 5)
  assert.equal(row.optimistic?.optimisticSample, 5)
  assert.equal(row.warehouse?.aha, 0)
  assert.deepEqual(row.warehouse, row.optimistic?.warehouse)
  assert.deepEqual(index.warehouse?.[target.id]?.[line.id], row.warehouse)
  assert.equal(row.trials?.length, 6)
  assert.equal(b.progress().warehouseDone, 1)
})

test('低中高配只提名同号跨线方案，补测不回填正式或原乐观成绩，配装和增益变化会失效', () => {
  const { feed, records, index } = fixture()
  const row = make(2999)
  assert.equal(needsExtra(target, row), false)
  row.optimistic = { ...make(3000), samples: 1, optimisticSample: 1 }
  assert.equal(needsExtra(target, row), false)
  row.optimistic.optimisticSample = 0
  assert.ok(needsExtra(target, row))
  assert.equal(needsExtra(target, { ...row, pending: true }), false)
  assert.equal(needsExtra(target, { ...row, samples: 2 }), false)
  const a = feed()
  a.node(target, line, 0, row)
  const key = a.plan().tasks[0].key
  const before = structuredClone(row)
  records[key] = {
    runs: 9,
    extra: [
      {
        choice: { moon: true, wall: false },
        sample: 2,
        score: 3100,
        bestAV: 900,
        bestTurn: null,
        passed: 1,
        runs: 6,
      },
    ],
  }
  const b = feed()
  b.node(target, line, 0, row)
  assert.equal(row.warehouseExtras?.[0].score, 3100)
  const { warehouseExtras, ...rest } = row
  assert.deepEqual(before, rest)
  assert.equal(index.warehouse, undefined)
  for (const r of [
    { ...rest, choice: 'new', optimistic: { ...rest.optimistic!, choice: 'new' } },
    { ...rest, roles: { '1220': 'fast' } },
  ]) {
    const c = feed()
    c.node(target, line, 0, r)
    assert.notEqual(c.plan().tasks[0].key, key)
    assert.equal('warehouseExtras' in r, false)
  }
})
test('仓库技与其他队列轮转，空队列不会驻留抢占，计划更新可再次执行', () => {
  const input = {
    jobId: 'a',
    maintenance: true,
    plan: 1,
    tactic: 1,
    warehouse: 1,
    assessment: 0,
    roster: 0,
    discovery: 0,
  }
  const rotation = new IdleRotation()
  const turns = Array.from({ length: 12 }, () => rotation.take(input)!.kind)
  assert.equal(new Set(turns).size, 7)
  assert.equal(turns.filter((k) => k === 'warehouse').length, 2)
  assert.deepEqual(idleCommand('warehouse'), { script: 'board-warehouse', args: ['--seconds', '30'] })
  const alone = { ...input, maintenance: false, plan: undefined, tactic: undefined }
  rotation.finish(rotation.take(alone)!, 3)
  assert.equal(rotation.take(alone), undefined)
  assert.equal(rotation.take({ ...alone, warehouse: 2 })?.kind, 'warehouse')
})
