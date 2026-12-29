import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  currentFrontier,
  discoveryBatch,
  discoveryScope,
  frontierName,
  newFrontier,
} from '../scripts/board-discover'
import type { shot } from '../scripts/boardRound'
import { propose, rosterKey, type Quartet } from '../scripts/scoutGroups'
import { getTarget, realSample, pilotSample, rescueRegistered } from '../scripts/scoutSearch'
import { version } from '../src/engine/model'
import { lineupById } from '../src/engine/lineups'
import { benchGrades, benchSamples } from '../src/engine/teamBench'

const pool = ['1510', '1004', '1313', '1414', '1224', '1512', '1306', '1217']
const tier = 1
const target = getTarget('hall-1037-upper')
const scope = discoveryScope(target, tier)
const history = {
  id: target.id,
  version,
  samples: benchSamples,
  rows: benchGrades.map(() => []),
  runs: 0,
}
const options = {
  target,
  tier,
  history,
  pool,
  required: [pool[0]],
  source: [propose(pool.slice(0, 4) as Quartet)],
  budget: 180,
  top: 3,
  why: '队伍补查',
}
const miss: typeof shot = (_line, _tier, _roles, _node, sample) => ({
  sample,
  bestAV: null,
  bestTurn: null,
  damage300: 1000,
  score: null,
  intact: false,
  wipe: true,
  kills: 0,
})

test('#8 初筛 20 队，下一轮只为暂缓的 14 队补两场，同时继续发现新组合', () => {
  const state = newFrontier('same')
  const first = discoveryBatch({ ...options, state }, miss)
  const done = new Set(state.checked[scope])
  assert.deepEqual([first.checked, done.size, first.pending], [20, 6, 14])
  const waiting = new Map(state.queues[scope].pending.map((v) => [rosterKey(v.team), v]))
  const calls = new Map<string, number[]>()
  const second = discoveryBatch({ ...options, state }, (...args) => {
    const [line, , roles, , sample, choice, optimistic] = args
    const key = rosterKey(line.team)
    assert.ok(!done.has(key))
    const queued = waiting.get(key)
    if (queued) {
      assert.deepEqual(
        [line.team, roles, choice, optimistic],
        [queued.team, queued.roles, queued.choice, false],
      )
      calls.set(key, [...(calls.get(key) ?? []), sample])
    }
    return miss(...args)
  })
  assert.equal(calls.size, 14)
  for (const samples of calls.values()) assert.deepEqual(samples, [realSample, realSample + 1])
  assert.equal(second.reviewRuns, 28)
  assert.ok(second.checked > 0 && second.runs <= 180)
  assert.equal(state.feed.checked, first.checked + second.checked)
  assert.equal(second.totalRuns, first.runs + second.runs)
  assert.equal(second.totalRuns, state.feed.runs)
  const third = discoveryBatch({ ...options, state }, miss)
  assert.equal(third.pending, 0)
  const fourth = discoveryBatch({ ...options, state }, () => assert.fail('已完成组合不再试算'))
  assert.equal(fourth.runs, 0)
  assert.equal(state.checked[scope].length, state.feed.checked)
  assert.deepEqual(state.feed.items, [])
})

test('复查不依赖本轮八人池，限额内按排队顺序推进，未轮到者无需重排', () => {
  const state = newFrontier('same')
  discoveryBatch({ ...options, state }, miss)
  const first = state.queues[scope].pending.slice()
  const fresh = ['1407', '1413', '1404', '1409', '1415', '1205']
  const seen = new Set<string>()
  const next = discoveryBatch(
    { ...options, state, budget: 40, pool: fresh, required: [fresh[0]] },
    (...args) => {
      if (args[0].team.includes('1510')) seen.add(rosterKey(args[0].team))
      return miss(...args)
    },
  )
  assert.deepEqual(
    [...seen],
    first.slice(0, 4).map((p) => rosterKey(p.team)),
  )
  assert.equal(next.reviewRuns, 8)
  assert.ok(next.checked > 0 && next.runs <= 40)
  assert.deepEqual(state.queues[scope].pending.slice(0, 10), first.slice(4))
})

