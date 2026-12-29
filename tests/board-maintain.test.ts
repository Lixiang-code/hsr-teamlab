import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { seasonResult } from '../scripts/board-maintain'
import { boardTask, type Control, type WorkLog } from '../scripts/boardPlan'
import {
  dueReviews,
  inactive,
  readRegistry,
  reviewPeriod,
  saveRegistry,
  type Registry,
} from '../scripts/boardRoster'
import {
  baseStages,
  loadLog,
  real,
  rollSchema,
  storeLog,
  type Shot,
  type Spec,
} from '../scripts/boardRound'
import { propose } from '../scripts/scoutGroups'
import { builtInLineups, installDiscoveries, lineupById, lineups } from '../src/engine/lineups'
import { teamOutfits } from '../src/engine/benchKits'
import { version } from '../src/engine/model'
import { seasonTargets } from '../src/engine/seasonTargets'
import { benchGrades, benchSamples, pressureStages } from '../src/engine/teamBench'

function workspace(t: TestContext, env: NodeJS.ProcessEnv = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hsr-maintain-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cache = join(dir, 'cache')
  const output = join(dir, 'published')
  mkdirSync(cache)
  mkdirSync(output)
  const invoke = (command: 'maintain' | 'control' | 'publish', ...args: string[]) => {
    const entry = fileURLToPath(new URL('../scripts/board-' + command + '.ts', import.meta.url))
    return spawnSync(process.execPath, ['--import', 'tsx', entry, ...args], {
      env: { ...process.env, BOARD_CACHE: cache, HSR_BOARD_DIR: output, BOARD_TRANSITION: '0', ...env },
      encoding: 'utf8',
    })
  }
  const maintain = (...args: string[]) => invoke('maintain', ...args)
  const status = (patch: Record<string, unknown> = {}) =>
    writeFileSync(
      join(cache, 'status.json'),
      JSON.stringify({
        schema: rollSchema,
        state: 'done',
        kind: 'full',
        jobId: 'current',
        errorCount: 0,
        updatedAt: 1,
        completed: 1,
        total: 1,
        ...patch,
      }),
    )
  return { cache, output, invoke, maintain, status }
}
const line = lineupById.get('wolf-aha')!
const spec: Spec = { line, g: 3, index: 0, options: [{}] }
function shot(sample: number, av = 100): Shot {
  return {
    sample,
    bestAV: av,
    bestTurn: 1,
    score: null,
    damage300: 1234 + sample,
    intact: true,
    kills: 1,
    wipe: false,
  }
}

test('维护入口遇正式任务锁先让行，离线复核拒绝正式目录和直接发布', (t) => {
  const { cache, output, maintain, status, invoke } = workspace(t)
  const lock = join(cache, 'control.lock')
  status()
  writeFileSync(lock, String(process.pid))
  const skip = maintain('idle', '--slice', '1', '--budget', '2')
  assert.equal(skip.status, 0, skip.stderr)
  assert.match(skip.stdout, /正式榜单|等待|让位/)
  assert.equal(readFileSync(lock, 'utf8'), String(process.pid))
  assert.equal(existsSync(join(cache, 'maintenance')), false)
  rmSync(lock)
  const reject = maintain('stage', '--slice', '1', '--budget', '2')
  assert.equal(reject.status, 1, reject.stderr)
  assert.match(reject.stderr, /正式|空目录|离线/)
  rmSync(join(cache, 'status.json'))
  const offline = maintain('stage', '--publish', '--slice', '1', '--budget', '2')
  assert.equal(offline.status, 1, offline.stderr)
  assert.match(offline.stderr, /离线|发布/)
  assert.deepEqual(readdirSync(output), [])
  const first = maintain('stage', '--slice', '1', '--budget', '2')
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stdout, /试探/)
  const formal = invoke('control', 'resume')
  assert.equal(formal.status, 1, formal.stderr)
  assert.match(formal.stderr, /离线/)
  writeFileSync(join(cache, 'offline.json'), JSON.stringify({ schema: 'old' }))
  const stale = maintain('stage', '--slice', '1', '--budget', '2')
  assert.equal(stale.status, 1, stale.stderr)
  assert.match(stale.stderr, /离线|版本/)
  assert.ok(!existsSync(join(cache, 'idle.lock')))
  assert.ok(!existsSync(join(cache, 'control.lock')))
  assert.deepEqual(readdirSync(output), [])
})

