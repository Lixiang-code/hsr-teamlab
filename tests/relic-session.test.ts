import test from 'node:test'
import assert from 'node:assert/strict'
import { createRelicSession, solveBudgets } from '../src/engine/relicFarm'
import { presets, type Budget, type RelicPlan } from '../src/engine/relicTypes'

test('连续编辑沿用概率分布，换主属性、评分、分池和定向道具后与独立求解完全一致', () => {
  const solve = createRelicSession()
  const base: RelicPlan['mains'] = ['crit', 'spd', 'bonus', 'err']
  const hp: RelicPlan['mains'] = ['crit', 'hpPct', 'bonus', 'err']
  const fast = { spd: 10, crit: 4, cd: 4 }
  const slow = { spd: 1, crit: 10, cd: 10 }
  const budget: Budget = { total: 450, outer: 320, resin: 8, dice: 2, keys: 1 }
  for (const [mains, weights, options] of [
    [base, fast, presets[0]],
    [hp, fast, presets[0]],
    [base, fast, budget],
    [base, fast, { ...budget, outer: 180, keys: 0 }],
    [base, slow, budget],
    [hp, slow, presets[0]],
    [base, fast, presets[0]],
  ] as const) {
    const expected = solveBudgets(mains, weights, [options])[0]
    assert.deepEqual(solve(mains, weights, options), expected)
  }
})
