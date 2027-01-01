import test from 'node:test'
import assert from 'node:assert/strict'
import { Afflictions } from '../src/engine/afflictions'
import { BossBrain, type BossMove } from '../src/engine/bossActions'
import type { Hooks } from '../src/engine/bossField'
import { demoBase } from '../src/engine/choices'
import { EncounterState } from '../src/engine/encounter'
import { resolve } from '../src/engine/model'
import { stageSetup } from '../src/engine/stageSetup'

function capture() {
  const c = stageSetup(demoBase(), 'king-48-plight', 'chortle')
  const team = c.team.map(resolve),
    f = new EncounterState(c, team, 0)
  const b = f.foe.brain
  assert.ok(b instanceof BossBrain)
  const brain = b.fourth!
  const logs: string[] = []
  const impacts: number[] = []
  let punch = 0
  const h: Hooks = {
    av: 42,
    afflictions: new Afflictions(team, f.life, c.seed, 0, { res: () => 0, delay: () => {} }),
    advance: () => {},
    heroBarrier: () => {},
    heroBonus: () => {},
    heroHit: (i) => impacts.push(i),
    note: (name, txt) => logs.push(name + ' ' + txt),
    point: () => {},
    cleanse: () => {},
    spawn: (id) => {
      f.summonEnemy(f.spawnSpec(id), 0)
    },
    bossSpawn: (id, parent) => f.summonEnemy(f.spawnSpec(id), parent),
    punch: (n) => {
      punch += n
    },
    punchTotal: () => punch,
    collateral: (j, n, _source, fixed) => {
      const old = f.index
      f.select(j)
      f.deal('chain', n, h.av, fixed)
      if (f.hp <= 0) f.boss.defeated(j, h, -1, 'chain')
      f.select(old)
    },
  }
  f.life.hooks = { absent: (i) => f.boss.away4(i) }
  function doMove(m: BossMove) {
    f.select(0)
    f.boss.before(m, 0, h)
    for (const id of m.summon ?? []) h.spawn(id)
    f.boss.after(m, h)
  }
  f.boss.prepareBrain(0)
  b.opening().forEach(doMove)
  const left = f.foes[1]
  // 先破掉 5 层鳞甲并削韧，藏人解除后应恢复原来的手。
  for (let i = 0; i < 5; i++) f.king!.afterAttack([{ phase: 1, instance: left.instance }])
  left.gauge.value = 23
  const first = b.next()
  assert.deepEqual(
    first.map((m) => m.name),
    ['命运手偶演出', '大手发力咯！'],
  )
  first.forEach(doMove)
  const held = brain.watch
  const right = f.foes.findIndex((x) => x.instance === brain.target)
  const wrong = f.livingEnemies().find((j) => j !== 0 && j !== right)!
  assert.ok(f.boss.away4(held))
  assert.equal(f.boss.locked(0), false)
  assert.equal(f.aliveCount, 3)
  const armor = (j: number) => f.king!.armorLayers({ instance: f.foes[j].instance, phase: 1 })
  return { f, h, b, brain, held, left, right, wrong, logs, impacts, armor, doMove }
}
test('绝境藏人 · 阿哈选中正确的手会强制解救，原手保留鳞甲与韧性，下一轮没有超时惩罚', () => {
  const { f, h, b, held, left, right, logs, impacts, armor, doMove } = capture()
  assert.notEqual(f.king!.markOwner(f.foes[right].instance), left.instance)
  assert.equal(armor(right), 20)
  f.life.collectiveShield = 10000
  const hp = f.life.hp[held]
  f.select(right)
  f.boss.struck(0, h)
  assert.equal(f.life.hp[held], hp)
  assert.ok(f.life.collectiveShield < 10000)
  f.select(0)
  f.boss.aha4(h)
  assert.equal(f.boss.away4(held), false)
  assert.equal(f.result().kills, 0)
  assert.equal(f.dealt, 0)
  assert.equal(f.boss.pen4(held), 20)
  assert.equal(h.punchTotal!(), 20)
  assert.ok(logs.some((s) => s.includes('直接解救')))
  const restored = f.foes.findIndex((t) => t.target.enemyId === '5032022' && t.hp > 0)
  assert.equal(f.king!.markOwner(f.foes[restored].instance), left.instance)
  assert.equal(armor(restored), 15)
  assert.equal(f.foes[restored].gauge.value, 23)
  const next = b.next()
  assert.deepEqual(
    next.map((m) => m.name),
    ['咀嚼圣餐仪式', '大手发力咯！'],
  )
  assert.equal(next[0].mult, 3)
  assert.equal(next[0].energy, 5)
  next.forEach(doMove)
  assert.equal(f.aliveCount, 5)
  assert.deepEqual(impacts, [])
})
test('绝境藏人 · 阿哈选空手只伤其余紧握手，选中的手不受护甲阻拦也不触发反击', () => {
  const { f, h, held, right, wrong, brain, armor, impacts } = capture()
  const remain = f.foes[right].hp
  brain.random = () => (wrong < right ? 0 : 0.99)
  f.boss.aha4(h)
  assert.ok(f.foes[wrong].retired)
  assert.equal(f.foes[wrong].actual, 0)
  assert.equal(f.boss.away4(held), true)
  assert.equal(f.result().kills, 0)
  assert.equal(f.aliveCount, 2)
  assert.equal(h.punchTotal!(), 0)
  assert.equal(armor(right), 19)
  assert.ok(f.foes[right].hp < remain)
  assert.equal(f.dealt, f.foes[right].actual)
  assert.deepEqual(impacts, [])
  f.boss.aha4(h)
  assert.equal(f.boss.away4(held), false)
  assert.equal(h.punchTotal!(), 20)
})
test('绝境藏人 · 未解救才执行惩罚，直接击破本体可中断藏人且无解救增益', () => {
  const a = capture()
  const fail = a.b.next()
  assert.deepEqual(
    fail.map((m) => m.name),
    ['死亡，妙手空空'],
  )
  fail.forEach(a.doMove)
  assert.equal(a.f.boss.away4(a.held), false)
  assert.deepEqual(a.impacts, [a.held])
  assert.equal(a.h.punchTotal!(), 0)
  const k = capture()
  k.f.gauge.value = 0
  k.f.boss.struck(0, k.h)
  assert.equal(k.f.boss.away4(k.held), false)
  assert.equal(k.f.boss.pen4(0), 0)
  assert.equal(k.h.punchTotal!(), 0)
  assert.equal(k.f.aliveCount, 3)
  assert.deepEqual(
    k.b.next().map((m) => m.name),
    ['咀嚼圣餐仪式', '大手发力咯！'],
  )
})
