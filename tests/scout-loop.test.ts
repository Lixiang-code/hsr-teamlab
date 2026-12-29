import assert from 'node:assert/strict'
import test from 'node:test'
import { lineupById } from '../src/engine/lineups'
import { benchGrades, buildParty } from '../src/engine/teamBench'
import {
  initialVariants,
  resources,
  scout,
  pilotSample,
  realSample,
  getTarget,
} from '../scripts/scoutSearch'
import { teamOutfits } from '../src/engine/benchKits'
import { seasonChoices } from '../src/engine/seasonTargets'
import { survivalGear } from '../src/engine/survivalGear'
import { singleCopy } from '../src/engine/coneAllocation'
import { propose } from '../scripts/scoutGroups'
import { checkSurvival } from '../scripts/scoutRescue'
import type { shot } from '../scripts/boardRound'

const line = lineupById.get('rush-voyage-double')!
const request = {
  node: 'king-48-normal',
  tier: 2,
  source: [line],
  pool: line.team,
  budget: 180,
  rescue: true,
}
const success = (sample: number) => ({
  sample,
  bestAV: 101,
  bestTurn: 0,
  score: 3,
  damage300: 200,
  intact: true,
  wipe: false,
  kills: 3,
})

test('同次搜索的未获选配装也复用普通试算，切增益或重新搜索不会误命中', () => {
  const fits = initialVariants(line, request.tier, teamOutfits(line, benchGrades[request.tier]))
  const choices = seasonChoices(getTarget(request.node), line)
  assert.ok(fits.length > 1 && choices.length > 1)
  const seen = new Set<string>()
  const simulate: typeof shot = (
    _line,
    _tier,
    roles,
    _node,
    sample,
    choice,
    optimistic,
    rescue,
    boost,
  ) => {
    assert.ok(!rescue && !boost)
    const key = JSON.stringify([roles, sample, choice, optimistic])
    assert.ok(!seen.has(key), key)
    seen.add(key)
    return success(sample)
  }
  for (const seed of [0, fits.length]) {
    seen.clear()
    const result = scout({ ...request, seed, refine: false }, simulate)
    const exact = seed === 0 ? fits.length : 1
    assert.equal(result.rescueStats.reusedPilot, exact)
    assert.equal(result.rescueStats.runs, fits.length - exact)
    assert.equal(result.stats.runs, seen.size)
    assert.equal(result.stats.optimistic, fits.length + choices.length - 1 + fits.length - exact)
    assert.equal(result.stats.real, 2)
    assert.equal(result.best.choice, choices[0])
  }
})

test('三拐一没有可让出的主属性时，只算一次零欠血引导，保留超限依据', () => {
  const carry = propose(['1407', '1313', '1306', '1512'])
  assert.equal(carry.style, 'rush')
  const seen: number[] = []
  const simulate: typeof shot = (_line, _tier, _roles, _node, sample, _choice, optimistic, rescue) => {
    assert.ok(optimistic && rescue)
    seen.push(rescue.limit)
    return {
      ...success(sample),
      survivalDebt: { peak: 100, remaining: 100, limit: rescue.limit, exceeded: true },
    }
  }
  const result = checkSurvival(
    [{ line: carry, roles: {}, ordinary: { ...success(pilotSample), intact: false } }],
    {
      target: getTarget('hall-1037-upper'),
      tier: 2,
      pilot: pilotSample,
      real: realSample,
      budget: 3,
      top: 1,
    },
    simulate,
  )
  assert.deepEqual(seen, [0])
  assert.equal(result.stats.runs, 1)
  assert.equal(result.stats.exceeded, 1)
  assert.equal(result.cases[0].decision, 'defer')
  assert.deepEqual(result.cases[0].debt, result.cases[0].guided)
  assert.deepEqual(result.survival, [])
})

test('预筛只查单件光锥，资源占用与四档整队实装一致且拒绝损坏的保命记录', () => {
  const team = propose(['1506', '1502', '1511', '1503'])
  for (const [tier, grade] of benchGrades.entries()) {
    const all = teamOutfits(team, grade)
    for (const roles of new Set([all[0], all.at(-1)!])) {
      const worn = buildParty({ ...team, roles }, undefined, grade)
        .team.map((m) => m.cone)
        .filter(singleCopy)
        .sort()
      assert.deepEqual(
        resources(team, roles, tier),
        new Set(worn).size === worn.length ? worn : undefined,
      )
    }
  }
  assert.throws(() => resources(team, { $survival: 'bad' }, 2))
})

test('领先队换装后保留原配同号控制，已登记实装保命分支无需第二次验证', () => {
  const target = getTarget('hall-1037-upper')
  const grade = benchGrades[request.tier]
  const gap = 50
  const config = buildParty(line, target.id, grade)
  const token = survivalGear(config, 0, gap).find((g) => g.gain >= gap)!.token
  const registered = {
    ...line,
    defense: [{ id: line.id, grade, roles: { $survival: token } }],
  }
  const used = new Set<string>()
  const result = scout(
    { ...request, node: target.id, source: [registered], budget: 210 },
    (_line, _tier, roles, _node, sample, choice, optimistic, rescue) => {
      const base = !Object.keys(roles).length
      const swapped = roles.$survival === token
      if (!optimistic) {
        const key = JSON.stringify([roles, sample, choice])
        assert.ok(!used.has(key), '重复实测 ' + key)
        used.add(key)
      }
      return {
        ...success(sample),
        bestAV: swapped ? 90 : base ? 100 : 120,
        intact: !base || !!rescue,
        ...(rescue
          ? {
              survivalDebt: {
                peak: gap,
                remaining: gap,
                limit: rescue.limit,
                exceeded: gap > rescue.limit,
              },
            }
          : {}),
      }
    },
  )
  assert.equal(result.survival[0].roles.$survival, token)
  assert.equal(result.survival[0].before.bestAV, 100)
  assert.equal(result.rescueStats.reusedReal, 4)
  assert.equal(result.rescueStats.real, 0)
  assert.equal(result.stats.real, used.size)
  assert.ok(result.stats.runs <= 210)
})

test('已存样本编号不同或带主属性试探及欠血时，不得复用其结果', () => {
  const target = getTarget('hall-1037-upper')
  for (const prior of [
    success(pilotSample + 1),
    { ...success(pilotSample), bossLeft: 0 },
    { ...success(pilotSample), survivalDebt: { peak: 0, remaining: 0, limit: 0, exceeded: false } },
  ]) {
    const report = checkSurvival(
      [{ line, roles: {}, ordinary: prior }],
      {
        target,
        tier: request.tier,
        budget: 3,
        pilot: pilotSample,
        real: realSample,
        top: 1,
      },
      (_l, _g, _r, _n, s) => success(s),
    )
    assert.equal(report.stats.runs, 1)
    assert.equal(report.stats.reusedPilot, 0)
    assert.equal(report.cases[0].ordinary.sample, pilotSample)
  }
})
