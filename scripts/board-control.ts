// 本机 Unix 管理命令。发布器只读原始记录和 status.json，本进程不写站点目录。
import { fork, type ChildProcess } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import { rollSchema, specs, type Spec } from './boardRound'
import { parseSelector, selectSpecs, waves, type Job, type Reply, type Control } from './boardPlan'

type Issue = { id: string; tier: number; round: number; kit: number; message: string }
type Status = Control & {
  state: 'running' | 'done' | 'failed'
  resumedAt: number
  skipped: number
  errorCount: number
  errors: Issue[]
  rebuiltBench: number
  round: number
  kit: number
  updatedAt: number
  completed: number
  total: number
  waveDone: number
  waveSize: number
  workers: number
  runs: number
  error?: string
}

function save(path: string, data: unknown) {
  const temporary = path + '.' + process.pid + '.tmp'
  writeFileSync(temporary, JSON.stringify(data) + '\n')
  renameSync(temporary, path)
}

function cacheDirectory() {
  if (!process.env.BOARD_CACHE) throw Error('请在 BOARD_CACHE 指定仓库外部的计算目录')
  const dir = resolve(process.env.BOARD_CACHE)
  const repo = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
  let parent = dir
  while (!existsSync(parent)) parent = dirname(parent)
  const base = realpathSync(parent)
  if ((parent === dir && base === '/') || base === repo || base.startsWith(repo + '/'))
    throw Error('BOARD_CACHE 不能指向项目目录或根目录')
  return dir
}

function claim(dir: string) {
  const path = join(dir, 'control.lock')
  if (existsSync(path)) {
    const pid = Number(readFileSync(path, 'utf8'))
    if (!Number.isSafeInteger(pid) || pid < 1) throw Error('计算锁异常，请检查 control.lock')
    try {
      process.kill(pid, 0)
      throw Error('该目录已有调度进程 ' + pid)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e
      unlinkSync(path)
    }
  }
  writeFileSync(path, String(process.pid), { flag: 'wx' })
  return () => unlinkSync(path)
}

function spawnWorker(dir: string) {
  const proc: ChildProcess = fork(new URL('./board-worker.ts', import.meta.url), [], {
    execArgv: ['--import', 'tsx'],
    env: { ...process.env, BOARD_CACHE: dir },
  })
  let pending: ((result: Reply) => void) | undefined
  let failure: string | undefined
  function fail(reason: string) {
    failure = reason
    pending?.({ runs: 0, error: reason })
    pending = undefined
  }
  proc.on('message', (result: Reply) => {
    pending?.(result)
    pending = undefined
  })
  proc.once('error', (e) => fail(e.message))
  const closed = new Promise<void>((done) => {
    proc.once('close', (code, signal) => {
      fail('计算进程退出 ' + (signal ?? code))
      done()
    })
  })
  return {
    async run(job: Job) {
      if (failure) throw Error(failure)
      const result = await new Promise<Reply>((ok) => {
        pending = ok
        proc.send(job, (e) => {
          if (e) fail(e.message)
        })
      })
      if (failure) throw Error(failure)
      return result
    },
    stop() {
      if (proc.exitCode === null && proc.signalCode === null) proc.kill()
      return closed
    },
  }
}

