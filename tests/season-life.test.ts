import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyEntry,
  isRetired,
  lifeKey,
  meets,
  misses,
  recordSeason,
  retained,
  reviewQueue,
  seasonEvidence,
  seasonVerdict,
  settleSeason,
  severe,
  summarizeLife,
  type LifeEntry,
  type LifeRecord,
} from '../src/engine/seasonLife'
import { lineupById } from '../src/engine/lineups'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import type { SeasonRow, SeasonSnapshot, SeasonTrial } from '../src/engine/seasonRanking'

const as = seasonTargets.filter((t) => t.mode === 'as')
const moc = seasonTargets.find((t) => t.mode === 'moc')!
const pf = seasonTargets.find((t) => t.mode === 'pf')!
const king = seasonTargets.filter((t) => t.mode === 'king')
const wolf = lineupById.get('wolf-aha')!
const cast = lineupById.get('cast-tribbie')!
const ellen = lineupById.get('ellen-dragon')!

function life(id = wolf.id, n = 2): LifeEntry {
  return {
    id,
    mode: 'as',
    tier: 1,
    history: Array.from({ length: n }, (_, i) => ({ period: 'period-' + i, result: 'miss' })),
  }
}
function row(score: number, overrides: Partial<SeasonRow> = {}): SeasonRow {
  const av =
    overrides.bestAV !== undefined
      ? overrides.bestAV
      : score >= 2000 && score <= 4000
        ? 4000 - score
        : null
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

test('探索入选沿用原目标，和退役保留线独立', () => {
  assert.ok(meets(moc, row(0, { score: null, bestAV: 811, bestTurn: 5 })))
  assert.ok(!meets(moc, row(0, { score: null, bestAV: 580, bestTurn: 6 })))
  assert.ok(!meets(moc, row(0, { score: null, bestAV: null, bestTurn: 0 })))
  assert.ok(meets(pf, row(pf.goal!, { bestAV: null })))
  assert.ok(!meets(pf, row(pf.goal! - 1, { bestAV: null })))
  assert.ok(!meets(as[0], row(as[0].goal!, { bestAV: null })))
  assert.ok(meets(as[0], row(as[0].goal!)))
  assert.ok(!meets(as[0], row(3299)))
  assert.ok(!meets(king[0], row(2, { bestAV: 0 })))
  assert.ok(meets(king[0], row(3, { bestAV: 0 })))
  assert.ok(meets(king.at(-1)!, row(1, { bestAV: 100 })))
})

test('玩法保留线包含混沌 6T、虚构 30000、末日击杀 3000 和仲裁 1 星', () => {
  assert.ok(retained(moc, row(0, { score: null, bestAV: 730, bestTurn: 6 })))
  assert.ok(!retained(moc, row(0, { score: null, bestAV: 810, bestTurn: 7 })))
  assert.ok(!retained(moc, row(0, { bestAV: null, bestTurn: 0 })))
  assert.ok(!retained(moc, row(0, { bestAV: 300, bestTurn: null })))
  assert.ok(retained(pf, row(30000, { bestAV: null })))
  assert.ok(!retained(pf, row(29999, { bestAV: null })))
  assert.ok(retained(as[0], row(3000)))
  assert.ok(!retained(as[0], row(2999)))
  assert.ok(!retained(as[0], row(3100, { bestAV: null })))
  for (const target of king) {
    assert.ok(retained(target, row(1, { bestAV: 0 })))
    assert.ok(!retained(target, row(0, { bestAV: 350 })))
    assert.ok(!retained(target, row(1, { bestAV: null })))
  }
})

test('整期任一节点真实达标即可保留。缺测、待更新、暂缓或少样本均不足以证明整期未达标', () => {
  const results = as.map(() => row(2800))
  const period = as.map((t) => t.id).join('|')
  results[1] = row(2900)
  assert.deepEqual(seasonVerdict(as, results, false), {
    period,
    result: 'miss',
    node: as[1].id,
    best: 2900,
  })
  assert.equal(seasonVerdict(as, results, true).result, 'needed')
  assert.equal(seasonVerdict(as, results.slice(1), false).result, 'unknown')
  assert.equal(seasonVerdict([], [], false).result, 'unknown')
  for (const weak of [
    undefined,
    row(3500, { pending: true }),
    row(2100, { screened: 1 }),
    row(2100, { tested: 1 }),
    row(2100, { budgetPending: true }),
    row(2100, { samples: benchSamples - 1 }),
    row(2100, { trials: [[2100, null, 1900, 0]] }),
    row(2100, { score: null }),
  ]) {
    assert.equal(seasonVerdict(as, [results[0], weak, results[2]], false).result, 'unknown')
    assert.ok(!severe('as', [row(2100), weak]))
  }
  const partial = row(3000, { samples: 1, tested: 1, screened: 1, clear: 1, flawless: 1 })
  assert.deepEqual(seasonVerdict(as, [undefined, partial, undefined], false), {
    period,
    result: 'pass',
    node: as[1].id,
    best: 3000,
  })
})

test('综合退役要求全分路严重落后，任一过线分路即保留', () => {
  assert.ok(!severe('moc', []))
  const timeout = row(0, { score: null, bestAV: null })
  assert.ok(severe('moc', [timeout, timeout, timeout]))
  assert.ok(!severe('moc', [timeout, row(0, { bestTurn: 7, bestAV: 810 })]))
  assert.ok(severe('pf', [row(19999, { bestAV: null })]))
  assert.ok(!severe('pf', [row(9000), row(20000, { bestAV: null })]))
  assert.ok(severe('as', [row(2599), row(2600, { bestAV: null })]))
  assert.ok(!severe('as', [row(0), row(2600)]))
  assert.ok(
    severe(
      'king',
      king.map(() => row(0)),
    ),
  )
  assert.ok(!severe('king', [row(0), row(0, { bestAV: 0 })]))
})

test('配装和原配的替补均可保留阵容，乐观过线只阻止综合退役', () => {
  const weak = row(1800)
  const variants = row(1900, {
    paired: row(2400, { alternatives: [row(3200)] }),
    alternatives: [row(3100), row(3500, { pending: true })],
  })
  const result = seasonVerdict(as, [weak, variants, row(3600, { bestAV: null })], false)
  assert.equal(result.result, 'pass')
  assert.equal(result.best, 3200)
  assert.equal(result.node, as[1].id)
  assert.ok(!severe('as', [weak, variants]))
  assert.ok(severe('as', [row(1500, { paired: row(3600, { pending: true }) })]))
  const optimistic = row(2000, { optimistic: row(3100, { samples: 1 }) })
  assert.ok(!severe('as', [weak, optimistic]))
  assert.equal(seasonVerdict(as, [weak, weak, optimistic], false).result, 'miss')
})

test('相同赛期重复结算不增加失败次数，未知赛期、过线或整队需要都中断连续未达标', () => {
  const start = life(wolf.id, 1)
  const same = start.history[0]
  assert.equal(misses(recordSeason(start, same)), 1)
  assert.equal(misses(recordSeason(start, { ...same, result: 'unknown' })), 1)
  assert.equal(misses(recordSeason(start, { ...same, result: 'pass' })), 0)
  for (const result of ['unknown', 'needed', 'pass'] as const) {
    const next = recordSeason(start, { period: 'other', result })
    assert.equal(misses(next), 0)
    assert.equal(misses(recordSeason(next, { period: 'later', result: 'miss' })), 1)
  }
  const full = recordSeason(start, { period: 'second', result: 'miss' })
  assert.equal(misses(full), 2)
  assert.equal(start.history.length, 1)
  assert.ok(!isRetired(start))
  assert.ok(isRetired(full))
  const summary = summarizeLife([life(cast.id, 0), start, full, life(ellen.id, 3)])
  assert.deepEqual(
    summary.map((e) => e.misses),
    [1, 2, 3],
  )
  assert.deepEqual(summary.map(isRetired), [false, true, true])
})

test('玩法只向更低投入联动，保留原历史且不制造失败期数', () => {
  const tiers = [2, 1, 3, 0]
  for (const [i, tier] of tiers.entries()) {
    const byKey = new Map<string, LifeEntry>()
    const prior = { ...life(wolf.id, 1), tier: 0 }
    applyEntry(byKey, prior)
    assert.equal(byKey.size, 1)
    const retired = { ...life(), tier }
    applyEntry(byKey, retired)
    assert.deepEqual(
      tiers.filter((g) => byKey.has(lifeKey(wolf.id, g, 'as'))),
      tiers.slice(i),
    )
    const summary = summarizeLife([...byKey.values()])
    assert.ok(summary.every(isRetired))
    for (const info of summary) {
      assert.equal(info.inheritedFrom, info.tier === tier ? undefined : tier)
      assert.equal(info.misses, info.tier === tier ? 2 : info.tier === 0 ? 1 : 0)
      assert.deepEqual(info.last, retired.history.at(-1))
    }
    if (tier !== 0) assert.deepEqual(byKey.get(lifeKey(wolf.id, 0, 'as'))!.history, prior.history)
  }
})

test('综合退役从高档向下保留来源，复核成功只解开本次复测的档位', () => {
  const byKey = new Map<string, LifeEntry>()
  const last: LifeRecord = { period: 'current', result: 'miss', best: 2500 }
  const preview = { ...life(wolf.id, 0), preview: last }
  assert.deepEqual(summarizeLife([preview]), [])
  applyEntry(byKey, { ...preview, pause: { last, comprehensive: true } })
  const summary = summarizeLife([...byKey.values()])
  assert.deepEqual(
    summary.map((e) => e.tier),
    [1, 3, 0],
  )
  assert.ok(summary.every((e) => e.comprehensive && isRetired(e) && e.misses === 0))
  assert.deepEqual(
    reviewQueue([...byKey.values()], [wolf], 0, 3).map((e) => e.tier),
    [1, 3, 0],
  )
  const check = { ...byKey.get(lifeKey(wolf.id, 3, 'as'))!, review: true }
  assert.ok(!isRetired(check))
  assert.ok(isRetired(recordSeason(check, { period: 'next', result: 'unknown' })))
  assert.ok(isRetired(recordSeason(check, { period: 'next', result: 'miss' })))
  applyEntry(byKey, recordSeason(check, { period: 'next', result: 'pass' }))
  assert.deepEqual(
    summarizeLife([...byKey.values()]).map((e) => e.tier),
    [1, 0],
  )
})

test('能让两队共同过关的阵容即使单关分数不足也保留，失败只向同玩法低档联动', () => {
  const snapshots = as.map((t, i) => {
    const id = i === 0 ? wolf.id : cast.id
    const score = i === 0 ? 2900 : 3700
    const pass = row(score, {
      id,
      trials: Array.from({ length: benchSamples }, (): SeasonTrial => [score, null, 4000 - score, 1]),
    })
    return snapshot(t, [pass, row(1500, { id: ellen.id })])
  })
  const prior: LifeEntry = { ...life(ellen.id), mode: 'pf' }
  const entries = settleSeason([prior, life(ellen.id, 1)], [wolf, cast, ellen], as, snapshots)
  const byKey = new Map(entries.map((e) => [lifeKey(e.id, e.tier, e.mode), e]))
  assert.equal(byKey.get(lifeKey(wolf.id, 1, 'as'))!.history.at(-1)!.result, 'needed')
  assert.equal(byKey.get(lifeKey(cast.id, 1, 'as'))!.history.at(-1)!.result, 'pass')
  assert.equal(misses(byKey.get(lifeKey(ellen.id, 1, 'as'))!), 2)
  assert.equal(misses(byKey.get(lifeKey(ellen.id, 0, 'as'))!), 0)
  assert.equal(byKey.get(lifeKey(ellen.id, 0, 'as'))!.pause?.inheritedFrom, 1)
  assert.equal(byKey.get(lifeKey(ellen.id, 3, 'as'))!.pause?.inheritedFrom, 1)
  assert.ok(!isRetired(byKey.get(lifeKey(ellen.id, 2, 'as'))!))
  assert.deepEqual(byKey.get(lifeKey(ellen.id, 1, 'pf')), prior)
  const stale = structuredClone(snapshots)
  stale[0].rows[1][0].pending = true
  const review = { ...life(), review: true }
  const settled = settleSeason([review], [wolf, cast, ellen], as, stale)
  const old = settled.find((e) => e.id === wolf.id && e.tier === 1)!
  assert.equal(misses(old), 2, '上一轮的待更新成绩不能通过两队组合复活退役队伍')
  assert.ok(!old.review)
  assert.throws(() => settleSeason([], [wolf], as, [...snapshots].reverse()))
  assert.throws(() => settleSeason([], [wolf], [], []))
})

test('原配可与另一队同号过关时，即使不足综合线也保留', () => {
  const samples = (score: number, av: number | null) =>
    Array.from({ length: benchSamples }, (): SeasonTrial => [score, null, av, 1])
  const snapshots = as.map((t, i) =>
    snapshot(t, [
      row(1000, {
        trials: samples(1000, null),
        ...(i === 0 ? { paired: row(2500, { trials: samples(2500, 1500) }) } : {}),
      }),
      row(3800, { id: cast.id, trials: samples(3800, 200) }),
    ]),
  )
  const evidence = seasonEvidence(as, snapshots, 1)(wolf.id)
  assert.ok(severe('as', evidence.rows))
  assert.ok(!evidence.severe)
  assert.equal(evidence.result.result, 'needed')
})

test('复查队列只取退役且未在复查的项目，优先指定角色并按游标轮转其他队伍', () => {
  const roster = [wolf, cast, ellen]
  const list = [
    life(),
    life(cast.id),
    life(ellen.id),
    life('new', 1),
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
    assert.ok(misses(entry) >= 2)
    assert.ok(!entry.review)
  }
  for (const success of ['pass', 'needed'] as const) {
    const entry = review(success)
    assert.equal(misses(entry), 0)
    assert.ok(!entry.review)
  }
})
