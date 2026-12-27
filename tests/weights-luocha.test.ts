import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultConfig, defaultEncounter, resolve, template, type Config } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { EncounterState } from '../src/engine/encounter'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { resolveHits } from '../src/engine/hits'
import { weights } from '../src/engine/weights'

function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, a + ' 与 ' + b + ' 不符')
}
function teamConfig(): Config {
  return {
    ...defaultConfig(),
    strategy: 'auto',
    seed: 4,
    cycles: 1,
    samples: 1,
    sp: 5,
    enemyLevel: 80,
    enemySpd: 1,
    enemyRes: 0,
    team: ['1203', '8005', '1302', '1105'].map((id, i) => ({
      ...template(id, i ? 1 : 100),
      cone: '',
      start: i === 1 ? 100 : 0,
      crit: 0,
      cd: 0,
      atk: 1000,
      bonus: 0,
    })),
    encounter: { ...defaultEncounter(), hp: 1e6, toughness: 5, weaknesses: ['虚数'], rawDamage: 0 },
  }
}

// https://www.miyoushe.com/sr/article/52911098 末两组图，左二银鬃炮手剩半格。
// 只采用同谐主伴舞的基础超击破率。缺少额外行迹、面板和场地数据，数值仅比较两类伤害之比。
function halfBar(action: 'basic' | 'ult') {
  const c = teamConfig()
  c.encounter!.waves = [[{ ...enemyPreset('1002030', 80), hp: 1e6 }]]
  const f = new EncounterState(c, c.team.map(resolve), 0)
  assert.equal(f.gauge.max, 30)
  f.gauge.value = 5
  const result = resolveHits(
    {
      id: '1203',
      slot: 0,
      action,
      element: '虚数',
      seed: 4,
      sample: 0,
      ordinal: 0,
      trace: true,
      expectation: false,
      av: 0,
      teamLevel: 80,
      enemyLevel: 80,
      fixedBroken: false,
      shred: 0,
      resistance: 0,
      vulnerability: 0,
      raw: action === 'basic' ? 1000 : 2000,
      mult: action === 'basic' ? 100 : 200,
      atk: 1000,
      bonus: 0,
      rate: 0,
      cd: 0,
      breakEffect: 0,
      efficiency: 0,
      weights: weights['1203'][action],
      superRatio: 1,
    },
    f,
  )
  return result.segments!
}
test('米游社罗刹对照 · 余 5 点韧性，单段大招溢出不转为超击破', () => {
  const rows = halfBar('ult')
  assert.equal(rows.length, 1)
  near(rows[0].breakDamage, 3767.5533 * 0.5 * 1.25 * 0.5 * 0.9)
  assert.equal(rows[0].superDamage, undefined)
})
test('米游社罗刹对照 · 三段普攻可在末段触发超击破，截图的 2763 与 1965 在模型区间内', () => {
  const rows = halfBar('basic')
  assert.deepEqual(
    rows.map((t) => t.after),
    [2, 0, 0],
  )
  assert.equal(rows[1].superDamage, undefined)
  near(rows[1].breakDamage, halfBar('ult')[0].breakDamage)
  near(rows[2].superDamage!, 3767.5533 * 0.4 * 0.5)
  const ratio = rows[2].superDamage! / rows[1].breakDamage
  assert.ok(2763 * ratio < 1966 && 2764 * ratio > 1965)
})
test('满行迹实战模型采用罗刹分段削韧，伴舞加成保留，推演不增加普通出手机会', () => {
  const c = teamConfig(),
    t = c.team.map(resolve),
    p = candidates(t, false)[0]
  const r = run(c, t, p, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, t, p, 0, false))
  const e = r.events.find((x) => x.slot === 0 && x.action === '普攻')!
  assert.equal(e.hits, 3)
  assert.equal(e.approximateHits, true)
  assert.deepEqual(
    e.segments!.map((s) => s.after),
    [2, 0, 0],
  )
  assert.ok(e.segments![2].superDamage! > 0)
  assert.equal(r.units[0].turns, 1)
})
