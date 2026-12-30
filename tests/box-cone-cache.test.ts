import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  computePatch,
  currentRows,
  missingJob,
  scoreBatch,
  scoringGroup,
  verifyPatch,
  type Group,
  type RawGroup,
} from '../scripts/box-cone-cache'
import { readCache, writeCache } from '../scripts/box-cone-update'
import { buildConeTable } from '../scripts/cone-table'
import { conePool, panelKey, baseOnlyCone, legalTeam, drakePanel } from '../scripts/box-cone-trials'
import { boxConeScores } from '../src/engine/boxConeScores'
import { createBox, setHero, setConeCount } from '../src/engine/personalBox'
import { newMember } from '../src/engine/relics'
import { rankCones } from '../scripts/box-cone-ranking'
import { personalPicks } from '../scripts/box-cone-picks'
const loc = { id: '1510', role: 'main', stage: 'rating-moc' }
const dan = { ...loc, id: '1414' }
function fake(g: Group): RawGroup {
  return Object.fromEntries(Array.from(g.stamps, ([k, s]) => [k, [s, Array(24).fill(10)]]))
}

test('新专锥只补一个定位与靶下新增的一项，导出后可用同编号补测结果', () => {
  const old = scoringGroup(
    loc,
    conePool(loc.id).filter((x) => x.cone !== '23037'),
  )
  const now = scoringGroup(loc)
  const data = currentRows(now, fake(old))
  const todo = missingJob(now, data)!
  assert.deepEqual(todo.only, ['23037/1'])
  assert.throws(() => scoreBatch(now, data))
  const patch = computePatch(todo)
  verifyPatch(now, patch)
  assert.equal(patch.data['23037/1'][1].length, 24)
  Object.assign(data, patch.data)
  assert.equal(missingJob(now, data), undefined)
  const t = buildConeTable([scoreBatch(now, data)])
  assert(boxConeScores(t, loc.id, loc.role, loc.stage)!.options.some((x) => x.cone === '23037'))
  assert.throws(() => verifyPatch(scoringGroup({ ...loc, role: 'energy' }), patch))
  assert.throws(() => computePatch({ ...todo, stamp: 'old' }))
  patch.data['23037/1'][1].pop()
  assert.throws(() => verifyPatch(now, patch))
})
test('未知版本、缺场或非数值重排队，换靶和定位均不串缓存', () => {
  const g = scoringGroup(loc),
    bad = fake(g)
  bad['23037/1'][0] = 'stale'
  bad['21020/5'][1].length = 23
  bad['23041/1'][1][5] = Infinity
  assert.deepEqual(missingJob(g, currentRows(g, bad))!.only.sort(), ['21020/5', '23037/1', '23041/1'])
  for (const spec of [
    { ...loc, stage: 'rating-pf' },
    { ...loc, role: 'energy' },
  ])
    assert.equal(Object.keys(currentRows(scoringGroup(spec), bad)).length, 0)
})
test('新增普通四星可重设比较基准，现有专锥分数随分母重算', () => {
  const g = scoringGroup(loc),
    d = fake(g)
  const before = scoringGroup(
    loc,
    g.pool.filter((t) => t.cone !== '21020'),
  )
  const old = rankCones(scoreBatch(before, d))
  d['21020/5'][1].fill(20)
  const current = rankCones(scoreBatch(g, d))
  assert.equal(current.anchor, '21020')
  assert.equal(old.options.find((i) => i.cone === '23037')!.relative, 100)
  assert.equal(current.options.find((i) => i.cone === '23037')!.relative, 50)
})
test('腾荒异命途高攻锥同面板零补跑，仍按每件独立 ID 和真实叠影占库存', () => {
  const before = scoringGroup(
    dan,
    conePool('1414').filter((t) => t.cone !== '23015'),
  )
  const g = scoringGroup(dan),
    data = currentRows(g, fake(before))
  assert(!missingJob(g, data))
  assert(baseOnlyCone('1414', '23015'))
  assert(!baseOnlyCone('1414', '21018'))
  assert(!baseOnlyCone('1004', '23015'))
  assert.equal(
    panelKey('1414', { cone: '23015', rank: 1 }),
    panelKey('1414', { cone: '23024', rank: 5 }),
  )
  const scores = scoreBatch(g, data).tests.filter((t) => ['23015', '23024'].includes(t.cone))
  assert.equal(scores.length, 2)
  assert.deepEqual(scores[0].rows, scores[1].rows)
  assert(scores[0].shield! > 0)
  const b = setConeCount(setHero(setHero(createBox(false), '1414', 0), '1213', 0), '23015', 3, 1)
  const actor = (id: string) => ({ ...newMember(id, '中', undefined, 0), cone: '23015', rank: 3 })
  assert(legalTeam([actor('1414')], b))
  assert(!legalTeam([actor('1414'), actor('1213')], b))
  assert.deepEqual(
    conePool('1414', b)
      .filter((t) => t.cone === '23015')
      .map((t) => t.rank),
    [3],
  )
  assert.deepEqual(drakePanel(actor('1414')), drakePanel({ ...actor('1414'), rank: 1 }))
})
test('按命途压缩保存后不损失同号样本精度', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cone-cache-'))
  try {
    const a = scoringGroup(loc),
      b = scoringGroup(dan)
    const raw = { [a.key]: fake(a), [b.key]: fake(b) }
    raw[a.key]['21020/5'][1][3] = 123456789.123456
    writeCache(dir, raw)
    assert.deepEqual(readCache(dir), raw)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('BOX 推荐用实际库存，异命途同面板只试一次，已预留的那件不能再借', () => {
  const g = scoringGroup(dan)
  const group = scoreBatch(g, fake(g))
  const table = buildConeTable([group])
  const { config, focus } = g.ref
  let box = createBox(false)
  for (const m of group.team) {
    box = setHero(box, m.id, m.eidolon, m.exRank)
    box = setConeCount(box, m.cone, m.rank, 1)
  }
  box = setHero(box, '1213', 0)
  box = setConeCount(box, '23015', 3, 1)
  box = setConeCount(box, '23024', 1, 1)
  box = setConeCount(box, '23005', 3, 1)
  const read = () => personalPicks(table, box, config, focus, [], dan.stage)
  assert.throws(read, /完整评分/)
  // 局部表只作为这个定位的测试夹具。
  table.complete = true
  const { options, shortlist } = read()
  const sun = options.find((x) => x.cone === '23015')!
  assert.equal(sun.rank, 3)
  assert(sun.baseOnly && sun.priority)
  assert.equal(sun.relative, 100)
  const alt = options.find((x) => x.cone === '23024')!
  assert.equal(sun.shield, alt.shield)
  assert.equal(shortlist.filter((k) => k === panelKey('1414', alt)).length, 1)
  const notTested = options.find((x) => x.cone === '23005')!
  assert.equal(notTested.rank, 3)
  assert.equal(notTested.relative, null)
  assert(notTested.priority)
  const reserved = { ...newMember('1213', '中', undefined, 0), cone: '23015', rank: 3 }
  const split = personalPicks(table, box, config, focus, [{ team: [reserved] }], dan.stage)
  assert(!split.options.some((x) => x.cone === '23015'))
  assert(split.options.some((x) => x.cone === '23024' && x.priority))
  assert(split.blocked.some((x) => x.includes(sun.name)))
  const rows = table.groups[g.key][5]
  rows.pop()
  assert.throws(read, /图鉴不一致/)
})

test('预留队的仓库技也占用阿哈专锥，多队共用同一件时只扣一次', () => {
  const warehouse = { moon: false, wall: false, aha: 1 as const }
  const reserve = [{ team: [], warehouse }]
  const box = setConeCount(setHero(setHero(createBox(false), '1414', 0), '1511', 0), '23065', 1, 1)
  const dan = { ...newMember('1414', '中', undefined, 0), cone: '23065', rank: 1 }
  const aha = { ...newMember('1511', '中', undefined, 0), cone: '23065', rank: 1 }
  assert(legalTeam([dan], box))
  assert(!legalTeam([dan], box, undefined, reserve))
  assert(legalTeam([dan], setConeCount(box, '23065', 1, 2), warehouse, reserve))
  assert(legalTeam([aha], box, undefined, reserve))
  assert(!legalTeam([{ ...aha, cone: '21064', rank: 5 }], box, undefined, reserve))
  assert(!legalTeam([], box, { ...warehouse, aha: 0 }, reserve))
})

test('腾荒的实关复测保留存护被动与最高异命途盾，第二梯队异命途仍可降优先级', () => {
  const g = scoringGroup(dan)
  const data = fake(g)
  for (const t of g.pool) if (t.category !== '普通四星') data[panelKey(dan.id, t)][1].fill(1)
  const rank = rankCones(scoreBatch(g, data))
  const off = rank.options.filter((t) => baseOnlyCone(dan.id, t.cone))
  const max = Math.max(...off.map((t) => t.shield!))
  assert(off.some((t) => t.shield! < max && !t.revisit))
  assert(off.filter((t) => t.shield === max).every((t) => t.revisit))
  const herta = rank.options.find((t) => t.cone === '24002')!
  assert(herta.relative! < 100 && herta.revisit && herta.keep)
})