test('发布拒绝模型版本不匹配的正式缓存', (t) => {
  const { invoke, status, output } = workspace(t)
  status({ schema: 'board-0-previous' })
  const result = invoke('publish')
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /版本/)
  assert.deepEqual(readdirSync(output), [])
})

test('结算拒绝旧版本和错任务，失败后不写入名册、不遗留锁', (t) => {
  const { cache, output, maintain, status } = workspace(t)
  status()
  const manifest = {
    active: true,
    version,
    state: 'done',
    errors: 0,
    revision: '1760000000000-a1b2c3d4',
    publishedAt: 100,
    jobId: 'current',
    completed: 1,
    total: 1,
    covered: 1,
    expected: 1,
  }
  for (const patch of [{ version: '0.0.0' }, { jobId: 'previous' }]) {
    writeFileSync(join(output, 'manifest.json'), JSON.stringify({ ...manifest, ...patch }))
    const result = maintain('settle', '--mode', 'pf')
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /正式榜单|版本|任务/)
    assert.ok(!existsSync(join(cache, 'roster.json')))
    assert.ok(!existsSync(join(cache, 'idle.lock')))
    assert.ok(!existsSync(join(cache, 'control.lock')))
  }
})

test('合法探索名册原子读回并注册，复用身份、内置阵容或换序副本时拒绝更新', (t) => {
  const { cache } = workspace(t)
  const saved = lineups.slice(builtInLineups.length)
  t.after(() => installDiscoveries(saved))
  const extra = propose(['1001', '1002', '1003', '1004'])
  const registry: Registry = {
    cursor: 17,
    reviewCursor: 3,
    discoveries: [extra],
    history: [
      {
        id: extra.id,
        tier: 3,
        mode: 'pf',
        history: [1, 2, 3].map((i) => ({ period: 'pf-' + i, result: 'miss' as const })),
      },
    ],
  }
  saveRegistry(cache, registry)
  const data = readRegistry(cache)
  assert.deepEqual(data, registry)
  assert.deepEqual(lineupById.get(extra.id), extra)
  assert.equal(lineups.length, builtInLineups.length + 1)
  const retired = inactive(data.history)
  assert.deepEqual(
    retired(extra.id, 3),
    seasonTargets.filter((t) => t.mode === 'pf').map((t) => t.id),
  )
  assert.deepEqual(retired(extra.id, 1), [])
  assert.deepEqual(retired(line.id, 3), [])
  assert.deepEqual(inactive([{ ...data.history[0], review: true }])(extra.id, 3), [])
  for (const additions of [
    [propose(line.team)],
    [extra, propose(['1002', '1001', '1003', '1004'])],
    [propose(['1001', '1224', '1003', '1004'])],
    [{ ...extra, id: 'scout-wrong' }],
  ]) {
    writeFileSync(join(cache, 'roster.json'), JSON.stringify({ ...registry, discoveries: additions }))
    assert.throws(() => readRegistry(cache))
    assert.deepEqual(lineupById.get(extra.id), extra)
  }
  assert.deepEqual(readdirSync(cache), ['roster.json'])
})

