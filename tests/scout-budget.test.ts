import test from 'node:test'
import assert from 'node:assert/strict'
import { Groups, propose, rosterKey } from '../scripts/scoutGroups'
import { discoveryPool } from '../scripts/discoveryPool'
import { checkInvestment, investmentKey, investmentPilots } from '../scripts/scoutBudget'
import { initialVariants, scout } from '../scripts/scoutSearch'
import { gateTeam, mainBonuses } from '../scripts/scoutGate'
import { addDefense } from '../scripts/boardDefense'
import { checkSurvival } from '../scripts/scoutRescue'
import { verifyDiscovery } from '../scripts/discoveryVerify'
import type { shot } from '../scripts/boardRound'
import { teamOutfits, sameOutfit, type Outfit } from '../src/engine/benchKits'
import { budgetCap, outfitCost, outfitStars } from '../src/engine/teamBudget'
import { benchGrades, benchSamples, buildParty } from '../src/engine/teamBench'
import { seasonTargets } from '../src/engine/seasonTargets'
import { survivalGear } from '../src/engine/survivalGear'

const target = seasonTargets.find((t) => t.id === 'hall-1037-upper')!
const lead = '1510'
const line = propose([lead, '1004', '1224', '8007'])
const signature = '23060'
const full = (o: Outfit, tier: number) =>
  outfitStars(lead, benchGrades[tier], o) === 2 && o['!' + lead] === signature

test('四限定旧队作为起点，第二组可换入三位能腾出预算的队友', () => {
  const start = propose(['1510', '1313', '1512', '1415'])
  const history = {
    id: target.id,
    version: 'fixture',
    samples: benchSamples,
    runs: 0,
    rows: benchGrades.map(() => []),
  }
  const { pool, required } = discoveryPool({
    lines: [start],
    history,
    target,
    tier: 0,
    cycle: 0,
    seen: [],
  })
  assert.deepEqual(pool.slice(0, 4), start.team)
  assert.ok(pool.includes('1224'))
  const groups = new Groups(pool, required, [start], 0, 0, 'directed')
  assert.deepEqual(groups.next([])?.seed, start.team)
  const next = groups.next([start.team])!
  assert.equal(rosterKey(next.seed), rosterKey(next.teams[0]))
  const possible = teamOutfits(propose(next.seed), '低').find((o) => full(o, 0))
  assert.ok(possible)
  assert.equal(outfitCost(next.seed, '低', possible), 4)
})

test('四金与八金按整队试装，均摊落后也能发现二魂专光与鞋绳联动', () => {
  for (const tier of [0, 3]) {
    const grade = benchGrades[tier]
    const options = teamOutfits(line, grade)
    const pilots = initialVariants(line, tier, options)
    assert.equal(pilots[0], options[0])
    assert.ok(pilots.some((o) => full(o, tier)))
    assert.ok(pilots.some((o) => full(o, tier) && o[lead]))
    assert.ok(new Set(pilots.map((o) => investmentKey(line, tier, o))).size >= 3)
    assert.ok(pilots.every((o) => outfitCost(line.team, grade, o) <= budgetCap(grade)!))
    const fallback = gateTeam({
      line,
      tier,
      target,
      seed: 0,
      remaining: 50,
      simulate: () => {
        throw Error('禁止只试均摊')
      },
    })
    assert.equal(fallback.defer, false)
    assert.equal(fallback.runs, 0)
    const role = pilots.find((o) => full(o, tier) && o[lead])![lead]
    const simulate: typeof shot = (l, t, o, _node, sample, _choice, _optimistic, _rescue, boost) => {
      assert.equal(boost, undefined)
      const pass = full(o, t) && o[lead] === role
      return {
        sample,
        score: null,
        bestAV: pass ? 180 : null,
        bestTurn: pass ? 0 : null,
        damage300: 1000,
        intact: pass,
        wipe: false,
        kills: 0,
      }
    }
    const result = scout(
      { node: target.id, tier, budget: 120, pool: line.team, source: [], gate: true },
      simulate,
    )
    assert.ok(result.stats.runs <= 120)
    assert.ok(result.stats.investments >= 3)
    assert.ok(full(result.best.roles, tier))
    const history = {
      id: target.id,
      version: 'fixture',
      samples: benchSamples,
      runs: 0,
      rows: benchGrades.map(() => []),
    }
    const replay = verifyDiscovery({ line, tier, target, history, suggestion: result.best }, simulate)
    assert.ok(full(replay.row.roles, tier))
    assert.equal(replay.row.clear, benchSamples)
    assert.equal(replay.row.roles[lead], role)
    const team = buildParty({ ...line, roles: replay.row.roles }, target.id, grade).team
    assert.equal(team[0].relicFit?.grade, tier === 0 ? '中' : '高')
  }
})

