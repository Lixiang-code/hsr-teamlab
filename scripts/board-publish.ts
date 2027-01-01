// 读各队原子日志构造同一代排行榜。只有整代文件都已落盘，读者才看得到新的清单。
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { tuneBoard, type Values, type BoardPart } from './boardOrderFeed'
import { warehouseFeed } from './boardWarehouseFeed'
import { prepareTransfers } from './boardTransfers'
import { getWarehouseCache, saveWarehousePlan } from './boardWarehouse'
import { planTactics } from './boardTacticFeed'
import { saveTacticPlan, getTacticCache } from './boardTactic'
import { saveOrderPlan, getOrderCache } from './boardOrder'
import { sameOutfit } from '../src/engine/benchKits'
import { limitedCones } from '../src/engine/stock'
import { version } from '../src/engine/model'
import { outlookKey, readOutlook } from './board-outlook'
import { guardRules } from './boardRuleCache'
import { collectRoles, readRoleFeed, type RoleSample } from './boardRoleFeed'
import { outlookRanking } from './outlookRanking'
import { readRegistry } from './boardRoster'
import { currentFrontier, discoveryPolicy } from './board-discover'
import { admission } from './discoveryVerify'
import type { Finding } from './discoveryPolicy'
import { rosterKey } from './scoutGroups'
import { summarizeLife } from '../src/engine/seasonLife'
import { lineups } from '../src/engine/lineups'
import {
  benchGrades,
  benchSamples,
  benchSeed,
  pressureStages,
  scoreTeams,
  type BenchData,
} from '../src/engine/teamBench'
import {
  type KitResult,
  optimalKits,
  compactResults,
  type BenchIndex,
  type SeasonIndex,
} from '../src/engine/benchWinners'
import { publishedTargets, seasonChoices } from '../src/engine/seasonTargets'
import { type SeasonSnapshot, type SeasonRow } from '../src/engine/seasonRanking'
import { highBudgetRule, type BoardManifest } from '../src/engine/liveBoard'
import { splitKits, originalSource, pairSeason, variantMarks } from './boardVariants'
import { budgetPair, finishMirror } from './boardBudgetMirror'
import { sprintOverlay } from './board-sprint'
import { readNodeReplacement, replaceNode, siegeNode } from './nodeReplacement'
import { verifyBudgetLog } from './board-budget'
import { coreResult, halfResult, nodeResult, nodeCoverage, portfolio } from './boardAggregate'
import {
  rollSchema,
  battleSchema,
  specs,
  loadLog,
  storeLog,
  baseStages,
  pilotCount,
  type Spec,
  type Log,
} from './boardRound'
import { halfToken, type Selector, type WorkLog } from './boardPlan'

const dir = process.env.BOARD_CACHE,
  destination = process.env.HSR_BOARD_DIR
if (!dir || !destination || resolve(dir) === resolve(destination))
  throw Error('设置独立的 BOARD_CACHE 和 HSR_BOARD_DIR 目录')
if (existsSync(join(dir, 'offline.json'))) throw Error('离线复核不能直接发布')
const root = resolve(destination)
const rules = guardRules(dir)
const read = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8'))
const optional = <T>(p: string): T | undefined => (existsSync(p) ? read<T>(p) : undefined)
const write = (p: string, data: unknown) => writeFileSync(p, JSON.stringify(data) + '\n')
const digest = (data: unknown) =>
  createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 12)
const id = Date.now() + '-' + randomUUID().slice(0, 8)
const stage = join(root, '.prepare-' + id)
const manifestPath = join(root, 'manifest.json')
const old = optional<BoardManifest & { rules?: string }>(manifestPath)
const previous =
  old &&
  old.budgetRule === highBudgetRule &&
  /^[A-Za-z0-9_-]{1,64}$/.test(old.revision) &&
  old.version === version
    ? join(root, old.revision)
    : undefined
