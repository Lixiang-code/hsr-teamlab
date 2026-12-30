// 一次只检验一个节点、一个档位的新组合。常规榜全量复核另排队。
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { version } from '../src/engine/model'
import { lineups, type Lineup } from '../src/engine/lineups'
import { appendFindings, type Discovery, type DiscoveryFeed } from '../src/engine/discoveries'
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { seasonOrder, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { highBudgetRule } from '../src/engine/liveBoard'
import { budgetCap } from '../src/engine/teamBudget'
import { cacheDirectory, claim } from './boardLock'
import { rollSchema, shot } from './boardRound'
import { readRegistry } from './boardRoster'
import { discoveryPool } from './discoveryPool'
import { propose, rosterKey } from './scoutGroups'
import { scout, selectNominees } from './scoutSearch'
import {
  type DiscoveryQueue,
  discoveryScope,
  legacyQueue,
  reviewPending,
  saveSuggestion,
  skipRegistered,
} from './discoveryQueue'
import { verifyDiscovery } from './discoveryVerify'
import { siegeNode } from './nodeReplacement'

export { discoveryScope } from './discoveryQueue'

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'))
export type Frontier = {
  jobId: string
  schema: string
  feed: DiscoveryFeed
  checked: Record<string, string[]>
  queues: Record<string, DiscoveryQueue>
  leads: Record<string, string[]>
}
export const frontierName = 'discovery.json'
export function newFrontier(jobId: string): Frontier {
  return {
    jobId,
    schema: rollSchema,
    checked: {},
    queues: {},
    leads: {},
    feed: { items: [], checked: 0, runs: 0, verified: 0, visits: {} },
  }
}
export function currentFrontier(dir: string, jobId: string) {
  const file = join(dir, frontierName)
  const data = existsSync(file) ? read<Frontier & { day?: string; spent?: number }>(file) : undefined
  if (data?.jobId !== jobId || data.schema !== rollSchema) return newFrontier(jobId)
  // 原有日计数只用于迁移旧统计。队伍提名、补查、轮询位置和已核名单原样续用。
  if (data.spent !== undefined) {
    data.feed.runs = Math.max(data.feed.runs, data.spent)
    for (const queue of Object.values(data.queues ?? {}))
      for (const item of queue.nominated) if (item.reason === 'daily') item.reason = 'pause'
    delete data.spent
    delete data.day
  }
  if (!data.queues) {
    data.queues = {}
    for (const [scope, keys] of Object.entries(data.checked)) {
      const cell = scope.split('/').slice(0, 2).join('/')
      data.queues[scope] = legacyQueue(keys, data.leads[cell] ?? [])
    }
    data.checked = {}
  }
  return data
}
// 首轮交叉覆盖四种玩法和各档，避免先把一个玩法的所有配装刷完。
export function nextCell(visits: Record<string, number>, skip?: string) {
  const modes = [...new Set(seasonTargets.map((t) => t.mode))]
  const groups = modes.map((m) => seasonTargets.filter((t) => t.mode === m && t.id !== skip))
  const cells = Array.from({ length: Math.max(...groups.map((g) => g.length)) }, (_, i) =>
    groups.flatMap((g, j) => (g[i] ? [{ target: g[i], offset: i + j }] : [])),
  ).flat()
  return [0, 1, 2, 3]
    .flatMap((round) =>
      cells.map(({ target, offset }) => {
        const tier = [1, 3, 0, 2][(round + offset) % 4]
        const key = target.id + '/' + tier
        return { target, tier, key, cycle: visits[key] ?? 0 }
      }),
    )
    .sort((a, b) => a.cycle - b.cycle)[0]
}
// 保留最好的不同主输出，再按成绩补足。发现记录独立于正式全榜名册。
export function shortlist(all: Discovery[], target: SeasonTarget, tier: number, limit = 10) {
  const same = (x: Discovery) => x.node === target.id && x.tier === tier
  const sorted = all.filter(same).sort((a, b) => seasonOrder(target, a.row, b.row))
  const leads = new Set<string>(),
    ids = new Set<string>()
  const keep: Discovery[] = []
  for (const diverse of [true, false])
    for (const d of sorted) {
      const key = rosterKey(d.line.team)
      if (keep.length >= limit || ids.has(key) || (diverse && leads.has(d.line.team[0]))) continue
      keep.push(d)
      leads.add(d.line.team[0])
      ids.add(key)
    }
  return [...all.filter((x) => !same(x)), ...keep]
}
// 重复达标、全榜第一及补上空缺的优先。完整复核结果落盘后不重试落选队。
export function promotion(feed: DiscoveryFeed, lines: Lineup[], tried: (id: string) => boolean) {
  const known = new Set(lines.map((l) => rosterKey(l.team)))
  const candidates = feed.items.filter((d) => !known.has(rosterKey(d.line.team)) && !tried(d.line.id))
  const hits = new Map<string, number>()
  for (const d of candidates) hits.set(d.line.id, (hits.get(d.line.id) ?? 0) + 1)
  const priority = (d: Discovery) =>
    hits.get(d.line.id)! * 10 +
    (d.reason.includes('最高成绩') ? 6 : d.reason.includes('首次') ? 4 : 0) +
    d.row.clear
  return candidates.sort((a, b) => priority(b) - priority(a) || a.at - b.at)[0]
}
type Batch = {
  state: Frontier
  target: SeasonTarget
  tier: number
  history: SeasonSnapshot
  source: Lineup[]
  pool: string[]
  opening?: Lineup['team']
  required: string[]
  why: string
  budget: number
  top: number
  shouldYield?: () => boolean
  idle?: () => boolean
}

export function discoveryBatch(input: Batch, simulate = shot) {
  const {
    state,
    target,
    tier,
    history,
    source,
    pool,
    required,
    why,
    budget,
    top,
    shouldYield,
    idle = () => true,
  } = input
  const { feed } = state
  const key = target.id + '/' + tier
  const cycle = feed.visits![key] ?? 0
  const scope = discoveryScope(target, tier)
  const queue: DiscoveryQueue = (state.queues[scope] ??= { pending: [], nominated: [] })
  const done = new Set(state.checked[scope])
  skipRegistered(queue, source, done)
  const accepted: string[] = []
  let runs = 0,
    verified = 0,
    checked = 0,
    retried = 0,
    reviewRuns = 0,
    investments = 0
  // 正式任务可随时抢占。软时限即使很短，也允许至少完成一份不可拆的初筛、抽查或单关复核。
  const stop = (extra = 0) => !idle() || (runs + extra > 0 && !!shouldYield?.())

  // 每格优先消化上次留下的提名，不重复初筛和两场真实抽查。
  function finishNominations() {
    while (queue.nominated.length && verified < top) {
      if (stop()) {
        for (const item of queue.nominated) item.reason = 'pause'
        return
      }
      const item = queue.nominated[0]
      const line = propose(item.team)
      const trial = verifyDiscovery({ line, tier, target, history, suggestion: item }, simulate)
      runs += trial.runs
      verified++
      queue.nominated.shift()
      done.add(rosterKey(line.team))
      if (!trial.qualified) continue
      const { row, reference, reason } = trial
      const finding = {
        line,
        node: target.id,
        tier,
        why: item.why,
        row,
        reference,
        reason,
        at: Date.now(),
      }
      feed.items = shortlist([...feed.items, finding], target, tier)
      accepted.push(line.id + ' ' + reason)
    }
  }
  finishNominations()
  if (budget > 0 && queue.nominated.length < top && !stop()) {
    const { reviewed, runs: cost } = reviewPending(queue, target, tier, budget, simulate, stop)
    reviewRuns = cost
    retried = reviewed.length
    runs += cost
    // 已排队、刚补查和已结束的阵容均不重新初筛。去重不依赖站位。
    const result = stop()
      ? undefined
      : scout(
          {
            node: target.id,
            tier,
            history: appendFindings(history, feed),
            source,
            pool,
            opening: input.opening,
            required,
            seed: cycle,
            budget: budget - cost,
            shouldYield: () => !idle() || !!shouldYield?.(),
            top,
            gate: tier === 0,
            skipKnown: true,
            excludeTeams: [
              ...done,
              ...reviewed.map((p) => rosterKey(p.line.team)),
              ...queue.nominated.map((p) => rosterKey(p.team)),
              ...queue.pending.map((p) => rosterKey(p.team)),
            ],
          },
          simulate,
        )
    if (result) {
      runs += result.stats.runs
      investments = result.stats.investments
      checked = result.screened.length + result.stats.gateDeferred
      for (const p of result.pendingReviews)
        queue.pending.push({ ...saveSuggestion(p, why), reason: p.reason })
      const leads = (state.leads[key] ??= [])
      leads.push(required[0])
    }

    // 新旧队伍在相同的真实样本上竞争同一批提名，沿用单件光锥和角色让位规则。
    const candidates = [...reviewed, ...(result?.verified ?? []).map((v) => ({ ...v, why }))]
    const ranked = candidates
      .filter((v) => v.qualified)
      .sort((a, b) => seasonOrder(target, a.best, b.best))
    const picks = new Set(selectNominees(ranked, top - queue.nominated.length))
    for (const v of candidates) if (!picks.has(v)) done.add(rosterKey(v.line.team))
    for (const v of picks) queue.nominated.push({ ...saveSuggestion(v, v.why), reason: 'quota' })
    finishNominations()
  }
  state.checked[scope] = [...done]
  feed.visits![key] = cycle + 1
  feed.checked += checked
  feed.runs += runs
  feed.verified += verified
  feed.updatedAt = Date.now()
  return {
    key,
    cycle,
    why,
    checked,
    investments,
    retried,
    reviewRuns,
    pending: queue.pending.length,
    nominated: queue.nominated.length,
    runs,
    verified,
    accepted,
    kept: feed.items.length,
    totalRuns: feed.runs,
  }
}

function positive(s: string | undefined, fallback: number) {
  const n = Number(s ?? fallback)
  if (!Number.isSafeInteger(n) || n <= 0) throw Error('预算应为正整数')
  return n
}
function main() {
  const { values: v } = parseArgs({
    options: {
      batches: { type: 'string' },
      budget: { type: 'string' },
      top: { type: 'string' },
      seconds: { type: 'string' },
    },
  })
  const batches = positive(v.batches, 1),
    top = positive(v.top, 3)
  const until = v.seconds === undefined ? Infinity : performance.now() + positive(v.seconds, 30) * 1000
  const shouldYield = () => performance.now() >= until
  const dir = cacheDirectory(),
    output = process.env.HSR_BOARD_DIR
  if (!output || resolve(output) === dir || existsSync(join(dir, 'offline.json')))
    throw Error('请指定独立正式榜单')
  const status = () =>
    read<{ jobId: string; schema: string; state: string; errorCount?: number }>(
      join(dir, 'status.json'),
    )
  const { jobId } = status()
  function idle() {
    const s = status()
    return (
      !!jobId &&
      s.jobId === jobId &&
      s.schema === rollSchema &&
      s.state === 'done' &&
      !s.errorCount &&
      !existsSync(join(dir, 'control.lock'))
    )
  }
  if (!idle()) return console.log('等待正式榜单完成')
  const release = claim(dir, 'idle.lock')
  try {
    readRegistry(dir)
    const state = currentFrontier(dir, jobId)
    const feed = state.feed
    const file = join(dir, frontierName)
    for (let i = 0; i < batches && idle(); i++) {
      if (i && shouldYield()) break
      const { target, tier, key, cycle } = nextCell(
        feed.visits!,
        process.env.BOARD_NODE_REPLAYS ? siegeNode : undefined,
      )
      const capped = budgetCap(benchGrades[tier]) !== undefined
      const budget = positive(v.budget, capped ? 180 : 120)
      const manifest = read<{
        revision: string
        budgetRule?: string
        jobId: string
        state: string
        errors: number
        version: string
      }>(join(output, 'manifest.json'))
      if (
        !/^\d{13}-[0-9a-f]{8}$/.test(manifest.revision) ||
        manifest.version !== version ||
        manifest.budgetRule !== highBudgetRule ||
        manifest.jobId !== jobId ||
        manifest.state !== 'done' ||
        manifest.errors
      )
        return console.log('等待完整的当前批次')
      const history = read<SeasonSnapshot>(
        join(output, manifest.revision, 'season', target.id + '.json'),
      )
      if (history.id !== target.id || history.version !== version || history.samples !== benchSamples)
        throw Error('对照节点已过期')
      const seen = (state.leads[key] ??= [])
      // 同节点其他档已试过的主输出轻度降序，不跨档排除任何队伍。
      const siblings = Object.entries(state.leads)
        .filter(([k]) => k.startsWith(target.id + '/') && k !== key)
        .flatMap(([, ids]) => ids.slice(-1))
      // 单关的新打法也能衍生下一批组合。正式对照始终只读已注册队，不能拿自己的初筛成绩作证。
      const source = [
        ...lineups,
        ...feed.items
          .filter(
            (d) =>
              d.node === target.id &&
              d.tier === tier &&
              !lineups.some((l) => rosterKey(l.team) === rosterKey(d.line.team)),
          )
          .map((d) => d.line),
      ]
      const training = appendFindings(history, feed)
      const { pool, required, why, opening } = discoveryPool({
        lines: source,
        history: training,
        target,
        tier,
        cycle,
        seen: [...siblings, ...seen],
      })
      const result = discoveryBatch({
        state,
        target,
        tier,
        history,
        source,
        pool,
        opening,
        required,
        why,
        budget,
        top,
        shouldYield,
        idle,
      })
      // 正式任务抢占时也保存已消费的场次与待核提名，但绝不覆盖新任务。
      const latest = status()
      if (latest.jobId !== jobId || latest.schema !== rollSchema) return
      const temp = file + '.' + process.pid + '.tmp'
      writeFileSync(temp, JSON.stringify(state) + '\n')
      renameSync(temp, file)
      console.log(JSON.stringify(result))
    }
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main()
