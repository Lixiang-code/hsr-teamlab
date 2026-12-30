import test from 'node:test'
import assert from 'node:assert/strict'
import { coneScoreKey, type BoxConeTable } from '../src/engine/boxConeScores'
import { baseOnlyCone, boxOutfits, drakePanel } from '../src/engine/boxOutfits'
import { matchBoxLoadout } from '../src/engine/boxMatch'
import { lineupById } from '../src/engine/lineups'
import { configSchema, resolve, version, type Config } from '../src/engine/model'
import {
  createBox,
  setConeCount,
  setHero,
  boxConeCount,
  type PersonalBox,
} from '../src/engine/personalBox'
import { newMember } from '../src/engine/relics'
import { buildParty } from '../src/engine/teamBench'

function party(id: string, stage = 'as-3023-4-2') {
  return buildParty(lineupById.get(id)!, stage, '中')
}
function owned(c: Config) {
  return c.team.reduce((b, m, i) => setHero(b, m.id, i), createBox(false))
}
function ratings(): BoxConeTable {
  return { schema: 1, version, complete: true, groups: {} }
}
function put(
  scores: BoxConeTable,
  id: string,
  entries: [string, number, number][],
  stage = 'rating-as',
  role = 'main',
) {
  const rows = entries.map(
    ([cone, rank, value]) => [cone, rank, 100 * value, 6] as [string, number, number, number],
  )
  scores.groups[coneScoreKey(id, role, stage)] = ['test', 2026, 0, 24, entries.at(-1)![0], rows]
}
function check(configs: Config[], box: PersonalBox) {
  assert(configs.length)
  const keys = configs.map((c) => c.team.map((m) => m.cone + '/' + m.rank).join(','))
  assert.equal(new Set(keys).size, keys.length)
  for (const c of configs) {
    assert(configSchema.safeParse(c).success)
    assert(
      matchBoxLoadout(
        box,
        c.team.map((m) => ({ ...m, eidolon: m.eidolon! })),
      ).exact,
    )
    assert.equal(c.warehouse, undefined)
    assert.equal(c.tactic, undefined)
    assert(c.team.every((m) => m.mode === 'gear'))
  }
}

test('实际星魂和奇缘覆盖模板，保护站位、定位、遗器和速度，清除仓库技与战术', () => {
  const cfg = party('luna-shield')
  cfg.warehouse = { moon: true, wall: true, aha: 5 }
  cfg.tactic = {
    v: 1,
    stage: cfg.encounter!.challenge!,
    team: cfg.team.map((m) => m.id),
    aim: 'center',
    window: 'none',
    at: 1,
    hold: [],
  }
  cfg.team[0] = newMember('1213', '高', 'supply')
  const box = setHero(owned(cfg), '1213', 2, true)
  const before = structuredClone([cfg, box])
  const result = boxOutfits(cfg, box, undefined, 4)
  check(result, box)
  assert.equal(result.length, 4)
  const relics = (c: Config) =>
    c.team.map((m) => [m.id, m.relicRole, m.relicFit, m.spd, m.set1, m.set2, m.planar])
  for (const c of result) {
    assert.deepEqual(relics(c), relics(cfg))
    assert.equal(c.team[0].exRank, true)
    assert.equal(c.team[0].eidolon, 2)
  }
  assert.deepEqual([cfg, box], before)
  cfg.team[0].exRank = true
  assert.equal(boxOutfits(cfg, setHero(box, '1213', 0, false), undefined, 1)[0].team[0].exRank, false)
})

test('没有角色、存在角色互斥、手填面板、非法 BOX 或无效上限均不构造推荐', () => {
  const cfg = party('luna-shield')
  const box = owned(cfg)
  assert.deepEqual(boxOutfits(cfg, setHero(box, '1213', null), undefined, 1), [])
  for (const n of [0, -1, NaN, 1.2]) assert.deepEqual(boxOutfits(cfg, box, undefined, n), [])
  assert.deepEqual(
    boxOutfits(
      cfg,
      { ...box, heroes: { ...box.heroes, '1213': { eidolon: 8, exRank: false } } },
      undefined,
      1,
    ),
    [],
  )
  cfg.team[0].mode = 'panel'
  assert.deepEqual(boxOutfits(cfg, box, undefined, 1), [])
  cfg.team[0] = newMember('8003', '中')
  cfg.team[1] = newMember('8007', '中')
  assert.deepEqual(boxOutfits(cfg, owned(cfg), undefined, 1), [])
})

