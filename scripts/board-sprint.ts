// 旧榜只跑到 300。一直复用同一配装、同一编号，跨窗样本必须先复现原来的前 300 伤害。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setImmediate, setTimeout } from 'node:timers/promises'
import {
  benchModes,
  benchSamples,
  benchSeed,
  boardTiers,
  sprintModes,
  type RecordMode,
} from '../src/engine/teamBench'
import { sprintStages } from '../src/engine/stages'
import { invested } from '../src/engine/benchKits'
import { highBudgetRule } from '../src/engine/liveBoard'
import { cacheDirectory, claim } from './boardLock'
import {
  rollSchema,
  battleSchema,
  shot,
  loadLog,
  specs,
  sprintMetrics,
  type Spec,
  type Shot,
  type Log,
} from './boardRound'
import { sprintTrial } from './boardAggregate'

const token = createHash('sha256')
  .update(JSON.stringify([rollSchema, highBudgetRule, benchSeed, benchSamples, sprintStages]))
  .digest('hex')
type Cell = { signature: string; stages: Shot[][] }
type Block = { schema: string; cells: Record<number, Cell> }
const sourceColumn = (i: number) => benchModes.length + i
const file = (dir: string, s: Spec) => join(dir, s.line.id + '-' + s.g + '.sprint.json')
function save(path: string, value: unknown) {
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(value))
  renameSync(tmp, path)
}
function read(dir: string, s: Spec): Block {
  const path = file(dir, s)
  if (!existsSync(path)) return { schema: token, cells: {} }
  const block: Block = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(block.schema, token, '速通校准面板或规则已改变')
  return block
}
function signature(s: Spec, k: number) {
  return JSON.stringify([s.line.team, s.line.ex, s.g, s.options[k]])
}
function terminal(r: Shot) {
  return r.bestAV !== null || r.wipe
}
function more(r: Shot, id: string) {
  return r.limit != null ? r : { ...r, ...sprintMetrics(id, r.damage300, r.bestAV) }
}
function verify(old: Shot, r: Shot, i: number) {
  assert.ok(
    old.sample === r.sample &&
      r.limit === sprintStages[i].limit &&
      r.progress != null &&
      r.progress >= 0 &&
      r.progress <= 1 &&
      Math.abs(old.damage300 - r.damage300) < 1e-4,
    '速通回放前 300 行动值与原样本不一致',
  )
}

// 维护断点还没有正式发布，必须先把短窗列补齐，才能同新样本一起聚合。
// 只改维护进程私有的试算日志。已结束的战斗可直接补记进度。
export function resumeSprint(
  s: Spec,
  log: Log,
  stop: () => boolean,
  count: () => void,
  simulate = shot,
) {
  let updated = 0
  for (const [k, rows] of log.core.entries()) {
    if (!rows?.length || log.ready[k]) continue
    for (const [sample, row] of rows.entries()) {
      for (const [i, id] of sprintModes.entries()) {
        const col = sourceColumn(i)
        const old = row[col]
        if (!old || old.limit != null) continue
        assert.equal(old.sample, sample)
        const ended = terminal(old)
        if (!ended && stop()) return { updated, done: false }
        const current = ended ? more(old, id) : simulate(s.line, s.g, s.options[k], id, sample)
        verify(old, current, i)
        if (!ended) count()
        row[col] = current
        updated++
      }
    }
  }
  return { updated, done: true }
}

// 仅覆盖发布器当次读取的内存副本。队伍分金任务的原始日志保持只读。
export function sprintOverlay(dir: string, s: Spec, log: Log) {
  const data = read(dir, s)
  const measurements = new Map<number, Shot[]>()
  const apply = (k: number, modes: RecordMode[]) => {
    const rows = log.core[k]
    if (!rows?.length || log.ready[k]) return
    const cell = data.cells[k]
    if (cell) assert.equal(cell.signature, signature(s, k), '速通配装快照已过期')
    for (const [i, id] of sprintModes.entries()) {
      const column = sourceColumn(i),
        full: Shot[] = []
      const old = modes[i].sprint
      for (const row of rows) {
        const a = row[column]
        const b = a.limit != null || terminal(a) ? more(a, id) : cell?.stages[i]?.[a.sample]
        if (!b) break
        verify(a, b, i)
        full.push(b)
      }
      // 短窗口已有通关时不能因补测尚未轮到最快编号而丢失旧纪录。
      if (!full.length || (old.clear > 0 && full.length < rows.length)) continue
      modes[i].sprint = sprintTrial(full)
      measurements.set(k * 4 + i, full)
    }
  }
  return {
    apply,
    read: (k: number, column: number, sample: number) =>
      column < benchModes.length
        ? undefined
        : measurements.get(k * 4 + column - benchModes.length)?.[sample],
  }
}