const pair = process.env.BOARD_LOWER_CACHE ? budgetPair(dir) : undefined
const status = optional<{
  budget?: boolean
  budgetRule?: string
  schema?: string
  state: BoardManifest['state']
  kind: BoardManifest['kind']
  round: number
  kit: number
  updatedAt: number
  selector?: Selector
  probes?: number
  jobId?: string
  errorCount?: number
  completed?: number
  total?: number
}>(join(dir, 'status.json'))
if (pair && status) Object.assign(status, pair.status)
if (rules && (rules.jobId !== status?.jobId || (old && old.rules !== rules.snapshot.hash)))
  throw Error('发布目录或任务与战斗规则不符，请在独立目录构建并验收')
if (
  status?.schema &&
  status.schema !== rollSchema &&
  !(process.env.BOARD_SPRINT_CACHE && status.schema === battleSchema)
)
  throw Error('不能发布与当前模型版本不一致的缓存')
if (status?.budget && status.budgetRule !== highBudgetRule)
  throw Error('分金遗器规则已变更，请用原始基线重新试装')
const original = status?.budget
  ? originalSource(dir, status.jobId, process.env.BOARD_BASE_CACHE)
  : undefined
const registry = readRegistry(dir)
const ids = lineups.map((l) => l.id)
const list = specs()
const oldBoard = previous ? optional<BenchData>(join(previous, 'team-scores.json')) : undefined
const oldPicks = previous ? optional<BenchIndex>(join(previous, 'benchPicks.json')) : undefined
const oldScores = previous
  ? optional<{ scores: Record<string, Values[]> }>(join(previous, 'outfit-scores.json'))?.scores
  : undefined
const oldTiers = new Map(oldBoard?.rows.map((row) => [row.id, row.tiers]))
const memoryFile = join(dir, 'half-replays.cache')
const memory = optional<Record<string, SeasonRow>>(memoryFile) ?? {}
let completed = 0,
  total = 0,
  covered = 0,
  baseCompleted = 0,
  readErrors = 0
