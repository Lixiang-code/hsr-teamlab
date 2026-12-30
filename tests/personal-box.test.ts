import assert from 'node:assert/strict'
import test from 'node:test'
import { countBox, exportBox, readBox, startBox } from '../src/ui/boxSession'
import { chars, cones } from '../src/engine/model'
import { limitedStock, passCones } from '../src/engine/coneTypes'
import {
  addCone,
  boxConeCount,
  boxCones,
  boxElements,
  boxHeroes,
  boxPaths,
  canHaveExRank,
  coneCategory,
  createBox,
  isDefaultCone,
  isDefaultHero,
  moveCone,
  parseBox,
  setConeCount,
  setHero,
} from '../src/engine/personalBox'

test('旧版备份与显式库存规则等效，两种起点均不把显式登记的四星变为无限', () => {
  for (const full of [true, false]) {
    const box = setConeCount(setConeCount(createBox(full), '21018', 2, 1), '22000', 5, 0)
    const session = startBox(box, 'hero', 'guided')
    const before = readBox(JSON.stringify(session))!
    const file = exportBox(before)
    const backup = JSON.parse(file)
    assert.deepEqual(backup.coneDefaults, {
      ordinaryFourStar: { rank: 5, copies: 'unlimited' },
      quest: { rank: 5, copies: 1 },
    })
    assert.deepEqual(readBox(file), before)
    assert.equal(boxConeCount(before.box, '21064', 5), Infinity)
    assert.equal(boxConeCount(before.box, '21018', 5), 0)
    assert.equal(boxConeCount(before.box, '21018', 2), 1)
    assert.equal(boxConeCount(before.box, '22000'), 0)
    backup.coneDefaults.ordinaryFourStar.copies = null
    assert.equal(readBox(JSON.stringify(backup)), undefined)
  }
})

test('从光锥开始也只预填一次，备份保留两个进度和主动删改的记录', () => {
  const full = createBox(true)
  const session = startBox(full, 'cone', 'guided')
  session.box = addCone(setHero(setConeCount(full, '24000', 5, 0), '8001', null), '21018', 1)
  session.hero = { mode: 'manual', checked: [0, 2], index: 3 }
  session.cone = { ...session.cone, checked: [0], index: 1 }
  const restored = readBox(JSON.stringify(session))
  assert.deepEqual(restored, session)
  assert.equal(countBox(restored.box).cone, countBox(full).cone)
  assert.equal(countBox(restored.box).hero, countBox(full).hero - 1)
  for (const bad of [{ index: 7 }, { index: -1 }, { checked: [0, 0] }, { checked: [7] }]) {
    assert.equal(readBox(JSON.stringify({ ...session, hero: { ...session.hero, ...bad } })), undefined)
  }
  assert.equal(readBox('not json'), undefined)
})

test('属性、命途按游戏筛选顺序排列，分组恰好覆盖全部录入项', () => {
  assert.deepEqual(boxElements, ['物理', '火', '冰', '雷', '风', '量子', '虚数'])
  assert.deepEqual(boxPaths, ['毁灭', '巡猎', '智识', '同谐', '虚无', '存护', '丰饶', '记忆', '欢愉'])
  const heroes = boxElements.flatMap((element) => boxHeroes.filter((c) => c.element === element))
  assert.equal(heroes.length, chars.length)
  assert.deepEqual(new Set(heroes.map((c) => c.id)), new Set(chars.map((c) => c.id)))
  const choices = boxPaths.flatMap((path) => boxCones.filter((c) => c.path === path))
  assert.equal(choices.length, boxCones.length)
  const ids = new Set(choices.map((c) => c.id))
  assert.equal(ids.size, choices.length)
  for (const c of cones) {
    const tracked =
      c.rarity === 5 ||
      passCones.has(c.id) ||
      c.id === '21018' ||
      limitedStock.get(c.id)?.source.startsWith('活动') === true
    assert.equal(ids.has(c.id), tracked, c.name)
  }
  assert.equal(coneCategory('21018'), '舞舞舞')
  assert.equal(coneCategory('21052'), '大月卡')
  assert.equal(coneCategory('22000'), '活动')
  assert.equal(coneCategory('22008'), '活动')
  assert.equal(coneCategory('24000'), '黑塔商店')
  assert.equal(coneCategory('23000'), '五星')
  assert.equal(coneCategory('20000'), undefined)
})

test('各命途先列手动登记的光锥，黑塔商店和活动排在最后', () => {
  for (const path of boxPaths) {
    const group = boxCones.filter((c) => c.path === path)
    const tail = group.filter((c) => limitedStock.has(c.id))
    assert.deepEqual(group.slice(group.length - tail.length), tail, path)
  }
  const destruction = boxCones.filter((c) => c.path === '毁灭')
  assert.deepEqual(
    destruction.slice(-4).map((c) => c.name),
    ['一行往日的血', '无处可逃', '记一位星神的陨落', '忍事录·音律狩猎'],
  )
})

