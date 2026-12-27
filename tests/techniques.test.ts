import assert from 'node:assert/strict'
import test from 'node:test'
import { chars, resolve, template } from '../src/engine/model'
import { Survival } from '../src/engine/survival'
import { openingPlans, techniques } from '../src/engine/techniques'

const u = (id: string) =>
  resolve({ ...template(id), cone: '', err: 100, hp: 4000, def: 1000, atk: 1000, start: 0 })
function advance(s: Survival, i: number) {
  const n = s.start(i)
  s.end(i)
  return n
}
function near(v: number, expected: number) {
  assert.ok(Math.abs(v - expected) < 1e-7, '实际 ' + v + '，期望 ' + expected)
}
function setup(...ids: string[]) {
  const s = new Survival(ids.map(u), 42, 0)
  const energy: number[][] = []
  s.hooks = { charge: (i, n, scaled) => energy.push([i, n, +scaled]) }
  s.open()
  return { s, energy }
}

test('全 96 个形态都能单独建立开场计划，摘要、类别和效果均不为空', () => {
  assert.equal(chars.length, 96)
  assert.deepEqual(Object.keys(techniques).sort(), chars.map((x) => x.id).sort())
  for (const c of chars) {
    const [p] = openingPlans([u(c.id)], [c.id])
    assert.equal(p.id, c.id)
    assert.equal(p.slot, 0)
    assert.equal(p.kind, techniques[c.id].kind)
    assert.ok(techniques[c.id].summary.trim().length > 0)
    assert.ok(p.buff || p.debuff || p.energy || p.special || p.attack, c.name)
    if (p.attack)
      assert.ok(p.attack.hits >= 1 && p.attack.atk >= 0 && p.attack.hp >= 0 && p.attack.toughness >= 0)
  }
})

test('队内成员、领域、指定先攻、重复选择均检查，空配置无效果', () => {
  const team = ['1003', '1004', '1213', '1006'].map(u)
  assert.deepEqual(openingPlans(team, []), [])
  for (const active of [['1003', '1004'], ['1006', '1213'], ['1003', '1003'], ['1105'], ['toString']])
    assert.throws(() => openingPlans(team, active))
  assert.deepEqual(
    Object.keys(techniques)
      .filter((k) => techniques[k].kind === 'field')
      .sort(),
    [
      '1003',
      '1004',
      '1212',
      '1218',
      '1305',
      '1309',
      '1312',
      '1321',
      '1410',
      '1415',
      '1509',
      '1511',
      '8007',
    ],
  )
  for (const id of ['1102', '1207', '1213']) assert.equal(techniques[id].kind, 'attack')
})

test('开场顺序与原槽位分离，计划实例不修改共享倍率', () => {
  const ids = ['1303', '1006', '1003', '1101']
  const team = ids.map(u)
  const p = openingPlans(team, ids)
  assert.deepEqual(
    p.map((x) => x.slot),
    [3, 2, 1, 0],
  )
  assert.deepEqual(
    p.map((x) => x.id),
    ['1101', '1003', '1006', '1303'],
  )
  assert.deepEqual(p[0].buff, { team: true, atkPct: 15, turns: 2 })
  assert.equal(p[2].attack?.ignoreWeakness, true)
  p[2].attack!.atk = 5
  assert.equal(openingPlans(team, ids)[2].attack?.atk, 80)
})

test('攻击总量与持续效果分离，银枝保留战前干扰，饮月只计算一次先攻削韧', () => {
  const team = ['1302', '1213', '1217', '1108'].map(u)
  const p = openingPlans(
    team,
    team.map((x) => x.id),
  )
  assert.equal(p.filter((x) => x.attack).length, 2)
  const il = p.find((x) => x.id === '1213')!
  assert.deepEqual(il.attack, { atk: 120, hp: 0, hits: 1, toughness: 10 })
  assert.equal(p.find((x) => x.id === '1302')!.energy, 15)
  assert.deepEqual(p.find((x) => x.id === '1108')!.debuff, {
    name: '延后',
    value: 25,
    turns: 0,
    chance: 100,
    fixed: true,
  })
  const [guinaifen] = openingPlans([u('1210')], ['1210'])
  assert.equal(guinaifen.attack!.hits, 4)
  near(guinaifen.attack!.atk / guinaifen.attack!.hits, 50)
  assert.equal(guinaifen.debuff!.value, 7)
})

