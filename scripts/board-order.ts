// 只在正式计划完成后消费配速提名。命中和未提升都按输入键记账，不向正式日志追加候选。
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { budgetPair } from './boardBudgetMirror'
import { cacheDirectory, claim } from './boardLock'
import { readRegistry } from './boardRoster'
import { battleSchema, rollSchema } from './boardRound'
import {
  orderSchema,
  orderPlanFile,
  orderCacheFile,
  orderRunLimit,
  getOrderCache,
  evaluateOrder,
  type OrderPlanFile,
} from './boardOrder'

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'))
const save = (file: string, value: unknown) => {
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(value) + '\n')
  renameSync(temp, file)
}
const integer = (value: string | number | undefined, fallback: number) => {
  const n = Number(value ?? fallback)
  if (!Number.isSafeInteger(n) || n < 1) throw Error('配速预算必须为正整数')
  return n
}
type Slice = {
  dir: string
  limit?: number | string
  seconds?: number | string
  stop?: () => boolean
}

// 和发布器保持相同的旧版速通兼容条件。旧版目录不能运行改写正式日志的探索作业。
export const orderCompatible = (schema: string) =>
  schema === rollSchema || (!!process.env.BOARD_SPRINT_CACHE && schema === battleSchema)

export async function runOrderSlice(options: Slice, solve = evaluateOrder) {
  const { dir, stop } = options
  const limit = integer(options.limit, 24)
  const until = performance.now() + integer(options.seconds, 30) * 1000
  const planPath = join(dir, orderPlanFile)
  const control = join(dir, 'control.lock')
  const progress = join(dir, 'order-progress.json')
  if (existsSync(join(dir, 'offline.json'))) throw Error('不能在离线复核目录运行配速优化')
  if (existsSync(control) || !existsSync(planPath) || stop?.()) return
  const release = claim(dir, 'idle.lock')
  try {
    const stamp = statSync(planPath).mtimeMs
    const { jobId, schema, tasks } = read<OrderPlanFile>(planPath)
    if (!jobId || schema !== orderSchema || !Array.isArray(tasks)) throw Error('配速计划已过期')
    const active = () => {
      const { status } = budgetPair(dir)
      return (
        status.jobId === jobId &&
        orderCompatible(status.schema) &&
        status.state === 'done' &&
        !status.errorCount &&
        status.completed === status.total &&
        statSync(planPath, { throwIfNoEntry: false })?.mtimeMs === stamp
      )
    }
    if (existsSync(control) || !active()) return
    const cache = getOrderCache(dir)
    let added = 0,
      runs = 0,
      wins = 0
    // 跨批次只认当前计划命中的缓存。旧日用量不参与调度，也不因跨日暂停。
    let done = 0,
      totalRuns = 0
    try {
      for (const task of tasks) {
        if (added >= limit || performance.now() >= until) break
        if (Object.hasOwn(cache.records, task.key)) continue
        if (!task.key || task.key === '__proto__') throw Error('配速输入键无效')
        // 以单个目标为抢占边界，让正式任务优先。
        if (stop?.() || existsSync(control) || !active()) break
        if (!added) readRegistry(dir)
        const record = await solve(task)
        if (!Number.isSafeInteger(record.runs) || record.runs < 0 || record.runs > orderRunLimit)
          throw Error('配速求解超过单项预算')
        cache.records[task.key] = record
        runs += record.runs
        added++
        if (record.winner) wins++
        // 同步计算可能连续占用事件循环，留出处理停机信号的机会。
        if (stop) await setImmediate()
      }
    } finally {
      // 中断时保留已完成的整项。切换计划后，旧进程不能覆盖新计划的进度。
      for (const { key } of tasks) {
        if (!Object.hasOwn(cache.records, key)) continue
        done++
        totalRuns += cache.records[key].runs
      }
      if (added && active()) {
        save(join(dir, orderCacheFile), cache)
        save(progress, { jobId, schema, total: tasks.length, done, totalRuns })
      }
    }
    return {
      totalRuns,
      runs,
      added,
      wins,
      done,
      total: tasks.length,
      complete: done === tasks.length,
    }
  } finally {
    release()
  }
}

async function main() {
  if (process.env.HSR_BOARD_ORDER === '0') return
  const { values } = parseArgs({
    options: { limit: { type: 'string' }, seconds: { type: 'string' } },
  })
  const dir = cacheDirectory()
  if (process.env.HSR_BOARD_DIR && resolve(process.env.HSR_BOARD_DIR) === dir)
    throw Error('请使用独立的榜单目录')
  let stopping = false
  process.on('SIGTERM', () => {
    stopping = true
  })
  process.on('SIGINT', () => {
    stopping = true
  })
  const result = await runOrderSlice({
    dir,
    ...values,
    stop: () => stopping,
  })
  if (!result) return console.log('等待正式榜单和配速计划就绪')
  console.log(JSON.stringify({ order: result }))
  if (process.send && result.complete) process.exitCode = 3
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
