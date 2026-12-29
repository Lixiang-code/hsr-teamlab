import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve, template } from '../src/engine/model'
import { RoleMeter } from '../src/engine/roleMeter'
import { Survival } from '../src/engine/survival'

function unit(id: string, eidolon = 0) {
  return resolve({ ...template(id), eidolon, cone: '', hp: 4000, def: 1000 })
}

test('保护量只计实际恢复的队友生命，排除满血治疗、自疗与窗口外治疗', () => {
  const s = new Survival([unit('1504'), unit('1409')], 23, 0)
  const meter = new RoleMeter()
  s.roleMeter = meter
  s.hp[0] -= 120
  s.hp[1] -= 300
  s.heal(1, 0, 1000, 'talent')
  s.heal(1, 0, 1000, 'talent')
  s.heal(1, 1, 1000, 'talent')
  assert.deepEqual(meter.protectedHp, [0, 120, 0, 0])
  s.roleMeter = undefined
  s.hp[0] -= 100
  s.heal(1, 0, 1000, 'talent')
  assert.equal(s.healed, 520)
  assert.equal(meter.protectedHp[1], 120)
})

test('盾丹与砂金并存时只计最大盾净增量，排除同量刷新、给自己套盾和关卡公盾', () => {
  const s = new Survival([unit('1414'), unit('1304'), unit('1002')], 23, 0)
  const meter = new RoleMeter()
  s.roleMeter = meter
  s.collectiveShield = 900
  s.drake(0, 0, 300, 300)
  s.drake(0, 2, 200, 300)
  s.drake(0, 2, 200, 300)
  s.drake(0, 2, 200, 300)
  s.fortify(1, 2, 250, 500)
  s.fortify(1, 2, 250, 500)
  assert.deepEqual(meter.protectedHp, [300, 200, 0, 0])
  s.shieldedLoss(2, 1000, () => {})
  assert.equal(s.shield[2], 400)
  s.fortify(1, 2, 250, 500)
  assert.deepEqual(meter.protectedHp, [300, 300, 0, 0])
})

test('符玄群攻中只计替队友分摊的实际扣血，开启观察不改变受击结果', () => {
  const team = [unit('1208'), unit('1002'), unit('1003'), unit('1504')]
  const hit = (meter?: RoleMeter) => {
    const s = new Survival(team, 23, 0)
    s.roleMeter = meter
    s.cast(0, 'skill', 0)
    return s.strikeBatch(0, { kind: 'aoe', raw: 1000, hits: [1, 2, 1] }, 80)
  }
  const meter = new RoleMeter()
  const result = hit(meter)
  assert.deepEqual(result, hit())
  const shared = result.hits.reduce((n, h) => n + (h.shared?.damage ?? 0), 0)
  assert.ok(shared > 0 && shared < result.damage)
  assert.deepEqual(meter.protectedHp, [shared, 0, 0, 0])
})

test('藿藿二魂救人按实际回复计入一次', () => {
  const s = new Survival([unit('1002'), unit('1217', 2)], 23, 0)
  const meter = new RoleMeter()
  s.roleMeter = meter
  s.open()
  s.shieldedLoss(0, 5000, () => {})
  assert.equal(s.hp[0], 2000)
  assert.deepEqual(meter.protectedHp, [0, 2000, 0, 0])
})
