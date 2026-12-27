import assert from 'node:assert/strict'
import test from 'node:test'
import { analyze, analyzeSummary } from '../src/engine/analysis'
import { estimate } from '../src/engine/estimate'
import { stageConfig } from '../src/engine/hall'
import { defaultConfig, defaultEncounter, resolve, type Config } from '../src/engine/model'
import { createOutcome } from '../src/engine/outcome'
import { optimize } from '../src/engine/rotation'
import { sampleBlock } from '../src/engine/samples'
import { stageSetup } from '../src/engine/stageSetup'

const base: Config = { ...defaultConfig(), strategy: 'auto', samples: 2 }
const custom = { ...base, encounter: defaultEncounter() }
const moc = stageConfig(base, 'upper', { season: '1009', floor: 1 })
type Sample = Parameters<NonNullable<ReturnType<typeof createOutcome>>['add']>[1]
function sample(clearAV: number | null, spentCycles: number, patch: Partial<Sample> = {}): Sample {
  return {
    clearAV,
    spentCycles,
    alive: true,
    defeat: false,
    remainingHP: clearAV == null ? 500 : 0,
    endAV: clearAV ?? 900,
    ...patch,
  }
}

test('固定靶与锁血评分靶没有胜负，有限血通用靶、速通靶、虚构和末日可以清场但不计 0T', () => {
  assert.equal(createOutcome(base), undefined)
  for (const mode of ['moc', 'pf', 'as', 'king'])
    assert.equal(createOutcome(stageSetup(base, 'rating-' + mode)), undefined)
  for (const cfg of [
    custom,
    ...['avg-moc', 'avg-king', 'sprint-moc', 'sprint-king', 'pf-2001-4-upper', 'as-3022-4-1'].map(
      (id) => stageSetup(base, id),
    ),
  ]) {
    const acc = createOutcome(cfg)!
    acc.add(0, sample(0, 0))
    const result = acc.finish()
    assert.equal(result.clears, 1)
    assert.equal(result.meanAV, 0)
    assert.equal(result.medianAV, 0)
    assert.equal(result.fastest?.av, 0)
    assert.equal(result.zero, undefined)
    assert.equal(result.failure, undefined)
  }
})

test('混沌按实际耗轮统计 0T，最快通关和最少耗轮可以来自不同场次', () => {
  const acc = createOutcome(moc)!
  // 第一波 160、第二波 20 已耗一轮。两波各 130 反而是 0T。
  acc.add(0, sample(180, 1))
  acc.add(1, sample(299, 0, { alive: false }))
  acc.add(2, sample(260, 0))
  acc.add(3, sample(210, 1))
  acc.add(4, sample(null, 0, { alive: false, defeat: true, endAV: 70 }))
  const result = acc.finish()
  assert.equal(result.samples, 5)
  assert.equal(result.clears, 4)
  assert.equal(result.flawless, 3)
  assert.equal(result.wipes, 1)
  assert.equal(result.timeouts, 0)
  assert.deepEqual(result.fastest, { index: 0, av: 180, cycles: 1 })
  assert.deepEqual(result.bestTurn, { index: 2, av: 260, cycles: 0 })
  assert.equal(result.meanAV, 237.25)
  assert.equal(result.medianAV, 235)
  assert.equal(result.zero?.rule, 'moc')
  assert.equal(result.zero?.clears, 2)
  assert.equal(result.zero?.earlyDefeats, 1)
  assert.deepEqual(result.zero?.fastest, result.bestTurn)
  assert.equal(result.zero?.meanAV, 279.5)
  assert.equal(result.zero?.medianAV, 279.5)
  assert.equal(result.zero?.miss, undefined)
})

test('普通王棋、绝境和骑士的 0T 窗口不包含恰好 300 AV 的通关', () => {
  for (const id of ['king-48-normal', 'king-48-plight', 'peak-12-1']) {
    const acc = createOutcome(stageSetup(base, id))!
    acc.add(0, sample(300, 1))
    acc.add(1, sample(299.5, 0))
    acc.add(2, sample(380, 1))
    const result = acc.finish()
    assert.equal(result.clears, 3)
    assert.equal(result.medianAV, 300)
    assert.equal(result.zero?.rule, 'peak')
    assert.equal(result.zero?.clears, 1)
    assert.equal(result.zero?.fastest?.index, 1)
    assert.equal(result.zero?.meanAV, 299.5)
    assert.equal(result.zero?.medianAV, 299.5)
  }
})

