import assert from 'node:assert/strict'
import test from 'node:test'
import { discoveryBatch, discoveryScope, newFrontier, followDiscovery } from '../scripts/board-discover'
import { nextFollowup } from '../scripts/discoveryFollowup'
import { realSample, verifyCount } from '../scripts/scoutSearch'
import type { shot } from '../scripts/boardRound'
import { propose, rosterKey } from '../scripts/scoutGroups'
import { lineupById } from '../src/engine/lineups'
import { version } from '../src/engine/model'
import type { SeasonSnapshot, SeasonRow } from '../src/engine/seasonRanking'
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { benchGrades, benchSamples } from '../src/engine/teamBench'

const target = seasonTargets.find((t) => t.mode === 'pf')!
const line = propose(['1410', '1415', '1403', '1409'])
const known = lineupById.get('wolf-aha')!
const key = rosterKey(line.team)
const row: SeasonRow = {
  id: known.id,
  roles: {},
  candidates: 1,
  clear: 6,
  zero: 0,
  flawless: 6,
  damage300: 100,
  sample: 0,
  score: 36000,
  bestAV: 400,
  bestTurn: null,
  trials: Array.from({ length: benchSamples }, () => [36000, null, 400, 1]),
}
const history: SeasonSnapshot = {
  id: target.id,
  samples: benchSamples,
  runs: 6,
  version,
  rows: benchGrades.map(() => [row]),
}
function seed(tier = 1) {
  const state = newFrontier('neighbor-test')
  state.feed.items.push({
    node: target.id,
    tier,
    line,
    row: { ...row, id: line.id, roles: { '#1409': '6' }, choice: 'source-only' },
    reason: '冲分',
    why: '交叉搭配',
    at: 2,
  })
  return state
}
const options = { budget: 30 }
const simulate: typeof shot = (_line, _tier, _roles, node, sample, choice, optimistic) => {
  assert.equal(optimistic, false)
  assert.ok(
    (sample >= 0 && sample < benchSamples) ||
      (sample >= realSample && sample < realSample + verifyCount),
  )
  assert.notEqual(choice, 'source-only')
  const t = seasonTargets.find((x) => x.id === node)!
  return {
    sample,
    score: t.maxScore ?? null,
    bestAV: 100,
    bestTurn: t.mode === 'moc' ? 0 : null,
    damage300: 100,
    intact: true,
    wipe: false,
    kills: 1,
  }
}
function historyFor(t: SeasonTarget) {
  const peer = {
    ...row,
    bestTurn: t.mode === 'moc' ? 2 : null,
    score: t === target ? 36000 : (t.maxScore ?? null),
  }
  return { ...history, id: t.id, rows: benchGrades.map(() => [peer]) }
}

function runRegular(state: ReturnType<typeof seed>) {
  discoveryBatch(
    {
      state,
      target,
      tier: 1,
      source: [line],
      pool: line.team,
      required: line.team,
      why: '原轮询',
      history,
      top: 1,
      budget: 16,
    },
    () => assert.fail('已登记队不再模拟'),
  )
}

test('低中高顶双向推荐，换位、已登记、独立引擎和不完整记录均不触发', () => {
  for (const [tier, tiers] of [
    [0, [3]],
    [3, [1, 0]],
    [1, [2, 3]],
    [2, [1]],
  ] as const) {
    const state = seed(tier)
    for (const t of tiers) {
      const next = nextFollowup(state, [])!
      assert.equal(next.kind, 'tier')
      assert.equal(next.target, target)
      assert.equal(next.tier, t)
      state.checked[discoveryScope(target, t)] = [key]
    }
    assert.notEqual(nextFollowup(state, [])?.kind, 'tier')
  }
  const state = seed()
  assert.equal(nextFollowup(state, [], target.id), undefined)
  assert.equal(nextFollowup(state, [propose(['1409', '1415', '1410', '1403'])]), undefined)
  state.feed.items[0].row.trials = []
  assert.equal(nextFollowup(state, []), undefined)
})

test('邻档重新试装，待查队只消费一次，落选不重复，常规轮询和正式任务优先', () => {
  const state = seed()
  const top = discoveryScope(target, 2)
  const mid = discoveryScope(target, 3)
  state.queues[mid] = {
    pending: [{ team: line.team, roles: {}, why: '待查', reason: 'gate' }],
    nominated: [],
  }
  state.feed.checked = 1
  let runs = 0
  const review = () =>
    followDiscovery(state, [known], historyFor, options, (...args) => {
      runs++
      const result = simulate(...args)
      return args[1] === 2 ? result : { ...result, score: 27000, bestAV: null }
    })
  assert.equal(
    followDiscovery(state, [], historyFor, { ...options, idle: () => false }, simulate),
    undefined,
  )
  const first = review()
  assert.ok(first?.verified)
  assert.equal(first.accepted, true)
  assert.equal(state.feed.items.find((v) => v.tier === 2)?.row.trials?.length, benchSamples)
  assert.equal(review(), undefined)
  assert.deepEqual(state.feed.visits, {})
  runRegular(state)
  assert.equal(state.feed.visits?.[target.id + '/1'], 1)
  state.followTurn = 0
  const second = review()
  assert.ok(second?.verified)
  assert.equal(second.accepted, false)
  assert.equal(
    state.feed.items.find((v) => v.tier === 3),
    undefined,
  )
  assert.equal(state.feed.verified, 2)
  assert.equal(state.feed.checked, 2)
  assert.equal(state.feed.runs, runs)
  assert.equal(state.queues[mid].pending.length, 0)
  assert.deepEqual(state.checked[top], [key])
  assert.deepEqual(state.checked[mid], [key])
})

