import assert from 'node:assert/strict'
import test from 'node:test'
import { configSchema, defaultConfig, defaultEncounter, resolve, template } from '../src/engine/model'
import { optimisticConfig, outlook } from '../src/engine/optimistic'
import { Survival } from '../src/engine/survival'
import { mainStats } from '../src/engine/relicTypes'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

// 避开布洛妮娅的开场全队防御增益，使 80 级单体直伤在 1000 防御下正好减半。
const team = ['1002', '1207', '1202', '1106'].map((id, i) => ({
  ...template(id, i ? 1 : 100),
  start: 0,
  cone: '',
  hp: 5000,
  def: 1000,
}))
const units = team.map(resolve)
const carry = team[0].id
const trial = (limit = 100) => new Survival(units, 2, 0, { carry, limit })

test('专属试算按 50% 分界，避开濒危角色和扩散邻位，嘲讽、定向、全体不能绕过', () => {
  const life = trial()
  life.hp.splice(0, 4, 100, 2500, 3000, 5000)
  assert.deepEqual(life.favorHealthy([0, 1, 2, 3]), [1, 2, 3])
  assert.deepEqual(life.favorHealthy([0, 1, 2, 3], true), [2, 3])
  for (let k = 0; k < 8; k++) {
    assert.notEqual(life.chooseTarget(k), 0)
    const blast = life.strikeBatch(k, { kind: 'blast', raw: 0 }, 80)
    assert.ok(blast.target >= 2)
    assert.ok(!blast.hits.some((hit) => hit.target === 0))
  }
  life.hooks.taunt = () => 0
  assert.equal(life.chooseTarget(0), 0)
  assert.equal(
    life.chooseTarget(0, (i) => i !== 1),
    1,
  )
  delete life.hooks.taunt
  assert.equal(
    life.strikeBatch(0, { kind: 'single', target: 0, fixedTarget: true, raw: 1 }, 80).target,
    0,
  )
  const all = life.strikeBatch(0, { kind: 'aoe', raw: 10 }, 80)
  assert.equal(all.hits.length, 4)
  assert.ok(all.hits[0].damage > 0)
  life.hp.splice(0, 4, 200, 100, 400, 300)
  assert.equal(life.chooseTarget(0), 2)
  const pool = [0, 1, 2, 3]
  assert.equal(life.drawVictim(pool, 0, true), 2)
  assert.equal(life.drawVictim(pool, 0, true), 3)
  assert.deepEqual(pool, [0, 1])
})

test('同招多段受击从盾后伤害计算主输出缺口。治疗先还，额度用尽不能再次保命', () => {
  const life = trial()
  life.hp[0] = 70
  life.fortify(0, 0, 10, 10)
  const result = life.strikeBatch(
    0,
    { kind: 'single', target: 0, raw: 170, hits: [1, 1], ignoreDefense: true },
    80,
  )
  assert.equal(result.damage, 160)
  assert.equal(result.absorbed, 10)
  assert.equal(life.taken, 160)
  assert.equal(life.hp[0], 1)
  assert.deepEqual(life.survivalDebt, { limit: 100, peak: 91, remaining: 91, exceeded: false })
  life.restore(0, 30, 0, false)
  assert.equal(life.hp[0], 1)
  assert.equal(life.survivalDebt!.remaining, 61)
  life.restore(0, 90)
  assert.equal(life.hp[0], 30)
  assert.equal(life.survivalDebt!.remaining, 0)
  life.decay(0, 80, false)
  assert.equal(life.survivalDebt!.remaining, 51)
  assert.equal(life.survivalDebt!.peak, 91)
  life.shieldedLoss(0, 49, () => {})
  assert.equal(life.hp[0], 1)
  assert.equal(life.survivalDebt!.remaining, 100)
  life.decay(0, 1, false)
  assert.equal(life.hp[0], 0)
  assert.deepEqual(life.survivalDebt, { limit: 100, peak: 101, remaining: 101, exceeded: true })
})

test('仅指定主输出有额度。不能透支自耗、机制处决和真正的免死、复活', () => {
  const life = trial()
  assert.equal(trial(1e12).survivalDebt!.limit, (units[0].baseHp * mainStats.hpPct * 2) / 100)
  life.hp[0] = life.hp[1] = 25
  life.lose(0, 500)
  assert.equal(life.hp[0], 1)
  life.decay(1, 50, false)
  assert.equal(life.alive(1), false)
  life.decay(0, 20, false, 'fatal')
  assert.equal(life.alive(0), false)
  assert.equal(life.survivalDebt!.peak, 0)
  const revived = new Survival([...units.slice(0, 3), resolve(template('1211'))], 2, 0, {
    carry,
    limit: 10,
  })
  revived.hp[0] = 10
  revived.decay(0, 100, false)
  assert.ok(revived.hp[0] > 1)
  assert.equal(revived.survivalDebt!.peak, 0)
  const plain = trial(0)
  plain.hp[0] = 10
  plain.decay(0, 20, false)
  assert.ok(!plain.alive(0))
  assert.equal(plain.survivalDebt!.exceeded, true)
  const natural = new Survival(units, 2, 0)
  natural.hp[0] = 10
  assert.equal(natural.decay(0, 20, false), 10)
  assert.equal(natural.survivalDebt, undefined)
  assert.deepEqual(natural.favorHealthy([0, 1, 2, 3]), [0, 1, 2, 3])
})

test('独立分组继承欠血和峰值，重复运行不继承前一局，正式配置与仅乐观均无欠血额度', () => {
  const foe = (spd: number, rawDamage: number) => ({
    hp: 1,
    spd,
    toughness: 100,
    weaknesses: [],
    rawDamage,
    rank: 'normal',
  })
  const cfg = configSchema.parse({
    ...defaultConfig(),
    team,
    samples: 1,
    cycles: 2,
    strategy: 'auto',
    seed: 2,
    enemyLevel: 80,
    encounter: {
      ...defaultEncounter(),
      waves: [[foe(125, 10400)], [foe(1, 0)]],
      moc: {
        season: '110',
        floor: 1,
        side: 'upper',
        effect: 'weakMarks',
        separate: true,
        enabled: false,
      },
    },
  })
  const first = units[new Survival(units, 2, 0).chooseTarget(0)].id
  const c = optimisticConfig(cfg, { carry: first, limit: 500 })
  assert.equal(outlook(optimisticConfig(cfg))?.survival, undefined)
  assert.equal(outlook(configSchema.parse(c)), undefined)
  assert.throws(() => optimisticConfig(cfg, { carry: 'not-in-team', limit: 100 }))
  assert.throws(() => optimisticConfig(cfg, { carry: first, limit: Infinity }))
  const policy = candidates(units, false)[0]
  const bare = run(cfg, units, policy, 0, false)
  assert.equal(bare.combat?.survivalDebt, undefined)
  const result = run(c, units, policy, 0, false)
  assert.equal(result.combat?.kills, 2)
  assert.deepEqual(result.combat?.survivalDebt, {
    peak: 201,
    remaining: 201,
    limit: 500,
    exceeded: false,
  })
  assert.deepEqual(run(c, units, policy, 0, false), result)
  assert.deepEqual(run(cfg, units, policy, 0, false), bare)
})
