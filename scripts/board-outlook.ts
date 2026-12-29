// 独立读取已发布的真实冠军装。每个目标只复跑一个正式样本，不读写调度器的战斗日志。
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setImmediate, setTimeout } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { teamOutfits, type Outfit } from '../src/engine/benchKits'
import type { BenchIndex, SeasonIndex } from '../src/engine/benchWinners'
import { appendFindings } from '../src/engine/discoveries'
import { installDiscoveries, lineupById, type Lineup } from '../src/engine/lineups'
import { highBudgetRule, type BoardManifest } from '../src/engine/liveBoard'
import { version } from '../src/engine/model'
import { getStage } from '../src/engine/stages'
import { validRoleSample, type RoleSample } from '../src/engine/roleMeter'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { outgoingTargets, seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { teamCones } from '../src/engine/stock'
import {
  benchGrades,
  benchModes,
  benchSamples,
  benchSeed,
  boardTiers,
  sprintModes,
  type BenchData,
} from '../src/engine/teamBench'
import { outfitRelicGrade, outfitStars } from '../src/engine/teamBudget'
import { parseSelector } from './boardPlan'
import { projectedSample } from './outlookRanking'
import { cacheDirectory, claim } from './boardLock'
import { rollSchema, shot, type Shot } from './boardRound'

export const outlookFile = 'outlook.json'
const schema = 'optimistic-single-1/' + rollSchema
const stages = [...benchModes, ...sprintModes]
const priority = ['voyage-march', 'wolf-aha', 'luna-shield']
type Task = { line: Lineup; g: number; stage: string; roles: Outfit; choice?: string; sample: number }
type Packed = [
  score: number | null,
  turn: number | null,
  av: number | null,
  damage: number,
  intact: 0 | 1,
  wipe: 0 | 1,
  kills: number,
  role?: RoleSample,
  limit?: number,
  progress?: number,
]
type Cache = { schema: string; records: Record<string, Packed> }
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))

// 不能用冠军配装的数组下标代替内容。相同队伍换了增益、星魂、专光或最佳编号后必须失效。
export function outlookKey({ line, g, stage, roles, choice, sample }: Task, legacy = false) {
  const grade = benchGrades[g]
  const gear = teamCones(line, g, roles).map(({ id, cone, rank }) => {
    const relic = outfitRelicGrade(id, grade, roles)
    const slot = [
      id,
      !!line.ex?.includes(id),
      outfitStars(id, grade, roles),
      cone,
      rank,
      roles[id] ?? 'main',
    ]
    // 未升档的配装沿用原键，只有实际改变遗器档位的队员才追加标识。
    if (relic !== grade) slot.push(relic)
    return slot
  })
  const value = [
    schema,
    version,
    benchSeed,
    line.id,
    g,
    stage,
    ...(!legacy && getStage(stage)?.sprintTarget ? [getStage(stage)!.limit] : []),
    choice ?? null,
    sample,
    gear,
    Object.keys(roles)
      .sort()
      .map((k) => [k, roles[k]]),
  ]
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32)
}

