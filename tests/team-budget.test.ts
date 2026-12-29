import assert from 'node:assert/strict'
import test from 'node:test'
import {
  allocations,
  budgetCap,
  isPaidCone,
  outfitCost,
  outfitStars,
  paidCones,
} from '../src/engine/teamBudget'
import { lineups, type Lineup } from '../src/engine/lineups'
import { gradeStars, inviteIds, shopIds, standardIds } from '../src/engine/gradeStars'
import { goldSignatures } from '../src/engine/goldSignatures'
import { shardCones, limitedStock } from '../src/engine/coneTypes'
import { type Grade } from '../src/engine/relicTypes'

const team = (...ids: Lineup['team']): Lineup => ({
  id: ids.join('-'),
  name: '测试',
  why: '验证费用',
  team: ids,
})
const wolf = team('1506', '1502', '1511', '1503')

test('整队预算包含角色本体。邀请与兑换各免一金，固定角色按原档位保留星魂', () => {
  assert.equal(budgetCap('低'), 4)
  assert.equal(budgetCap('中'), 8)
  assert.equal(outfitCost(wolf.team, '低'), 4)
  assert.equal(outfitCost(wolf.team, '中'), 8)
  for (const id of [...inviteIds, ...shopIds]) {
    assert.equal(outfitCost([id], '低'), 1)
    assert.equal(outfitCost([id], '中'), 2)
    for (const n of [0, 1, 2]) assert.equal(outfitCost([id], '中', { ['#' + id]: String(n) }), n)
  }
  for (const id of [...standardIds, '8007', '1224'])
    for (const grade of ['低', '中'] as const) {
      assert.equal(outfitCost([id], grade), 0)
      assert.equal(outfitStars(id, grade), gradeStars(id, grade))
      assert.equal(outfitStars(id, grade, { ['#' + id]: '0' }), gradeStars(id, grade))
    }
  assert.equal(outfitCost(wolf.team, '低', { '#1506': '2', '!1506': '23057' }), 7)
  assert.equal(
    outfitCost(wolf.team, '中', { '#1506': '2', '#1502': '0', '#1503': '0', '!1506': '23057' }),
    8,
  )
  assert.equal(outfitCost(wolf.team, '中', { '#1506': '3' }), Infinity)
  assert.throws(() => outfitStars('1506', '中', { '#1506': '1.5' }))
})

test('低配只用四星档内锥，中配保留兑换，付费只给本人或高配推荐的非商店五星', () => {
  for (const id of [...limitedStock.keys(), ...shardCones, '21064', 'not-a-cone'])
    assert.equal(isPaidCone(id), false, id)
  for (const id of ['23015', '23057', '23060', '23066']) assert.ok(isPaidCone(id), id)
  for (const g of ['低', '中'] as const) {
    assert.deepEqual(new Set(paidCones('1213', g)), new Set(['23015', '23066']))
    assert.equal(outfitCost(['1213'], g, { '!1213': '23015' }), outfitCost(['1213'], g) + 1)
    assert.equal(outfitCost(['1213'], g, { '!1213': '23066' }), outfitCost(['1213'], g) + 1)
    assert.equal(outfitCost(['1213'], g, { '!1213': '24000' }), Infinity)
    assert.equal(outfitCost(['1213'], g, { '@1213': '23015' }), Infinity)
    assert.equal(outfitCost(['1213'], g, { '!1213': '23057' }), Infinity)
    assert.equal(outfitCost(['1213'], g, { '!1213': '23015', '@1213': '21019' }), Infinity)
    assert.equal(outfitCost(['1102'], g, { '!1102': '23001' }), Infinity)
  }
  assert.equal(outfitCost(['1102'], '中', { '@1102': '23001' }), 2)
  assert.equal(outfitCost(['1102'], '低', { '@1102': '23001' }), Infinity)
  assert.equal(outfitCost(['1213'], '中', { '@1213': '24000' }), 2)
  assert.equal(outfitCost(['1213'], '低', { '@1213': '21019' }), 1)
})

function critical(line: Lineup, id: string, g: Grade) {
  const choices = allocations(line, g)
  const has = (level: number, cone?: string) =>
    choices.some((o) => outfitStars(id, g, o) === level && o['!' + id] === cone)
  assert.ok(has(2), id + ' E2')
  assert.ok(has(1, goldSignatures[id]), id + ' E1S1')
  assert.ok(has(2, goldSignatures[id]), id + ' E2S1')
  if (id === '1213') assert.ok(has(2, '23066'))
}

test('饮月、银狼 LV.999、姬子·启行保留可负担的关键断点，并且为辅助留出竞争方案', () => {
  for (const id of ['1213', '1506', '1510']) {
    const cheap = team(id, '1101', '8007', '1224')
    critical(cheap, id, '低')
    const middle = team(id, '1313', '1306', '1217')
    critical(middle, id, '中')
    const plans = allocations(middle, '中')
    assert.ok(plans.length >= 6 && plans.length <= 12)
    assert.ok(plans.some((o) => o['!1313'] || o['!1306']))
    assert.ok(plans.some((o) => o['#1313'] === '2' || o['#1306'] === '2'))
  }
  // 站在辅助位的重点角色也有自己的独立预算分支。
  critical(team('1004', '1510', '1224', '8007'), '1510', '低')
  assert.deepEqual(allocations(wolf, '低'), [{}])
  assert.deepEqual(allocations(wolf, '中')[0], {})
})

test('全部预设只生成合法预算和唯一分配，不重复初始化，不改动原配或高档', () => {
  for (const l of lineups) {
    for (const grade of ['低', '中'] as const) {
      const plans = allocations(l, grade)
      assert.ok(plans.length > 0 && plans.length <= 12, l.id)
      assert.equal(allocations(l, grade), plans)
      assert.equal(new Set(plans.map((o) => JSON.stringify(o))).size, plans.length)
      for (const o of plans) {
        assert.ok(Object.keys(o).every((k) => ['!', '#'].includes(k[0]) && l.team.includes(k.slice(1))))
        assert.ok(
          outfitCost(l.team, grade, { ...l.roles, ...o }) <= budgetCap(grade)!,
          l.id + ' ' + grade + ' ' + JSON.stringify(o),
        )
      }
    }
    for (const grade of ['高', '极高', '作弊'] as const) {
      assert.equal(budgetCap(grade), undefined)
      assert.deepEqual(allocations(l, grade), [{}])
      assert.equal(outfitCost(l.team, grade), 0)
      for (const id of l.team)
        assert.equal(outfitStars(id, grade, { ['#' + id]: '0' }), gradeStars(id, grade))
    }
  }
})
