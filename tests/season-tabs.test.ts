import assert from 'node:assert/strict'
import test from 'node:test'
import { orderSeasons } from '../src/ui/seasonOrder'
import { outgoingTargets, seasonTargets } from '../src/engine/seasonTargets'
import { modes } from '../src/engine/stages'
import { benchModes } from '../src/engine/teamBench'

test('本期入口随榜单赛期排序，先后两期不改评分编号和分路顺序', () => {
  for (const [targets, order] of [
    [seasonTargets, ['as', 'king', 'moc', 'pf']],
    [outgoingTargets, ['king', 'moc', 'pf', 'as']],
  ] as const) {
    const ids = targets.map((t) => t.id)
    const sorted = orderSeasons(targets)
    assert.deepEqual(
      sorted.map((t) => t.mode),
      order,
    )
    for (const t of sorted) {
      assert.match(t.date, /^\d{4}-\d\d-\d\d$/, '新增赛期请登记开放日期')
      assert.equal(
        t.first,
        targets.find((n) => n.mode === t.mode),
      )
      assert.equal(modes[t.index], t.mode)
      assert.equal(benchModes[t.index], 'rating-' + t.mode)
    }
    assert.deepEqual(
      targets.map((t) => t.id),
      ids,
    )
  }
})