function load(dir: string): Cache {
  const path = join(dir, outlookFile)
  if (existsSync(path)) {
    const c = read<Cache>(path)
    if (c.schema === schema && c.records && typeof c.records === 'object' && !Array.isArray(c.records))
      return c
  }
  return { schema, records: {} }
}
function unpack(p: Packed | undefined, sample: number): Shot | undefined {
  if (!Array.isArray(p) || ![7, 8, 10].includes(p.length)) return
  const [score, bestTurn, bestAV, damage300, intact, wipe, kills, role, limit, progress] = p
  if (
    ![score, bestTurn, bestAV].every((n) => n === null || (Number.isFinite(n) && n >= 0)) ||
    !Number.isFinite(damage300) ||
    damage300 < 0 ||
    ![0, 1].includes(intact) ||
    ![0, 1].includes(wipe) ||
    !Number.isSafeInteger(kills) ||
    kills < 0
  )
    return
  if (
    p.length === 10 &&
    (limit == null ||
      !Number.isFinite(limit) ||
      limit <= 300 ||
      progress == null ||
      !(progress >= 0 && progress <= 1) ||
      (bestAV !== null && (bestAV >= limit || progress !== 1)))
  )
    return
  const result: Shot = {
    ...(p.length === 10 ? { limit, progress } : {}),
    score,
    bestTurn,
    bestAV,
    damage300,
    intact: !!intact,
    wipe: !!wipe,
    kills,
    sample,
  }
  // 旧七项成绩不因缺少定位统计而重测。旁路统计损坏也不影响原有乐观成绩。
  if (validRoleSample(role) && role[8] === Math.round(damage300) && role[9] === bestAV)
    result.role = role
  return result
}
function project(task: Task, simulate: typeof shot): Packed {
  const { line, g, stage, roles, choice, sample } = task
  // 禁止附加主属性、受击引导或欠血，绝不把多场中的乐观最好值与实测冠军比较。
  const r = simulate(line, g, roles, stage, sample, choice, true)
  const packed: Packed = [
    r.score,
    r.bestTurn,
    r.bestAV,
    r.damage300,
    r.intact ? 1 : 0,
    r.wipe ? 1 : 0,
    r.kills,
  ]
  if (r.role && stages.some((id) => id === stage)) packed[7] = r.role
  if (r.limit != null) {
    packed[8] = r.limit
    packed[9] = r.progress
  }
  if (
    r.sample !== sample ||
    r.survivalDebt !== undefined ||
    r.bossLeft !== undefined ||
    !unpack(packed, sample)
  )
    throw Error('乐观复跑样本不合法 ' + line.id + ' ' + g + ' ' + stage)
  return packed
}

export function readOutlook(dir: string) {
  // 乐观结果只用于展示。旁路损坏时不能阻碍正式发布，保留原件交给维护者检查。
  let records: Cache['records'] | undefined
  try {
    const cache = load(dir)
    if (Object.keys(cache.records).length) records = cache.records
  } catch (error) {
    console.warn('忽略无法读取的乐观缓存', (error as Error).message)
  }
  function find(t: Task) {
    if (!records) return
    const current = unpack(records[outlookKey(t)], t.sample)
    if (current || !getStage(t.stage)?.sprintTarget) return current
    // 旧乐观短窗只保留已知状态，不能占用完整时限任务的键。
    return unpack(records[outlookKey(t, true)], t.sample)
  }
  return {
    bench(line: Lineup, g: number, stage: string, roles: Outfit, sample = 0): Shot[] | undefined {
      if (!stages.some((id) => id === stage)) return
      const item = find({ line, g, stage, roles, sample })
      return item ? [item] : undefined
    },
    season(
      line: Lineup,
      g: number,
      target: SeasonTarget,
      row: SeasonRow,
    ): (SeasonRow & { optimisticSample: number }) | undefined {
      if (row.id !== line.id) return
      if (row.tactic || row.warehouse)
        return row.optimistic?.optimisticSample === row.sample
          ? { ...row.optimistic, optimisticSample: row.sample }
          : undefined
      const r = find({
        line,
        g,
        stage: target.id,
        roles: row.roles,
        choice: row.choice,
        sample: row.sample,
      })
      if (!r) return
      const clear = r.bestAV !== null
      return {
        id: line.id,
        roles: row.roles,
        choice: row.choice,
        candidates: row.candidates,
        samples: 1,
        sample: 0,
        optimisticSample: row.sample,
        bestAV: r.bestAV,
        bestTurn: r.bestTurn,
        score: r.score,
        damage300: r.damage300,
        clear: Number(clear),
        zero: Number(clear && r.bestTurn === 0),
        flawless: Number(clear && r.intact),
        trials: [[r.score, r.bestTurn, r.bestAV, r.intact ? 1 : 0]],
      }
    },
  }
}

