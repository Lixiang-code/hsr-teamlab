import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, parseObservations, type Observation } from '../src/engine/compare'

const row: Observation = {
  name: '丹恒',
  action: '战技',
  av: 75.125,
  damage: 3200,
  sp: 2,
  energy: 70,
  target: '标靶',
}
const second: Observation = { name: '娜塔莎', action: '普攻', av: 81.64, sp: 3 }

test('表头可用中文、英文或混排，空列不参与验证', () => {
  const csv =
    '\ufeff角色,动作,累计行动值,伤害值,sp,energy,目标\r\n丹恒,战技,75.125,"3,200",2,70,标靶\r\n\r\n娜塔莎,普攻,81.64,,3,,'
  assert.deepEqual(parseObservations(csv), [row, second])
  assert.deepEqual(parseObservations('动作\tname\tsp\t目标\n战技\t丹恒\t0\t'), [
    { name: '丹恒', action: '战技', sp: 0 },
  ])
})

test('无表头的顺序固定，支持双引号转义和字段内的逗号', () => {
  assert.deepEqual(
    parseObservations('丹恒,"战技""试验""",75.125,"3,200",2,70,"标靶,1"\n娜塔莎,普攻,81.64,,3'),
    [{ ...row, action: '战技"试验"', target: '标靶,1' }, second],
  )
})

test('JSON 仅接受非空对象数组，可省略实测不到的字段', () => {
  assert.deepEqual(parseObservations(JSON.stringify([row, second])), [row, second])
  assert.deepEqual(
    parseObservations('[{"角色":" 丹恒 ","动作":"战技","能量":null,"目标":"","伤害":0}]'),
    [{ name: '丹恒', action: '战技', damage: 0 }],
  )
  for (const text of [
    '',
    '[]',
    '[',
    '{}',
    '[null]',
    '[{}]',
    '[[]]',
    '[{"name":"丹恒","action":"普攻","av":true}]',
  ]) {
    assert.throws(() => parseObservations(text))
  }
})

test('拒绝错误列与错误数值，避免无意跳过字段', () => {
  for (const text of [
    'name,action',
    'name,action,unknown\n丹恒,普攻,5',
    '角色,动作,name\n丹恒,普攻,丹恒',
    '角色,动作\n丹恒,普攻,3',
    '角色,动作\n,普攻',
    '角色,动作\n丹恒,',
    '丹恒,"普攻',
    '丹恒,"普攻"错',
    '丹恒,普攻,-5',
    '丹恒,普攻,1e3',
    '丹恒,普攻,2点',
    '丹恒,普攻,,NaN',
    '丹恒,普攻,,,1.5',
    '丹恒,普攻,,,2,Infinity',
    '丹恒,普攻\n'.repeat(10001),
    'x'.repeat(1000001),
  ])
    assert.throws(() => parseObservations(text), Error)
})

test('仅验证实测前缀和已提供字段，不对其余推演行扣分', () => {
  assert.deepEqual(compare(parseObservations('丹恒,战技'), [row, second]), {
    total: 1,
    matched: 1,
    first: null,
    diffs: [],
  })
  assert.deepEqual(compare([], [row]), { total: 0, matched: 0, first: null, diffs: [] })
})

test('容差覆盖边界，零值严格比对，缺失与零不同', () => {
  assert.equal(compare([row], [{ ...row, av: 75.12, damage: 3199, energy: 70.005 }]).matched, 1)
  for (const changes of [
    { av: 75.1199 },
    { damage: 3201.1 },
    { sp: 3 },
    { energy: 70.006 },
    { target: '另一目标' },
    { av: undefined },
  ]) {
    assert.equal(compare([row], [{ ...row, ...changes }]).matched, 0)
  }
  assert.equal(compare([{ ...row, damage: 0 }], [{ ...row, damage: 1 }]).matched, 0)
  assert.equal(compare([{ ...row, damage: 0 }], [{ ...row, damage: undefined }]).matched, 0)
})

test('按行对齐，首个分歧从 1 计，缺事件单独报告', () => {
  const { total, matched, first, diffs } = compare([row, second, row, second], [row, row, second])
  assert.deepEqual([total, matched, first], [4, 1, 2])
  assert.deepEqual(
    diffs.map((d) => d.index),
    [2, 3, 4],
  )
  assert.match(diffs[0].reason, /角色.*动作.*战技点/)
  assert.match(diffs[2].reason, /推演缺少此事件/)
  assert.equal(compare([second, row], [row, second]).first, 1)
})

test('规范化全角符号及间隔点，保留动作与角色差异', () => {
  assert.equal(compare([{ ...row, name: '阮•梅' }], [{ ...row, name: '阮·梅' }]).matched, 1)
  assert.equal(compare([row], [{ ...row, name: '丹恒·饮月' }]).matched, 0)
})
