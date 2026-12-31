import assert from 'node:assert/strict'
import test from 'node:test'
import {
  better,
  evaluateOrder,
  orderKey,
  orderBest,
  orderPriority,
  orderRunLimit,
  orderSchema,
  type OrderCache,
  type OrderTask,
} from '../scripts/boardOrder'
import { tuneBoard, type BoardPart } from '../scripts/boardOrderFeed'
import { type Shot, type Spec } from '../scripts/boardRound'
import { lineupById } from '../src/engine/lineups'
import { teamOutfits } from '../src/engine/benchKits'
import { orderToken } from '../src/engine/boardOrderGear'
import { benchModes, benchSamples, pressureStages } from '../src/engine/teamBench'
import { seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonRow } from '../src/engine/seasonRanking'
import type { OrderStep } from '../src/engine/orderTrace'

const line = lineupById.get('wolf-aha')!
const origin = teamOutfits(line, '高')[0]
const roles = { ...origin, $order: orderToken('1503', -3.3) }
const mode = 'as-3023-4-1'
const t = seasonTargets.find((x) => x.id === mode)!
const formal = (sample: number, damage300 = 105, bestAV = 103): Shot => ({
  sample,
  damage300,
  bestAV,
  bestTurn: null,
  score: 4000 - Math.ceil(bestAV),
  intact: true,
  wipe: false,
  kills: 1,
  role: [damage300, 0, 0, 0, 0, 0, 0, 0, damage300, bestAV],
})
const six = () => Array.from({ length: benchSamples }, (_, i) => formal(i, 105, i === 3 ? 92 : 103))
const cache = (): OrderCache => ({ records: {}, schema: orderSchema })
function make(data = cache(), pending = false) {
  const s: Spec = { line, g: 1, index: 1, options: [origin] }
  const base = { bestAV: 100, zero: 0, clear: 6, flawless: 6, meanAV: 100, wipe: 0, sample: 2 }
  const p: BoardPart = {
    modes: benchModes.map(() => ({
      front: 100,
      baseFront: 80,
      high: 120,
      low: 80,
      alive: 6,
      kills: 2,
      sprint: base,
    })),
    pressure: pressureStages.map(() => ({ ...base, bestTurn: 0, turnAV: 100 })),
    picks: Array(10).fill(0),
    tested: 1,
    candidates: 1,
    values: [Array(12).fill(100)],
    pending,
  }
  const parts = new Map<string, BoardPart[]>()
  parts.set(line.id, [p, p])
  const row: SeasonRow = {
    ...formal(2, 100, 100),
    id: line.id,
    roles: origin,
    candidates: 1,
    clear: 6,
    flawless: 6,
    zero: 0,
    choice: 'sample',
  }
  const rows = [[], [row]]
  const result = tuneBoard(
    'job',
    [s],
    parts,
    [{ t, rows }],
    { [mode]: { complete: true, total: 1, done: 1, engine: 'previous' } },
    data,
  )
  return { s, p, row, current: rows[1][0], ...result }
}

