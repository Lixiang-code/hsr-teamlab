import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeSummary } from '../src/engine/analysis'
import { solveAssignmentWithBudget } from '../src/engine/assignment'
import { BudgetTooShort, deadline } from '../src/engine/budget'
import { asConfig, demoBase, gradedPresets } from '../src/engine/choices'
import { searchWithBudget, type SearchRequest } from '../src/engine/search'
import { studyBlock, type StudyPart } from '../src/engine/studyBudget'

const decisions = gradedPresets()
const q: SearchRequest = {
  decision: decisions[0],
  scenes: [{ stage: 'avg-moc' }, { stage: 'avg-pf' }],
  input: demoBase(),
  goal: 'damage300',
  prune: true,
}
const split = {
  group: 'pf-2001-4',
  teams: decisions.slice(0, 2).map((d) => asConfig(q.input, d.options[0])),
}

// 用可控时钟模拟慢队和快队，真实结算在对应种子与编号取样。
function timed(ms: number) {
  let elapsed = 0
  const calls: StudyPart[] = []
  return {
    startTime: 0,
    now: () => elapsed,
    calls,
    execute: async (part: StudyPart) => {
      calls.push(part)
      const measured = studyBlock(part, () => performance.timeOrigin + elapsed)
      elapsed += ms * part.count
      return measured
    },
  }
}

test('多环境共享一份时间，首两场进入正式统计，导出样本数可逐项复算', async () => {
  const clock = timed(160)
  const result = await searchWithBudget(q, { seconds: 1 }, clock)
  assert.equal(result.screeningSkipped, true)
  const first = clock.calls.filter((c) => c.start === 0)
  assert.equal(first.length, 8)
  assert.ok(first.every((c) => c.count === 2))
  assert.ok(clock.calls.filter((c) => c.start > 0).every((c) => c.start === 2))
  for (const group of result.results) {
    assert.ok(group.simulations >= 8)
    assert.equal(group.rows.length, 4)
    const baseline = group.rows.find((row) => !row.index)!
    const other = group.rows.find((row) => row.index)!
    assert.ok(group.rows.every((r) => r.n === 2 && r.config.samples === r.n))
    const pair = analyzeSummary({ config: other.config, baseline: baseline.config })
    assert.equal(pair.report.damage300.mean, other.damage300)
    assert.equal(pair.delta300!.mean, other.diff!.mean)
    assert.equal(other.diff!.margin, (pair.delta300!.sd * 12.706205) / Math.sqrt(2))
  }
})

test('多环境初筛只用基础时段，复核共用补足时间并在每项十二场止步', async () => {
  const clock = timed(20)
  const budget = { seconds: 1 }
  const result = await searchWithBudget(q, budget, clock)
  const pilots = clock.calls.filter((c) => c.start === 600000)
  assert.equal(pilots.length, 8)
  assert.ok(pilots.every((c) => c.until === performance.timeOrigin + deadline(budget, 0)))
  assert.ok(
    clock.calls
      .filter((c) => c.start < 600000)
      .every((c) => c.until === performance.timeOrigin + deadline(budget, 0, true)),
  )
  assert.ok(clock.now() > 1000 && clock.now() < 3000)
  for (const group of result.results) {
    assert.ok(group.rows.every((row) => row.n === 12 && row.config.samples === 12))
    assert.equal(group.pilotStart, 600000)
    assert.equal(group.pilotSamples, 2)
  }
})

test('分队有余量时独立初筛，时间不足时只用同号样本，不把初筛报成独立复核', async () => {
  for (const ms of [40, 110]) {
    const clock = timed(ms)
    const result = await solveAssignmentWithBudget(split, { seconds: 1 }, clock)
    assert.ok(clock.now() <= 3000 + ms)
    assert.equal(result.pilotStart, ms === 40 ? 320000 : 0)
    const n = result.verificationSamples || result.pilotSamples
    assert.ok(n >= 2)
    if (ms === 40) {
      assert.equal(result.pilotSamples, 2)
      assert.equal(result.verificationSamples, 8)
      assert.equal(clock.calls.filter((c) => c.start === 320000).length, 4)
    } else {
      assert.equal(result.verificationSamples, 0)
      assert.match(result.reason, /仅供初筛/)
      assert.ok(result.pilotSamples > 2 && result.pilotSamples < 8)
    }
    for (const item of result.assignment) {
      assert.equal(item.config.samples, n)
      const report = analyzeSummary({ config: item.config }).report
      assert.equal(item.meanScore, report.stageScore!.mean)
      assert.equal(item.damage300, report.damage300.mean)
    }
  }
})

test('固定 1,000 档每个入选项足额复核，初筛独立且每项只跑两场', async () => {
  // 仅验证调度，不在单元测试中执行数千次实战。
  const sent: StudyPart[] = []
  let one: ReturnType<typeof studyBlock> | undefined
  const execute = async (part: StudyPart) => {
    sent.push(part)
    const x = (one ??= studyBlock({ ...part, count: 1 }))
    return { rows: Array(part.count).fill(x.rows[0]), policy: x.policy }
  }
  const result = await solveAssignmentWithBudget(split, { samples: 1000 }, { execute })
  assert.equal(result.pilotSamples, 2)
  assert.equal(result.verificationSamples, 1000)
  assert.equal(result.totals.samples.length, 1000)
  assert.equal(result.simulations, 2008)
  assert.equal(sent.filter((c) => c.start === 320000).length, 4)
  assert.ok(result.assignment.every((team) => team.config.samples === 1000))
})

test('预算在启动前耗尽时不额外试算', async () => {
  const clock = timed(10)
  await assert.rejects(
    searchWithBudget(q, { seconds: 2 }, { ...clock, startTime: -4000 }),
    BudgetTooShort,
  )
  assert.equal(clock.calls.length, 0)
})
