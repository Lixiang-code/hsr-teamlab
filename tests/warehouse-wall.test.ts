import test from 'node:test'
import assert from 'node:assert/strict'
import { Afflictions } from '../src/engine/afflictions'
import type { EnemyEffect } from '../src/engine/enemyActions'
import { Loadout } from '../src/engine/loadout'
import { MemoField } from '../src/engine/memosprite'
import { defaultConfig, defaultEncounter, resolve, template, type Config } from '../src/engine/model'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { optimize, run } from '../src/engine/rotation'
import { Survival } from '../src/engine/survival'
import { warehouse, warehouseConfig } from '../src/engine/warehouse'

function setup(wall = true) {
  const team = ['1003', '1105', '1402', '8007'].map((id) => resolve(template(id)))
  const life = new Survival(team, 1, 0)
  const events: string[] = []
  const delays: number[] = []
  const ctx = { wave: 1, res: 0, guard: false, hits: 0 }
  const state = new Afflictions(team, life, 1, 0, {
    warehouseWall: wall,
    wave: () => ctx.wave,
    note: (label) => events.push(label),
    onControl: () => ctx.hits++,
    res: () => ctx.res,
    guard: () => ctx.guard,
    delay: (_, n) => delays.push(n),
  })
  let ordinal = 0
  function hit(i: number, type: EnemyEffect['type'], value = 0) {
    state.apply(i, { type, chance: 100, turns: 1, value }, '敌人', ++ordinal, 100)
  }
  return {
    state,
    ctx,
    team,
    life,
    hit,
    delays,
    count: () => events.filter((x) => x === '999安全卫士').length,
  }
}

test('无防火墙只标记真实控制，已抵抗、免疫、护卫、普通负面和阵亡者不占资格', () => {
  const off = setup(false)
  off.hit(0, 'freeze')
  assert.ok(off.state.freeze(0))
  assert.equal(off.ctx.hits, 1)
  assert.equal(off.count(), 0)

  const { ctx, life, state, hit, count } = setup()
  life.hp[0] = 0
  hit(0, 'stun')
  ctx.res = 100
  hit(1, 'freeze')
  ctx.res = 0
  life.hooks.blockControl = () => true
  hit(1, 'imprison')
  life.hooks.blockControl = undefined
  ctx.guard = true
  hit(1, 'entangle')
  ctx.guard = false
  hit(1, 'slow', 15)
  assert.equal(ctx.hits, 0)
  assert.equal(count(), 0)
  hit(1, 'wrath')
  assert.equal(count(), 1)
  assert.equal(state.forced(1), undefined)
  assert.equal(state.slow(1), 15)
  assert.deepEqual(state.snapshot()[0], [])
})

test('首次禁锢保留推条，防火墙期间再受纠缠不延后。每人各计一回合，下一波重新获得资格', () => {
  const { ctx, state, hit, delays, count } = setup()
  state.enter(1)
  hit(0, 'imprison', 35)
  state.leave(1)
  hit(1, 'entangle')
  hit(2, 'delay', 30)
  assert.deepEqual(delays, [35, 30])
  assert.ok(!state.blocked(0) && !state.blocked(1))
  assert.equal(state.slow(0), 0)
  state.enter(0)
  state.leave(0)
  hit(0, 'freeze')
  hit(1, 'freeze')
  assert.ok(state.freeze(0))
  assert.ok(!state.freeze(1))
  assert.equal(count(), 1)
  ctx.wave++
  assert.equal(state.acceptDomination(0, 1, 7), false)
  assert.equal(count(), 2)
  assert.ok(!state.freeze(0))
  state.enter(0)
  state.leave(0)
  assert.equal(state.acceptDomination(0, 1, 8), true)
})

test('普通震荡不消耗防火墙，转为强烈震荡时才触发', () => {
  const { state, hit, count } = setup()
  hit(0, 'concussion')
  assert.equal(count(), 0)
  state.struck(0, 9)
  assert.equal(count(), 1)
  assert.ok(!state.stunned(0))
})

test('现存忆灵和角色共用一次防火墙，忆灵行动独立计时，新召唤不继承', () => {
  const { team, life, state, hit, count } = setup()
  const load = new Loadout(team, 1, 0, {
    fight: null,
    charge: () => {},
    energy: () => 0,
    regenerate: () => 100,
    skillPoint: () => {},
  })
  const field = new MemoField(
    team,
    load,
    {
      alive: (i) => life.alive(i),
      hpMax: (i) => life.max[i],
      speed: (i) => team[i].spd,
      hpRatio: (i) => life.fraction(i),
      gain: () => {},
      loss: () => {},
      heal: () => {},
      retire: () => {},
    },
    1,
    0,
  )
  life.hooks.sprites = field
  field.onControl = () => state.controlLanded()
  const m = field.spawn(2)
  field.control(2, 'wind', 100, 1, 1)
  assert.equal(count(), 0)
  field.control(2, 'freeze', 100, 1, 2)
  assert.equal(count(), 1)
  assert.ok(!m.disabled)
  assert.ok(m.buff.has('防火墙'))
  field.enter(m)
  field.leave(m)
  field.control(2, 'freeze', 100, 1, 3)
  assert.ok(m.disabled)
  hit(2, 'stun')
  assert.ok(!state.stunned(2))
  assert.ok(!field.spawn(3).buff.has('防火墙'))
})

test('实战旁路只记命中的控制，明确持有银狼才触发。重放同一配置会重新获得资格', () => {
  const c: Config = {
    ...defaultConfig(),
    strategy: 'auto',
    cycles: 2,
    enemyLevel: 80,
    team: ['1003', '1105', '1002', '1202'].map((id) => ({ ...template(id, 1), start: 0, cone: '' })),
    encounter: {
      ...defaultEncounter(),
      waves: [[{ ...enemyPreset('8003010', 80), spd: 200, rawDamage: 100 }]],
    },
  }
  const units = c.team.map(resolve)
  const play = (cfg: Config) => run(cfg, units, optimize(cfg, units), 0, true)
  const check = warehouseConfig(c, {})
  assert.deepEqual(play(check), play(c))
  assert.ok(warehouse(check)?.seen.has('wall'))
  const protectedParty = warehouseConfig(c, { wall: true })
  const v = play(protectedParty)
  assert.equal(v.timeline.flatMap((t) => t.stages).filter((t) => t.label === '999安全卫士').length, 1)
  assert.deepEqual(play(protectedParty), v)
})
