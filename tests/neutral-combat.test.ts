import assert from 'node:assert/strict'
import test from 'node:test'
import { BossBrain } from '../src/engine/bossActions'
import { EncounterState } from '../src/engine/encounter'
import { lineups } from '../src/engine/lineups'
import { resolve } from '../src/engine/model'
import { getStage, neutralStages, ratingStages, sprintStages } from '../src/engine/stages'
import { buildParty } from '../src/engine/teamBench'

function enter(id: string, custom = false) {
  const cfg = buildParty(lineups[0], id)
  if (custom) delete cfg.encounter!.challenge
  const f = new EncounterState(cfg, cfg.team.map(resolve), 0)
  const index = f.foes.findIndex((foe) => foe.target.enemyId === '2004010')
  assert.ok(index >= 0)
  f.select(index)
  return f
}

test('同一面板的卡芙卡只有在校准靶中才移除言灵与专属冻结抵抗', () => {
  const trial = getStage('avg-king-plight')
  assert.ok(trial?.hard && trial.calibrated && !trial.ratingTarget && !trial.sprintTarget)
  for (const s of [...neutralStages, ...ratingStages, ...sprintStages, trial]) {
    assert.equal(s.calibrated, true)
    const f = enter(s.id)
    const brain = f.foe.brain
    assert.ok(brain instanceof BossBrain)
    assert.equal(f.statusChance('冻结'), 1)
    assert.equal(f.resistance, f.target.effectRes)
    const [opening, repeat] = brain.next()
    assert.equal(opening.effect?.type, 'shock')
    assert.deepEqual(repeat, {
      name: '基础雷击',
      kind: 'single',
      element: '雷',
      mult: 2.5,
      energy: 10,
    })
    const [blast] = brain.next()
    assert.equal(blast.kind, 'blast')
    assert.equal(blast.effect?.type, 'shock')
    assert.deepEqual(
      brain.next().map((x) => x.kind),
      ['single', 'all'],
    )
    assert.equal(brain.next()[1].name, '基础雷击')
  }
  const custom = enter('rating-as', true)
  assert.equal(custom.statusChance('冻结'), 0.5)
  assert.equal(custom.foe.brain!.next()[1].name, '言灵')
  assert.equal(custom.deal('direct', 100, 0), 100)
})

test('校准末日守备随击破与复韧逐段切换，不重复放大固定损血，不发放当期击破奖励', () => {
  for (const s of [...neutralStages, ...ratingStages, ...sprintStages]) {
    const f = enter(s.id)
    const guarded = s.mode === 'as'
    assert.equal(f.deal('direct', 100, 0), guarded ? 50 : 100)
    assert.equal(f.deal('direct', 100, 0, true), 100)
    f.gauge.value = 0
    assert.equal(f.deal('breakDamage', 100, 0), guarded ? 200 : 100)
    assert.equal(f.deal('follow', 100, 0), guarded ? 200 : 100)
    assert.equal(f.deal('direct', 100, 0, true), 100)
    assert.equal(f.pendingGuard, false)
    assert.equal(f.axiom, undefined)
    assert.equal(f.gauge.turn().recovered, true)
    assert.equal(f.deal('dot', 100, 50), guarded ? 50 : 100)
  }
})
