import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { assertPublishedOrder, sameOutfit, teamOutfits, type Outfit } from '../src/engine/benchKits'
import {
  followsPreset,
  installIndexes,
  picks,
  rankedParty,
  validateOrderBatches,
  validateOrderPlans,
  type SeasonIndex,
} from '../src/engine/benchWinners'
import { decodeOrder, orderToken, restoreOrderGear } from '../src/engine/boardOrderGear'
import { boardOutfits } from '../src/engine/boardVariants'
import { chooseStars } from '../src/engine/gearChoices'
import { builtInLineups, lineupById, type OrderPlan } from '../src/engine/lineups'
import { configSchema, resolve } from '../src/engine/model'
import { optimisticConfig, outlook } from '../src/engine/optimistic'
import { orderGear } from '../src/engine/orderGear'
import { savedKit } from '../src/engine/relics'
import season from '../src/engine/seasonPicks.json'
import { benchModes, buildParty, prepareParty } from '../src/engine/teamBench'
import { outfitCost } from '../src/engine/teamBudget'

// 固定无调速的起始目录，避免把随包榜的调速编号误当作本测试新增方案的下标。
const bundled = season as unknown as SeasonIndex
const original: SeasonIndex = {
  ids: bundled.ids,
  discoveries: bundled.discoveries,
  defense: bundled.defense,
  targets: { 'hall-1037-upper': Array.from({ length: 4 }, () => bundled.ids.map(() => [0, null])) },
}
installIndexes(picks, original)
after(() => installIndexes(picks, bundled))
const roster = [...builtInLineups, ...(original.discoveries ?? [])]
const wolf = lineupById.get('wolf-aha')!
const tier = 1
const grade = '高'
const plan = (roles: Outfit): OrderPlan => ({ id: wolf.id, grade, roles })
const options = teamOutfits(wolf, grade)
const token = orderToken('1506', 1.2)
const invested = options.find((o) => o['#1506'] === '6')!
const upgraded = { ...invested, $order: token }

test('网页命中随包目录也要校验关卡下标，调速内容改变后重新核对', async () => {
  const line = roster.find((l) => l.id === wolf.id)!
  const group = bundled.orders!.filter((o) => o.id === line.id && o.grade === grade)
  assert.ok(group.length)
  const size = options.length + group.length
  const index = structuredClone(bundled)
  const slot = index.ids.indexOf(line.id)
  const target = Object.values(index.targets)[0][tier][slot]
  const old = target[0]
  target[0] = size
  await assert.rejects(validateOrderBatches(roster, index), /调速配装序号无效/)
  target[0] = old
  assert.equal((await validateOrderBatches(roster, index)).get(line.id + '/1'), size)
  index.orders!.find((o) => o.id === line.id && o.grade === grade)!.roles.$order = 'v1/9999/2'
  await assert.rejects(validateOrderBatches(roster, index))
})

test('榜单调速用带符号的整数速度档差往返，排除越界、非档差和未知角色', () => {
  assert.equal(orderToken('1503', 175.1 - 178.4), 'v1/1503/-11')
  assert.equal(token, 'v1/1506/4')
  for (let n = -33; n <= 33; n++) {
    if (!n) continue
    const delta = (n * 3) / 10
    assert.deepEqual(decodeOrder(orderToken('1506', delta)), { id: '1506', delta })
  }
  for (const delta of [0, 0.31, -0.05, 10, 10.2, -10.2, NaN, Infinity])
    assert.throws(() => orderToken('1506', delta))
  for (const bad of [
    '',
    'v2/1506/1',
    'v1/1506/0',
    'v1/1506/01',
    'v1/1506/+1',
    'v1/1506/-34',
    'v1/9999/1',
    'v1/1506/2.4',
    'v1/1506/-2/1',
  ])
    assert.throws(() => decodeOrder(bad))
})

test('先按分金提高个人遗器档，再交换同预算词条。改星魂、序列化和换关保留实际成本', () => {
  const plain = buildParty({ ...wolf, roles: invested })
  const expected = orderGear(plain.team[0], 1.2)!
  const prepare = prepareParty({ ...wolf, roles: upgraded }, grade)
  const changed = prepare(benchModes[0])
  assert.equal(outfitCost(wolf.team, grade, upgraded), outfitCost(wolf.team, grade, invested))
  assert.deepEqual(changed.team[0], expected.member)
  assert.deepEqual(changed.team.slice(1), plain.team.slice(1))
  assert.equal(changed.team[0].relicFit?.grade, '极高')
  assert.deepEqual(prepare(benchModes[2]).team, changed.team)
  assert.deepEqual(configSchema.parse(JSON.parse(JSON.stringify(changed))).team, changed.team)
  assert.equal(outlook(restoreOrderGear(optimisticConfig(plain), token)), undefined)
  const picked = chooseStars(changed.team[0], 2)
  assert.equal(picked.eidolon, 2)
  assert.deepEqual(savedKit(picked)!.pieces, savedKit(changed.team[0])!.pieces)
  assert.ok(Math.abs(resolve(picked).spd - resolve(plain.team[0]).spd - 1.2) < 1e-8)
  for (const { key, value } of expected.costs) {
    assert.ok(value < 0)
    assert.ok(Math.abs(picked[key] - plain.team[0][key] - value) < 1e-8)
  }
  assert.throws(() => restoreOrderGear(plain, orderToken('1204', 0.3)))
  const manual = structuredClone(plain)
  manual.team[0].relicFit!.manualMains = true
  assert.throws(() => restoreOrderGear(manual, token))
})