test('四星全满仅在首选时预填，删掉的默认项不会在重载时恢复', () => {
  const base = createBox(true)
  assert.equal(Object.keys(base.heroes).length, 28)
  assert.equal(Object.keys(base.cones).length, 15)
  for (const c of chars) {
    const expected = c.rarity === 4 || c.name.startsWith('开拓者')
    assert.equal(isDefaultHero(c.id), expected)
    assert.deepEqual(base.heroes[c.id], expected ? { eidolon: 6, exRank: false } : undefined)
  }
  for (const c of cones) {
    const expected = limitedStock.has(c.id) && !['22006', '22009'].includes(c.id)
    assert.equal(isDefaultCone(c.id), expected)
    assert.deepEqual(base.cones[c.id], expected ? { 5: 1 } : undefined)
  }
  const adjusted = setConeCount(setHero(setHero(base, '8001', 2), '1001', null), '24000', 5, 0)
  assert.equal(adjusted.heroes['8001'].eidolon, 2)
  assert.equal(adjusted.heroes['8003'].eidolon, 6)
  assert.equal(adjusted.heroes['1224'].eidolon, 6)
  assert(!adjusted.heroes['1001'] && !adjusted.cones['24000'])
  assert.deepEqual(parseBox(JSON.parse(JSON.stringify(adjusted))), adjusted)
  assert.deepEqual(base, createBox(true))
})

test('四星不满从空白选择，普通四星无限、任务光锥单份都不列入登记', () => {
  assert.deepEqual(createBox(false), { version: 1, full: false, heroes: {}, cones: {} })
  for (const box of [createBox(false), createBox(true)]) {
    assert.equal(boxConeCount(box, '21001'), Infinity)
    assert.equal(boxConeCount(box, '21001', 5), Infinity)
    assert.equal(boxConeCount(box, '21018'), 0)
    assert.equal(boxConeCount(box, '21028'), 0)
    for (const id of ['22006', '22009']) {
      assert.equal(boxConeCount(box, id, 5), 1)
      assert.equal(boxConeCount(box, id, 1), 0)
      assert.equal(boxConeCount(box, id), 1)
      assert.equal(box.cones[id], undefined)
    }
  }
})

test('零魂表示持有，奇缘与普通星魂独立，更改后只保留一条记录', () => {
  const box = createBox(false)
  for (const id of ['1204', '1213', '1308']) {
    assert(canHaveExRank(id))
    const added = setHero(box, id, 0, true)
    assert.deepEqual(added.heroes[id], { eidolon: 0, exRank: true })
    const updated = setHero(added, id, 2)
    assert.deepEqual(updated.heroes[id], { eidolon: 2, exRank: true })
    assert.deepEqual(setHero(updated, id, 2, false).heroes[id], { eidolon: 2, exRank: false })
    assert.deepEqual(parseBox(updated), updated)
    assert.deepEqual(setHero(updated, id, null), box)
  }
  assert.equal(canHaveExRank('1102'), false)
  assert.equal(setHero(box, '1102', 6, true).heroes['1102'].exRank, false)
  assert.deepEqual(box.heroes, {})
})

test('光锥按叠影分别增加数量，编辑叠影合并计数，最后一份移除后删除该条', () => {
  for (const id of ['23000', '24000', '22000', '21018', '21052']) {
    let box = createBox(false)
    for (const rank of [1, 1, 5, 3, 3, 3]) box = addCone(box, id, rank)
    assert.equal(boxConeCount(box, id), 6)
    assert.equal(boxConeCount(box, id, 1), 2)
    assert.equal(boxConeCount(box, id, 3), 3)
    const merged = moveCone(box, id, 1, 3)
    assert.deepEqual(merged.cones[id], { 3: 5, 5: 1 })
    assert.deepEqual(box.cones[id], { 1: 2, 3: 3, 5: 1 })
    const changed = setConeCount(merged, id, 3, 21)
    assert.equal(boxConeCount(changed, id), 22)
    assert.deepEqual(parseBox(JSON.parse(JSON.stringify(changed))), changed)
    assert.deepEqual(setConeCount(setConeCount(changed, id, 3, 0), id, 5, 0), createBox(false))
  }
})

test('不接受错误版本、非法形态、越界星魂、叠影或数量，非法编辑不影响已存结果', () => {
  const box = addCone(setHero(createBox(false), '1213', 2), '21018', 1)
  for (const raw of [
    null,
    undefined,
    0,
    {},
    { ...box, version: 2 },
    { ...box, heroes: { unknown: { eidolon: 0, exRank: false } } },
    { ...box, heroes: { 1102: { eidolon: 0, exRank: true } } },
    { ...box, heroes: { 1213: { eidolon: 7, exRank: true } } },
    { ...box, cones: { 21001: { 5: 1 } } },
    { ...box, cones: { 21018: { '01': 1 } } },
    { ...box, cones: { 21018: { 6: 1 } } },
    { ...box, cones: { 21018: {} } },
    { ...box, cones: { 21018: { 4: -1 } } },
  ])
    assert.equal(parseBox(raw), undefined)
  for (const n of [-1, 1.5, NaN, Infinity, 2 ** 53]) {
    assert.equal(setHero(box, '1213', n), box)
    assert.equal(setConeCount(box, '21018', 1, n), box)
  }
  assert.equal(setHero(box, 'unknown', 2), box)
  assert.equal(addCone(box, '21001', 3), box)
  assert.equal(addCone(box, '21018', 0), box)
  assert.equal(moveCone(box, '21018', 1, 6), box)
  assert.equal(moveCone(box, '21018', 1, 1), box)
})
