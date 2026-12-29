import assert from 'node:assert/strict'
import test from 'node:test'
import { chars } from '../src/engine/model'
import { profiles } from '../src/engine/profiles'
import { rolePlans } from '../src/engine/relicPlans'
import { roleEligibility, roleEligibilityIds } from '../src/engine/roleEligibility'

test('职能表逐形态覆盖目录，所有实装配装分支均可识别', () => {
  assert.deepEqual([...roleEligibilityIds].sort(), chars.map((c) => c.id).sort())
  for (const { id, name } of chars) {
    for (const plan of rolePlans[id]) {
      for (const e of [0, 1, 2, 4, 6]) {
        const result = roleEligibility(id, e, plan.key, [id, '1407', '1506', '1220'])
        const label = name + ' ' + plan.key + ' ' + e
        assert.equal(result.sustain, profiles[id].role === '生存', label)
        assert.equal(result.support, !!result.supportReason, label)
        assert.equal(result.sustain, !!result.sustainReason, label)
        assert.ok(!result.supportBuild || result.support, label)
        if (profiles[id].role === '辅助' && id !== '1510') assert.equal(result.support, true, label)
      }
    }
  }
  for (const unknown of ['unknown', 'constructor', '__proto__']) {
    assert.equal(roleEligibility(unknown).support, false)
    assert.equal(roleEligibility(unknown).sustain, false)
  }
})

test('不死途与千冶均能提供团队减防，只有次数或减防专装优先视为辅助', () => {
  for (const id of ['1504', '1507']) {
    const main = roleEligibility(id)
    assert.equal(main.support, true)
    assert.match(main.supportReason!, /减防/)
    assert.equal(main.supportBuild, false)
    assert.equal(main.sustain, false)
    assert.equal(roleEligibility(id, 0, 'support').supportBuild, true)
  }
  assert.equal(roleEligibility('1004', 6).supportBuild, true)
  assert.equal(roleEligibility('1004', 6, 'damage').supportBuild, false)
  assert.equal(roleEligibility('1305', 6, 'assist').support, false)
})

test('风堇的生命体系增益与受损提速分别准入，普通纯治疗不会自动进入辅助榜', () => {
  const normal = roleEligibility('1409', 0, 'main', ['1409', '1220', '1504', '1309'])
  assert.equal(normal.sustain, true)
  assert.equal(normal.support, false)
  const life = roleEligibility('1409', 0, 'life', ['1407', '1413', '8007', '1409'])
  assert.equal(life.support, true)
  assert.equal(life.sustain, true)
  assert.match(life.supportReason!, /生命/)
  assert.equal(roleEligibility('1409', 1).support, false)
  assert.match(roleEligibility('1409', 2).supportReason!, /提速/)
  for (const id of ['1105', '1104']) {
    assert.equal(roleEligibility(id, 6).sustain, true)
    assert.equal(roleEligibility(id, 6).support, false)
  }
  for (const id of ['1407', '1404', '1107', '1221', '1205']) {
    assert.equal(roleEligibility(id, 6).sustain, false)
  }
})

test('辅助判断读取实际星魂与角色分支，低投入不能套用高星效果', () => {
  for (const [id, level] of [
    ['1203', 1],
    ['1211', 4],
    ['1208', 1],
  ] as const) {
    assert.equal(roleEligibility(id, level - 1).support, false)
    assert.equal(roleEligibility(id, level).support, true)
  }
  assert.equal(roleEligibility('1312', 1, 'freeze').support, false)
  assert.equal(roleEligibility('1312', 2, 'freeze').supportBuild, true)
  assert.equal(roleEligibility('1312', 6).support, false)
  assert.equal(roleEligibility('1001', 0, 'freeze').supportBuild, true)
  assert.equal(roleEligibility('1508', 0, 'battery-eagle', ['1015']).supportBuild, true)
  assert.equal(roleEligibility('1413', 0, 'swift', ['1407']).supportBuild, true)
  assert.equal(roleEligibility('1413', 0, 'carry', ['1407']).supportBuild, false)
})

test('持续伤害、双智识和高频追击联动应有其他受益者，奇缘和自身减益不自动算辅助', () => {
  for (const [id, role, partner] of [
    ['1103', 'ult', '1401'],
    ['1405', 'support', '1401'],
    ['1005', 'main', '1307'],
    ['1112', 'main', '1220'],
    ['1304', 'main', '1220'],
    ['1413', 'main', '1407'],
  ]) {
    assert.equal(roleEligibility(id, 0, role, [id]).support, false, id)
    assert.equal(roleEligibility(id, 0, role, [partner, id]).support, true, id)
  }
  for (const id of ['1002', '1204', '1213', '1308', '1506']) {
    assert.equal(roleEligibility(id, 6, 'main', [id, '1309', '1305', '1502'], true).support, false)
  }
})

test('翡翠、吉尔伽美什、姬子·启行、砂金·戏浪的增益不计辅助票，队友联动照常判定', () => {
  for (const id of ['1314', '1509', '1510', '1513']) {
    for (const plan of rolePlans[id]) {
      for (let e = 0; e <= 6; e++) {
        const x = roleEligibility(id, e, plan.key, [id, '1510', '1502', '1504'])
        assert.equal(x.support, false)
        assert.equal(x.supportBuild, false)
        assert.equal(x.supportReason, undefined)
      }
    }
  }
  assert.equal(roleEligibility('1103', 0, 'ult', ['1103', '1314']).support, true)
  assert.equal(roleEligibility('1405', 0, 'support', ['1405', '1510']).support, true)
  assert.equal(roleEligibility('1304', 0, 'main', ['1304', '1513']).support, true)
})
