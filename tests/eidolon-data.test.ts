import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  eidolonData,
  eidolonParams,
  enhancedVersions,
  skillLevel,
  skillParams,
  mainMultiplier,
  type Skill,
} from '../src/engine/eidolonData'
import { profiles } from '../src/engine/profiles'

import { midElation } from '../src/engine/eidolonData'
const keys: Skill[] = ['basic', 'skill', 'ult', 'talent']
test('96 个形态各有六个具名星魂，等级提升与四个普通技能完整对应', () => {
  const expected = Object.keys(profiles).sort()
  assert.equal(expected.length, 96)
  assert.deepEqual(Object.keys(eidolonData).sort(), expected)
  assert.deepEqual(Object.keys(eidolonParams).sort(), expected)
  let count = 0
  for (const id of expected) {
    const rows = eidolonData[id]
    assert.equal(rows.length, 6)
    const levels: Partial<Record<Skill, number>> = {}
    for (const [k, e] of rows.entries()) {
      assert.ok(e.name.trim() && e.summary.trim() && !/[#{}]|待核/.test(e.summary), id + ' E' + (k + 1))
      assert.equal(!!e.levels, k === 2 || k === 4)
      if (!e.levels) continue
      assert.equal(Object.keys(e.levels).length, 2)
      Object.assign(levels, e.levels)
      for (const name of Object.keys(e.levels)) assert.equal(eidolonParams[id][name].eidolon, k + 1)
    }
    assert.deepEqual(levels, { basic: 1, skill: 2, ult: 2, talent: 2 })
    for (const [key, r] of Object.entries(eidolonParams[id])) {
      count++
      assert.ok(r.eidolon === 3 || r.eidolon === 5)
      assert.equal(r.base.length, r.up.length, id + ' ' + key)
      assert.ok(r.base.length && [...r.base, ...r.up].every(Number.isFinite))
      const mid = midElation[id]?.[key]
      if (mid) {
        assert.deepEqual(skillParams(id, 2, key), r.base)
        assert.deepEqual(skillParams(id, 3, key), mid)
        assert.deepEqual(skillParams(id, 4, key), mid)
      } else assert.deepEqual(skillParams(id, r.eidolon - 1, key), r.base)
      assert.deepEqual(skillParams(id, r.eidolon, key), r.up)
    }
    for (const skill of keys) {
      assert.equal(skillLevel(id, 0, skill), skill === 'basic' ? 6 : 10)
      assert.equal(skillLevel(id, 6, skill), skill === 'basic' ? 7 : 12)
      for (const e of [0, 1, 2, 3, 4, 5, 6]) assert.ok(Number.isFinite(mainMultiplier(id, e, skill)))
    }
  }
  assert.equal(count, 500)
})

test('零魂普通分支保持原主倍率，五弹射、生命与防御混合项分开处理', () => {
  for (const [id, p] of Object.entries(profiles)) {
    for (const skill of ['basic', 'skill', 'ult'] as const) {
      const raw =
        id === '8003' && skill === 'ult'
          ? 100
          : p[skill] || p[(skill + 'Hp') as 'basicHp' | 'skillHp' | 'ultHp'] || 0
      assert.equal(mainMultiplier(id, 0, skill), raw, id + ' ' + skill)
    }
  }
  assert.equal(mainMultiplier('1004', 3, 'skill'), 396)
  assert.equal(mainMultiplier('1009', 6, 'skill'), 275)
  assert.equal(mainMultiplier('1108', 6, 'skill'), 308)
  assert.equal(mainMultiplier('1209', 6, 'ult'), 378)
  assert.equal(mainMultiplier('8003', 5, 'ult'), 110)
  assert.equal(skillParams('8003', 5, 'ult')[1], 1.65)
})

test('十名强化角色核对新技能和星魂条件，不误读旧形态', () => {
  assert.deepEqual(
    Object.entries(enhancedVersions)
      .filter((x) => x[1] === '3.4')
      .map((x) => x[0])
      .sort(),
    ['1005', '1006', '1205', '1212'],
  )
  assert.deepEqual(
    Object.entries(enhancedVersions)
      .filter((x) => x[1] === '4.2')
      .map((x) => x[0])
      .sort(),
    ['1004', '1102', '1217', '1310'],
  )
  assert.match(eidolonData['1102'][5].summary, /30%.*真实伤害/)
  assert.match(eidolonData['1004'][0].summary, /失重.*40%/)
  assert.match(eidolonData['1005'][5].summary, /156/)
  assert.match(eidolonData['1006'][1].summary, /20%.*100%/)
  assert.match(eidolonData['1212'][0].summary, /36%.*80%/)
  assert.match(eidolonData['1217'][0].summary, /20%.*12%/)
  assert.equal(mainMultiplier('1205', 6, 'ult'), 162)
  assert.equal(skillParams('1205', 6, 'ult')[4], 1.296)
  assert.equal(mainMultiplier('1204', 6, 'talent'), 72.6)
  assert.equal(mainMultiplier('1305', 6, 'talent'), 297)
})

test('E3 与 E5 对不同技能生效，特殊强化分支跟随正确的升级阶', () => {
  assert.equal(skillLevel('1001', 3, 'ult'), 12)
  assert.equal(skillLevel('1001', 3, 'skill'), 10)
  assert.equal(skillLevel('1212', 3, 'basic'), 6)
  assert.equal(skillParams('1212', 3, '09')[0], 1.5)
  assert.equal(skillParams('1212', 5, '09')[0], 1.65)
  assert.equal(skillParams('1109', 6, '09')[4], 0.88)
  assert.equal(skillParams('1205', 6, '08')[1], 1.43)
  assert.deepEqual(
    ['08', '10', '12'].map((x) => skillParams('1213', 3, x)[0]),
    [2.86, 4.18, 5.5],
  )
  assert.equal(mainMultiplier('1302', 5, 'ult'), 918)
  assert.equal(skillParams('1302', 5, 'ult')[0], 1.728)
  assert.equal(mainMultiplier('1105', 6, 'skill'), 0)
  assert.equal(skillParams('1105', 6, 'skill')[3], 311.5)
})
test('拒绝不合法等级与无关分支，防止把不存在的技能当成零伤害', () => {
  for (const e of [-1, 1.5, 7, NaN]) assert.throws(() => skillLevel('1001', e, 'basic'), RangeError)
  assert.throws(() => skillParams('1109', 6, '08'), RangeError)
  assert.throws(() => skillParams('missing', 0, 'basic'), RangeError)
  assert.throws(() => skillParams('1004', 2, 'toString'), RangeError)
})
