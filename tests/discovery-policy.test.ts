import assert from 'node:assert/strict'
import test from 'node:test'
import { admission } from '../scripts/discoveryVerify'
import { freezeField, newFrontier, reassess, shortlist } from '../scripts/board-discover'
import {
  compareField,
  freezeNode,
  percentile,
  rating,
  rosterSize,
  threshold,
} from '../scripts/discoveryPolicy'
import { retentionCheck } from '../scripts/discoveryRetention'
import { assessLife } from '../scripts/boardLife'
import { propose } from '../scripts/scoutGroups'
import { lineups } from '../src/engine/lineups'
import { seasonTargets } from '../src/engine/seasonTargets'
import { isRetired } from '../src/engine/seasonLife'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { benchGrades } from '../src/engine/teamBench'
import { version } from '../src/engine/model'

const target = seasonTargets.find((t) => t.mode === 'pf')!
const line = propose(['1410', '1415', '1403', '1409'])
const tier = 2
const row = (id: string, av: number, hits = 6): SeasonRow => ({
  id,
  roles: {},
  score: 40000,
  bestAV: av,
  bestTurn: null,
  damage300: 1,
  sample: 0,
  candidates: 1,
  clear: hits,
  flawless: hits,
  zero: 0,
  trials: Array.from({ length: 6 }, (_, i) =>
    i < hits ? [40000, null, av, 1] : [25000, null, null, 0],
  ),
})
const own = row(line.id, 76)
const peer = row('mydei-poem', 65)
function snapshot(rows: SeasonRow[]): SeasonSnapshot {
  return {
    id: target.id,
    version,
    samples: 6,
    runs: 6,
    rows: benchGrades.map((_, g) => (g === tier ? rows : [])),
  }
}
const sample = { peers: 27, peerPoints: 34, total: 316, points: 426 }
const policy = { size: 420, comparison: sample }
const h = snapshot([peer])
const record = { node: target.id, tier, line, row: own, reason: '测试', why: '试跑', at: 1 }

test('六百支按四人组合计数，跨节点、换位和晋升只算一次。新队门槛连续变化', () => {
  assert.deepEqual(
    [0, 500, 550, 600, 650, 700, 850].map(threshold),
    [0.6, 0.6, 0.65, 0.7, 0.75, 0.8, 0.8],
  )
  const swap = propose(['1415', '1410', '1403', '1409'])
  assert.equal(rosterSize([line], [record, { ...record, node: 'other', line: swap }]), 1)
  const items = lineups.slice(0, 25).map((l) => ({ ...record, line: l, row: row(l.id, 100) }))
  assert.equal(shortlist(items, target, tier).length, 25)
})
test('同档相似队及全场平滑，平局半分，没有近邻时只参考全场', () => {
  assert.equal(percentile(sample).toFixed(3), '0.642')
  assert.equal(percentile({ peers: 0, peerPoints: 0, total: 20, points: 26 }), 0.65)
  const field = freezeNode(
    snapshot([peer, { ...peer, pending: true }, { ...peer, optimisticSample: 0 }]),
  )[tier]
  assert.equal(field.length, 1)
  assert.deepEqual(compareField(line, target, row(line.id, 65), field), {
    peers: 1,
    peerPoints: 1,
    total: 1,
    points: 1,
  })
  assert.throws(() => percentile({ ...sample, points: 33 }))
})
test('竞争力按最佳实绩入围，单场达标也能入选，旧队有十个百分点保留空间', () => {
  const input = { line, tier, target, history: h }
  assert.equal(admission(input, own).qualified, false)
  const verdict = admission({ ...input, policy }, own)
  assert.ok(verdict.qualified)
  assert.match(verdict.reason, /64.2%.*6\/6/)
  assert.equal(admission({ ...input, policy: { ...policy, size: 600 } }, own).qualified, false)
  assert.equal(
    admission({ ...input, policy: { ...policy, size: 600, keeping: true } }, own).qualified,
    true,
  )
  assert.equal(
    admission({ ...input, policy: { ...policy, size: 700, keeping: true } }, own).qualified,
    false,
  )
  assert.ok(rating(line, target, tier, row(line.id, 76, 4), h, policy))
  assert.match(rating(line, target, tier, row(line.id, 76, 1), h, policy)!.reason, /达标 1\/6/)
  for (const invalid of [
    { ...own, score: 25000, bestAV: null },
    { ...own, trials: own.trials?.slice(0, 4) },
    { ...own, pending: true },
    { ...own, optimisticSample: 1 },
  ])
    assert.equal(rating(line, target, tier, invalid, h, policy), undefined)
})
test('固定比较基准，落选六场可直接复评，重启不重复收录或修改战斗计数', () => {
  const state = newFrontier('test')
  const history = snapshot([
    peer,
    ...lineups
      .filter((l) => l.id !== peer.id && !l.team.some((id) => line.team.includes(id)))
      .slice(0, 16)
      .map((l) => row(l.id, 300)),
  ])
  freezeField(state, (t) => ({ ...history, id: t.id }), 'v1')
  const resumed = structuredClone(state)
  freezeField(resumed, () => assert.fail('同规则不重建'), 'v1')
  resumed.declined = [record, record]
  assert.equal(reassess(resumed, [], () => h).length, 1)
  assert.equal(resumed.feed.items.length, 1)
  assert.equal(resumed.feed.runs, 0)
  assert.equal(resumed.feed.verified, 0)
  assert.deepEqual(
    reassess(resumed, [], () => h),
    [],
  )
  freezeField(resumed, (t) => ({ ...h, id: t.id }), 'v2')
  assert.equal(resumed.benchmark![target.id][tier].length, 1)
})
test('晋升队观察按独立赛期计数，未满两期不退役，不误伤低档和缺测', () => {
  const entry = { ...line, id: 'scout-1410-1415-1403-1409' }
  const snap = snapshot([peer, own])
  const context = {
    size: 420,
    discovered: new Set([entry.id]),
    benchmark: { [target.id]: freezeNode(snap) },
  }
  const r = retentionCheck([target], [snap], tier, context)
  assert.equal(r(entry, [undefined], { result: 'pass', period: target.id }).result, 'unknown')
  const assess = (id: string, entries: Parameters<typeof assessLife>[0]) =>
    assessLife(entries, [entry], [{ ...target, id }], [{ ...snap, id }], () => assert.fail(), true, {
      ...context,
      benchmark: { [id]: freezeNode(snap) },
    }).entries
  const first = assess(target.id, [])
  const repeat = assess(target.id, first)
  const get = (all: typeof first) => all.find((e) => e.tier === tier)!
  assert.equal(get(repeat).history.length, 1)
  assert.equal(get(repeat).history[0].result, 'miss')
  assert.ok(!isRetired(get(repeat)))
  const second = assess(seasonTargets.find((t) => t.mode === 'pf' && t.id !== target.id)!.id, repeat)
  assert.ok(isRetired(get(second)))
  assert.ok(!second.some((e) => e.tier !== tier && isRetired(e)))
})
