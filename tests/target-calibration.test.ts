import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import panels from '../src/engine/neutralCalibration.json'
import {
  getStage,
  neutralSources,
  neutralStages,
  ratingStages,
  sprintStages,
} from '../src/engine/stages'
import { version } from '../src/engine/model'
import { makeTarget, targetId } from '../src/engine/targetPanel'
import { styles, cases, realNodes, periods, collect, sampleStart } from '../scripts/targetSamples'
import { loss, type fit } from '../scripts/fitTargets'

const report = JSON.parse(
  readFileSync(new URL('../docs/target-calibration.json', import.meta.url), 'utf8'),
)
test('每期校准覆盖最新三类星启、普通王棋和独立绝境，排除骑士和历史赛期', () => {
  assert.equal(report.version, version)
  assert.equal(report.seed, 2026)
  assert.deepEqual(report.styles, styles)
  assert.ok(sampleStart(false) + 2 <= sampleStart(true))
  const fitIds = new Set(cases(false).map((c) => c.line.id))
  assert.equal(fitIds.size, 8)
  assert.ok(cases(true).every((c) => !fitIds.has(c.line.id)))
  for (const key of periods) {
    const s = getStage(targetId(key))!
    const nodes = realNodes(key)
    assert.equal(nodes.length, ['king', 'plight'].includes(key) ? 1 : 3)
    assert.deepEqual(neutralSources(s.mode, s.hard), nodes)
    assert.deepEqual(
      nodes.map((t) => t.id),
      panels[key].sources,
    )
    assert.deepEqual(makeTarget(key, panels[key], nodes[0].source), s)
    assert.ok(s.calibrated && s.neutral && !s.peak && !s.choices)
    if (key === 'plight') {
      assert.equal(s.hard, true)
      assert.ok(![...neutralStages, ...ratingStages, ...sprintStages].some((x) => x.hard))
    }
    assert.equal(s.level, nodes[0].level)
    assert.equal(s.limit, nodes[0].limit)
    for (const unit of [...s.waves.flat(), ...(s.reserves?.flat() ?? [])]) {
      assert.equal(unit.weaknesses.length, 7)
      assert.equal(unit.resistance, 0)
      assert.ok(!unit.pollution && !unit.autoId && !unit.controlRes)
    }
  }
})
test('复核队和拟合队分别核算，得分不能用单项改善替代综合对照', () => {
  for (const mode of periods) {
    const { panel, training, validation } = report.profiles[mode] as ReturnType<typeof fit>
    assert.deepEqual(panel, panels[mode])
    assert.ok(training.iterations > 1)
    for (const trial of [training.initial, training.fitted]) {
      assert.equal(trial.loss, loss(mode, training.reference, trial.stats))
    }
    assert.ok(training.fitted.loss <= training.initial.loss)
    assert.equal(validation.before, loss(mode, validation.reference, validation.initial))
    assert.equal(validation.after, loss(mode, validation.reference, validation.fitted))
    assert.ok(validation.after <= validation.before)
  }
})
test('通用靶和正式关卡的结算指标能从战报复算，不修改队伍或关卡', () => {
  const spec = cases(false)[0]
  for (const s of [realNodes('moc')[0], getStage('avg-as')!]) {
    const saved = JSON.stringify(s)
    const [run] = collect(s, spec, 1)
    assert.ok(run.elapsed > 0 && run.progress >= 0 && run.progress <= 1)
    assert.ok(Number.isFinite(run.coverage))
    assert.ok(run.coverage >= 0 && run.coverage <= 1 && run.targets >= 0)
    assert.ok(run.actions >= 0 && run.taken >= 0)
    assert.equal(JSON.stringify(s), saved)
  }
})