test('邻档、同玩法跨节点、跨玩法同档按 3∶2∶1 轮换，跳过独立节点并为旧记录留机会', () => {
  const state = seed()
  for (const [turn, kind] of ['tier', 'node', 'tier', 'mode', 'node', 'tier'].entries()) {
    state.followTurn = turn
    const next = nextFollowup(state, [])!
    assert.equal(next.kind, kind)
    assert.equal(next.target === target, kind === 'tier')
    assert.equal(next.target.mode === target.mode, kind !== 'mode')
    assert.equal(next.tier === 1, kind !== 'tier')
    if (kind !== 'tier') assert.notEqual(nextFollowup(state, [], next.target.id)?.target, next.target)
  }
  state.followTurn = 1
  assert.equal(
    followDiscovery(structuredClone(state), [], historyFor, { budget: 4 }, simulate)?.kind,
    'tier',
  )
  const other = seasonTargets.find((t) => t.mode === 'as')!
  state.feed.items.push({ ...state.feed.items[0], node: other.id, at: 1 })
  assert.equal(nextFollowup(state, [])?.origin.node, target.id)
  state.followTurn = 12
  assert.equal(nextFollowup(state, [])?.origin.node, other.id)
})

test('两场独立预试不达线只停止追测，不污染常规探索；每个其他玩法只试一个入口', () => {
  let state = seed()
  const modes = new Set()
  for (let i = 0; i < 3; i++) {
    state.followTurn = 3
    const next = nextFollowup(state, [])!
    assert.equal(next.kind, 'mode')
    modes.add(next.target.mode)
    const scope = discoveryScope(next.target, 1)
    const log = followDiscovery(
      state,
      [],
      () => assert.fail('预试失败无需读正式榜'),
      options,
      (...args) => ({ ...simulate(...args), score: 0, bestAV: null, bestTurn: null }),
    )!
    assert.equal(log.verified, false)
    assert.equal(log.preview, 2)
    assert.deepEqual(state.crossMisses?.[scope], [key])
    assert.equal(state.checked[scope], undefined)
    state = JSON.parse(JSON.stringify(state))
    runRegular(state)
  }
  assert.equal(modes.size, 3)
  assert.equal(state.feed.runs, 6)
  state.followTurn = 3
  assert.notEqual(nextFollowup(state, [])?.kind, 'mode')
})

test('接近门槛的跨节点预试被抢占，从提名恢复，不重复预试且只采纳六场正式成绩', () => {
  const state = seed()
  state.followTurn = 1
  const next = nextFollowup(state, [])!
  const scope = discoveryScope(next.target, 1)
  const samples: number[] = []
  const play: typeof shot = (...args) => {
    samples.push(args[4])
    const result = simulate(...args)
    return args[4] >= realSample ? { ...result, score: 27500, bestAV: null } : result
  }
  const first = followDiscovery(state, [], historyFor, { ...options, shouldYield: () => true }, play)!
  assert.equal(first.verified, false)
  assert.deepEqual(samples, [realSample, realSample + 1])
  assert.equal(state.queues[scope].nominated[0].reason, 'pause')
  const resumed = structuredClone(state)
  assert.equal(nextFollowup(resumed, []), undefined)
  runRegular(resumed)
  resumed.followTurn = 1
  const second = followDiscovery(resumed, [], historyFor, options, play)!
  assert.equal(second.key, first.key)
  assert.ok(second.verified)
  assert.equal(second.preview, 0)
  assert.equal(second.accepted, true)
  assert.equal(resumed.queues[scope].nominated.length, 0)
  assert.equal(resumed.feed.items.at(-1)?.row.trials?.length, 6)
  assert.equal(resumed.feed.runs, samples.length)
  assert.equal(resumed.feed.checked, 1)
  assert.equal(samples.filter((s) => s >= realSample).length, 2)
})

test('连续胜出并重载断点，四人组合在每个目标节点和档位只核一次，最终耗尽', () => {
  let state = seed(0)
  const seen = new Set([target.id + '/0'])
  const paths = new Set()
  const limit = seasonTargets.length * benchGrades.length
  for (let i = 0; i < limit; i++) {
    const next = nextFollowup(state, [])
    if (!next) break
    const v = followDiscovery(state, [], historyFor, options, simulate)!
    assert.ok(v.verified)
    assert.equal(v.accepted, true, v.key + ' ' + v.reason)
    assert.equal(seen.has(v.key), false, v.key)
    assert.equal(v.preview, v.kind === 'tier' ? 0 : 2)
    paths.add(v.kind)
    seen.add(v.key)
    state = JSON.parse(JSON.stringify(state))
    runRegular(state)
  }
  assert.equal(paths.size, 3)
  assert.equal(seen.size, limit)
  assert.equal(state.feed.verified, limit - 1)
  assert.equal(nextFollowup(state, []), undefined)
  state.feed.items = state.feed.items.filter((d) => d.tier !== 3)
  assert.equal(nextFollowup(state, []), undefined)
})
