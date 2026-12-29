import assert from 'node:assert/strict'
import test from 'node:test'
import { baseOutfits, teamOutfits, type Outfit } from '../src/engine/benchKits'
import { followsPreset, picks, rankedParty } from '../src/engine/benchWinners'
import { recommendedCone } from '../src/engine/conePlans'
import { duplicateCones, shardCones } from '../src/engine/coneTypes'
import { buildGrade, inviteIds, shopIds, standardIds } from '../src/engine/gradeStars'
import { lineupById, lineups, type Lineup } from '../src/engine/lineups'
import { character, configSchema } from '../src/engine/model'
import { teamCones } from '../src/engine/stock'
import { buildParty } from '../src/engine/teamBench'
import { allocations, budgetCap, isPaidCone, outfitCost, outfitStars } from '../src/engine/teamBudget'
import { exchangeLimited, coneGold } from '../src/engine/teamBudget'
import { displayRank, gearCode } from '../src/ui/investment'
import { recoverConfig } from '../src/ui/manualChanges'

test('惊魂夜在兑换池中仍显示实际叠影，限锥的展示与预算相互独立', () => {
  assert.equal(exchangeLimited('23017'), true)
  assert.equal(isPaidCone('23017'), false)
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((rank) => coneGold('23017', rank)),
    [0, 2, 3, 4, 5],
  )
  assert.equal(outfitCost(['1217'], '极高'), 11)
  assert.equal(outfitCost(['1217'], '高'), 2)
  assert.equal(gearCode(6, '23017', 5), '6+5')
  assert.equal(gearCode(0, '23017', 1), '0+1')
  assert.equal(displayRank('23003', 1), 0) // 常驻
  assert.equal(displayRank('24005', 5), 0) // 黑塔
  assert.equal(displayRank('21064', 5), 0)
  assert.equal(displayRank('23015', 1), 1)
})

const high = '高'
const tier = 1
const wolf = lineupById.get('wolf-aha')!
const party = (line: Lineup, roles: Outfit) => buildParty({ ...line, roles }, undefined, high)

test('高配四限定原装用满十六金，单人直升六魂须腾出四金，三至五魂不能作为候选', () => {
  assert.equal(budgetCap(high), 16)
  assert.equal(outfitCost(wolf.team, high), 16)
  const base = party(wolf, {})
  for (const m of base.team) {
    assert.equal(m.eidolon, 2)
    assert.ok(isPaidCone(m.cone))
    assert.equal(m.rank, 1)
  }
  const raise = { '#1506': '6' }
  assert.equal(outfitCost(wolf.team, high, raise), 20)
  assert.throws(() => party(wolf, raise), /预算/)
  const transfer = { ...raise, '#1502': '0', '#1503': '0' }
  assert.equal(outfitCost(wolf.team, high, transfer), 16)
  const adjusted = party(wolf, transfer)
  assert.deepEqual(
    adjusted.team.map((m) => m.eidolon ?? 0),
    [6, 0, 2, 0],
  )
  assert.deepEqual(
    adjusted.team.map((m) => m.cone),
    base.team.map((m) => m.cone),
  )
  assert.ok(adjusted.team.every((m) => buildGrade(m) === high && m.rank === 1))
  assert.deepEqual(
    adjusted.team.map((m) => m.relicFit?.grade),
    ['极高', high, high, high],
  )
  assert.ok(base.team.every((m) => m.relicFit?.grade === high))
  for (const n of ['3', '4', '5']) {
    const invalid = { ...transfer, '#1506': n }
    assert.equal(outfitCost(wolf.team, high, invalid), Infinity)
    assert.throws(() => outfitStars('1506', high, invalid))
    assert.throws(() => party(wolf, invalid))
  }
  for (const grade of ['低', '中'] as const) assert.equal(outfitCost(['1506'], grade, raise), Infinity)
})

test('相邀和兑换各免一金，常驻、四星与开拓者的本体和星魂免费，另计实际付费锥', () => {
  for (const id of [...inviteIds, ...shopIds]) {
    const fee = Number(isPaidCone(recommendedCone(id, high).cone))
    for (const n of [0, 1, 2, 6])
      assert.equal(outfitCost([id], high, { ['#' + id]: String(n) }), n + fee, id)
  }
  for (const id of [...standardIds, '8007', '1224']) {
    assert.equal(outfitStars(id, high), 6)
    assert.equal(outfitCost([id], high), Number(isPaidCone(recommendedCone(id, high).cone)), id)
    assert.equal(outfitCost([id], high, { ['#' + id]: '0' }), Infinity)
  }
  // 希儿与知更鸟的高配锥都能兑换。巡猎三月七使用希儿光锥，记忆主使用付费锥。
  const spare: Lineup = {
    id: 'fixture-spare',
    name: '兑换',
    why: '减免后直接提升核心',
    team: ['1102', '1309', '1224', '8007'],
  }
  assert.equal(outfitCost(spare.team, high), 5)
  const lift = teamOutfits(spare, high).find(
    (o) => o['#1102'] === '6' && outfitStars('1309', high, o) >= 2,
  )
  assert.ok(lift)
  assert.ok(outfitCost(spare.team, high, lift) <= 16)
  for (const m of party(spare, lift).team) {
    if (isPaidCone(m.cone) || shardCones.has(m.cone)) assert.equal(m.rank, 1)
  }
})

