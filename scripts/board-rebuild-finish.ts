// 只整理独立候选目录。先完成正式榜，再执行此脚本，验证回放和线上切换由调用者处理。
import assert from 'node:assert/strict'
import { execFile, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { BoardManifest } from '../src/engine/liveBoard'
import type { BenchData, TierMark } from '../src/engine/teamBench'
import type { SeasonIndex } from '../src/engine/benchWinners'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'
import { cacheDirectory, claim } from './boardLock'
import { guardRules } from './boardRuleCache'

const stages = ['order', 'tactic', 'warehouse'] as const
type Stage = (typeof stages)[number]
type Progress = { done: number; total: number; added: number; complete: boolean }
type Outlook = { revision: string; total: number; ready: number; written: number; complete: boolean }
type Runner = {
  publish: () => Promise<BoardManifest>
  optimize: (stage: Stage) => Promise<Progress>
  outlook: () => Promise<Outlook>
}
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))
const count = (n?: number): n is number => n != null && Number.isSafeInteger(n) && n >= 0

function checkManifest(m: BoardManifest, jobId: string) {
  assert.ok(m.jobId === jobId && /^\d{13}-[0-9a-f]{8}$/.test(m.revision), '候选批次已变更')
  assert.ok(
    m.state === 'done' &&
      m.errors === 0 &&
      m.completed === m.total &&
      m.total > 0 &&
      m.covered === m.expected &&
      m.expected > 0 &&
      m.jobDone === m.jobTarget &&
      !!m.jobTarget,
    '正式榜覆盖不完整',
  )
  for (const stage of stages) {
    const done = m[`${stage}Done`],
      total = m[`${stage}Total`]
    assert.ok(count(done) && count(total) && done <= total, stage + ' 进度无效或未启用')
  }
  assert.equal(m.tacticMismatch, 0, '操作基线不能复现')
  assert.equal(m.warehouseStale, 0, '仓库技基线不能复现')
}

// 各轮计划依赖前序的胜出配装。上档操作结果能改变下一档的计划，
// 乐观过线后也可能新增低中高配仓库技复核。每次都使用重新发布的计划。
export async function finishRebuild(jobId: string, run: Runner) {
  for (let pass = 1; pass <= 16; pass++) {
    const m = await run.publish()
    checkManifest(m, jobId)
    const stage = stages.find((k) => m[`${k}Done`] !== m[`${k}Total`])
    if (stage) {
      let done = m[`${stage}Done`]!
      const total = m[`${stage}Total`]!
      while (done < total) {
        const p = await run.optimize(stage)
        assert.ok(
          p &&
            p.total === total &&
            count(p.done) &&
            p.done > done &&
            p.done <= total &&
            count(p.added) &&
            p.added > 0 &&
            p.complete === (p.done === total),
          stage + ' 进度异常或计划已被替换',
        )
        done = p.done
      }
      continue
    }
    let written = 0,
      ready = -1,
      total: number | undefined
    let report: Outlook
    do {
      report = await run.outlook()
      assert.ok(
        report.revision === m.revision &&
          count(report.ready) &&
          count(report.total) &&
          (total === undefined || total === report.total) &&
          report.ready > ready &&
          report.ready <= report.total &&
          count(report.written) &&
          report.written <= report.ready &&
          report.complete === (report.ready === report.total) &&
          (report.complete || report.written > 0),
        '乐观补测未推进或发布批次已变更',
      )
      written += report.written
      ready = report.ready
      total = report.total
    } while (!report.complete)
    // 本批次没有新增结果，最后一次发布已经包含当前全部乐观记录。
    if (!written) return { manifest: m, passes: pass, outlook: report.ready }
  }
  throw Error('优化计划未收敛，请检查上下档依赖和名册是否持续变化')
}

// 配速的 baseline 跳过项未写入发布进度。只核对当前计划，忽略历史缓存。
export function checkOrderBaseline(dir: string, m: BoardManifest) {
  const plan = read<{
    jobId: string
    schema: string
    tasks: { key: string; id: string; tier: number; stage: string }[]
  }>(join(dir, 'order-plan.json'))
  assert.ok(plan.jobId === m.jobId && plan.tasks.length === m.orderTotal, '配速计划与清单不一致')
  if (!plan.tasks.length) return
  const cache = read<{ schema: string; records: Record<string, { skipped?: string }> }>(
    join(dir, 'order-cache.json'),
  )
  assert.equal(cache.schema, plan.schema, '配速缓存版本不一致')
  for (const { key, id, tier, stage } of plan.tasks) {
    const result = cache.records[key]
    assert.ok(
      result && result.skipped !== 'baseline',
      '配速基线缺失或不能复现 ' + [id, tier, stage, key].join('/'),
    )
  }
}