async function execute(dir: string, control: Control, selected: Spec[], count: number) {
  const schedule = [...waves(selected, control.selector.nodes)]
  const failed = new Set<number>()
  const status: Status = {
    ...control,
    state: 'running',
    resumedAt: Date.now(),
    updatedAt: 0,
    round: 0,
    kit: 0,
    completed: 0,
    total: schedule.reduce((n, w) => n + w.jobs.length, 0),
    waveDone: 0,
    waveSize: 0,
    workers: Math.min(count, selected.length),
    runs: 0,
    skipped: 0,
    errorCount: 0,
    errors: [],
    rebuiltBench: 0,
  }
  const path = join(dir, 'status.json')
  const workers: ReturnType<typeof spawnWorker>[] = []
  function report() {
    status.updatedAt = Date.now()
    save(path, status)
  }
  let interrupted = false
  function stop() {
    interrupted = true
    for (const worker of workers) void worker.stop()
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  try {
    report()
    for (let i = 0; i < status.workers; i++) workers.push(spawnWorker(dir))
    for (const { round, kit, jobs } of schedule) {
      Object.assign(status, { round, kit, waveDone: 0, waveSize: jobs.length })
      report()
      let next = 0
      // 同一波每个队伍档位只分配给一个进程。原子保存后才应答，全部应答后再发下一波。
      await Promise.all(
        workers.map(async (worker) => {
          while (!interrupted && next < jobs.length) {
            const { index, line, g } = jobs[next++]
            if (failed.has(index)) status.skipped++
            else {
              const reply = await worker.run({ index, round, kit })
              if (reply.error) {
                failed.add(index)
                status.errorCount++
                status.errors.push({ id: line.id, tier: g, round, kit, message: reply.error })
                console.error(
                  '跳过该队此档后续任务，修复后可 resume',
                  line.id,
                  g,
                  round,
                  kit,
                  reply.error,
                )
                report()
              } else {
                status.runs += reply.runs
                if (reply.rebuiltBench) status.rebuiltBench++
              }
            }
            status.waveDone++
            status.completed++
            if (Date.now() - status.updatedAt >= 3000) report()
          }
        }),
      )
      if (interrupted) throw Error('任务已停止，可用 resume 续算')
      console.log('完成', round, kit, status.completed + '/' + status.total, '本次推演', status.runs)
    }
    if (failed.size) throw Error(failed.size + ' 份队伍档位未完成，详见 status.json，可用 resume 续算')
    status.state = 'done'
  } catch (e) {
    status.state = 'failed'
    status.error = interrupted ? '计算中断，可用 resume 续算' : String(e)
    throw e
  } finally {
    interrupted = true
    await Promise.all(workers.map((worker) => worker.stop()))
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
    report()
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      workers: { type: 'string' },
      teams: { type: 'string' },
      heroes: { type: 'string' },
      tiers: { type: 'string' },
      nodes: { type: 'string' },
    },
  })
  const [command] = positionals
  if (values.help) {
    console.log(
      [
        'BOARD_CACHE=/path/to/boards node --import tsx scripts/board-control.ts <命令> [--workers 3]',
        'full         在仓库外的新目录或空目录全量计算',
        'incremental  指定 --teams、--heroes、--tiers、--nodes 中至少一项',
        'resume       恢复该目录最近任务，也可直接恢复旧版的逐队原始记录',
        'status       打印 status.json，不启动模拟',
        '同一参数可列多个逗号分隔的编号。各参数取交集，角色按队内至少包含一位命中。',
        '档位为 0 低配、3 中配、1 高配、2 顶配。节点为具体关卡编号或 bench（全部基础关卡）。',
        '单选基础关卡复用其他关卡原始记录。若只有旧聚合值，对该配装重新计算全部基础关卡。',
        '例 incremental --heroes 1408,1513 --tiers 1,2 --nodes rating-king,king-48-plight',
      ].join('\n'),
    )
    return
  }
  if (positionals.length !== 1 || !['full', 'incremental', 'resume', 'status'].includes(command))
    throw Error('命令为 full、incremental、resume 或 status')
  const dir = cacheDirectory()
  if (command === 'status') {
    console.log(readFileSync(join(dir, 'status.json'), 'utf8').trim())
    return
  }
  const count = Number(values.workers ?? process.env.BOARD_WORKERS ?? 3)
  if (!Number.isSafeInteger(count) || count < 1 || count > 32) throw Error('请指定 1 至 32 个计算进程')
  if (command !== 'incremental' && Object.keys(values).some((k) => k !== 'workers'))
    throw Error('仅 incremental 接受范围参数')
  if (command === 'full') mkdirSync(dir, { recursive: true })
  const release = claim(dir)
  try {
    const file = join(dir, 'control.json')
    const all = specs()
    let control: Control = {
      schema: rollSchema,
      kind: command === 'incremental' ? 'incremental' : 'full',
      selector: parseSelector(values),
      startedAt: Date.now(),
      jobId: randomUUID(),
    }
    if (command === 'full') {
      if (readdirSync(dir).some((f) => f !== 'control.lock')) throw Error('全量计算请使用空目录')
    } else {
      if (command === 'resume' && existsSync(file)) {
        control = JSON.parse(readFileSync(file, 'utf8'))
        if (
          control.schema !== rollSchema ||
          !control.jobId ||
          !['full', 'incremental'].includes(control.kind)
        )
          throw Error('工作目录版本不兼容，请使用新的全量目录')
      } else if (!all.some((s) => existsSync(join(dir, s.line.id + '-' + s.g + '.json'))))
        throw Error('未找到可恢复的原始记录，请在空目录执行 full')
    }
    const selected = selectSpecs(all, control)
    save(file, control)
    console.log(
      control.kind,
      control.jobId,
      selected.length,
      '组队伍档位',
      JSON.stringify(control.selector),
    )
    await execute(dir, control, selected, count)
  } finally {
    release()
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
})
