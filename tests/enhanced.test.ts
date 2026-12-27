import assert from 'node:assert/strict'
import test from 'node:test'
import { Enhanced } from '../src/engine/enhanced'

const q = '1201',
  d = '1213'
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)

test('饮月所有档位的选择均不扣点，只有最终一次普攻结算战技点和能量', () => {
  for (let tier = 0; tier <= 3; tier++) {
    const e = new Enhanced(0, 0)
    e.enter(d, false)
    const { steps, sp } = e.prepare(d, tier)
    assert.equal(sp, tier)
    assert.deepEqual(
      steps.map((step) => step.sp),
      Array(tier).fill(tier),
    )
    assert.equal(new Set(steps.map((step) => step.state)).size, tier)
    const a = e.attack(d, 'basic', sp)!
    assert.equal(a.hits.length, [2, 3, 5, 7][tier])
    assert.equal(sum(a.hits.map((h) => h.mult)), [100, 260, 380, 500][tier])
    assert.equal(a.sp, tier ? 0 : 1)
    assert.equal(a.energy, [20, 30, 35, 40][tier])
    assert.equal(a.toughness, [10, 20, 30, 40][tier])
    assert.equal(a.speedPct, 0)
  }
})

test('饮月七段主目标倍率、逐段伤害加成与虚数弱点暴伤分开核对', () => {
  const e = new Enhanced(19, 0)
  e.prepare(d, 3)
  const a = e.attack(d, 'basic', 3, true)!
  assert.deepEqual(
    a.hits.map((h) => h.mult),
    [71, 71, 71, 71, 71, 71, 74],
  )
  assert.deepEqual(
    a.hits.map((h) => h.bonus),
    [0, 10, 20, 30, 40, 50, 60],
  )
  assert.deepEqual(
    a.hits.map((h) => h.cd),
    [24, 24, 24, 36, 48, 60, 72],
  )
  assert.equal(a.atkPct, 0)
})

test('饮月强化普攻之后在本人离场前插入终结技，逐段保留满层增益', () => {
  const e = new Enhanced(12, 0)
  e.prepare(d, 3)
  e.attack(d, 'basic', 3)
  const ult = e.attack(d, 'ult', 0)!
  assert.deepEqual(
    ult.hits.map((h) => h.mult),
    [90, 90, 120],
  )
  assert.ok(ult.hits.every((h) => h.bonus === 60 && h.cd === 48))
  assert.deepEqual([ult.energy, ult.toughness, ult.sp], [5, 20, 0])
  e.leave(d)
  assert.match(e.describe(d), /逆鳞 2\/3.*亢心 0\/6.*叱咤 0\/4/)
  e.prepare(d, 0)
  const second = e.attack(d, 'basic', 0)!
  assert.equal(second.hits.length, 5)
  assert.deepEqual(second.hits[0], { mult: 76, bonus: 0, cd: 0 })
  assert.equal(second.sp, 0)
})

test('饮月回合外的终结技能叠亢心，下一次本人离场才失效；逆鳞优先抵扣', () => {
  const e = new Enhanced(1, 0)
  const out = e.attack(d, 'ult', 5)!
  assert.deepEqual(
    out.hits.map((h) => h.bonus),
    [0, 10, 20],
  )
  e.leave('1101')
  e.enter(d, false)
  const { sp } = e.prepare(d, 5, 4)
  assert.equal(sp, 5)
  const a = e.attack(d, 'basic', sp)!
  assert.deepEqual(
    a.hits.map((h) => h.bonus),
    [30, 40, 50, 60, 60, 60, 60],
  )
  assert.equal(a.sp, 4)
  assert.match(e.describe(d), /逆鳞 0\/3/)
})

test('逆鳞至多三枚，强化选择与结算之间资源减少时回退至可支付的普攻', () => {
  const e = new Enhanced(1, 0)
  e.attack(d, 'ult', 0)
  e.attack(d, 'ult', 0)
  assert.match(e.describe(d), /逆鳞 3\/3/)
  assert.equal(e.prepare(d, 0).steps.length, 3)
  assert.equal(e.attack(d, 'basic', 0)!.sp, 0)
  e.leave(d)
  e.prepare(d, 3)
  const fallback = e.attack(d, 'basic', 0)!
  assert.deepEqual([fallback.label, fallback.energy, fallback.sp], ['普攻', 20, 1])
  assert.equal(e.attack(d, 'basic', 5)!.sp, 5)
})

test('青雀仅从我方正常行动开始摸牌，队友回合凑齐后要等本人入场', () => {
  const e = new Enhanced(9, 0)
  assert.equal(e.enter('1105', false), '')
  assert.match(e.describe(q), /空手/)
  for (const id of ['1002', '1105', '1101', '1002']) {
    assert.match(e.enter(id, true), /青雀摸牌/)
    e.leave(id)
  }
  assert.match(e.describe(q), /万万万万.*已齐，待入场/)
  assert.match(e.enter(q, true), /暗杠/)
  const { sp, steps } = e.prepare(q, 3)
  assert.equal(steps.length, 0)
  const atk = e.attack(q, 'basic', sp)!
  assert.deepEqual([atk.sp, atk.atkPct, atk.speedPct, atk.energy, atk.toughness], [3, 72, 10, 20, 20])
  assert.deepEqual(atk.hits, [{ mult: 240, bonus: 0, cd: 0 }])
  assert.match(e.describe(q), /空手/)
})

