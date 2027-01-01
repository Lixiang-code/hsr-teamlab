// 一次空闲窗口只推进一个探索主题。入榜前逐档跑正式工作量，保留中间日志供下个窗口复用。
import {
  readdirSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  copyFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { version } from '../src/engine/model'
import { lineups, type Lineup } from '../src/engine/lineups'
import { benchGrades, benchSamples, pressureStages } from '../src/engine/teamBench'
import { teamOutfits } from '../src/engine/benchKits'
import { optimalKits } from '../src/engine/benchWinners'
import { seasonChoices, seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import {
  recordSeason,
  reviewQueue,
  seasonVerdict,
  isRetired,
  lifeKey,
  meets,
  summarizeLife,
} from '../src/engine/seasonLife'
import type { WorkLog } from './boardPlan'
import { cacheDirectory, claim } from './boardLock'
import { resumeSprint } from './board-sprint'
import { assessLife, extendHall, hallCheck, type CheckCache } from './boardLife'
import { dueReviews, reviewable, readRegistry, reviewPeriod, saveRegistry } from './boardRoster'
import { loadLog, rollSchema, runRound, storeLog, type Spec, type Log } from './boardRound'
import { coreResult, halfResult, nodeResult } from './boardAggregate'
import { addDefense, defensePilots } from './boardDefense'
import {
  scout,
  getTarget,
  rescueRegistered,
  initialVariants,
  pilotSample,
  realSample,
} from './scoutSearch'
import { checkSurvival, type Branch } from './scoutRescue'
import { siegeNode } from './nodeReplacement'
import { currentFrontier, promotion, discoveryPolicy, refreshSelection } from './board-discover'
import { rosterKey, propose } from './scoutGroups'

type Queue = {
  schema: string
  cycle: number
  pending: Lineup[]
  proposed?: import('../src/engine/lineups').DefensePlan[]
  node?: string
  tier?: number
  promotionJob?: string
  endurance?: number
  fitting?: { id: string; tier: number; node: string; roles: Record<string, string>; jobId: string }
  day?: string // 旧队列的日期，保留计数并在下次写入时移除
  coverage?: { jobId: string; cells: Record<string, SurvivalCell> }
  runs: number
  inconclusive?: Record<string, string>
  review?: { id: string; tier: number; mode: SeasonTarget['mode'] }
}
type SurvivalCell = { cursor: number; next: Record<string, number> }
// 每轮每队最多提名一套。游标逐队记录下一种首筛配装与增益，-1 表示本任务已覆盖。
function survivalCandidates(
  cell: SurvivalCell,
  source: Lineup[],
  target: SeasonTarget,
  g: number,
  limit: number,
) {
  const start = cell.cursor % source.length
  const branches: Branch[] = []
  const progress = new Map<string, { index: number; next: number }>()
  for (let i = 0; i < source.length && branches.length < limit; i++) {
    const index = (start + i) % source.length
    const line = source[index]
    const k = cell.next[line.id] ?? 0
    if (k < 0) continue
    const fits = initialVariants(line, g, teamOutfits(line, benchGrades[g])).filter((o) => !o.$survival)
    const choices = seasonChoices(target, line)
    if (k >= fits.length * choices.length) {
      cell.next[line.id] = -1
      continue
    }
    branches.push({ line, roles: fits[k % fits.length], choice: choices[Math.floor(k / fits.length)] })
    progress.set(line.id, { index, next: k + 1 === fits.length * choices.length ? -1 : k + 1 })
  }
  return {
    branches,
    record(report: ReturnType<typeof checkSurvival>, chosen?: string) {
      for (const { line, decision } of report.cases) {
        const { index, next } = progress.get(line.id)!
        if (decision === 'pending') break
        cell.cursor = index + 1
        // 同批若发现多套提名，只把这轮能进入复核的那一队计作已完成。
        if (decision !== 'confirmed' || !chosen || line.id === chosen) cell.next[line.id] = next
      }
    },
  }
}

const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))
function save(path: string, data: unknown) {
  const tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify(data) + '\n')
  renameSync(tmp, path)
}
export function seasonResult(target: SeasonTarget, s: Spec, log: Log): SeasonRow | undefined {
  const half = pressureStages.findIndex((id) => target.id === id)
  if (half < 0) return nodeResult(target, s, log)
  const kits = s.options.map((_, k) => coreResult(s, log, k))
  if (kits.some((k) => !k)) return
  const best = optimalKits(kits.map((k) => k!))
  return halfResult(target, s, log, best.picks[8 + half], best.pressure[half])
}
function specification(line: Lineup, g: number): Spec {
  return { line, g, index: 0, options: teamOutfits(line, benchGrades[g]) }
}
function integer(value: string | undefined, fallback: number) {
  const n = Number(value ?? fallback)
  if (!Number.isSafeInteger(n) || n < 1) throw Error('次数必须是正整数')
  return n
}
function main() {
  const { positionals, values: v } = parseArgs({
    allowPositionals: true,
    options: {
      node: { type: 'string' },
      tier: { type: 'string' },
      mode: { type: 'string' },
      pool: { type: 'string' },
      required: { type: 'string' },
      avoid: { type: 'string' },
      budget: { type: 'string' },
      top: { type: 'string' },
      limit: { type: 'string' },
      auto: { type: 'boolean' },
      assess: { type: 'boolean' },
      seconds: { type: 'string' },
      heroes: { type: 'string' },
      teams: { type: 'string' },
      rescue: { type: 'boolean' },
      gate: { type: 'boolean' },
      publish: { type: 'boolean' },
      promote: { type: 'boolean' },
      slice: { type: 'string' },
    },
  })
  const action = positionals[0]
  if (positionals.length !== 1 || !['idle', 'review', 'settle', 'stage', 'survival'].includes(action))
    throw Error('请选择 idle、review、settle、survival 或 stage')
  if (v.auto && action !== 'review') throw Error('--auto 仅用于退役复查')
  if (v.assess && !v.auto) throw Error('--assess 仅在自动复查窗口可用')
  const dir = cacheDirectory()
  const stage = action === 'stage'
  if (stage && v.publish) throw Error('离线复核不能直接发布')
  if (stage) {
    mkdirSync(dir, { recursive: true })
    const mark = join(dir, 'offline.json')
    if (!existsSync(mark)) {
      if (readdirSync(dir).length) throw Error('离线复核须使用空目录')
      save(mark, { schema: rollSchema })
    }
    if (read<{ schema: string }>(mark).schema !== rollSchema || existsSync(join(dir, 'control.json')))
      throw Error('离线目录不匹配')
  }
  if (!stage && existsSync(join(dir, 'offline.json'))) throw Error('正式榜单不能使用离线目录')
  const output = process.env.HSR_BOARD_DIR
  if ((action === 'settle' || v.publish) && (!output || dir === resolve(output)))
    throw Error('请设置独立的 HSR_BOARD_DIR')
  const status = () =>
    existsSync(join(dir, 'status.json'))
      ? read<{ state: string; schema: string; jobId: string; errorCount: number; updatedAt: number }>(
          join(dir, 'status.json'),
        )
      : undefined
  const initial = status()
  const idle = () => {
    if (existsSync(join(dir, 'control.lock'))) return false
    const s = status()
    return stage
      ? !s
      : s?.schema === rollSchema && s.state === 'done' && !s.errorCount && s.jobId === initial?.jobId
  }
  if (!idle()) {
    if (v.auto || ['idle', 'survival'].includes(action)) return console.log('等待正式榜单完成')
    throw Error('正式榜单尚未就绪，离线复核请使用独立空目录')
  }
  const release = claim(dir, 'idle.lock')
  try {
    const reg = readRegistry(dir)
    const work = join(dir, 'maintenance', rollSchema)
    mkdirSync(work, { recursive: true })
    const path = join(work, 'queue.json')
    const q: Queue = existsSync(path)
      ? read(path)
      : { schema: rollSchema, cycle: reg.cursor, pending: [], runs: 0 }
    if (q.schema !== rollSchema) throw Error('需重新评估跨版本提名')
    delete q.day
    if (q.promotionJob && q.promotionJob !== initial?.jobId) {
      q.pending = []
      delete q.promotionJob
    }
    const ceiling = v.slice === undefined ? Infinity : q.runs + integer(v.slice, 320)
    const until = v.seconds === undefined ? Infinity : performance.now() + 1000 * integer(v.seconds, 30)
    const shouldYield = () => q.runs >= ceiling || performance.now() >= until || !idle()
    function empty(message: string) {
      if (process.send) process.exitCode = 3
      console.log(message)
    }
    // 被独立引擎接管的节点仍保留完整底稿，但不以旧引擎的成绩作为达标依据。
    const independent = (id: string) => !!process.env.BOARD_NODE_REPLAYS && id === siegeNode
    const budget = integer(v.budget, action === 'survival' ? 90 : 500)
    const publish = () => {
      if (!v.publish) return
      const child = spawnSync(
        process.execPath,
        ['--import', 'tsx', fileURLToPath(new URL('./board-publish.ts', import.meta.url))],
        { stdio: 'inherit' },
      )
      if (child.status !== 0) throw Error('成绩已保存，需重新运行 boards:publish')
    }
    function commit(write: () => void) {
      if (!idle()) return false
      const unlock = claim(dir)
      try {
        if (status()?.jobId !== initial?.jobId) return false
        write()
        saveRegistry(dir, reg)
        save(path, q)
        publish()
        return true
      } finally {
        unlock()
      }
    }
    const proofFile = join(work, 'hall-life.json')
    const proofs: CheckCache =
      (action === 'settle' || action === 'review') && existsSync(proofFile) ? read(proofFile) : {}
    let checked = 0
    const check = hallCheck(proofs, shouldYield, () => {
      checked++
      q.runs++
    })
    const saveChecks = () => {
      if (!checked) return
      save(proofFile, proofs)
      save(path, q)
    }
    function assess(automatic: boolean) {
      if (!output || resolve(output) === dir) throw Error('请设置独立发布目录')
      const manifest = read<{
        state: string
        version: string
        errors: number
        revision: string
        publishedAt: number
        jobId?: string
      }>(join(output!, 'manifest.json'))
      if (
        manifest.version !== version ||
        manifest.state !== 'done' ||
        manifest.errors ||
        !/^\d{13}-[0-9a-f]{8}$/.test(manifest.revision) ||
        !manifest.jobId ||
        manifest.jobId !== initial?.jobId ||
        manifest.publishedAt < initial!.updatedAt
      )
        throw Error('只能结算匹配当前任务的完整正式榜单')
      const modes = [...new Set(seasonTargets.map((t) => t.mode))].filter(
        (mode) => !v.mode || mode === v.mode,
      )
      if (!modes.length) throw Error('未知玩法')
      const source = join(output, manifest.revision)
      const targets = seasonTargets.filter((t) => modes.includes(t.mode))
      const snapshots = targets.map((t) => {
        const snapshot = read<SeasonSnapshot>(join(source, 'season', t.id + '.json'))
        if (
          snapshot.id !== t.id ||
          snapshot.version !== version ||
          snapshot.samples !== benchSamples ||
          snapshot.rows.length !== benchGrades.length
        )
          throw Error('缺少正式成绩 ' + t.id)
        return snapshot
      })
      const state = currentFrontier(dir, manifest.jobId)
      const policy = {
        ...discoveryPolicy(state),
        discovered: new Set(reg.discoveries.map((l) => l.id)),
      }
      const result = assessLife(reg.history, lineups, targets, snapshots, check, !automatic, policy)
      saveChecks()
      if (result.postponed) {
        console.log('混沌补测已保存，下一轮继续', checked)
        if (!automatic || !result.overall.length) return
      }
      const before = JSON.stringify(reg.history)
      const previous = JSON.stringify(summarizeLife(reg.history))
      reg.history = result.entries
      if (automatic && before === JSON.stringify(reg.history)) return empty('本期退役判断无变化')
      const summary = summarizeLife(reg.history)
      if (
        !commit(() => {
          if (!automatic || JSON.stringify(summary) !== previous) {
            const archive = join(dir, 'archive', manifest.revision)
            mkdirSync(archive, { recursive: true })
            if (!automatic)
              for (const t of targets) {
                const file = t.id + '.json'
                copyFileSync(join(source, 'season', file), join(archive, file))
              }
            save(join(archive, 'history.json'), reg)
          }
        })
      )
        throw Error('已让位新任务，请重新结算')
      console.log(
        automatic ? '已检查本期' : '已结算',
        modes,
        '混沌补测',
        checked,
        '观察',
        summary.filter((e) => !isRetired(e)).length,
        '退役项',
        summary.filter(isRetired).length,
        '新综合退役',
        result.overall,
      )
    }
    if (action === 'settle') return assess(false)
    function test(
      line: Lineup,
      g: number,
      targets: SeasonTarget[],
      destination: string,
      requireBench = false,
    ) {
      const spec = specification(line, g)
      const log = loadLog(destination, spec)
      const active = new Set(
        targets.map((t) => (pressureStages.some((id) => id === t.id) ? 'bench' : t.id)),
      )
      if (requireBench || targets === seasonTargets) active.add('bench')
      if (
        active.has('bench') &&
        log.core.length &&
        (process.env.BOARD_SPRINT_CACHE ||
          log.core.some(
            (rows) =>
              rows?.length &&
              (rows.length < benchSamples || rows.some((row) => row.some((col) => col?.limit != null))),
          ))
      ) {
        const { updated, done } = resumeSprint(spec, log, shouldYield, () => q.runs++)
        if (updated) {
          storeLog(destination, log)
          save(path, q)
        }
        if (!done) return
      }
      for (let round = 0; round < benchSamples; round++) {
        if (shouldYield()) return
        let extra = 0,
          k = 0
        for (; k < spec.options.length; k++) {
          if (shouldYield()) break
          const n = runRound(spec, log, round, k, active)
          extra += n
          q.runs += n
        }
        if (extra) {
          storeLog(destination, log)
          save(path, q)
        }
        if (k < spec.options.length) return
      }
      const results = targets.map((t) => seasonResult(t, spec, log))
      if (
        results.some(
          (r) => !r || r.pending || r.tested != null || (r.samples ?? benchSamples) < benchSamples,
        )
      )
        return
      return { log, results }
    }
    if (action === 'review') {
      const automatic = !!v.auto
      // 独立节点缺测时不记失败，也不让同一支队连续用掉当期两个复查机会。
      const key = (entry: NonNullable<Queue['review']>) => [entry.mode, entry.id, entry.tier].join('/')
      const due = automatic
        ? dueReviews(reg).filter((entry) => q.inconclusive?.[key(entry)] !== reviewPeriod(entry))
        : reviewable(reg)
      const limit = automatic ? 1 : integer(v.limit, 2)
      const active = q.review
      const list = reviewQueue(due, lineups, reg.reviewCursor, limit, v.heroes?.split(','))
      const prior =
        active &&
        due.find(
          (e) => e.id === active.id && e.tier === active.tier && e.mode === active.mode && isRetired(e),
        )
      const queue = prior ? [prior, ...list.filter((e) => e !== prior)].slice(0, limit) : list
      if (automatic && !queue.length) return v.assess ? assess(true) : empty('没有到期的退役复查')
      for (const entry of queue) {
        if (shouldYield()) return
        const line = lineups.find((l) => l.id === entry.id)
        if (!line) continue
        const nodes = seasonTargets.filter((t) => t.mode === entry.mode)
        q.review = { id: line.id, mode: entry.mode, tier: entry.tier }
        save(path, q)
        const result = test(
          line,
          entry.tier,
          nodes,
          join(work, 'review', entry.mode + '-' + reg.reviewCursor),
        )
        if (!result) return console.log('复测已保存，下一轮继续', entry.id)
        const rows = result.results.map((r, i) => (independent(nodes[i].id) ? undefined : r))
        const event = extendHall(
          check,
          line,
          entry.tier,
          nodes,
          rows,
          seasonVerdict(nodes, rows, false),
          false,
        )
        saveChecks()
        if (!event) return console.log('混沌补测已保存，下一轮继续', checked)
        if (
          !commit(() => {
            if (event.result === 'pass') {
              const log: WorkLog = loadLog(dir, specification(line, entry.tier))
              log.boardJob = initial!.jobId
              for (const t of nodes) {
                if (result.log.nodes[t.id]) log.nodes[t.id] = result.log.nodes[t.id]
                if (log.screen) delete log.screen[t.id]
              }
              if (entry.mode === 'moc') {
                delete log.preservedPressure
                delete log.preservedCore
                log.core = result.log.core
                log.ready = {}
                if (log.screen) delete log.screen.bench
              }
              storeLog(dir, log)
            }
            reg.history[reg.history.indexOf(entry)] = recordSeason({ ...entry, review: true }, event)
            reg.reviewCursor++
            if (automatic) {
              const spent = (reg.reviewBudget ??= {})
              const period = reviewPeriod(entry)
              if (event.result === 'unknown') (q.inconclusive ??= {})[key(entry)] = period
              spent[period] = (spent[period] ?? 0) + 1
            }
            delete q.review
          })
        )
          return
        console.log(entry.id, event)
      }
      return
    }
    if (action === 'survival') {
      const paused = new Set(reg.history.filter(isRetired).map((e) => lifeKey(e.id, e.tier, e.mode)))
      if (q.fitting?.jobId !== initial!.jobId) delete q.fitting
      if (!q.fitting) {
        const automatic = !v.teams && !v.node && v.tier === undefined
        const jobId = initial!.jobId
        if (q.coverage?.jobId !== jobId) q.coverage = { jobId, cells: {} }
        const teams = v.teams?.split(',')
        const cells = seasonTargets.length * benchGrades.length
        const first = q.endurance ?? 0
        let selected:
          | {
              target: SeasonTarget
              g: number
              source: Lineup[]
              cycle: number
              check?: ReturnType<typeof survivalCandidates>
            }
          | undefined
        for (let i = 0; i < (automatic ? cells : 1); i++) {
          const cycle = first + i
          const target = v.node
            ? getTarget(v.node)
            : seasonTargets[Math.floor(cycle / 4) % seasonTargets.length]
          if (independent(target.id)) continue
          const g = Number(v.tier ?? [3, 1, 0, 2][cycle % 4])
          const source = lineups.filter(
            (line) =>
              line.style === 'rush' &&
              (!teams || teams.includes(line.id)) &&
              !paused.has(lifeKey(line.id, g, target.mode)),
          )
          if (!source.length) continue
          const cell = (q.coverage.cells[target.id + '/' + g] ??= { cursor: 0, next: {} })
          const check = automatic ? survivalCandidates(cell, source, target, g, budget) : undefined
          if (check && !check.branches.length) continue
          selected = { target, g, source, cycle, check }
          break
        }
        if (!selected) return empty('当前没有待复查的三拐一')
        const { target, g, source, cycle, check } = selected
        const top = integer(v.limit, 4)
        if (shouldYield()) return
        const report = check
          ? checkSurvival(check.branches, {
              target,
              tier: g,
              budget,
              top,
              pilot: pilotSample + (cycle % 500),
              real: realSample,
              shouldYield,
            })
          : rescueRegistered({
              node: target.id,
              tier: g,
              budget,
              seed: cycle,
              source,
              top,
              shouldYield,
            })
        // 自动预筛每个节点每档只保留最新一份诊断，正式复测日志单独保存。
        save(join(work, 'survival-' + (automatic ? target.id + '-' + g : cycle) + '.json'), report)
        q.runs += report.stats.runs
        q.endurance = cycle + 1
        const result = report.survival.find((r) => addDefense(r.line, g, r.roles))
        check?.record(report, result?.line.id)
        if (result)
          q.fitting = {
            id: result.line.id,
            tier: g,
            node: target.id,
            roles: result.roles,
            jobId: initial!.jobId,
          }
        save(path, q)
        console.log('配装初筛', report.stats)
        if (!result) return
      }
      const item = q.fitting!
      const line = lineups.find((l) => l.id === item.id)!
      const g = item.tier
      if (
        !line ||
        seasonTargets.some((t) => t.id === item.node && paused.has(lifeKey(line.id, g, t.mode)))
      ) {
        delete q.fitting
        save(path, q)
        return
      }
      const fit = addDefense(line, g, item.roles)
      if (!fit) {
        delete q.fitting
        save(path, q)
        return
      }
      const before = specification(line, g)
      const log = loadLog(dir, before)
      const destination = join(work, 'survival-' + q.endurance)
      if (shouldYield()) return
      const detailed =
        !Object.keys(log.ready).length &&
        !log.screen?.bench?.deferred?.length &&
        log.core.every((rows) => rows?.length === benchSamples)
      if (detailed && !existsSync(join(destination, line.id + '-' + g + '.json')))
        storeLog(destination, defensePilots(log))
      const active = seasonTargets.filter((t) => !paused.has(lifeKey(line.id, g, t.mode)))
      const measured = test(fit.next, g, active, destination, true)
      if (!measured) return console.log('保命复核已保存')
      const changes = active.flatMap((t, i) => {
        if (independent(t.id)) return []
        const row = measured.results[i]!
        const old = seasonResult(t, before, log)
        if (!old || row.roles.$survival !== item.roles.$survival || seasonOrder(t, row, old) >= 0)
          return []
        return [{ node: t.id, before: old, after: row }]
      })
      save(join(destination, 'comparison.json'), changes)
      if (
        !commit(() => {
          if (changes.length) {
            const next: WorkLog = { ...measured.log, boardJob: initial!.jobId }
            storeLog(dir, next)
            ;(reg.defense ??= []).push(fit.item)
          }
          delete q.fitting
        })
      )
        return
      console.log(
        '正式复核',
        item.id,
        '保命换装领先',
        changes.map((t) => t.node),
      )
      return
    }
    const pending = q.pending.filter(
      (l) => !lineups.some((a) => rosterKey(l.team) === rosterKey(a.team)),
    )
    q.pending = pending
    if (!q.pending.length && v.promote && action === 'idle') {
      const state = currentFrontier(dir, initial!.jobId)
      refreshSelection(state, output)
      const { feed } = state
      const candidate = promotion(
        { ...feed, items: feed.items.filter((d) => !independent(d.node)) },
        lineups,
        (id) => existsSync(join(work, id + '.json')),
      )
      if (!candidate) return empty('等待新的单关复核结果')
      q.pending = [candidate.line]
      q.proposed = []
      q.node = candidate.node
      q.tier = candidate.tier
      q.promotionJob = initial!.jobId
      q.cycle++
      save(path, q)
      console.log('从本期发现转入全榜复核', candidate.line.id, candidate.reason)
    }
    if (!q.pending.length) {
      const node = v.node
        ? getTarget(v.node)
        : seasonTargets[Math.floor(q.cycle / benchGrades.length) % seasonTargets.length]
      const tier = Number(v.tier ?? [1, 3, 0, 2][q.cycle % benchGrades.length])
      const result = scout({
        node: node.id,
        tier,
        source: lineups,
        shouldYield,
        gate: v.gate ?? tier === 0,
        rescue: v.rescue ?? !stage,
        budget,
        top: integer(v.top, 1),
        pool: v.pool?.split(','),
        required: v.required?.split(','),
        avoid: v.avoid?.split(','),
        seed: q.cycle,
      })
      save(join(work, 'search-' + q.cycle + '.json'), result)
      q.pending = result.candidates
      q.proposed = result.survival
        .filter((r) => q.pending.some((l) => l.id === r.line.id))
        .map((r) => ({ id: r.line.id, grade: benchGrades[tier], roles: r.roles }))
      q.tier = tier
      q.node = node.id
      q.runs += result.stats.runs
      q.cycle++
      save(path, q)
      console.log(
        '试探',
        result.stats,
        '新提名',
        q.pending.map((l) => l.name),
      )
      if (!q.pending.length) {
        return
      }
    }
    for (const candidate of [...q.pending]) {
      const line = propose(candidate.team)
      if (candidate.id !== line.id || !q.node || q.tier == null) throw Error('异常提名')
      const defense = q.proposed?.filter((d) => d.id === line.id) ?? []
      const contender = defense.length ? { ...line, defense } : line
      const destination = join(work, 'trial-' + q.cycle)
      const logs: Log[] = []
      const reasons: { tier: number; node: string; best?: number }[] = []
      for (let g = 0; g < benchGrades.length; g++) {
        const data = test(contender, g, seasonTargets, destination)
        if (!data) return console.log('探索已保存，下一轮继续', line.id, q.runs)
        logs.push(data.log)
        for (const [i, t] of seasonTargets.entries()) {
          if (independent(t.id)) continue
          const row = data.results[i]
          if (row && !row.pending && meets(t, row))
            reasons.push({
              tier: g,
              node: t.id,
              best: (t.mode === 'moc' ? row.bestTurn : row.score) ?? undefined,
            })
        }
      }
      save(join(work, line.id + '.json'), { line, reasons })
      if (
        !commit(() => {
          if (reasons.length) {
            for (const log of logs) {
              const official: WorkLog = { ...log, boardJob: initial?.jobId }
              storeLog(dir, official)
            }
            reg.discoveries.push(line)
            if (defense.length) (reg.defense ??= []).push(...defense)
          }
          reg.cursor = q.cycle
          q.pending.shift()
          if (!q.pending.length) delete q.promotionJob
        })
      )
        return
      console.log('正式复核', line.id, '达标节点与档位', reasons.length, '累计', q.runs)
    }
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main()