test('保命换装后再调速，同一角色的主属性和新副属性都能复原', () => {
  const fit = original.defense!.find((o) => o.id === 'rush-lord-fox' && o.grade === grade)!
  const line = lineupById.get(fit.id)!
  const guarded = buildParty({ ...line, roles: fit.roles })
  const roles = { ...fit.roles, $order: orderToken('1204', -3.3) }
  const move = { id: line.id, grade, roles }
  const result = buildParty({ ...line, roles })
  assert.deepEqual(result.team[0], orderGear(guarded.team[0], -3.3)!.member)
  assert.notDeepEqual(result.team[0].relicFit?.mains, buildParty(line).team[0].relicFit?.mains)
  const kits = teamOutfits(line, grade)
  assert.equal(
    validateOrderPlans(roster, { ...original, orders: [move] }).get(line.id + '/1'),
    kits.length + 1,
  )
  assert.deepEqual(teamOutfits({ ...line, orders: [move] }, grade), [...kits, roles])
})

test('动态胜出方案排在已有编号之后，旧详情独立，手动试穿与其他档位不受影响', (t) => {
  const old = picks
  t.after(() => installIndexes(old, original))
  const k = options.length
  const before = boardOutfits(wolf, tier)
  const index = {
    ...old,
    picks: {
      ...old.picks,
      [wolf.id]: old.picks[wolf.id].map((row, g) => (g === tier ? [k, ...row.slice(1)] : row)),
    },
  }
  const monthly = { ...original, orders: [plan(upgraded)] }
  installIndexes(index, monthly)
  const first = lineupById.get(wolf.id)!
  const firstKits = boardOutfits(first, tier)
  assert.notEqual(first, wolf)
  assert.deepEqual(firstKits, [...options, upgraded])
  assert.deepEqual(teamOutfits({ ...first, id: wolf.id + '~gold' }, grade), firstKits)
  assert.deepEqual(teamOutfits(first, '中'), teamOutfits(wolf, '中'))
  assert.deepEqual(teamOutfits(first, grade, {}), teamOutfits(wolf, grade, {}))
  assert.equal(sameOutfit(first.team, upgraded, invested), false)
  const party = rankedParty(first, tier, benchModes[0])
  assert.deepEqual(party.team, buildParty({ ...wolf, roles: upgraded }).team)
  assert.equal(followsPreset(party, first, tier), true)
  assertPublishedOrder(first, grade, upgraded)
  assert.throws(() => assertPublishedOrder(first, '中', upgraded))
  assert.throws(() => assertPublishedOrder(first, grade, { $order: token }))
  const replacement = { ...invested, $order: orderToken('1506', -0.9) }
  installIndexes(index, { ...monthly, orders: [plan(replacement)] })
  const latest = lineupById.get(wolf.id)!
  assert.deepEqual(boardOutfits(latest, tier)[k], replacement)
  assert.equal(boardOutfits(first, tier), firstKits)
  assert.deepEqual(firstKits[k], upgraded)
  assert.equal(boardOutfits(wolf, tier), before)
  assert.throws(() => assertPublishedOrder(latest, grade, upgraded))
  installIndexes(old, original)
  assert.equal(boardOutfits(lineupById.get(wolf.id)!, tier), before)
})

test('目录校验拒绝跨队成员、来源不存在、重复调速与超界关卡下标', () => {
  const valid = plan(upgraded)
  const check = (...orders: OrderPlan[]) => validateOrderPlans(roster, { ...original, orders })
  assert.equal(check(valid).get(wolf.id + '/1'), options.length + 1)
  assert.throws(() => check(valid, valid))
  for (const roles of [
    { ...invested },
    { ...upgraded, '#1204': '2' },
    { ...upgraded, '#1506': '5' },
    { ...upgraded, $survival: 'bad' },
    { ...upgraded, '1506': 'nonexistent' },
    { ...upgraded, $order: orderToken('1204', -1.2) },
    { ...upgraded, $order: 'v1/1506/40' },
  ])
    assert.throws(() => check(plan(roles)))
  const targets = structuredClone(original.targets)
  const slot = original.ids.indexOf(wolf.id)
  const node = Object.values(targets)[0]
  node[tier][slot][0] = options.length + 1
  assert.throws(() => validateOrderPlans(roster, { ...original, orders: [valid], targets }))
  assert.equal(validateOrderPlans(roster, original).size, 0)
})
