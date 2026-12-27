import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultConfig, defaultEncounter, configSchema, resolve, template } from '../src/engine/model'
import { EncounterState } from '../src/engine/encounter'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { BossBrain } from '../src/engine/bossActions'
import { Toughness } from '../src/engine/break'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function make() {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    team: ['1009', '1103', '1004', '1105'].map((id, i) => ({
      ...template(id, 142 - i),
      hp: 20000,
      def: 5000,
      cone: '',
      start: 0,
      err: 100,
    })),
    strategy: 'auto',
    enemyLevel: 82,
    cycles: 5,
    encounter: {
      ...defaultEncounter(),
      waves: [[{ ...enemyPreset('3025010', 82), hp: 800000, spd: 60 }]],
    },
  })
  const team = cfg.team.map(resolve)
  return { cfg, team, f: new EncounterState(cfg, team, 0) }
}
function hit(g: Toughness, n: number) {
  return g.apply({
    id: '1009',
    slot: 0,
    action: 'skill',
    element: '火',
    baseLoss: n,
    breakEffect: 0,
    efficiency: 0,
    shred: 0,
    resistance: 0,
    vulnerability: 0,
  })
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, a + ' / ' + b)
test('前两阶段分三层，破中间层给盾并结算伤害，最后一层才附带灼烧与延后', () => {
  const { f } = make()
  const unit = f.target.rawDamage * 4
  near(unit, 2497.450284)
  assert.equal(f.gauge.max, 240)
  assert.equal(f.gauge.layerSize, 80)
  const ref = hit(new Toughness(80, ['火'], 82, 800000), 80)
  hit(f.gauge, 77)
  assert.equal(f.life.collectiveShield, 0)
  const first = hit(f.gauge, 5)
  assert.ok(first.partial && !first.broke)
  near(first.damage, ref.damage)
  assert.equal(first.delay, 0)
  assert.equal(f.gauge.count, 0)
  near(f.life.collectiveShield, unit)
  assert.equal(f.gauge.value, 158)
  const last = hit(f.gauge, 180)
  near(last.damage, 2 * ref.damage)
  assert.equal(last.delay, 100)
  assert.ok(last.broke && f.gauge.has('灼烧'))
  near(f.life.collectiveShield, unit * 3)
  f.hp = 0
  f.advancePhase(0, 90)
  assert.equal(f.gauge.max, 240)
  near(f.life.collectiveShield, unit * 3)
  hit(f.gauge, 240)
  near(f.life.collectiveShield, unit * 6)
  f.hp = 0
  f.advancePhase(0, 170)
  assert.equal(f.gauge.max, 432)
  assert.equal(f.gauge.layerSize, 48)
  for (const k of ['火', '量子', '冰', '雷', '风', '物理', '虚数']) assert.ok(f.gauge.weak(k))
  hit(f.gauge, 432)
  near(f.life.collectiveShield, unit * 15)
})
test('全体护盾只消耗一个共同余额，不能重复到四个角色，换波清零', () => {
  const { f } = make()
  f.life.collectiveShield = 250
  const first = f.life.strikeBatch(0, { kind: 'aoe', raw: 100, ignoreDefense: true }, 82)
  near(first.absorbed, 250)
  near(first.damage, 150)
  near(f.life.collectiveShield, 0)
  f.life.collectiveShield = 1000
  const second = f.life.strikeBatch(1, { kind: 'single', target: 0, raw: 100 }, 82)
  assert.ok(second.absorbed > 0 && second.absorbed < 100)
  near(f.life.collectiveShield, 1000 - second.absorbed)
  f.life.newWave()
  near(f.life.collectiveShield, 0)
})
test('合唱第三阶段七次准备后才释放无视防御的太初有为', () => {
  const b = new BossBrain('3025010')
  b.advance()
  b.advance()
  for (let i = 0; i < 7; i++) assert.equal(b.next()[0].name, '太初有道')
  assert.equal(b.next()[0].mult, 9.1)
})
test('逐段削韧与回放共享盾可见，开关日志伤害一致', () => {
  const { cfg } = make()
  cfg.team = ['1204', '1103', '1004', '1005'].map((id, i) => ({
    ...template(id, 150 - i),
    hp: 20000,
    def: 5000,
    cone: '',
    start: 100,
    err: 100,
  }))
  const team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  const r = run(cfg, team, policy, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(cfg, team, policy, 0, false))
  assert.ok(r.events.some((e) => (e.frame?.collectiveShield ?? 0) > 0))
  const first = r.events.find((e) => (e.frame?.collectiveShield ?? 0) > 0)!
  assert.equal(first.frame!.enemies![0].toughness, 160)
  near(first.frame!.collectiveShield!, 2497.450284)
  assert.ok(first.frame!.breakDamage > 0)
})
