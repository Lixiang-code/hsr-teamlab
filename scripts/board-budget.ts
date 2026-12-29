// 在一份已完成的同版本缓存副本上扩充预算方案。原有配装严格保持前缀和编号。
// 每次提交同一队同一档的完整小批次，不让预筛成绩顶替已复核的冠军。
import { fork } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { budgetRule } from '../src/engine/liveBoard'
import { baseOutfits, sameOutfit } from '../src/engine/benchKits'
import { limitedCones } from '../src/engine/stock'
import { seasonOrder, type SeasonRow } from '../src/engine/seasonRanking'
import { seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { cacheDirectory, claim } from './boardLock'
import {
  loadLog,
  storeLog,
  rollSchema,
  specs,
  runRound,
  real,
  pilotCount,
  type Spec,
  type Log,
} from './boardRound'
import { nodeResult, portfolio } from './boardAggregate'

type Unit = { index: number; from: number; end: number }
type CostLog = Log & { budgetPrefix?: string }
const signature = (s: Spec, n: number) =>
  createHash('sha256')
    .update(JSON.stringify([budgetRule, s.line.team, s.line.ex, s.options.slice(0, n)]))
    .digest('hex')
function verify(s: Spec, log: CostLog) {
  assert.equal(log.id, s.line.id)
  assert.equal(log.tier, s.g)
  const base = baseOutfits(s.line, benchGrades[s.g])
  const n = log.core.length
  assert.ok(
    !Object.keys(log.ready).length &&
      n >= base.length &&
      n <= s.options.length &&
      Array.from(log.core).every((set) => set?.length === benchSamples),
    '请使用完整原始样本 ' + s.line.id,
  )
  if (log.budgetPrefix) assert.equal(log.budgetPrefix, signature(s, n), '投入候选顺序改变，请重新计算')
  else {
    assert.equal(n, base.length, '原始配装数量不一致')
    assert.ok(base.every((o, k) => sameOutfit(s.line.team, o, s.options[k])))
  }
  return n
}
function measured(t: SeasonTarget, s: Spec, log: Log) {
  const row = nodeResult(t, s, log)
  if (
    !row ||
    row.pending ||
    row.tested !== undefined ||
    row.candidates !== s.options.length ||
    (row.samples ?? benchSamples) !== benchSamples
  )
    throw Error('缺少正式基准 ' + s.line.id + '/' + t.id)
  return portfolio(t, s, log, row)
}
export function mergeBudgetResults(t: SeasonTarget, s: Spec, a: SeasonRow, b: SeasonRow): SeasonRow {
  const best = seasonOrder(t, a, b) <= 0 ? a : b
  const key = (r: SeasonRow) => limitedCones(s.line, s.g, r.roles).join('/')
  const alternate = new Map<string, SeasonRow>()
  const main = key(best)
  const clean = (r: SeasonRow) => {
    const { alternatives, ...row } = r
    return { ...row, candidates: s.options.length }
  }
  for (const r of [a, ...(a.alternatives ?? []), b, ...(b.alternatives ?? [])]) {
    const k = key(r)
    if (k === main || !r.trials) continue
    const old = alternate.get(k)
    if (!old || seasonOrder(t, r, old) < 0) alternate.set(k, clean(r))
  }
  return { ...clean(best), ...(alternate.size ? { alternatives: [...alternate.values()] } : {}) }
}
function extend(dir: string, s: Spec, { from, end }: Unit) {
  const old: CostLog = loadLog(dir, s)
  assert.equal(verify(s, old), from)
  const left = { ...s, options: s.options.slice(0, from) }
  const right = { ...s, options: s.options.slice(from, end) }
  const combined = { ...s, options: s.options.slice(0, end) }
  const extra: Log = { id: s.line.id, tier: s.g, ready: {}, core: [], nodes: {} }
  let runs = 0
  for (let r = 0; r < benchSamples; r++)
    for (let k = 0; k < right.options.length; k++) runs += runRound(right, extra, r, k)
  for (const t of real) {
    if (s.paused?.includes(t.id)) continue
    const a = measured(t, left, old)
    const b = measured(t, right, extra)
    const complete = mergeBudgetResults(t, combined, a, b)
    const supplement =
      (old.nodes[t.id].supplement ?? 0) +
      benchSamples -
      pilotCount +
      pilotCount * (seasonChoices(t, s.line).length - 1)
    old.nodes[t.id] = { sets: [], extras: [], complete, supplement }
  }
  old.core.push(...extra.core)
  old.budgetPrefix = signature(s, end)
  storeLog(dir, old)
  return runs
}
function child() {
  const dir = cacheDirectory(),
    all = specs()
  process.on('disconnect', () => process.exit(0))
  process.on('message', (u: Unit) => {
    try {
      process.send!({ runs: extend(dir, all[u.index], u) })
    } catch (e) {
      process.send!({ error: String(e) })
    }
  })
}
async function run() {
  const dir = cacheDirectory()
  const { values } = parseArgs({ options: { workers: { type: 'string' }, limit: { type: 'string' } } })
  const count = Number(values.workers ?? 1),
    limit = Number(values.limit ?? Number.MAX_SAFE_INTEGER)
  assert.ok(
    Number.isSafeInteger(count) && count > 0 && count <= 4 && Number.isSafeInteger(limit) && limit > 0,
  )
  assert.ok(!existsSync(join(dir, 'offline.json')) && !existsSync(join(dir, 'idle.lock')))
  const release = claim(dir)
  try {
    const file = join(dir, 'status.json')
    const status = JSON.parse(readFileSync(file, 'utf8'))
    if (
      status.schema !== rollSchema ||
      (status.budget && status.budgetRule !== budgetRule) ||
      (!status.budget && (status.state !== 'done' || status.errorCount))
    )
      throw Error('请从上一版完成的同批榜单副本开始')
    const list = specs()
    const affected = list.filter((s) => s.g === 0 || s.g === 3)
    const tasks: Unit[] = []
    const focus = [
      'voyage-march',
      'wolf-aha',
      'luna-shield',
      'voyage-mem',
      'luna-spark',
      'rush-voyage-mem',
    ]
    let total = 0,
      completed = 0
    for (const s of affected) {
      const from = verify(s, loadLog(dir, s))
      const original = baseOutfits(s.line, benchGrades[s.g]).length
      total += s.options.length - original
      completed += from - original
      if (from === s.options.length) continue
      // 按广度先覆盖最有意义的分配；后续每组至多十二套，支持原子断点。
      const first = original + Math.min(3, s.options.length - original)
      for (let begin = from; begin < s.options.length;) {
        const end = begin < first ? first : Math.min(s.options.length, begin + 12)
        tasks.push({ index: s.index, from: begin, end })
        begin = end
      }
    }
    const priority = (u: Unit) => {
      const s = list[u.index],
        i = focus.indexOf(s.line.id)
      const first = baseOutfits(s.line, benchGrades[s.g]).length
      const pass = u.from === first ? 0 : 1 + Math.floor((u.from - first - 3) / 12)
      // 先验证三类关键星魂，再按同一轮的队伍顺序铺开。
      const firstThree = (s.g === 0 && i === 0) || (s.g === 3 && (i === 1 || i === 2))
      return (firstThree ? -1000000 : 0) + pass * 10000 + (i < 0 ? 1000 + s.index : i * 4 + s.g)
    }
    const priorityMap = new Map(tasks.map((t) => [t, priority(t)]))
    tasks.sort((a, b) => priorityMap.get(a)! - priorityMap.get(b)!)
    const report = () => {
      status.updatedAt = Date.now()
      const tmp = file + '.' + process.pid
      writeFileSync(tmp, JSON.stringify(status) + '\n')
      renameSync(tmp, file)
    }
    Object.assign(status, {
      budget: true,
      budgetRule,
      kind: 'incremental',
      selector: { tiers: [0, 3] },
      state: 'running',
      resumedAt: Date.now(),
      completed,
      total,
      runs: status.budget ? status.runs : 0,
      workers: count,
      errors: [],
      errorCount: 0,
      round: 0,
      kit: 0,
    })
    delete status.error
    report()
    let stop = false
    process.once('SIGINT', () => {
      stop = true
    })
    process.once('SIGTERM', () => {
      stop = true
    })
    const busy = new Set<number>()
    const queue = tasks.slice(0, limit)
    async function work() {
      const w = fork(fileURLToPath(import.meta.url), ['--worker'], {
        execArgv: ['--import', 'tsx'],
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      })
      try {
        while (!stop) {
          const j = queue.findIndex((task) => !busy.has(task.index))
          if (j < 0) return
          const [u] = queue.splice(j, 1)
          busy.add(u.index)
          const s = list[u.index]
          const reply = await new Promise<{ runs: number; error?: string }>((resolve) => {
            const lost = () => resolve({ runs: 0, error: '预算计算进程退出' })
            w.once('exit', lost)
            w.once('message', (msg: any) => {
              w.off('exit', lost)
              resolve(msg)
            })
            w.send(u)
          })
          busy.delete(u.index)
          if (reply.error) {
            status.error = s.line.id + '/' + s.g + ' ' + reply.error
            status.errorCount++
            console.error(status.error)
            stop = true
          } else {
            status.runs += reply.runs
            status.completed += u.end - u.from
            status.kit = u.end - 1
            console.log(s.line.id, s.g, u.from, u.end, reply.runs, status.completed + '/' + total)
          }
          report()
        }
      } finally {
        if (w.connected) w.disconnect()
      }
    }
    if (queue.length) await Promise.all(Array.from({ length: count }, work))
    status.state = status.errorCount ? 'failed' : status.completed === total ? 'done' : 'paused'
    report()
    if (status.errorCount) throw Error(status.error)
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.send && process.argv.includes('--worker')) child()
  else
    run().catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
}
