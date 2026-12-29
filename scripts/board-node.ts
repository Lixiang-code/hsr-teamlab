// 单关新规则分区。只取名册和候选，不从旧快照或调度器日志迁入任何成绩。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { invested, sameOutfit, teamOutfits } from '../src/engine/benchKits'
import { winsStage } from '../src/engine/boardVariants'
import { lineups } from '../src/engine/lineups'
import { highBudgetRule } from '../src/engine/liveBoard'
import { version } from '../src/engine/model'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { benchGrades, benchSamples, benchSeed, boardTiers } from '../src/engine/teamBench'
import { mergeBudgetResults } from './board-budget'
import { nodeResult, portfolio } from './boardAggregate'
import { cacheDirectory, claim } from './boardLock'
import {
  chooseNode,
  pilotCount,
  real,
  battleSchema,
  shot,
  type Log,
  type Shot,
  type Spec,
} from './boardRound'

type Cell = {
  first?: Shot
  base?: SeasonRow
  winner?: SeasonRow
  blocks: number
  runs: number
}
type Checkpoint = { key: string; cells: Cell[] }
type NodeSnapshot = SeasonSnapshot & {
  engine: string
  seed: number
  budgetRule: string
  done: number
  total: number
  complete: boolean
}
const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
function write(path: string, data: unknown) {
  writeFileSync(path + '.tmp', JSON.stringify(data) + '\n')
  renameSync(path + '.tmp', path)
}

function plan(target: SeasonTarget, s: Spec) {
  const choices = seasonChoices(target, s.line)
  const base = s.options.filter((o) => !invested(o))
  const gold = s.options.filter(invested)
  assert.ok(base.length && base[0] === s.options[0], '缺少原配 ' + s.line.id)
  const groups = [base]
  if (gold.length) groups.push(gold.slice(0, 3))
  for (let i = 3; i < gold.length; i += 12) groups.push(gold.slice(i, i + 12))
  const runs = groups.map(
    (group) => pilotCount * (group.length + choices.length - 1) + benchSamples - pilotCount,
  )
  return { s, groups, choices, runs }
}
type Plan = ReturnType<typeof plan>

// 与 runRound 相同的两场初筛。原配和各分金批次各自选出装配、增益和六场最佳。
// 开始铺面的首场在此按原编号复用，不重复计算。
function measure(t: SeasonTarget, p: Plan, n: number, simulate: typeof shot, first?: Shot) {
  const { s, groups, choices } = p
  const options = groups[n]
  const play = (k: number, sample: number, choice: number) =>
    simulate(s.line, s.g, options[k], t.id, sample, choices[choice])
  const sets = options.map((_, k) =>
    Array.from({ length: pilotCount }, (_, i) => (first && k === 0 && i === 0 ? first : play(k, i, 0))),
  )
  const lead = chooseNode(t, { sets, extras: [] }).k
  const extras = choices
    .slice(1)
    .map((_, c) => Array.from({ length: pilotCount }, (_, i) => play(lead, i, c + 1)))
  const node = { sets, extras }
  const { k, option, records } = chooseNode(t, node)
  while (records.length < benchSamples) records.push(play(k, records.length, option))
  return result(t, { ...s, options }, node)
}

function result(t: SeasonTarget, s: Spec, node: Log['nodes'][string]) {
  const log: Log = { id: s.line.id, tier: s.g, core: [], ready: {}, nodes: { [t.id]: node } }
  const row = nodeResult(t, s, log)
  assert.ok(row?.trials)
  return portfolio(t, s, log, row)
}

// 只对当前榜上赢家的同号样本复跑一次。赢家未换则保留本分区已有的乐观单场。
function project(t: SeasonTarget, s: Spec, row: SeasonRow, simulate: typeof shot, old?: SeasonRow) {
  const keep =
    old?.optimistic &&
    old.optimistic.optimisticSample === row.sample &&
    old.choice === row.choice &&
    sameOutfit(s.line.team, old.roles, row.roles)
  let optimistic = keep ? old?.optimistic : undefined
  if (!optimistic) {
    const r = simulate(s.line, s.g, row.roles, t.id, row.sample, row.choice, true)
    const clear = r.bestAV !== null
    optimistic = {
      id: row.id,
      roles: row.roles,
      choice: row.choice,
      candidates: row.candidates,
      samples: 1,
      sample: 0,
      optimisticSample: row.sample,
      bestAV: r.bestAV,
      bestTurn: r.bestTurn,
      score: r.score,
      damage300: r.damage300,
      clear: +clear,
      zero: Number(clear && r.bestTurn === 0),
      flawless: Number(clear && r.intact),
      trials: [[r.score, r.bestTurn, r.bestAV, r.intact ? 1 : 0]],
    }
  }
  row.optimistic = {
    ...optimistic,
    candidates: row.candidates,
    optimisticBelow: seasonOrder(t, optimistic, row) > 0,
  }
}

function formal(row: SeasonRow) {
  const { optimistic, optimisticBelow, ...rest } = row
  return rest
}
function advance(t: SeasonTarget, p: Plan, state: Cell, n: number, simulate: typeof shot) {
  const { s, groups, choices } = p
  if (n === -1) {
    const first = simulate(s.line, s.g, groups[0][0], t.id, 0, choices[0])
    const row = result(t, { ...s, options: groups[0] }, { sets: [[first]], extras: [] })
    project(t, s, row, simulate)
    Object.assign(state, { first, base: row, runs: 1 })
    return
  }
  const next = measure(t, p, n, simulate, state.first)
  const old = state.winner ?? state.base
  if (n === 0) {
    project(t, s, next, simulate, old)
    state.base = next
  } else {
    const options = groups.slice(0, n + 1).flat()
    const before = formal(old!)
    // 计分关同分时即使变体耗时更短也保留原配，避免索引和界面展示不同实装。
    const merged = mergeBudgetResults(t, { ...s, options }, before, next)
    if (merged.paired && !winsStage(merged, merged.paired, t.mode)) {
      state.winner = { ...formal(state.base!), candidates: options.length }
      project(t, s, state.winner, simulate, state.base)
    } else {
      project(t, s, merged, simulate, old)
      state.winner = merged
    }
  }
  state.runs += p.runs[n] - Number(!!state.first)
  delete state.first
  state.blocks++
}

