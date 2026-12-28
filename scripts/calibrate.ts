import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { version } from '../src/engine/model'
import { benchSeed } from '../src/engine/teamBench'
import { makeTarget } from '../src/engine/targetPanel'
import { fit } from './fitTargets'
import { cases, periods, realNodes, sampleStart, styles, levels } from './targetSamples'
import { sampleReferences } from './targetReference'

// 普通维护只需一条命令。并行制表时每个玩法独立运行，再校验并合并同批输出。
const folder = process.argv.includes('--join')
  ? process.argv[process.argv.indexOf('--join') + 1]
  : undefined
const profiles = Object.fromEntries(
  periods.map((mode) => {
    const result: ReturnType<typeof fit> = folder
      ? JSON.parse(readFileSync(join(folder, 'fitted-' + mode + '.json'), 'utf8'))
      : fit(mode, sampleReferences(mode))
    const { panel, training, validation } = result
    const real = realNodes(mode)
    assert.deepEqual(
      panel.sources,
      real.map((t) => t.id),
    )
    const stage = makeTarget(mode, panel, real[0].source)
    assert.ok(stage.waves.length >= 2 && stage.waves.every((w) => w.length >= 1 && w.length <= 5))
    assert.ok(stage.level === real[0].level && stage.limit === real[0].limit)
    assert.ok(training.iterations > 1 && training.fitted.loss <= training.initial.loss)
    assert.ok(
      Number.isFinite(validation.after) && validation.after <= validation.before,
      '检验队偏差上升，保留原面板，先排查 ' + mode,
    )
    assert.ok(Object.values(validation.fitted).every(Number.isFinite))
    return [mode, result]
  }),
)
const panels = Object.fromEntries(periods.map((m) => [m, profiles[m].panel]))
const data = {
  version,
  seed: benchSeed,
  styles,
  levels,
  trainStart: sampleStart(false),
  testStart: sampleStart(true),
  trainTeams: cases(false).length,
  testTeams: cases(true).length,
  referenceSamples: 2,
  fitSamples: 1,
  testSamples: 2,
  profiles,
}
for (const [name, object] of [
  ['docs/target-calibration.json', data],
  ['src/engine/neutralCalibration.json', panels],
] as const) {
  if (process.argv.includes('--check'))
    assert.deepEqual(JSON.parse(readFileSync(name, 'utf8')), object, name)
  else {
    const tmp = name + '.tmp'
    writeFileSync(tmp, JSON.stringify(object, null, 2) + '\n')
    renameSync(tmp, name)
  }
}
console.log(
  '目标校准',
  periods.map((k) => [k, profiles[k].validation.before, profiles[k].validation.after]),
)
