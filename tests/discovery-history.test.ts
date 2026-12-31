import assert from 'node:assert/strict'
import test from 'node:test'
import {
  discoveryScope,
  freezeField,
  newFrontier,
  prepareHistory,
  recoverHistory,
} from '../scripts/board-discover'
import { creditHistory, type HistoryHint } from '../scripts/discoveryHistory'
import { discoveryRunLimit } from '../scripts/discoveryVerify'
import { realSample } from '../scripts/scoutSearch'
import type { shot } from '../scripts/boardRound'
import { propose, rosterKey } from '../scripts/scoutGroups'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { version } from '../src/engine/model'
import { seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonSnapshot, SeasonRow } from '../src/engine/seasonRanking'

const target = seasonTargets.find((t) => t.mode === 'pf')!
const tier = 2,
  scope = discoveryScope(target, tier)
const a = propose(['1410', '1415', '1403', '1409'])
const b = propose(['1506', '1501', '8009', '1503'])
const key = rosterKey(a.team)
const row: SeasonRow = {
  id: 'mydei-poem',
  roles: {},
  score: 35000,
  bestAV: 300,
  bestTurn: null,
  damage300: 1,
  sample: 0,
  candidates: 1,
  clear: 6,
  flawless: 6,
  zero: 0,
  trials: Array.from({ length: 6 }, () => [35000, null, 300, 1]),
}
const h: SeasonSnapshot = {
  id: target.id,
  version,
  samples: benchSamples,
  rows: benchGrades.map(() => [row]),
  runs: 6,
}
const finding = {
  node: target.id,
  tier,
  line: a,
  row: {
    ...row,
    id: a.id,
    score: 40000,
    trials: row.trials!.map(() => [40000, null, 300, 1] as [number, null, number, 1]),
  },
  at: 1,
  reason: '旧规则落选',
  why: '历史',
}
const hit: typeof shot = (_l, _t, _r, _n, sample) => ({
  sample,
  bestAV: 80,
  bestTurn: null,
  damage300: 1000,
  score: 40000,
  intact: true,
  wipe: false,
  kills: 1,
})
const miss: typeof shot = (...args) => ({ ...hit(...args), score: 5000, bestAV: null })
const options = { budget: 180, top: 3, stop: () => false }
const hint: HistoryHint = { scope, team: a.team, source: 'qualified' }
function seed(hints: HistoryHint[] = []) {
  const state = newFrontier('same')
  state.checked[scope] = [key]
  state.leads[target.id + '/' + tier] = ['1410']
  prepareHistory(state, [], () => h, undefined, hints)
  return state
}
function earn(state: ReturnType<typeof seed>, runs = 180) {
  for (let i = 0; i < 4; i++) creditHistory(state, runs)
}

test('一次规则升级只复评一次。完整六场不花预算，已覆盖、待核、错误作用域和已登记阵容均让位', () => {
  const s = newFrontier('same')
  s.declined = [finding]
  const waiting = propose(['1506', '1501', '8009', '1505'])
  s.checked[scope] = [key, rosterKey(b.team), rosterKey(waiting.team)]
  s.checked[scope + '-old'] = [rosterKey(['1502', '1503', '1506', '1512'])]
  s.queues[scope] = {
    pending: [],
    nominated: [{ team: waiting.team, roles: {}, why: '常规试算', reason: 'quota' }],
  }
  const upgrade = prepareHistory(s, [b], () => h, undefined, [hint])
  assert.equal(upgrade?.accepted.length, 1)
  assert.equal(upgrade?.pending, 0)
  assert.equal(s.feed.runs, 0)
  assert.equal(s.queues[scope].nominated.length, 1)
  s.checked[scope].push(rosterKey(['1502', '1503', '1506', '1512']))
  assert.equal(
    prepareHistory(s, [], () => assert.fail()),
    undefined,
  )
  assert.equal(s.history!.pending.length, 0)
  s.history!.version = 'older'
  assert.equal(prepareHistory(s, [b], () => h)?.pending, 1)
  s.benchmarkRules = 'old'
  freezeField(s, (t) => ({ ...h, id: t.id }), 'changed')
  assert.equal(s.history, undefined)
  assert.equal(s.declined, undefined)
})

