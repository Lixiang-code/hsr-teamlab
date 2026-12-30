import assert from 'node:assert/strict'
import test from 'node:test'
import { boxHeroes, createBox, setConeCount, setHero } from '../src/engine/personalBox'
import { browseItems } from '../src/ui/boxBrowse'

test('只读角色按版本、星级、星魂和 ID 排序，保留零魂和不同主角形态', () => {
  const box = createBox(false)
  for (const [id, eidolon] of Object.entries({
    8001: 6,
    8003: 6,
    1204: 2,
    1103: 6,
    1223: 6,
    1220: 0,
    1222: 1,
  }))
    box.heroes[id] = { eidolon, exRank: false }
  const before = structuredClone(box)
  assert.deepEqual(browseItems(box, 'hero', { path: '', element: '' }), [
    { id: '1222', rank: 1 },
    { id: '1220', rank: 0 },
    { id: '1223', rank: 6 },
    { id: '8001', rank: 6 },
    { id: '8003', rank: 6 },
    { id: '1204', rank: 2 },
    { id: '1103', rank: 6 },
  ])
  assert.deepEqual(browseItems(box, 'hero', { path: '巡猎', element: '雷', rarity: 5 }), [
    { id: '1223', rank: 6 },
  ])
  assert.deepEqual(browseItems(box, 'hero', { element: '雷', path: '存护' }), [])
  assert.deepEqual(box, before)
})

test('次版本按整数比较，4.10 比 4.8 新', (t) => {
  const i = boxHeroes.findIndex((c) => c.id === '1515')
  const original = boxHeroes[i]
  t.after(() => {
    boxHeroes[i] = original
  })
  boxHeroes[i] = { ...original, release: '4.10' }
  const box = setHero(setHero(createBox(false), '1514', 6), '1515', 0)
  assert.deepEqual(browseItems(box, 'hero'), [
    { id: '1515', rank: 0 },
    { id: '1514', rank: 6 },
  ])
})

test('已登记光锥按叠影分列，同叠影多份只列一行，命途和星级同时生效', () => {
  let box = createBox(false)
  assert.deepEqual(browseItems(box, 'cone'), [])
  box = setConeCount(setConeCount(box, '21018', 5, 3), '21018', 1, 2)
  box = setConeCount(setConeCount(box, '23003', 1, 1), '23067', 1, 1)
  box = setConeCount(setConeCount(box, '21032', 5, 1), '24000', 5, 1)
  const before = structuredClone(box)
  const fours = [
    { id: '21018', rank: 5 },
    { id: '21032', rank: 5 },
    { id: '21018', rank: 1 },
  ]
  const fives = [
    { id: '23067', rank: 1 },
    { id: '23003', rank: 1 },
  ]
  assert.deepEqual(browseItems(box, 'cone', { path: '', rarity: 0 }), [
    fives[0],
    { id: '24000', rank: 5 },
    fives[1],
    ...fours,
  ])
  assert.deepEqual(browseItems(box, 'cone', { path: '同谐', rarity: 5, element: '火' }), fives)
  assert.deepEqual(browseItems(box, 'cone', { path: '同谐', rarity: 4 }), fours)
  assert.deepEqual(browseItems(box, 'cone', { path: '毁灭', rarity: 4 }), [])
  assert.deepEqual(box, before)
})