test('名册验证覆盖游标、档位、玩法与赛期唯一性，错误不能覆盖可用快照或污染空目录', (t) => {
  const { cache, output } = workspace(t)
  const saved = lineups.slice(builtInLineups.length)
  t.after(() => installDiscoveries(saved))
  const shipped = readRegistry(output)
  const extra = propose(['1001', '1002', '1003', '1004'])
  const event = { period: 'past-id', result: 'miss' as const, node: 'past-stage', best: 42 }
  const entry = { id: extra.id, tier: 0, mode: 'pf' as const, history: [event] }
  const registry: Registry = {
    discoveries: [extra],
    cursor: 1,
    reviewCursor: 2,
    history: [entry, { ...entry, mode: 'as' }, { ...entry, tier: 2 }],
  }
  saveRegistry(cache, registry)
  const path = join(cache, 'roster.json')
  const good = readFileSync(path, 'utf8')
  for (const patch of [
    { cursor: -1 },
    { reviewCursor: 0.5 },
    { cursor: Number.MAX_SAFE_INTEGER + 1 },
    { history: [entry, entry] },
    { history: [{ ...entry, tier: 4 }] },
    { history: [{ ...entry, id: 'missing-line' }] },
    { history: [{ ...entry, mode: 'missing-mode' }] },
    { history: [{ ...entry, history: [event, event] }] },
    { history: [{ ...entry, history: [{ ...event, result: 'bad' }] }] },
    { history: [{ ...entry, review: 'no' }] },
  ]) {
    assert.throws(() => saveRegistry(cache, { ...registry, ...patch } as Registry), /名册/)
    assert.equal(readFileSync(path, 'utf8'), good)
  }
  assert.deepEqual(readRegistry(cache), registry)
  assert.deepEqual(readRegistry(output), shipped)
  assert.deepEqual(lineups.slice(builtInLineups.length), shipped.discoveries)
  writeFileSync(path, JSON.stringify({ ...registry, history: [entry, entry] }))
  assert.throws(() => readRegistry(cache), /名册/)
  assert.deepEqual(lineups.slice(builtInLineups.length), shipped.discoveries)
  assert.deepEqual(readdirSync(cache), ['roster.json'])
})

test('按节点增量只替换所选日志，保留退役节点和其他玩法，恢复同任务不再次失效', (t) => {
  const { cache } = workspace(t)
  const target = real.find((t) => t.mode === 'moc')!.id
  const paused = real.find((t) => t.mode === 'pf')!.id
  const other = real.find((t) => t.mode === 'as')!.id
  const history = () => ({ sets: [[shot(0, 999)]], extras: [] })
  const log: WorkLog = {
    id: line.id,
    tier: spec.g,
    boardJob: 'previous',
    ready: {},
    core: [[[shot(0)]]],
    nodes: {
      [target]: history(),
      [paused]: history(),
      [other]: history(),
    },
  }
  const control: Control = {
    schema: rollSchema,
    kind: 'incremental',
    selector: { nodes: [target, paused] },
    jobId: 'current',
    startedAt: 1,
  }
  const task = boardTask(control)
  const current = { ...spec, paused: [paused] }
  const prior = structuredClone(log)
  assert.equal(task(current, log, 0, 0).runs, 1)
  assert.equal(log.boardJob, 'current')
  assert.deepEqual(log.nodes[paused], prior.nodes[paused])
  assert.deepEqual(log.nodes[other], prior.nodes[other])
  assert.deepEqual(log.core, prior.core)
  assert.notDeepEqual(log.nodes[target], prior.nodes[target])
  storeLog(cache, log)
  const restored = loadLog(cache, current)
  assert.equal(task(current, restored, 0, 0).runs, 0)
  assert.deepEqual(restored, log)
  assert.throws(() => task({ ...current, g: 0 }, restored, 0, 0), /档位/)
})

