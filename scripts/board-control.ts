// 本机 Unix 管理命令。发布器只读原始记录和 status.json，本进程不写站点目录。
import { fork, type ChildProcess } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import { rollSchema, specs, type Spec } from './boardRound'
import { parseSelector, selectSpecs, waves, type Job, type Reply, type Control } from './boardPlan'
import { applyAutoPlan, autoPlan, trustedPrevious } from './boardAuto'
import { guardRules, ruleRecord, saveRules } from './boardRuleCache'
import { readRuleSnapshot } from './boardRuleScope'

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
  probes: number
  error?: string
}

function save(path: string, data: unknown) {
  const temporary = path + '.' + process.pid + '.tmp'
  writeFileSync(temporary, JSON.stringify(data) + '\n')
  renameSync(temporary, path)
}

import { claim, cacheDirectory } from './boardLock'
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
    probes: 0,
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
                status.probes += reply.probes ?? 0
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
    guardRules(dir)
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
      screen: { type: 'boolean' },
    },
  })
  const [command] = positionals
  if (values.help) {
    console.log(
      [
        'BOARD_CACHE=/path/to/boards node --import tsx scripts/board-control.ts <命令> [--workers 3]',
        'full         在仓库外的新目录或空目录全量计算',
        'plan / auto  只读规划 / 在空目录中按规则变化重建，BOARD_PREVIOUS_CACHE 指向旧日志',
        'incremental  指定 --teams、--heroes、--tiers、--nodes 中至少一项',
        'resume       恢复该目录最近任务，仅复用同一战斗规则的逐队原始记录',
        'status       打印 status.json，不启动模拟',
        '--screen     全量或指定完整节点增量时启用乐观初筛，resume 沿用原任务设置。',
        '不加 --screen 执行 incremental 可对选定范围取消暂缓并重新实测。',
        '同一参数可列多个逗号分隔的编号。各参数取交集，角色按队内至少包含一位命中。',
        '档位为 0 低配、3 中配、1 高配、2 顶配。节点为具体关卡编号或 bench（全部基础关卡）。',
        '单选基础关卡复用其他关卡原始记录。若只有旧聚合值，对该配装重新计算全部基础关卡。',
        '例 incremental --heroes 1408,1513 --tiers 1,2 --nodes rating-king,king-48-plight',
      ].join('\n'),
    )
    return
  }
  if (
    positionals.length !== 1 ||
    !['full', 'incremental', 'resume', 'status', 'auto', 'plan'].includes(command)
  )
    throw Error('命令为 full、auto、plan、incremental、resume 或 status')
  const dir = cacheDirectory()
  if (existsSync(join(dir, 'offline.json'))) throw Error('不能在离线复核目录启动正式榜单')
  if (command === 'status') {
    console.log(readFileSync(join(dir, 'status.json'), 'utf8').trim())
    return
  }
  const count = Number(values.workers ?? process.env.BOARD_WORKERS ?? 3)
  if (!Number.isSafeInteger(count) || count < 1 || count > 32) throw Error('请指定 1 至 32 个计算进程')
  if (command === 'resume' && values.screen) throw Error('resume 自动沿用原任务的初筛设置')
  if (command !== 'incremental' && Object.keys(values).some((k) => k !== 'workers' && k !== 'screen'))
    throw Error('仅 incremental 接受范围参数')
  const automatic = command === 'auto' || command === 'plan'
  if (automatic && values.screen) throw Error('自动重建的正式榜不允许初筛')
  const source =
    automatic && process.env.BOARD_PREVIOUS_CACHE
      ? realpathSync(process.env.BOARD_PREVIOUS_CACHE)
      : undefined
  if (automatic && !source) throw Error('用 BOARD_PREVIOUS_CACHE 指定旧版日志目录')
  if (source && (existsSync(dir) ? realpathSync(dir) : dir) === source)
    throw Error('需要独立的重建目录')
  if (command === 'plan' && source) {
    process.env.BOARD_CACHE = existsSync(join(dir, 'roster.json')) ? dir : source
    console.log(JSON.stringify(autoPlan(source, specs(), readRuleSnapshot(), trustedPrevious(source))))
    return
  }
  if (command === 'full' || automatic) mkdirSync(dir, { recursive: true })
  if (
    automatic &&
    source &&
    (realpathSync(dir).startsWith(source + '/') || source.startsWith(realpathSync(dir) + '/'))
  )
    throw Error('新旧目录不能嵌套')
  const release = claim(dir)
  try {
    const file = join(dir, 'control.json')
    if (command === 'full' || automatic) {
      if (readdirSync(dir).some((f) => f !== 'control.lock' && f !== 'roster.json'))
        throw Error('全量和自动重建请使用空目录')
      if (source && existsSync(join(source, 'roster.json')) && !existsSync(join(dir, 'roster.json')))
        copyFileSync(join(source, 'roster.json'), join(dir, 'roster.json'))
    } else guardRules(dir)
    const all = specs()
    let control: Control = {
      schema: rollSchema,
      kind: command === 'incremental' ? 'incremental' : 'full',
      selector: parseSelector(values),
      startedAt: Date.now(),
      jobId: randomUUID(),
      ...(values.screen ? { screen: true } : {}),
    }
    if (command === 'full' || automatic) {
      const snapshot = readRuleSnapshot()
      const plan = source ? autoPlan(source, all, snapshot, trustedPrevious(source)) : undefined
      if (plan && source) {
        console.log(JSON.stringify(plan))
        if (!plan.teams.length && !plan.nodes.length) {
          console.log('当前规则及名册无需重算，继续使用原批次')
          return
        }
        applyAutoPlan(source, dir, all, plan, control)
      }
      saveRules(dir, ruleRecord(control.jobId, snapshot, all, plan?.scope))
    } else {
      // 增量模式也会重写 control.json，须在写入前检查已有的规则版本。
      for (const meta of [file, join(dir, 'status.json')]) {
        if (!existsSync(meta)) continue
        const { schema } = JSON.parse(readFileSync(meta, 'utf8'))
        if (schema && schema !== rollSchema)
          throw Error('战斗规则已更改，请使用空目录全量计算，不能追加旧成绩')
      }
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
    const record = guardRules(dir)
    if (record && command === 'incremental') saveRules(dir, { ...record, jobId: control.jobId })
    if (record && command === 'resume' && record.jobId !== control.jobId)
      throw Error('恢复任务与规则指纹不符')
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
