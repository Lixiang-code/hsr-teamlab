// 在一份已完成的同版本缓存副本上扩充预算方案。原有配装严格保持前缀和编号。
// 每次提交同一队同一档的完整小批次，不让预筛成绩顶替已复核的冠军。
import { fork } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { benchGrades, benchSamples, boardTiers } from '../src/engine/teamBench'
import { budgetRule, highBudgetRule } from '../src/engine/liveBoard'
import { budgetCap, outfitCost } from '../src/engine/teamBudget'
import { parseSelector } from './boardPlan'
import { baseOutfits, sameOutfit } from '../src/engine/benchKits'
import { limitedCones } from '../src/engine/stock'
import { seasonOrder, type SeasonRow } from '../src/engine/seasonRanking'
import { seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { cacheDirectory, claim } from './boardLock'
import {
  baseStages,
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
import { pairedResult } from './boardVariants'
import { nodeResult, portfolio } from './boardAggregate'

type Unit = { index: number; from: number; end: number }
type CostLog = Log & { budgetPrefix?: string }
const signature = (s: Spec, n: number) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        s.g === 1 ? highBudgetRule : budgetRule,
        s.line.team,
        s.line.ex,
        s.options.slice(0, n),
      ]),
    )
    .digest('hex')
export function verifyBudgetLog(s: Spec, log: CostLog) {
  return checkLog(s, log, baseOutfits(s.line, benchGrades[s.g]))
}
function checkLog(s: Spec, log: CostLog, base: Spec['options']) {
  assert.equal(log.id, s.line.id)
  assert.equal(log.tier, s.g)
  const n = log.core.length
  const deferred = new Set(log.screen?.bench?.deferred)
  assert.ok(
    !Object.keys(log.ready).length &&
      n >= base.length &&
      n <= s.options.length &&
      !deferred.has(0) &&
      [...deferred].every((k) => Number.isInteger(k) && k > 0 && k < n) &&
      Array.from(log.core).every((set, k) => set?.length === (deferred.has(k) ? 0 : benchSamples)),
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
    const { alternatives, paired, variant, ...row } = r
    return { ...row, candidates: s.options.length }
  }
  for (const r of [a, ...(a.alternatives ?? []), b, ...(b.alternatives ?? [])]) {
    const k = key(r)
    if (k === main || !r.trials) continue
    const old = alternate.get(k)
    if (!old || seasonOrder(t, r, old) < 0) alternate.set(k, clean(r))
  }
  const result = {
    ...clean(best),
    ...(alternate.size ? { alternatives: [...alternate.values()] } : {}),
  }
  // 下一小批次若再次换冠军，仍以首次分金前的原配为对照。
  return pairedResult(result, a.paired ?? a)
}
function extend(dir: string, s: Spec, { from, end }: Unit) {
  const old: CostLog = loadLog(dir, s)
  assert.equal(verifyBudgetLog(s, old), from)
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
export function budgetTiers(raw?: string) {
  const supported = boardTiers.filter((i) => budgetCap(benchGrades[i]) !== undefined)
  const requested = parseSelector({ tiers: raw }).tiers
  if (requested?.some((g) => budgetCap(benchGrades[g]) === undefined)) throw Error('顶配不参与分金')
  return supported.filter((i) => !requested || requested.includes(i))
}

// 不读缓存时只估算在旧原配基础上完整追加的工作量。给定缓存时逐队验证再排队，
// 防止在跑完半数队伍后才发现其他队伍的基线无法续算。
export function planBudget(list: Spec[], tiers: number[], read?: (s: Spec) => CostLog) {
  const affected = list.filter((s) => tiers.includes(s.g))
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
    completed = 0,
    estimatedRuns = 0
  const origins = new Map<number, { spec: Spec; original: number }>()
  for (const s of affected) {
    const grade = benchGrades[s.g]
    const cap = budgetCap(grade)
    const base = baseOutfits(s.line, grade)
    const original = base.length
    assert.ok(
      cap !== undefined &&
        s.options.length >= original &&
        base.every((o, k) => sameOutfit(s.line.team, o, s.options[k])),
      '原始配装编号不一致 ' + s.line.id,
    )
    assert.ok(
      s.options.every((o) => outfitCost(s.line.team, grade, o) <= cap),
      '存在超预算或非法配装 ' + s.line.id,
    )
    const log = read?.(s)
    const from = log ? checkLog(s, log, base) : original
    origins.set(s.index, { spec: s, original })
    total += s.options.length - original
    completed += from - original
    if (from === s.options.length) continue
    const targets = real.filter((t) => !s.paused?.includes(t.id))
    if (log) {
      const left = { ...s, options: s.options.slice(0, from) }
      for (const t of targets) measured(t, left, log)
    }
    const perKit = baseStages.length * benchSamples + targets.length * pilotCount
    const perBatch = targets.reduce(
      (sum, target) =>
        sum + pilotCount * (seasonChoices(target, s.line).length - 1) + benchSamples - pilotCount,
      0,
    )
    // 按广度先覆盖最有意义的分配；后续每组至多十二套，支持原子断点。
    const first = original + Math.min(3, s.options.length - original)
    for (let begin = from; begin < s.options.length;) {
      const end = begin < first ? first : Math.min(s.options.length, begin + 12)
      const count = end - begin
      estimatedRuns += count * perKit + perBatch
      tasks.push({ index: s.index, from: begin, end })
      begin = end
    }
  }
  const priority = (u: Unit) => {
    const { spec: s, original: first } = origins.get(u.index)!
    const i = focus.indexOf(s.line.id)
    const pass = u.from === first ? 0 : 1 + Math.floor((u.from - first - 3) / 12)
    // 先验证三类关键星魂，再按同一轮的队伍顺序铺开。
    const firstThree = (s.g === 0 && i === 0) || (s.g === 3 && (i === 1 || i === 2))
    return (firstThree ? -1000000 : 0) + pass * 10000 + (i < 0 ? 1000 + s.index : i * 4 + s.g)
  }
  const priorityMap = new Map(tasks.map((t) => [t, priority(t)]))
  tasks.sort((a, b) => priorityMap.get(a)! - priorityMap.get(b)!)
  return { tasks, completed, total, estimatedRuns }
}

async function run() {
  const { values } = parseArgs({
    options: {
      workers: { type: 'string' },
      limit: { type: 'string' },
      tiers: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  })
  const count = Number(values.workers ?? 1),
    limit = Number(values.limit ?? Number.MAX_SAFE_INTEGER)
  assert.ok(
    Number.isSafeInteger(count) && count > 0 && count <= 4 && Number.isSafeInteger(limit) && limit > 0,
  )
  const dry = values['dry-run']
  const tiers = budgetTiers(values.tiers)
  const summary = ({ tasks, ...counts }: ReturnType<typeof planBudget>) => {
    console.log(JSON.stringify({ tiers, batches: tasks.length, ...counts }))
  }
  if (dry && !process.env.BOARD_CACHE) return summary(planBudget(specs(), tiers))
  const dir = cacheDirectory()
  assert.ok(!existsSync(join(dir, 'offline.json')) && !existsSync(join(dir, 'idle.lock')))
  const release = dry ? undefined : claim(dir)
  try {
    const file = join(dir, 'status.json')
    const status = JSON.parse(readFileSync(file, 'utf8'))
    const control = join(dir, 'control.json')
    if (
      status.schema !== rollSchema ||
      (existsSync(control) && JSON.parse(readFileSync(control, 'utf8')).schema !== rollSchema)
    )
      throw Error('战斗规则不同，请使用空目录全量计算')
    if (status.budget) {
      if (status.budgetRule !== budgetRule && status.budgetRule !== highBudgetRule)
        throw Error('分金规则不匹配')
      if (status.state !== 'done')
        assert.deepEqual(tiers, status.selector?.tiers, '请先按原档位续完上次分金任务')
    } else if (status.state !== 'done' || status.errorCount)
      throw Error('请从上一版完成的同批榜单副本开始')
    const list = specs()
    const plan = planBudget(list, tiers, (s) => loadLog(dir, s))
    if (dry) return summary(plan)
    const { tasks, completed, total } = plan
    const report = () => {
      status.updatedAt = Date.now()
      const tmp = file + '.' + process.pid
      writeFileSync(tmp, JSON.stringify(status) + '\n')
      renameSync(tmp, file)
    }
    Object.assign(status, {
      budget: true,
      budgetRule: highBudgetRule,
      kind: 'incremental',
      selector: { tiers },
      state: 'running',
      resumedAt: Date.now(),
      completed,
      total,
      runs: status.budget && status.state !== 'done' ? status.runs : 0,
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
    release?.()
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
