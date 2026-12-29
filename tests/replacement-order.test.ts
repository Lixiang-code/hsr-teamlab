import assert from 'node:assert/strict'
import test from 'node:test'
import { replacementOrder } from '../src/engine/replacementOrder'
import { lineups, type Lineup } from '../src/engine/lineups'
import { chars, identity } from '../src/engine/model'

const members = (...ids: string[]) => ids.map((id) => ({ id }))
const preset = (...team: Lineup['team']) => ({ team })
const team = members('a', 'b', 'c', 'out')
const ranked = (ids: string[], presets: ReturnType<typeof preset>[]) =>
  members(...ids)
    .sort(replacementOrder(team, 3, presets))
    .map((m) => m.id)

test('单套同时命中三位优先，其次两位、一位。换出者不计入搭配', () => {
  const data = [
    preset('a', 'b', 'c', 'all'),
    preset('a', 'b', 'two', 'out'),
    preset('a', 'one', 'out', 'x'),
    preset('b', 'one', 'out', 'y'),
    preset('c', 'one', 'out', 'z'),
    preset('a', 'b', 'c', 'out'),
  ]
  assert.deepEqual(ranked(['out', 'c', 'one', 'two', 'none', 'all'], data), [
    'all',
    'two',
    'one',
    'none',
    'out',
    'c',
  ])
})

test('同档看覆盖与相对共现，重复预设或改站位不会增加相关性，平局保留原序', () => {
  const data = [
    preset('a', 'x', 'g', 'h'),
    preset('x', 'a', 'h', 'g'),
    preset('a', 'y', 'w', 'g'),
    preset('w', 'p', 'q', 'r'),
    preset('y', 'b', 'g', 'h'),
  ]
  assert.deepEqual(ranked(['n', 'z', 'w', 'x', 'y'], data), ['y', 'x', 'w', 'n', 'z'])
  assert.deepEqual(ranked(['n', 'z', 'w', 'x', 'y'], []), ['n', 'z', 'w', 'x', 'y'])
})

test('已占身份的其他形态不可挤到前排，换出身份可换形态，记录不能串形态', () => {
  const kept = members('8003', 'a', '1001', 'c')
  const order = replacementOrder(kept, 2, [
    preset('8003', 'a', '1224', 'c'),
    preset('8004', 'a', 'alt', 'c'),
    preset('8003', 'a', 'exact', 'c'),
  ])
  const ids = members('8004', 'alt', '1224', 'exact', '1001', 'z')
    .sort(order)
    .map((x) => x.id)
  assert.deepEqual(ids, ['1224', 'exact', 'alt', 'z', '1001', '8004'])
})

test('真实预设任意位置换人，能补成整套的可选角色总在首组', () => {
  const presets = new Set(lineups.map((l) => [...l.team].sort().join(',')))
  let alternatives = 0
  for (const { team: ids } of lineups) {
    for (let slot = 0; slot < ids.length; slot++) {
      const retained = ids.filter((_, i) => i !== slot)
      const roster = [...chars].sort(replacementOrder(members(...ids), slot, lineups))
      const index = roster.findIndex((m) => m.id === ids[slot])
      assert.ok(index > 0)
      assert.ok(roster.slice(index + 1).every((m) => retained.map(identity).includes(identity(m.id))))
      const exact = roster.slice(0, index).map((m) => presets.has([...retained, m.id].sort().join(',')))
      if (exact.some(Boolean)) {
        alternatives++
        assert.equal(exact.lastIndexOf(true) + 1, exact.filter(Boolean).length)
      }
    }
  }
  assert.ok(alternatives > 0)
})
