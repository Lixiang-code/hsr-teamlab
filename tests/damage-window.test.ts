import assert from 'node:assert/strict'
import test from 'node:test'
import {
  template,
  defaultConfig,
  defaultEncounter,
  resolve,
  configSchema,
  type Config,
} from '../src/engine/model'
import { inDamageWindow } from '../src/engine/math'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
import { scenarios } from '../src/engine/presets'

const simulate = (c: Config) => {
  const u = c.team.map(resolve),
    p = candidates(u, false)[0]
  const log = run(c, u, p, 0, true)
  const early = log.events.filter((e) => e.av < 300 - 1e-8).at(-1)?.total ?? 0
  assert.ok(Math.abs(log.damage300 - early) < 1e-5, '统计与回放不符 ' + log.damage300 + ' / ' + early)
  assert.equal(run(c, u, p, 0, false).damage300, log.damage300)
  return log
}
function sample(spd: number): Config {
  const team = ['1002', '1001', '1105', '1110'].map((id, i) => ({
    ...template(id, i ? 1 : spd),
    start: 0,
    crit: 0,
    cone: '',
    atk: 2000,
  }))
  return configSchema.parse({ ...defaultConfig(), team, cycles: 4, samples: 1, strategy: 'auto' })
}
test('300 AV 按绝对行动值截断，临界点不额外创造行动时机，短窗口不外推', () => {
  assert.equal(inDamageWindow(300), false)
  const exact = simulate(sample(100))
  assert.ok(exact.events.some((e) => Math.abs(e.av - 300) < 1e-8 && e.damage > 0))
  assert.ok(exact.damage300 > 0 && exact.total > exact.damage300)
  assert.ok(simulate(sample(100.01)).damage300 > exact.damage300)
  assert.equal(simulate(sample(99.99)).damage300, exact.damage300)
  for (const cycles of [1, 2]) {
    const r = simulate({ ...sample(100), cycles })
    assert.equal(r.damage300, r.total)
  }
})
test('连续、混沌回忆换波与两组独立开战都只统计同一段前 300 AV，提前通关不插补', () => {
  const foe = (hp: number) => ({ hp, spd: 1, weaknesses: [], toughness: 100, rawDamage: 0 })
  for (const separate of [true, false])
    for (const waveRule of ['continuous', 'memory']) {
      const c = configSchema.parse({
        ...sample(100),
        encounter: {
          ...defaultEncounter(),
          waves: [[foe(1)], [foe(1e8)]],
          waveRule,
          ...(separate
            ? {
                moc: {
                  season: '110',
                  floor: 1,
                  side: 'upper',
                  effect: 'weakMarks',
                  separate,
                  enabled: false,
                },
              }
            : {}),
        },
      })
      const r = simulate(c)
      assert.equal(r.combat!.waves![1].start, 100)
      assert.ok(r.damage300 > 1 && r.damage300 < r.total)
      const early = simulate({ ...c, encounter: { ...c.encounter!, waves: [[foe(1)], [foe(1)]] } })
      assert.equal(early.damage300, early.total)
      assert.ok(early.combat!.clearAV! < 300)
    }
})
test('技能、追加、记忆、欢愉及阶段连锁的前 300 AV 与对应回放累计一致', () => {
  const cases = scenarios.filter((x) =>
    [
      'aha',
      'silver999',
      'stage4',
      'encore',
      'field-light',
      'field-ratio',
      'field-saber',
      'field-luna',
    ].includes(x.key),
  )
  assert.ok(cases.length >= 4)
  for (const { config } of cases) simulate({ ...config, cycles: 5, samples: 1, strategy: 'auto' })
})
