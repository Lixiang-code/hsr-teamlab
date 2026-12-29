import test from 'node:test'
import assert from 'node:assert/strict'
import { pairedMisses, reviewPriority } from '../scripts/scoutRisk'
import { benchSamples } from '../src/engine/teamBench'
import { version } from '../src/engine/model'
import { seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { lineups } from '../src/engine/lineups'

const target = seasonTargets.find((t) => t.mode === 'pf')!
function row(n: number): SeasonRow {
  const normal: SeasonRow = {
    id: lineups[n].id,
    roles: {},
    sample: 3,
    bestAV: null,
    bestTurn: null,
    choice: 'riddle',
    score: n < 6 ? 31000 : 22000,
    damage300: 45000,
    clear: 0,
    zero: 0,
    flawless: 0,
    candidates: 2,
  }
  return {
    ...normal,
    optimistic: { ...normal, score: 29000 - 100 * n, sample: 0, optimisticSample: 3, samples: 1 },
  }
}
function data(rows: SeasonRow[]): SeasonSnapshot {
  return { id: target.id, version, samples: benchSamples, runs: 600, rows: [rows] }
}

test('乐观复查只从同编号、同配装、同节点、同增益且可见的完整实测中学习', () => {
  const first = row(0),
    o = first.optimistic!
  const feed = data([first, first, row(1), row(2)])
  assert.equal(pairedMisses(target, 0, feed, lineups.slice(0, 2)).length, 2)
  assert.equal(pairedMisses(target, 1, feed, lineups).length, 0)
  assert.equal(pairedMisses(target, 0, { ...feed, version: 'other' }, lineups).length, 0)
  assert.equal(pairedMisses(target, 0, { ...feed, id: 'other' }, lineups).length, 0)
  for (const patch of [
    { pending: true },
    { screened: 1 },
    { samples: 2 },
    { tested: 1 },
    { budgetPending: true },
    { optimistic: undefined },
    { optimistic: { ...o, choice: 'other' } },
    { optimistic: { ...o, score: 31000 } },
    { optimistic: { ...o, optimisticSample: 2 } },
    { optimistic: { ...o, roles: { [lineups[0].team[0]]: 'other' } } },
  ])
    assert.deepEqual(pairedMisses(target, 0, data([{ ...first, ...patch }]), lineups), [])
})
test('乐观反转集中区优先使用同一抽查位，样本少时和固定轮次仍轮换', () => {
  const rows = Array.from({ length: 80 }, (_, i) => row(i))
  const review = reviewPriority(target, rows)!
  const near = { best: rows[1].optimistic! }
  const far = { best: rows[72].optimistic! }
  assert.equal(review([near, far], 1), near)
  assert.equal(review([near, far], 4), undefined)
  assert.equal(review([far, far], 1), undefined)
  assert.equal(reviewPriority(target, rows.slice(0, 39)), undefined)
  assert.equal(reviewPriority(target, rows.slice(4)), undefined)
})
