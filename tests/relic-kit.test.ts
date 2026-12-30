import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chars,
  sets,
  resolve,
  template,
  memberSchema,
  defaultEncounter,
  configSchema,
  querySchema,
  type Member,
} from '../src/engine/model'
import { newLineup, newMember, savedKit, relicKit, equipRecommended } from '../src/engine/relics'
import { relicPlans, planFor } from '../src/engine/relicPlans'
import {
  gearCritCap,
  subKeys,
  mainKeyList,
  mainStats,
  grades,
  presets,
  chosenSubs,
  maxRoll,
  budgets,
} from '../src/engine/relicTypes'
import { solveBudgets } from '../src/engine/relicFarm'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import data from '../src/engine/relicExpected.json'

test('全角色有一套合法默认配装，中档可以在服务端和浏览器按原始小数复算', () => {
  assert.deepEqual(data.presets, presets)
  assert.deepEqual(budgets, [400, 1200, 4000, 12000])
  assert.deepEqual(Object.keys(relicPlans).sort(), chars.map((c) => c.id).sort())
  for (const c of chars) {
    const plan = relicPlans[c.id],
      m = newMember(c.id)
    assert.deepEqual(m, newMember(c.id, '中'))
    assert.equal(m.mode, 'gear')
    assert.equal(m.relicFit?.grade, '中')
    assert.match(plan.source, /^https:\/\//)
    assert.deepEqual(
      plan.sets.map((x) => sets.find((v) => v.id === x)?.kind),
      ['cavern', 'cavern', 'planar'],
    )
    assert.deepEqual([m.set1, m.set2, m.planar], plan.sets)
    if (m.relicFit?.mains[0] !== plan.mains[0]) {
      assert.equal(plan.mains[0], 'crit')
      assert.equal(m.relicFit?.mains[0], 'cd')
      assert.ok(resolve(relicKit(m, '中', plan.mains).member).crit > gearCritCap)
    }
    assert.deepEqual(m.relicFit?.mains.slice(1), plan.mains.slice(1))
    assert.equal(resolve(m).c.id, c.id)
    assert.deepEqual(memberSchema.parse(JSON.parse(JSON.stringify(m))), memberSchema.parse(m))
    assert.deepEqual(resolve(memberSchema.parse(m)), resolve(m))
  }
})
test('六部位合计守恒。480 个配装均无同名主副、未花的尘脂、越界值或超出暴击容差', () => {
  for (const { id, name } of chars) {
    let last = -Infinity
    let previousPlan = ''
    for (const [j, grade] of grades.entries()) {
      const { weights, mains } = planFor(id, undefined, grade)
      const m = newMember(id, grade)
      assert.ok(memberSchema.safeParse(m).success, name + grade)
      const u = resolve(m)
      assert.ok(
        u.crit <= gearCritCap && u.spd > 0 && Number.isFinite(u.atk + u.hp + u.crit + u.cd + u.def),
        name + grade,
      )
      const kit = savedKit(m)!
      assert.equal(kit.pieces.length, 6)
      const original = relicKit(m, grade, mains).member
      const adjust = mains[0] === 'crit' && resolve(original).crit > gearCritCap
      const expected = mainKeyList(mains)
      if (adjust) expected[2] = 'cd'
      assert.deepEqual(
        kit.pieces.map((x) => x.main),
        expected,
      )
      let value = 0
      for (const key of [...subKeys, 'err', 'heal', 'bonus'] as const) {
        let sum = 0
        for (const piece of kit.pieces) {
          if (key === piece.main) sum += mainStats[key]
          if (key === 'bonus' || key === 'err' || key === 'heal') continue
          const v = piece.subs[key] ?? 0
          assert.ok(v >= 0 && v <= maxRoll(key) * 6 + 1e-8)
          if (key === piece.main) assert.equal(v, 0)
          sum += v
          value += (v / maxRoll(key)) * (weights[key] ?? 0)
        }
        assert.ok(Math.abs(sum - (m[key] ?? 0)) < 1e-8)
      }
      const signature = JSON.stringify([weights, mains])
      if (previousPlan === signature) assert.ok(value > last, name + ' ' + grade)
      previousPlan = signature
      last = value
      assert.ok(kit.complete > 0 && kit.complete <= 1 + 1e-9)
      if (grade === '作弊') {
        for (const piece of kit.pieces) {
          assert.equal(Object.keys(piece.subs).length, 4)
          const n = subKeys.map((k) => (piece.subs[k] ?? 0) / maxRoll(k))
          assert.ok(n.every((v) => Math.abs(v - Math.round(v)) < 1e-8))
          assert.ok(Math.abs(n.reduce((x, y) => x + y, 0) - 9) < 1e-8)
        }
        continue
      }
      const b = presets[j]
      const spent = kit.pieces.map((p) => p.spend)
      assert.equal(kit.counts![0] + kit.counts![1], b.total)
      assert.equal(
        spent.reduce((v, s) => v + s.crafts[0] + 2 * s.crafts[1] + 5 * s.crafts[2], 0),
        b.resin,
      )
      assert.equal(
        spent.reduce((v, s) => v + s.dice, 0),
        b.dice,
      )
      assert.equal(
        spent.reduce((v, s) => v + s.keys, 0),
        b.keys,
      )
      assert.ok(spent.every((s) => s.keys <= s.dice))
      assert.ok(spent.slice(0, 2).every((s) => s.crafts.every((n) => n === 0)))
    }
  }
})
test('400 件布洛妮娅不扣错套，定向锁定速度和充能，额外遗器不占两池预算', () => {
  const m = newMember('1101', '低'),
    k = savedKit(m)!
  assert.deepEqual(k.counts, [220, 180])
  assert.equal(k.pieces[0].expected, 55)
  assert.equal(k.pieces[1].expected, 55)
  assert.equal(k.pieces[2].expected, 5.5)
  assert.equal(k.pieces[5].expected, 4.95)
  assert.deepEqual(k.pieces[5].spend.crafts, [0, 1, 0])
  assert.deepEqual(chosenSubs(relicPlans[m.id].weights, 'err', 1), ['spd'])
  assert.equal(m.err, 19.4394015)
  assert.equal(k.pieces[3].value, 25.032)
  assert.notEqual(m.spd, Math.round(m.spd * 10) / 10)
})
test('手填可脱离模板。选只换遗器时保留光锥、叠影、星魂及初始能量，面板欢愉度不重复叠加', () => {
  const base = { ...template('1501'), rank: 4, eidolon: 3, start: 67.25, elation: 28 }
  assert.equal(savedKit(base), undefined)
  const m = equipRecommended(base, '高', true)
  assert.deepEqual([m.rank, m.eidolon, m.start, m.cone, m.elation], [4, 3, 67.25, base.cone, 0])
  assert.ok(savedKit(m))
  assert.equal(savedKit({ ...m, spd: 33.3333 }), undefined)
  const custom = { ...m, elation: 15.1 }
  assert.equal(equipRecommended(custom).elation, 15.1)
  assert.equal(
    memberSchema.safeParse({ ...m, relicFit: { ...m.relicFit, mains: ['spd', 'spd', 'bonus', 'err'] } })
      .success,
    false,
  )
})
test('自选预算和自选主属性支持导出、导入与重新装配。旧配置仍能验证', () => {
  const b = { total: 389, resin: 6, dice: 1, keys: 1, outer: 235 }
  const m = newMember('1310'),
    p = relicPlans[m.id],
    mains: typeof p.mains = ['atkPct', 'spd', 'atkPct', 'err']
  const row = solveBudgets(mains, p.weights, [b])[0]
  const next = relicKit(m, '自定义', mains, b, row)
  const read = memberSchema.parse(JSON.parse(JSON.stringify(next.member)))
  const k = savedKit(read)!
  assert.deepEqual(k.counts, [235, 154])
  assert.deepEqual(k.pieces, next.pieces)
  assert.equal(k.member.err, 19.4394015)
  assert.ok(memberSchema.safeParse(template('1106')).success)
  assert.ok(memberSchema.safeParse({ ...m, relicFit: undefined }).success)
  const teams = chars.slice(0, 12).map((c) => ({ ...read, id: c.id }))
  assert.ok(Buffer.byteLength(JSON.stringify(teams)) < 24576)
})
test('静默推演和回放使用同一份装备。更改战斗种子不改面板', () => {
  const cfg = configSchema.parse({
    ...newLineup(),
    cycles: 1,
    samples: 1,
    encounter: defaultEncounter(),
  })
  const units = cfg.team.map(resolve),
    p = candidates(units, false)[0]
  const first = run(cfg, units, p, 0, true)
  assert.deepEqual({ ...first, timeline: [], events: [] }, run(cfg, units, p, 0, false))
  const changed = querySchema.parse({ config: { ...cfg, seed: 8 } }).config
  assert.deepEqual(changed.team.map(resolve), units)
})
