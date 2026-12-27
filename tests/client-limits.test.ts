import assert from 'node:assert/strict'
import test from 'node:test'
import { workerLimit } from '../src/ui/clientBattle'

test('工作线程预算按设备设上限，最少单线程，桌面保留一个逻辑核', () => {
  for (const [n, expected] of [
    [1, 1],
    [2, 1],
    [3, 2],
    [6, 5],
    [8, 6],
    [32, 6],
    [NaN, 1],
  ]) {
    assert.equal(workerLimit(n), expected)
  }
  assert.equal(workerLimit(12, 2), 1)
  assert.equal(workerLimit(12, 4), 2)
  assert.equal(workerLimit(12, 8), 6)
  assert.equal(workerLimit(8, 8, true), 2)
  assert.equal(workerLimit(8, undefined, true), 2)
  assert.equal(workerLimit(4, 1, true), 1)
})
