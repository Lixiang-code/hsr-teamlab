import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  boardTask,
  parseSelector,
  selectSpecs,
  waves,
  type Control,
  type WorkLog,
} from '../scripts/boardPlan'
import { baseStages, real, rollSchema, specs, storeLog, type Spec } from '../scripts/boardRound'
import { benchSamples } from '../src/engine/teamBench'

const list = specs()
const make = (selector: Control['selector']): Control => ({
  kind: 'incremental',
  schema: rollSchema,
  jobId: 'current',
  selector,
  startedAt: 1,
})
const target = real.find((t) => t.mode === 'as')!.id

function history(s: Spec): WorkLog {
  return {
    id: s.line.id,
    tier: s.g,
    ready: {},
    nodes: {},
    core: s.options.map(() =>
      Array.from({ length: benchSamples }, (_, sample) =>
        baseStages.map(() => ({
          sample,
          bestAV: null,
          bestTurn: null,
          score: null,
          damage300: -1,
          wipe: false,
          kills: 0,
          intact: true,
        })),
      ),
    ),
  }
}

test('调度按轮次、配装广度推进，非基础节点初筛结束后只复核入围者', () => {
  const team = list.filter((s) => s.line.team.includes('1408'))
  const plan = [...waves(team)]
  assert.deepEqual(plan[0], { round: 0, kit: 0, jobs: team })
  assert.deepEqual(plan[1], { round: 0, kit: 1, jobs: team.filter((s) => s.options.length > 1) })
  assert.deepEqual(
    plan.find((w) => w.round === 1),
    { round: 1, kit: 0, jobs: team },
  )
  assert.equal(
    plan.flatMap((w) => w.jobs).length,
    team.reduce((n, s) => n + s.options.length, 0) * benchSamples,
  )
  const season = [...waves(team, [target])]
  assert.ok(season.filter((w) => w.round >= 2).every((w) => w.kit === 0))
  assert.deepEqual(
    season.filter((w) => w.round < 2),
    plan.filter((w) => w.round < 2),
  )
})

test('多选器跨维度取交集，拒绝空选和无效编号', () => {
  const spec = list.find((s) => s.line.id === 'tide-aeon-shield' && s.g === 2)!
  const filter = parseSelector({ teams: spec.line.id, heroes: '1513, 1408', tiers: '2', nodes: target })
  assert.deepEqual(selectSpecs(list, make(filter)), [spec])
  assert.throws(() => selectSpecs(list, make({})))
  assert.throws(() => selectSpecs(list, make({ heroes: ['0'] })))
  assert.throws(() => selectSpecs(list, make({ teams: [spec.line.id], heroes: ['1408'] })))
  assert.throws(() => selectSpecs(list, make({ nodes: ['as-no-such-stage'] })))
  assert.throws(() => parseSelector({ teams: ' ' }))
  assert.throws(() => parseSelector({ tiers: '0,4' }))
})

test('新本期节点从零开始，老节点和基础原始样本保留。迁移续跑不重复已完成的场次', () => {
  const spec = list[0]
  const prior = history(spec)
  prior.nodes['old-as'] = { sets: [[prior.core[0][0][0]]], extras: [] }
  const log = structuredClone(prior)
  const run = boardTask(make({ nodes: [target] }))
  assert.equal(run(spec, log, 0, 0).runs, 1)
  assert.equal(run(spec, log, 0, 0).runs, 0)
  assert.deepEqual(log.core, prior.core)
  assert.deepEqual(log.nodes['old-as'], prior.nodes['old-as'])
  assert.equal(log.nodes[target].sets[0].length, 1)
  const legacy = history(spec)
  legacy.core = [[legacy.core[0][0]]]
  const full = boardTask({ ...make({ nodes: ['bench'] }), kind: 'full' })
  assert.equal(full(spec, legacy, 0, 0).runs, 0)
  assert.equal(full(spec, legacy, 1, 0).runs, baseStages.length)
  assert.deepEqual(
    legacy.core[0].map((r) => r[0].sample),
    [0, 1],
  )
})

test('单关增量只替换对应列，旧聚合数据没有原始行时安全重建整个基础组', () => {
  const spec = { ...list[0], options: [list[0].options[0]] }
  const log = history(spec)
  const run = boardTask(make({ nodes: [baseStages[0]] }))
  for (let i = 0; i < benchSamples; i++) {
    assert.equal(run(spec, log, i, 0).runs, 1)
    assert.equal(run(spec, log, i, 0).runs, 0)
    assert.ok(log.core[0][i][0].damage300 >= 0)
    assert.ok(log.core[0][i].slice(1).every((r) => r.damage300 === -1))
  }
  assert.equal(log.preservedCore, undefined)
  const aggregate = history(spec)
  aggregate.core = []
  aggregate.ready[0] = { roles: {}, modes: [], pressure: [] }
  assert.deepEqual(run(spec, aggregate, 0, 0), { runs: baseStages.length, rebuiltBench: true })
  assert.deepEqual(aggregate.ready, {})
})

test('两进程任务隔离损坏日志，修复后 resume 只补漏，拒绝覆盖非空全量目录', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hsr-board-control-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const entry = fileURLToPath(new URL('../scripts/board-control.ts', import.meta.url))
  const call = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', entry, ...args], {
      encoding: 'utf8',
      env: { ...process.env, BOARD_CACHE: dir, BOARD_WORKERS: '2' },
    })
  const [a, b] = list.filter((s) => s.g === 0).sort((x, y) => x.options.length - y.options.length)
  const file = (s: Spec) => join(dir, s.line.id + '-' + s.g + '.json')
  const status = () => JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8'))
  storeLog(dir, history(a))
  writeFileSync(file(b), '{')
  assert.equal(call('full').status, 1)
  const first = call(
    'incremental',
    '--teams',
    a.line.id + ',' + b.line.id,
    '--tiers',
    '0',
    '--nodes',
    baseStages[0],
  )
  assert.equal(first.status, 1)
  assert.equal(status().state, 'failed')
  assert.equal(status().errors[0].id, b.line.id)
  assert.equal(status().errorCount, 1)
  assert.equal(status().runs, a.options.length * benchSamples)
  const stable = readFileSync(file(a), 'utf8')
  storeLog(dir, history(b))
  const second = call('resume')
  assert.equal(second.status, 0, second.stderr)
  assert.equal(status().state, 'done')
  assert.equal(status().runs, b.options.length * benchSamples)
  assert.equal(status().total, status().completed)
  assert.equal(readFileSync(file(a), 'utf8'), stable)
  const info = call('status')
  assert.equal(info.status, 0, info.stderr)
  assert.deepEqual(JSON.parse(info.stdout), status())
  const previous = readFileSync(join(dir, 'control.json'), 'utf8')
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ ...status(), schema: 'board-1-0.30.0' }))
  const invalid = call('incremental', '--teams', a.line.id, '--nodes', target)
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /战斗规则已更改/)
  assert.equal(readFileSync(join(dir, 'control.json'), 'utf8'), previous)
  assert.equal(readFileSync(file(a), 'utf8'), stable)
})