test('高配只可沿用付费锥或换免费备选，不额外买专光，兑换锥一叠、黑塔锥五叠', () => {
  const luna: Lineup = {
    id: 'fixture-cones',
    name: '饮月',
    why: '付费与免费锥结算',
    team: ['1213', '1306', '8007', '1224'],
  }
  // 原高配饮月穿艾莲锥，不能另买饮月专光，即使尚有预算。
  assert.equal(outfitCost(luna.team, high, { '!1213': '23015' }), Infinity)
  const roles = { '#1213': '6', '@1306': '23003', '@8007': '24005' }
  const c = party(luna, roles)
  assert.equal(outfitCost(luna.team, high, roles), 11)
  assert.deepEqual(
    c.team.map((m) => [m.cone, m.rank]),
    [
      ['23066', 1],
      ['23003', 1],
      ['24005', 5],
      ['23001', 1],
    ],
  )
  assert.deepEqual(
    teamCones(luna, tier, roles),
    c.team.map(({ id, cone, rank }) => ({ id, cone, rank })),
  )
  assert.equal(outfitCost(wolf.team, high, { '@1502': '22007', '@1511': '22007' }), Infinity)
  assert.equal(outfitCost(wolf.team, high, { '@1503': '23057' }), Infinity)
})

test('高配分金保留旧配装编号，四限定队中每人均能独立六魂，计价须与实装一致', () => {
  for (const line of lineups) {
    const plans = allocations(line, high)
    assert.deepEqual(plans[0], {})
    assert.ok(plans.length <= 8, line.id)
    assert.equal(allocations(line, high), plans)
    assert.equal(new Set(plans.map((p) => JSON.stringify(p))).size, plans.length)
    const old = baseOutfits(line, high)
    const options = teamOutfits(line, high)
    assert.deepEqual(options.slice(0, old.length), old)
    for (const plan of plans) {
      const roles = { ...line.roles, ...plan }
      const context = line.id + ' ' + JSON.stringify(roles)
      assert.ok(!Object.keys(plan).some((k) => k.startsWith('!')), context)
      const slots = teamCones(line, tier, roles)
      assert.deepEqual(duplicateCones(slots), [], context)
      let actual = 0
      for (const { id, cone, rank } of slots) {
        const stars = outfitStars(id, high, roles)
        if (character(id).rarity === 4 || id.startsWith('80') || standardIds.includes(id)) {
          assert.equal(stars, 6, context)
        } else {
          assert.ok([0, 1, 2, 6].includes(stars), context)
          actual += stars + Number(!inviteIds.includes(id) && !shopIds.includes(id))
        }
        if (isPaidCone(cone)) {
          assert.equal(cone, recommendedCone(id, high, roles[id]).cone, context)
          actual++
        }
        if (isPaidCone(cone) || shardCones.has(cone)) assert.equal(rank, 1, context)
      }
      assert.equal(outfitCost(line.team, high, roles), actual, context)
      assert.ok(actual <= 16, context)
    }
  }
  const options = teamOutfits(wolf, high)
  for (const id of wolf.team) {
    const lift = options.find((o) => o['#' + id] === '6')
    assert.ok(lift, id)
    const actual = party(wolf, lift).team
    assert.equal(actual.find((m) => m.id === id)?.cone, recommendedCone(id, high).cone)
    assert.ok(actual.some((m) => (m.eidolon ?? 0) < 2))
  }
})

test('推荐页与换关沿用同一套高配六魂方案，存档回读不把分金误判为手改', () => {
  const options = teamOutfits(wolf, high)
  const k = options.findIndex((o) => o['#1506'] === '6')
  assert.ok(k > 0)
  const selection = picks.picks[wolf.id][tier]
  const previous = selection[0]
  try {
    selection[0] = k
    const c = rankedParty(wolf, tier, 'rating-moc')
    assert.equal(c.team[0].eidolon, 6)
    assert.equal(c.team[0].relicFit?.grade, '极高')
    assert.equal(buildGrade(c.team[0]), '高')
    assert.deepEqual(c.team, party(wolf, options[k]).team)
    assert.ok(followsPreset(c, wolf, tier))
    const saved = recoverConfig(configSchema.parse(JSON.parse(JSON.stringify(c))))
    assert.ok(followsPreset(saved, wolf, tier))
    saved.team[0].eidolon = 4
    assert.equal(followsPreset(saved, wolf, tier), false)
  } finally {
    selection[0] = previous
  }
})
