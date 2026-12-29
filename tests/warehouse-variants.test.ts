import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateWarehouse, warehouseTask, type PassiveInput } from '../scripts/boardWarehouse'
import type { shot, Shot } from '../scripts/boardRound'
import { ahaSpeed } from '../src/engine/elation'
import { configSchema, resolve, template, type Config } from '../src/engine/model'
import { scenarios } from '../src/engine/presets'
import { newMember } from '../src/engine/relics'
import { run } from '../src/engine/rotation'
import { publishedTargets } from '../src/engine/seasonTargets'
import { candidates } from '../src/engine/strategy'
import { benchGrades, benchModes } from '../src/engine/teamBench'
import { warehouseConfig, warehouse, type WarehouseChoice } from '../src/engine/warehouse'

const stage = publishedTargets().find((t) => t.mode === 'as')!.id
const line: PassiveInput['line'] = { id: 'test', team: ['1501', '1502', '8009', '1503'] }
const fielded: PassiveInput['line'] = { id: 'star', team: ['1506', '1502', '1511', '1503'] }
const base = { sample: 0, score: 2800, bestAV: 1200, bestTurn: null, damage300: 100 }
const tier = (grade: (typeof benchGrades)[number]) => benchGrades.indexOf(grade)
const testTask = (g: number, roster = line) =>
  warehouseTask({ line: roster, g, stage, roles: {}, ...(g !== tier('极高') && { base }) })
type Trial = { choice: Partial<WarehouseChoice>; sample: number; optimistic: boolean }
function fake(clock: number[], score: (trial: Trial) => number, damage?: (trial: Trial) => number) {
  const calls: Trial[] = []
  const play: typeof shot = (...args): Shot => {
    const [, , , , sample, , optimistic, rescue, boost, , probe] = args
    assert.ok(probe)
    assert.equal(rescue, undefined)
    assert.equal(boost, undefined)
    const trial = { choice: probe.choice, sample, optimistic: !!optimistic }
    calls.push(trial)
    if (clock.includes(sample)) probe.seen.add('aha')
    const points = score(trial)
    return {
      sample,
      score: points,
      bestAV: 4000 - points,
      bestTurn: null,
      damage300: damage?.(trial) ?? 100,
      intact: true,
      wipe: false,
      kills: 1,
    }
  }
  return { calls, play }
}

test('低配只有无专锥，中高各试无专锥和叠一，仅对发生计时的编号复测', () => {
  for (const grade of ['低', '中', '高'] as const) {
    const { calls, play } = fake([1, 4], ({ choice, sample, optimistic }) =>
      optimistic ? 3100 : choice.aha == null ? 2800 : 3200 + choice.aha * 100 + sample,
    )
    const result = evaluateWarehouse(testTask(tier(grade)), play)
    const ranks = grade === '低' ? [0] : [0, 1]
    assert.equal(result.winner, undefined)
    assert.equal(result.runs, 7 + ranks.length * 2)
    assert.deepEqual(
      calls.filter((c) => c.optimistic),
      [{ choice: {}, sample: 0, optimistic: true }],
    )
    assert.deepEqual(
      calls.filter((c) => c.choice.aha != null).map((c) => [c.choice.aha, c.sample]),
      ranks.flatMap((r) => [
        [r, 1],
        [r, 4],
      ]),
    )
    assert.deepEqual(
      result.extra?.map((v) => [v.choice, v.score, v.sample, v.passed, v.runs]),
      ranks.map((aha) => [{ moon: false, wall: false, aha }, 3204 + aha * 100, 4, 2, 6]),
    )
  }
})

test('顶配月茧和防火墙始终同时生效，只对比无专锥和叠五，保留整套六场及同号乐观', () => {
  const { calls, play } = fake([0, 1], ({ choice, sample }) =>
    sample > 1 ? 3000 : (choice.aha === 0 ? [3199, 3050] : [3100, 3599])[sample],
  )
  const result = evaluateWarehouse(testTask(tier('极高')), play)
  assert.equal(result.runs, 9)
  assert.ok(calls.every((t) => t.choice.moon && t.choice.wall))
  assert.deepEqual(
    calls.map((t) => t.choice.aha),
    [0, 0, 0, 0, 0, 0, 5, 5, 5],
  )
  assert.deepEqual(result.winner?.choice, { moon: true, wall: true, aha: 5 })
  assert.deepEqual(
    result.winner?.shots.map((s) => s.score),
    [3100, 3599, 3000, 3000, 3000, 3000],
  )
  assert.equal(result.winner?.optimistic.sample, 1)
  assert.equal(calls.at(-1)?.optimistic, true)
})

