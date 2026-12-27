import assert from 'node:assert/strict'
import test from 'node:test'
import { Toughness, toughnessLoss, type BreakInput } from '../src/engine/break'
import { profiles } from '../src/engine/profiles'

const L = 3767.5533
const all = ['物理', '火', '风', '雷', '冰', '量子', '虚数']
const attacker: Record<string, string> = {
  物理: '1105',
  火: '1003',
  风: '1002',
  雷: '1202',
  冰: '1001',
  量子: '1102',
  虚数: '1004',
}
const hit = (element: string, extra: Partial<BreakInput> = {}): BreakInput => ({
  id: attacker[element],
  action: 'basic',
  element,
  slot: 0,
  breakEffect: 0,
  efficiency: 0,
  shred: 0,
  resistance: 0,
  vulnerability: 0,
  ...extra,
})
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `实算 ${actual}，预期 ${expected}`)
}

test('首批全部形态都有普攻削韧，默认队辅助技能、附伤与治疗不削韧', () => {
  for (const id of Object.keys(profiles)) assert.equal(toughnessLoss(id, 'basic'), 10, id)
  assert.equal(toughnessLoss('1002', 'skill'), 20)
  assert.equal(toughnessLoss('1002', 'ult'), 30)
  for (const id of ['1101', '1105', '1202']) {
    for (const action of ['skill', 'ult', 'follow'] as const)
      assert.equal(toughnessLoss(id, action), 0, id)
  }
  assert.equal(toughnessLoss('unknown', 'basic'), 0)
})

test('神君按段数扣韧，其余追击使用每次攻击的总削韧', () => {
  for (const id of ['1001', '1003', '1005', '1107', '1305'])
    assert.equal(toughnessLoss(id, 'follow'), 10, id)
  assert.equal(toughnessLoss('1013', 'follow'), 5)
  assert.equal(toughnessLoss('1204', 'follow'), 5)
  const enemy = new Toughness(120, all, 80, 100000)
  const follow = hit('雷', { id: '1204', action: 'follow' })
  assert.equal(enemy.apply(follow).loss, 5)
  assert.equal(enemy.apply({ ...follow, hits: 10, efficiency: 50 }).loss, 75)
  assert.equal(enemy.apply(hit('冰', { id: '1013', action: 'follow', hits: 3 })).loss, 5)
  assert.equal(enemy.value, 35)
})

test('默认队按弱点削韧，效率只增削韧、击破特攻只增伤，溢出不结转', () => {
  const e = new Toughness(50, ['风', '物理'], 80, 100000)
  assert.equal(e.apply(hit('雷')).loss, 0)
  assert.equal(e.apply(hit('物理')).loss, 10)
  assert.equal(e.apply(hit('风', { action: 'skill', breakEffect: 100, efficiency: 50 })).loss, 30)
  assert.equal(e.value, 10)
  const r = e.apply(hit('风', { action: 'ult', breakEffect: 100 }))
  assert.equal(r.loss, 10)
  assert.equal(r.broke, true)
  assert.equal(r.delay, 25)
  near(r.damage, L * 1.75 * 1.5 * 2 * 0.5 * 0.9)
  assert.equal(e.broken, true)
  assert.deepEqual(e.apply(hit('物理')), { damage: 0, delay: 0, broke: false, loss: 0 })
  assert.equal(e.effect, '风化')
  const next = e.turn()
  assert.equal(next.recovered, true)
  near(next.damage, L * 3 * 2 * 0.5)
  assert.equal(e.value, 50)
  assert.equal(e.broken, false)
  near(e.turn().damage, L * 3 * 2 * 0.5 * 0.9)
  assert.equal(e.turn().slot, -1)
})

test('七属性普通击破共用等级基值，防御抗性易伤独立核算', () => {
  for (const [index, element] of all.entries()) {
    const e = new Toughness(120, [element], 90, 1_000_000)
    const r = e.apply(
      hit(element, { efficiency: 1100, breakEffect: 20, shred: 50, resistance: 10, vulnerability: 25 }),
    )
    const coefficient = [2, 2, 1.5, 1, 1, 0.5, 0.5][index]
    near(r.damage, L * 3.5 * coefficient * 1.2 * (100 / 155) * 0.9 * 1.25 * 0.9)
    near(r.delay, [25, 25, 25, 25, 25, 49, 61][index])
  }
})