// 两种投入各自选先测队。先铺一场，再补优先配装，最后从前到后覆盖所有未结束样本。
export function sprintQueue(s: Spec, log: Log, i: number) {
  const column = sourceColumn(i)
  const entries = log.core.flatMap((rows, k) => {
    if (!rows?.length || log.ready[k]) return []
    const records = rows.map((row) => row[column])
    if (records.every((r) => r.limit != null)) return []
    return [
      {
        k,
        gold: invested(s.options[k]),
        best: Math.min(...records.map((r) => r.bestAV ?? Infinity)),
        high: Math.max(...records.map((r) => r.damage300)),
        mean: records.reduce((a, r) => a + r.damage300, 0) / records.length,
      },
    ]
  })
  const out: number[] = []
  for (const gold of [false, true]) {
    const ranked = entries
      .filter((e) => e.gold === gold)
      .sort((a, b) => a.best - b.best || b.high - a.high || b.mean - a.mean || a.k - b.k)
    // 已有 300 内清场的分区，无一场延时能刷新最快时间。仍补齐最快配装的通关率。
    const first = ranked[0]
    if (!first) continue
    const next = first.best < 300 ? [first] : ranked
    out.push(...next.map((e) => e.k))
  }
  return out
}
export async function extendSprint(
  dir: string,
  s: Spec,
  log: Log,
  pass: number,
  simulate = shot,
  stop = () => false,
) {
  const block = read(dir, s)
  let runs = 0,
    missing = 0
  for (const [i, id] of sprintModes.entries()) {
    const column = sourceColumn(i)
    const queue = sprintQueue(s, log, i)
    const primary = new Set<boolean>()
    for (const k of queue) {
      const gold = invested(s.options[k])
      const lead = !primary.has(gold)
      primary.add(gold)
      const rows = log.core[k]
      const cell = (block.cells[k] ??= { signature: signature(s, k), stages: [] })
      assert.equal(cell.signature, signature(s, k))
      const recorded = (cell.stages[i] ??= [])
      for (const [sample, row] of rows.entries()) {
        const a = row[column]
        assert.equal(a.sample, sample)
        if (a.limit != null || terminal(a)) continue
        if (recorded[sample]) {
          verify(a, recorded[sample], i)
          continue
        }
        if (stop() || (pass === 0 && (!lead || sample > 0)) || (pass === 1 && !lead)) {
          missing++
          continue
        }
        const b = simulate(s.line, s.g, s.options[k], id, sample)
        verify(a, b, i)
        recorded[sample] = b
        runs++
        if (runs % 4 === 0) await setImmediate()
        if (runs % 24 === 0) save(file(dir, s), block)
      }
    }
  }
  if (runs) save(file(dir, s), block)
  return { runs, missing }
}

async function main() {
  const source = cacheDirectory()
  const arg = process.env.BOARD_SPRINT_CACHE
  assert.ok(arg, '请指定独立的 BOARD_SPRINT_CACHE')
  const dir = resolve(arg)
  mkdirSync(dir, { recursive: true })
  assert.notEqual(realpathSync(source), realpathSync(dir))
  const release = claim(dir, 'sprint.lock')
  let quit = false
  process.once('SIGINT', () => {
    quit = true
  })
  process.once('SIGTERM', () => {
    quit = true
  })
  try {
    let runs = 0,
      last = 0
    const status = () => JSON.parse(readFileSync(join(source, 'status.json'), 'utf8'))
    const state = status()
    assert.ok(state.schema === rollSchema || state.schema === battleSchema, '请使用同一战斗规则的记录')
    const report = (pass: number, pairs: number, missing: number) => {
      last = Date.now()
      const progress = { job: state.jobId, pass, pairs, runs, missing, updatedAt: last }
      save(join(dir, 'sprint-status.json'), progress)
      console.log(JSON.stringify(progress))
    }
    for (let pass = 0; !quit; pass++) {
      const roster: Spec[] = specs()
      let missing = 0,
        pairs = 0
      const byId = new Map(roster.map((s) => [s.line.id + '/' + s.g, s]))
      const top = ['tide-aha', 'mc-aha', 'scout-1511-1502-1501-1513', 'rush-voyage-mem']
      const priority = top.map((id) => byId.get(id + '/0')).filter((v): v is Spec => !!v)
      const tiers: readonly number[] = boardTiers
      const order = roster.sort((a, b) => tiers.indexOf(a.g) - tiers.indexOf(b.g) || a.index - b.index)
      for (const s of new Set([...priority, ...order])) {
        if (quit) break
        const log = loadLog(source, s)
        const r = await extendSprint(dir, s, log, pass, shot, () => quit)
        runs += r.runs
        missing += r.missing
        pairs++
        if (Date.now() - last > 20000) report(pass, pairs, missing)
        if (pairs % 8 === 0) await setImmediate()
      }
      report(pass, pairs, missing)
      if (
        quit ||
        (pass >= 2 && !missing && (!process.argv.includes('--follow') || status().state === 'done'))
      )
        break
      if (pass >= 2 && !missing) await setTimeout(90000)
    }
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
