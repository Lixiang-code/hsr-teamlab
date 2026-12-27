import assert from 'node:assert/strict'
import test from 'node:test'
import { Afflictions } from '../src/engine/afflictions'
import { BossBrain } from '../src/engine/bossActions'
import { Toughness } from '../src/engine/break'
import { EncounterState } from '../src/engine/encounter'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { configSchema, defaultConfig, defaultEncounter, resolve } from '../src/engine/model'
import { Specialists } from '../src/engine/specialists'

function hit(t: Toughness, element: string, baseLoss = t.max) {
  return t.apply({
    id: '1002',
    action: 'basic',
    element,
    baseLoss,
    slot: 0,
    breakEffect: 0,
    efficiency: 0,
    shred: 0,
    resistance: 0,
    vulnerability: 0,
    ignoreWeakness: true,
  })
}

test('虫群突袭解除三类击破控制，冻结和纠缠不再跳伤，四类击破持续伤害保留', () => {
  const gauge = new Toughness(30, ['冰'], 90, 80000)
  for (const el of ['风', '雷', '火', '物理', '量子', '冰', '虚数']) {
    gauge.value = gauge.max
    assert.ok(hit(gauge, el).broke)
  }
  assert.equal(gauge.count, 7)
  assert.equal(gauge.speedFactor, 0.9)
  const dot = gauge.detonate()
  assert.equal(dot.ticks.length, 4)
  gauge.clearControlAndBreak()
  assert.equal(gauge.value, 30)
  assert.equal(gauge.count, 4)
  assert.equal(gauge.speedFactor, 1)
  for (const name of ['冻结', '禁锢', '纠缠']) assert.equal(gauge.has(name), false)
  for (const name of ['灼烧', '裂伤', '风化', '触电']) assert.equal(gauge.has(name), true)
  const tick = gauge.turn()
  assert.equal(tick.skip, false)
  assert.equal(tick.recovered, false)
  assert.ok(Math.abs(tick.damage - dot.damage * 0.9) < 1e-6)
  assert.equal(gauge.turn().ticks.length, 4)
  assert.equal(gauge.turn().ticks.length, 0)
})

for (const boss of ['8024011', '8024010'])
  test(boss + ' 的突袭在出手时清理虫群控制，保留已有部分韧性、减速与持续伤害，非虫群不变', () => {
    const cfg = configSchema.parse({
      ...defaultConfig(),
      enemyLevel: 90,
      encounter: {
        ...defaultEncounter(),
        waves: [[boss, '8022010', '8022020', '1002040'].map((id) => enemyPreset(id, 90))],
      },
    })
    const team = cfg.team.map(resolve)
    const f = new EncounterState(cfg, team, 0)
    const zero = () => 0
    const skills = new Specialists(f, {
      note: zero,
      energy: zero,
      sp: zero,
      advance: zero,
      delay: zero,
      chance: () => true,
      speed: zero,
      effectHit: zero,
      impact: zero,
      slow: () => false,
      attacking: zero,
    })
    const clean: number[] = []
    const hooks: Parameters<typeof f.boss.before>[2] = {
      av: 0,
      afflictions: new Afflictions(team, f.life, cfg.seed, 0, { delay: zero, res: zero }),
      heroHit: zero,
      heroBarrier: zero,
      heroBonus: zero,
      advance: zero,
      note: zero,
      point: zero,
      spawn: zero,
      collateral: zero,
      cleanse: () => assert.fail('不能通过全量驱散解除控制'),
      clearControl(j) {
        skills.clearControl(j)
        clean.push(j)
      },
    }
    const brain = f.foe.brain as BossBrain
    brain.advance()
    const full = { allies: 5 }
    brain.next(full)
    brain.next(full)
    const prepare = brain.next(full)[0]
    const release = brain.next(full)[0]
    assert.equal(prepare.name, '指挥准备')
    assert.equal(release.name, '虫群突袭')
    for (let j = 0; j < 4; j++) {
      f.select(j)
      for (const name of ['冻结', '禁锢', '减速'] as const) {
        skills.technique({
          slot: 0,
          id: '1004',
          kind: 'field',
          debuff: { name, turns: 2, chance: 100, value: 15, fixed: true },
        })
      }
      assert.equal(skills.frozen, true)
      assert.equal(skills.imprisoned, true)
      if (j === 0 || j === 2) hit(f.gauge, '物理', 5)
      else hit(f.gauge, '冰')
    }
    f.select(0)
    f.boss.before(prepare, 0, hooks)
    assert.deepEqual(clean, [])
    assert.equal(f.foes[1].gauge.value, 0)
    f.boss.before(release, 0, hooks)
    assert.deepEqual(clean, [0, 1, 2])
    assert.equal(f.index, 0)
    for (const j of [0, 1, 2]) {
      f.select(j)
      assert.equal(f.gauge.value, j === 1 ? f.gauge.max : f.gauge.max - 5)
      assert.equal(f.gauge.has('冻结'), false)
      assert.equal(skills.freezeDamage, null)
      assert.equal(skills.imprisoned, false)
      assert.equal(skills.enemySpeedReduction, 15)
    }
    f.select(3)
    assert.ok(f.gauge.broken && f.gauge.has('冻结') && skills.frozen && skills.imprisoned)
  })