const targets = publishedTargets().map((t) => {
  const d = previous ? optional<SeasonSnapshot>(join(previous, 'season', t.id + '.json')) : undefined
  return {
    t,
    runs: 0,
    rows: benchGrades.map(() => [] as SeasonRow[]),
    old: d?.rows.map((arr) => new Map(arr.map((r) => [r.id, r]))),
  }
})
const parts = new Map<string, BoardPart[]>()
function prior(s: Spec): BoardPart | undefined {
  const k = s.line.id,
    g = s.g,
    t = oldTiers.get(k)?.[g]
  const p = oldPicks?.picks[k]?.[g],
    v = oldScores?.[k]?.[g]
  if (!t || !p || !v || p.some((x) => !s.options[x])) return
  return {
    modes: t.modes,
    pressure: t.pressure,
    picks: p,
    values: v.slice(0, s.options.length),
    tested: 0,
    candidates: s.options.length,
    pending: true,
  }
}
function waiting(s: Spec, log: Log, node: string) {
  if (
    status?.budget ||
    status?.kind !== 'incremental' ||
    !status.jobId ||
    (log as Log & { boardJob?: string }).boardJob === status.jobId
  )
    return false
  const sel = status.selector ?? {}
  return (
    (!sel.teams || sel.teams.includes(s.line.id)) &&
    (!sel.heroes || sel.heroes.some((id) => s.line.team.includes(id))) &&
    (!sel.tiers || sel.tiers.includes(s.g)) &&
    (!sel.nodes ||
      sel.nodes.includes(node) ||
      (baseStages.includes(node) && sel.nodes.includes('bench')) ||
      (node === 'bench' && sel.nodes.some((k) => baseStages.includes(k))))
  )
}
function collect(s: Spec) {
  const l = s.line,
    g = s.g,
    n = s.options.length
  let log: WorkLog & { budgetPrefix?: string }
  if (pair?.source && (g === 0 || g === 3)) {
    const source = loadLog(pair.source, s)
    const count = verifyBudgetLog(s, source)
    const old = loadLog(dir!, s)
    const current = verifyBudgetLog(s, old)
    assert.ok(count >= current, '低中配进度不可回退')
    if (count > current) storeLog(dir!, source)
  }
  try {
    log = loadLog(dir!, s)
    if (log.id !== l.id || log.tier !== g || !log.nodes || !log.ready || !Array.isArray(log.core))
      throw Error('原始记录不匹配')
  } catch {
    console.error('等待重新计算', l.id, g)
    readErrors++
    log = { id: l.id, tier: g, core: [], ready: {}, nodes: {} }
  }
  if (status?.budget && g === 1 && log.budgetPrefix) verifyBudgetLog(s, log)
  const preserved = status?.jobId && status.jobId === log.boardJob ? log.preservedPressure : undefined
  const sprint = process.env.BOARD_SPRINT_CACHE
    ? sprintOverlay(process.env.BOARD_SPRINT_CACHE, s, log)
    : undefined
  const options: KitResult[] = [],
    indices: number[] = []
  const values: Values = Array.from({ length: n }, () => null)
  let runs = 0
  for (let k = 0; k < n; k++) {
    const result = coreResult(s, log, k)
    if (!result) continue
    sprint?.apply(k, result.modes)
    if (preserved) result.pressure = preserved.trials[k]
    runs += (result.modes[0].samples ?? benchSamples) * baseStages.length
    indices.push(k)
    options.push(result)
    values[k] = compactResults(result)
  }
  const skipped = log.screen?.bench?.deferred?.length ?? 0
  const max = (n - skipped) * benchSamples * baseStages.length
  const stale = waiting(s, log, 'bench')
  const full = runs === max && !stale
  total += max
  if (!stale) {
    completed += runs
    baseCompleted += runs
  }
  const best = options.length && indices[0] === 0 ? optimalKits(options) : undefined
  const part: BoardPart | undefined = best
    ? {
        ...best,
        picks: best.picks.map((k) => indices[k]),
        values,
        tested: stale ? 0 : options.length,
        candidates: n,
        pending: !full,
      }
    : prior(s)
  const groups = best && !stale && !preserved ? splitKits(s, options, indices) : undefined
  const pairRow = pairSeason(s, log, groups, original)
  if (part) {
    if (groups) part.groups = groups
    if (part.tested) part.roles = collectRoles(log, part.picks, groups, sprint?.read)
    if (!parts.has(l.id)) parts.set(l.id, [])
    parts.get(l.id)![g] = part
  }
  let present = !!best && !stale
  for (const target of targets) {
    const { t } = target
    if (s.paused?.includes(t.id)) continue
    const half = pressureStages.findIndex((x) => x === t.id)
    let row: SeasonRow | undefined
    const delayed = waiting(s, log, t.id)
    if (half >= 0) {
      total++
      if (best) {
        const k = indices[best.picks[8 + half]],
          trial = best.pressure[half]
        const token = halfToken(s, half, k, trial)
        if (preserved) {
          assert.equal(k, preserved.slots[half], '迁移后实关的选装编号与成绩不一致')
          row = preserved.rows[half]
        } else if (log.ready[k] && memory[token]) {
          row = { ...memory[token] }
          if (!full) {
            row.samples = benchSamples
            row.tested = options.length
          } else {
            delete row.samples
            delete row.tested
          }
        } else {
          row = halfResult(t, s, log, k, trial)
          if (log.ready[k]) memory[token] = { ...row }
        }
        if (!delayed) {
          completed++
          target.runs++
        }
      }
    } else {
      const node = log.nodes[t.id]
      const countSelected = n - (log.screen?.[t.id]?.deferred?.length ?? 0)
      const required =
        pilotCount * (countSelected + seasonChoices(t, l).length - 1) +
        benchSamples -
        pilotCount +
        (node?.supplement ?? 0)
      const actual = node && !node.complete ? nodeCoverage(t, node) : undefined
      const count = node?.complete
        ? required - pilotCount * Math.max(0, countSelected - node.complete.candidates)
        : (actual?.covered ?? 0)
      total += required
      if (!delayed) {
        completed += count
        target.runs += actual?.runs ?? count
      }
      row = nodeResult(t, s, log)
    }
    if (!row || delayed) {
      present = false
      const prior = target.old?.[g]?.get(l.id)
      if (
        prior &&
        !prior.tactic &&
        !prior.paired?.tactic &&
        !prior.roles.$order &&
        !prior.paired?.roles.$order
      )
        row = { ...prior, pending: true }
      else if (row) row = { ...row, pending: true }
    }
    if (row) {
      const result = pairRow(t, portfolio(t, s, log, row), half)
      // 本批次只追加新选装，历史六场仍然有效。标明有多少组预算方案尚未比较。
      if (status?.budget && !full && options.length) {
        const updated = (r: SeasonRow) => ({
          ...r,
          candidates: n,
          tested: options.length,
          budgetPending: true,
        })
        target.rows[g].push({
          ...updated(result),
          ...(result.alternatives ? { alternatives: result.alternatives.map(updated) } : {}),
        })
      } else target.rows[g].push(result)
    }
  }
  if (present) covered++
}
for (const s of list) collect(s)
if (pair && !readErrors) finishMirror(dir, pair)
const builds = list.reduce((a, s) => a + s.options.length, 0)
const index: SeasonIndex = { ids, targets: {}, stamps: {} }
if (registry.discoveries.length) index.discoveries = registry.discoveries
if (registry.defense?.length) index.defense = lineups.flatMap((l) => l.defense ?? [])
if (registry.history.length) index.lifecycle = summarizeLife(registry.history)
const replayDir = process.env.BOARD_NODE_REPLAYS
const priorReplays = previous
  ? optional<SeasonIndex>(join(previous, 'seasonPicks.json'))?.replays
  : undefined