test('失败按首领剩余绝对生命取最近一场，同值取较早编号，0T 窗口另计未达标记录', () => {
  const acc = createOutcome(stageSetup(base, 'king-48-normal'))!
  const boss = (remaining: number, total: number, phase: number) => ({
    remaining,
    total,
    phase,
    phases: 3,
  })
  acc.add(
    2,
    sample(null, 6, {
      bossProgress: boss(100, 1000, 3),
      bossAtZero: boss(400, 1000, 2),
    }),
  )
  // 提前战败且没有截止点快照，不拿最终余血补成 300 AV 的首领余血。
  acc.add(
    0,
    sample(null, 0, {
      alive: false,
      defeat: true,
      endAV: 125,
      bossProgress: boss(100, 400, 3),
    }),
  )
  acc.add(
    1,
    sample(null, 6, {
      bossProgress: boss(120, 2400, 3),
      bossAtZero: boss(1200, 2400, 2),
    }),
  )
  acc.add(3, sample(410, 2, { bossAtZero: boss(100, 500, 3) }))
  acc.add(4, sample(230, 0, { bossAtZero: boss(0, 500, 3) }))
  const result = acc.finish()
  assert.equal(result.clears, 2)
  assert.equal(result.wipes, 1)
  assert.equal(result.timeouts, 2)
  assert.equal(result.zero?.earlyDefeats, 1)
  const failed = result.failure!
  assert.equal(failed.boss, true)
  assert.equal(failed.count, 3)
  assert.ok(Math.abs(failed.meanRemaining - 320 / 3) < 1e-9)
  assert.ok(Math.abs(failed.meanRatio! - (0.1 + 0.25 + 0.05) / 3) < 1e-9)
  assert.deepEqual(failed.closest, {
    index: 0,
    remaining: 100,
    total: 400,
    phase: 3,
    phases: 3,
    av: 125,
    wipe: true,
  })
  const miss = result.zero!.miss!
  assert.equal(miss.count, 3)
  assert.equal(miss.boss, true)
  assert.equal(miss.closest.index, 3)
  assert.equal(miss.closest.remaining, 100)
  assert.equal(miss.closest.av, 300)
  assert.equal(miss.closest.wipe, false)
  assert.ok(Math.abs(miss.meanRemaining - 1700 / 3) < 1e-9)
  assert.ok(Math.abs(miss.meanRatio! - (0.4 + 0.5 + 0.2) / 3) < 1e-9)
})

test('全败不生成成功样本和用时，未识别首领时只列全场余血，不虚构进度比例', () => {
  const acc = createOutcome(moc)!
  acc.add(0, sample(null, 3, { remainingHP: 50, endAV: 350 }))
  acc.add(1, sample(null, 0, { remainingHP: 80, endAV: 50, alive: false, defeat: true }))
  const result = acc.finish()
  assert.equal(result.clears, 0)
  assert.equal(result.flawless, 0)
  assert.equal(result.timeouts, 1)
  assert.equal(result.wipes, 1)
  assert.equal(result.fastest, undefined)
  assert.equal(result.bestTurn, undefined)
  assert.equal(result.meanAV, null)
  assert.equal(result.medianAV, null)
  assert.equal(result.zero?.clears, 0)
  assert.equal(result.zero?.fastest, undefined)
  assert.equal(result.zero?.meanAV, null)
  assert.equal(result.zero?.medianAV, null)
  assert.equal(result.failure?.boss, false)
  assert.equal(result.failure?.meanRatio, null)
  assert.equal(result.failure?.meanRemaining, 65)
  assert.equal(result.failure?.closest.index, 0)
  assert.equal(result.failure?.closest.av, 350)
  assert.equal(result.failure?.closest.wipe, false)
})

test('未到首领波的失败不能混入首领余血均值，机制失败也不重复计为团灭', () => {
  const acc = createOutcome(stageSetup(base, 'peak-12-1'))!
  const bossProgress = { remaining: 60, total: 300, phase: 2, phases: 2 }
  acc.add(0, sample(null, 6, { remainingHP: 100, bossProgress }))
  acc.add(1, sample(null, 0, { endAV: 55, remainingHP: 800, defeat: true, alive: false }))
  acc.add(2, sample(null, 1, { endAV: 305, remainingHP: 300, defeat: true, mechanicLoss: true }))
  const result = acc.finish()
  assert.equal(result.mechanicLosses, 1)
  assert.equal(result.wipes, 1)
  assert.equal(result.timeouts, 1)
  assert.equal(result.failure?.count, 3)
  assert.equal(result.failure?.boss, false)
  assert.equal(result.failure?.meanRemaining, 400)
  assert.equal(result.failure?.meanRatio, null)
  assert.equal(result.failure?.closest.remaining, 100)
  assert.equal(result.reasons.timeout?.boss, true)
  assert.equal(result.reasons.timeout?.meanRatio, 0.2)
  assert.equal(result.reasons.timeout?.meanRemaining, 60)
  assert.equal(result.reasons.wipe?.closest.index, 1)
  assert.equal(result.reasons.mechanic?.closest.index, 2)
})

test('同一批样本的完整战报、无回放汇总、分块和快速预估使用相同结算', () => {
  for (const config of [moc, stageSetup(base, 'king-48-plight')]) {
    const policy = optimize(config, config.team.map(resolve))
    const rows = sampleBlock(config, policy, 0, config.samples)
    const batch = [{ policy, rows }]
    const query = { config }
    const full = analyze(query).report.combat!
    assert.equal(full.outcome?.samples, config.samples)
    assert.equal(full.outcome!.clears / config.samples, full.winRate)
    assert.equal(full.outcome!.meanAV, full.clearAV)
    assert.deepEqual(analyze(query, batch).report.combat!.outcome, full.outcome)
    const summary = analyzeSummary(query)
    assert.ok(!('first' in summary.report))
    assert.deepEqual(summary.report.combat!.outcome, full.outcome)
    assert.deepEqual(analyzeSummary(query, batch).report.combat!.outcome, full.outcome)
    assert.deepEqual(estimate(query, 2, batch, config.samples).sides[0].outcome, full.outcome)
  }
})
