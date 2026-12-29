import assert from 'node:assert/strict'
import test from 'node:test'
import { configSchema, resolve } from '../src/engine/model'
import { lineups } from '../src/engine/lineups'
import { outlook } from '../src/engine/optimistic'
import { orderPoints, pickTimes, stepKeys } from '../src/engine/orderPoints'
import { type OrderStep } from '../src/engine/orderTrace'
import { checkFlip, compareOrders, searchOrder } from '../src/engine/orderStudy'
import { type OrderScore } from '../src/engine/orderTypes'
import { studyBlock } from '../src/engine/studyBudget'
import { buildParty } from '../src/engine/teamBench'
import { recordMember } from '../src/ui/manualChanges'
import { subKeys } from '../src/engine/relicTypes'
import { savedKit } from '../src/engine/relics'

const wolf = lineups.find((x) => x.id === 'wolf-aha')!
const current = () => buildParty(wolf, 'rating-moc', '高')
const step = (actor: number, av: number, extra: Partial<OrderStep> = {}): OrderStep => ({
  av,
  actor,
  wave: 1,
  from: 0,
  speeds: [160, 157],
  waits: [10000 / 160, 10000 / 157],
  foeWait: 10000 / 159,
  foeId: 'a',
  foe: '甲',
  ...(actor < 0 ? { enemyId: 'a', enemy: '甲' } : {}),
  ...extra,
})
test('从相对时刻反求队内、敌我交点，同时考虑给后手加速、让先手降速', () => {
  const steps = [step(0, 10000 / 160), step(-1, 10000 / 159), step(1, 10000 / 157)]
  const all = orderPoints(steps, ['输出', '辅助'], { scope: 'all' })
  assert.equal(all.length, 4)
  assert.deepEqual(all.map((x) => [x.kind, x.slot, Math.round(x.delta)]).sort(), [
    ['ally', 0, -3],
    ['ally', 1, 3],
    ['enemy', 0, -1],
    ['enemy', 1, 2],
  ])
  const faster = orderPoints(steps, ['输出', '辅助'], { scope: 'enemy', slot: 1 })
  assert.equal(faster.length, 1)
  assert.ok(faster[0].delta > 2 && faster[0].delta < 2.0001)
  assert.equal(faster[0].first, '甲')
  // 开场延后或提前后，即使面板不同也要用当下剩余路程。
  const offset = orderPoints(
    [step(0, 50, { from: 20, waits: [30, 31], speeds: [200, 175] }), step(1, 51)],
    ['输出', '辅助'],
    { scope: 'ally', slot: 1 },
  )
  assert.ok(Math.abs(offset[0].delta - 3.5) < 1e-5)
})
test('只以实际出手作为证据，换波或同名补位不冒充原敌方。同刻按事件先后，强拉归零跳过', () => {
  const first = step(0, 62.5, { waits: [62.5, 62.5], foeWait: 62.5 })
  const second = step(1, 62.5, { from: 62.5, waits: [100, 0] })
  const last = step(-1, 62.5, { from: 62.5, foeWait: 0 })
  const names = ['输出', '辅助']
  const points = orderPoints([first, second, last], names, { scope: 'enemy' })
  assert.equal(points.length, 2)
  assert.ok(points.every((x) => x.delta < 0 && x.delta > -1e-4))
  assert.equal(
    orderPoints([{ ...first, waits: [62.5, 100] }, second, last], names, { scope: 'enemy', slot: 1 })
      .length,
    0,
  )
  assert.equal(orderPoints([first, { ...last, wave: 2 }], names, { scope: 'enemy' }).length, 0)
  const replacement = { ...last, enemyId: 'b' }
  assert.deepEqual(pickTimes([first, replacement], stepKeys([last])), [null])
  assert.equal(orderPoints([first, replacement], names, { scope: 'enemy' }).length, 0)
  const count = { flips: 0, comparable: 0 }
  checkFlip(
    count,
    [
      [0, 12],
      [1, 12],
    ],
    [[2, 30], null],
    0,
  )
  checkFlip(
    count,
    [
      [0, 12],
      [1, 12],
    ],
    [
      [1, 21],
      [0, 21],
    ],
    1,
  )
  assert.deepEqual(count, {
    flips: 1,
    comparable: 1,
    witness: { sample: 1, originalFirst: 12, originalSecond: 12, earlier: 21, later: 21 },
  })
})
test('输出、计分、混沌、速通和未通关的比较口径互相独立', () => {
  const a: OrderScore = {
    damage300: 200,
    clearRate: 0.5,
    meanAV: 250,
    bestTurn: 0,
    bestAV: 250,
    bestScore: 3500,
    meanRemaining: 12,
  }
  const b: OrderScore = {
    damage300: 190,
    clearRate: 1,
    meanAV: 220,
    bestTurn: 1,
    bestAV: 220,
    bestScore: 3400,
    meanRemaining: 10,
  }
  for (const metric of ['moc', 'score', 'damage'] as const) assert.ok(compareOrders(a, b, metric) < 0)
  assert.ok(compareOrders(a, b, 'clear') > 0)
  assert.ok(compareOrders({ ...a, bestAV: null }, { ...b, bestAV: null }, 'clear') > 0)
  assert.equal(compareOrders(a, { ...a, clearRate: 1 }, 'clear'), 0)
  const raw = { ...a, bestAV: 163.9323988188233, damage300: 34954187 }
  const same = { ...a, bestAV: 163.93239881882326, damage300: 34954186.99999998 }
  assert.equal(compareOrders(same, raw, 'moc'), 0)
  assert.equal(compareOrders(same, raw, 'damage'), 0)
})
test('正式对照逐场复现，原配第 0 场复用，比较分块不携带乐观标志，换装可保存', async () => {
  const config = current(),
    original = structuredClone(config)
  const observed = new Map<string, number[]>()
  const report = await searchOrder(
    { config, scope: 'all' },
    { samples: 1000 },
    {
      maxSamples: 4,
      workers: 2,
      execute: async (part) => {
        assert.equal(outlook(part.config), undefined)
        const key = part.config.team.map((m) => m.spd).join(',')
        const ids = observed.get(key) ?? []
        for (let i = 0; i < part.count; i++) ids.push(part.start + i)
        observed.set(key, ids)
        return studyBlock(structuredClone(part))
      },
    },
  )
  assert.deepEqual(config, original)
  assert.equal(report.samples, 4)
  assert.equal(report.metric, 'damage')
  assert.ok(report.probes <= 12 && report.checked <= 4)
  assert.equal(observed.size, report.checked + 1)
  const base = config.team.map((m) => m.spd).join(',')
  for (const [key, ids] of observed)
    assert.deepEqual(ids.sort(), key === base ? [1, 2, 3] : [0, 1, 2, 3])
  assert.ok(report.options.length)
  const avg = (team: typeof config.team) =>
    studyBlock({
      config: { ...config, team },
      start: 0,
      count: 4,
      until: Infinity,
      focus: 0,
    }).rows.reduce((v, x) => v + x.damage300, 0) / 4
  assert.equal(report.baseline.damage300, avg(config.team))
  for (const opt of report.options) {
    const team = config.team.slice()
    const before = team[opt.slot]
    team[opt.slot] = recordMember(before, opt.member, subKeys)
    const settings = configSchema.parse(JSON.parse(JSON.stringify({ ...config, team })))
    const changed = settings.team[opt.slot]
    assert.ok(savedKit(changed))
    assert.equal(resolve(changed).spd, opt.after)
    assert.ok(changed.manualFields!.includes('spd'))
    assert.ok(opt.costs.every(({ key }) => changed.manualFields!.some((x) => x === key)))
    assert.equal(opt.confirmed.damage300, avg(settings.team))
    assert.ok(opt.firstTurn > 0 && opt.secondTurn > 0)
    assert.ok(opt.flips > 0 && opt.flips <= opt.comparable && opt.comparable <= report.samples)
    assert.ok(opt.witness.sample < report.samples)
  }
})
test('选择敌我关系只调指定人物，提交的方案有同敌人、同场、同波的换序证据', async () => {
  const config = buildParty(wolf, 'hall-1037-upper', '高')
  const r = await searchOrder({ config, scope: 'enemy', slot: 2 }, { samples: 1000 }, { maxSamples: 2 })
  assert.equal(r.metric, 'moc')
  assert.ok(r.options.length)
  for (const item of r.options) {
    assert.equal(item.slot, 2)
    assert.equal(item.kind, 'enemy')
    assert.ok(item.flips > 0)
    assert.ok(item.witness.originalFirst <= item.witness.originalSecond)
    assert.ok(item.witness.earlier <= item.witness.later)
  }
})
test('无敌人或没有可调整装备不硬凑候选，非法筛选及超出预算明确报错', async () => {
  const config = current()
  const r = await searchOrder(
    { config: { ...config, encounter: undefined }, scope: 'enemy' },
    { seconds: 2 },
  )
  assert.equal(r.probes, 0)
  assert.equal(r.optimistic, null)
  assert.equal(r.checked, 0)
  assert.deepEqual(r.options, [])
  await assert.rejects(searchOrder({ config, scope: 'all', slot: 5 }, { seconds: 2 }), /成员/)
  await assert.rejects(
    searchOrder({ config, scope: 'all' }, { seconds: 2 }, { startTime: 0, now: () => 5000 }),
    /时间不足/,
  )
})
