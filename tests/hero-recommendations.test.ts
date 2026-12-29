import assert from 'node:assert/strict'
import { test } from 'node:test'
import { teamOutfits } from '../src/engine/benchKits'
import { installIndexes, picks, type SeasonIndex } from '../src/engine/benchWinners'
import monthly from '../src/engine/seasonPicks.json'
import type { LifeSummary } from '../src/engine/seasonLife'
import { getDiscoveries } from '../src/engine/discoveries'
import { seasonEntries } from '../src/engine/boardVariants'
import { heroPicks } from '../src/engine/heroRecommendations'
import { lineupById, lineups } from '../src/engine/lineups'
import { version } from '../src/engine/model'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'
import { neutralStages } from '../src/engine/stages'
import { benchGrades, type BenchData, type TierMark } from '../src/engine/teamBench'
import { outfitStars } from '../src/engine/teamBudget'

const wolf = '1506'
const main = 'wolf-aha'
const middle = 3
const roles = { '#1506': '2', '#1502': '0' }
const row = (changes: Partial<SeasonRow> = {}): SeasonRow => ({
  id: main,
  roles,
  candidates: 1,
  sample: 0,
  bestAV: 300,
  bestTurn: 1,
  score: null,
  clear: 1,
  flawless: 1,
  zero: 0,
  damage300: 400,
  ...changes,
})
function node(stage: string, tier: number, values: SeasonRow[]) {
  const target = seasonTargets.find((t) => t.id === stage)!
  const data: SeasonSnapshot = {
    version,
    id: stage,
    samples: 6,
    runs: 6,
    rows: benchGrades.map((_, g) => (g === tier ? values : [])),
  }
  return { target, data }
}
const [upper, lower] = seasonTargets.filter((t) => t.mode === 'moc').map((t) => t.id)
test('角色推荐按玩法与档位排除两期退役及综合退役，保留观察和复查中的记录', (t) => {
  const index = monthly as unknown as SeasonIndex
  t.after(() => installIndexes(picks, index))
  const query = { kind: 'season' as const, nodes: [node(upper, middle, [row()])] }
  const count = (status: Partial<LifeSummary[number]>) => {
    installIndexes(picks, {
      ...index,
      lifecycle: [
        {
          id: main,
          tier: middle,
          mode: 'moc',
          misses: 0,
          last: { period: upper, result: 'miss' },
          ...status,
        },
      ],
    })
    return heroPicks(wolf, 2, 'all', query, middle).length
  }
  assert.equal(count({ misses: 1 }), 1)
  assert.equal(count({ misses: 2 }), 0)
  assert.equal(count({ comprehensive: true }), 0)
  assert.equal(count({ inheritedFrom: 1 }), 0)
  assert.equal(count({ inheritedFrom: 1, comprehensive: true }), 0)
  assert.equal(count({ misses: 2, review: true }), 1)
  assert.equal(count({ comprehensive: true, tier: 1 }), 1)
  assert.equal(count({ misses: 2, mode: 'as' }), 1)
})
test('所有站位都可检索，队员不受 focus 限制。仅正式成绩参与，库存替补、乐观结果不补星魂', () => {
  const speed = row({ id: 'wolf-speed', roles: {}, samples: 2, tested: 1, budgetPending: true })
  const other = row({ roles: {}, alternatives: [row({ bestAV: 1 })], optimistic: row({ bestAV: 2 }) })
  const query = { kind: 'season' as const, nodes: [node(upper, middle, [speed, other])] }
  assert.deepEqual(heroPicks(wolf, 0, 'all', query, middle), [])
  assert.deepEqual(
    heroPicks(wolf, 2, 'all', query, middle).map((x) => x.row),
    [other, speed].sort((a, b) => a.id.localeCompare(b.id)),
  )
  assert.deepEqual(heroPicks(wolf, 1, 'rush', query, middle), [])
  const hits = heroPicks('1502', 1, 'safe', query, middle)
  const found = hits.find((r) => r.line.id === speed.id)!
  assert.ok(found)
  assert.ok(!found.line.focus!.includes('1502'))
  assert.equal(found.samples, 2)
  assert.equal(found.row, speed)
  assert.equal(hits.length, 2)
})
test('五星限定在所选档位向下兼容，跨节点取最佳记录，成绩相同取低成本', () => {
  const winning = row({ bestAV: 299, bestTurn: 0 })
  const nodes = [node(upper, 1, [row({ bestAV: 240, roles: {} })]), node(lower, middle, [winning])]
  const query = { kind: 'season' as const, nodes }
  const hits = heroPicks(wolf, 2, 'all', query, middle)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].stage, lower)
  assert.equal(hits[0].tier, middle)
  assert.equal(hits[0].roles, winning.roles)
  for (const n of [3, 4, 5, 6]) assert.deepEqual(heroPicks(wolf, n, 'all', query, middle), hits)
  assert.deepEqual(heroPicks(wolf, 1, 'all', query, middle), [])
  assert.equal(heroPicks(wolf, 6, 'all', query, 1)[0].stage, upper)
  assert.deepEqual(heroPicks(wolf, 6, 'all', query, 0), [])
  nodes[0] = node(upper, middle, [row({ bestAV: 310, roles: {} })])
  assert.equal(heroPicks(wolf, 1, 'all', query, middle)[0].stage, upper)
  assert.equal(heroPicks(wolf, 2, 'all', query, middle)[0].stage, lower)
  const tied = row({ ...winning, roles: {}, clear: 6 })
  nodes[0] = node(upper, 1, [tied])
  assert.equal(heroPicks(wolf, 2, 'all', query, middle)[0].row, winning)
  const cheaper = row({ ...winning, roles: { ...roles, '#1503': '0' } })
  nodes[0] = node(upper, middle, [cheaper])
  assert.equal(heroPicks(wolf, 2, 'all', query, middle)[0].row, cheaper)
})
test('开拓者和四星只按队伍档位过滤，瓦尔特登记六魂可用低配二魂，反向不行', () => {
  for (const id of ['8003', '1224', '1004']) {
    const line = lineups.find((l) => l.team.includes(id))!
    const query = {
      kind: 'season' as const,
      nodes: [node(upper, 0, [row({ id: line.id, roles: {} })])],
    }
    const hit = heroPicks(id, id === '1004' ? 6 : 0, 'all', query, 0)[0]
    assert.equal(hit.line, line)
    assert.equal(outfitStars(id, '低', hit.roles), id === '1004' ? 2 : 6)
    assert.deepEqual(heroPicks(id, 6, 'all', query, middle), [])
    if (id === '1004') assert.deepEqual(heroPicks(id, 1, 'all', query, 0), [])
  }
})
test('变体仅比原配更优时共同上榜。星魂筛选不会复活落败方案，原配始终可查', () => {
  const base = row({ roles: {}, variant: 'base', bestAV: 132, bestTurn: 0, score: 3800 })
  const gold = row({
    roles: { '#1506': '6', '#1502': '0', '#1503': '0' },
    variant: 'gold',
    paired: base,
    bestAV: 111,
    bestTurn: 0,
    score: 3800,
  })
  const sides = (pick: SeasonRow, mode: 'as' | 'moc' | 'pf' | 'king') =>
    seasonEntries([pick], 1, mode).map((r) => r.variant)
  assert.deepEqual(sides(gold, 'as'), ['base'])
  assert.deepEqual(sides({ ...gold, score: 3799 }, 'as'), ['base'])
  assert.deepEqual(sides({ ...gold, score: 3801 }, 'pf'), ['gold', 'base'])
  assert.deepEqual(sides(gold, 'king'), ['gold', 'base'])
  assert.deepEqual(sides({ ...gold, bestTurn: 1 }, 'moc'), ['base'])
  assert.deepEqual(sides({ ...gold, bestAV: 132 }, 'moc'), ['base'])
  const query = { kind: 'season' as const, nodes: [node(upper, 1, [gold])] }
  assert.equal(heroPicks(wolf, 2, 'all', query, 1)[0].row?.bestAV, 132)
  assert.equal(heroPicks(wolf, 6, 'all', query, 1)[0].row?.bestAV, 111)
  assert.equal(heroPicks('1502', 0, 'all', query, 1)[0].row?.bestAV, 111)
  gold.bestAV = 150
  assert.equal(heroPicks('1502', 0, 'all', query, 1).length, 0)
  assert.equal(heroPicks(wolf, 6, 'all', query, 1)[0].row?.bestAV, 132)
})
test('本期发现采用对应节点实测，未发布和过期待更新的结果不参与', () => {
  const finding = getDiscoveries().items.find((d) => seasonTargets.some((t) => t.id === d.node))
  if (finding) {
    const { tier, line } = finding
    const id = line.team[0]
    const stars = outfitStars(id, benchGrades[tier], finding.row.roles)
    const hit = heroPicks(
      id,
      stars,
      'all',
      {
        kind: 'season',
        nodes: [node(finding.node, tier, [finding.row])],
      },
      tier,
    )
    assert.equal(hit[0]?.line.id, line.id)
  }
  const current = node(upper, middle, [
    row({ pending: true }),
    row({ id: 'missing' }),
    row({ tested: 0 }),
  ])
  const stale = node(lower, middle, [row()])
  stale.data.stamp = 'expired'
  assert.deepEqual(heroPicks(wolf, 2, 'all', { kind: 'season', nodes: [current, stale] }, middle), [])
})
function mark(hits: number[], times: (number | null)[]): TierMark {
  return {
    marks: [1, 1, 1, 1],
    score: 1,
    pressure: [],
    modes: hits.map((front, i) => ({
      front,
      low: front,
      high: front,
      kills: 0,
      alive: 4,
      samples: 4,
      sprint: {
        samples: 2,
        zero: 0,
        clear: times[i] === null ? 0 : 1,
        bestAV: times[i],
        meanAV: times[i],
        wipe: 0,
        flawless: 0,
      },
    })),
  }
}
function example() {
  const grades = benchGrades.map(() => mark([10, 20, 30, 40], [1, 2, 3, 4]))
  const data: BenchData = {
    version,
    samples: 6,
    seed: 1,
    anchors: [100, 100, 100, 100],
    referenceCount: 1,
    rows: [{ id: main, tiers: grades, specialties: [] }],
  }
  const old = picks.picks[main]
  const index = teamOutfits(lineupById.get(main)!, '中').findIndex((o) => o['#1506'] === '2')
  assert.ok(index > 0)
  picks.picks[main] = benchGrades.map((_, g) =>
    g === middle ? [index, 0, index, 0, index, 0, 0, index] : Array(8).fill(0),
  )
  return {
    data,
    grades,
    restore: () => {
      picks.picks[main] = old
    },
  }
}
test('综合速通先筛各靶实装星魂再取最快，未通过时取同靶输出，缺失配装索引不能默认成原配', (t) => {
  const { data, grades, restore } = example()
  t.after(restore)
  const query = { kind: 'sprint' as const, data, mode: -1 }
  const [hit] = heroPicks(wolf, 1, 'all', query, middle)
  assert.equal(hit.stage, 'sprint-pf')
  assert.equal(hit.mode, 1)
  assert.equal(hit.samples, 2)
  assert.equal(hit.tier, middle)
  assert.deepEqual(heroPicks(wolf, 1, 'all', { ...query, mode: 0 }, middle), [])
  grades[middle] = mark([1000, 80, 95, 5], [1, null, null, 5])
  const failed = heroPicks(wolf, 1, 'all', query, middle)
  assert.equal(failed[0].stage, 'sprint-as')
  picks.picks[main][middle] = []
  assert.deepEqual(heroPicks(wolf, 1, 'all', query, middle), [])
})
test('输出按实装分档，综合采用混沌实装与四靶未舍入分，单靶比较前段均伤', (t) => {
  const { data, grades, restore } = example()
  t.after(restore)
  const query = { kind: 'output' as const, data, mode: -1 }
  grades[middle] = mark([11, 40, 29, 50], [1, 2, 3, 4])
  const [hit] = heroPicks(wolf, 2, 'all', query, middle)
  assert.equal(hit.tier, middle)
  assert.equal(hit.mode, -1)
  assert.equal(hit.stage, 'rating-moc')
  assert.equal(hit.samples, 4)
  assert.deepEqual(heroPicks(wolf, 1, 'all', query, middle), [])
  const [single] = heroPicks(wolf, 2, 'all', { ...query, mode: 2 }, 1)
  assert.equal(single.tier, 1)
  assert.equal(single.stage, 'rating-as')
  grades[middle].tested = 0
  assert.deepEqual(heroPicks(wolf, 2, 'all', query, middle), [])
  assert.equal(heroPicks(wolf, 2, 'all', query, 1)[0].tier, 1)
  data.stamp = 'expired'
  assert.deepEqual(heroPicks(wolf, 2, 'all', query, 1), [])
})

test('角色速通推荐先按星魂选实装，完整记录按推进度排序，通关优先且 300 之后仍有效', (t) => {
  const { data, grades, restore } = example()
  t.after(restore)
  const query = { kind: 'sprint' as const, data, mode: -1 }
  const first = () => heroPicks(wolf, 1, 'all', query, middle)[0]
  grades[middle] = mark([100, 10, 99, 100], [120, null, null, 135])
  const pf = grades[middle].modes[1].sprint
  const as = grades[middle].modes[2].sprint
  Object.assign(pf, { limit: neutralStages[1].limit, progress: 0.61 })
  assert.equal(first().stage, 'sprint-pf')
  Object.assign(as, { limit: neutralStages[2].limit, progress: 0.59 })
  assert.equal(first().stage, 'sprint-pf')
  as.progress = 0.74
  assert.equal(first().stage, 'sprint-as')
  Object.assign(pf, { clear: 1, bestAV: 400, fast300: 0, progress: 1 })
  assert.equal(first().stage, 'sprint-pf')
  assert.equal(heroPicks(wolf, 2, 'all', query, middle)[0].stage, 'sprint-moc')
})