test('预筛和实装均按队员实际遗器档取主属性，双智识那刻夏升档后不再额外试攻击绳', () => {
  const dual = propose(['1401', '1405', '1224', '8007'])
  const upgrades: Outfit[] = [{ '#1405': '2' }, { '!1405': '23041' }]
  for (const upgrade of upgrades) {
    const active = { ...upgrade, '1405': 'support' }
    const team = buildParty({ ...dual, roles: active }, target.id, '中').team
    assert.deepEqual(
      team.map((m) => m.relicFit?.grade),
      ['中', '高', '中', '中'],
    )
    assert.equal(team[1].relicFit?.mains[3], 'atkPct')
    assert.deepEqual(mainBonuses(dual, 3, [active, upgrade])[1], { atkPct: 0, spd: 0, err: 0 })
  }
  const ordinary = { '1405': 'support' }
  assert.ok(mainBonuses(dual, 3, [ordinary, {}])[1].atkPct > 0)
  const cheap = { ...ordinary, '#1405': '2' }
  assert.equal(buildParty({ ...dual, roles: cheap }, target.id, '低').team[1].relicFit?.grade, '中')
  assert.ok(mainBonuses(dual, 0, [cheap, { '#1405': '2' }])[1].atkPct > 0)
})

test('不合法或超预算的方案在预筛和复测前拒绝，顶配不生成额外投资', () => {
  const expensive = propose(['1506', '1502', '1511', '1503'])
  assert.throws(() => checkInvestment(expensive, 0, { '#1506': '1' }), /预算/)
  assert.throws(() => checkInvestment(expensive, 3, { '#1506': '3' }), /预算/)
  assert.throws(() => checkInvestment(line, 0, { '!1006': '23060' }), /无效/)
  assert.throws(() => checkInvestment(expensive, 1, { '#1506': '6' }), /预算/)
  for (const n of ['3', '4', '5']) assert.throws(() => checkInvestment(line, 1, { '#1510': n }), /预算/)
  const options = teamOutfits(line, '极高')
  assert.ok(options.every((o) => !Object.keys(o).some((k) => /^([#!])/.test(k))))
  assert.throws(() => checkInvestment(line, 2, { '#1510': '2' }), /无效/)
})

test('高配探路先覆盖独立六魂，再考虑配装。默认专光、换免费锥按实际付费区分', () => {
  const team = propose(['1506', '1502', '1511', '1503'])
  const options = teamOutfits(team, '高')
  const pilots = investmentPilots(team, 1, options)
  assert.equal(pilots[0], options[0])
  assert.ok(pilots.length <= 6)
  for (const id of team.team)
    assert.ok(
      pilots.some((o) => o['#' + id] === '6'),
      id,
    )
  assert.equal(new Set(pilots.map((o) => investmentKey(team, 1, o))).size, pilots.length)
  assert.notEqual(investmentKey(team, 1, {}), investmentKey(team, 1, { '@1502': '21064' }))
  assert.ok(pilots.every((o) => outfitCost(team.team, '高', o) <= 16))
  const gate = gateTeam({
    line: team,
    tier: 1,
    target,
    seed: 0,
    remaining: 50,
    simulate: () => {
      throw Error('高配均摊不能代表六魂方案')
    },
  })
  assert.equal(gate.runs, 0)
  assert.equal(gate.defer, false)
})

test('高配新队可凭省下的金直升六魂，复核与正式记录保持同一套投入', () => {
  const simulate: typeof shot = (_l, tier, roles, _node, sample) => {
    assert.equal(tier, 1)
    assert.ok(outfitCost(line.team, '高', roles) <= 16)
    const pass = roles['#' + lead] === '6'
    return {
      sample,
      score: null,
      bestAV: pass ? 121 : null,
      bestTurn: pass ? 0 : null,
      damage300: pass ? 3000 : 100,
      intact: pass,
      wipe: false,
      kills: 0,
    }
  }
  const result = scout(
    { node: target.id, tier: 1, budget: 80, pool: line.team, source: [], gate: true },
    simulate,
  )
  assert.ok(result.stats.runs <= 80)
  assert.equal(result.best.roles['#' + lead], '6')
  const history = {
    id: target.id,
    version: 'fixture',
    samples: benchSamples,
    runs: 0,
    rows: benchGrades.map(() => []),
  }
  const { row } = verifyDiscovery({ line, tier: 1, target, history, suggestion: result.best }, simulate)
  assert.equal(row.roles['#' + lead], '6')
  assert.equal(row.clear, benchSamples)
  assert.equal(buildParty({ ...line, roles: row.roles }, target.id, '高').team[0].eidolon, 6)
})

test('旧保命编号不变，新防御分支追加到投资方案之后，星魂与一叠专光全程保留', () => {
  const tier = 0,
    grade = benchGrades[tier]
  assert.equal(line.style, 'rush')
  const original = teamOutfits(line, grade)
  const oldToken = survivalGear(buildParty(line, target.id, grade), 0, 50)[0].token
  const oldFit = { ...original[0], $survival: oldToken }
  const prior = { ...line, defense: [{ id: line.id, grade, roles: oldFit }] }
  const before = teamOutfits(prior, grade)
  assert.ok(before.indexOf(oldFit) >= 0)
  assert.equal(
    before.indexOf(oldFit),
    original.findIndex((o) => Object.keys(o).some((k) => /^[#!]/.test(k))),
  )
  const roles = before.find((o) => full(o, tier) && !o[lead])!
  assert.ok(roles)
  const result = checkSurvival(
    [{ line: prior, roles }],
    { target, tier, budget: 7, pilot: 730000, real: 731000, top: 1 },
    (l, g, o, node, sample, choice, optimistic, survival) => {
      assert.ok(full(o, g))
      const pass = optimistic ? (survival?.limit ?? 0) > 50 : !!o.$survival
      return {
        sample,
        score: null,
        bestTurn: pass ? 0 : null,
        bestAV: pass ? 160 : null,
        damage300: 1000,
        intact: pass,
        wipe: !pass,
        kills: 0,
        ...(survival
          ? { survivalDebt: { peak: 50, remaining: 50, limit: survival.limit, exceeded: !pass } }
          : {}),
      }
    },
  )
  const role = result.survival[0].roles
  assert.equal(JSON.parse(role.$survival).grade, '中')
  assert.throws(() => addDefense(prior, tier, { ...role, $survival: oldToken }), /生存配装/)
  const added = addDefense(prior, tier, role)!
  assert.ok(added.item.afterBudget)
  const after = teamOutfits(added.next, grade)
  assert.deepEqual(after.slice(0, -1), before)
  assert.ok(sameOutfit(line.team, after.at(-1)!, role))
  const hero = buildParty({ ...line, roles: role }, target.id, grade).team[0]
  assert.deepEqual([hero.eidolon, hero.cone, hero.rank], [2, signature, 1])
  assert.equal(hero.relicFit?.grade, '中')
})