if (replayDir) {
  const entry = targets.find(({ t }) => t.id === siegeNode)
  if (!entry) throw Error('本期未发布此复算节点')
  const data = readNodeReplacement(replayDir, entry.t)
  index.replays = {
    [siegeNode]: replaceNode(entry.t, data, list, priorReplays?.[siegeNode], entry.old),
  }
  // 独立复算文件可能仍有整份旧名册，不能让它把暂停的队伍重新放回攻略。
  const paused = new Set(
    list.filter((s) => s.paused?.includes(siegeNode)).map((s) => s.line.id + '/' + s.g),
  )
  entry.rows = data.rows.map((rows, g) => rows.filter((row) => !paused.has(row.id + '/' + g)))
  entry.runs = data.runs
} else if (priorReplays?.[siegeNode] && priorReplays[siegeNode].engine !== rollSchema) {
  throw Error('本期节点已升级，旧规则发布器需要 BOARD_NODE_REPLAYS')
}
const dataCount = baseStages.length * benchSamples * builds
assert.ok(completed <= total && baseCompleted <= dataCount)
const state = readErrors
  ? 'failed'
  : completed === total
    ? 'done'
    : status?.state === 'running' && Date.now() - status.updatedAt > 300000
      ? 'paused'
      : status?.state === 'done'
        ? 'ready'
        : (status?.state ?? 'ready')
const tuning =
  state === 'done' && !status?.errorCount && status?.jobId && process.env.HSR_BOARD_ORDER !== '0'
    ? tuneBoard(status.jobId, list, parts, targets, index.replays, getOrderCache(dir))
    : undefined
const tactics =
  state === 'done' && !status?.errorCount && status?.jobId && process.env.HSR_BOARD_TACTIC !== '0'
    ? planTactics(status.jobId, list, targets, index.replays, getTacticCache(dir))
    : undefined