function champion(id: string) {
  const line = lineupById.get(id)
  if (!line) throw Error('找不到发布阵容 ' + id)
  return line
}
function manifest(root: string) {
  const m = read<BoardManifest>(join(root, 'manifest.json'))
  if (
    !/^\d{13}-[0-9a-f]{8}$/.test(m.revision) ||
    m.version !== version ||
    m.errors ||
    (m.budgetRule != null && m.budgetRule !== highBudgetRule)
  )
    throw new SnapshotUnavailable('未找到与引擎匹配的有效发布批次')
  return m
}
class SnapshotUnavailable extends Error {}
function tasks(root: string, m: BoardManifest, tiers: readonly number[]) {
  const folder = join(root, m.revision)
  const index = read<SeasonIndex>(join(folder, 'seasonPicks.json'))
  const bench = read<BenchIndex>(join(folder, 'benchPicks.json'))
  if (bench.version !== version || bench.stamp !== m.stamp) throw Error('常规榜批次不一致')
  // 各靶的原配和分金赢家可能不同。按队伍编号和当前列的总冠军取样，不按行号或分金标签猜测。
  // 老版本只有配装下标或未记速通样本号，此时才能沿用 0 号。
  const path = join(folder, 'team-scores.json')
  const board = existsSync(path) ? read<BenchData>(path) : undefined
  if (
    board &&
    (board.stamp !== m.stamp ||
      board.version !== version ||
      board.seed !== benchSeed ||
      board.samples !== benchSamples)
  )
    throw Error('常规榜与冠军样本批次不一致')
  const scores = board && new Map(board.rows.map((row) => [row.id, row.tiers]))
  installDiscoveries(index.discoveries ?? [], index.defense ?? [], index.findings, index.orders)
  const important = new Map(priority.map((id) => [id, [] as Task[]]))
  const queues = new Map<string, Task[]>()
  function add(t: Task) {
    if (!Number.isSafeInteger(t.sample) || t.sample < 0 || t.sample >= benchSamples)
      throw Error('冠军样本编号错误')
    const urgent = important.get(t.line.id)
    if (urgent) {
      urgent.push(t)
      return
    }
    const key = t.stage + '/' + t.g
    const group = queues.get(key) ?? []
    group.push(t)
    queues.set(key, group)
  }
  for (const [id, picks] of Object.entries(bench.picks)) {
    const line = champion(id)
    for (const g of tiers) {
      const options = teamOutfits(line, benchGrades[g])
      const mark = scores?.get(id)?.[g]
      if (scores && (!mark || mark.modes.length !== benchModes.length))
        throw Error('常规榜缺少冠军成绩 ' + id + ' ' + g)
      for (const [i, stage] of stages.entries()) {
        if (benchGrades[g] === '极高' && index.warehouse?.[stage]?.[id]) continue
        const k = picks[g]?.[i]
        if (!Number.isSafeInteger(k) || !options[k])
          throw Error('冠军配装编号错误 ' + id + ' ' + g + ' ' + stage)
        add({ line, g, stage, roles: options[k], sample: mark ? projectedSample(mark, i) : 0 })
      }
    }
  }
  const targets = new Map([...seasonTargets, ...outgoingTargets].map((t) => [t.id, t]))
  for (const [stage, stamp] of Object.entries(index.stamps ?? {})) {
    if (index.replays?.[stage]) continue
    const t = targets.get(stage)
    if (!t) throw Error('未登记的节点 ' + stage)
    const raw = read<SeasonSnapshot>(join(folder, 'season', stage + '.json'))
    if (
      raw.version !== version ||
      raw.id !== stage ||
      raw.stamp !== stamp ||
      raw.samples !== benchSamples
    )
      throw Error('实关批次或样本数不一致 ' + stage)
    const data = index.findings ? appendFindings(raw, index.findings) : raw
    for (const g of tiers) {
      const rows = [...data.rows[g]].sort((a, b) => seasonOrder(t, a, b))
      for (const { id, roles, choice, sample, tactic, warehouse } of rows)
        if (!tactic && !warehouse) add({ line: champion(id), g, stage, roles, choice, sample })
    }
  }
  // 优先完成几支常用队。剩余目标按关卡和档位轮询，避免只跑完一个节点。
  const result = [...important.values()].flat()
  const list = [...queues.values()]
  for (let i = 0; i < Math.max(0, ...list.map((q) => q.length)); i++)
    for (const queue of list) if (queue[i]) result.push(queue[i])
  return result
}

