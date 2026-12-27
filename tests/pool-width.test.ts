import test from 'node:test'
import assert from 'node:assert/strict'
import { poolWidth } from '../src/api/capacity'
test('可用两颗 CPU 时 180% 的配额允许原有双线程池分块，保留显式单线程限制', () => {
  assert.equal(poolWidth(1, 2, '180000 100000\n', '0-127'), 2)
  assert.equal(poolWidth(1, 2, '180000 100000', '1,3'), 2)
  assert.equal(poolWidth(1, 1, '180000 100000', '0-127'), 1)
  assert.equal(poolWidth(1, 4, '180000 100000', '2'), 1)
  assert.equal(poolWidth(1, 2, '180000 100000', '2-2'), 1)
})
test('读取不到小数配额或限定一核时采用保守值，线程总数上限保持不变', () => {
  assert.equal(poolWidth(1, 2, '100000 100000', '0-8'), 1)
  assert.equal(poolWidth(1, 2, 'max 100000', '0-8'), 1)
  assert.equal(poolWidth(1, 2), 1)
  assert.equal(poolWidth(12, 0), 2)
  assert.equal(poolWidth(12, 8), 4)
})