for (const automatic of [false, true])
  test(
    (automatic ? '自动' : '手动') + '复测沿用完整进度，恢复退役队伍只覆盖复测玩法，保留晋升与保命队列',
    (t) => {
      const { cache, maintain, status } = workspace(t)
      status()
      const third = real.find((t) => t.mode === 'moc')!.id
      const as = real.find((t) => t.mode === 'as')!.id
      const options = teamOutfits(line, benchGrades[spec.g])
      saveRegistry(cache, {
        cursor: 1,
        reviewCursor: 4,
        discoveries: [],
        history: [
          {
            id: line.id,
            mode: 'moc',
            tier: spec.g,
            history: [1, 2, 3].map((i) => ({ period: 'past-' + i, result: 'miss' as const })),
          },
        ],
      })
      const retained = { sets: [[shot(0, 200)]], extras: [] }
      const screening = { forecasts: [], deferred: [1] }
      const old: WorkLog = {
        id: line.id,
        tier: spec.g,
        ready: {},
        boardJob: 'previous',
        core: [],
        nodes: { [as]: retained },
        preservedCore: [],
        preservedPressure: { slots: [], trials: [], rows: [] },
        screen: { bench: screening, [as]: screening, [third]: screening },
      }
      storeLog(cache, old)
      const part = join(cache, 'maintenance', rollSchema, 'review', 'moc-4')
      // 已有完整样本，走恢复流程时不应多跑一场。
      const complete: WorkLog = {
        id: line.id,
        tier: spec.g,
        ready: {},
        core: options.map(() =>
          Array.from({ length: benchSamples }, (_, i) => baseStages.map(() => shot(i))),
        ),
        nodes: {
          [third]: {
            sets: [],
            extras: [],
            complete: {
              id: line.id,
              roles: options[0],
              candidates: options.length,
              sample: 0,
              score: null,
              bestTurn: 1,
              bestAV: 100,
              damage300: 1234,
              clear: benchSamples,
              zero: 0,
              flawless: benchSamples,
            },
          },
        },
      }
      storeLog(part, complete)
      const path = join(cache, 'maintenance', rollSchema, 'queue.json')
      const pending = [propose(['1001', '1002', '1003', '1004'])]
      const fitting = { id: line.id, tier: 0, node: as, roles: {}, jobId: 'current' }
      const initial = {
        schema: rollSchema,
        cycle: 3,
        pending,
        promotionJob: 'current',
        day: '2000-01-01',
        runs: 15000,
        fitting,
      }
      writeFileSync(path, JSON.stringify(initial))
      const result = maintain(
        'review',
        ...(automatic ? ['--auto'] : ['--limit', '1']),
        '--slice',
        '1',
        '--seconds',
        '30',
      )
      assert.equal(result.status, 0, result.stderr)
      const saved: Registry = JSON.parse(readFileSync(join(cache, 'roster.json'), 'utf8'))
      assert.equal(saved.reviewCursor, 5)
      assert.equal(saved.history[0].history.at(-1)?.result, 'pass')
      assert.deepEqual(inactive(saved.history)(line.id, spec.g), [])
      const active: WorkLog = loadLog(cache, spec)
      assert.equal(active.boardJob, 'current')
      assert.equal(active.preservedCore, undefined)
      assert.equal(active.preservedPressure, undefined)
      assert.deepEqual(active.core, complete.core)
      assert.deepEqual(active.nodes[third], complete.nodes[third])
      assert.deepEqual(active.nodes[as], retained)
      assert.deepEqual(active.screen, { [as]: screening })
      const queue = JSON.parse(
        readFileSync(join(cache, 'maintenance', rollSchema, 'queue.json'), 'utf8'),
      )
      assert.equal(queue.runs, initial.runs)
      assert.equal(queue.day, undefined)
      assert.deepEqual(queue.pending, pending)
      assert.deepEqual(queue.fitting, fitting)
      assert.equal(saved.reviewBudget?.[reviewPeriod(saved.history[0])], automatic ? 1 : undefined)
      assert.equal(queue.review, undefined)
    },
  )

