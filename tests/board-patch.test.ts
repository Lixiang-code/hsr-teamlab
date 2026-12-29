import test from 'node:test'
import assert from 'node:assert/strict'
import { applyBoardPatch, diffBoard } from '../src/engine/boardPatch'

function restore<T>(before: unknown, after: T): T {
  const initial = JSON.stringify(before)
  const wire = JSON.stringify(diffBoard(before, after))
  const actual = applyBoardPatch(before, JSON.parse(wire))
  assert.deepEqual(actual, after)
  assert.equal(JSON.stringify(actual), JSON.stringify(after))
  assert.equal(JSON.stringify(before), initial)
  return actual as T
}

function team(id: string) {
  return {
    id,
    tiers: Array.from({ length: 4 }, (_, tier) => ({
      pressure: [{ bestTurn: tier, bestAV: 331.8 }, null],
      modes: Array.from({ length: 4 }, (_, i) => ({
        front: 34000000 + i,
        sprint: { clear: 6, bestAV: 291.003 },
        role: [0, 300, 900, null, 407621, tier, 4, 6, 0, 301],
      })),
    })),
  }
}

test('队伍和角色榜只复制修改路径，未变的四档及贡献明细保留引用', () => {
  const before = { stamp: 'v1', rows: [team('wolf'), team('fire')] }
  assert.equal(restore(before, structuredClone(before)), before)
  const after = structuredClone(before)
  after.stamp = 'v2'
  after.rows[0].tiers[2].modes[1].role[4] = 402862
  after.rows[0].tiers[2].modes[1].sprint.bestAV = 298.35
  const out = restore(before, after)
  assert.equal(out.rows[1], before.rows[1])
  assert.equal(out.rows[0].tiers[0], before.rows[0].tiers[0])
  assert.equal(out.rows[0].tiers[2].modes[3], before.rows[0].tiers[2].modes[3])
  assert.equal(before.rows[0].tiers[2].modes[1].role[4], 407621)
  assert.ok(JSON.stringify(diffBoard(before, after)).length < JSON.stringify(after).length / 10)
})

test('攻略四档各自增删、换序或修改同名阵容，未变化的队伍按 id 复用', () => {
  const row = (id: string, score = 3321) => ({ id, score, roles: { '#1512': '6' } })
  const before = { rows: [[row('a'), row('b')], [row('c')], [], [row('a'), row('d')]] }
  const result = restore(before, {
    rows: [[row('b'), row('a')], [], [row('e'), row('f')], [row('d'), row('a', 3570), row('g')]],
  })
  assert.equal(result.rows[0][0], before.rows[0][1])
  assert.equal(result.rows[3][0], before.rows[3][1])
  assert.equal(result.rows[3][1].roles, before.rows[3][0].roles)
  assert.equal(before.rows[3][0].score, 3321)
})

test('配装映射的增删键和字段顺序与完整 JSON 一致，兼容空值与数组类型变化', () => {
  const before = { a: 1, x: [null, 9], b: { picks: [[1, 3]] } }
  const out = restore(before, { b: { picks: [[1, 3]] }, x: {}, c: [true, false, '白厄'], a: 1 })
  assert.equal(out.b, before.b)
  restore([1, 2, 3], [2, '', 4, null])
  restore([null, 2], null)
  restore({ a: null }, {})
  restore({ n: 1 }, false)
  restore([], [0, 1])
  restore([{ id: 'x' }, { id: 'x' }], [{ id: 'y' }, { id: 'x' }, { id: 'x' }])
})

test('全量重算超出增量预算，直接返回整个新版本', () => {
  const a = { a: 7, b: 6 }
  const b = { a: 8, b: 9 }
  assert.deepEqual(diffBoard(a, b, 1), ['set', b])
  assert.equal(diffBoard(a, b, 2)[0], 'edit')
  assert.equal(diffBoard(a, structuredClone(a), 0)[0], '=')
})

test('跨节点同队的发现记录按关卡、档位和阵容复用，插队不重发其余行', () => {
  const found = (node: string, tier: number) => ({
    node,
    tier,
    line: { id: 'scout-a' },
    row: team('a'),
  })
  const before = [found('upper', 0), found('upper', 1), found('lower', 0)]
  const after = [found('lower', 0), found('new', 1), found('upper', 1), found('upper', 0)]
  const result = restore(before, after)
  assert.equal(result[0], before[2])
  assert.equal(result[2], before[1])
  assert.equal(result[3], before[0])
})

test('损坏或越界的差异包不可污染原数据和原型', () => {
  const data = { members: [1, 2], name: '初始' }
  const edit = (i: unknown, next: unknown) => ['edit', [[i, next]]]
  for (const patch of [
    null,
    {},
    [],
    ['=', 'extra'],
    ['invalid'],
    ['edit', []],
    ['set'],
    ['set', Infinity],
    ['set', true, false],
    ['set', { a: NaN }],
    ['set', [undefined]],
    ['set', JSON.parse('{"items":[{"__proto__":{"evil":true}}]}')],
    ['rebuild', [['constructor', ['set', 1]]]],
    ['rebuild', [['prototype', ['set', 2]]]],
    ['rebuild', [['__proto__', ['set', { evil: true }]]]],
    ['rebuild', [['x', ['=']]]],
    [
      'edit',
      [
        ['name', ['set', 'new']],
        ['name', ['set', 'again']],
      ],
    ],
    [
      'edit',
      [
        ['name', ['set', 'new']],
        ['wrong', ['set', 42]],
      ],
    ],
    edit('members', edit(2, ['set', 1])),
    edit('members', edit(-1, ['set', 1])),
    edit('members', edit(1.5, ['set', 1])),
    edit('members', edit('1', ['set', 2])),
    edit('members', [
      'rebuild',
      [
        [1, ['=']],
        [1, ['=']],
      ],
    ]),
    edit('members', ['rebuild', [[-1, ['=']]]]),
    edit('members', ['edit', [[0]]]),
    edit('name', edit('length', ['set', 3])),
  ])
    assert.throws(() => applyBoardPatch(data, patch))
  assert.deepEqual(data, { members: [1, 2], name: '初始' })
  assert.equal(Object.hasOwn(Object.prototype, 'evil'), false)
})