function snapshot(target: SeasonTarget, plans: Plan[], cells: Cell[], baseOnly: boolean): NodeSnapshot {
  const rows = benchGrades.map(() => [] as SeasonRow[])
  let done = 0,
    total = 0
  for (const [i, p] of plans.entries()) {
    const c = cells[i]
    total += baseOnly ? p.runs[0] : p.runs.reduce((sum, r) => sum + r, 0)
    done += baseOnly ? Math.min(c.runs, p.runs[0]) : c.runs
    const row = baseOnly ? c.base : (c.winner ?? c.base)
    if (!row) continue
    const pending = !baseOnly && c.blocks < p.groups.length && p.groups.length > 1
    const view = pending
      ? {
          ...row,
          budgetPending: true,
          tested: row.tested ?? row.candidates,
          candidates: p.s.options.length,
        }
      : row
    rows[p.s.g].push(view)
  }
  const stamp = digest([version, target.id, rows]).slice(0, 12)
  return {
    engine: battleSchema,
    budgetRule: highBudgetRule,
    seed: benchSeed,
    version,
    stamp,
    id: target.id,
    samples: benchSamples,
    rows,
    runs: done,
    done,
    total,
    complete: done === total,
  }
}

export async function rebuildNode(
  dir: string,
  target: SeasonTarget,
  list: Spec[],
  simulate: typeof shot = shot,
  stop = () => false,
) {
  assert.ok(real.some((t) => t.id === target.id) && list.length, '请指定已登记的独立实关节点')
  const full = target.id + '.json',
    base = 'base-' + full,
    file = 'checkpoint.json'
  const names = [full, base, file]
  const allowed = new Set(['control.lock', ...names, ...names.map((f) => f + '.tmp')])
  mkdirSync(dir, { recursive: true })
  const files = readdirSync(dir)
  assert.ok(
    files.every((f) => allowed.has(f)) &&
      (files.includes(file) || !files.some((f) => f === full || f === base)),
    '单关重算请使用独立的新空目录，或同一任务的断点目录',
  )
  const release = claim(dir)
  try {
    const plans = list.map((s) => plan(target, s))
    const key = digest([
      'node-1',
      battleSchema,
      highBudgetRule,
      benchSeed,
      benchSamples,
      pilotCount,
      target.id,
      plans.map(({ s, groups, choices }) => [s.line.id, s.line.team, s.line.ex, s.g, groups, choices]),
    ])
    const path = join(dir, file)
    const stored: Checkpoint = existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : { key, cells: plans.map(() => ({ blocks: 0, runs: 0 })) }
    assert.ok(
      stored.key === key && stored.cells.length === plans.length,
      '节点、名册、规则或候选已变更，不能续算',
    )
    const cells = stored.cells
    let dirty = false,
      last = performance.now(),
      count = 0
    function flush() {
      if (!dirty) return
      const a = snapshot(target, plans, cells, true)
      const b = snapshot(target, plans, cells, false)
      write(path, stored)
      write(join(dir, base), a)
      write(join(dir, full), b)
      console.log(
        JSON.stringify({
          stage: target.id,
          done: b.done,
          total: b.total,
          baseDone: a.done,
          baseTotal: a.total,
          complete: b.complete,
        }),
      )
      last = performance.now()
      dirty = false
    }
    async function step(i: number, n: number) {
      const state = cells[i]
      if (n === -1 ? state.base : state.blocks > n) return
      assert.ok(n === -1 || state.blocks === n)
      advance(target, plans[i], state, n, simulate)
      dirty = true
      if (performance.now() - last >= 20000) flush()
      if (++count % 4 === 0) await setImmediate()
    }
    const priority = plans.flatMap(({ s }, i) => (s.line.id === 'cast-mem' ? [i] : []))
    for (const i of priority) {
      for (let n = 0; n < plans[i].groups.length && !stop(); n++) await step(i, n)
    }
    flush()
    const width = Math.max(...plans.map((p) => p.groups.length))
    for (let n = -1; n < width && !stop(); n++) {
      for (const [i, p] of plans.entries()) {
        if (stop()) break
        if (n < p.groups.length) await step(i, n)
      }
      flush()
    }
    // 断点已写入但快照尚未来得及更名时，允许从断点恢复两份快照。
    if (count === 0) {
      dirty = true
      flush()
    }
  } finally {
    release()
  }
}

async function main() {
  const { values } = parseArgs({ options: { stage: { type: 'string' } } })
  const target = real.find((t) => t.id === values.stage)
  if (!target) throw Error('请用 --stage 指定已登记的独立节点')
  let stopped = false
  const stop = () => {
    stopped = true
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  const specs = lineups.flatMap((line, i) =>
    boardTiers.map((g) => ({
      line,
      g,
      index: i * benchGrades.length + g,
      options: teamOutfits(line, benchGrades[g]),
    })),
  )
  await rebuildNode(cacheDirectory(), target, specs, shot, () => stopped)
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
