import assert from 'node:assert/strict'
import test from 'node:test'
import { benchSamples } from '../src/engine/teamBench'
import { invested } from '../src/engine/benchKits'
import { seasonChoices } from '../src/engine/seasonTargets'
import { boardTask, waves, type Control, type WorkLog } from '../scripts/boardPlan'
import {
  real,
  pilotCount,
  specs,
  rollSchema,
  baseStages,
  chooseNode,
  shot,
  type Shot,
} from '../scripts/boardRound'
import { benchRecords, finishScreen, shortlist } from '../scripts/boardScreen'

function record(damage300: number, bestAV: number | null = null, score: number | null = null): Shot {
  return { damage300, bestAV, score, bestTurn: null, sample: 0, intact: true, wipe: false, kills: 0 }
}

test('各目标独立留人，原案、接近领先的配装和让出唯一光锥的分支都有实测机会', () => {
  const rows = [
    [record(10), record(20, 500)],
    [record(100), record(20, 200)],
    [record(20), record(20, 80)],
    [record(20), record(20, 200)],
    [record(99), record(20, 200)],
    [record(15), record(20, 200)],
  ]
  const stages = ['rating-moc', 'sprint-moc']
  const stock = ['H', 'H', 'H', 'H', 'H', '']
  // 将速通行放回对应的输出列之后，使用与正式榜一致的配对下标。
  const result = shortlist(rows, stages, stock, 1)
  assert.deepEqual(result.deferred, [3])
  assert.ok(result.reasons[5].includes('光锥'))
  assert.ok(shortlist(rows, stages, stock, 10).reasons[3].includes('抽查'))
  assert.throws(() => shortlist(rows.slice(1), stages, stock, 1), /试齐/)
})

test('末日保留最高分，按分数接近程度保留复查，混沌比较耗轮', () => {
  const rows = [
    [record(1, 130, 3550)],
    [record(1, 110, 3880)],
    [record(1, 100, 3840)],
    [record(1, 80, 3500)],
  ]
  assert.deepEqual(
    shortlist(
      rows,
      ['as-3023-4-1'],
      rows.map(() => ''),
      1,
    ).deferred,
    [3],
  )
  rows[1][0].bestTurn = 0
  rows[2][0].bestTurn = rows[3][0].bestTurn = rows[0][0].bestTurn = 1
  assert.deepEqual(
    shortlist(
      rows,
      ['hall-1037-third'],
      rows.map(() => ''),
      1,
    ).deferred,
    [2, 3],
  )
})

const spec = specs().find((s) => s.g === 1 && s.options.length >= 8)!
const target = real.find((t) => t.mode === 'as')!
const control: Control = {
  kind: 'incremental',
  selector: { nodes: [target.id] },
  schema: rollSchema,
  startedAt: 1,
  jobId: 'first',
  screen: true,
}

test('实关保留完整候选与增益测试，不为两场初测追加乐观成本。断点恢复不重算', () => {
  const run = boardTask(control)
  const log: WorkLog = { id: spec.line.id, tier: spec.g, ready: {}, nodes: {}, core: [] }
  let runs = 0,
    probes = 0
  const n = spec.options.length
  const choices = seasonChoices(target, spec.line)
  const jobs = [...waves([spec], control.selector.nodes)]
  for (const { round, kit } of jobs) {
    const result = run(spec, log, round, kit)
    probes += result.probes ?? 0
    runs += result.runs
    if (!round && !kit) assert.equal(result.runs, 1)
    if (!round) assert.equal(log.nodes[target.id].sets.flat().length, kit + 1)
    if (!round && kit < n - 1) {
      assert.equal(log.screen?.[target.id]?.deferred, undefined)
      assert.equal(run(spec, log, round, kit).runs, 0)
    }
  }
  const node = log.nodes[target.id]
  assert.equal(probes, 0)
  assert.equal(log.screen, undefined)
  assert.equal(node.extras.length, choices.length - 1)
  const lead = chooseNode(target, node)
  assert.equal(lead.records.length, benchSamples)
  const paired = invested(spec.options[lead.k])
  if (paired) {
    const base = node.sets.filter((_, i) => !invested(spec.options[i]))
    assert.equal(chooseNode(target, { sets: base, extras: [] }).records.length, benchSamples)
  }
  assert.equal(
    runs - probes,
    (n + choices.length - 1) * pilotCount + (paired ? 2 : 1) * (benchSamples - pilotCount),
  )
  for (const [k, set] of node.sets.entries()) {
    assert.deepEqual(set[0], shot(spec.line, spec.g, spec.options[k], target.id, 0, choices[0]))
  }
  const resumed = JSON.parse(JSON.stringify(log)) as WorkLog
  for (const { round, kit } of jobs) assert.equal(run(spec, resumed, round, kit).runs, 0)
  log.screen = { bench: { forecasts: [], deferred: [1] } }
  const repair = boardTask({ ...control, screen: false, jobId: 'repair' })
  for (const { round, kit } of jobs) repair(spec, log, round, kit)
  assert.equal(log.screen?.[target.id], undefined)
  assert.ok(log.nodes[target.id].sets.every((r) => r.length >= pilotCount))
  assert.deepEqual(log.screen?.bench?.deferred, [1])
})

