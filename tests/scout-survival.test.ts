import assert from 'node:assert/strict'
import test from 'node:test'
import { lineupById } from '../src/engine/lineups'
import type { shot } from '../scripts/boardRound'
import { scout, rescueRegistered, realSample, pilotSample } from '../scripts/scoutSearch'

const line = lineupById.get('rush-voyage-double')!
const request = { node: 'hall-1037-upper', tier: 1, source: [line], budget: 7 }

function trial(gap: number, confirm = true): typeof shot {
  return (l, tier, roles, node, sample, choice, optimistic, rescue) => {
    assert.equal(l.id, line.id)
    assert.deepEqual(l.team, line.team)
    if (!optimistic) {
      assert.equal(rescue, undefined)
      assert.ok([realSample, realSample + 1].includes(sample))
    } else assert.equal(sample, pilotSample)
    const pass = optimistic ? !!rescue && rescue.limit >= gap : Boolean(roles.$survival) && confirm
    return {
      sample,
      bestAV: pass ? 123 : null,
      bestTurn: pass ? 0 : null,
      score: null,
      damage300: 300,
      kills: pass ? 2 : 0,
      intact: pass,
      wipe: !pass,
      ...(rescue
        ? {
            survivalDebt: {
              peak: gap,
              remaining: gap,
              limit: rescue.limit,
              exceeded: gap > rescue.limit,
            },
          }
        : {}),
    }
  }
}

test('低预算为注册三拐一保留真实同号复测，恢复既有站位，不重新提名阵容', () => {
  const result = scout({ ...request, rescue: true, pool: [...line.team].reverse() }, trial(100))
  assert.equal(result.stats.runs, 7)
  assert.equal(result.stats.optimistic, 3)
  assert.equal(result.stats.real, 4)
  assert.equal(result.survival.length, 1)
  const r = result.survival[0]
  assert.equal(r.line.id, line.id)
  assert.ok(r.roles.$survival)
  assert.ok(r.gain >= 100)
  assert.equal(r.before.bestAV, null)
  assert.equal(r.best.bestAV, 123)
  assert.deepEqual(
    r.trials.map((t) => t.sample),
    [realSample, realSample + 1],
  )
  assert.deepEqual(result.candidates, [])
})

test('乐观试算超限仅暂缓本配装，未成对复测或复测失败都不能入选', () => {
  const large = rescueRegistered({ ...request, budget: 3 }, trial(1000000))
  assert.equal(large.stats.exceeded, 1)
  assert.equal(large.cases[0].decision, 'defer')
  assert.equal(large.stats.real, 0)
  const short = rescueRegistered({ ...request, budget: 6 }, trial(100))
  assert.equal(short.cases[0].decision, 'pending')
  assert.deepEqual(short.survival, [])
  assert.equal(short.stats.real, 0)
  const lost = rescueRegistered(request, trial(100, false))
  assert.equal(lost.cases[0].decision, 'unconfirmed')
  assert.deepEqual(lost.survival, [])
  assert.equal(lost.stats.runs, 7)
})

test('额外主属性预筛只暂缓普通分支，三拐一仍可单独验证换装', () => {
  const normal = trial(100)
  const result = scout(
    // 顶配固定星魂，能进入鞋绳预筛。高配存在多种分金，不以原配失败判定。
    { ...request, tier: 2, budget: 24, gate: true, rescue: true, pool: line.team },
    (...args) => {
      if (!args[8]) return normal(...args)
      assert.equal(args[7], undefined)
      return {
        sample: args[4],
        bestAV: null,
        bestTurn: null,
        score: null,
        bossLeft: 0.9,
        damage300: 100,
        intact: true,
        wipe: false,
        kills: 0,
      }
    },
  )
  assert.equal(result.stats.gateDeferred, 1)
  assert.equal(result.stats.gateSaved, result.stats.gateSkipped - result.stats.gateRuns)
  assert.equal(result.stats.gateRuns + result.rescueStats.runs, result.stats.runs)
  assert.equal(result.survival.length, 1)
  assert.equal(result.stats.real, 4)
})
