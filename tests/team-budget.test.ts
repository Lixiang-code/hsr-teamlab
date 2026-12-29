import assert from 'node:assert/strict'
import test from 'node:test'
import {
  allocations,
  budgetCap,
  coneGold,
  isPaidCone,
  outfitCost,
  outfitRelicGrade,
  outfitStars,
  paidCones,
} from '../src/engine/teamBudget'
import { lineups, type Lineup } from '../src/engine/lineups'
import { recommendedCone } from '../src/engine/conePlans'
import {
  buildGrade,
  gradeStars,
  inviteIds,
  shopIds,
  standardIds,
  starGroup,
} from '../src/engine/gradeStars'
import { goldSignatures } from '../src/engine/goldSignatures'
import { shardCones, limitedStock } from '../src/engine/coneTypes'
import { presets, type Grade } from '../src/engine/relicTypes'
import { buildParty } from '../src/engine/teamBench'
import { followsPreset, picks, rankedParty } from '../src/engine/benchWinners'
import { teamOutfits } from '../src/engine/benchKits'
import { configSchema } from '../src/engine/model'
import { changeRole, newMember, savedKit } from '../src/engine/relics'
import { chooseStars, gradeBase, relicGradeBase } from '../src/engine/gearChoices'
import { recordChoice, recoverConfig, reviewSwitch } from '../src/ui/manualChanges'

const team = (...ids: Lineup['team']): Lineup => ({
  id: ids.join('-'),
  name: '测试',
  why: '验证费用',
  team: ids,
})
const wolf = team('1506', '1502', '1511', '1503')

test('低中配按本人原档星魂和付费光锥升遗器，降星不降档，两项同时满足只升一次', () => {
  const both = { '#1506': '2', '!1506': '23057' }
  for (const [base, next] of [
    ['低', '中'],
    ['中', '高'],
  ] as const) {
    assert.equal(outfitRelicGrade('1506', base), base)
    assert.equal(outfitRelicGrade('1506', base, { '#1506': '2' }), next)
    assert.equal(outfitRelicGrade('1506', base, { '!1506': '23057' }), next)
    assert.equal(outfitRelicGrade('1506', base, both), next)
    assert.equal(outfitRelicGrade('1502', base, both), base)
    assert.equal(outfitRelicGrade('1506', base, { '#1506': '0' }), base)
  }
  for (const grade of ['高', '极高', '作弊'] as const)
    assert.equal(outfitRelicGrade('1506', grade, both), grade)
  for (const id of [...inviteIds, ...shopIds]) {
    assert.equal(outfitRelicGrade(id, '低', { ['#' + id]: '1' }), '低')
    assert.equal(outfitRelicGrade(id, '低', { ['#' + id]: '2' }), '中')
    assert.equal(outfitRelicGrade(id, '中', { ['#' + id]: '2' }), '中')
  }
  assert.equal(outfitRelicGrade('1506', '中', { '#1506': '0', '!1506': '23057' }), '高')
  assert.equal(outfitRelicGrade('1102', '中', { '@1102': '23001' }), '中')
  assert.equal(outfitRelicGrade('1213', '中', { '@1213': '24000' }), '中')
  assert.equal(outfitRelicGrade('1213', '中', { '!1213': '24000' }), '中')
})

test('高配分金只提升新到六魂的成员，原生六魂和光锥不升档', () => {
  for (const id of ['1506', ...inviteIds, ...shopIds]) {
    assert.equal(outfitRelicGrade(id, '高', { ['#' + id]: '6' }), '极高')
    for (const level of ['0', '1', '2'])
      assert.equal(outfitRelicGrade(id, '高', { ['#' + id]: level }), '高')
  }
  for (const id of [...standardIds, '1224', '8007']) {
    assert.equal(outfitRelicGrade(id, '高', {}), '高')
    assert.equal(outfitRelicGrade(id, '高', { ['#' + id]: '6' }), '高')
  }
  const line = team('1102', '1309', '1224', '8007')
  const roles = { '#1102': '6', '#1309': '6' }
  const base = buildParty(line, undefined, '高').team
  const lifted = buildParty({ ...line, roles }, undefined, '高').team
  assert.deepEqual(
    lifted.map((m) => m.eidolon),
    [6, 6, 6, 6],
  )
  assert.deepEqual(
    lifted.map((m) => m.relicFit?.grade),
    ['极高', '极高', '高', '高'],
  )
  assert.deepEqual(
    lifted.map((m) => savedKit(m)?.budget),
    [presets[3], presets[3], presets[2], presets[2]],
  )
  assert.deepEqual(
    lifted.map((m) => [buildGrade(m), m.cone, m.rank]),
    base.map((m) => ['高', m.cone, m.rank]),
  )
  assert.deepEqual(lifted.slice(2), base.slice(2))
  assert.equal(chooseStars(base[0], 6).relicFit?.grade, '高')
})

