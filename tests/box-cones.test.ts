import assert from 'node:assert/strict'
import test from 'node:test'
import {
  conePool,
  legalTeam,
  probe,
  referenceTeam,
  type Batch,
  type Tested,
} from '../scripts/box-cone-trials'
import { rankCones } from '../scripts/box-cone-ranking'
import { chars, cones, template } from '../src/engine/model'
import { createBox, setHero, setConeCount, coneCategory } from '../src/engine/personalBox'

test('图鉴覆盖所有形态与本命途四五星，普通四星可作基准，不动公开预设', () => {
  const seen = new Set<string>()
  for (const c of chars) {
    const { config, focus } = referenceTeam(c.id, 'rating-moc')
    const opts = conePool(c.id)
    assert(opts.some((t) => t.category === '普通四星' && t.rank === 5))
    for (const { cone, rank } of opts) {
      seen.add(cone)
      const team = config.team.slice()
      team[focus] = { ...team[focus], cone, rank }
      assert(legalTeam(team), c.id + '/' + cone)
    }
  }
  assert.deepEqual(seen, new Set(cones.filter((c) => c.rarity >= 4).map((c) => c.id)))
  assert(conePool('1510').some((t) => t.cone === '23037' && t.rank === 1))
  assert(conePool('1004').some((t) => t.cone === '23007'))
  assert.equal(conePool('1502')[0].cone, '21064')
})

test('同名叠影不拆分；只列持有的等级，预留另一队正在使用的一份', () => {
  let box = createBox(false)
  for (const id of ['1306', '1403']) box = setHero(box, id, 0)
  box = setConeCount(setConeCount(box, '21018', 5, 1), '21018', 2, 1)
  const pool = conePool('1306', box)
  assert.deepEqual(
    pool.filter((t) => t.cone === '21018').map((t) => t.rank),
    [2, 5],
  )
  const wear = (id: string, rank: number) => ({
    ...template(id),
    mode: 'gear' as const,
    cone: '21018',
    rank,
    eidolon: 0,
  })
  assert(!legalTeam([wear('1306', 5), wear('1403', 5)], box))
  assert(legalTeam([wear('1306', 2), wear('1403', 5)], box))
  assert(!legalTeam([{ ...wear('1306', 5), cone: '21064' }], box))
  assert(!legalTeam([wear('1306', 1)], box))
  assert(!pool.some((t) => t.category === '五星'))
})

test('队外仓库技不虚构持有，专锥可以由另一队的同一位阿哈穿戴', () => {
  let box = createBox(false)
  const warehouse = { wall: false, moon: false, aha: 1 as const }
  assert(!legalTeam([], box, warehouse))
  box = setHero(box, '1511', 0)
  assert(!legalTeam([], box, warehouse))
  box = setConeCount(box, '23065', 1, 1)
  assert(legalTeam([], box, warehouse))
  assert(!legalTeam([], box, { ...warehouse, moon: true }))
  const team = ['1502', '1503', '1505', '1506', '1511'].map((id) => {
    box = setHero(box, id, 0)
    return { ...template(id), mode: 'gear' as const, eidolon: 0, cone: '21064', rank: 5 }
  })
  assert(!legalTeam(team, box, warehouse))
  team[4] = { ...team[4], cone: '23065', rank: 1 }
  assert(legalTeam(team, box, warehouse))
})

function trial(cone: string, points: number[], rank = 5): Tested {
  return {
    cone,
    rank,
    category: coneCategory(cone)!,
    rows: points.map((damage) => ({ damage, clear: null, alive: 1, score: damage })),
  }
}
function sample(tests: Tested[]): Batch {
  return {
    version: 'study',
    stage: 'rating-pf',
    rule: 'damage',
    seed: 2026,
    n: 2,
    start: 0,
    team: [{ id: '1503', role: 'main', eidolon: 0, exRank: false, cone: '24006', rank: 5 }],
    focus: 0,
    tests,
    blocked: [],
  }
}
test('基准只由初筛决定，留出翻盘时保留，保护菇菇联测，分数不掺入推荐先验', () => {
  const b = sample([
    trial('21066', [100, 100, 100, 100]),
    trial('21064', [80, 80, 80, 80]),
    trial('24006', [90, 95, 150, 200]),
    trial('22007', [110, 150, 110, 150]),
  ])
  const r = rankCones(b)
  assert.equal(r.anchor, '21066')
  assert.deepEqual(
    r.options.filter((o) => o.primary).map((o) => o.cone),
    ['22007', '21066'],
  )
  const rev = r.options.find((o) => o.current)!
  assert.equal(rev.label, '持平或分歧')
  assert.equal(rev.keep, true)
  assert.equal(rev.validation.score, 100)
  assert.equal(rev.paired.score, 50)
  assert.equal(r.options.find((x) => x.cone === '21064')!.keep, true)
  assert.equal(rev.relative, 133.75)
  assert.equal(r.options.find((o) => o.cone === '22007')!.relative, 130)
  assert.throws(() => rankCones({ ...b, tests: [...b.tests, b.tests[0]] }))
  assert.throws(() => rankCones(sample([trial('21064', [1, 2, 3])])))
  assert.throws(() => rankCones(sample([b.tests[3]])))
})

test('末日优先通关，虚构按分数，混沌同轮再比行动值', () => {
  const b = sample([trial('21064', [100, 100, 100, 100]), trial('24006', [120, 120, 120, 120])])
  for (const row of b.tests[0].rows) row.clear = 200
  assert.equal(rankCones({ ...b, stage: 'as-3023-4-2', rule: 'points' }).options[0].cone, '21064')
  assert.equal(rankCones({ ...b, stage: 'pf-2028-4-upper', rule: 'points' }).options[0].cone, '24006')
  for (const row of b.tests[1].rows) {
    row.clear = 180
    row.cycles = 1
  }
  for (const row of b.tests[0].rows) row.cycles = 0
  const clear = { ...b, rule: 'clear' as const, stage: 'moc' }
  assert.equal(rankCones(clear).options[0].cone, '21064')
  for (const row of b.tests[1].rows) row.cycles = 0
  assert.equal(rankCones(clear).options[0].cone, '24006')
})

test('实跑原队不被修改，所有候选接受同一编号和两批完整成绩', () => {
  const input = referenceTeam('1502', 'rating-moc')
  const before = structuredClone(input.config)
  const b = probe({ ...input, n: 2, start: 7 })
  assert.deepEqual(input.config, before)
  assert.equal(b.tests.length, conePool('1502').length)
  assert.equal(b.start, 7)
  assert(rankCones(b).options.every((o) => o.relative != null))
})

test('评分靶按初筛值给高波动候选和原配保留复测，不把首批小幅落后写作淘汰', () => {
  const batch = sample([
    trial('21066', [100, 100, 100, 100]),
    trial('21064', [82, 82, 80, 80]),
    trial('24006', [90, 90, 90, 90]),
    trial('22007', [78, 108, 110, 110]),
    trial('21065', [96, 96, 110, 110]),
  ])
  const byId = new Map(rankCones(batch).options.map((o) => [o.cone, o]))
  assert.equal(byId.get('22007')!.pairedSE, 15)
  assert.equal(byId.get('22007')!.primary, false)
  assert.equal(byId.get('22007')!.revisit, true)
  assert.equal(byId.get('21064')!.revisit, true)
  assert.equal(byId.get('24006')!.revisit, true)
  assert.equal(byId.get('21065')!.revisit, false)
  assert.equal(byId.get('21065')!.keep, true)
})
