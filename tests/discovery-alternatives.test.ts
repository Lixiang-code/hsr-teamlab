import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { alternativeFor, type ClassifiedDiscovery } from '../scripts/discoveryAlternatives'
import { newFrontier, promotion, refreshSelection } from '../scripts/board-discover'
import { nextFollowup } from '../scripts/discoveryFollowup'
import { propose } from '../scripts/scoutGroups'
import { appendFindings } from '../src/engine/discoveries'
import { lineupById, lineups } from '../src/engine/lineups'
import { version } from '../src/engine/model'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'
import { benchGrades } from '../src/engine/teamBench'
import { byAchievement, newestFirst } from '../src/ui/discoveryOrder'

const target = seasonTargets.find((t) => t.mode === 'moc')!
const line = propose(['1502', '1506', '1511', '1104'])
const tier = 2
function score(id: string, bestAV: number, clear = 6): SeasonRow {
  return {
    id,
    roles: {},
    sample: 0,
    candidates: 1,
    score: null,
    bestTurn: 0,
    bestAV,
    damage300: 1,
    clear,
    zero: clear,
    flawless: clear,
    trials: Array.from({ length: 6 }, (_, i) =>
      i < clear ? [null, 0, bestAV, 1] : [null, null, null, 0],
    ),
  }
}
const own = { line, tier, row: score(line.id, 100, 1) }
function snapshot(rows: SeasonRow[]): SeasonSnapshot {
  return {
    id: target.id,
    samples: 6,
    version,
    runs: 0,
    rows: benchGrades.map((_, i) => (i === tier ? rows : [])),
  }
}
const unrelated = lineups.filter((p) => p.team.every((id) => !line.team.includes(id))).slice(0, 20)
const slow = unrelated.map((l) => score(l.id, 200))

test('单场极限也可精选，完整六场才可作为对照，自己、乐观、未结算的成绩不影响评选', () => {
  const faster = score('wolf-aha', 70)
  assert.equal(alternativeFor(target, snapshot([faster, ...slow]), own), undefined) // 省下限定五星
  const invalid = [
    { ...faster, pending: true },
    { ...faster, screened: 1 },
    { ...faster, budgetPending: true },
    { ...faster, optimisticSample: 0 },
    { ...faster, trials: faster.trials!.slice(0, 2) },
    score(own.line.id, 10),
  ]
  const pick = { line: lineupById.get('wolf-duo')!, tier, row: score('wolf-duo', 100, 1) }
  assert.equal(alternativeFor(target, snapshot([...invalid, ...slow]), pick), undefined)
  assert.equal(alternativeFor(target, snapshot([score('wolf-aha', 101), ...slow]), pick), undefined)
  for (const av of [80, 100]) {
    const alt = alternativeFor(target, snapshot([score('wolf-aha', av, 1), ...slow]), {
      ...pick,
      row: score('wolf-duo', 100),
    })
    assert.equal(alt?.reason, 'overlap')
    assert.equal(alt?.comparison?.id, 'wolf-aha')
  }
})

test('同关同档先看绝对名次，跨主输出共享三人也要比较，边界并列共享名次', () => {
  assert.equal(slow.length, 20)
  const ranked = (n: number) => unrelated.map((l, i) => score(l.id, i < n ? 90 : 100))
  assert.equal(alternativeFor(target, snapshot(ranked(4)), own), undefined)
  assert.equal(alternativeFor(target, snapshot(ranked(5)), own)?.reason, 'rank')
  const peer = score('wolf-aha', 90)
  assert.notEqual(lineupById.get(peer.id)!.team[0], own.line.team[0])
  assert.equal(alternativeFor(target, snapshot([peer, ...ranked(1).slice(0, 19)]), own)?.reason, 'peer')
  assert.equal(alternativeFor(target, snapshot([peer, ...ranked(0).slice(0, 19)]), own), undefined)
})

test('备选保留真实成绩和跨档去重，不触发追测或晋升，同任务重新发布可恢复精选', () => {
  const state = newFrontier('same')
  const d: ClassifiedDiscovery = { ...own, node: target.id, at: 10, why: '复核', reason: '冲分' }
  state.feed.items = [d]
  const root = mkdtempSync(join(tmpdir(), 'teamlab-alternatives-'))
  try {
    function publish(n: number, jobId: string, item: ClassifiedDiscovery) {
      const revision = '1798823891451-0000000' + n
      mkdirSync(join(root, revision))
      writeFileSync(
        join(root, revision, 'seasonPicks.json'),
        JSON.stringify({ findings: { items: [item] } }),
      )
      writeFileSync(
        join(root, 'manifest.json'),
        JSON.stringify({ revision, jobId, state: 'done', errors: 0 }),
      )
      refreshSelection(state, root)
    }
    const other = { ...d, alternative: { reason: 'rank' as const, total: 50, ahead: 23 } }
    publish(1, 'other', other)
    publish(2, 'same', { ...other, tier: 1 })
    publish(3, 'same', { ...other, at: 9 })
    assert.ok(promotion(state.feed, [], () => false))
    assert.ok(nextFollowup(state, []))
    publish(4, 'same', other)
    assert.equal(
      promotion(state.feed, [], () => false),
      undefined,
    )
    assert.equal(nextFollowup(state, []), undefined)
    assert.equal(appendFindings(snapshot([]), state.feed).rows[tier][0], own.row)
    publish(5, 'same', { ...d, alternative: null })
    assert.ok(promotion(state.feed, [], () => false))
    assert.ok(nextFollowup(state, []))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('发现页跨玩法满分满星与 0T 按行动值混排，其后按得分比例或轮数排序，发现顺序独立', () => {
  const result = (mode: string, n: number, av: number | null, at = 1) => ({
    target: seasonTargets.find((t) => t.mode === mode)!,
    at,
    row: { score: mode === 'moc' ? null : n, bestTurn: mode === 'moc' ? n : null, bestAV: av },
  })
  const items = [
    result('king', 3, 0),
    result('as', 4000, 25),
    result('moc', 0, 77),
    result('pf', 40000, 111),
    result('pf', 40000, null),
    result('pf', 36000, 310),
    result('moc', 1, 210),
    result('as', 3200, 800),
    result('king', 2, 190),
    result('moc', 2, 369),
    result('moc', 3, 300, 2),
  ]
  assert.deepEqual([...items].reverse().sort(byAchievement), items)
  assert.equal([...items].sort(newestFirst)[0], items.at(-1))
})