if (tuning?.orders.length) index.orders = tuning.orders
// 仅改本批次展示副本。顶配每个分项强制使用相同仓库条件的六场，不与旧的无仓库技成绩取高。
const passives =
  state === 'done' && !status?.errorCount && status?.jobId && process.env.HSR_BOARD_WAREHOUSE !== '0'
    ? warehouseFeed(status.jobId, index, getWarehouseCache(dir))
    : undefined
const byId = new Map(lineups.map((line, i) => [line.id, { i, line }]))
// 调速后原配可能反超分金方案。它原先也是让出限量光锥的备选，发布时按最终占用去重。
// 分金对照仍保留在 paired，不改动实测记录、获胜配装或候选数。
for (const { rows } of targets) {
  for (const [g, bucket] of rows.entries()) {
    for (const row of bucket) {
      if (!row.alternatives?.length) continue
      const line = byId.get(row.id)!.line
      const occupied = limitedCones(line, g, row.roles).join('/')
      const rest = row.alternatives.filter((a) => limitedCones(line, g, a.roles).join('/') !== occupied)
      if (rest.length) row.alternatives = rest
      else delete row.alternatives
    }
  }
}
const topTier = benchGrades.indexOf('极高')
if (passives) {
  for (const { t, rows } of targets) {
    for (const row of rows[topTier]) {
      const line = byId.get(row.id)!.line
      passives.node(t, line, topTier, row, parts.get(row.id)?.[topTier])
    }
  }
  for (const s of list) {
    const part = parts.get(s.line.id)?.[s.g]
    if (part) passives.bench(s, part)
  }
}
const picks: BenchIndex['picks'] = {},
  scores: Record<string, Values[]> = {}
const input = lineups.flatMap((l) => {
  const arr = parts.get(l.id)
  if (!arr || benchGrades.some((_, i) => !arr[i])) return []
  picks[l.id] = arr.map((x) => x.picks)
  scores[l.id] = arr.map((x) => x.values)
  return [{ id: l.id, results: arr.map((x) => x.modes), pressure: arr.map((x) => x.pressure) }]
})
if (!input.length) throw Error('首批榜单尚无四档齐备的阵容，保持上一版')
const baseStamp = process.env.BOARD_SPRINT_CACHE
  ? digest([version, scores, picks, input.map((x) => x.results.map((ms) => ms.map((m) => m.sprint)))])
  : digest([version, scores, picks])
const stamp = index.warehouse
  ? digest([baseStamp, index.orders, index.warehouse, input.map((x) => x.results[topTier])])
  : index.orders
    ? digest([baseStamp, index.orders])
    : baseStamp
const board: BenchData = {
  version,
  stamp,
  seed: benchSeed,
  samples: benchSamples,
  ...scoreTeams(input),
}
for (const row of board.rows)
  row.tiers.forEach((t, g) => {
    const q = parts.get(row.id)![g]
    if (q.groups) t.variants = variantMarks(q.groups, board.anchors, q.pending)
    if (!q.pending && q.candidates > q.tested) t.screened = q.candidates - q.tested
    if (q.pending) Object.assign(t, { tested: q.tested, candidates: q.candidates, pending: true })
  })
