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
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import {
  misses,
  recordSeason,
  reviewQueue,
  seasonVerdict,
  settleSeason,
} from '../src/engine/seasonLife'
import type { WorkLog } from './boardPlan'
import { cacheDirectory, claim } from './boardLock'
import { dueReviews, readRegistry, reviewPeriod, saveRegistry } from './boardRoster'
import { loadLog, rollSchema, runRound, storeLog, type Spec, type Log } from './boardRound'
import { coreResult, halfResult, nodeResult } from './boardAggregate'
import { addDefense, defensePilots } from './boardDefense'
import { scout, getTarget, rescueRegistered } from './scoutSearch'
import { currentFrontier, promotion } from './board-discover'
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
  day: string
  runs: number
  review?: { id: string; tier: number; mode: SeasonTarget['mode'] }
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
      daily: { type: 'string' },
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
    if (['idle', 'survival'].includes(action)) return console.log('等待正式榜单完成')
    throw Error('正式榜单尚未就绪，离线复核请使用独立空目录')
  }
  const release = claim(dir, 'idle.lock')
  try {
    const reg = readRegistry(dir)
    const work = join(dir, 'maintenance', rollSchema)
    mkdirSync(work, { recursive: true })
    const path = join(work, 'queue.json')
    const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
    const q: Queue = existsSync(path)
      ? read(path)
      : { schema: rollSchema, cycle: reg.cursor, pending: [], day, runs: 0 }
    if (q.schema !== rollSchema) throw Error('需重新评估跨版本提名')
    if (q.day !== day) {
      q.day = day
      q.runs = 0
    }
    if (q.promotionJob && q.promotionJob !== initial?.jobId) {
      q.pending = []
      delete q.promotionJob
    }
    const daily = integer(v.daily, 12000)
    const ceiling = v.slice ? Math.min(daily, q.runs + integer(v.slice, 320)) : daily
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
    if (action === 'settle') {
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
      const archive = join(dir, 'archive', manifest.revision)
      mkdirSync(archive, { recursive: true })
      const source = join(output!, manifest.revision)
      for (const mode of modes) {
        const targets = seasonTargets.filter((t) => t.mode === mode)
        const snapshots = targets.map((t) => {
          const file = t.id + '.json'
          const original = join(source, 'season', file)
          const snapshot = read<SeasonSnapshot>(original)
          if (
            snapshot.version !== version ||
            snapshot.samples !== benchSamples ||
            snapshot.rows.length !== benchGrades.length
          )
            throw Error('缺少正式成绩 ' + t.id)
          copyFileSync(original, join(archive, file))
          return snapshot
        })
        reg.history = settleSeason(reg.history, lineups, targets, snapshots)
      }
      save(join(archive, 'history.json'), reg)
      if (!commit(() => {})) throw Error('已让位新任务，请重新结算')
      return console.log(
        '已结算',
        modes,
        '观察',
        reg.history.filter((e) => misses(e) === 2).length,
        '退役',
        reg.history.filter((e) => misses(e) >= 3).length,
      )
    }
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
      for (let round = 0; round < benchSamples; round++) {
        if (!idle() || q.runs >= ceiling) return
        let extra = 0
        for (let k = 0; k < spec.options.length; k++) {
          if (!idle() || q.runs >= ceiling) break
          const n = runRound(spec, log, round, k, active)
          extra += n
          q.runs += n
        }
        if (extra) {
          storeLog(destination, log)
          save(path, q)
        }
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
    const due = action === 'idle' && !q.pending.length ? dueReviews(reg) : []
    if (action === 'review' || due.length) {
      const automatic = action !== 'review'
      const limit = automatic ? 1 : integer(v.limit, 2)
      const active = q.review
      const list = reviewQueue(
        automatic ? due : reg.history,
        lineups,
        reg.reviewCursor,
        limit,
        v.heroes?.split(','),
      )
      const prior =
        active &&
        (automatic ? due : reg.history).find(
          (e) =>
            e.id === active.id && e.tier === active.tier && e.mode === active.mode && misses(e) >= 3,
        )
      const queue = prior ? [prior, ...list.filter((e) => e !== prior)].slice(0, limit) : list
      for (const entry of queue) {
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
        const event = seasonVerdict(nodes, result.results, false)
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
            Object.assign(entry, recordSeason({ ...entry, review: true }, event))
            reg.reviewCursor++
            if (automatic) {
              const spent = (reg.reviewBudget ??= {})
              const period = reviewPeriod(entry)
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
    if (q.runs >= daily) {
      if (process.send) process.exitCode = 3
      return console.log('今日探索预算已用完')
    }
    if (action === 'survival') {
      if (q.fitting?.jobId !== initial!.jobId) delete q.fitting
      if (!q.fitting) {
        if (q.runs + budget > daily) return console.log('待下次复测窗口')
        const cycle = q.endurance ?? 0
        const target = v.node
          ? getTarget(v.node)
          : seasonTargets[Math.floor(cycle / 4) % seasonTargets.length]
        const g = Number(v.tier ?? [3, 1, 0, 2][cycle % 4])
        const teams = v.teams?.split(',')
        const source = lineups.filter(
          (line) =>
            line.style === 'rush' &&
            (!teams || teams.includes(line.id)) &&
            !reg.history.some(
              (e) => e.id === line.id && e.mode === target.mode && e.tier === g && misses(e) >= 3,
            ),
        )
        if (!source.length) return console.log('当前没有待复查的三拐一')
        const report = rescueRegistered({
          node: target.id,
          tier: g,
          budget,
          seed: cycle,
          source,
          top: integer(v.limit, 4),
        })
        save(join(work, 'survival-' + cycle + '.json'), report)
        q.runs += report.stats.runs
        q.endurance = cycle + 1
        const result = report.survival.find((r) => addDefense(r.line, g, r.roles))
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
      const fit = addDefense(line, g, item.roles)
      if (!fit) {
        delete q.fitting
        save(path, q)
        return
      }
      const before = specification(line, g)
      const log = loadLog(dir, before)
      const destination = join(work, 'survival-' + q.endurance)
      if (!existsSync(join(destination, line.id + '-' + g + '.json')))
        storeLog(destination, defensePilots(log))
      const active = seasonTargets.filter(
        (t) =>
          !reg.history.some(
            (e) => e.id === line.id && e.mode === t.mode && e.tier === g && misses(e) >= 3,
          ),
      )
      const measured = test(fit.next, g, active, destination, true)
      if (!measured) return console.log('保命复核已保存')
      const changes = active.flatMap((t, i) => {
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
      const feed = currentFrontier(dir, initial!.jobId).feed
      const candidate = promotion(feed, lineups, (id) => existsSync(join(work, id + '.json')))
      if (!candidate) return console.log('等待新的单关复核结果')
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
      if (q.runs + budget > daily) return console.log('剩余预算不足以启动一次搜索')
      const node = v.node
        ? getTarget(v.node)
        : seasonTargets[Math.floor(q.cycle / benchGrades.length) % seasonTargets.length]
      const tier = Number(v.tier ?? [1, 3, 0, 2][q.cycle % benchGrades.length])
      const result = scout({
        node: node.id,
        tier,
        source: lineups,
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
          const r = seasonVerdict([t], [data.results[i]], false)
          if (r.result === 'pass') reasons.push({ tier: g, node: t.id, best: r.best })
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
      console.log('正式复核', line.id, '达标节点与档位', reasons.length, '今日累计', q.runs)
    }
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main()
