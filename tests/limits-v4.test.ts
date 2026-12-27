import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultConfig, defaultEncounter, template, configSchema, resolve } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
const one = (id: string, spd: number) => ({
  ...template(id, spd),
  cone: '',
  atk: 1000,
  cd: 0,
  crit: 0,
  err: 100,
  bonus: 0,
  start: 0,
})
function scenario(ids = ['1002', '1202', '1105', '1110']) {
  return configSchema.parse({
    ...defaultConfig(),
    enemyLevel: 80,
    enemySpd: 1,
    sp: 5,
    samples: 1,
    cycles: 1,
    strategy: 'auto',
    team: ids.map((id, i) => one(id, [100, 115, 1, 1][i])),
    encounter: { ...defaultEncounter(), hp: 1000000, weaknesses: [] },
  })
}
function testRun(c: ReturnType<typeof scenario>) {
  const t = c.team.map(resolve)
  return run(c, t, candidates(t, false)[0], 0, true)
}
test('逐属性抗性只改变对应伤害，丹恒风伤和赐福雷伤分别核算', () => {
  const cfg = scenario(),
    c = testRun(cfg).events[1]
  cfg.encounter!.elemental = { 雷: 50 }
  const e = testRun(cfg).events[1]
  assert.ok(c.extra > 0)
  assert.ok(Math.abs(c.extra / 2 - e.extra) < 1e-6)
  assert.ok(Math.abs(c.damage - c.extra - e.damage + e.extra) < 1e-6)
})
test('100% 控制抵抗仅屏蔽冻结等控制，普通击破延后仍执行', () => {
  const cfg = scenario(['1106', '1105', '1110', '1211'])
  cfg.team[1].spd = 1
  cfg.enemySpd = 100
  Object.assign(cfg.encounter!, { toughness: 20, weaknesses: ['冰'], controlRes: 100 })
  const r = testRun(cfg)
  const hit = r.events.find((e) => e.slot === 4)!
  assert.equal(hit.action, '敌方攻击')
  assert.equal(hit.av, 125)
  assert.equal(r.combat!.breakAV, 100)
})
test('切换秘技拒绝多个先手、多个领域、队外角色和重复项', () => {
  const c = scenario(['1001', '1105', '1003', '1004'])
  for (const techniques of [['1001', '1105'], ['1003', '1004'], ['1102'], ['1001', '1001']]) {
    c.encounter!.techniques = techniques
    assert.ok(!configSchema.safeParse(c).success)
  }
  c.encounter!.techniques = ['1105', '1004']
  assert.ok(configSchema.safeParse(c).success)
})
