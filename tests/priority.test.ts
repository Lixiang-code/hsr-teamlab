import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  resolve,
  template,
  type Member,
  type Config,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { ActionOrder, nextPoint } from '../src/engine/turns'

function fixture(gaps: number[], speed = gaps.map(() => 100)) {
  const states = gaps.map((gap) => ({ gap }))
  const alive = states.map(() => true)
  const order = new ActionOrder(
    states,
    (i) => speed[i],
    (i) => alive[i],
  )
  const next = (enemy = Infinity, summon = Infinity) =>
    order.next(
      states.map((s, i) => s.gap / speed[i]),
      enemy,
      summon,
    )
  // 只消费当前 AV 已就绪的角色，下一次普通行动重置其路程。
  function take() {
    const point = next()
    assert.equal(point.kind, 'turn')
    assert.equal(point.delta, 0)
    states[point.slot].gap = 10000
    return point.slot
  }
  return { order, states, alive, speed, next, take }
}

test('自然同刻以我方站位排序，排在同刻神君与敌方之前，仍兼容旧的指定优先槽', () => {
  assert.deepEqual(nextPoint([10, 10, 20], 10, 10), { kind: 'turn', slot: 0, delta: 10 })
  assert.deepEqual(nextPoint([0, 0, 0, 20], 0, 0, 2), { kind: 'turn', slot: 2, delta: 0 })
  assert.deepEqual(nextPoint([0, 2], 0, 0, 1), { kind: 'turn', slot: 0, delta: 0 })
  assert.equal(nextPoint([Infinity, Infinity], 4, 4).kind, 'summon')
  assert.equal(nextPoint([Infinity, Infinity], 3, 4).kind, 'enemy')
  assert.equal(nextPoint([], Infinity, Infinity).delta, Infinity)
})

test('显示到小数点后三位相同的时间仍按完整 AV 竞争，数值噪声才视为同刻', () => {
  assert.equal(nextPoint([80, 80 - 1e-9], 100, 100).slot, 1)
  assert.equal(nextPoint([80, 80 - 1e-9], 80 - 2e-9, 90).kind, 'enemy')
  assert.equal(nextPoint([80, 80 - 1e-9], 90, 80 - 2e-9).kind, 'summon')
  assert.equal(nextPoint([0.1 + 0.2, 0.3], Infinity, Infinity).slot, 0)
  const { order, take } = fixture([1500.000001, 1500])
  assert.deepEqual(order.advanceAll(16), [1, 0])
  assert.equal(take(), 1)
})

test('舞舞舞同一次全队提前保留拉前的行动值顺序，不按路程、站位或之后变速重排', () => {
  const { order, states, speed, take } = fixture([1800, 900, 2200, 5000], [120, 100, 200, 150])
  // 施放前 AV 依次为 15、9、11、33.333…，前三人同时归零。
  assert.deepEqual(order.advanceAll(24), [1, 2, 0])
  assert.deepEqual(
    states.map((s) => s.gap),
    [0, 0, 0, 2600],
  )
  speed[1] = 40
  speed[0] = 250
  assert.deepEqual([take(), take(), take()], [1, 2, 0])
  assert.equal(order.currentNext(-1), 3)
})

test('四人全部归零时对 24 种站位排列逐一核对，重复查询不改变队列', () => {
  let cases = 0
  function check(ordering: number[], rest: number[]) {
    if (rest.length) {
      for (const i of rest)
        check(
          [...ordering, i],
          rest.filter((j) => i !== j),
        )
      return
    }
    const speeds = [110, 130, 145, 120]
    const gaps = speeds.map((v, i) => v * (5 + ordering.indexOf(i) * 3))
    const { order, take } = fixture(gaps, speeds)
    assert.deepEqual(order.advanceAll(24), ordering)
    assert.equal(order.currentNext(ordering[0]), ordering[1])
    assert.equal(order.currentNext(ordering[1]), ordering[0])
    assert.equal(order.currentNext(ordering[0]), ordering[1])
    assert.deepEqual(
      Array.from({ length: 4 }, () => take()),
      ordering,
    )
    cases++
  }
  check([], [0, 1, 2, 3])
  assert.equal(cases, 24)
})

