import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  enemySchema,
  resolve,
  type EnemySpec,
} from '../src/engine/model'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { EncounterState } from '../src/engine/encounter'
import { Afflictions } from '../src/engine/afflictions'
import type { Hooks } from '../src/engine/bossField'
import { prep2 } from '../src/engine/enemyActions2'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

const wolf = () => enemyPreset('2034010', 90)
const shadow = () => enemyPreset('2035010', 90)
function field(...foes: EnemySpec[]) {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    cycles: 4,
    strategy: 'auto',
    enemyLevel: 90,
    encounter: { ...defaultEncounter(), waves: [foes] },
  })
  const team = cfg.team.map(resolve)
  const f = new EncounterState(cfg, team, 0),
    noop = () => {}
  const h: Hooks = {
    av: 0,
    point: noop,
    cleanse: noop,
    spawn: noop,
    heroBarrier: noop,
    heroBonus: noop,
    heroHit: noop,
    note: noop,
    advance: noop,
    collateral: noop,
    afflictions: new Afflictions(team, f.life, cfg.seed, 0, { res: () => 0, delay: noop }),
    bossSpawn: (id, owner) => f.summonEnemy(enemyPreset(id, 90), owner),
  }
  return { f, h, cfg, team }
}
test('两只呼雷的首召、重召与月狂延后相互独立，换阶段重置首召时钟', () => {
  const { f, h } = field({ ...wolf(), wolfTiming: { first: 12.25, interval: 25.5, delay: 7 } }, wolf())
  assert.equal(f.boss.timer, 12.25)
  f.boss.step(12.25)
  assert.match(f.boss.fire(h), /召集狼群/)
  assert.equal(f.boss.timer, 25.5)
  for (let n = 0; n < 6; n++)
    f.boss.after({ name: '碎剑为牙', kind: 'single', mult: 2, element: '雷' }, h)
  assert.equal(f.boss.timer, 32.5)
  f.boss.step(32.5)
  f.boss.fire(h)
  f.boss.step(25.5)
  f.boss.fire(h)
  f.boss.step(25.5)
  f.boss.fire(h)
  assert.equal(f.boss.timer, 16.5)
  f.boss.step(16.5)
  assert.match(f.boss.fire(h), /月狂/)
  assert.equal(f.boss.timer, 2.75)
  f.boss.step(2.75)
  f.boss.fire(h)
  f.hp = 0
  f.advancePhase(0, 116)
  assert.equal(f.boss.timer, 12.25)
})
test('飞霄插队计时按个体固定等待值推进，弱点击破取消后续安排', () => {
  const { f, h } = field({ ...shadow(), shadowTiming: { first: 6.75, interval: 17.5 } })
  f.boss.before(prep2('束身天除'), 0, h)
  assert.equal(f.boss.timer, 6.75)
  f.boss.step(6.75)
  assert.match(f.boss.fire(h), /寸飚/)
  assert.equal(f.boss.timer, 17.5)
  f.gauge.value = 0
  f.interrupt()
  assert.equal(f.boss.timer, Infinity)
  const original = field(shadow())
  original.f.boss.before(prep2('束身天除'), 0, original.h)
  assert.equal(original.f.boss.timer, 10000 / shadow().spd / 3)
})
test('只允许对应首领设置计时，首动可为零，重复间隔不能为零或负数', () => {
  const wolfTiming = { first: 0, interval: 10, delay: 0 },
    shadowTiming = { first: 0, interval: 10 }
  assert.ok(enemySchema.safeParse({ ...wolf(), wolfTiming }).success)
  assert.ok(enemySchema.safeParse({ ...shadow(), shadowTiming }).success)
  for (const spec of [
    { ...wolf(), shadowTiming },
    { ...shadow(), wolfTiming },
    { ...wolf(), wolfTiming: { ...wolfTiming, interval: 0 } },
    { ...shadow(), shadowTiming: { ...shadowTiming, interval: -2 } },
  ])
    assert.ok(!enemySchema.safeParse(spec).success)
})
test('指定首召行动值出现在真实时序，不改默认模板，批量与回放一致', () => {
  const { cfg, team } = field({ ...wolf(), wolfTiming: { first: 3.25, interval: 50, delay: 0 } })
  const plan = candidates(team, false)[0]
  const a = run(cfg, team, plan, 0, true)
  assert.deepEqual({ ...a, events: [], timeline: [] }, run(cfg, team, plan, 0, false))
  assert.equal(a.timeline.find((x) => x.owner === '首领独立行动')?.av, 3.25)
  assert.equal(field(wolf()).f.boss.timer, 100)
})
