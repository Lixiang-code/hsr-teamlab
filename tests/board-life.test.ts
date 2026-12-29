import test from 'node:test'
import assert from 'node:assert/strict'
import { assessLife } from '../scripts/boardLife'
import { dueReviews, inactive, reviewable, type Registry } from '../scripts/boardRoster'
import { lineupById } from '../src/engine/lineups'
import { recordSeason, summarizeLife } from '../src/engine/seasonLife'
import { seasonTargets } from '../src/engine/seasonTargets'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import type { SeasonSnapshot, SeasonRow } from '../src/engine/seasonRanking'

const team = lineupById.get('wolf-aha')!
function blank(moc = true): SeasonSnapshot[] {
  return seasonTargets.map((t) => ({
    id: t.id,
    version: 'test',
    samples: benchSamples,
    runs: 0,
    rows: benchGrades.map((_, g) => {
      if ((g !== 0 && g !== 3) || (!moc && t.mode === 'moc')) return []
      const score = t.mode === 'moc' ? null : 0
      const row: SeasonRow = {
        id: team.id,
        roles: {},
        candidates: 1,
        sample: 0,
        damage300: 12,
        bestAV: null,
        bestTurn: null,
        score,
        clear: 0,
        zero: 0,
        flawless: 0,
        trials: Array.from({ length: benchSamples }, () => [score, null, null, 0]),
      }
      return [row]
    }),
  }))
}
const never = () => {
  throw Error('不应开始混沌补测')
}

test('中配四项同时不达综合线，低配直接跟随，不消耗低配补测，也不写入伪赛期', () => {
  const snapshots = blank()
  const runs: number[] = []
  const result = assessLife([], [team], seasonTargets, snapshots, (_l, g, data, full) => {
    assert.equal(full, true)
    runs.push(g)
    return data.result
  })
  assert.deepEqual(runs, [3])
  assert.deepEqual(result.overall, [team.id + '/3'])
  const visible = summarizeLife(result.entries)
  assert.equal(visible.length, 8)
  assert.ok(visible.every((e) => e.comprehensive && e.misses === 0))
  assert.ok(visible.filter((e) => e.tier === 0).every((e) => e.inheritedFrom === 3))
  assert.ok(result.entries.every((e) => !e.history.length))
  const off = inactive(result.entries)
  assert.equal(off(team.id, 0).length, 14)
  assert.equal(off(team.id, 1).length, 0)
  const again = assessLife(result.entries, [team], seasonTargets, blank(), never)
  assert.deepEqual(again.entries, result.entries)
  const reg: Registry = { discoveries: [], history: result.entries, cursor: 0, reviewCursor: 0 }
  assert.deepEqual(dueReviews(reg), [])
  assert.deepEqual(
    reviewable(reg).map((e) => e.tier),
    [3, 3, 3, 3],
  )
  reg.history = reg.history.map((e) =>
    e.mode === 'pf' && e.tier === 3
      ? recordSeason({ ...e, review: true }, { period: 'next', result: 'pass' })
      : e,
  )
  assert.deepEqual(
    dueReviews(reg).map((e) => [e.tier, e.mode]),
    [[0, 'pf']],
  )
})
test('6T 可保玩法，7T 仍可保综合。补测中断或缺少样本不能误退', () => {
  const data = blank()
  const interrupted = assessLife([], [team], seasonTargets, data, () => undefined)
  assert.ok(interrupted.postponed)
  assert.deepEqual(summarizeLife(interrupted.entries), [])
  const result = assessLife([], [team], seasonTargets, data, (_l, g, { result }) => ({
    ...result,
    result: g === 3 ? 'pass' : 'miss',
    best: g === 3 ? 6 : 7,
  }))
  assert.deepEqual(summarizeLife(result.entries), [])
  assert.equal(result.entries.find((e) => e.tier === 0 && e.mode === 'moc')?.preview?.best, 7)
  assert.equal(
    result.entries.find((e) => e.tier === 3 && e.mode === 'moc'),
    undefined,
  )
  const incomplete = assessLife([], [team], seasonTargets, blank(false), never)
  assert.deepEqual(summarizeLife(incomplete.entries), [])
})
test('自动检查只在换期时结算一次，连续两期后只暂停对应玩法，并向下覆盖', () => {
  const pf = seasonTargets.filter((t) => t.mode === 'pf')
  const periods = (n: number, initial: Registry['history']) => {
    const targets = pf.map((t) => ({ ...t, id: t.id + '-' + n }))
    const snaps = blank()
      .filter((s) => pf.some((t) => s.id === t.id))
      .map((s) => ({ ...s, id: s.id + '-' + n }))
    return assessLife(initial, [team], targets, snaps, never).entries
  }
  const first = periods(1, [])
  assert.deepEqual(summarizeLife(first), [])
  assert.deepEqual(periods(1, first), first)
  const second = periods(2, first)
  assert.deepEqual(
    summarizeLife(second).map((e) => e.misses),
    [1, 1],
  )
  assert.deepEqual(periods(2, second), second)
  const third = periods(3, second)
  assert.deepEqual(
    summarizeLife(third).map((e) => [e.tier, e.misses, e.inheritedFrom]),
    [
      [3, 2, undefined],
      [0, 1, 3],
    ],
  )
  assert.deepEqual(
    inactive(third)(team.id, 0),
    pf.map((t) => t.id),
  )
  assert.deepEqual(periods(3, third), third)
})

test('复查顺序也从高到低。来源档恢复后不能越过仍暂停的中配去跑低配', () => {
  const reg: Registry = {
    discoveries: [],
    cursor: 0,
    reviewCursor: 0,
    history: [0, 3, 1].map((tier) => ({
      id: team.id,
      tier,
      mode: 'pf',
      history: [],
      pause: {
        last: { period: 'old', result: 'miss' },
        comprehensive: true,
        inheritedFrom: tier === 1 ? undefined : 1,
      },
    })),
  }
  for (const tier of [1, 3, 0]) {
    const queue = dueReviews(reg)
    assert.deepEqual(
      queue.map((e) => e.tier),
      [tier],
    )
    reg.history = reg.history.map((e) =>
      e.tier === tier ? recordSeason({ ...e, review: true }, { period: 'new', result: 'pass' }) : e,
    )
  }
  assert.equal(reviewable(reg).length, 0)
})
