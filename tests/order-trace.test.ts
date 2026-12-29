import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
} from '../src/engine/model'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { OrderTrace } from '../src/engine/orderTrace'
import { optimize, run } from '../src/engine/rotation'
import { optimisticConfig } from '../src/engine/optimistic'

const target = (hp: number, spd: number) => ({ hp, spd, rawDamage: 0, weaknesses: [], toughness: 90 })
function sample(): Config {
  return {
    ...defaultConfig(),
    team: ['1105', '1211', '1104', '1110'].map((id, i) => ({
      ...template(id, [125, 100, 100, 1][i]),
      start: 0,
    })),
    strategy: 'auto',
    samples: 1,
    cycles: 1,
    enemySpd: 100,
    encounter: { ...defaultEncounter(), hp: 1e7, weaknesses: [], rawDamage: 0 },
  }
}
function compare(c: Config) {
  configSchema.parse(c)
  const team = c.team.map(resolve)
  const policy = optimize(c, team)
  const observed = new OrderTrace()
  const quiet = run(c, team, policy, 0, false, false, undefined, undefined, undefined, observed)
  const replay = run(c, team, policy, 0, true)
  assert.deepEqual(quiet, { ...replay, events: [], timeline: [] })
  return { ...replay, steps: observed.steps }
}

test('记录调度前的等待及即时速度，角色同速按站位，同刻敌方仍独立出手', () => {
  const { steps } = compare(sample())
  assert.deepEqual(
    steps.map((s) => [s.from, s.av, s.actor, s.foeWait]),
    [
      [0, 80, 0, 100],
      [80, 100, 1, 20],
      [100, 100, 2, 0],
      [100, 100, -1, 0],
    ],
  )
  assert.deepEqual(steps[0].waits, [80, 100, 100, 10000])
  assert.deepEqual(steps[0].speeds, [125, 100, 100, 1])
  assert.equal(steps[1].waits[2], 20)
  assert.ok(steps[3].enemyId)
  assert.equal(steps[0].foeId, steps[3].enemyId)
  assert.equal(steps[3].enemy, '敌方')
})

test('固定靶没有敌方竞争者，终结技、召唤物不占队内出手顺序，保留拉条后零等待', () => {
  const fixed = compare({ ...defaultConfig(), strategy: 'auto', enemySpd: 300 })
  assert.ok(fixed.steps.length)
  assert.ok(fixed.steps.every((s) => s.actor >= 0 && !s.foeId && s.foeWait === Infinity))
  const c = sample()
  c.team = defaultConfig().team
  c.team[1].start = 90
  c.cycles = 3
  const { steps, events, units } = compare(optimisticConfig(c))
  assert.ok(events.some((e) => e.action === '终结技'))
  assert.ok(steps.some((s, i) => s.actor === 0 && s.from === s.av && steps[i - 1]?.actor === 1))
  for (const [i, u] of units.entries()) assert.equal(steps.filter((s) => s.actor === i).length, u.turns)
  c.team[0] = template('1204', 125)
  const summon = compare(c)
  assert.ok(summon.timeline.some((x) => x.kind === 'summon'))
  assert.deepEqual(
    summon.steps.map((s) => s.av),
    summon.timeline.filter((t) => t.kind === 'turn' || t.kind === 'enemy').map((t) => t.av),
  )
})

test('冻结期间到达敌方行动点但未出手，不得作为配速成功的参照', () => {
  const c = sample()
  c.team = ['1104', '1211', '1105', '1110'].map((id, i) => ({
    ...template(id, i ? 1 : 125),
    start: 0,
  }))
  c.cycles = 2
  c.encounter!.weaknesses = ['冰']
  c.encounter!.toughness = 10
  const { events, steps } = compare(c)
  assert.ok(events.some((e) => e.action === '跳过行动'))
  const strikes = events.filter((e) => e.action === '敌方攻击').map((e) => e.av)
  assert.ok(strikes.length)
  assert.deepEqual(
    steps.filter((s) => s.actor < 0).map((s) => s.av),
    strikes,
  )
})

test('同名敌人各自标识，补位后预估与实际使用新实体', () => {
  const c = sample()
  c.encounter!.enemies = [target(1e7, 110), target(1e7, 120)]
  const { steps } = compare(c)
  const foes = steps.filter((s) => s.actor < 0)
  assert.equal(foes.length, 2)
  assert.equal(steps[0].foeId, foes[0].enemyId)
  assert.notEqual(foes[0].enemyId, foes[1].enemyId)
  const serial = sample()
  serial.team[0] = { ...template('1002', 125), atk: 9000, start: 0 }
  serial.encounter!.hp = 1000
  serial.encounter!.targets = 3
  serial.enemySpd = 150
  const tagged = compare(serial).steps
  const start = tagged.find((s) => s.actor < 0)!
  assert.ok(start.enemyId)
  assert.ok(tagged.some((s) => s.foeId && s.foeId !== start.enemyId))
})

test('连续换波和独立开战都以全局计时并区分波次', () => {
  for (const separate of [false, true]) {
    const c = sample()
    c.cycles = 3
    c.team[0] = { ...template('1002', 100), start: 0 }
    c.team.slice(1).forEach((m) => (m.spd = 1))
    c.encounter!.waves = [[target(1, 125)], [target(1e7, 125)]]
    if (separate)
      c.encounter!.moc = {
        season: '110',
        floor: 1,
        side: 'upper',
        effect: 'weakMarks',
        separate: true,
        enabled: false,
      }
    const { steps, combat } = compare(c)
    const next = steps.find((s) => s.wave === 2)!
    assert.equal(next.from, combat!.waves![1].start)
    assert.equal(next.av, next.from + 80)
    assert.notEqual(next.enemyId, steps[0].enemyId)
    assert.equal(next.actor, -1)
  }
})

test('剧目第二阶段的主控单独计序，完整试跑不被截断，观察最多 96 次出手', () => {
  const c = sample()
  c.team = defaultConfig().team.map((x) => ({ ...x, def: 5000, hp: 30000 }))
  c.cycles = 5
  c.encounter!.waves = [[{ ...enemyPreset('3004010', 90), phaseHP: [1, 2e6] }]]
  const { steps, combat } = compare(c)
  const controller = steps.filter((s) => s.enemyId?.includes('/3004010/'))
  assert.ok(controller.length >= 2)
  assert.equal(controller[0].av, combat!.phases![0].av)
  assert.equal(controller[0].enemyId, controller[1].enemyId)
  assert.ok(controller[0].enemy)
  const fast = sample()
  fast.team.forEach((m) => (m.spd = 300))
  const long = compare({ ...fast, cycles: 10 })
  assert.equal(long.steps.length, 96)
  assert.ok(long.timeline.length > 96)
})
