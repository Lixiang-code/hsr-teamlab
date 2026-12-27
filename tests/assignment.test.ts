import assert from 'node:assert/strict'
import test from 'node:test'
import { analyze } from '../src/engine/analysis'
import { assignmentGroups, solveAssignment } from '../src/engine/assignment'
import {
  defaultConfig,
  defaultEncounter,
  identity,
  resolve,
  template,
  type Config,
} from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'

function party(ids: string[]): Config {
  return {
    ...defaultConfig(),
    sp: 5,
    team: ids.map((id, index) => ({
      ...template(id, 160 - index * 4),
      atk: index === 0 ? 9000 : 3500,
      hp: 13000,
      def: 2300,
      bonus: index === 0 ? 100 : 40,
      crit: 65,
      cd: 150,
      cone: '',
    })),
  }
}

test('分队只暴露完整的同赛期节点，常规与星启分别采用正确计分门槛', () => {
  const byId = new Map(assignmentGroups.map((group) => [group.id, group]))
  assert.equal(byId.size, assignmentGroups.length)
  const asNormal = byId.get('as-3022-4')!
  const asStarward = byId.get('as-3022-4-starward')!
  const pfNormal = byId.get('pf-2028-4')!
  const pfStarward = byId.get('pf-2028-4-starward')!
  assert.deepEqual(
    asNormal.nodes.map((node) => node.id),
    ['as-3022-4-1', 'as-3022-4-2'],
  )
  assert.deepEqual(
    asStarward.nodes.map((node) => node.id),
    ['as-3022-4-1', 'as-3022-4-2', 'as-3022-4-3'],
  )
  assert.deepEqual(asNormal.starThresholds, [4000, 5200, 6600])
  assert.deepEqual(asStarward.starThresholds, [6000, 7800, 9900])
  assert.equal(asStarward.prismaticThreshold, 10200)
  assert.deepEqual(pfNormal.starThresholds, [40000, 50000, 60000])
  assert.deepEqual(pfStarward.starThresholds, [60000, 75000, 90000])
  assert.equal(pfStarward.prismaticThreshold, 99000)
  assert.ok(!byId.has('as-3001-4-starward') && !byId.has('pf-2001-4-starward'))
})

test('跨队按角色身份而非形态查重，无合法分队及不合法节点增益直接拒绝', () => {
  const harmony = party(['8005', '1002', '1104', '1105'])
  const remembrance = party(['8007', '1003', '1217', '1301'])
  assert.throws(
    () => solveAssignment({ group: 'as-3022-4', teams: [harmony, remembrance] }),
    /角色重复/,
  )
  const march = party(['1001', '1002', '1104', '1105'])
  const huntMarch = party(['1224', '1003', '1217', '1301'])
  assert.throws(() => solveAssignment({ group: 'pf-2001-4', teams: [march, huntMarch] }), /角色重复/)
  assert.throws(
    () => solveAssignment({ group: 'as-3022-4-starward', teams: [march, remembrance] }),
    /3 至 5 支/,
  )
  assert.throws(
    () =>
      solveAssignment({ group: 'as-3022-4', teams: [march, remembrance], choices: [null, '3111096'] }),
    /该节点不支持/,
  )
  assert.throws(
    () => solveAssignment({ group: 'as-3022-4', teams: [march, remembrance], choices: [null] }),
    /每个节点/,
  )
  assert.throws(() => solveAssignment({ group: 'as-9999-4', teams: [march, remembrance] }), /没有对应/)
})