test('同号位竞争两份舞舞舞时全队择优，不能把叠 2 当叠 5 或拆成两份', () => {
  const cfg = party('voyage-spark')
  cfg.team = ['1306', '1403', '1101', '1309'].map((id) => newMember(id, '中'))
  cfg.encounter!.techniques = []
  const box = setConeCount(setConeCount(owned(cfg), '21018', 5, 1), '21018', 2, 1)
  const scores = ratings()
  cfg.team.forEach(({ id }, i) =>
    put(scores, id, [
      ['21018', 5, [125, 145, 110, 120][i]],
      ['21018', 2, [113, 120, 103, 118][i]],
      ['21004', 5, 100],
    ]),
  )
  const list = boxOutfits(cfg, box, scores, 5)
  check(list, box)
  assert.deepEqual(
    list[0].team.map((m) => m.cone + '/' + m.rank),
    ['21004/5', '21018/5', '21004/5', '21018/2'],
  )
  assert.deepEqual(boxOutfits(cfg, box, scores, 1), list.slice(0, 1))
  assert(list.some((c) => c.team.every((m) => boxConeCount(box, m.cone, m.rank) === Infinity)))
  const two = setConeCount(box, '21018', 5, 2)
  assert.deepEqual(
    boxOutfits(cfg, two, scores, 1)[0].team.map((m) => m.rank),
    [5, 5, 5, 2],
  )
  assert.equal(boxOutfits(cfg, two, scores, 1)[0].team[0].cone, '21018')
})

test('欢愉保留菇菇联测、原锥实际叠影、低争用及任务活动限一', () => {
  const cfg = party('wolf-aha')
  let b = owned(cfg)
  for (const id of ['23057', '23065', '23055', '23054']) b = setConeCount(b, id, 1, 1)
  b = setConeCount(setConeCount(setConeCount(b, '21065', 3, 1), '22007', 5, 3), '24006', 5, 3)
  const scores = ratings()
  cfg.team.forEach(({ id }, i) =>
    put(scores, id, [
      [['23057', '23054', '23065', '23055'][i], 1, 150],
      ['21066', 5, 100],
      ['21064', 5, 85],
    ]),
  )
  const list = boxOutfits(cfg, b, scores, 4)
  check(list, b)
  assert.equal(list.length, 4)
  assert(list.some((c) => c.team.map((m) => m.cone).join('/') === '23057/21064/23065/21064'))
  assert(list.some((c) => c.team.every((m, i) => m.cone === cfg.team[i].cone) && c.team[0].rank === 3))
  assert(list.some((c) => c.team.every((m) => boxConeCount(b, m.cone, m.rank) === Infinity)))
  for (const { id } of cfg.team)
    put(scores, id, [
      ['22007', 5, 160],
      ['22009', 5, 150],
      ['24006', 5, 140],
      ['21064', 5, 100],
    ])
  const choices = boxOutfits(cfg, b, scores, 4)
  check(choices, b)
  assert.deepEqual(choices[0].team.map((m) => m.cone).sort(), ['21064', '22007', '22009', '24006'])
})

test('混沌实关按定位读取混沌评分，未测叠影不冒用分数，失效评分表走原配', () => {
  const cfg = party('voyage-spark', 'hall-1037-upper')
  assert(cfg.encounter?.moc && !cfg.encounter.challenge)
  cfg.team[0] = newMember('1510', '中', 'active')
  cfg.team[0].cone = '21020'
  cfg.team[0].rank = 5
  const box = setConeCount(setConeCount(owned(cfg), '23037', 1, 1), '21034', 3, 1)
  const scores = ratings()
  put(
    scores,
    '1510',
    [
      ['21022', 5, 300],
      ['21020', 5, 250],
    ],
    'rating-moc',
  )
  put(scores, '1510', [['21020', 5, 270]], 'rating-as', 'active')
  put(
    scores,
    '1510',
    [
      ['21034', 5, 190],
      ['23037', 1, 120],
      ['21020', 5, 100],
    ],
    'rating-moc',
    'active',
  )
  const result = boxOutfits(cfg, box, scores, 1)
  check(result, box)
  assert.equal(result[0].team[0].cone, '23037')
  for (const table of [undefined, { ...scores, complete: false }, { ...scores, version: 'old' }]) {
    assert.equal(boxOutfits(cfg, box, table, 1)[0].team[0].cone, '21020')
  }
})

test('腾荒保留异命途高攻护盾分支，队友让出同一把，异命途不触发被动', () => {
  const cfg = party('luna-shield')
  const b = setConeCount(setConeCount(owned(cfg), '23015', 2, 1), '23005', 3, 1)
  const scores = ratings()
  put(scores, '1213', [
    ['23015', 2, 150],
    ['21005', 5, 100],
  ])
  put(scores, '1414', [
    ['23015', 1, 115],
    ['23005', 3, 110],
    ['21002', 5, 100],
  ])
  const result = boxOutfits(cfg, b, scores, 4)
  check(result, b)
  assert.equal(result[0].team[0].cone, '23015')
  const off = result.find((c) => c.team[3].cone === '23015')!
  assert(off && off.team[0].cone !== '23015')
  assert.equal(off.team[3].rank, 2)
  assert.equal(resolve(off.team[3]).passive, '')
  assert(drakePanel(off.team[3]).shield! > drakePanel(result[0].team[3]).shield!)
  assert(baseOnlyCone('1414', '23015'))
  assert(!baseOnlyCone('1414', '21005'))
  assert(!baseOnlyCone('1304', '23015'))
})