test('十项都稳定落后才暂缓。灰区只试最接近的一列，乐观变差或追上时均回到正式实测', () => {
  const s = { ...spec, index: 1, options: Array.from({ length: 8 }, () => ({})) }
  const log: WorkLog = { id: s.line.id, tier: s.g, ready: {}, core: [], nodes: {} }
  for (let round = 0; round < pilotCount; round++) {
    for (const k of s.options.keys()) {
      const rows = benchRecords(s, log, round, k)!
      rows.push(
        baseStages.map((_, j) => {
          const dmg = [25, 100, 83 + round, 50, round ? 92 : 12, 84, 81, 50][k]
          const result = { ...record(dmg), sample: round }
          if (j >= 4 && j < 8)
            return { ...result, limit: 800, progress: k === 1 ? 1 : k === 7 && j === 6 ? 0.86 : 0.2 }
          return result
        }),
      )
    }
  }
  assert.equal(log.core.length, 1)
  const calls: number[] = []
  finishScreen(s, log, baseStages, pilotCount, (stage, k, sample) => {
    calls.push(k)
    if (k === 7) {
      assert.equal(stage, baseStages[6])
      return { ...record(5), limit: 800, progress: 0.87 }
    }
    assert.equal(stage, baseStages[0])
    assert.equal(sample, k === 2 ? 1 : 0)
    return { ...record(k === 2 ? 110 : k === 5 ? 60 : 85), sample }
  })
  const entry = log.screen!.bench
  assert.deepEqual(calls, [2, 5, 6, 7])
  assert.deepEqual(entry.deferred, [3, 6, 7])
  for (const k of [2, 5]) assert.match(entry.reasons![k], /乐观复核/)
  assert.equal(log.core[2][0][0].damage300, 83)
  assert.equal(log.core[2][1][0].damage300, 84)
  assert.equal(log.core[4].length, pilotCount)
  assert.equal(entry.pilots![3].length, pilotCount)
  assert.equal(benchRecords(s, log, pilotCount, 3), undefined)
  finishScreen(s, log, baseStages, pilotCount, () => assert.fail('断点恢复不应重复试算'))
})

test('分金冠军与原配冠军分别保护。旧短窗缺进度不能成为暂缓依据', () => {
  const gold = spec.options.find((o) => Object.keys(o).some((k) => /^[!#]/.test(k))) ?? {
    ['#' + spec.line.team[0]]: '2',
  }
  const s = { ...spec, index: 1, options: [{}, {}, gold, gold, {}] }
  const log: WorkLog = { id: s.line.id, tier: s.g, ready: {}, core: [], nodes: {} }
  for (let round = 0; round < 2; round++)
    for (const k of s.options.keys()) {
      benchRecords(s, log, round, k)!.push(
        baseStages.map((_, j) => ({
          ...record([40, 100, 20, 5, 5][k]),
          sample: round,
          ...(j >= 4 && j < 8 && k !== 4 ? { limit: 800, progress: [0.4, 1, 0.2, 0.05, 0.05][k] } : {}),
        })),
      )
    }
  finishScreen(s, log, baseStages, 2, () => assert.fail('无需额外试算'))
  assert.equal(log.core[2].length, 2)
  assert.equal(log.core[4].length, 2)
  assert.deepEqual(log.screen!.bench.deferred, [3])
})

test('退役节点不初筛。常规榜单列增量清理旧初筛，其余节点不变', () => {
  const log: WorkLog = { id: spec.line.id, tier: spec.g, ready: {}, nodes: {}, core: [] }
  assert.equal(boardTask(control)({ ...spec, paused: [target.id] }, log, 0, 0).runs, 0)
  assert.equal(log.screen, undefined)
  assert.equal(log.nodes[target.id], undefined)
  log.screen = {
    bench: { forecasts: [], deferred: [2] },
    [target.id]: { forecasts: [], deferred: [3] },
  }
  const run = boardTask({ ...control, selector: { nodes: [baseStages[0]] }, jobId: 'column' })
  assert.equal(run(spec, log, 0, 0).runs, baseStages.length)
  assert.equal(log.screen?.bench, undefined)
  assert.deepEqual(log.screen?.[target.id]?.deferred, [3])
})

test('单列增量复用暂缓配装的同号真实初测，禁止把乐观预测带进正式列', () => {
  const s = { ...spec, options: spec.options.slice(0, 2) }
  const pilots = Array.from({ length: 2 }, (_, sample) =>
    baseStages.map((_, j) => ({ ...record(100 + j), sample })),
  )
  const log: WorkLog = {
    id: s.line.id,
    tier: s.g,
    ready: {},
    core: [[], []],
    nodes: {},
    screen: {
      bench: {
        pilots: [[], pilots],
        deferred: [1],
        forecasts: [{}, { [baseStages[1]]: record(999) }],
      },
    },
  }
  const run = boardTask({ ...control, selector: { nodes: [baseStages[0]] }, jobId: 'partial' })
  assert.equal(run(s, log, 0, 1).runs, 1)
  assert.equal(run(s, log, 0, 1).runs, 0)
  assert.equal(log.core[1][0][1].damage300, 101)
  const resumed = JSON.parse(JSON.stringify(log))
  assert.equal(run(s, resumed, 1, 1).runs, 1)
  assert.equal(run(s, resumed, 2, 1).runs, baseStages.length)
})
