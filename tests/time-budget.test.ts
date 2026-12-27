import test from 'node:test'
import assert from 'node:assert/strict'
import {
  balancedTrials,
  defaultBudget,
  validBudget,
  deadline,
  BudgetTooShort,
  softTargets,
} from '../src/engine/budget'
import { clientTrials, computeTrial, type LocalTrial } from '../src/engine/clientTrials'
import { defaultConfig, defaultEncounter, resolve, querySchema, type Query } from '../src/engine/model'
import { analyzeSummary } from '../src/engine/analysis'
import { readFileSync } from 'node:fs'
import { damageExpectation } from '../src/engine/damageExpectation'
import { optimize } from '../src/engine/rotation'
import { scanComparison, scanPair, SCREEN_START } from '../src/engine/sweep'
import { estimate } from '../src/engine/estimate'
import { sampleBlock } from '../src/engine/samples'

test('限时整数 1–10，默认两秒，固定千场和单场独立', () => {
  assert.deepEqual(defaultBudget, { seconds: 2 })
  for (let i = 1; i <= 10; i++) assert.ok(validBudget({ seconds: i }))
  for (const t of [NaN, 0, 2.5, 11, Infinity, -1]) assert.ok(!validBudget({ seconds: t }))
  assert.ok(validBudget({ samples: 1000 }) && validBudget({ samples: 1 }))
  assert.equal(deadline({ samples: 1000 }, 1), Infinity)
})
async function timing(cost: number[], minSamples: number, seconds = 2, setup = 0) {
  let clock = setup
  const log: { k: number; from: number; n: number; until: number }[] = []
  const res = await balancedTrials(
    { seconds },
    cost.length,
    (k, from, n, until) => {
      log.push({ k, from, n, until })
      for (let i = 0; i < n; i++) {
        if (clock >= until) throw new BudgetTooShort()
        clock += cost[k]
      }
      return Array.from({ length: n }, (_, i) => from + i)
    },
    { startTime: 0, now: () => clock, minSamples },
  )
  for (const [i, v] of res.blocks.entries()) {
    assert.deepEqual(
      v.flat(),
      Array.from({ length: res.samples }, (_, i) => i),
    )
    const first = log.find((l) => l.k === i)!
    assert.equal(first.from, 0)
    assert.equal(first.n, 2)
  }
  return { ...res, log }
}
test('异速候选先各跑两场，同号等量，一次预算包含前置成本，不按队数重复计时', async () => {
  const { samples, elapsedMs, log } = await timing([10, 30], 32, 2, 200)
  assert.deepEqual(
    log.slice(0, 2).map((v) => v.k),
    [0, 1],
  )
  assert.ok(samples >= 40 && samples <= 45)
  assert.ok(elapsedMs > 1800 && elapsedMs <= 2000)
  assert.ok(log.filter((v) => v.from >= 32).every((v) => v.until <= 2000))
})
test('补时到软下限即停，仍达不到则只返回全部已配平的样本，不得给每队各加两秒', async () => {
  const slow = await timing([28, 36], 32, 1)
  assert.equal(slow.samples, 32)
  assert.equal(slow.elapsedMs, 2048)
  const limited = await timing([60, 75], 32, 1)
  assert.ok(limited.samples >= 20 && limited.samples < 32)
  assert.ok(limited.elapsedMs <= 3000)
  const fast = await timing([10, 12], 32, 1)
  assert.ok(fast.samples > 32 && fast.elapsedMs <= 1000)
  await assert.rejects(timing([800, 900], 32, 1), BudgetTooShort)
})
test('固定次数不按耗时删样本，小型测试和已有估算达标均能提前结束', async () => {
  let clock = 0
  const task = (i: number, k: number, n: number) => {
    clock += n * 100
    return n
  }
  const fixed = await balancedTrials({ samples: 1000 }, 2, task, {
    now: () => clock,
    minSamples: 32,
    enough: () => true,
  })
  assert.equal(fixed.samples, 1000)
  assert.equal(fixed.elapsedMs, 200000)
  const small = await balancedTrials({ seconds: 2 }, 1, task, { maxSamples: 3, now: () => clock })
  assert.equal(small.samples, 3)
  const enough = await balancedTrials({ seconds: 2 }, 1, task, {
    enough: (d) => d.samples >= 2,
    now: () => clock,
    minSamples: 32,
  })
  assert.equal(enough.samples, 2)
})
test('多线程只使用各队都完成的前缀，未完成的尾块不影响配对', async () => {
  let time = 0
  const r = await balancedTrials(
    { seconds: 2 },
    2,
    async (i, k, n) => {
      if (k > 0 && i === 1) {
        time = 2020
        throw new BudgetTooShort()
      }
      return [i, k, n]
    },
    { workers: 4, now: () => time },
  )
  assert.equal(r.samples, 2)
  assert.deepEqual(r.blocks, [[[0, 0, 2]], [[1, 0, 2]]])
})
const raw = (name: string): Query =>
  querySchema.parse(
    JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url), 'utf8')),
  )