test('群拉前 AV 相同按站位，群拉后相同且仍需等待也按自然同刻处理', () => {
  const a = fixture([1200, 1600, 2400], [100, 200, 200])
  assert.deepEqual(a.order.advanceAll(24), [1, 0, 2])
  assert.deepEqual([a.take(), a.take(), a.take()], [1, 0, 2])
  const b = fixture([2600, 3600], [100, 200])
  assert.equal(b.order.currentNext(-1), 1)
  assert.deepEqual(b.order.advanceAll(16), [])
  assert.deepEqual(b.next(), { kind: 'turn', slot: 0, delta: 10 })
  b.speed[1] = 250
  assert.deepEqual(b.next(), { kind: 'turn', slot: 1, delta: 8 })
})

test('分别拉到零的多个单位后拉先动，其后仍保留同刻的自然行动', () => {
  const { order, take } = fixture([0, 1000, 2000, 3000])
  order.pull(2)
  order.advance(3, 30)
  order.pull(1)
  assert.deepEqual([take(), take(), take(), take()], [1, 3, 2, 0])
})

test('同刻单拉和群拉各自成批，零路程不重复记账，多个已就绪角色不会丢失', () => {
  const { order, states, take } = fixture([1800, 900, 2200, 5000], [120, 100, 200, 150])
  order.advanceAll(24)
  order.pull(3)
  order.advance(0, 25)
  order.pull(2)
  assert.deepEqual([take(), take(), take(), take()], [3, 1, 2, 0])
  assert.deepEqual(
    states.map((s) => s.gap),
    [10000, 10000, 10000, 10000],
  )
})

test('被延后者让出优先位置，后续新拉条可再次归零，延后路程不截断', () => {
  const { order, states, take, next } = fixture([0, 2000, 10000])
  order.pull(1)
  order.advance(1, -8)
  assert.equal(take(), 0)
  assert.deepEqual(next(), { kind: 'turn', slot: 1, delta: 8 })
  order.advance(2, -20)
  assert.equal(states[2].gap, 12000)
  order.advance(2, 100)
  assert.equal(states[2].gap, 2000)
  order.advance(1, 8)
  order.pull(2)
  assert.deepEqual([take(), take()], [2, 1])
})

test('延后撤销旧顺位，等待时间归零时按实时队列重新判断', () => {
  const { order, states, take, next } = fixture([1000, 2000, 1000])
  order.pull(2)
  order.advance(2, -10)
  assert.deepEqual(next(), { kind: 'turn', slot: 0, delta: 10 })
  // 过 10 AV 后，0 和 2 自然同时到达。
  for (const s of states) s.gap = Math.max(0, s.gap - 1000)
  assert.deepEqual([take(), take()], [0, 2])
})

test('已倒下的队员不参加群拉或自然排序，复活不会重新得到已撤销的优先权', () => {
  const { order, alive, states, next, take } = fixture([0, 1000, 1000, 1000])
  order.pull(3)
  order.pull(2)
  alive[2] = false
  alive[1] = false
  order.remove(2)
  order.pull(1)
  assert.deepEqual(order.advanceAll(24), [])
  assert.equal(states[1].gap, 1000)
  assert.equal(take(), 3)
  alive[2] = true
  assert.equal(take(), 0)
  alive.fill(false)
  assert.equal(next(6, 8).kind, 'enemy')
  assert.equal(order.currentNext(-1), -1)
})

test('出手前自身已在零点，出手后按下一圈满路程接受全队提前', () => {
  const before = fixture([0, 5000])
  assert.deepEqual(before.order.advanceAll(24), [])
  assert.deepEqual(
    before.states.map((s) => s.gap),
    [0, 2600],
  )
  before.states[0].gap = 10000
  const after = fixture([0, 5000])
  after.states[0].gap = 10000
  after.order.advanceAll(24)
  assert.deepEqual(
    after.states.map((s) => s.gap),
    [7600, 2600],
  )
  assert.equal(before.order.currentNext(1), 0)
  assert.equal(after.order.currentNext(1), 0)
})

