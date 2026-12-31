import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { mergeRanks, rankPage, rolePage, viewPattern } from '../src/engine/boardViews'
import { heroPicks } from '../src/engine/heroRecommendations'
import { rankedEntries } from '../src/engine/boardVariants'
import { lineupById } from '../src/engine/lineups'
import { boardView, sortBoard, visiblePeers, compareTeams } from '../src/engine/leaderboard'
import { roleRankings } from '../src/engine/roleRankings'
import { benchGrades, benchModes, type BenchData } from '../src/engine/teamBench'
const all: BenchData = JSON.parse(readFileSync('public/team-scores.json', 'utf8'))
const ids = all.rows.map((row) => row.id)
function result(scores: BenchData, tier: number, mode: number, kind: 'output' | 'sprint') {
  const rows = rankedEntries(scores, tier, kind, mode)
  const sorted = sortBoard(
    { ...scores, rows },
    { tier, mode, kind },
    rows.map((row) => lineupById.get(row.id)!),
  )
  const { ordered, teams, cutoff } = boardView(sorted, 'all')
  const { groups, ranks } = visiblePeers(teams, compareTeams)
  return {
    order: ordered.map((t) => [t.line.id, t.priority, t.score, t.line.variantIndices?.[tier]]),
    groups: groups.map((g) => [g.lead.line.id, g.peer?.line.id, g.variants.map((t) => t.line.id)]),
    ranks,
    absolute: sorted.absoluteRanks,
    roles: (['damage', 'support', 'sustain'] as const).map((role) => {
      const { ready, expected, rows } = roleRankings(ordered, { tier, mode, kind, role }, cutoff)
      return [
        ready,
        expected,
        rows.map(({ hero, rank }) => [
          rank,
          hero.id,
          hero.uses,
          hero.strong,
          hero.proof,
          hero.groups[0].lead.line.id,
        ]),
      ]
    }),
  }
}
test('按档位和玩法拆分后，代表、派生、原配、并列、胜出下标和三种角色榜均与原表一致', () => {
  for (const tier of benchGrades.keys()) {
    const scores = benchModes.map((_, i) => rankPage(all, tier, i))
    const roles = benchModes.map((_, i) => rolePage(all, tier, i))
    for (const mode of [-1, ...benchModes.keys()]) {
      const subset = mergeRanks(
        mode < 0 ? scores : [scores[mode]],
        mode < 0 ? roles : [roles[mode]],
        ids,
        tier,
        mode,
      )
      for (const kind of ['output', 'sprint'] as const) {
        assert.deepEqual(
          result(subset, tier, mode, kind),
          result(all, tier, mode, kind),
          [tier, mode, kind].join('/'),
        )
      }
    }
  }
})
test('拒绝跨玩法、跨队伍、缺档的摘要和未知文件名', () => {
  const page = rankPage(all, 1, 2)
  assert.throws(() => mergeRanks([page], [], ids, 1, 3))
  assert.throws(() => mergeRanks([page], [], ids, 1, -1))
  assert.throws(() => mergeRanks([page], [], ids, 0, 2))
  assert.throws(() => mergeRanks([page], [rolePage(all, 1, 1)], ids, 1, 2))
  assert.throws(() => mergeRanks([page], [], ids.slice().reverse(), 1, 2))
  assert.ok(viewPattern.test('node-1-as-123-4-1.json'))
  for (const f of [
    '../rank-1-2.json',
    'node-0-foo.json',
    'team-32.json',
    'fits-0.json/other',
    'rank-3-5.json',
  ])
    assert.ok(!viewPattern.test(f))
})

import { catalogPatch, restoreCatalog } from '../src/engine/boardCatalogPatch'
import type { SeasonIndex } from '../src/engine/benchWinners'
test('调速目录复用连续区间，跨组插入、删除和换序后还原顺序完全一致', () => {
  const before: SeasonIndex = {
    ids: ['id'],
    targets: {},
    orders: Array.from({ length: 100 }, (_, i) => ({
      id: 'id',
      grade: '低',
      roles: { $order: String(i) },
    })),
  }
  const list = before.orders!
  const after: SeasonIndex = {
    ...before,
    orders: [
      list[99],
      ...list.slice(0, 50),
      { id: 'id', grade: '高', roles: { $order: 'new' } },
      ...list.slice(51, 99),
    ],
  }
  const patch = catalogPatch(before, after)
  assert.equal(patch.orders?.length, 4)
  assert.equal(JSON.stringify(restoreCatalog(before, patch)), JSON.stringify(after))
  assert.throws(() => restoreCatalog(before, { ...patch, orders: [[100, 1]] }))
  assert.throws(() =>
    restoreCatalog(before, {
      ...patch,
      orders: [
        [0, 7],
        [6, 2],
      ],
    }),
  )
})

test('英雄输出和速通只读本档摘要，分项、分金、装配和四靶最佳均与整榜相同', () => {
  for (const tier of benchGrades.keys()) {
    const pages = benchModes.map((_, i) => rankPage(all, tier, i))
    for (const mode of [-1, ...benchModes.keys()]) {
      const slice = mergeRanks(mode < 0 ? pages : [pages[mode]], [], ids, tier, mode)
      for (const kind of ['output', 'sprint'] as const) {
        for (const [hero, stars] of [
          ['1410', 2],
          ['1506', 6],
        ] as const) {
          const read = (data: BenchData) =>
            heroPicks(hero, stars, 'all', { kind, data, mode }, tier).map(
              ({ line, score, stage, roles, mode, samples }) => [
                line.id,
                score?.variant,
                stage,
                roles,
                mode,
                samples,
                score?.tiers[tier].modes[Math.max(0, mode!)],
              ],
            )
          assert.deepEqual(read(slice), read(all), [hero, tier, mode, kind].join('/'))
        }
      }
    }
  }
})
