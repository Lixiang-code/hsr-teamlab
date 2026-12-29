import assert from 'node:assert/strict'
import test from 'node:test'
import {
  lifeKey,
  meets,
  misses,
  recordSeason,
  reviewQueue,
  seasonVerdict,
  settleSeason,
  summarizeLife,
  type LifeEntry,
  type LifeRecord,
} from '../src/engine/seasonLife'
import { lineupById } from '../src/engine/lineups'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import type { SeasonRow, SeasonSnapshot, SeasonTrial } from '../src/engine/seasonRanking'

const as = seasonTargets.filter((t) => t.mode === 'as')
const wolf = lineupById.get('wolf-aha')!
const cast = lineupById.get('cast-tribbie')!
const ellen = lineupById.get('ellen-dragon')!

function life(id = wolf.id, n = 3): LifeEntry {
  return {
    id,
    mode: 'as',
    tier: 1,
    history: Array.from({ length: n }, (_, i) => ({ period: 'period-' + i, result: 'miss' })),
  }
}
function row(score: number, overrides: Partial<SeasonRow> = {}): SeasonRow {
  const av = score >= 2000 ? 4000 - score : null
  return {
    id: wolf.id,
    score,
    bestAV: av,
    bestTurn: null,
    sample: 0,
    damage300: 0,
    roles: {},
    candidates: 2,
    clear: av === null ? 0 : benchSamples,
    flawless: av === null ? 0 : benchSamples,
    zero: 0,
    ...overrides,
  }
}
function snapshot(target: SeasonTarget, rows: SeasonRow[]): SeasonSnapshot {
  return {
    id: target.id,
    version: 'test',
    samples: benchSamples,
    runs: 0,
    rows: benchGrades.map((_, g) => (g === 1 ? rows : [])),
  }
}

test('各玩法使用自己的及格线，耗轮与 AV、得分与击杀分别判定', () => {
  const moc = seasonTargets.find((t) => t.mode === 'moc')!
  const pf = seasonTargets.find((t) => t.mode === 'pf')!
  const king = seasonTargets.filter((t) => t.mode === 'king')
  assert.ok(meets(moc, row(0, { score: null, bestAV: 811, bestTurn: 5 })))
  assert.ok(!meets(moc, row(0, { score: null, bestAV: 580, bestTurn: 6 })))
  assert.ok(!meets(moc, row(0, { score: null, bestAV: null, bestTurn: 0 })))
  assert.ok(meets(pf, row(pf.goal!, { bestAV: null })))
  assert.ok(!meets(pf, row(pf.goal! - 1, { bestAV: null })))
  assert.ok(!meets(as[0], row(as[0].goal!, { bestAV: null })))
  assert.ok(meets(as[0], row(as[0].goal!)))
  assert.ok(!meets(king[0], row(2, { bestAV: 0 })))
  assert.ok(meets(king[0], row(3, { bestAV: 0 })))
  assert.ok(meets(king.at(-1)!, row(1, { bestAV: 100 })))
})

test('整期任一节点真实达标即可保留。缺测、待更新、暂缓或少样本均不足以证明整期未达标', () => {
  const results = as.map(() => row(3100))
  const period = as.map((t) => t.id).join('|')
  results[1] = row(3200)
  assert.deepEqual(seasonVerdict(as, results, false), {
    period,
    result: 'miss',
    node: as[1].id,
    best: 3200,
  })
  assert.equal(seasonVerdict(as, results, true).result, 'needed')
  assert.equal(seasonVerdict(as, results.slice(1), false).result, 'unknown')
  assert.equal(seasonVerdict([], [], false).result, 'unknown')
  for (const weak of [
    undefined,
    row(3500, { pending: true }),
    row(3100, { screened: 1 }),
    row(3100, { tested: 1 }),
    row(3100, { samples: benchSamples - 1 }),
  ]) {
    assert.equal(seasonVerdict(as, [results[0], weak, results[2]], false).result, 'unknown')
  }
  const partial = row(3300, { samples: 1, tested: 1, screened: 1, clear: 1, flawless: 1 })
  assert.deepEqual(seasonVerdict(as, [undefined, partial, undefined], false), {
    period,
    result: 'pass',
    node: as[1].id,
    best: 3300,
  })
})

