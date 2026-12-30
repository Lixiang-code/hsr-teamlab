import test from 'node:test'
import assert from 'node:assert/strict'
import { createBox, setHero, setConeCount } from '../src/engine/personalBox'
import { matchBoxLoadout, type BoxRequirement } from '../src/engine/boxMatch'

function slot(id: string, rank = 5, cone = '21018'): BoxRequirement {
  return { id, eidolon: 0, cone, rank }
}
test('普通四星不限量，舞舞舞逐份跨队分配，保持原输入与实际叠影', () => {
  let box = createBox(false)
  const ids = ['1306', '1403', '1101', '1309']
  for (const id of ids) box = setHero(box, id, 0)
  box = setConeCount(setConeCount(box, '21018', 5, 2), '21018', 2, 1)
  const need = ids.slice(0, 3).map((id) => slot(id))
  const failure = matchBoxLoadout(box, need)
  assert.equal(failure.covered, false)
  assert.deepEqual(failure.missingCones, [2])
  need[0].rank = 1
  const up = matchBoxLoadout(box, need)
  assert(up.covered && !up.exact)
  assert.deepEqual(up.ranks, [2, 5, 5])
  need[0].rank = 2
  assert(matchBoxLoadout(box, need).exact)
  assert.equal(matchBoxLoadout(box, [...need, slot('1309', 1)]).covered, false)
  assert(
    matchBoxLoadout(
      box,
      ids.map((id) => slot(id, 5, '21004')),
    ).exact,
  )
  assert.deepEqual(box.cones['21018'], { 2: 1, 5: 2 })
})

test('特别库存不可超借，旧档多填的限一光锥也需合并限制', () => {
  let box = setHero(setHero(createBox(false), '8007', 0), '1407', 0)
  for (const cone of ['22006', '24005', '22003']) {
    if (cone !== '22006') box = setConeCount(setConeCount(box, cone, 1, 2), cone, 5, 3)
    const r = matchBoxLoadout(box, [slot('8007', 1, cone), slot('1407', 5, cone)])
    assert.deepEqual(r.ranks, [null, 5])
    assert(!r.covered)
  }
  assert(!matchBoxLoadout(box, [slot('1407', 5, '21052')]).covered)
})

test('按形态查持有，按同角色互斥，持有更高星魂或奇缘也要重放', () => {
  let box = setHero(setHero(createBox(true), '1213', 2), '1308', 2, true)
  const moon = { ...slot('1213', 5, '21005'), eidolon: 2, exRank: true }
  assert.deepEqual(matchBoxLoadout(box, [moon]).missingExRanks, ['1213'])
  box = setHero(box, '1213', 2, true)
  assert(matchBoxLoadout(box, [moon]).exact)
  assert.deepEqual(matchBoxLoadout(box, [{ ...moon, eidolon: 3 }]).shortStars, ['1213'])
  assert(!matchBoxLoadout(box, [{ ...moon, eidolon: 1 }]).exact)
  assert(!matchBoxLoadout(box, [{ ...moon, exRank: false }]).exact)
  assert.deepEqual(
    matchBoxLoadout(box, [slot('8001'), slot('8003'), slot('1001'), slot('1224')]).duplicates,
    ['8003', '1224'],
  )
  assert.deepEqual(matchBoxLoadout(setHero(box, '8001', null), [slot('8001')]).missingHeroes, ['8001'])
})