test('顶配输出靶用六场均伤选同一把光锥，不能用单场极值覆盖无光锥方案', () => {
  const { calls, play } = fake(
    [0, 1, 2, 3, 4, 5],
    () => 3100,
    ({ choice, sample }) => (choice.aha === 0 ? 200 : sample === 4 ? 999 : 10),
  )
  const plan = warehouseTask({ line, g: tier('极高'), stage: benchModes[0], roles: {} })
  const result = evaluateWarehouse(plan, play)
  assert.equal(result.runs, 13)
  assert.deepEqual(
    result.winner?.shots.map((s) => s.damage300),
    [200, 200, 200, 200, 200, 200],
  )
  assert.deepEqual(calls.at(-1), {
    choice: { moon: true, wall: true, aha: 0 },
    sample: 0,
    optimistic: true,
  })
})

test('无时刻计时或星神已上阵，均不追加专锥试算，旧基准不一致也不试', () => {
  for (const roster of [line, fielded]) {
    for (const g of [tier('低'), tier('中'), tier('高'), tier('极高')]) {
      const { play } = fake(roster === fielded ? [0, 1] : [], (t) => (t.optimistic ? 3200 : 2800))
      const r = evaluateWarehouse(testTask(g, roster), play)
      assert.equal(r.runs, 7)
      if (g === tier('极高')) {
        assert.equal(r.winner?.choice.aha, roster === fielded ? undefined : 0)
      } else assert.deepEqual(r.extra, [])
    }
  }
  const stale = fake([1], () => 2799)
  assert.deepEqual(evaluateWarehouse(testTask(tier('中')), stale.play), { runs: 6, skipped: 'stale' })
  const weak = fake([1], () => 2800)
  assert.deepEqual(evaluateWarehouse(testTask(tier('中')), weak.play), {
    runs: 7,
    skipped: 'not-qualified',
  })
})

function trace(c: Config, choice: Partial<WarehouseChoice>) {
  const cfg = warehouseConfig(c, choice)
  const team = cfg.team.map(resolve)
  const result = run(cfg, team, candidates(team, false)[0], 0, true)
  const moments = result.events.filter((e) => e.action === '阿哈结算')
  return { moments, observed: warehouse(cfg)!.seen.has('aha') }
}
const example = () => structuredClone(scenarios.find((s) => s.key === 'aha')!.config)
test('实战时刻基速依次为 80、94、106、114，开局固定时刻不改变自然时刻路程', () => {
  const c = example()
  for (const [aha, speed] of [
    [undefined, 80],
    [0, 94],
    [1, 106],
    [5, 114],
  ] as const) {
    const { moments, observed } = trace(c, { aha })
    assert.ok(observed)
    assert.equal(moments[0].av, 0)
    const expected = 10000 / ahaSpeed([134, 176, 151, 139], speed)
    assert.ok(Math.abs(moments[1].av - expected) < 1e-5, String(aha))
  }
  const quiet = example()
  quiet.encounter!.techniques = []
  quiet.team = ['1512', '1104', '1105', '1110'].map((id) => template(id, 120))
  const idle = trace(quiet, { aha: 5 })
  assert.equal(idle.observed, false)
  assert.equal(idle.moments.length, 0)
})

test('星神已上阵时沿用实际专锥基础速度，账号选项不能覆盖或重复计入', () => {
  const c = example()
  for (const rank of [1, 5]) {
    c.team[3] = { ...newMember('1511', '高'), cone: '23065', rank }
    assert.equal(resolve(c.team[3]).c.spd, rank === 1 ? 106 : 114)
    const actual = trace(c, {})
    assert.ok(actual.moments.length)
    assert.equal(actual.observed, false)
    assert.deepEqual(trace(c, { aha: rank === 1 ? 5 : 0 }), actual)
  }
})

test('回放配置经过 JSON 往返仍能复算选定的仓库技，探针标志不会随方案传递', () => {
  const options = { moon: true, wall: true, aha: 5 } as const
  const input = example()
  const transient = warehouseConfig(input, options)
  assert.deepEqual(JSON.parse(JSON.stringify(transient)), JSON.parse(JSON.stringify(input)))
  const stored = configSchema.parse(JSON.parse(JSON.stringify({ ...input, warehouse: options })))
  const units = stored.team.map(resolve)
  const policy = candidates(units, false)[0]
  assert.deepEqual(run(stored, units, policy, 0, true), run(transient, units, policy, 0, true))
  assert.equal(warehouse(stored), undefined)
})
