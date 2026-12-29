import assert from 'node:assert/strict'
import test from 'node:test'
import { configSchema, defaultConfig, defaultEncounter, resolve, template } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { Survival } from '../src/engine/survival'
import { warehouse, warehouseConfig } from '../src/engine/warehouse'

const team = ['1002', '1106', '1003', '1108'].map((id) => ({
  ...template(id, 1),
  start: 0,
  cone: '',
  hp: 5000,
  def: 1000,
}))
const units = team.map(resolve)
const plain = { ...defaultConfig(), team }
const lethal = { kind: 'aoe', raw: 12000, hits: [1, 1, 1] } as const

test('同招多人受致命攻击共享一次月茧，保留 1 生命且不产生治疗，后续攻击仍可击倒', () => {
  const life = new Survival(units, 2, 0)
  const cfg = warehouseConfig(plain, { moon: true })
  life.watchMoon(cfg)
  life.strikeBatch(0, lethal, 80)
  assert.deepEqual(life.hp, [1, 1, 1, 1])
  assert.equal(life.healed, 0)
  assert.equal(warehouse(cfg)?.moonUsed, true)
  assert.equal(warehouse(cfg)?.seen.has('moon'), true)
  life.newWave()
  life.strikeBatch(1, { kind: 'single', raw: 10, target: 0 }, 80)
  assert.deepEqual(life.hp, [0, 1, 1, 1])
  life.hooks.rescue = (i) => {
    life.hp[i] = 100
    return true
  }
  life.strikeBatch(2, { kind: 'single', raw: 10, target: 1 }, 80)
  assert.equal(life.moonTurn(1, () => assert.fail()), false)
  assert.equal(life.moonTurn(1, () => assert.fail()), false)
  assert.equal(life.hp[1], 100)
})

test('月茧按本人自然回合到期，正治疗、新盾解除，其他单位行动、零治疗和战技耗血不延长', () => {
  const life = new Survival(units, 2, 0)
  life.watchMoon(warehouseConfig(plain, { moon: true }))
  life.strikeBatch(0, lethal, 80)
  const expired: number[] = []
  const turn = (i: number) => life.moonTurn(i, (j) => expired.push(j))
  assert.equal(turn(0), false)
  assert.equal(turn(1), false)
  assert.equal(turn(2), false)
  life.restore(0, 50, 0, false)
  life.fortify(1, 1, 100, 100)
  life.restore(2, 0)
  life.lose(2, 500)
  assert.equal(turn(0), false)
  assert.equal(turn(1), false)
  assert.equal(turn(2), true)
  assert.equal(turn(3), false)
  assert.deepEqual(life.hp, [51, 1, 0, 1])
  assert.deepEqual(expired, [2])
})

test('仅记录机会的探针不补血，已有复活先行，欠血试算不能额外触发月茧', () => {
  const probe = warehouseConfig(plain, {})
  const life = new Survival(units, 2, 0)
  life.watchMoon(probe)
  life.strikeBatch(0, lethal, 80)
  assert.equal(warehouse(probe)?.seen.has('moon'), true)
  assert.equal(life.anyAlive(), false)
  const cfg = warehouseConfig(plain, { moon: true })
  const saved = new Survival([...units.slice(0, 3), resolve(template('1211'))], 2, 0)
  saved.watchMoon(cfg)
  saved.strikeBatch(0, { kind: 'single', raw: 12000, target: 0 }, 80)
  assert.ok(saved.hp[0] > 1)
  assert.equal(warehouse(cfg)?.seen.has('moon'), false)
  const debt = new Survival(units, 2, 0, { carry: team[0].id, limit: 10 })
  debt.watchMoon(cfg)
  debt.strikeBatch(0, lethal, 80)
  assert.equal(debt.anyAlive(), false)
  assert.equal(warehouse(cfg)?.moonUsed, false)
})

test('第一组用月茧抢到最后一次出手后，第二组不可再行动。重复运行不继承上一局的消耗', () => {
  const victim = new Survival(units, 2, 0).chooseTarget(0)
  const foe = (spd: number, rawDamage: number) => ({
    hp: 1,
    spd,
    toughness: 100,
    weaknesses: [],
    rawDamage,
    rank: 'normal',
  })
  const cfg = configSchema.parse({
    ...plain,
    team: team.map((u, i) => ({ ...u, spd: i === victim ? 100 : 1 })),
    seed: 2,
    cycles: 2,
    strategy: 'auto',
    enemyLevel: 80,
    encounter: {
      ...defaultEncounter(),
      waves: [[foe(125, 12000)], [foe(1, 0)]],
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
  const party = cfg.team.map(resolve)
  const policy = candidates(party, false)[0]
  const probe = warehouseConfig(cfg, {})
  const c = warehouseConfig(cfg, { moon: true })
  const baseline = run(cfg, party, policy, 0)
  assert.equal(baseline.combat?.kills, 0)
  assert.deepEqual(run(probe, party, policy, 0), baseline)
  const result = run(c, party, policy, 0, true)
  const timeline = result.timeline.flatMap((turn) => turn.stages.map((s) => s.label))
  assert.equal(result.combat?.kills, 1)
  assert.equal(result.combat?.clearAV, null)
  assert.equal(timeline.filter((s) => s === '月茧之庇').length, 1)
  assert.equal(timeline.filter((s) => s === '月茧到期').length, 1)
  assert.deepEqual(run(c, party, policy, 0, true), result)
})
