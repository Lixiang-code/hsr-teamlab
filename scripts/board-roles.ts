// 分离于榜单排名和发布。只补测已上榜的配装，不打开战报、不重复筛选装备。
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve as pathOf } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setImmediate, setTimeout } from 'node:timers/promises'
import { teamOutfits, type Outfit } from '../src/engine/benchKits'
import type { BenchIndex, SeasonIndex } from '../src/engine/benchWinners'
import { installDiscoveries, lineupById, type Lineup } from '../src/engine/lineups'
import { highBudgetRule } from '../src/engine/liveBoard'
import { resolve, version } from '../src/engine/model'
import { optimisticConfig } from '../src/engine/optimistic'
import { RoleMeter, validRoleSample } from '../src/engine/roleMeter'
import { optimize, run } from '../src/engine/rotation'
import {
  benchGrades,
  benchModes,
  benchSamples,
  benchSeed,
  sprintModes,
  buildParty,
  type BenchData,
  type TierMark,
} from '../src/engine/teamBench'
import { roleKey, roleFile, roleSchema, type RoleSample } from './boardRoleFeed'
import { cacheDirectory, claim } from './boardLock'

type Task = {
  line: Lineup
  g: number
  stage: string
  roles: Outfit
  optimistic: boolean
  n: number
  key: string
  priority: number
  best?: number | null
  bestSample?: number
  optimisticSample?: number
  covered?: boolean
}
const stages = [...benchModes, ...sprintModes]
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))

export function roleTasks(root: string) {
  const m = read<{
    revision: string
    stamp: string
    version: string
    errors: number
    budgetRule?: string
  }>(join(root, 'manifest.json'))
  if (
    !/^\d{13}-[a-f0-9]{8}$/.test(m.revision) ||
    m.version !== version ||
    m.errors ||
    (m.budgetRule && m.budgetRule !== highBudgetRule)
  )
    throw Error('当前批次尚不能采样')
  const dir = join(root, m.revision)
  const data = read<BenchData>(join(dir, 'team-scores.json'))
  const index = read<BenchIndex>(join(dir, 'benchPicks.json'))
  const season = read<SeasonIndex>(join(dir, 'seasonPicks.json'))
  if (
    data.stamp !== m.stamp ||
    index.stamp !== m.stamp ||
    data.seed !== benchSeed ||
    data.samples !== benchSamples ||
    data.version !== version ||
    index.version !== version
  )
    throw Error('榜单与选装批次不一致')
  installDiscoveries(season.discoveries ?? [], season.defense ?? [], season.findings, season.orders)
  const todo = new Map<string, Task>()
  for (const row of data.rows) {
    const line = lineupById.get(row.id)
    if (!line) throw Error('未登记队伍 ' + row.id)
    for (const g of [1, 3, 0, 2]) {
      const mark = row.tiers[g]
      const all = teamOutfits(line, benchGrades[g])
      const add = (results: TierMark, picks: number[], optimistic = false) => {
        for (const [i, stage] of stages.entries()) {
          const roles = all[picks[i]]
          if (!roles) throw Error('选装编号过期 ' + row.id)
          const sprint = i >= benchModes.length,
            mode = results.modes[i % benchModes.length]
          const optimisticSample = optimistic && sprint ? (mode.sprint.sample ?? 0) : 0
          if (
            !Number.isSafeInteger(optimisticSample) ||
            optimisticSample < 0 ||
            optimisticSample >= benchSamples
          )
            throw Error('乐观速通样本编号错误')
          const key = roleKey(line, g, stage, roles, optimistic, optimisticSample)
          const n = optimistic ? 1 : ((sprint ? mode.sprint : mode).samples ?? benchSamples)
          if (!Number.isSafeInteger(n) || n < 1 || n > benchSamples) throw Error('样本数错误')
          const bestSample =
            !optimistic && sprint && mode.sprint.bestAV != null ? mode.sprint.sample : undefined
          if (
            bestSample != null &&
            (!Number.isSafeInteger(bestSample) || bestSample < 0 || bestSample >= n)
          )
            throw Error('正式速通样本编号错误')
          if ((todo.get(key)?.n ?? 0) >= n) continue
          // 先铺每个档位和目标的首个样本，再补齐所有均伤与速通最佳场。
          const priority =
            Number(optimistic) * 100 +
            Number(sprint) * 40 +
            [2, 0, 1, 3].indexOf(i % 4) * 4 +
            [1, 3, 0, 2].indexOf(g)
          todo.set(key, {
            line,
            g,
            stage,
            roles,
            optimistic,
            key,
            n,
            priority,
            ...(sprint ? { best: mode.sprint.bestAV, bestSample } : {}),
            // 已发布的单场已有完整个人贡献时，无需为角色旁路再打一遍。保留现有缓存键。
            ...(optimistic ? { optimisticSample, covered: !!results.roles?.[i] } : {}),
          })
        }
      }
      const picks = index.picks[row.id][g]
      if (mark.variants) {
        for (const v of [mark.variants.base, mark.variants.gold]) add(v.mark, v.picks)
      } else add(mark, picks)
      if (mark.optimistic) add(mark.optimistic, picks, true)
    }
  }
  return { revision: m.revision, tasks: [...todo.values()].sort((a, b) => a.priority - b.priority) }
}

