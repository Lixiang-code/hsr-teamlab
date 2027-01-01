// 常规探索逐格轮换，另留至多一个单关复核名额追测已入选的阵容。
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { version } from '../src/engine/model'
import { lineups, type Lineup } from '../src/engine/lineups'
import { appendFindings, type Discovery, type DiscoveryFeed } from '../src/engine/discoveries'
import { seasonChoices, seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { seasonOrder, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { highBudgetRule } from '../src/engine/liveBoard'
import { budgetCap } from '../src/engine/teamBudget'
import { cacheDirectory, claim } from './boardLock'
import { rollSchema, shot } from './boardRound'
import { readRegistry } from './boardRoster'
import { discoveryPool } from './discoveryPool'
import { propose, rosterKey } from './scoutGroups'
import { scout, selectNominees, verifyCount, verifyPreview } from './scoutSearch'
import {
  admissionVersion,
  completeFinding,
  creditHistory,
  historyWindow,
  planHistory,
  type HistoryHint,
  type HistoryQueue,
} from './discoveryHistory'
import { nextFollowup } from './discoveryFollowup'
import { sameOutfit, teamOutfits, type Outfit } from '../src/engine/benchKits'
import { retained } from '../src/engine/seasonLife'
import {
  type DiscoveryQueue,
  discoveryScope,
  legacyQueue,
  reviewPending,
  saveSuggestion,
  skipRegistered,
} from './discoveryQueue'
import { admission, verifyDiscovery } from './discoveryVerify'
import { featured, type ClassifiedDiscovery } from './discoveryAlternatives'
import { rosterSize, freezeNode, type Benchmark, type Finding } from './discoveryPolicy'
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
  benchmark?: Benchmark
  benchmarkRules?: string
  selectionRevision?: string
  declined?: Discovery[]
  history?: HistoryQueue
  regularDue?: boolean
  followTurn?: number
  crossMisses?: Record<string, string[]>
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
  if (!data || data.schema !== rollSchema) return newFrontier(jobId)
  if (data.jobId !== jobId) {
    const next = newFrontier(jobId)
    // 同一期换任务只继承对照，首次读取正式清单再核对规则。候选、落选记录与队列按任务隔离。
    if (data.benchmarkRules && data.benchmark) {
      next.benchmarkRules = data.benchmarkRules
      next.benchmark = data.benchmark
    }
    return next
  }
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
export function shortlist(all: Discovery[], target: SeasonTarget, tier: number, limit = Infinity) {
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
// 既有记录采用最近一次同任务发布的分层。关卡、档位、四人和复测时间都相同才回填。
// 新入选且尚未发布的队伍继续使用自己的正式复核结论，不清空已试队伍或重新开战。
export function refreshSelection(state: Frontier, output: string | undefined) {
  if (!output || !existsSync(join(output, 'manifest.json'))) return
  const m = read<{ revision: string; jobId: string; state: string; errors: number }>(
    join(output, 'manifest.json'),
  )
  if (
    m.jobId !== state.jobId ||
    m.state !== 'done' ||
    m.errors ||
    !/^\d{13}-[0-9a-f]{8}$/.test(m.revision) ||
    m.revision === state.selectionRevision
  )
    return
  const file = join(output, m.revision, 'seasonPicks.json')
  if (!existsSync(file)) return
  const items = read<{ findings?: { items: ClassifiedDiscovery[] } }>(file).findings?.items
  if (!items) return
  const key = (d: Discovery) => [d.node, d.tier, d.line.id, d.at].join('/')
  const published = new Map(items.map((d) => [key(d), d.alternative]))
  for (const d of state.feed.items as ClassifiedDiscovery[]) {
    const match = published.get(key(d))
    if (match !== undefined) d.alternative = match
  }
  state.selectionRevision = m.revision
}
// 重复达标、全榜第一及补上空缺的优先。完整复核结果落盘后不重试落选队。
export function promotion(feed: DiscoveryFeed, lines: Lineup[], tried: (id: string) => boolean) {
  const known = new Set(lines.map((l) => rosterKey(l.team)))
  const candidates = feed.items.filter(
    (d) => featured(d) && !known.has(rosterKey(d.line.team)) && !tried(d.line.id),
  )
  const hits = new Map<string, number>()
  for (const d of candidates) hits.set(d.line.id, (hits.get(d.line.id) ?? 0) + 1)
  const priority = (d: Discovery) =>
    hits.get(d.line.id)! * 10 +
    (d.reason.includes('最高成绩') ? 6 : d.reason.includes('首次') ? 4 : 0) +
    d.row.clear
  return candidates.sort((a, b) => priority(b) - priority(a) || a.at - b.at)[0]
}
export function discoveryPolicy(state: Frontier, registered: Lineup[] = lineups) {
  return { size: rosterSize(registered, state.feed.items), benchmark: state.benchmark }
}

// 在同一规则和节点下固定对照，后续入选和晋升不会改变百分位分母。
export function freezeField(
  state: Frontier,
  historyFor: (t: SeasonTarget) => SeasonSnapshot,
  rules: string,
  skip?: string,
) {
  if (state.benchmarkRules !== rules) {
    if (state.benchmarkRules) {
      delete state.declined
      delete state.history
    }
    state.benchmarkRules = rules
    state.benchmark = {}
  }
  const field = (state.benchmark ??= {})
  for (const target of seasonTargets) {
    if (target.id === skip || field[target.id]) continue
    const h = historyFor(target)
    if (h.id !== target.id || h.samples !== benchSamples || h.rows.length !== benchGrades.length)
      throw Error('对照节点不完整')
    field[target.id] = freezeNode(h)
  }
}

function recordFinding(
  state: Frontier,
  target: SeasonTarget,
  tier: number,
  line: Lineup,
  why: string,
  trial: ReturnType<typeof verifyDiscovery>,
) {
  const { feed } = state
  const { row, reference, reason, competition } = trial
  const finding: Finding = {
    line,
    node: target.id,
    tier,
    why,
    row,
    reference,
    reason,
    at: Date.now(),
    competition,
    alternative: trial.alternative,
  }
  if (!trial.qualified) {
    // 只在私有断点保存六场原始结果。以后调整准入线可直接复评，不再模拟。
    ;(state.declined ??= []).push({ ...finding, reference: undefined })
    return false
  }
  feed.items = shortlist([...feed.items, finding], target, tier)
  return feed.items.includes(finding)
}

// 只复评同一任务、同一规则下的完整成绩。已登记、已收录和已接管节点均让位。
export function reassess(
  state: Frontier,
  registered: Lineup[],
  historyFor: (t: SeasonTarget) => SeasonSnapshot,
  skip?: string,
) {
  const known = new Set(registered.map((l) => rosterKey(l.team)))
  const token = (d: Discovery) => [d.node, d.tier, rosterKey(d.line.team)].join('/')
  const seen = new Set(state.feed.items.map(token))
  const accepted: string[] = []
  const cache = new Map<string, SeasonSnapshot>()
  state.declined = (state.declined ?? []).filter((d) => {
    const target = seasonTargets.find((t) => t.id === d.node)
    if (!target || target.id === skip) return true
    if (known.has(rosterKey(d.line.team)) || seen.has(token(d))) return false
    if (!benchGrades[d.tier] || !completeFinding(d)) return true
    const history = cache.get(d.node) ?? historyFor(target)
    cache.set(d.node, history)
    if (history.id !== d.node || history.samples !== benchSamples) throw Error('历史节点不匹配')
    const policy = discoveryPolicy(state, registered)
    const verdict = admission({ line: d.line, target, tier: d.tier, history, policy }, d.row)
    if (!verdict.qualified) return true
    const item: Finding = {
      ...d,
      reason: verdict.reason,
      reference: verdict.reference,
      competition: verdict.competition,
      alternative: verdict.alternative,
    }
    state.feed.items.push(item)
    seen.add(token(d))
    accepted.push(token(d))
    return false
  })
  if (accepted.length) state.feed.updatedAt = Date.now()
  return accepted
}

// 升级与普通窗口共用私有断点和锁。新规则只扫描一次旧记录，不将新落选队反复送回队列。
export function prepareHistory(
  state: Frontier,
  registered: Lineup[],
  historyFor: (t: SeasonTarget) => SeasonSnapshot,
  skip?: string,
  hints: HistoryHint[] = [],
) {
  if (state.history?.version === admissionVersion) return
  const accepted = reassess(state, registered, historyFor, skip)
  // 取消达标次数门槛只需重看已完成的六场，无需重建旧初筛队列或清空已花的预算。
  if (state.history?.version === 'competition-600-v1' && !hints.length)
    state.history.version = admissionVersion
  else state.history = planHistory(state, registered, hints, skip)
  return { version: admissionVersion, accepted, pending: state.history.pending.length }
}

export function recoverHistory(
  state: Frontier,
  registered: Lineup[],
  historyFor: (t: SeasonTarget) => SeasonSnapshot,
  options: { budget: number; top: number; skip?: string; stop: () => boolean },
  simulate = shot,
) {
  const cache = new Map<string, SeasonSnapshot>()
  return historyWindow(
    state,
    registered,
    {
      ...options,
      verify(target, tier, line, why, measured) {
        const history = cache.get(target.id) ?? historyFor(target)
        cache.set(target.id, history)
        const trial = verifyDiscovery(
          { line, tier, target, history, policy: discoveryPolicy(state, registered) },
          measured,
        )
        return recordFinding(state, target, tier, line, why, trial)
      },
    },
    simulate,
  )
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
  verifySlots?: number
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
    while (queue.nominated.length && verified < (input.verifySlots ?? top)) {
      if (stop()) {
        for (const item of queue.nominated) item.reason = 'pause'
        return
      }
      const item = queue.nominated[0]
      const line = propose(item.team)
      const trial = verifyDiscovery(
        { line, tier, target, history, policy: discoveryPolicy(state), suggestion: item },
        simulate,
      )
      runs += trial.runs
      verified++
      queue.nominated.shift()
      done.add(rosterKey(line.team))
      if (recordFinding(state, target, tier, line, item.why, trial))
        accepted.push(line.id + ' ' + trial.reason)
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
              ...feed.items
                .filter((d) => d.node === target.id && d.tier === tier)
                .map((d) => rosterKey(d.line.team)),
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
  delete state.regularDue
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

// 预试只决定是否继续，正式成绩一律取目标节点本档的独立复核。
export function followDiscovery(
  state: Frontier,
  registered: Lineup[],
  historyFor: (target: SeasonTarget) => SeasonSnapshot,
  {
    skip,
    idle = () => true,
    shouldYield,
    budget,
  }: Pick<Batch, 'budget' | 'idle' | 'shouldYield'> & { skip?: string },
  simulate = shot,
) {
  if (!idle()) return
  // 自定义小窗口最多分出五分之一做预试，仍可使用独立的邻档复核名额。
  const next = nextFollowup(state, registered, skip, budget >= verifyCount * 5)
  if (!next) return
  const { target, origin, key, tier, kind } = next
  const scope = discoveryScope(target, tier)
  const queue = state.queues[scope]
  const matches = (item: { team: string[] }) => rosterKey(item.team) === key
  const prior = queue?.nominated.find(matches) ?? queue?.pending.find(matches)
  const saved = prior && prior.reason !== 'gate' && prior.reason !== 'legacy' ? prior : undefined
  const line = propose(saved?.team ?? origin.line.team)
  let suggestion: { roles: Outfit; choice?: string } | undefined = saved
  const grade = ['低配', '高配', '顶配', '中配'][origin.tier]
  const from = seasonTargets.find((t) => t.id === origin.node)!
  const why =
    { tier: '相邻档', node: '跨节点', mode: '跨玩法' }[kind] +
    '复核 · 来自' +
    from.season +
    ' · ' +
    from.label +
    ' ' +
    grade
  const log = { kind, from: origin.node + '/' + origin.tier, key: target.id + '/' + tier, id: line.id }
  const { feed } = state
  let preview = 0
  function record(runs: number) {
    if (!prior) feed.checked++
    feed.runs += runs
    feed.updatedAt = Date.now()
    state.regularDue = true
    state.followTurn = (state.followTurn ?? 0) + 1
  }
  if (kind !== 'tier' && !prior) {
    // 跨节点保留同档配装建议，增益由目标关卡重新选。
    const kits = teamOutfits(line, benchGrades[tier])
    const roles = kits.find((o) => sameOutfit(line.team, o, origin.row.roles)) ?? kits[0]
    const choice = seasonChoices(target, line)[0]
    const probe = verifyPreview({ line, roles, choice }, target, tier, simulate)
    if (!probe) throw Error('追测队伍没有合法配装')
    preview = probe.samples
    const close =
      retained(target, probe.best) ||
      (target.mode === 'pf' && (probe.best.score ?? 0) >= (target.goal ?? 30000) * 0.9)
    if (!probe.qualified && !close) {
      // 追测未过初筛只阻止重复派发。常规探索仍可独立找到其他配装。
      const misses = (state.crossMisses ??= {})
      ;(misses[scope] ??= []).push(key)
      record(preview)
      return { ...log, preview, verified: false as const, reason: '两场预试未接近达标线' }
    }
    suggestion = { roles, choice }
    if (!idle() || shouldYield?.()) {
      const waiting = (state.queues[scope] ??= { pending: [], nominated: [] })
      waiting.nominated.push({ team: line.team, roles, choice, why, reason: 'pause' })
      record(preview)
      return { ...log, preview, verified: false as const, reason: '转入目标档待核队列' }
    }
  }
  const trial = verifyDiscovery(
    {
      line,
      tier,
      target,
      history: historyFor(target),
      policy: discoveryPolicy(state, registered),
      suggestion,
    },
    simulate,
  )
  const accepted = recordFinding(state, target, tier, line, why, trial)
  if (queue) {
    queue.nominated = queue.nominated.filter((v) => !matches(v))
    queue.pending = queue.pending.filter((v) => !matches(v))
  }
  ;(state.checked[scope] ??= []).push(key)
  feed.verified++
  record(preview + trial.runs)
  return {
    ...log,
    preview,
    verified: true as const,
    runs: trial.runs,
    accepted,
    reason: trial.reason,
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
      reassess: { type: 'boolean' },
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
      const skip = process.env.BOARD_NODE_REPLAYS ? siegeNode : undefined
      const { target, tier, key, cycle } = nextCell(feed.visits!, skip)
      const capped = budgetCap(benchGrades[tier]) !== undefined
      const budget = positive(v.budget, capped ? 180 : 120)
      const manifest = read<{
        revision: string
        budgetRule?: string
        rules?: string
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
      const historyFor = (node: SeasonTarget) => {
        const history = read<SeasonSnapshot>(
          join(output, manifest.revision, 'season', node.id + '.json'),
        )
        if (history.id !== node.id || history.version !== version || history.samples !== benchSamples)
          throw Error('对照节点已过期')
        return history
      }
      freezeField(state, historyFor, manifest.rules ?? manifest.jobId, skip)
      refreshSelection(state, output)
      if (v.reassess) {
        const accepted = reassess(state, lineups, historyFor, skip)
        if (!idle()) return
        const temp = file + '.' + process.pid + '.tmp'
        writeFileSync(temp, JSON.stringify(state) + '\n')
        renameSync(temp, file)
        return console.log(JSON.stringify({ accepted, remaining: state.declined?.length, runs: 0 }))
      }
      const { runs, checked, verified } = feed
      const started = performance.now()
      const upgrade = prepareHistory(state, lineups, historyFor, skip)
      const historyBatch = recoverHistory(state, lineups, historyFor, {
        budget,
        top,
        skip,
        stop: () => shouldYield() || !idle(),
      })
      const followup = historyBatch
        ? undefined
        : followDiscovery(state, lineups, historyFor, { budget, skip, shouldYield, idle })
      const slots = top - Number(!!followup?.verified)
      // 单队复核不可中断。若它占用本窗口剩余时间的三分之一以上，下批整窗留给常规探索。
      const reserveNext = !!followup && performance.now() - started > (until - started) / 3
      let result
      if (!historyBatch && slots > 0 && idle() && (!followup || !shouldYield())) {
        const history = historyFor(target)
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
                featured(d) &&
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
        result = discoveryBatch({
          state,
          target,
          tier,
          history,
          source,
          pool,
          opening,
          required,
          why,
          budget: budget - (followup?.preview ?? 0),
          top,
          verifySlots: slots,
          shouldYield,
          idle,
        })
        creditHistory(state, result.runs)
        if (reserveNext) state.regularDue = true
      }
      // 正式任务抢占时也保存已消费的场次与待核提名，但绝不覆盖新任务。
      const latest = status()
      if (latest.jobId !== jobId || latest.schema !== rollSchema) return
      const temp = file + '.' + process.pid + '.tmp'
      writeFileSync(temp, JSON.stringify(state) + '\n')
      renameSync(temp, file)
      console.log(
        JSON.stringify({
          ...result,
          upgrade,
          historyBatch,
          followup,
          checked: feed.checked - checked,
          runs: feed.runs - runs,
          verified: feed.verified - verified,
          kept: feed.items.length,
          totalRuns: feed.runs,
        }),
      )
    }
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main()