test('星启按复用矩阵选到最高合法先导总分，独立复核输入能直接重跑', () => {
  const teams = [
    party(['1014', '1412', '8007', '1208']),
    party(['1312', '1313', '8005', '1222']),
    party(['1307', '1005', '1410', '1217']),
    party(['1310', '1225', '1303', '1301']),
  ]
  teams[0].encounter = {
    ...defaultEncounter(),
    priority: 'low',
    modifiers: { enemyDef: 5, slow: 0, slowChance: 0 },
  }
  const snapshot = structuredClone(teams)
  const result = solveAssignment({
    group: 'as-3022-4-starward',
    teams,
    choices: ['3111096', '3111065', '3111093'],
    seed: 77,
  })
  assert.deepEqual(teams, snapshot)
  assert.equal(result.pilotSamples, 3)
  assert.equal(result.verificationSamples, 8)
  assert.equal(result.matrix.length, teams.length)
  assert.ok(result.matrix.every((row) => row.length === 3))
  assert.equal(result.assignment.length, 3)

  const rosters = teams.map((config) => config.team.map((m) => identity(m.id)))
  const validTotals: number[] = []
  for (let a = 0; a < teams.length; a++)
    for (let b = 0; b < teams.length; b++)
      for (let c = 0; c < teams.length; c++) {
        const party = [a, b, c].flatMap((i) => rosters[i])
        if (new Set(party).size === 12)
          validTotals.push(
            result.matrix[a][0].meanScore +
              result.matrix[b][1].meanScore +
              result.matrix[c][2].meanScore,
          )
      }
  const assigned = result.assignment.flatMap(({ teamIndex }) => rosters[teamIndex])
  assert.equal(new Set(assigned).size, 12)
  assert.equal(
    result.assignment.reduce((sum, row) => sum + row.pilotMeanScore, 0),
    Math.max(...validTotals),
  )
  assert.equal(new Set(result.assignment.map(({ config }) => config.seed)).size, 3)

  const samples = Array<number>(8).fill(0)
  result.assignment.forEach((node, j) => {
    const { config } = node
    assert.equal(config.strategy, 'auto')
    assert.equal(config.samples, 8)
    assert.equal(config.sp, 3)
    assert.equal(config.encounter?.challenge, node.nodeId)
    assert.equal(config.encounter?.priority, undefined)
    assert.equal(config.encounter?.modifiers, undefined)
    assert.equal(node.choice, ['3111096', '3111065', '3111093'][j])
    assert.equal(config.encounter?.challengeChoice, node.choice)
    assert.deepEqual(config.team, snapshot[node.teamIndex].team)
    assert.equal(node.pilotMeanScore, result.matrix[node.teamIndex][j].meanScore)

    const units = config.team.map(resolve)
    const policy = optimize(config, units)
    const verification = samples.map((_, sample) => run(config, units, policy, sample))
    assert.equal(
      node.meanScore,
      verification.reduce((sum, item) => sum + item.combat!.stageScore!, 0) / 8,
    )
    assert.equal(node.damage300, verification.reduce((sum, item) => sum + item.damage300, 0) / 8)
    verification.forEach((item, sample) => (samples[sample] += item.combat!.stageScore!))
  })
  assert.deepEqual(result.totals.samples, samples)
  assert.equal(result.totals.mean, samples.reduce((sum, score) => sum + score, 0) / 8)
  assert.ok(samples.every((score) => score >= 0 && score <= 12000))
  for (const star of result.stars)
    assert.equal(star.rate, samples.filter((score) => score >= star.threshold).length / 8)
  assert.deepEqual(result.prismatic, {
    threshold: 10200,
    rate: samples.filter((score) => score >= 10200).length / 8,
  })
})

test('虚构叙事两队选择默认增益，标准分析与正式复核均分一致', () => {
  const teams = [party(['1003', '1001', '1102', '1109']), party(['1014', '1313', '1414', '1217'])]
  teams[0].encounter = { ...defaultEncounter(), techniques: ['1003'] }
  const result = solveAssignment({ group: 'pf-2001-4', teams })
  assert.equal(result.assignment.length, 2)
  assert.ok(result.assignment.every((node) => node.choice === 'eruption'))
  assert.equal(result.prismatic, null)
  assert.ok(result.totals.samples.every((score) => score <= 80000))
  assert.ok(result.totals.mean > 0)
  const assigned = result.assignment.find((node) => node.teamIndex === 0)!
  assert.deepEqual(assigned.config.encounter?.techniques, ['1003'])
  const report = analyze({ config: assigned.config }).report
  assert.equal(report.stageScore?.mean, assigned.meanScore)
  assert.equal(report.damage300.mean, assigned.damage300)
})
