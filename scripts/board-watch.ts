// 发布与计算分离。只有显式指定 --explore 才允许在正式任务结束后探索。
import { fork, type ChildProcess } from 'node:child_process'
import {
  statSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  renameSync,
} from 'node:fs'
import { IdleRotation, idleCommand, type IdleJob } from './boardIdle'
import { siegeNode } from './nodeReplacement'
import { budgetPair } from './boardBudgetMirror'
import { orderCacheFile, orderPlanFile } from './boardOrder'
import { warehouseCacheFile, warehousePlanFile } from './boardWarehouse'
import { tacticCacheFile, tacticPlanFile } from './boardTactic'
import { optimizerCompatible } from './boardOptimizers'
import { rollSchema } from './boardRound'
import { guardRules } from './boardRuleCache'
import { join } from 'node:path'

const cache = process.env.BOARD_CACHE
const output = process.env.HSR_BOARD_DIR
if (!cache || !output) throw Error('请为计算日志和榜单分别设置 BOARD_CACHE 与 HSR_BOARD_DIR')
guardRules(cache)
const rolePath = join(process.env.BOARD_ROLE_CACHE ?? cache, 'role-samples.json')
function roleMtime() {
  // 独立采样目录可能暂时未挂载。正式榜仍按已有进度发布。
  try {
    return statSync(rolePath, { throwIfNoEntry: false })?.mtimeMs ?? ''
  } catch {
    return ''
  }
}
const waitMs = 180_000
let nextPublish = 0
const until = process.argv.includes('--until-done')
const explore = process.argv.includes('--explore')
const tuning = process.env.HSR_BOARD_ORDER !== '0'
const orderPath = join(cache, orderPlanFile)
const orderResults = join(cache, orderCacheFile)
const tactics = process.env.HSR_BOARD_TACTIC !== '0'
const tacticPath = join(cache, tacticPlanFile)
const tacticResults = join(cache, tacticCacheFile)
const warehouse = process.env.HSR_BOARD_WAREHOUSE !== '0'
const warehousePath = join(cache, warehousePlanFile)
const warehouseResults = join(cache, warehouseCacheFile)
const scheduleFile = join(cache, 'idle-schedule.json')
function resumeCursor() {
  if (!explore || until || !existsSync(scheduleFile)) return 0
  try {
    return JSON.parse(readFileSync(scheduleFile, 'utf8')).cursor
  } catch {
    return 0
  }
}
const rotation = new IdleRotation(resumeCursor())
const pollMs = 12_000
const handoffMs = 1_000
let optimizerChild: ChildProcess | undefined
async function advance(job: IdleJob) {
  const { kind } = job
  const { script, args } = idleCommand(kind)
  const start = Date.now()
  let result = 1
  try {
    // 先记录下一次的位置。调度服务重启时不会从头反复跑第一个队列。
    const temp = scheduleFile + '.' + process.pid + '.tmp'
    writeFileSync(temp, JSON.stringify({ cursor: rotation.cursor, kind, startedAt: start }) + '\n')
    renameSync(temp, scheduleFile)
    result = await new Promise<number>((resolve, reject) => {
      const child = fork(new URL('./' + script + '.ts', import.meta.url), args, {
        execArgv: ['--import', 'tsx'],
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      })
      if (kind === 'order' || kind === 'tactic' || kind === 'warehouse') optimizerChild = child
      child.once('error', reject)
      child.once('close', (code) => resolve(code ?? 1))
    })
    if (result !== 0 && result !== 3) throw Error(kind + ' 空闲任务异常，三分钟后可重试，其他队列继续')
  } finally {
    optimizerChild = undefined
    rotation.finish(job, result)
    console.log(JSON.stringify({ idle: kind, code: result, elapsedMs: Date.now() - start }))
  }
}
let last = ''
let quit = false
let timer: ReturnType<typeof setTimeout> | undefined
function stop() {
  quit = true
  clearTimeout(timer)
  optimizerChild?.kill('SIGTERM')
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
async function tick() {
  let delay = pollMs
  try {
    const file = join(cache!, 'status.json')
    guardRules(cache!)
    if (!existsSync(file)) throw Error('等待调度器的第一批成绩')
    const status = process.env.BOARD_LOWER_CACHE
      ? budgetPair(cache!).status
      : JSON.parse(readFileSync(file, 'utf8'))
    const done = status.state === 'done' || status.state === 'failed'
    const token = [
      status.jobId,
      status.state,
      status.completed,
      'runs' in status ? status.runs : '',
      roleMtime(),
      tuning ? (statSync(orderResults, { throwIfNoEntry: false })?.mtimeMs ?? '') : '',
      warehouse ? (statSync(warehouseResults, { throwIfNoEntry: false })?.mtimeMs ?? '') : '',
      tactics ? (statSync(tacticResults, { throwIfNoEntry: false })?.mtimeMs ?? '') : '',
      process.env.BOARD_SPRINT_CACHE
        ? statSync(join(process.env.BOARD_SPRINT_CACHE, 'sprint-status.json'), {
            throwIfNoEntry: false,
          })?.mtimeMs
        : '',
      process.env.BOARD_NODE_REPLAYS
        ? statSync(join(process.env.BOARD_NODE_REPLAYS, siegeNode + '.json'), { throwIfNoEntry: false })
            ?.mtimeMs
        : '',
      existsSync(join(cache!, 'outlook.json')) ? statSync(join(cache!, 'outlook.json')).mtimeMs : '',
      existsSync(join(cache!, 'discovery.json'))
        ? statSync(join(cache!, 'discovery.json')).mtimeMs
        : '',
      status.state === 'running' && Date.now() - status.updatedAt > 300000,
      existsSync(join(cache!, 'roster.json')) ? statSync(join(cache!, 'roster.json')).mtimeMs : '',
    ].join('/')
    if (token !== last && (Date.now() >= nextPublish || !explore || until)) {
      nextPublish = Date.now() + waitMs
      const code = await new Promise<number>((resolve, reject) => {
        const p = fork(new URL('./board-publish.ts', import.meta.url), [], {
          execArgv: ['--import', 'tsx'],
          stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        })
        p.once('error', reject)
        p.once('close', (v) => resolve(v ?? 1))
      })
      if (code !== 0) throw Error('本次未发布，保留上一版')
      last = token
      // 只清理本发布器在专属目录产生的旧快照。保留近六版供正在阅读的浏览器使用。
      const current = JSON.parse(readFileSync(join(output!, 'manifest.json'), 'utf8'))
      const list = readdirSync(output!, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^\d{13}-[0-9a-f]{8}$/.test(d.name))
        .map((d) => d.name)
        .sort()
        .reverse()
      for (const rev of list.slice(6))
        if (rev !== current.revision && existsSync(join(output!, rev, 'benchPicks.json')))
          rmSync(join(output!, rev), { recursive: true })
    }
    if (
      explore &&
      !quit &&
      status.state === 'done' &&
      status.completed === status.total &&
      !status.errorCount &&
      !until &&
      !existsSync(join(cache!, 'offline.json')) &&
      !existsSync(join(cache!, 'control.lock'))
    ) {
      const compatible = optimizerCompatible(status.schema)
      const job = rotation.take({
        jobId: status.jobId,
        maintenance: status.schema === rollSchema,
        // 空转时只让复查定期对照新快照。同一期重复评估不会增加期数。
        assessment: Math.floor(Date.now() / 21_600_000),
        plan:
          tuning && compatible ? statSync(orderPath, { throwIfNoEntry: false })?.mtimeMs : undefined,
        warehouse:
          warehouse && compatible
            ? statSync(warehousePath, { throwIfNoEntry: false })?.mtimeMs
            : undefined,
        tactic:
          tactics && compatible ? statSync(tacticPath, { throwIfNoEntry: false })?.mtimeMs : undefined,
        roster: statSync(join(cache!, 'roster.json'), { throwIfNoEntry: false })?.mtimeMs ?? 0,
        discovery: statSync(join(cache!, 'discovery.json'), { throwIfNoEntry: false })?.mtimeMs ?? 0,
      })
      if (job) {
        delay = handoffMs
        await advance(job)
      }
    }
    if (until && done) return
  } catch (e) {
    console.warn(new Date().toISOString(), e instanceof Error ? e.message : '等待下一次发布')
  }
  if (!quit) {
    const toPublish = nextPublish - Date.now()
    timer = setTimeout(
      tick,
      explore ? Math.max(handoffMs, Math.min(delay, toPublish > 0 ? toPublish : delay)) : waitMs,
    )
  }
}
void tick()