test('战技结束时立即选择下一名友方，后续超车不转移既定目标，也不抢占神君或敌方时点', () => {
  const { order, next, alive } = fixture([10000, 5000, 6000, 9000])
  const target = order.currentNext(0)
  assert.equal(target, 1)
  assert.equal(next(2, 3).kind, 'enemy')
  assert.equal(next(3, 2).kind, 'summon')
  order.advance(2, 25)
  assert.equal(order.currentNext(0), 2)
  assert.equal(target, 1)
  order.pull(3)
  assert.equal(order.currentNext(0), 3)
  assert.equal(order.currentNext(3), 2)
  assert.deepEqual(next(0, 0), { kind: 'turn', slot: 3, delta: 0 })
  alive[1] = alive[2] = alive[3] = false
  assert.equal(order.currentNext(0), -1)
})

function dance(start: number) {
  const cfg = defaultConfig()
  Object.assign(cfg, { strategy: 'auto', cycles: 1, sp: 5, enemySpd: 1 })
  cfg.team = ['1105', '1211', '1202', '1003'].map((id, i) => ({
    ...template(id, [100, 110, 13, 120][i]),
    start: 0,
    err: 100,
  }))
  // 停云采用装备模式，基础速度 112 + 13 = 125。三位队友在她一动时都能被叠五拉到零。
  Object.assign(cfg.team[2], { mode: 'gear', cone: '21018', rank: 5, err: 0, start })
  const team = cfg.team.map(resolve)
  assert.equal(team[2].spd, 125)
  return run(configSchema.parse(cfg), team, candidates(team, false)[0], 0, true)
}

test('停云携带叠五舞舞舞，回合初回能后先开大与战技后开大产生不同的下一动时间', () => {
  for (const [start, actions, gap] of [
    [97, ['终结技', '战技'], 10000],
    [80, ['战技', '终结技'], 7600],
  ] as const) {
    const { timeline, events } = dance(start)
    const turns = timeline.filter((t) => t.kind === 'turn')
    const caster = turns.filter((t) => t.owner === '停云')
    assert.equal(caster.length, 2)
    assert.deepEqual(
      events.slice(caster[0].start, caster[0].end).map((e) => e.action),
      actions,
    )
    assert.equal(caster[0].av, 80)
    assert.ok(Math.abs(caster[1].av - (80 + gap / (125 + 112 * 0.2))) < 1e-9)
    assert.deepEqual(
      turns.filter((t) => t.av === 80).map((t) => t.owner),
      ['停云', '姬子', '白露', '娜塔莎'],
    )
    const detail = caster[0].stages.find((s) => s.label === '群体提前')
    assert.ok(detail)
    assert.ok(detail.note.includes('24%'))
    assert.match(detail.note, /姬子.*白露.*娜塔莎/)
    assert.ok(turns.every((t) => t.av === 80 || t.av === caster[1].av))
    assert.equal(caster[0].stages.at(-1)?.label, '离开行动')
  }
})

const panel = (id: string, spd: number, start = 0): Member => ({
  ...template(id, spd),
  cone: '',
  atk: 1000,
  crit: 0,
  cd: 0,
  bonus: 0,
  start,
  err: 100,
})
const harmony = (id: string, spd: number, cone: string, extra: Partial<Member> = {}): Member => ({
  ...panel(id, spd),
  mode: 'gear',
  cone,
  rank: 1,
  err: 0,
  ...extra,
})
function coneRun(team: Member[], extra: Partial<Config> = {}) {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    strategy: 'auto',
    cycles: 2,
    sp: 4,
    enemyLevel: 80,
    enemySpd: 1,
    team,
    ...extra,
  })
  const units = cfg.team.map(resolve)
  return run(cfg, units, candidates(units, false)[0], 0, true)
}
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `实算 ${actual}，预期 ${expected}`)
}