type Options = {
  dir: string
  root: string
  limit?: number
  seconds?: number
  tiers?: number[]
  stop?: () => boolean
}
export async function runOutlook(
  { dir, root, limit = Infinity, seconds = 120, tiers, stop }: Options,
  simulate = shot,
) {
  const start = performance.now()
  const m = manifest(root)
  const cache = load(dir)
  const plan = tasks(root, m, tiers ?? boardTiers)
  const active = new Set<string>()
  let written = 0,
    dirty = false,
    saved = start,
    complete = true
  const flush = () => {
    if (!dirty) return
    const path = join(dir, outlookFile)
    const tmp = path + '.' + process.pid + '.tmp'
    writeFileSync(tmp, JSON.stringify(cache) + '\n')
    renameSync(tmp, path)
    dirty = false
    saved = performance.now()
  }
  let ready = 0
  try {
    for (const task of plan) {
      const key = outlookKey(task)
      active.add(key)
      if (unpack(cache.records[key], task.sample)) {
        ready++
        continue
      }
      if (
        written >= limit ||
        stop?.() ||
        (written > 0 && performance.now() - start >= seconds * 1000)
      ) {
        complete = false
        break
      }
      cache.records[key] = project(task, simulate)
      dirty = true
      written++
      ready++
      if (written % 16 === 0) await setImmediate()
      if (performance.now() - saved >= 30000) flush()
    }
    // 只补指定档位时，active 没有收录其他档的键，不能把它们当成过期成绩。
    if (!tiers && complete && m.revision === manifest(root).revision) {
      for (const k of Object.keys(cache.records))
        if (!active.has(k)) {
          delete cache.records[k]
          dirty = true
        }
    }
  } finally {
    flush()
  }
  return {
    revision: m.revision,
    total: plan.length,
    ready,
    written,
    complete,
    ms: Math.round(performance.now() - start),
  }
}

async function main() {
  const { values: v } = parseArgs({
    options: {
      watch: { type: 'boolean' },
      tiers: { type: 'string' },
      limit: { type: 'string' },
      seconds: { type: 'string' },
      poll: { type: 'string' },
    },
  })
  const number = (value: string | undefined, fallback: number) => {
    if (value === undefined) return fallback
    const n = Number(value)
    if (!Number.isSafeInteger(n) || n < 1) throw Error('次数或秒数必须为正整数')
    return n
  }
  const dir = cacheDirectory(),
    root = resolve(process.env.HSR_BOARD_DIR ?? '.')
  if (!process.env.HSR_BOARD_DIR || dir === root)
    throw Error('请使用独立的 BOARD_CACHE 和 HSR_BOARD_DIR')
  const tiers = parseSelector({ tiers: v.tiers }).tiers
  const limit = number(v.limit, Infinity),
    seconds = number(v.seconds, 120),
    poll = number(v.poll, 30)
  mkdirSync(dir, { recursive: true })
  const release = claim(dir, 'outlook.lock')
  let quit = false,
    done = ''
  const controller = new AbortController()
  const stop = () => {
    quit = true
    controller.abort()
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
  try {
    do {
      try {
        if (!v.watch || done !== manifest(root).revision) {
          const report = await runOutlook({ dir, root, tiers, limit, seconds, stop: () => quit })
          console.log(JSON.stringify(report))
          if (report.complete) done = report.revision
          continue
        }
      } catch (error) {
        // 新发行版可能早于首批正式成绩上线。只等待缺失或尚未兼容的快照，其余异常保留堆栈。
        const missing =
          (error as NodeJS.ErrnoException).code === 'ENOENT' &&
          (error as NodeJS.ErrnoException).path?.startsWith(root + '/')
        if (!v.watch || (!missing && !(error instanceof SnapshotUnavailable))) throw error
        console.warn('等待有效的正式榜单', (error as Error).message)
      }
      await setTimeout(poll * 1000, undefined, { signal: controller.signal }).catch(() => {})
    } while (v.watch && !quit)
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main()