// 单关成绩独立发布。名册新增、正式复测或近邻改变后，按同一批榜单重新判断优势。
if ((state === 'done' || status?.budget) && status?.jobId && !status.errorCount) {
  const frontier = currentFrontier(dir, status.jobId)
  const { feed } = frontier
  const policy = discoveryPolicy(frontier)
  const registered = new Map(lineups.map((l) => [rosterKey(l.team), l]))
  if (feed.updatedAt)
    index.findings = {
      ...feed,
      items: feed.items.flatMap((d: Finding) => {
        if (index.replays?.[d.node]) return []
        const found = targets.find(({ t }) => t.id === d.node)
        const formal = registered.get(rosterKey(d.line.team))
        if (!found || (formal && formal.id !== d.line.id)) return []
        const { t: target, rows, runs } = found
        const tier = d.tier,
          line = formal ?? d.line
        const row = formal ? rows[tier]?.find((r) => r.id === line.id) : d.row
        if (
          !row ||
          row.pending ||
          row.screened ||
          (row.samples ?? benchSamples) !== benchSamples ||
          row.trials?.length !== benchSamples
        )
          return []
        const history = { rows, runs, samples: benchSamples, id: d.node, version }
        // 已登记队先前已套用顶配仓库技。临时队也要先确定最终六场，避免卡片理由和实绩错位。
        if (!formal && tier === topTier) passives?.node(target, line, tier, row)
        const { qualified, reference, reason, competition, alternative } = admission(
          { line, tier, target, history, policy: { ...policy, keeping: !!d.competition } },
          row,
        )
        // 临时队若按最终六场落选，仓库技索引也不能留下失去对应阵容的条目。
        if (!qualified && !formal && tier === topTier) delete index.warehouse?.[target.id]?.[line.id]
        return qualified
          ? [{ ...d, line, row, reference, reason, competition, alternative: alternative ?? null }]
          : []
      }),
    }
}
// 只在索引选装和正式资格确定后叠加。关卡和发现共用正式行时只归档一次。
const normalOutlook = readOutlook(dir)
const forecastKeys: { id: string; stage: string; key: string }[] = []
const outlook = outlookRanking({
  season(line, tier, t, row) {
    const item = normalOutlook.season(line, tier, t, row)
    if (rules && item && !row.tactic && !row.warehouse)
      forecastKeys.push({
        id: line.id,
        stage: t.id,
        key: outlookKey({
          line,
          g: tier,
          stage: t.id,
          roles: row.roles,
          choice: row.choice,
          sample: row.sample,
        }),
      })
    return item
  },
  bench(line, tier, stage, roles, sample) {
    const r = tier === topTier && passives?.forecasts.get(line.id + '/' + stage)
    if (r) return [r]
    if (rules)
      forecastKeys.push({
        id: line.id,
        stage,
        key: outlookKey({ line, g: tier, stage, roles, sample: sample ?? 0 }),
      })
    return normalOutlook.bench(line, tier, stage, roles, sample)
  },
})
const attachRoles = readRoleFeed(process.env.BOARD_ROLE_CACHE ?? dir)
for (const entry of board.rows) {
  const { line, i } = byId.get(entry.id)!
  for (const [tier, mark] of entry.tiers.entries()) {
    const s = list[i * benchGrades.length + tier]
    const roles = picks[entry.id][tier].map((k) => s.options[k])
    const projectedRoles: (RoleSample | undefined)[] = []
    const projected = outlook.bench(line, tier, mark, roles, board.anchors, projectedRoles)
    if (projected) mark.optimistic = projected
    const part = parts.get(entry.id)![tier]
    attachRoles(line, tier, mark, s.options, part.picks, part.roles, projectedRoles)
    delete part.roles
  }
}
for (const { t, rows } of targets) {
  // 更换计分规则时，乐观试算也只允许来自新规则。
  if (index.replays?.[t.id]) continue
  for (const [tier, bucket] of rows.entries())
    for (const row of bucket) {
      if (!row.tactic && !row.warehouse) delete row.optimistic
      if (row.pending) continue
      const result = outlook.season(byId.get(row.id)!.line, tier, t, row)
      if (result) row.optimistic = result
    }
  for (const item of index.findings?.items ?? []) {
    if (item.node !== t.id || byId.has(item.line.id)) continue
    const result = outlook.season(item.line, item.tier, t, item.row)
    if (result) item.row.optimistic = result
  }
}
// 低中高配只读取正式、乐观都已就绪的同号结果。独立重算节点自己携带乐观成绩。
if (passives) {
  for (const { t, rows } of targets) {
    rows.forEach((bucket, g) => {
      if (g !== topTier) for (const row of bucket) passives.node(t, byId.get(row.id)!.line, g, row)
    })
    for (const item of index.findings?.items ?? [])
      if (item.node === t.id && item.tier !== topTier && !byId.has(item.line.id))
        passives.node(t, item.line, item.tier, item.row)
  }
}
const manifest: BoardManifest = {
  ...(rules ? { rules: rules.snapshot.hash } : {}),
  ...passives?.progress(),
  active: true,
  ...tuning?.progress,
  ...tactics?.progress,
  budgetRule: highBudgetRule,
  highBudget: true,
  ...(pair?.high ? { highDone: pair.high.completed, highTotal: pair.high.total } : {}),
  version,
  revision: id,
  stamp,
  publishedAt: Date.now(),
  state,
  kind: status?.kind ?? 'full',
  completed,
  total,
  covered,
  expected: list.length,
  round: status?.round ?? 0,
  kit: status?.kit ?? 0,
  errors: Math.max(readErrors, status?.errorCount ?? 0),
  jobId: status?.jobId,
  jobDone: status?.completed,
  jobTarget: status?.total,
  ...(status?.budget && status.state !== 'done' ? { budget: true } : {}),
  probes: status?.probes,
}
try {
  mkdirSync(join(stage, 'season'), { recursive: true })
  write(join(stage, 'team-scores.json'), board)
  write(join(stage, 'benchPicks.json'), {
    version,
    stamp,
    builds: builds + (index.orders?.length ?? 0),
    picks,
  })
  write(join(stage, 'outfit-scores.json'), { version, stamp, scores })
  for (const { t, rows, runs } of targets) {
    if (!rows.some((r) => r.length)) continue
    const stamp = digest([version, t.id, rows])
    index.stamps![t.id] = stamp
    index.targets[t.id] = rows.map((rs, g) => {
      const map = new Map(rs.map((r) => [r.id, r]))
      return ids.map((key, i) => {
        const r = map.get(key)
        if (!r) return [0, null]
        const s = list[i * benchGrades.length + g]
        assert.equal(s.line.id, key)
        const k = s.options.findIndex((o) => sameOutfit(s.line.team, o, r.roles))
        assert.ok(k >= 0, '本期配装无法匹配 ' + key + ' ' + g)
        if (r.tactic) {
          const byStage = (index.tactics ??= {})
          ;(byStage[t.id] ??= {})[key + '/' + g] = r.tactic
        }
        return [k, r.choice ?? null]
      })
    })
    write(join(stage, 'season', t.id + '.json'), {
      stamp,
      version,
      id: t.id,
      samples: benchSamples,
      runs,
      ...(index.replays?.[t.id] ? { replay: index.replays[t.id] } : {}),
      rows,
    })
  }
  write(join(stage, 'seasonPicks.json'), index)
  try {
    manifest.transfer = prepareTransfers(
      stage,
      manifest,
      previous && old ? { folder: previous, manifest: old } : undefined,
    )
  } catch (error) {
    console.warn('本批改用完整榜单', error instanceof Error ? error.message : '')
  }
  const review = join(dir, 'outlook-review.json')
  write(review + '.' + id, { revision: id, version, items: outlook.review })
  renameSync(review + '.' + id, review)
  write(memoryFile + '.tmp', memory)
  renameSync(memoryFile + '.tmp', memoryFile)
  renameSync(stage, join(root, id))
  write(manifestPath + '.' + id, manifest)
  if (tuning) saveOrderPlan(dir, tuning.plan)
  if (passives) saveWarehousePlan(dir, passives.plan())
  if (tactics) saveTacticPlan(dir, tactics.plan)
  if (rules) {
    if (guardRules(dir, true)?.jobId !== manifest.jobId) throw Error('发布期间规则或任务变更')
    const path = join(dir, 'outlook-keys.json')
    write(path + '.' + id, { tasks: forecastKeys })
    renameSync(path + '.' + id, path)
  }
  renameSync(manifestPath + '.' + id, manifestPath)
  console.log(JSON.stringify(manifest))
} catch (e) {
  rmSync(stage, { recursive: true, force: true })
  throw e
}