// 只在所有子进程退出后加载角色表和快照，避免与发布器同时驻留多份大对象。
async function checkProjection(root: string, m: BoardManifest) {
  const { benchGrades, benchModes, sprintModes, benchSamples } = await import('../src/engine/teamBench')
  const { publishedTargets } = await import('../src/engine/seasonTargets')
  const folder = join(root, m.revision)
  const index = read<SeasonIndex>(join(folder, 'seasonPicks.json'))
  const board = read<BenchData>(join(folder, 'team-scores.json'))
  assert.ok(board.stamp === m.stamp && board.rows.length * benchGrades.length === m.expected)
  const cols = [...benchModes, ...sprintModes]
  const top = benchGrades.indexOf('极高')
  function checkRoles(t: TierMark | undefined, label: string) {
    assert.ok(t?.roles?.length === cols.length && t.roles.every(Boolean), '缺少角色贡献 ' + label)
  }
  for (const { id, tiers } of board.rows) {
    assert.equal(tiers.length, benchGrades.length)
    for (const [g, t] of tiers.entries()) {
      const label = id + '/' + g
      checkRoles(t, label)
      checkRoles(t.optimistic, '乐观 ' + label)
      if (t.variants) {
        checkRoles(t.variants.base.mark, '原配 ' + label)
        checkRoles(t.variants.gold.mark, '分金 ' + label)
      }
    }
    for (const stage of cols)
      assert.ok(index.warehouse?.[stage]?.[id], '缺少顶配仓库技 ' + id + '/' + stage)
  }
  let seasonRows = 0
  for (const { id } of publishedTargets()) {
    const data = read<SeasonSnapshot>(join(folder, 'season', id + '.json'))
    assert.ok(data.stamp && data.stamp === index.stamps?.[id] && data.id === id)
    for (const [g, rows] of data.rows.entries()) {
      for (const row of rows) {
        const label = id + '/' + row.id + '/' + g
        assert.ok(
          !row.pending && !row.budgetPending && row.trials?.length === benchSamples,
          '实关缺测 ' + label,
        )
        assert.ok(
          row.optimistic?.samples === 1 && row.optimistic.optimisticSample === row.sample,
          '实关乐观缺测 ' + label,
        )
        if (g === top)
          assert.deepEqual(
            row.warehouse,
            index.warehouse?.[id]?.[row.id] ?? null,
            '实关仓库技缺失 ' + label,
          )
        seasonRows++
      }
    }
  }
  return seasonRows
}

async function main() {
  const { values } = parseArgs({ options: { seconds: { type: 'string' }, limit: { type: 'string' } } })
  const seconds = Number(values.seconds ?? 180),
    limit = Number(values.limit ?? 2048)
  assert.ok(count(seconds) && seconds && count(limit) && limit, '分批上限应为正整数')
  const dir = realpathSync(cacheDirectory())
  const rules = guardRules(dir, true)!
  assert.ok(process.env.HSR_BOARD_DIR, '请指定独立的 HSR_BOARD_DIR 候选目录')
  const target = resolve(process.env.HSR_BOARD_DIR)
  mkdirSync(target, { recursive: true })
  const root = realpathSync(target)
  assert.ok(
    root !== '/' && root !== dir && !dir.startsWith(root + '/') && !root.startsWith(dir + '/'),
    '请分开计算和候选目录',
  )
  for (const key of [
    'BOARD_NODE_REPLAYS',
    'BOARD_BASE_CACHE',
    'BOARD_ROLE_CACHE',
    'BOARD_SPRINT_CACHE',
    'BOARD_LOWER_CACHE',
  ])
    assert.ok(!process.env[key], '全新榜单不能加载旧版覆盖目录 ' + key)
  const statusPath = join(dir, 'status.json')
  const rosterPath = join(dir, 'roster.json')
  const roster = () => (existsSync(rosterPath) ? readFileSync(rosterPath, 'utf8') : undefined)
  const initialRoster = roster()
  const status = read<{
    jobId: string
    state: string
    completed: number
    total: number
    errorCount: number
    screen?: boolean
  }>(statusPath)
  const { jobId } = status
  assert.ok(
    jobId &&
      rules.jobId === jobId &&
      status.state === 'done' &&
      status.completed === status.total &&
      status.total > 0 &&
      status.errorCount === 0 &&
      !status.screen,
    '正式榜未完成或使用了暂缓初筛',
  )
  const path = join(root, 'manifest.json')
  let revision: string | undefined
  if (existsSync(path)) {
    const old = read<BoardManifest>(path)
    assert.equal(old.jobId, jobId, '候选目录已被其他任务使用')
    revision = old.revision
  }
  const release = claim(dir, 'rebuild-finish.lock')
  let child: ChildProcess | undefined,
    stopped = false
  function stop() {
    stopped = true
    child?.kill('SIGTERM')
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  function current() {
    assert.ok(!stopped, '已停止，可按原命令继续')
    assert.ok(!existsSync(join(dir, 'control.lock')), '正式计算已重新启动')
    assert.deepEqual(read(statusPath), status, '正式任务已变更')
    assert.ok(roster() === initialRoster, '名册或退役状态已变更')
    assert.equal(
      existsSync(path) ? read<BoardManifest>(path).revision : undefined,
      revision,
      '候选目录被其他进程更新',
    )
  }
  async function invoke<T>(name: Stage | 'publish' | 'outlook'): Promise<T> {
    current()
    const script = fileURLToPath(new URL('./board-' + name + '.ts', import.meta.url))
    const args = name === 'publish' ? [] : ['--seconds', String(seconds), '--limit', String(limit)]
    const output = await new Promise<string>((ok, fail) => {
      child = execFile(
        process.execPath,
        ['--import', 'tsx', script, ...args],
        (error, stdout, stderr) => {
          child = undefined
          if (stderr) process.stderr.write(stderr)
          if (error) fail(error)
          else ok(stdout)
        },
      )
    })
    const result = JSON.parse(output.trim().split('\n').at(-1)!)
    if (name === 'publish') revision = result.revision
    current()
    const { transfer, ...brief } = result
    console.error(JSON.stringify(brief))
    return result
  }
  try {
    const {
      manifest: m,
      passes,
      outlook,
    } = await finishRebuild(jobId, {
      publish: () => invoke('publish'),
      optimize: async (stage) => (await invoke<Record<Stage, Progress>>(stage))[stage],
      outlook: () => invoke('outlook'),
    })
    checkOrderBaseline(dir, m)
    const seasonRows = await checkProjection(root, m)
    current()
    const { transfer, ...summary } = m
    console.log(
      JSON.stringify({
        ...summary,
        passes,
        outlook,
        seasonRows,
        optimized: true,
        replayRequired: true,
      }),
    )
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    release()
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await main().catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