test('先排各关胜者，输出与速通独立，待测不参与；相同装配跨目标只追加一次，保持原分母和标尺', () => {
  const { plan } = make()
  assert.equal(plan.tasks.length, 9)
  assert.equal(plan.tasks[0].stage, mode)
  assert.equal(make(cache(), true).plan.tasks.length, 0)
  const data = cache()
  for (const task of plan.tasks.slice(0, 2)) {
    const shots = six()
    data.records[task.key] = {
      runs: 12,
      winner: { shots, roles, optimistic: task.replay ? formal(3) : undefined },
    }
  }
  const task = plan.tasks.find((x) => x.stage === 'sprint-pf')!
  data.records[task.key] = {
    runs: 12,
    winner: { shots: six().map((s) => ({ ...s, limit: 600, progress: 1 })), roles },
  }
  const run = make(data)
  assert.deepEqual(run.plan, plan)
  assert.deepEqual(run.progress, { orderTotal: 9, orderWins: 3, orderDone: 3 })
  assert.equal(run.orders.length, 1)
  assert.deepEqual(run.s.options, [origin, roles])
  assert.deepEqual(run.p.picks, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0])
  assert.equal(run.p.values[1]?.filter((v) => v !== null).length, 2)
  assert.equal(run.p.roles?.get(8)?.length, 6)
  assert.equal(run.p.roles?.get(13)?.length, 6)
  assert.equal(run.p.modes[0].front, 105)
  assert.equal(run.p.modes[0].baseFront, 80)
  assert.equal(run.p.modes[0].sprint.bestAV, 100)
  assert.equal(run.p.modes[1].front, 100)
  assert.equal(run.p.modes[1].sprint.bestAV, 92)
  assert.equal(run.row.score, 3900)
  assert.equal(run.current.score, 3908)
  assert.equal(run.current.trials?.length, 6)
  assert.equal(run.current.sample, 3)
  assert.equal(run.current.optimistic?.optimisticSample, 3)
  assert.equal(run.current.choice, 'sample')
})
test('缺号、欠血、换星魂、乐观串号、无贡献和浮点误差都不能替换正式成绩', () => {
  const data = cache()
  for (const [i, task] of make().plan.tasks.entries()) {
    const w = { roles: { ...roles }, shots: six(), optimistic: formal(1) }
    if (i === 1) w.shots.pop()
    if (i === 2) w.shots[0].sample = 2
    if (i === 3) w.shots[1].survivalDebt = { limit: 1, exceeded: false, peak: 0, remaining: 0 }
    if (i === 4) delete w.shots[4].role
    if (i > 4) Object.assign(w.roles, { '#1503': '6' })
    data.records[task.key] = { runs: 12, winner: w }
  }
  const result = make(data)
  assert.equal(result.orders.length, 0)
  assert.equal(result.current, result.row)
  assert.equal(result.progress.orderWins, 0)
  assert.equal(better([100000000 + 1e-7], [100000000]), false)
  assert.equal(
    better(
      orderPriority('sprint-as', { ...formal(0), bestAV: null, progress: 0.9 }),
      orderPriority('sprint-as', { ...formal(0), bestAV: null, progress: 0.8 }),
    ),
    true,
  )
})
test('任务指纹绑定角色、增益、分金、版本及原成绩，忽略名次、对象键序和发布批次', () => {
  const task = make().plan.tasks[0]
  const key = (change: Partial<OrderTask>) => orderKey(line, { ...task, ...change })
  assert.equal(
    key({ rank: 15, roles: Object.fromEntries(Object.entries(task.roles).reverse()) }),
    task.key,
  )
  for (const x of [
    { sample: 1 },
    { choice: 'changed' },
    { replay: 'new' },
    { priority: [4] },
    { roles: { ...task.roles, '#1503': '6' } },
  ])
    assert.notEqual(key(x), task.key)
})
test('同号降分但确实换序，补测能找到其它编号的提升。每套同号只打一次，乐观不直接上榜', async () => {
  const task = make().plan.tasks[0]
  const seen = new Set<string>()
  function step(actor: number, av: number): OrderStep {
    return {
      actor,
      av,
      from: 0,
      wave: 1,
      speeds: [150, 150, 150, 150],
      waits: [70, 70.1, 80, 90],
      foeWait: Infinity,
    }
  }
  const record = await evaluateOrder(task, (_l, _g, o, _stage, at, _c, opt, _rescue, _boost, tr) => {
    const k = [o.$order, at, opt].join('/')
    assert.ok(!seen.has(k), k)
    seen.add(k)
    if (tr) tr.steps.push(...(o.$order ? [step(1, 69), step(0, 70)] : [step(0, 70), step(1, 70.1)]))
    return formal(at, 105, o.$order ? (at === 4 ? 65 : 104) : 100)
  })
  assert.ok(record.runs <= orderRunLimit)
  assert.equal(record.runs, seen.size)
  assert.equal(record.winner?.shots.length, 6)
  assert.equal(record.winner?.shots[4].bestAV, 65)
  assert.equal(record.winner?.optimistic?.sample, 4)
  const changed = await evaluateOrder(task, () => formal(2, 120, 101))
  assert.deepEqual(changed, { runs: 1, skipped: 'baseline' })
  const none = await evaluateOrder(task, () => formal(2, 120, 100))
  assert.deepEqual(none, { runs: 1, skipped: 'no-crossing' })
})

test('速通正式榜与仓库技严格同号，即便通关时间只差浮点尾数', () => {
  const a = { ...formal(3, 105, 52.02754478066098), limit: 600, progress: 1 }
  const b = { ...formal(4, 105, 52.027544780660975), limit: 600, progress: 1 }
  assert.equal(better(orderPriority('sprint-as', b), orderPriority('sprint-as', a)), false)
  assert.equal(orderBest('sprint-as', [a, b]), b)
  assert.equal(orderBest('sprint-as', [a, { ...a, sample: 4 }]), a)
  const failed = { ...a, bestAV: null, progress: 0.8 }
  const further = { ...failed, sample: 4, progress: 0.8000000000000002 }
  assert.equal(orderBest('sprint-pf', [failed, further]), further)
  assert.equal(orderBest('sprint-pf', [further, a]), a)
})