test('青雀第一次战技返还一点仍要求至少有一点。零点保底普攻产点并消耗一张牌', () => {
  const e = new Enhanced(0, 0)
  e.enter(q, true)
  assert.deepEqual(e.prepare(q, 0), { sp: 0, steps: [] })
  const first = e.attack(q, 'basic', 0)!
  assert.deepEqual(
    [first.sp, first.atkPct, first.speedPct, first.toughness, first.energy],
    [1, 0, 0, 10, 20],
  )
  assert.deepEqual(first.hits, [{ mult: 100, bonus: 0, cd: 0 }])
  assert.match(e.describe(q), /空手/)
  e.leave(q)
  e.enter(q, true)
  const one = e.prepare(q, 1, 1)
  assert.deepEqual(
    one.steps.map((s) => s.sp),
    [1],
  )
  assert.match(one.steps[0].label, /返还/)
  assert.deepEqual(e.prepare(q, 1, 1), { sp: 1, steps: [] })
  e.attack(q, 'basic', 1)
  e.leave(q)
  e.enter(q, true)
  assert.equal(e.prepare(q, 1, 1).steps.length, 0)
})

test('青雀同回合六次战技有独立牌面与点数，四层后只继续摸牌，失败保底普攻', () => {
  const e = new Enhanced(0, 0)
  e.enter(q, true)
  const phase = e.prepare(q, 5)
  assert.deepEqual(
    phase.steps.map((s) => s.sp),
    [5, 4, 3, 2, 1, 0],
  )
  assert.match(phase.steps[0].state, /3\/4.*增伤 1\/4/)
  assert.match(phase.steps[5].state, /4\/4.*增伤 4\/4/)
  const b = e.attack(q, 'basic', phase.sp)!
  assert.equal(b.sp, 1)
  assert.deepEqual(b.hits, [{ mult: 100, bonus: 152, cd: 0 }])
  assert.match(e.describe(q), /钱钱钱.*3\/4/)
  e.leave(q)
  assert.match(e.describe(q), /钱钱钱.*增伤 0\/4/)
})

test('青雀终结技结算伤害后补齐四张，已有暗杠时享受攻击加成且不囤积第二手', () => {
  const e = new Enhanced(1, 0)
  const initial = e.attack(q, 'ult', 3)!
  assert.deepEqual([initial.atkPct, initial.sp, initial.energy, initial.toughness], [0, 3, 5, 20])
  assert.match(e.describe(q), /鱼鱼鱼鱼.*暗杠/)
  e.enter(q, true)
  assert.equal(e.prepare(q, 3).steps.length, 0)
  const existing = e.attack(q, 'ult', 3)!
  assert.equal(existing.atkPct, 72)
  const basic = e.attack(q, 'basic', 3)!
  assert.equal(basic.sp, 3)
  assert.match(e.describe(q), /空手/)
})

test('青雀先战技再插入终结技，可继承本次战技增伤，普攻后离场清除层数', () => {
  const e = new Enhanced(1, 0)
  e.enter(q, true)
  const phase = e.prepare(q, 5)
  assert.equal(phase.steps.length, 3)
  const ult = e.attack(q, 'ult', phase.sp)!
  assert.deepEqual(ult.hits, [{ mult: 200, bonus: 114, cd: 0 }])
  assert.equal(ult.atkPct, 72)
  assert.equal(e.attack(q, 'basic', phase.sp)!.hits[0].bonus, 114)
  e.leave(q)
  assert.equal(e.attack(q, 'ult', 3)!.hits[0].bonus, 0)
})

test('固定样本的牌序可重放。随机抽牌与饮月选择互不影响', () => {
  const make = (sample: number, other: boolean) => {
    const e = new Enhanced(742, sample)
    e.enter(q, true)
    if (other) {
      e.prepare(d, 3)
      e.attack(d, 'basic', 3)
      e.leave(d)
    }
    const plan = e.prepare(q, 4)
    return [plan, e.attack(q, 'basic', plan.sp)]
  }
  assert.deepEqual(make(5, true), make(5, false))
  assert.notDeepEqual(make(5, true), make(6, true))
  const e = new Enhanced(0, 0)
  assert.equal(e.describe('1105'), '')
  assert.deepEqual(e.prepare('1105', 3), { sp: 3, steps: [] })
  assert.equal(e.attack('1105', 'basic', 3), undefined)
})

test('覆盖不同种子、保留点数与预备手牌长度，确保点数合法且每次只结算一次攻击', () => {
  for (let sample = 0; sample < 128; sample++) {
    const e = new Enhanced(1024, sample)
    for (let round = 0; round < 6; round++) {
      for (let j = 0; j < round; j++) e.enter('1003', true)
      e.enter(q, true)
      const plan = e.prepare(q, round, round % 3)
      assert.ok(plan.sp >= round % 3 && plan.sp <= round)
      assert.ok(plan.steps.length <= round + 1)
      const atk = e.attack(q, 'basic', plan.sp)!
      assert.equal(atk.hits.length, 1)
      assert.ok(atk.hits[0].bonus <= 152)
      assert.ok(atk.sp >= 0 && atk.sp <= 5)
      e.leave(q)
    }
  }
})