test('同一组合的不同档位、节点、分金规则独立去重，已登记队不再补查', () => {
  const state = newFrontier('same')
  const team = pool.slice(0, 4) as Quartet
  const input = { ...options, state, pool: team, source: [] }
  state.checked[target.id + '/1'] = [rosterKey(team)]
  assert.ok(discoveryBatch(input, miss).runs > 0)
  assert.ok(discoveryBatch({ ...input, tier: 3 }, miss).runs > 0)
  const other = getTarget('hall-1037-lower')
  assert.ok(
    discoveryBatch({ ...input, target: other, history: { ...history, id: other.id } }, miss).runs > 0,
  )
  assert.equal(discoveryBatch({ ...input, pool: [...team].reverse() }, miss).runs, 0)
  const queued = newFrontier('queued')
  discoveryBatch({ ...options, state: queued }, miss)
  const promoted = queued.queues[scope].pending[0].team
  const source = [propose(promoted)]
  const next = discoveryBatch({ ...options, state: queued, pool: promoted, source }, (...args) => {
    assert.notEqual(rosterKey(args[0].team), rosterKey(promoted))
    return miss(...args)
  })
  assert.equal(next.retried, 13)
  assert.ok(queued.checked[scope].includes(rosterKey(promoted)))
})

test('旧去重表按原范围一次性补查，读档保留已知主输出、计数和完成状态', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'discovery-migration-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const team = pool.slice(0, 4) as Quartet
  const id = rosterKey(team)
  const old = newFrontier('old')
  old.checked[scope] = [id, id]
  old.leads[target.id + '/1'] = ['1510']
  old.feed.checked = 1
  const file = join(dir, frontierName)
  writeFileSync(file, JSON.stringify({ ...old, queues: undefined, spent: 30 }))
  const state = currentFrontier(dir, 'old')
  assert.equal(state.queues[scope].pending[0].reason, 'legacy')
  const fixed = { ...options, pool: team, source: [] }
  const result = discoveryBatch({ ...fixed, state }, (...args) => {
    assert.equal(args[0].team[0], '1510')
    return miss(...args)
  })
  assert.equal(result.retried, 1)
  assert.ok(result.reviewRuns > 2 && result.reviewRuns <= 36)
  assert.equal(result.totalRuns, 30 + result.reviewRuns)
  assert.equal(state.feed.checked, 1)
  writeFileSync(file, JSON.stringify(state))
  assert.equal(discoveryBatch({ ...fixed, state: currentFrontier(dir, 'old') }, miss).runs, 0)
  assert.deepEqual(currentFrontier(dir, 'new'), newFrontier('new'))
})

test('鞋绳暂缓只补常规配装筛选和两场复核，不重复加成探路', () => {
  const team: Quartet = ['1510', '1004', '1313', '1512']
  const state = newFrontier('gate')
  state.queues[scope] = { pending: [{ team, roles: {}, reason: 'gate', why: '待试装' }], nominated: [] }
  const calls: number[] = []
  const result = discoveryBatch({ ...options, state, pool: team, source: [] }, (...args) => {
    assert.equal(args[8], undefined)
    calls.push(args[4])
    return miss(...args)
  })
  assert.equal(result.pending, 0)
  assert.equal(result.checked, 0)
  assert.ok(calls.length > 2 && calls.slice(0, -2).every((s) => s === pilotSample))
  assert.deepEqual(calls.slice(-2), [realSample, realSample + 1])
})

test('小窗口可积攒补查份额，单批容不下的旧队不挡住后面两场复核', () => {
  const state = newFrontier('small')
  const team = pool.slice(0, 4) as Quartet
  const request = { ...options, state, pool: team, source: [], budget: 16 }
  const legacy = { team, roles: {}, reason: 'legacy' as const, why: '旧批次' }
  state.queues[scope] = { pending: [legacy], nominated: [] }
  for (let i = 0; i < 5 && state.queues[scope].pending.length; i++) {
    const r = discoveryBatch(request, miss)
    assert.ok(r.runs <= request.budget && r.reviewRuns <= Math.floor(((i + 1) * request.budget) / 5))
  }
  assert.equal(state.queues[scope].pending.length, 0)
  const another = newFrontier('smaller')
  const other = propose(['1510', '1313', '1217', '1414'])
  another.queues[scope] = {
    pending: [legacy, { team: other.team, roles: {}, reason: 'budget', why: '待补两场' }],
    nominated: [],
  }
  for (let i = 0; i < 6; i++)
    discoveryBatch({ ...request, state: another, budget: 5 }, (...args) => {
      assert.equal(args[0].id, other.id)
      return miss(...args)
    })
  assert.equal(another.feed.runs, 2)
  assert.deepEqual(another.queues[scope].pending, [legacy])
  assert.equal(discoveryBatch({ ...request, state: another, budget: 180 }, miss).retried, 1)
})

test('保命换装轮到时至少完成一个独立分支，之后在下一次预筛之前让位', () => {
  const source = [lineupById.get('rush-voyage-double')!]
  const result = rescueRegistered(
    { node: target.id, tier, source, budget: 90, shouldYield: () => true },
    miss,
  )
  assert.equal(result.stats.checked, 1)
  assert.equal(result.stats.runs, 2)
  assert.equal(result.stats.pending, 1)
  assert.equal(result.cases[0].decision, 'no-gap')
})