test('相同赛期重复结算不增加失败次数，未知赛期、过线或整队需要都中断连续未达标', () => {
  const start = life(wolf.id, 2)
  const same = start.history[1]
  assert.equal(misses(recordSeason(start, same)), 2)
  assert.equal(misses(recordSeason(start, { ...same, result: 'unknown' })), 2)
  assert.equal(misses(recordSeason(start, { ...same, result: 'pass' })), 0)
  for (const result of ['unknown', 'needed', 'pass'] as const) {
    const next = recordSeason(start, { period: 'other', result })
    assert.equal(misses(next), 0)
    assert.equal(misses(recordSeason(next, { period: 'later', result: 'miss' })), 1)
  }
  const full = recordSeason(start, { period: 'third', result: 'miss' })
  assert.equal(misses(full), 3)
  assert.equal(start.history.length, 2)
  assert.deepEqual(
    summarizeLife([life(cast.id, 1), start, full]).map((e) => e.misses),
    [2, 3],
  )
})

test('不同玩法和档位独立。能够让两队共同过关的阵容即使单关分数不足也保留', () => {
  const snapshots = as.map((t, i) => {
    const id = i === 0 ? wolf.id : cast.id
    const score = i === 0 ? 3200 : 3500
    const pass = row(score, {
      id,
      trials: Array.from({ length: benchSamples }, (): SeasonTrial => [score, null, 4000 - score, 1]),
    })
    return snapshot(t, [pass, row(1500, { id: ellen.id })])
  })
  const prior: LifeEntry = { ...life(ellen.id), mode: 'pf' }
  const entries = settleSeason([prior, life(ellen.id, 2)], [wolf, cast, ellen], as, snapshots)
  const byKey = new Map(entries.map((e) => [lifeKey(e.id, e.tier, e.mode), e]))
  assert.equal(byKey.get(lifeKey(wolf.id, 1, 'as'))!.history.at(-1)!.result, 'needed')
  assert.equal(byKey.get(lifeKey(cast.id, 1, 'as'))!.history.at(-1)!.result, 'pass')
  assert.equal(misses(byKey.get(lifeKey(ellen.id, 1, 'as'))!), 3)
  assert.equal(misses(byKey.get(lifeKey(ellen.id, 0, 'as'))!), 0)
  assert.deepEqual(byKey.get(lifeKey(ellen.id, 1, 'pf')), prior)
  const stale = structuredClone(snapshots)
  stale[0].rows[1][0].pending = true
  const review = { ...life(), review: true }
  const settled = settleSeason([review], [wolf, cast, ellen], as, stale)
  const old = settled.find((e) => e.id === wolf.id && e.tier === 1)!
  assert.equal(misses(old), 3, '上一轮的待更新成绩不能通过两队组合复活退役队伍')
  assert.ok(!old.review)
  assert.throws(() => settleSeason([], [wolf], as, [...snapshots].reverse()))
  assert.throws(() => settleSeason([], [wolf], [], []))
})

test('复查队列只取满三期且未在复查的项目，优先指定角色并按游标轮转其他队伍', () => {
  const roster = [wolf, cast, ellen]
  const list = [
    life(),
    life(cast.id),
    life(ellen.id),
    life('new', 2),
    { ...life('reviewing'), review: true },
  ]
  const order = (cursor: number, limit: number, heroes: string[] = []) =>
    reviewQueue(list, roster, cursor, limit, heroes).map((e) => e.id)
  assert.deepEqual(order(1, 3), [cast.id, ellen.id, wolf.id])
  assert.deepEqual(order(3, 2), [wolf.id, cast.id])
  assert.deepEqual(order(0, 1, [ellen.team[0]]), [ellen.id])
  assert.deepEqual(order(0, 0), [])
})

test('退役后不自动重复结算。复查未过或证据不全时不恢复，真实过线或整队需要才恢复', () => {
  const retired = life()
  const supplied = as.map((t) => snapshot(t, [row(3600)]))
  const stale = settleSeason([retired], [wolf], as, supplied)
  assert.deepEqual(
    stale.find((e) => e.tier === 1),
    retired,
  )
  const checking = { ...retired, review: true }
  const review = (result: LifeRecord['result']) => recordSeason(checking, { period: 'next', result })
  for (const failure of ['miss', 'unknown'] as const) {
    const entry = review(failure)
    assert.ok(misses(entry) >= 3)
    assert.ok(!entry.review)
  }
  for (const success of ['pass', 'needed'] as const) {
    const entry = review(success)
    assert.equal(misses(entry), 0)
    assert.ok(!entry.review)
  }
})
