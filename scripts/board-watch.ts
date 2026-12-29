// 发布与计算分离。只有显式指定 --explore 才允许在正式任务结束后探索。
import { fork } from 'node:child_process'
import { statSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { siegeNode } from './nodeReplacement'
import { budgetPair } from './boardBudgetMirror'
import { join } from 'node:path'

const cache = process.env.BOARD_CACHE
const output = process.env.HSR_BOARD_DIR
if (!cache || !output) throw Error('请为计算日志和榜单分别设置 BOARD_CACHE 与 HSR_BOARD_DIR')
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
const until = process.argv.includes('--until-done')
const explore = process.argv.includes('--explore')
let slot = 0
let nextIdle = 0
let nextPublish = 0
const searchDelay = 12000
const day = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10)
let searchedOut = '',
  reviewedOut = ''
async function advance() {
  // 独立于三分钟发布间隔。单线程轮流推进新队搜索、全榜复核和保命，正式任务随时优先。
  const n = slot++ % 8
  const discover = searchedOut !== day() && (reviewedOut === day() || n % 2 === 0 || n === 5)
  if (!discover && reviewedOut === day()) return
  const action = n === 7 ? 'survival' : 'idle'
  const args = discover ? [] : [action, '--slice', '320', ...(action === 'idle' ? ['--promote'] : [])]
  const script = discover ? 'board-discover' : 'board-maintain'
  const result = await new Promise<number>((resolve, reject) => {
    const child = fork(new URL('./' + script + '.ts', import.meta.url), args, {
      execArgv: ['--import', 'tsx'],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    })
    child.once('error', reject)
    child.once('close', (code) => resolve(code ?? 1))
  })
  if (result === 3) {
    if (discover) searchedOut = day()
    else reviewedOut = day()
  } else if (result !== 0) throw Error('空闲探索遇到错误，保留当前榜单')
}
let last = ''
let quit = false
let timer: ReturnType<typeof setTimeout> | undefined
function stop() {
  quit = true
  clearTimeout(timer)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
async function tick() {
  try {
    const file = join(cache!, 'status.json')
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
      !status.errorCount &&
      !until &&
      Date.now() >= nextIdle &&
      !existsSync(join(cache!, 'control.lock')) &&
      (searchedOut !== day() || reviewedOut !== day())
    ) {
      nextIdle = Date.now() + waitMs
      await advance()
      nextIdle = Date.now() + searchDelay
    }
    if (until && done) return
  } catch (e) {
    console.warn(new Date().toISOString(), e instanceof Error ? e.message : '等待下一次发布')
  }
  if (!quit)
    timer = setTimeout(
      tick,
      explore
        ? Math.max(
            1000,
            Math.min(
              searchDelay,
              nextPublish - Date.now() > 0 ? nextPublish - Date.now() : searchDelay,
            ),
          )
        : waitMs,
    )
}
void tick()
