import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chars,
  cones,
  memberSchema,
  resolve,
  template,
  defaultEncounter,
  configSchema,
} from '../src/engine/model'
import {
  newLineup,
  newMember,
  equipRecommended,
  changeEquipment,
  savedKit,
  relicKit,
} from '../src/engine/relics'
import { grades } from '../src/engine/relicTypes'
import { conePlans, recommendedCone, withGradeCone } from '../src/engine/conePlans'
import { hertaCones, passCones, shardCones, middleSource } from '../src/engine/coneTypes'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

const byId = new Map(cones.map((x) => [x.id, x]))
test('光锥兑换名单按来源校验，无重复、无纯跃迁五星和未复刻的活动四星', () => {
  const all = [...shardCones, ...hertaCones, ...passCones]
  assert.equal(new Set(all).size, all.length)
  assert.deepEqual([shardCones.size, hertaCones.size, passCones.size], [19, 14, 17])
  for (const id of shardCones) assert.equal(byId.get(id)?.rarity, 5)
  for (const id of passCones) assert.equal(byId.get(id)?.rarity, 4)
  for (const id of hertaCones) assert.equal(byId.get(id)?.rarity, id.startsWith('24') ? 5 : 4)
  assert.equal(middleSource('23029'), '聚灵铸星')
  assert.equal(middleSource('22007'), '黑塔商店')
  assert.equal(middleSource('21065'), '无名勋礼')
  for (const id of ['23010', '23020', '23031', '23066', '22006', '22008', '22009', '21066'])
    assert.equal(middleSource(id), undefined)
})
test('96 个形态均有同命途三档搭配，五档切换与叠影和静态被动一致', () => {
  assert.deepEqual(Object.keys(conePlans).sort(), chars.map((c) => c.id).sort())
  for (const c of chars) {
    const { id, name, path } = c,
      p = conePlans[id]
    assert.ok(p.note.length >= 8)
    assert.match(p.source, /^https:\/\//)
    for (const cone of [p.low, p.mid, p.high]) assert.equal(byId.get(cone)?.path, path, name)
    assert.equal(byId.get(p.low)!.rarity, 4, name)
    assert.equal(middleSource(p.low), undefined, name)
    assert.ok(middleSource(p.mid), name)
    const rank = byId.get(p.mid)!.rarity === 4 || hertaCones.has(p.mid) ? 5 : 1
    const slots = [p.low, p.mid, p.high, p.high, p.high],
      ranks = [5, rank, 1, 5, 5]
    for (const [i, g] of grades.entries()) {
      const m = newMember(id, g),
        u = resolve(m)
      assert.equal(m.cone, slots[i], name + g)
      assert.equal(m.rank, ranks[i], name + g)
      assert.equal(u.passive, slots[i])
      assert.equal(u.baseAtk, c.atk + byId.get(u.cone)!.atk)
      assert.equal(u.baseHp, c.hp + byId.get(u.cone)!.hp)
      assert.equal(u.baseDef, c.def + byId.get(u.cone)!.def)
      assert.ok(savedKit(m) && memberSchema.safeParse(m).success)
      assert.equal(m.relicFit?.grade, g)
    }
  }
})
test('中配黑塔、月卡和碎忆分开，部分高配与中配可复用同一张光锥', () => {
  assert.deepEqual(recommendedCone('1002', '中'), { cone: '24001', rank: 5, tier: 'mid' })
  assert.deepEqual(recommendedCone('1101', '中'), { cone: '23003', rank: 1, tier: 'mid' })
  assert.equal(recommendedCone('1101', '高').cone, '23034')
  assert.deepEqual(recommendedCone('1501', '中'), { cone: '21065', rank: 5, tier: 'mid' })
  assert.deepEqual(recommendedCone('1106', '中'), { cone: '22000', rank: 5, tier: 'mid' })
  assert.equal(recommendedCone('1306', '高').cone, '23067')
  assert.equal(recommendedCone('1015', '极高').cone, '23056')
  for (const id of ['1221', '8005', '1309']) {
    assert.equal(conePlans[id].mid, conePlans[id].high)
    assert.deepEqual(
      grades.map((g) => recommendedCone(id, g).rank),
      [5, 1, 1, 5, 5],
    )
  }
})
test('全队或个人换档可以保留手选光锥，既有面板与星魂能量不被回放入口改写', () => {
  const original = { ...template('1101', 142), cone: '21018', rank: 2, eidolon: 6, start: 87 }
  const before = structuredClone(original)
  const follow = equipRecommended(original, '高')
  assert.deepEqual([follow.cone, follow.rank, follow.start, follow.eidolon], ['23034', 1, 87, 6])
  for (const g of grades) {
    const pinned = equipRecommended({ ...original, conePinned: true }, g),
      keep = equipRecommended(original, g, true)
    assert.equal(pinned.cone, '21018')
    assert.equal(pinned.rank, 2)
    assert.deepEqual([keep.cone, keep.rank], ['21018', 2])
    assert.equal(memberSchema.parse(JSON.parse(JSON.stringify(pinned))).conePinned, true)
  }
  assert.equal(withGradeCone(original, '自定义'), original)
  assert.deepEqual(original, before)
  assert.ok(newLineup().team.every((x) => x.cone === conePlans[x.id].mid))
})
test('换光锥后先取正确叠影再分配作弊档。手动调整常规档光锥不清空原遗器', () => {
  const u = newMember('1002', '低')
  const ret = changeEquipment(u, { cone: '23001', rank: 5 })
  assert.equal(ret.relicFit, u.relicFit)
  assert.equal(ret.crit, u.crit)
  const top = newMember('1002', '极高')
  assert.equal(top.relicFit!.mains[0], 'cd')
  assert.ok(resolve(top).crit <= 100)
  const c = newMember('1002', '作弊')
  const other = changeEquipment(c, { cone: '21010', rank: 5 })
  assert.ok(resolve(other).crit <= 100)
  assert.deepEqual(other, relicKit({ ...c, cone: '21010', rank: 5 }, '作弊', c.relicFit!.mains).member)
})
test('实际推演能带入新版本光锥和叠影，早期角色与后期光锥组合可复算', () => {
  for (const id of ['1204', '1213', '1212', '1112', '1306', '1015', '1310', '1415', '1501', '1513']) {
    const totals = grades.map((g) => {
      const team = [newMember(id, g), newMember('1202'), newMember('1106'), newMember('1105')]
      const c = configSchema.parse({
        ...newLineup(),
        team,
        strategy: 'auto',
        cycles: 2,
        encounter: { ...defaultEncounter(), hp: 1e8, rawDamage: 0 },
      })
      const t = team.map(resolve),
        p = candidates(t, false)[0]
      const r = run(c, t, p, 0, true)
      assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, t, p, 0, false))
      assert.ok(Number.isFinite(r.total) && r.total > 0)
      return r.total
    })
    assert.ok(new Set(totals).size > 1)
  }
})
