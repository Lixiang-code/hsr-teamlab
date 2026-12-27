import test from 'node:test'
import assert from 'node:assert/strict'
import { chars, cones, sets, memberSchema, resolve } from '../src/engine/model'
import { rolePlans } from '../src/engine/relicPlans'
import { recommendedCone } from '../src/engine/conePlans'
import { newMember, savedKit, changeRole } from '../src/engine/relics'
import { gradeStars } from '../src/engine/gradeStars'
import { grades } from '../src/engine/relicTypes'
import {
  applyGear,
  availableGear,
  gearChoices,
  gradeBase,
  chooseStars,
  toggleStarPin,
  sameGear,
  worn,
} from '../src/engine/gearChoices'

test('每种角色定位的首选贴合默认配装，备选去重，最多五件光锥、三套隧洞与三套位面', () => {
  for (const c of chars) {
    for (const p of rolePlans[c.id]) {
      const m = newMember(c.id, '高', p.key)
      for (const kind of ['cone', 'cavern', 'planar'] as const) {
        const choices = gearChoices(m, kind)
        assert.ok(choices.length >= 1 && choices.length <= (kind === 'cone' ? 5 : 3))
        assert.ok(sameGear(choices[0], worn(m, kind)), c.name + p.title)
        for (const [i, opt] of choices.entries()) {
          assert.ok(!choices.slice(0, i).some((x) => sameGear(opt, x)))
          if (kind === 'cone') assert.equal(cones.find((x) => x.id === opt.id)?.path, c.path)
          const next = applyGear(m, kind, opt)
          assert.ok(memberSchema.safeParse(next).success)
          assert.ok(sameGear(worn(next, kind), opt))
          assert.deepEqual(next.relicFit, m.relicFit)
          assert.ok(savedKit(next))
        }
      }
      const options = gearChoices(m, 'cone')
      for (const grade of grades) {
        const { cone, rank } = recommendedCone(m.id, grade, m.relicRole)
        assert.ok(options.some((x) => x.id === cone))
        const next = gradeBase(m, grade)
        assert.equal(next.eidolon, gradeStars(c.id, grade))
        assert.deepEqual([next.cone, next.rank], [cone, rank])
        assert.ok(memberSchema.safeParse(next).success)
      }
    }
  }
})
test('全部支持跨命途选择，自选二加二与显式卸下，不匹配的光锥不会获得被动', () => {
  let m = newMember('1213', '高')
  const all = availableGear(m, 'cone')
  assert.equal(all.length, cones.length)
  assert.deepEqual(new Set(all.map((x) => x.id)), new Set(cones.map((x) => x.id)))
  for (const kind of ['cavern', 'planar'] as const) {
    const options = availableGear(m, kind)
    assert.equal(options.length, sets.filter((x) => x.kind === kind).length)
    for (const opt of options) assert.ok(memberSchema.safeParse(applyGear(m, kind, opt)).success)
  }
  const other = availableGear(m, 'cone', '', '巡猎')[0]
  m = applyGear(m, 'cone', other)
  assert.equal(resolve(m).passive, '')
  assert.ok(resolve(m).baseAtk > resolve({ ...m, cone: '' }).baseAtk)
  assert.ok(availableGear(m, 'cavern', '信使').some((x) => x.id === '114'))
  const first = m.set1
  m = applyGear(m, 'cavern', { id: first, other: '114', reason: '自选' })
  assert.ok(sameGear(worn(m, 'cavern'), { id: '114', other: first, reason: '' }))
  const next = gradeBase(
    { ...m, exRank: true, eidolon: 6, eidolonPinned: true, conePinned: true, rank: 4 },
    '作弊',
  )
  assert.deepEqual(
    [next.cone, next.rank, next.exRank, next.eidolon, next.set1, next.set2],
    [other.id, 4, true, 6, first, '114'],
  )
  assert.ok(savedKit(next))
  const off = applyGear(next, 'planar', { id: '', reason: '卸下' })
  assert.equal(off.planar, '')
  assert.ok(savedKit(off))
})
test('切换黄泉、不死途、瓦尔特的定位会更新备选首位。固定光锥保留叠影，重新选择当前光锥也不会重置', () => {
  for (const id of ['1308', '1504', '1004']) {
    const [a, b] = rolePlans[id]
    const start = { ...newMember(id, '低', a.key), conePinned: true, rank: 4 }
    const changed = changeRole(start, b.key)
    assert.deepEqual([changed.cone, changed.rank], [start.cone, 4])
    assert.notDeepEqual(gearChoices(changed, 'cavern')[0], gearChoices(start, 'cavern')[0])
    assert.equal(gearChoices(changed, 'cavern')[0].id, b.sets[0])
    assert.equal(gearChoices(changed, 'planar')[0].id, b.sets[2])
    assert.equal(applyGear(changed, 'cone', { id: changed.cone, rank: 5, reason: '' }).rank, 4)
  }
})
test('星魂手动选择后固定，解锁回当前档位，奇缘、手填和自选配置相互独立', () => {
  for (const id of ['1308', '1213', '1204', '1004', '1002', '1309']) {
    const member = { ...newMember(id, '中'), exRank: ['1308', '1213', '1204'].includes(id) }
    const pinned = chooseStars(member, 0)
    assert.equal(pinned.eidolonPinned, true)
    assert.equal(pinned.eidolon, 0)
    for (const g of grades) {
      const trial = gradeBase(pinned, g)
      assert.equal(trial.eidolon, 0)
      assert.equal(trial.exRank, pinned.exRank)
      const restored = toggleStarPin(trial)
      assert.equal(restored.eidolon, gradeStars(id, g))
      assert.ok(!restored.eidolonPinned)
      assert.equal(restored.exRank, pinned.exRank)
      assert.equal(restored.cone, trial.cone)
      assert.equal(restored.rank, trial.rank)
      assert.ok(savedKit(restored))
      assert.ok(memberSchema.safeParse(restored).success)
      assert.deepEqual(chooseStars(restored, 0), trial)
    }
    const free = toggleStarPin({ ...pinned, relicFit: undefined })
    assert.equal(free.eidolon, 0)
    assert.ok(!free.eidolonPinned)
    assert.equal(applyGear(pinned, 'cone', gearChoices(pinned, 'cone')[0]).eidolon, 0)
    if (rolePlans[id].length > 1) assert.equal(changeRole(pinned, rolePlans[id][1].key).eidolon, 0)
  }
})
