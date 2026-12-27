import test from 'node:test'
import assert from 'node:assert/strict'
import { template, resolve } from '../src/engine/model'
import { Survival } from '../src/engine/survival'

function squad(id: string) {
  const s = new Survival(
    [id, '1002', '1107', '1009'].map((k) => resolve({ ...template(k), hp: 4000 })),
    1,
    0,
  )
  s.open()
  return s
}
test('生存预约只占一个判断位。全员健康不预约治疗，半血预约，受控、死亡或无法选中时不预约', () => {
  for (const id of ['1105', '1110', '1203', '1211', '1217']) {
    const s = squad(id)
    assert.equal(s.autoReserve(0), false)
    s.hp[1] = 2000
    assert.equal(s.autoReserve(0), true)
    s.hooks.selectable = (i) => i !== 1
    assert.equal(s.autoReserve(0), false)
    s.hooks.selectable = () => true
    s.hooks.canAct = () => false
    assert.equal(s.autoReserve(0), false)
    s.hp[0] = 0
    assert.equal(s.autoReserve(0), false)
  }
})
test('强化藿藿在禳命充足、全员满血时的 2 点与 3 点边界，智能模式不吃自动门槛', () => {
  const s = squad('1217')
  s.hooks.skillPoints = () => 2
  assert.equal(s.skillTarget(0, false), -1)
  s.hooks.skillPoints = () => 3
  assert.equal(s.skillTarget(0, false), 0)
  assert.equal(s.autoReserve(0), false)
  assert.equal(s.skillTarget(0, true), -1)
  s.hp[2] = 1500
  s.hooks.skillPoints = () => 1
  assert.equal(s.skillTarget(0, false), 2)
})
test('三月七可为锁定中的满血队友上盾。解除锁定或已有盾时恢复常规判断', () => {
  const s = squad('1001')
  assert.equal(s.skillTarget(0, false), -1)
  s.hooks.locked = (i) => i === 2
  assert.equal(s.skillTarget(0, false), 2)
  assert.ok(s.autoReserve(0))
  s.cast(0, 'skill', 2)
  assert.equal(s.skillTarget(0, false), -1)
  assert.equal(s.autoReserve(0), false)
  s.hooks.locked = () => false
  s.hp[1] = 2100
  assert.equal(s.skillTarget(0, false), 1)
})
test('杰帕德零魂缺盾时战技回能，全队有盾时不强用。符玄按穷观阵剩余回合预约点数', () => {
  const s = squad('1104')
  assert.equal(s.skillTarget(0, false), 0)
  s.cast(0, 'ult', 0)
  assert.equal(s.skillTarget(0, false), -1)
  const f = squad('1208')
  assert.equal(f.autoReserve(0), true)
  f.cast(0, 'skill', 0)
  assert.equal(f.autoReserve(0), false)
})