const q: Query = { config: { ...defaultConfig(), strategy: 'auto', samples: 1, cycles: 1 } }
const local = async (t: LocalTrial) => computeTrial(t)
const quiet = () => {}
test('页面固定千场全部结算，旧队伍 samples 无效，结果可按实际次数复现', async () => {
  const r = await clientTrials(q, { samples: 1000 }, 0, false, 3, local, quiet)
  if (!('report' in r)) throw Error('未返回战报')
  assert.equal(r.report.n, 1000)
  assert.deepEqual(r, analyzeSummary({ config: { ...q.config, samples: 1000 } }))
})
test('解析只执行一次，条件期望分块合并与串行 1000 场精确相等，普通抽样沿用同号种子', async () => {
  const a = await clientTrials(
    raw('expectation'),
    { seconds: 2 },
    2,
    false,
    3,
    async () => {
      throw Error('解析不应抽样')
    },
    quiet,
  )
  if (!('sides' in a)) throw Error('未返回预估')
  assert.equal(a.sides[0].runs, 1)
  const b = await clientTrials(q, { samples: 1000 }, 2, false, 3, local, quiet)
  if (!('sides' in b)) throw Error('未返回预估')
  const c = q.config,
    units = c.team.map(resolve),
    p = optimize(c, units)
  const exact = damageExpectation(c, units, p, 1000)!
  assert.equal(exact.mode, 'conditional')
  for (const k of ['mean', 'meanSE', 'variance', 'by', 'sampled', 'integrated', 'runs'] as const)
    assert.deepEqual(b.sides[0][k], exact[k], k)
  for (const key of Object.keys(exact.damage300) as (keyof typeof exact.damage300)[])
    assert.equal(b.sides[0].damage300[key], exact.damage300[key], key)
  const combat = { ...c, encounter: defaultEncounter() }
  const v = await clientTrials({ config: combat }, { samples: 1000 }, 2, false, 3, local, quiet)
  const policy = optimize(combat, combat.team.map(resolve))
  assert.deepEqual(
    v,
    estimate({ config: combat }, 2, [{ policy, rows: sampleBlock(combat, policy, 0, 1000) }], 1000),
  )
})
test('配速时每档及原速都保留两场试跑，四场等量时与原服务扫描逐项相同', async () => {
  const c = raw('speed-silver').config
  const n = softTargets.speed
  const sample = async (t: LocalTrial) => {
    if (t.kind === 'samples' && t.start >= SCREEN_START + n) throw new BudgetTooShort()
    return computeTrial({ ...t, until: Infinity })
  }
  const scan = { slot: 0, min: 206, max: 207, step: 1 }
  const r = await clientTrials({ config: c, scan }, { seconds: 10 }, 0, false, 3, sample, quiet)
  if (!('report' in r)) throw Error('未返回配速')
  assert.equal(r.scanSamples, n)
  const expected = scanComparison(c, scan)
  assert.deepEqual(r.points, expected.points)
  assert.deepEqual(r.scanCurrent, expected.scanCurrent)
  const fast = raw('ratings-1').config
  const pair = { x: 0, y: 1, step: 1, radius: 2 }
  const other = await clientTrials({ config: fast, pair }, { seconds: 10 }, 0, false, 3, sample, quiet)
  if (!('report' in other)) throw Error('未返回配速')
  assert.deepEqual(other.pair, scanPair(fast, pair))
})

test('限时智能配速给各个速度与策略相同训练编号，正式样本独立，足量时与原选人和策略一致', async () => {
  const config = { ...q.config, strategy: 'smart' as const, encounter: defaultEncounter() }
  const scan = { slot: 0, min: 134, max: 136, step: 1 }
  const training = new Map<string, number[]>()
  const report = await clientTrials(
    { config, scan },
    { seconds: 10 },
    0,
    false,
    2,
    async (t) => {
      if (t.kind === 'train') {
        const key = JSON.stringify([t.config.team[0].spd, t.option])
        const a = training.get(key) ?? []
        a.push(...Array.from({ length: t.trials }, (_, i) => i + t.offset!))
        training.set(key, a)
        // 不让机器负载影响训练覆盖，检查每个候选实际收到的区间。
        return new Float64Array(t.trials)
      }
      if (t.start >= SCREEN_START + 4) throw new BudgetTooShort()
      return computeTrial({ ...t, until: Infinity })
    },
    quiet,
  )
  if (!('report' in report)) throw Error('缺少配速统计')
  assert.equal(report.speedTraining, 12)
  assert.equal(report.scanSamples, 4)
  assert.ok(training.size > 3)
  for (const seq of training.values())
    assert.deepEqual(
      seq,
      Array.from({ length: 12 }, (_, i) => i),
    )
  const { trainingPlan, trainOption } = await import('../src/engine/rotation')
  const units = config.team.map(resolve),
    plan = trainingPlan(config, units)
  const option = plan.options[0]
  const reference = trainOption(config, units, option, plan.trials, plan.health)
  const values = computeTrial({
    kind: 'train',
    config,
    option,
    trials: plan.trials,
    until: Infinity,
    health: plan.health,
    offset: 0,
  })
  assert.ok(values instanceof Float64Array)
  assert.equal(
    values.reduce((s, x) => s + x, 0),
    reference,
  )
})
test('限时到达后可以在战斗中停止，无法完成的尾块不参与配对', () => {
  const c = { ...q.config, encounter: defaultEncounter() }
  const team = c.team.map(resolve),
    policy = optimize(c, team)
  let checks = 0
  assert.throws(
    () =>
      sampleBlock(c, policy, 0, 1, {
        guard: () => {
          if (++checks === 3) throw new BudgetTooShort()
        },
      }),
    BudgetTooShort,
  )
  assert.equal(checks, 3)
})