test('裂伤取精英生命比例与等级上限较小值，火和雷的后续伤害不乘韧性上限', () => {
  for (const [element, hp, amount] of [
    ['物理', 10_000, 700],
    ['物理', 1_000_000, L * 2 * 0.75],
    ['火', 10_000, L],
    ['雷', 10_000, 2 * L],
  ] as const) {
    const e = new Toughness(10, [element], 80, hp)
    e.apply(hit(element, { slot: 3, breakEffect: 50 }))
    const first = e.detonate()
    near(first.damage, amount * 1.5 * 0.5)
    assert.equal(first.slot, 3)
    assert.deepEqual(first, e.detonate())
    near(e.turn().damage, first.damage)
    near(e.turn().damage, first.damage * 0.9)
    assert.equal(e.detonate().damage, 0)
    assert.equal(e.effect, '')
  }
})

test('量子纠缠初始一层，每次攻击追加一层，最多五层，额外伤害不能引爆', () => {
  for (const count of [0, 1, 9]) {
    const e = new Toughness(10, ['量子'], 80, 1e6)
    e.apply(hit('量子', { breakEffect: 50 }))
    e.apply(hit('雷', { action: 'skill' })) // 停云的辅助战技不会命中敌方。
    for (let k = 0; k < count; k++) e.apply(hit('风', { action: 'skill', hits: 4 }))
    assert.equal(e.detonate().damage, 0)
    near(e.turn().damage, L * 0.6 * 0.75 * Math.min(5, 1 + count) * 1.5 * 0.5)
    assert.equal(e.turn().damage, 0)
  }
})

test('冻结消耗一个敌方回合且提前下次行动，禁锢仅影响破韧后第一段等待', () => {
  const ice = new Toughness(10, ['冰'], 80, 10000)
  ice.apply(hit('冰'))
  assert.equal(ice.detonate().damage, 0)
  const frozen = ice.turn()
  assert.equal(frozen.skip, true)
  assert.equal(frozen.advance, 50)
  assert.equal(frozen.recovered, false)
  assert.equal(ice.value, 0)
  near(frozen.damage, L * 0.5)
  assert.equal(ice.turn().recovered, true)
  assert.equal(ice.value, 10)

  const imaginary = new Toughness(10, ['虚数'], 80, 10000)
  const r = imaginary.apply(hit('虚数', { breakEffect: 100 }))
  assert.equal(r.delay, 85)
  near(imaginary.speedFactor, 0.9)
  assert.equal(imaginary.effect, '禁锢')
  const turn = imaginary.turn()
  assert.equal(turn.damage, 0)
  assert.equal(turn.recovered, true)
  assert.equal(turn.skip, false)
  assert.equal(imaginary.speedFactor, 1)
})

test('异属性击破持续伤害可共存且来源不混淆，重复风化最多五层', () => {
  const e = new Toughness(10, all, 80, 100000)
  e.apply(hit('火', { slot: 2 }))
  e.turn()
  e.apply(hit('雷', { slot: 1 }))
  assert.equal(e.count, 2)
  assert.equal(e.effect, '触电')
  assert.ok(e.has('灼烧'))
  const detonation = e.detonate()
  assert.deepEqual(
    detonation.ticks.map((t) => [t.effect, t.slot]),
    [
      ['灼烧', 2],
      ['触电', 1],
    ],
  )
  near(detonation.damage, L * 1.5)
  assert.deepEqual(e.turn().ticks, detonation.ticks)
  assert.equal(e.count, 1)
  e.apply(hit('风'))
  e.turn()
  e.apply(hit('风'))
  near(e.detonate().damage, L * 5 * 0.5)
})

test('雪衣终结技可跨弱点削韧，未击破的敌方回合不会自动填满韧性', () => {
  const e = new Toughness(40, ['风'], 80, 100000)
  e.apply(hit('风'))
  const partial = e.turn()
  assert.equal(partial.recovered, false)
  assert.equal(e.value, 30)
  assert.equal(e.apply(hit('量子', { id: '1214', action: 'skill' })).loss, 0)
  const r = e.apply(hit('量子', { id: '1214', action: 'ult' }))
  assert.equal(r.loss, 30)
  assert.equal(e.effect, '纠缠')
})
