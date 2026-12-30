import assert from 'node:assert/strict'
import test from 'node:test'
import { configSchema, defaultConfig, defaultEncounter, resolve, template } from '../src/engine/model'
import { newMember } from '../src/engine/relics'
import { RoleMeter } from '../src/engine/roleMeter'
import { optimize, run } from '../src/engine/rotation'
import { val } from '../src/engine/starNotes'
import { drakePanel } from '../scripts/box-cone-trials'

// 固定中档攻盾定位，秘技开局后一战技点。队友和敌人不抢首动，首轮普攻可检验龙吟是否误触发。
function battle(cone: string, rank = 1) {
  const dan = { ...newMember('1414', '中'), cone, rank, start: 0 }
  const config = configSchema.parse({
    ...defaultConfig(),
    team: [dan, ...['1105', '1110', '1211'].map((id) => ({ ...template(id, 1), cone: '', start: 0 }))],
    sp: 1,
    cycles: 2,
    enemySpd: 1,
    strategy: 'auto',
    encounter: { ...defaultEncounter(), rawDamage: 0, hp: 1e7, techniques: ['1414'] },
  })
  const team = config.team.map(resolve)
  const meter = new RoleMeter()
  const result = run(config, team, optimize(config, team), 0, true, false, undefined, undefined, meter)
  const events = result.events.filter((event) => event.slot === 0)
  assert.equal(events[0].action, '普攻')
  const shield = events[0].frame!.shield[1]
  assert.deepEqual(drakePanel(dan), { atk: Math.round(team[0].atk), shield: Math.round(shield) })
  return { unit: team[0], shield, events, protectedHp: meter.protectedHp[0] }
}

test('腾荒佩戴饮月专锥保留三围，普攻不触发龙吟，叠影不改变战斗结果', () => {
  const { unit, events, protectedHp } = battle('23015')
  assert.equal(unit.baseAtk, unit.c.atk + 635.04)
  assert.equal(unit.baseHp, unit.c.hp + 1058.4)
  assert.equal(unit.baseDef, unit.c.def + 396.9)
  assert.equal(unit.passive, '')
  const effects = unit.effects.filter((e) => e.from === '23015')
  assert.ok(effects.length && effects.every((e) => e.disabled && !e.on))
  assert.ok(events.filter((e) => e.action === '普攻').length >= 2)
  // 这三把异命途光锥白值相同，原本各自的暴击、增攻、增伤等被动均不得生效。
  for (const cone of ['23015', '23024', '23036']) {
    const other = battle(cone, 5)
    assert.equal(other.unit.crit, unit.crit)
    assert.equal(other.protectedHp, protectedHp)
    assert.deepEqual(other.events, events)
  }
})

test('腾荒的实际开场盾计入攻击白值与施盾加成，异命途高攻锥和月卡锥的顺序随叠影变化', () => {
  const sun = battle('23015')
  const weak = battle('21053', 1)
  const full = battle('21053', 5)
  // 「自匿星芒的隐士」的两件、四件分别提高 10% 和 12%，月卡锥叠 1/5 另有 12%/24%。
  for (const [r, bonus] of [
    [sun, 22],
    [weak, 34],
    [full, 46],
  ] as const) {
    const u = r.unit
    const raw = u.atk * val(u, 'skill') + val(u, 'skill', 1)
    assert.ok(Math.abs(r.shield - raw * (1 + bonus / 100)) < 1e-7)
    assert.ok(r.protectedHp >= 3 * r.shield)
  }
  assert.ok(weak.shield < sun.shield && sun.shield < full.shield)
})