test('杰帕德的开场盾持续各自两个回合，火主个人盾在首回合开端触发回能，不叠盾', () => {
  const { s, energy } = setup('1104', '8003', '1002')
  s.technique(0)
  s.technique(1)
  assert.deepEqual(s.shield, [390, 684, 390])
  assert.equal(energy.length, 0)
  s.start(1)
  assert.deepEqual(energy, [[1, 5, 1]])
  s.end(1)
  near(s.shield[1], 390)
  advance(s, 1)
  near(s.shield[1], 0)
  near(s.shield[0], 390)
  near(s.shield[2], 390)
})

test('符玄开场两回合阵不额外回能，存续时首次真正施放战技才获得续阵回能', () => {
  const { s, energy } = setup('1208', '1105')
  s.technique(0)
  s.technique(0)
  assert.equal(energy.length, 0)
  assert.deepEqual(s.max, [4240, 4240])
  advance(s, 0)
  assert.equal(s.skillTarget(0, false), 0)
  s.start(0)
  s.cast(0, 'skill', 0)
  s.end(0)
  assert.deepEqual(energy, [[0, 20, 1]])
  assert.deepEqual(s.max, [4240, 4240])
  advance(s, 0)
  advance(s, 0)
  assert.ok(s.matrixActive)
  advance(s, 0)
  assert.equal(s.matrixActive, false)
})

test('克拉拉秘技提高受击权重但不提供终结技的额外减伤，两个本人回合后结束', () => {
  const { s } = setup('1107', '1105')
  const rate = () =>
    Array.from({ length: 15000 }, (_, n) => s.strike(n, 0, 80).target).filter((x) => x === 0).length /
    15000
  s.technique(0)
  assert.ok(Math.abs(rate() - 750 / 850) < 0.02)
  const ordinal = Array.from({ length: 100 }, (_, k) => k).find((k) => s.strike(k, 0, 80).target === 0)!
  near(s.strike(ordinal, 1000, 80).damage, 450)
  advance(s, 0)
  advance(s, 0)
  assert.ok(Math.abs(rate() - 125 / 225) < 0.02)
})

test('玲可开场持续治疗按秘技两次口径，白露开场生息只在受击后恢复', () => {
  const lynx = setup('1110', '1002').s
  lynx.technique(0)
  lynx.hp[1] = 1000
  near(advance(lynx, 1), 240)
  near(advance(lynx, 1), 240)
  near(advance(lynx, 1), 0)
  const { s } = setup('1211')
  s.technique(0)
  near(s.healed, 0)
  near(s.strike(0, 1000, 80).damage, 450)
  near(s.healed, 360)
  near(s.hp[0], 3910)
})

test('罗刹开场结界由攻击触发，离开第二个本人回合后失效', () => {
  const { s, energy } = setup('1203', '1002')
  s.technique(0)
  s.hp.fill(2200)
  const strike = () => {
    s.before(1, 'basic')
    s.after(1, 'basic', true)
  }
  strike()
  near(s.hp[0], 2363)
  near(s.hp[1], 2620)
  advance(s, 0)
  strike()
  near(s.hp[1], 3040)
  advance(s, 0)
  strike()
  near(s.hp[1], 3040)
  assert.equal(energy.length, 0)
})

test('毁灭开拓者战前回复按生命上限计算且不记入战斗治疗', () => {
  const { s } = setup('8001', '1002')
  s.hp[1] = 3000
  s.technique(0)
  s.technique(0)
  assert.deepEqual(s.hp, [4000, 3600])
  near(s.healed, 0)
})
