import assert from 'node:assert/strict'
import test from 'node:test'
import { configSchema, defaultConfig, memberSchema, resolve, type Member } from '../src/engine/model'
import { orderGear } from '../src/engine/orderGear'
import { planFor } from '../src/engine/relicPlans'
import { maxRoll, subKeys, subRules } from '../src/engine/relicTypes'
import { newMember, savedKit } from '../src/engine/relics'

function exchange(m: Member, requested: number) {
  const before = structuredClone(m)
  const result = orderGear(m, requested)
  assert.ok(result)
  const { member, costs, delta } = result
  assert.deepEqual(m, before)
  assert.deepEqual(orderGear(m, requested), result)
  assert.deepEqual(memberSchema.parse(JSON.parse(JSON.stringify(member))), member)
  assert.ok(Math.abs(resolve(member).spd - resolve(m).spd - delta) < 1e-8)
  assert.ok(requested > 0 ? delta >= requested : delta <= requested)
  assert.ok(Math.abs(delta - requested) < subRules.spd[2] + 1e-8)
  assert.ok(costs.length)
  const f = m.relicFit!
  const weights = planFor(m.id, m.relicRole, f.grade).weights
  for (const { key, value } of costs) {
    assert.ok((weights[key] ?? 0) > 0)
    assert.ok(value * delta < 0)
    assert.ok(Math.abs(member[key] - m[key] - value) < 1e-8)
  }
  const source = savedKit(m)!
  const equipped = savedKit(member)!
  assert.deepEqual(equipped.budget, source.budget)
  assert.equal(member.relicFit!.grade, f.grade)
  assert.deepEqual(member.relicFit!.mains, f.mains)
  for (const [i, piece] of equipped.pieces.entries()) {
    const old = source.pieces[i]
    assert.deepEqual(piece.spend, old.spend)
    if (piece.main === 'spd') assert.deepEqual(piece, old)
    let paid = 0
    let upgrades = 0
    for (const key of subKeys) {
      const current = piece.subs[key]!
      if (key === piece.main) assert.equal(current, 0)
      assert.ok(current >= 0 && current <= 6 * maxRoll(key) + 1e-8)
      paid += (current - old.subs[key]!) / maxRoll(key)
      upgrades += Math.max(0, current / maxRoll(key) - 1)
    }
    assert.ok(Math.abs(paid) < 1e-8)
    assert.ok(upgrades <= 5 + 1e-8)
  }
  return result
}

test('同一先手断点允许升辅助或降输出，每次只改自己的副属性，实装可导入', () => {
  const wolf = newMember('1506', '高')
  const yao = newMember('1502', '高')
  const gap = resolve(wolf).spd - resolve(yao).spd + 1e-6
  assert.ok(gap > 0)
  const faster = exchange(yao, gap)
  const slower = exchange(wolf, -gap)
  assert.ok(resolve(faster.member).spd > resolve(wolf).spd)
  assert.ok(resolve(wolf).spd > resolve(yao).spd)
  assert.ok(resolve(yao).spd > resolve(slower.member).spd)
  const cfg = defaultConfig()
  cfg.team[0] = faster.member
  assert.ok(configSchema.safeParse(cfg).success)
})

test('按速度档差跨过最小换序需求，核心暴击不再有空间时将返还分给其他有效属性', () => {
  const yao = newMember('1502', '高')
  assert.equal(exchange(yao, 0.00001).delta, 0.3)
  assert.equal(exchange(yao, 0.3).delta, 0.3)
  assert.equal(exchange(yao, -0.30001).delta, -0.6)
  const lower = exchange(yao, -3.7)
  assert.ok(resolve(lower.member).crit <= 100 + 1e-8)
  assert.ok(lower.costs.some((s) => s.key === 'crit'))
  assert.ok(lower.costs.some((s) => s.key !== 'crit'))
  const faster = exchange(newMember('1510', '高'), 7.7)
  assert.ok(faster.costs.some((s) => s.key === 'atkPct' || s.key === 'cd'))
})

test('不挪用速度鞋主属性、无预算不改，跳过手动属性和不完整的旧配置', () => {
  const yao = newMember('1502', '高')
  assert.equal(yao.relicFit!.mains[1], 'spd')
  assert.equal(orderGear(yao, -yao.spd), undefined)
  for (const delta of [0, NaN, Infinity, -Infinity, 200]) assert.equal(orderGear(yao, delta), undefined)
  assert.equal(orderGear({ ...yao, spd: yao.spd + 1 }, -1), undefined)
  assert.equal(orderGear({ ...yao, mode: 'panel' }, -1), undefined)
  assert.equal(orderGear({ ...yao, relicFit: undefined }, 1), undefined)
  assert.equal(orderGear({ ...yao, manualFields: ['atkPct'] }, 1), undefined)
  assert.equal(orderGear({ ...yao, manualFields: ['boots'] }, 1), undefined)
  assert.equal(orderGear(newMember('1502', '作弊'), -1), undefined)
})
