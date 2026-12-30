import test from 'node:test'
import assert from 'node:assert/strict'
import { memberSchema, resolve, chars, cones, sets } from '../src/engine/model'
import { gearCritCap, grades, mainKeyList, subKeys, maxRoll } from '../src/engine/relicTypes'
import { baseRoles, rolePlans, planFor } from '../src/engine/relicPlans'
import { middleSource, shardCones } from '../src/engine/coneTypes'
import { conesFor } from '../src/engine/conePlans'
import { newMember, changeRole, savedKit } from '../src/engine/relics'
import { nativeElation } from '../src/engine/elationBaseStats'
test('所有定位五档成品均匹配遗器、光锥、叠影和合法副属性，精度可保存', () => {
  let count = 0
  for (const { id, name, path } of chars)
    for (const r of rolePlans[id]) {
      const p = conesFor(id, r.key),
        label = name + ' / ' + r.title
      assert.deepEqual(
        r.sets.map((k) => sets.find((x) => x.id === k)?.kind),
        ['cavern', 'cavern', 'planar'],
        label,
      )
      assert.ok(p.note.length && p.source.startsWith('https://'), label)
      for (const k of [p.low, p.mid, p.high])
        assert.equal(cones.find((x) => x.id === k)?.path, path, label)
      assert.equal(cones.find((x) => x.id === p.low)?.rarity, 4, label)
      assert.ok(!middleSource(p.low) && middleSource(p.mid), label)
      const prior = new Map<string, number>()
      for (const [index, g] of grades.entries()) {
        const m = newMember(id, g, r.key),
          u = resolve(m),
          kit = savedKit(m)!,
          hint = label + g
        const { weights, mains } = planFor(id, r.key, g)
        assert.ok(memberSchema.safeParse(m).success, hint)
        assert.equal(m.cone, [p.low, p.mid, p.high, p.high, p.high][index], hint)
        assert.equal(m.rank, [5, shardCones.has(p.mid) ? 1 : 5, 1, 5, 5][index], hint)
        assert.deepEqual([m.set1, m.set2, m.planar], r.sets, hint)
        assert.deepEqual(m.relicFit!.mains.slice(1), mains.slice(1), hint)
        assert.ok(u.crit <= gearCritCap + 1e-6 && u.spd > 0 && u.hp > 0, hint + ' ' + u.crit)
        assert.deepEqual(
          kit.pieces.map((x) => x.main),
          mainKeyList(m.relicFit!.mains),
        )
        let score = 0
        for (const piece of kit.pieces)
          for (const k of subKeys) {
            const v = piece.subs[k] ?? 0
            assert.ok(v >= 0 && v <= (piece.main === k ? 0 : maxRoll(k) * 6 + 1e-8), hint)
            score += (v / maxRoll(k)) * (weights[k] ?? 0)
          }
        const fingerprint = JSON.stringify([weights, m.relicFit!.mains])
        assert.ok(score > (prior.get(fingerprint) ?? -Infinity), hint)
        prior.set(fingerprint, score)
        count++
      }
    }
  assert.equal(Object.values(baseRoles).flat().length, 140)
  assert.equal(count, Object.values(rolePlans).flat().length * grades.length)
})
test('切换路线保留星魂、能量和固定的光锥，不接受其他形态的定位', () => {
  const support = newMember('1004', '高')
  const carry = changeRole({ ...support, eidolon: 2, start: 76, conePinned: true }, 'damage')
  assert.deepEqual(
    [carry.eidolon, carry.start, carry.cone, carry.rank],
    [2, 76, support.cone, support.rank],
  )
  assert.equal(carry.relicFit!.grade, '高')
  assert.deepEqual(carry.relicFit!.mains, newMember('1004', '高', 'damage').relicFit!.mains)
  assert.equal(changeRole(support, 'damage').cone, conesFor('1004', 'damage').high)
  assert.equal(memberSchema.safeParse({ ...carry, relicRole: 'rush' }).success, false)
  assert.throws(() => changeRole(support, 'missing'))
  assert.deepEqual(changeRole(changeRole(support, 'damage'), 'main'), {
    ...support,
    relicRole: undefined,
  })
})
test('实战速度转化、抢行动、不同职责与饮月能量选择', () => {
  assert.deepEqual(
    [159.9, 160, 161, 260, 275].map((spd) => nativeElation('1506', spd, 0, 0, 0)),
    [0, 50, 52, 250, 250],
  )
  for (const g of grades) {
    const silver = resolve(newMember('1506', g)),
      rush = resolve(newMember('1506', g, 'rush'))
    assert.ok(silver.spd >= 160 && rush.spd >= silver.spd - 0.0001)
    const v = planFor('1504', 'main', g)
    assert.equal(v.mains[1], 'spd')
    assert.ok(v.weights.spd! >= 2 * v.weights.crit!)
    assert.equal(newMember('1504', g, 'support').relicFit!.mains[3], 'err')
    assert.equal(newMember('1213', g).relicFit!.mains[3], 'err')
    assert.equal(newMember('1213', g, 'supply').relicFit!.mains[3], 'atkPct')
    assert.ok(resolve(newMember('1004', g)).spd > resolve(newMember('1004', g, 'damage')).spd)
  }
})