test('换位去重，历史达标直接复核。未攒够四窗、实际场次不足、常规优先、抢占时不运行', () => {
  const s = seed([hint, { ...hint, team: ['1415', '1410', '1403', '1409'] }])
  const q = s.history!
  assert.equal(q.pending.length, 1)
  const run = () => recoverHistory(s, [], () => h, options, hit)
  const cost = discoveryRunLimit(a, tier, target)
  for (let i = 0; i < 3; i++) creditHistory(s, cost)
  creditHistory(s, 0)
  assert.equal(run(), undefined)
  creditHistory(s, cost - 1)
  assert.equal(run(), undefined)
  creditHistory(s, 1)
  s.regularDue = true
  assert.equal(run(), undefined)
  delete s.regularDue
  assert.equal(
    recoverHistory(s, [], () => h, { ...options, stop: () => true }, hit),
    undefined,
  )
  const r = run()!
  assert.equal(r.error, undefined)
  assert.equal(r.screened, 0)
  assert.equal(r.verified, 1)
  assert.equal(r.accepted.length, 1)
  assert.deepEqual(s.feed.items[0].line.team, a.team)
  assert.equal(s.feed.items[0].row.trials!.length, 6)
  assert.equal(s.feed.runs, q.runs)
  assert(q.runs * 4 <= q.regularRuns)
  assert.equal(q.regularWindows, 0)
  assert.equal(s.feed.checked, 0)
  assert.equal(s.checked[scope].length, 1)
  assert.deepEqual(s.feed.visits, {})
  assert.equal(s.followTurn, undefined)
  earn(s)
  assert.equal(run(), undefined)
})

test('跨节点入选先试，两场过线后被抢占，重启保留站位且不重复预试。正式复核落选保存六场', () => {
  const s = seed([{ scope, team: b.team, source: 'archive' }])
  s.feed.items.push({ ...finding, node: 'other', line: b, row: { ...finding.row, id: b.id } })
  earn(s)
  const calls: number[] = []
  const first = recoverHistory(
    s,
    [],
    () => h,
    { ...options, stop: () => calls.length >= 2 },
    (...args) => {
      assert.equal(args[0].id, b.id)
      calls.push(args[4])
      return hit(...args)
    },
  )
  assert.deepEqual(calls, [realSample, realSample + 1])
  assert.equal(first?.verified, 0)
  assert.equal(first?.runs, 2)
  const resumed: typeof s = JSON.parse(JSON.stringify(s))
  assert.equal(
    prepareHistory(resumed, [], () => h),
    undefined,
  )
  const run = () =>
    recoverHistory(
      resumed,
      [],
      () => h,
      { ...options, top: 1 },
      (...args) => {
        calls.push(args[4])
        return miss(...args)
      },
    )
  assert.equal(run(), undefined)
  earn(resumed)
  const second = run()!
  assert.equal(second.error, undefined)
  assert.equal(second.screened, 0)
  assert.equal(second.verified, 1)
  assert.equal(calls.filter((id) => id >= realSample).length, 2)
  assert.equal(resumed.declined?.[0].row.trials?.length, 6)
  assert.equal(resumed.history?.pending.length, 1)
  assert.equal(resumed.feed.runs, calls.length)
  assert.equal(resumed.feed.checked, 1)
  assert.equal(resumed.history!.windows, 2)
})

test('普通历史候选只做两场低成本筛选，未达标不发布。已被常规探索覆盖的旧任务候选退出', () => {
  const s = seed([{ scope, team: b.team, source: 'archive' }])
  s.checked[scope].push(rosterKey(b.team))
  earn(s)
  const r = recoverHistory(s, [], () => assert.fail(), options, miss)!
  assert.equal(r.error, undefined)
  assert.deepEqual([r.runs, r.verified, r.remaining, s.history!.skipped], [2, 0, 0, 1])
  assert.equal(s.feed.items.length, 0)
  assert.equal(s.declined?.length, 0)
  assert.deepEqual(s.checked[scope], [key, rosterKey(b.team)])
})

test('旧候选异常时隔离单条，已用场次照扣，后续任务可以继续', () => {
  const s = seed([hint, { ...hint, team: b.team }])
  earn(s)
  const r = recoverHistory(
    s,
    [],
    () => h,
    options,
    () => {
      throw Error('已失效')
    },
  )!
  assert.match(r.error!, /已失效/)
  assert.equal(r.runs, 1)
  assert.equal(s.history!.failed?.length, 1)
  assert.equal(s.history!.pending.length, 1)
  assert.equal(s.history!.regularWindows, 0)
  earn(s)
  assert.equal(recoverHistory(s, [], () => h, options, hit)?.verified, 1)
})