test('过往未来与但战斗还未结束均在战技后锁定目标，随后插入的素裳终结技不能转移增伤', () => {
  for (const [id, rank, pct] of [
    ['21025', 1, 16],
    ['21025', 5, 32],
    ['23003', 1, 30],
    ['23003', 5, 50],
  ] as const) {
    const result = coneRun([
      harmony('1202', 13, id, { start: 80, rank }),
      panel('1105', 100),
      panel('1206', 90, 75),
      panel('1211', 1),
    ])
    const first = result.timeline[1]
    const locked = first.stages.findIndex((s) => s.label === '锁定光锥目标')
    assert.ok(locked >= 0)
    assert.ok(first.stages[locked].note.includes('娜塔莎'))
    assert.ok(locked < first.stages.findIndex((s) => s.label === '插入终结技'))
    assert.deepEqual(
      result.events.slice(0, 4).map((e) => [e.name, e.action]),
      [
        ['停云', '战技'],
        ['停云', '终结技'],
        ['素裳', '终结技'],
        ['素裳', '战技'],
      ],
    )
    // 战技施放完毕时，娜塔莎还需 20 AV，比素裳更早。素裳随后在同一时点接到充能并超车。
    for (const e of result.events.slice(0, 4)) near(e.av, 80)
    const [initial, following] = result.events.filter((e) => e.name === '娜塔莎')
    near(initial.av, 100)
    near(initial.damage, 1000 * (1 + pct / 100) * 0.45)
    near(following.damage, 1000 * 0.45)
  }
})

test('布洛妮娅先拉条再选光锥受益者，主输出优先于同时自然到零的其他队友', () => {
  const result = coneRun([
    harmony('1101', 26, '21025'),
    panel('1105', 125),
    panel('1003', 1),
    panel('1211', 1),
  ])
  const [bronya, himeko, natasha] = result.events
  assert.deepEqual([bronya.name, himeko.name, natasha.name], ['布洛妮娅', '姬子', '娜塔莎'])
  for (const e of [bronya, himeko, natasha]) near(e.av, 80)
  near(himeko.damage, 1000 * 2 * (1 + 0.66 + 0.1 + 0.16) * 0.45)
  near(natasha.damage, 1000 * (1 + 0.1) * 0.45)
})

test('停云先锁定队友，风套艾丝妲再超车施放战技，两名穿戴者可以给同一人叠加增伤', () => {
  for (const [asta, tingyun] of [
    ['23003', '21025'],
    ['21025', '23003'],
  ]) {
    const result = coneRun([
      harmony('1009', 0, asta, { set1: '110', set2: '110', start: 60 }),
      harmony('1202', 13, tingyun, { start: 80 }),
      panel('1105', 112),
      panel('1211', 1),
    ])
    const [a, b, c] = result.events.filter((e) => e.name === '娜塔莎')
    // 80 AV 时娜塔莎剩余 1040 路程，随后获得 50 固定速度。此前两个来源都已锁定她。
    near(a.av, 80 + 1040 / 162)
    near(a.damage, 1000 * (1 + 0.16 + 0.3) * 0.45)
    near(b.damage, 1000 * (1 + (asta === '23003' ? 0.3 : 0.16)) * 0.45)
    near(c.damage, 1000 * 0.45)
  }
})

test('但战斗还未结束在对友方使用的第 1、3、5 次终结技回点，溢出仍计次数', () => {
  for (const initial of [2, 5]) {
    const result = coneRun(
      [
        harmony('1101', 51, '23003', { start: 100, err: 200 }),
        panel('1105', 1),
        panel('1003', 90),
        panel('1211', 1),
      ],
      { cycles: 8, sp: initial },
    )
    let count = 0
    for (const [idx, e] of result.events.entries()) {
      if (e.slot !== 0 || e.action !== '终结技') continue
      const before = result.events[idx - 1]?.sp ?? initial
      count++
      assert.equal(e.sp, Math.min(5, before + (count % 2)))
    }
    assert.ok(count >= 5)
    const refunds = result.timeline.flatMap((t) => t.stages).filter((s) => s.label === '光锥回点')
    assert.equal(refunds.length, Math.ceil(count / 2))
  }
})

test('驭空攻击敌方的终结技及过往未来均不恢复战技点', () => {
  for (const [id, cone] of [
    ['1207', '23003'],
    ['1101', '21025'],
  ]) {
    const result = coneRun([
      harmony(id, 5, cone, { start: 100 }),
      panel('1105', 1),
      panel('1003', 90),
      panel('1211', 1),
    ])
    const event = result.events[0]
    assert.deepEqual([event.action, event.av, event.sp], ['终结技', 0, 4])
    assert.ok(!result.timeline[0].stages.some((s) => s.label === '光锥回点'))
  }
})