export function observeRole(
  { line, g, stage, roles, optimistic }: Pick<Task, 'line' | 'g' | 'stage' | 'roles' | 'optimistic'>,
  sample: number,
): RoleSample {
  const raw = buildParty({ ...line, roles }, stage, benchGrades[g])
  const cfg = optimistic ? optimisticConfig(raw) : raw
  const team = cfg.team.map(resolve)
  const meter = new RoleMeter()
  const r = run(cfg, team, optimize(cfg, team), sample, false, false, undefined, undefined, meter)
  return meter.sample(r)
}

export async function sampleBoard(
  dir: string,
  root: string,
  stop: () => boolean,
  seconds = 180,
  observe = observeRole,
) {
  const { tasks, revision } = roleTasks(root)
  const file = join(dir, roleFile)
  const input = existsSync(file)
    ? read<{ schema: string; records: Record<string, RoleSample[]> }>(file)
    : undefined
  const records: Record<string, RoleSample[]> = input?.schema === roleSchema ? input.records : {}
  const start = performance.now()
  let saved = start,
    dirty = 0,
    runs = 0,
    pending = false
  function flush() {
    if (!dirty) return
    const temp = file + '.' + process.pid + '.tmp'
    writeFileSync(temp, JSON.stringify({ schema: roleSchema, records }) + '\n')
    renameSync(temp, file)
    saved = performance.now()
    dirty = 0
  }
  try {
    outer: for (let sample = 0; sample < benchSamples; sample++) {
      for (const task of tasks) {
        if (task.covered || sample >= task.n || (task.bestSample != null && sample > 0)) continue
        const rows = (records[task.key] ??= [])
        // 正式最快场只补对应原号，之前的空位留给未来切换样本。未通关仍需补齐均值。
        const slot = task.bestSample ?? sample
        if (validRoleSample(rows[slot])) continue
        // 无编号的旧速通记录按行动值匹配，且不能引用超出当前发布进度的场次。
        if (
          task.best != null &&
          task.bestSample == null &&
          rows.some((r, i) => i < task.n && validRoleSample(r) && r[9] === task.best)
        )
          continue
        if (stop() || (runs && performance.now() - start >= seconds * 1000)) {
          pending = true
          break outer
        }
        rows[slot] = observe(task, task.optimisticSample ?? slot)
        dirty++
        runs++
        if (runs % 12 === 0) await setImmediate()
        if (performance.now() - saved >= 24000) flush()
      }
    }
    if (!pending) {
      const active = new Set(tasks.map((t) => t.key))
      for (const key of Object.keys(records))
        if (!active.has(key)) {
          delete records[key]
          dirty++
        }
    }
  } finally {
    flush()
  }
  const observed = tasks.filter((t) => t.covered || records[t.key]?.length).length
  console.log(JSON.stringify({ revision, runs, observed, targets: tasks.length, pending }))
  return pending
}
async function main() {
  const root = process.env.HSR_BOARD_DIR
  if (!root) throw Error('请指定 HSR_BOARD_DIR')
  const dir = cacheDirectory()
  const release = claim(dir, 'roles.lock')
  const watch = process.argv.includes('--watch')
  let stop = false
  const abort = new AbortController()
  const finish = () => {
    stop = true
    abort.abort()
  }
  process.once('SIGINT', finish)
  process.once('SIGTERM', finish)
  try {
    do {
      const more = await sampleBoard(dir, root, () => stop, watch ? 155 : Infinity)
      if (!watch || stop) return
      if (!more) await setTimeout(180000, undefined, { signal: abort.signal }).catch(() => {})
    } while (!stop)
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(pathOf(process.argv[1])).href === import.meta.url)
  main().catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