test('无晋升候选时不抢跑复查，复查可在已有晋升任务时多次续跑且不因旧日限额停下', (t) => {
  const { cache, maintain, status } = workspace(t)
  status()
  const entry: Registry['history'][number] = {
    id: line.id,
    mode: 'pf',
    tier: spec.g,
    history: ['one', 'two', 'three'].map((period) => ({ period, result: 'miss' })),
  }
  saveRegistry(cache, { discoveries: [], cursor: 1, reviewCursor: 2, history: [entry] })
  const work = join(cache, 'maintenance', rollSchema)
  mkdirSync(work, { recursive: true })
  const file = join(work, 'queue.json')
  const queue = {
    schema: rollSchema,
    cycle: 5,
    pending: [],
    runs: 12000,
    day: new Date(Date.now() + 28800000).toISOString().slice(0, 10),
  }
  writeFileSync(file, JSON.stringify(queue))
  const empty = maintain('idle', '--promote', '--slice', '1', '--seconds', '30')
  assert.equal(empty.status, 0, empty.stderr)
  assert.match(empty.stdout, /等待新的单关/)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), queue)
  const pending = [propose(['1001', '1002', '1003', '1004'])]
  writeFileSync(file, JSON.stringify({ ...queue, pending, promotionJob: 'current' }))
  let previous = queue.runs
  for (let i = 0; i < 2; i++) {
    const result = maintain('review', '--auto', '--slice', '1', '--seconds', '30')
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /下一轮继续/)
    const next = JSON.parse(readFileSync(file, 'utf8'))
    assert(next.runs > previous)
    previous = next.runs
    assert.deepEqual(next.pending, pending)
    assert.equal(next.day, undefined)
    assert.deepEqual(next.review, { id: line.id, mode: entry.mode, tier: entry.tier })
    assert.equal(existsSync(join(cache, 'idle.lock')), false)
  }
  const period = reviewPeriod(entry)
  saveRegistry(cache, {
    discoveries: [],
    cursor: 1,
    reviewCursor: 2,
    history: [entry],
    reviewBudget: { [period]: 2 },
  })
  const capped = maintain('review', '--auto', '--slice', '1', '--seconds', '30')
  assert.equal(capped.status, 0, capped.stderr)
  assert.match(capped.stdout, /没有到期/)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).runs, previous)
})

test('独立复算节点的旧成绩不能恢复退役队伍，缺测也不反复占用当期复查机会', (t) => {
  const { cache, status, maintain } = workspace(t, { BOARD_NODE_REPLAYS: 'isolated' })
  status()
  const entry: Registry['history'][number] = {
    id: line.id,
    mode: 'as',
    tier: spec.g,
    history: ['one', 'two', 'three'].map((period) => ({ period, result: 'miss' })),
  }
  saveRegistry(cache, { discoveries: [], cursor: 1, reviewCursor: 3, history: [entry] })
  const nodes = seasonTargets.filter((t) => t.mode === 'as')
  const options = teamOutfits(line, benchGrades[spec.g])
  const log: WorkLog = { id: line.id, tier: spec.g, ready: {}, core: [], nodes: {} }
  for (const t of nodes)
    log.nodes[t.id] = {
      sets: [],
      extras: [],
      complete: {
        id: line.id,
        roles: options[0],
        candidates: options.length,
        sample: 0,
        score: t.id === 'as-3023-4-1' ? 3900 : 1500,
        bestTurn: null,
        bestAV: 100,
        damage300: 42,
        clear: 6,
        zero: 0,
        flawless: 6,
      },
    }
  storeLog(join(cache, 'maintenance', rollSchema, 'review', 'as-3'), log)
  const first = maintain('review', '--auto')
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stdout, /unknown/)
  const next = maintain('review', '--auto')
  assert.equal(next.status, 0, next.stderr)
  assert.match(next.stdout, /没有到期/)
  const saved: Registry = JSON.parse(readFileSync(join(cache, 'roster.json'), 'utf8'))
  assert.equal(saved.reviewCursor, 4)
  assert.equal(saved.reviewBudget?.[reviewPeriod(entry)], 1)
  assert.deepEqual(saved.history[0].history, entry.history)
  assert.deepEqual(
    inactive(saved.history)(line.id, spec.g),
    nodes.map((n) => n.id),
  )
})

