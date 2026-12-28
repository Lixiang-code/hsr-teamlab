// 0.28.0 → 0.29.0。阵容、配装顺序及正式关卡不变，八个通用比较环境全部失效。
// BOARD_CACHE=/new node --import tsx scripts/migrate-board.ts /old
// BOARD_CACHE=/new node --import tsx scripts/board-control.ts resume --workers 2
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { optimalKits, type KitResult } from '../src/engine/benchWinners'
import type { SeasonRow } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'
import { benchModes, benchSamples, pressureStages, sprintModes } from '../src/engine/teamBench'
import { coreResult, halfResult } from './boardAggregate'
import { halfToken, type Control, type WorkLog } from './boardPlan'
import {
  baseStages,
  loadLog,
  real,
  rollSchema,
  specs,
  storeLog,
  type Log,
  type Shot,
  type Spec,
} from './boardRound'

const oldSchema = 'board-1-0.28.0'
const newSchema = 'board-1-0.29.0'
const oldHalves = ['hall-1037-upper', 'hall-1037-lower']
const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'))

export function migrationJob(): Control {
  // 逐项指定，不能传 bench。增量执行器据此只会复用未列出的两项混沌原始数据。
  const nodes = [...benchModes, ...sprintModes, ...real.map((t) => t.id)]
  return {
    schema: newSchema,
    kind: 'incremental',
    jobId: randomUUID(),
    startedAt: Date.now(),
    selector: { nodes },
  }
}

function keepHalves(row: Shot[], sample: number) {
  // 数组空位写盘后为 null，不保留任何旧通用靶数值。
  const kept: Shot[] = []
  for (const [i, id] of oldHalves.entries()) {
    const column = baseStages.indexOf(id)
    const value = row?.[8 + i]
    if (column >= 0 && value?.sample === sample && Number.isFinite(value.damage300))
      kept[column] = value
  }
  return kept
}

export function migrateLog(
  s: Spec,
  old: Log,
  memory: Record<string, SeasonRow>,
  job: Control,
): WorkLog {
  if (s.g !== old.tier || s.line.id !== old.id) throw Error('队伍或档位与旧文件不符')
  const log: WorkLog = {
    id: old.id,
    tier: old.tier,
    boardJob: job.jobId,
    core: [],
    ready: {},
    nodes: {},
  }
  for (const { id } of real) {
    const node = old.nodes[id]
    if (!node) continue
    assert.ok(node.sets.length <= s.options.length, '旧配装与当前候选不一致')
    if (node.complete) {
      const row = node.complete
      assert.equal(row.id, s.line.id)
      assert.equal(row.candidates, s.options.length)
      // 旧文件若只剩部分汇总，缺失样本不能按已完成计入。
      if (row.pending || (row.samples ?? benchSamples) < benchSamples) continue
    }
    log.nodes[id] = node
  }

  log.preservedCore = old.core.map((rounds) => rounds?.map(keepHalves) ?? [])
  // 只有原任务所有套装都已完成，才能冻结两个实关的优选。旧聚合缺逐场列时仍逐场补跑。
  const kits: KitResult[] = []
  for (const [k, roles] of s.options.entries()) {
    const item = coreResult(s, old, k)
    if (
      !item ||
      item.pressure.length !== 2 ||
      item.pressure.some((t) => (t.samples ?? benchSamples) !== benchSamples)
    )
      return log
    assert.deepEqual(item.roles, roles, '旧配装与当前候选不一致')
    kits.push(item)
  }
  const slots = optimalKits(kits).picks.slice(8)
  const rows: SeasonRow[] = []
  for (const [half, id] of pressureStages.entries()) {
    const k = slots[half]
    const trial = kits[k].pressure[half]
    const t = seasonTargets.find((target) => target.id === id)!
    const source = old.ready[k] ? memory[halfToken(s, half, k, trial)] : halfResult(t, s, old, k, trial)
    if (!source) return log
    assert.equal(source.id, s.line.id)
    assert.deepEqual(source.roles, s.options[k])
    assert.equal(source.sample, trial.sample)
    assert.equal(source.bestTurn, trial.bestTurn)
    assert.equal(source.bestAV, trial.turnAV)
    assert.equal(source.clear, trial.clear)
    const { samples, tested, ...row } = source
    rows.push(row)
  }
  log.preservedPressure = { slots, trials: kits.map((x) => x.pressure), rows }
  return log
}

function within(parent: string, path: string) {
  const rel = relative(parent, path)
  return rel !== '..' && !rel.startsWith('../')
}

export function migrateBoard(from: string, to: string) {
  const source = realpathSync(from)
  const target = join(realpathSync(dirname(resolve(to))), basename(resolve(to)))
  const repo = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
  if (within(source, target) || within(repo, target)) throw Error('请在旧缓存及仓库以外指定新目录')
  if (existsSync(target) && (!lstatSync(target).isDirectory() || readdirSync(target).length))
    throw Error('新目录必须为空')
  const file = join(source, 'control.json')
  const control = read<Control>(existsSync(file) ? file : join(source, 'status.json'))
  assert.equal(control.schema, oldSchema, '旧缓存版本不匹配')
  if (control.kind !== 'full') {
    const status = read<Control & { state: string }>(join(source, 'status.json'))
    assert.ok(
      control.kind === 'incremental' && status.state === 'done' && status.jobId === control.jobId,
      '旧增量任务尚未完成，不能沿用待更新记录',
    )
  }
  assert.equal(rollSchema, newSchema, '请使用 0.29.0 代码迁移')
  assert.deepEqual(pressureStages, oldHalves)
  assert.equal(benchModes.length + sprintModes.length, 8)
  const path = join(source, 'half-replays.cache')
  const memory = existsSync(path) ? read<Record<string, SeasonRow>>(path) : {}
  const job = migrationJob()
  const stats = { found: 0, frozen: 0, keptShots: 0, nodes: 0, completedNodes: 0 }
  // 所有新文件都先落在相邻的临时目录。成功前不向目标目录暴露任何日志。
  const tmp = mkdtempSync(join(dirname(target), '.board-migrate-'))
  try {
    for (const s of specs()) {
      if (!existsSync(join(source, s.line.id + '-' + s.g + '.json'))) continue
      const log = migrateLog(s, loadLog(source, s), memory, job)
      stats.found++
      if (log.preservedPressure) stats.frozen++
      for (const rounds of log.preservedCore ?? [])
        for (const row of rounds) stats.keptShots += row.filter(Boolean).length
      stats.nodes += Object.keys(log.nodes).length
      stats.completedNodes += Object.values(log.nodes).filter((n) => n.complete).length
      storeLog(tmp, log)
    }
    assert.ok(stats.found, '没有可迁移的原始记录')
    writeFileSync(join(tmp, 'control.json'), JSON.stringify(job) + '\n')
    renameSync(tmp, target)
    return stats
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true })
    throw e
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const target = process.env.BOARD_CACHE
  if (!target || process.argv.length !== 3) throw Error('请指定 BOARD_CACHE 新目录和旧版缓存路径')
  console.log(JSON.stringify(migrateBoard(process.argv[2], target)))
}
