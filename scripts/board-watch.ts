// 发布与计算分离。只有显式指定 --explore 才允许在正式任务结束后探索。
import { fork } from 'node:child_process'
import { statSync, existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const cache = process.env.BOARD_CACHE
const output = process.env.HSR_BOARD_DIR
if (!cache || !output) throw Error('请为计算日志和榜单分别设置 BOARD_CACHE 与 HSR_BOARD_DIR')
const waitMs = 180_000
const until = process.argv.includes('--until-done')
const explore = process.argv.includes('--explore')
let slot = 0
let lastIdle = 0
async function advance() {
  const action = (['survival', 'idle', 'idle', 'idle'] as const)[slot++ % 4]
  // 维护命令还会再检查任务锁及当日配额，批次未完成时只保存断点。
  const result = await new Promise<number>((resolve, reject) => {
    const p = fork(new URL('./board-maintain.ts', import.meta.url), [action, '--publish'], {
      execArgv: ['--import', 'tsx'],
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    })
    p.once('error', reject)
    p.once('close', (code) => resolve(code ?? 1))
  })
  if (result !== 0) throw Error('空闲探索遇到错误，保留当前榜单')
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
  const start = Date.now()
  try {
    const file = join(cache!, 'status.json')
    if (!existsSync(file)) throw Error('等待调度器的第一批成绩')
    const status = JSON.parse(readFileSync(file, 'utf8'))
    const done = status.state === 'done' || status.state === 'failed'
    const token = [
      status.jobId,
      status.state,
      status.completed,
      status.runs,
      status.state === 'running' && Date.now() - status.updatedAt > 300000,
      existsSync(join(cache!, 'roster.json')) ? statSync(join(cache!, 'roster.json')).mtimeMs : '',
    ].join('/')
    if (token !== last) {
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
      Date.now() - lastIdle >= waitMs
    ) {
      lastIdle = Date.now()
      await advance()
    }
    if (until && done) return
  } catch (e) {
    console.warn(new Date().toISOString(), e instanceof Error ? e.message : '等待下一次发布')
  }
  if (!quit) timer = setTimeout(tick, Math.max(1000, waitMs - (Date.now() - start)))
}
void tick()
