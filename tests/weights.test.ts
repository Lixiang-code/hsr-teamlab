import test from 'node:test'
import assert from 'node:assert/strict'
import { configSchema, defaultConfig, resolve, template } from '../src/engine/model'
import { profiles } from '../src/engine/profiles'
import { weights, lossWeights, knownCounts } from '../src/engine/weights'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-8, `实算 ${a}，期望 ${b}`)
}
function single(id: string, start = 0, sp = 5) {
  const member = (key: string, spd: number, energy = 0) => ({
    ...template(key, spd),
    atk: 1000,
    hp: 10000,
    crit: 0,
    cd: 0,
    err: 100,
    bonus: 0,
    cone: '',
    start: energy,
  })
  const cfg = configSchema.parse({
    ...defaultConfig(),
    strategy: 'auto',
    team: [member(id, 100, start), member('1105', 1), member('1110', 1), member('1211', 1)],
    enemyLevel: 80,
    enemySpd: 1,
    sp,
    cycles: 1,
    encounter: { hp: 1000000, toughness: 25, rawDamage: 0, hitEnergy: 0, weaknesses: ['物理'] },
  })
  const team = cfg.team.map(resolve)
  return run(cfg, team, candidates(team, false)[0], 0, true)
}

test('所有静态权重按动作归一化，伤害与削韧的长度各自符合已知段数', () => {
  assert.deepEqual(Object.keys(knownCounts).sort(), Object.keys(profiles).sort())
  for (const table of [weights, lossWeights]) {
    for (const [id, row] of Object.entries(table)) {
      assert.ok(profiles[id])
      for (const action of Object.keys(row) as (keyof typeof row)[]) {
        const parts = row[action]!
        assert.equal(parts.length, knownCounts[id][action], id + action)
        assert.ok(parts.every((w) => Number.isFinite(w) && w > 0 && w <= 1))
        near(
          parts.reduce((a, b) => a + b, 0),
          1,
        )
      }
    }
  }
})

test('默认队只统计直接攻击的段数，辅助技能和赐福附伤不占普通伤害段', () => {
  assert.deepEqual(weights['1101'], { basic: [1] })
  assert.deepEqual(weights['1105'], { basic: [1] })
  assert.deepEqual(weights['1202'], { basic: [0.3, 0.7] })
  assert.deepEqual(weights['1002'], { basic: [0.45, 0.55], skill: [0.3, 0.15, 0.15, 0.4], ult: [1] })
  assert.equal(lossWeights['1002'].skill, undefined)
  assert.deepEqual(profiles['1002'].basicHits, weights['1002'].basic)
  assert.deepEqual(profiles['1002'].skillHits, weights['1002'].skill)
  const basic = single('1002', 0, 0).events[0].segments!
  assert.equal(basic.length, 2)
  near(basic[0].mult, 45)
  near(basic[1].mult, 55)
  assert.deepEqual(
    single('1002').events[0].segments!.map((s) => s.mult),
    [78, 39, 39, 104],
  )
})

test('景元与姬子战技命中主目标时使用实际伤害占比，神君不使用定长追击模板', () => {
  assert.deepEqual(
    single('1204').events[0].segments!.map((s) => s.mult),
    [40, 30, 30],
  )
  assert.deepEqual(
    single('1003').events[0].segments!.map((s) => s.mult),
    [40, 40, 10, 10, 10, 10, 80],
  )
  assert.equal(weights['1204'].follow, undefined)
  assert.equal(knownCounts['1204'].follow, undefined)
  assert.deepEqual(weights['1003'].follow, [0.2, 0.2, 0.2, 0.4])
})

test('真理医生单次追击一段，彦卿普攻三段、战技四段、追击两段分别取值', () => {
  assert.deepEqual(knownCounts['1305'], { basic: 1, skill: 1, ult: 1, follow: 1 })
  assert.deepEqual(weights['1209'].basic, [0.5, 0.25, 0.25])
  assert.deepEqual(weights['1209'].skill, [0.25, 0.25, 0.25, 0.25])
  assert.deepEqual(weights['1209'].follow, [0.3, 0.7])
  assert.deepEqual(
    single('1209').events[0].segments!.map((s) => s.mult),
    [55, 55, 55, 55],
  )
})

test('托帕战技与账账正常七段，强化时八段总倍率、末段倍率均不被静态表覆盖', () => {
  for (const start of [0, 100]) {
    const actions = single('1112', start).events.filter((e) => e.action !== '终结技')
    assert.equal(actions.length, 2)
    for (const e of actions) {
      const hits = e.segments!
      assert.equal(hits.length, start ? 8 : 7)
      near(
        hits.reduce((s, h) => s + h.mult, 0),
        start ? 300 : 150,
      )
      near(hits.at(-1)!.mult, start ? 90 : 150 / 7)
    }
  }
})

test('银枝强化终结技首段和弹射各自分配伤害及削韧，第二段击破后其余五段解除减伤', () => {
  const first = single('1302', 100).events[0]
  assert.equal(first.action, '终结技')
  const segments = first.segments!
  assert.equal(segments.length, 7)
  assert.deepEqual(
    segments.map((s) => s.after),
    [5, 0, 0, 0, 0, 0, 0],
  )
  near(segments[0].damage, 2800 * 0.45)
  near(segments[1].damage, 950 * 0.45)
  for (const s of segments.slice(2)) near(s.damage, 950 * 0.5)
  assert.equal(first.split, 'verified')
  assert.notDeepEqual(weights['1302'].ult, lossWeights['1302'].ult)
})

test('艾丝妲与桑博的伤害为五等分，实际五次削韧是 10、5、5、5、5', () => {
  for (const id of ['1009', '1108']) {
    assert.deepEqual(weights[id].skill, [0.2, 0.2, 0.2, 0.2, 0.2])
    assert.deepEqual(
      lossWeights[id].skill!.map((x) => x * 30),
      [10, 5, 5, 5, 5],
    )
  }
  assert.deepEqual(
    lossWeights['1214'].follow!.map((x) => x * 15),
    [5, 5, 5],
  )
})

test('强化后只确认命中次数的技能不直接沿用旧版权重', () => {
  assert.equal(knownCounts['1102'].skill, 4)
  assert.equal(weights['1102'].skill, undefined)
  assert.equal(single('1102').events[0].hits, 4)
  assert.equal(knownCounts['1005'].follow, 6)
  assert.equal(weights['1005'].follow, undefined)
  assert.equal(knownCounts['1217'].basic, 4)
  assert.equal(weights['1217']?.basic, undefined)
  assert.deepEqual(weights['1004'].skill, [0.2, 0.2, 0.2, 0.2, 0.2])
})
