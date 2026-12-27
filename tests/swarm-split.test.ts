import test from 'node:test'
import assert from 'node:assert/strict'
import { BossBrain } from '../src/engine/bossActions'
import { EncounterState, totalHealth } from '../src/engine/encounter'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { configSchema, resolve } from '../src/engine/model'
import { scenarios } from '../src/engine/presets'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function sample() {
  const c = configSchema.parse(scenarios.find((s) => s.key === 'swarm')!.config)
  return new EncounterState(c, c.team.map(resolve), 0)
}
function third(f: EncounterState) {
  f.select(0)
  f.deal('direct', 1e9, 5)
  f.advancePhase(0, 5)
  f.deal('direct', 1e9, 8)
  f.advancePhase(0, 8)
}
test('真蛰虫第三阶段额外生命只计一次，首领换血不发击杀收益，分裂体满血且不带旧状态', () => {
  const f = sample()
  const whole = 96000 + 128000 + 172000 * 2
  assert.equal(totalHealth(f.cfg.encounter!.waves![0][0]), whole)
  assert.equal(f.result().remainingHP, whole)
  third(f)
  const a = f.foe
  a.gauge.value = 22
  a.gap = 65
  a.slow.set(2)
  a.defense.set(3)
  a.barrier = 1
  a.lock = 2
  a.dots.set('测试', { slot: 0, name: '触电', mult: 30, turns: 2, stacks: 1, limit: 1 })
  f.deal('dot', 12345, 10)
  const before = f.result().remainingHP
  const k = f.splitSting(0),
    b = f.foes[k]
  assert.equal(k, 1)
  assert.equal(f.splitSting(0), -1)
  assert.equal(f.result().remainingHP, before)
  assert.equal(f.result().kills, 0)
  assert.equal(f.result().clearAV, null)
  assert.equal(a.hp, 172000 - 12345)
  assert.equal(b.hp, 172000)
  assert.equal(b.target.hp, 172000)
  assert.equal(b.gauge.value, 180)
  assert.equal(b.dots.size, 0)
  assert.equal(b.slow.turns + b.defense.turns + b.barrier, 0)
  assert.equal(b.lock, undefined)
  assert.equal(b.gap, 10000)
  assert.notEqual(b.brain, a.brain)
  assert.equal((b.brain as BossBrain).phase, 3)
  assert.equal(b.brain!.next()[0].name, '繁殖')
  assert.equal(a.brain!.next()[0].name, '繁殖')
  f.select(k)
  f.deal('direct', 17, 13)
  assert.equal(b.hp, 171983)
  assert.equal(a.hp, 159655)
  assert.equal(f.result().remainingHP + f.dealt, whole)
})
test('完整形态的信息素跨阶段保留，分裂子代不重复套用增伤，上一阶段的孙代同时撤退', () => {
  const f = sample(),
    add = enemyPreset('8022010', 80)
  const n = f.summonEnemy(add)
  f.select(n)
  const m = f.summonEnemy(add)
  assert.equal(f.foes[m].power, 16)
  f.boss.spawned(m)
  assert.equal(f.foes[0].power, 16)
  third(f)
  assert.ok(f.foes[n].retired && f.foes[m].retired)
  assert.equal(f.foe.power, 16)
  const twin = f.splitSting(0)
  assert.equal(f.foe.power, 24)
  assert.equal(f.foes[twin].power, 24)
  assert.equal(f.result().kills, 0)
})
test('指挥准备期间击杀虫群会改变真正出手的突袭段数，非虫群单位不计数', () => {
  const b = new BossBrain('8024010')
  b.advance()
  const before = { allies: 5, alliedIds: ['8024010', '8022020', '8022010', '8022010', '8022010'] }
  b.next(before)
  b.next(before)
  assert.equal(b.next(before)[0].name, '指挥准备')
  const attack = b.next({ allies: 3, alliedIds: ['8024010', '8022010', '8025010'] })[0]
  assert.equal(attack.name, '虫群突袭')
  assert.equal(attack.hits, 2)
})
test('混沌回忆的两阶段模板从不分裂，新波没有残留的分裂体和信息素', () => {
  const f = sample()
  f.cfg.encounter!.waves!.push([enemyPreset('8024011', 80)])
  third(f)
  const k = f.splitSting(0)
  f.select(k)
  f.deal('direct', 1e8, 20)
  assert.ok(!f.pendingWave)
  assert.equal(f.foes[0].hp, 172000)
  f.select(0)
  f.deal('direct', 1e8, 23)
  assert.ok(f.pendingWave)
  f.nextWave(23)
  assert.equal(f.foes.length, 1)
  assert.equal(f.foe.power, 0)
  f.hp = 0
  f.advancePhase(0, 30)
  assert.equal(f.splitSting(0), -1)
  assert.equal(f.foes.length, 1)
  assert.equal(f.result().waves![0].kills, 2)
})
test('首领分裂事件和第三阶段同一时点，两个实体在快照上可独立核对', () => {
  const f = sample(),
    t = f.team,
    p = candidates(t, false)[0]
  const a = run(f.cfg, t, p, 0, true)
  const twins = a.events.filter((x) => x.action === '真蛰虫分裂')
  assert.equal(twins.length, 1)
  const last = a.events.filter((x) => x.action === '首领转阶段').at(-1)!
  assert.equal(twins[0].av, last.av)
  const rows = twins[0].frame!.enemies!.filter((x) => x.twin)
  assert.deepEqual(
    rows.map((x) => x.twin),
    ['本体', '分裂体'],
  )
  assert.notEqual(rows[0].instance, rows[1].instance)
  assert.ok(rows.every((x) => x.maxHP === 172000 && x.hp === x.maxHP && x.toughness === x.maxToughness))
  assert.ok(a.events.some((e) => e.frame?.enemies?.filter((x) => x.twin && x.hp > 0).length === 1))
  assert.deepEqual({ ...a, events: [], timeline: [] }, run(f.cfg, t, p, 0))
})
