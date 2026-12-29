import assert from 'node:assert/strict'
import test from 'node:test'
import { builtInLineups } from '../src/engine/lineups'
import { mainStats } from '../src/engine/relicTypes'
import { benchGrades } from '../src/engine/teamBench'
import { investmentKey } from '../scripts/scoutBudget'
import { baseOutfits } from '../src/engine/benchKits'
import { seasonTargets } from '../src/engine/seasonTargets'
import { gateTeam, farBelow, mainBonuses } from '../scripts/scoutGate'
import { shot, type Shot } from '../scripts/boardRound'

const target = seasonTargets[0]
const line = builtInLineups.find((l) => l.id === 'rush-voyage-double')!
const tier = 1
// 单独测试同一投入下的鞋绳预筛，混合分金时的旁路见 scout-budget。
const options = baseOutfits(line, benchGrades[tier]).filter(
  (o, _, all) => investmentKey(line, tier, o) === investmentKey(line, tier, all[0]),
)
const miss: Shot = {
  bestAV: null,
  bestTurn: null,
  score: null,
  sample: 732000,
  damage300: 100,
  intact: false,
  wipe: false,
  kills: 0,
  bossLeft: 0.83,
}

test('鞋、绳只加同档已登记的互斥词条。原角色和原分支不变', () => {
  const before = JSON.stringify(line)
  const bonuses = mainBonuses(line, tier, options)
  assert.equal(bonuses[0].spd, mainStats.spd)
  assert.equal(bonuses[0].err, mainStats.err)
  assert.equal(bonuses[0].atkPct, 0)
  const single = mainBonuses(line, tier, options.slice(0, 1))
  assert.ok(single.every((b) => !b.spd && !b.err && !b.atkPct))
  assert.equal(JSON.stringify(line), before)
  assert.throws(
    () => shot(line, tier, options[0], target.id, 0, undefined, false, undefined, bonuses),
    /不得/,
  )
  assert.throws(
    () =>
      shot(
        line,
        tier,
        options[0],
        target.id,
        0,
        undefined,
        true,
        { carry: line.team[0], limit: 10 },
        bonuses,
      ),
    /不得/,
  )
})

test('加速失利时复查慢轴。预算不够、接近或团灭时都留给后续比较', () => {
  let calls = 0
  const simulate: typeof shot = (
    _l,
    _g,
    _roles,
    _stage,
    _sample,
    _choice,
    optimistic,
    rescue,
    boost,
  ) => {
    calls++
    assert.ok(optimistic)
    assert.equal(rescue, undefined)
    assert.ok(boost)
    return boost[0].spd ? miss : { ...miss, bestAV: 238, bestTurn: 0, bossLeft: 0 }
  }
  const p = { line, tier, target, seed: 0, simulate, kits: options }
  assert.equal(gateTeam({ ...p, remaining: 1 }).defer, false)
  const full = gateTeam({ ...p, remaining: 2 })
  assert.equal(full.defer, false)
  assert.equal(full.runs, 2)
  assert.equal(calls, 3)
  for (const row of [
    { ...miss, wipe: true },
    { ...miss, bossLeft: undefined },
    { ...miss, bossLeft: 0.25 },
  ]) {
    assert.equal(farBelow(target, row), false)
  }
  const failures = Array.from({ length: 8 }, (_, seed) =>
    gateTeam({ ...p, seed, remaining: 2, simulate: () => miss }),
  )
  assert.equal(failures.filter((x) => x.audited).length, 1)
  assert.equal(failures.filter((x) => x.defer).length, 7)
})
