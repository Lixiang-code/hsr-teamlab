import assert from 'node:assert/strict'
import test from 'node:test'
import { clearMathCache, distribution } from '../src/engine/relicMath'

// 两个定向项保证每个四元组都包含速度与暴击。按二的幂同比缩放只平移二进制指数，
// 保持词条次序和同分关系，缩小后出现半分，放大后超过网格上限，均走通用 Map 路径。
function sample(scale: number, dice: number, locked: number) {
  const weights = { spd: 5 * scale, crit: 9 * scale, cd: 9 * scale, atkPct: 2 * scale }
  return distribution('hp', weights, ['spd', 'crit'], dice, locked).map((point) => ({
    ...point,
    score: point.score / scale,
  }))
}

test('常规整数网格与小数、大权重回退逐格一致，含首次四条概率和各副属性一阶矩', () => {
  clearMathCache()
  for (const [dice, locked] of [
    [0, 0],
    [3, 1],
    [2, 2],
  ]) {
    const ordinary = sample(1, dice, locked)
    assert.deepEqual(sample(0.5, dice, locked), ordinary)
    assert.deepEqual(sample(16, dice, locked), ordinary)
  }
})

test('同一工作区反复使用不串分，包含零分、满分与负权重回退', () => {
  clearMathCache()
  const first = sample(1, 1, 1)
  const max = distribution('err', { spd: 10, crit: 10, cd: 10, atkPct: 10 }, ['spd', 'crit'])
  assert.equal(max[0].score, 9 * 130 * 10)
  const zero = distribution('err', {}, ['hp', 'atk'], 2, 1)
  assert.deepEqual(
    zero.map((p) => p.score),
    [0],
  )
  const negative = distribution('err', { spd: -1 }, ['spd'])
  assert.equal(negative[0].score, -100)
  assert.equal(negative.at(-1)?.score, -780)
  assert.deepEqual(sample(1, 0, 0), sample(0.5, 0, 0))
  clearMathCache()
  assert.deepEqual(sample(1, 1, 1), first)
})