test('高配分金升档后手动调回高配，存档、保留和替换均区分自动方案与手改', async () => {
  const roles = { '#1506': '6', '#1502': '0', '#1503': '0' }
  const preset = buildParty({ ...wolf, roles }, undefined, '高')
  const m = preset.team[0]
  assert.equal(m.relicFit?.grade, '极高')
  assert.deepEqual(reviewSwitch([recoverConfig(preset)], [buildParty(wolf)]).groups, [])
  const custom = recordChoice(m, relicGradeBase(m, '高'), 'relicGrade')
  const saved = recoverConfig(
    configSchema.parse({ ...preset, team: [custom, ...preset.team.slice(1)] }),
  )
  assert.deepEqual(saved.team[0].manualFields, ['relicGrade'])
  const review = reviewSwitch([saved], [preset])
  assert.deepEqual(
    review.groups.map((g) => g.changes.map((c) => c.name)),
    [['遗器档位']],
  )
  assert.equal(review.replace[0].team[0].relicFit?.grade, '极高')
  const [kept] = await review.keep(async () => {
    throw Error('档内预设无需重新求解')
  })
  const keptLead = kept.team[0]
  assert.deepEqual(
    [keptLead.eidolon, keptLead.cone, keptLead.rank, keptLead.relicFit?.grade],
    [6, m.cone, 1, '高'],
  )
  assert.equal(reviewSwitch([kept], [preset]).groups.length, 1)
  const reset = recordChoice(keptLead, relicGradeBase(keptLead, '极高'), 'relicGrade')
  assert.deepEqual(reset.manualFields, [])
  assert.deepEqual(
    reviewSwitch([{ ...kept, team: [reset, ...kept.team.slice(1)] }], [preset]).groups,
    [],
  )
})

test('四金饮月只提升本人遗器，原档光锥与星魂独立，手动改动不触发额外升档', () => {
  const line = team('1213', '1101', '8007', '1224')
  const original = buildParty(line, undefined, '低')
  const raised = buildParty({ ...line, roles: { '#1213': '2' } }, undefined, '低')
  const paid = buildParty({ ...line, roles: { '#1213': '2', '!1213': '23015' } }, undefined, '低')
  assert.deepEqual(raised.team.slice(1), original.team.slice(1))
  assert.deepEqual(paid.team.slice(1), original.team.slice(1))
  for (const [c, cone, rank] of [
    [raised, '21019', 5],
    [paid, '23015', 1],
  ] as const) {
    const m = c.team[0]
    assert.equal(buildGrade(m), '低')
    assert.equal(m.relicFit!.grade, '中')
    assert.deepEqual(savedKit(m)?.budget, presets[1])
    assert.deepEqual([m.eidolon, m.cone, m.rank], [2, cone, rank])
    assert.deepEqual(recoverConfig(configSchema.parse(c)).team[0].manualFields, [])
    assert.equal(gradeBase(m, '低').relicFit!.grade, '低')
    assert.equal(gradeBase(m, '低').buildGrade, undefined)
  }
  const changed = changeRole(raised.team[0], 'supply')
  assert.equal(buildGrade(changed), '低')
  assert.equal(changed.relicFit!.grade, '中')
  assert.ok(savedKit(changed))
  assert.equal(chooseStars(newMember('1213', '低'), 2).relicFit!.grade, '低')
})

test('中配阿哈二魂分配到替补光锥后仍按高配重算遗器', () => {
  const roles = { '#1511': '2', '#1503': '0' }
  const { team } = buildParty({ ...wolf, roles }, undefined, '中')
  assert.deepEqual(team.map(buildGrade), ['中', '中', '中', '中'])
  assert.deepEqual(
    team.map((m) => m.relicFit!.grade),
    ['中', '中', '高', '中'],
  )
  assert.deepEqual(
    team.map((m) => m.cone),
    ['21065', '22007', '21064', '24006'],
  )
  assert.deepEqual(savedKit(team[2])?.budget, presets[2])
})

test('换关能识别已保存的混合遗器档预设，手动改遗器或锁定角色后不自动切换', () => {
  const line = lineups.find((l) => l.id === 'wolf-aha')!
  const options = teamOutfits(line, '中')
  const k = options.findIndex((o) => o['#1506'] === '2' && o['!1506'] === '23057')
  assert.ok(k > 0)
  const stage = picks.picks[line.id][3]
  const old = stage[0]
  try {
    stage[0] = k
    const c = rankedParty(line, 3, 'rating-moc')
    assert.ok(followsPreset(c, line, 3))
    const loaded = recoverConfig(configSchema.parse(JSON.parse(JSON.stringify(c))))
    assert.ok(followsPreset(loaded, line, 3))
    loaded.team[0].conePinned = true
    assert.equal(followsPreset(loaded, line, 3), false)
    delete loaded.team[0].conePinned
    loaded.team[0] = relicGradeBase(loaded.team[0], '中')
    assert.equal(followsPreset(loaded, line, 3), false)
  } finally {
    stage[0] = old
  }
})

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

test('低中配只生成合法预算和唯一分配，不重复初始化，顶配和作弊不重新分金', () => {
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
    for (const grade of ['极高', '作弊'] as const) {
      assert.equal(budgetCap(grade), undefined)
      assert.deepEqual(allocations(l, grade), [{}])
      const value = l.team.reduce((sum, id) => {
        const kind = starGroup(id)
        const price = kind === '相邀或兑换限定' ? 6 : kind === '其他限定五星' ? 7 : 0
        const { cone, rank } = recommendedCone(id, grade)
        return sum + price + coneGold(cone, rank)
      }, 0)
      assert.equal(outfitCost(l.team, grade), value)
      for (const id of l.team)
        assert.equal(outfitStars(id, grade, { ['#' + id]: '0' }), gradeStars(id, grade))
    }
  }
})