test('保命自动轮转跳过已覆盖格，全覆盖时不再试算；空闲等待不会抢掉复查位置', (t) => {
  const { cache, maintain, status } = workspace(t)
  status()
  const work = join(cache, 'maintenance', rollSchema)
  mkdirSync(work, { recursive: true })
  const file = join(work, 'queue.json')
  const rush = lineups.filter((l) => l.style === 'rush')
  const all = Object.fromEntries(rush.map((l) => [l.id, -1]))
  const cells: Record<string, { cursor: number; next: Record<string, number> }> = Object.fromEntries(
    seasonTargets.flatMap((t) =>
      benchGrades.map((_, g) => [t.id + '/' + g, { cursor: 0, next: { ...all } }] as const),
    ),
  )
  const last = seasonTargets.at(-1)!.id
  const key = last + '/2'
  const queue = {
    schema: rollSchema,
    cycle: 5,
    pending: [],
    runs: 15000,
    coverage: { jobId: 'current', cells },
  }
  writeFileSync(file, JSON.stringify(queue))
  const none = maintain('survival', '--seconds', '30', '--slice', '320')
  assert.equal(none.status, 0, none.stderr)
  assert.match(none.stdout, /没有待复查/)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), queue)
  delete cells[key].next[rush[0].id]
  writeFileSync(file, JSON.stringify(queue))
  const one = maintain('survival', '--seconds', '30', '--slice', '320', '--budget', '9')
  assert.equal(one.status, 0, one.stderr)
  assert.match(one.stdout, /配装初筛/)
  const next = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(next.endurance, seasonTargets.length * benchGrades.length)
  assert.notEqual(next.coverage.cells[key].next[rush[0].id], undefined)
  assert(next.runs > 15000)
  assert(existsSync(join(work, 'survival-' + last + '-2.json')))
})
test('混沌上下半按本半最佳场复核，缺少配装时不拼接另一套成绩', () => {
  const s: Spec = { ...spec, options: [{}, { '1506': 'rush' }] }
  const log: WorkLog = { id: line.id, tier: spec.g, ready: {}, nodes: {}, core: [] }
  const [upper, lower] = pressureStages.map((id) => seasonTargets.find((t) => t.id === id)!)
  const rounds = (favorite: string) =>
    Array.from({ length: benchSamples }, (_, sample) =>
      baseStages.map((id) => shot(sample, (id === favorite ? 100 : 200) + (benchSamples - sample))),
    )
  log.core.push(rounds(upper.id))
  assert.equal(seasonResult(upper, s, log), undefined)
  log.core.push(rounds(lower.id))
  const a = seasonResult(upper, s, log)!
  const b = seasonResult(lower, s, log)!
  assert.deepEqual(a.roles, s.options[0])
  assert.deepEqual(b.roles, s.options[1])
  for (const row of [a, b]) {
    assert.equal(row.sample, benchSamples - 1)
    assert.equal(row.bestAV, 101)
    assert.equal(row.damage300, 1234 + row.sample)
    assert.equal(row.trials?.length, benchSamples)
    assert.equal(row.tested, undefined)
  }
})

test('自动复测每个玩法每期限两组，已测、未退役、当期刚退役均不重复扣预算', () => {
  const entry: Registry['history'][number] = {
    id: line.id,
    mode: 'moc',
    tier: 0,
    history: ['a', 'b', 'c'].map((period) => ({ period, result: 'miss' })),
  }
  const period = reviewPeriod(entry)
  const other = { ...entry, mode: 'as' as const }
  const reg: Registry = {
    discoveries: [],
    cursor: 0,
    reviewCursor: 0,
    history: [
      entry,
      other,
      { ...entry, tier: 1, history: entry.history.slice(0, 1) },
      { ...entry, id: 'other-team', tier: 2, history: [...entry.history, { period, result: 'miss' }] },
    ],
  }
  assert.deepEqual(dueReviews(reg), [entry, other])
  reg.reviewBudget = { [period]: 2 }
  assert.deepEqual(dueReviews(reg), [other])
  assert.deepEqual(dueReviews(reg, 0), [])
})
