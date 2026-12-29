// 一次只检验一个节点、一个档位的新组合。常规榜全量复核另排队。
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { version } from '../src/engine/model'
import { lineups, type Lineup } from '../src/engine/lineups'
import { appendFindings, type Discovery, type DiscoveryFeed } from '../src/engine/discoveries'
import { seasonTargets, seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { seasonOrder, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { teamOutfits } from '../src/engine/benchKits'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { highBudgetRule } from '../src/engine/liveBoard'
import { budgetCap } from '../src/engine/teamBudget'
import { cacheDirectory, claim } from './boardLock'
import { rollSchema } from './boardRound'
import { readRegistry } from './boardRoster'
import { discoveryPool } from './discoveryPool'
import { rosterKey } from './scoutGroups'
import { scout } from './scoutSearch'
import { verifyDiscovery } from './discoveryVerify'

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'))
export type Frontier = {
  jobId: string
  schema: string
  day: string
  spent: number
  feed: DiscoveryFeed
  checked: Record<string, string[]>
  leads: Record<string, string[]>
}
export const frontierName = 'discovery.json'
export function newFrontier(jobId: string): Frontier {
  return {
    jobId,
    schema: rollSchema,
    day: '',
    spent: 0,
    checked: {},
    leads: {},
    feed: { items: [], checked: 0, runs: 0, verified: 0, visits: {} },
  }
}
export function currentFrontier(dir: string, jobId: string) {
  const file = join(dir, frontierName)
  const data = existsSync(file) ? read<Frontier>(file) : undefined
  return data?.jobId === jobId && data.schema === rollSchema ? data : newFrontier(jobId)
}
// 首轮交叉覆盖四种玩法和各档，避免先把一个玩法的所有配装刷完。
export function nextCell(visits: Record<string, number>) {
  const modes = [...new Set(seasonTargets.map((t) => t.mode))]
  const groups = modes.map((m) => seasonTargets.filter((t) => t.mode === m))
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
      daily: { type: 'string' },
    },
  })
  const batches = positive(v.batches, 1),
    top = positive(v.top, 3)
  const daily = positive(v.daily, 48000)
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
      jobId &&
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
      const day = new Date(Date.now() + 28800000).toISOString().slice(0, 10)
      if (state.day !== day) {
        state.day = day
        state.spent = 0
      }
      const { target, tier, key, cycle } = nextCell(feed.visits!)
      const capped = budgetCap(benchGrades[tier]) !== undefined
      const budget = positive(v.budget, capped ? 180 : 120)
      if (state.spent + budget > daily) {
        if (process.send) process.exitCode = 3
        return console.log('今日单关探索已到预算')
      }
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
      const { pool, required, why } = discoveryPool({
        lines: source,
        history: training,
        target,
        tier,
        cycle,
        seen: [...siblings, ...seen],
      })
      // 旧均摊搜索没有测过集中投入，不能拿当时的未入围名单跳过新版配装。
      const scope = tier === 1 ? key + '/' + highBudgetRule : capped ? key + '/team-gold' : key
      const checked = (state.checked[scope] ??= [])
      const result = scout({
        node: target.id,
        tier,
        history: training,
        source,
        pool,
        required,
        seed: cycle,
        budget,
        top,
        gate: tier === 0,
        skipKnown: true,
        excludeTeams: checked,
      })
      if (!idle()) return
      let runs = result.stats.runs,
        verified = 0
      const accepted: string[] = []
      for (const line of result.candidates) {
        if (!idle()) return
        const kits = teamOutfits(line, benchGrades[tier])
        if (
          state.spent + runs + benchSamples * (kits.length + seasonChoices(target, line).length + 1) >
          daily
        )
          break
        const suggestion = result.verified.find((p) => p.line.id === line.id)
        const trial = verifyDiscovery({ line, tier, target, history, suggestion })
        runs += trial.runs
        verified++
        if (!trial.qualified) continue
        const { row, reference, reason } = trial
        const item = { line, node: target.id, tier, why, row, reference, reason, at: Date.now() }
        feed.items = shortlist([...feed.items, item], target, tier)
        accepted.push(line.id + ' ' + reason)
      }
      if (!idle()) return
      const fresh = new Set(result.screened.map(rosterKey))
      // 仅被乐观门槛暂缓的组合不写入已测名单，以后仍有再次验证的机会。
      checked.push(...fresh)
      seen.push(required[0])
      feed.visits![key] = cycle + 1
      feed.checked += fresh.size
      feed.runs += runs
      feed.verified += verified
      state.spent += runs
      feed.updatedAt = Date.now()
      const temp = file + '.' + process.pid + '.tmp'
      writeFileSync(temp, JSON.stringify(state) + '\n')
      renameSync(temp, file)
      console.log(
        JSON.stringify({
          key,
          cycle,
          why,
          checked: fresh.size,
          investments: result.stats.investments,
          runs,
          verified,
          accepted,
          kept: feed.items.length,
          spent: state.spent,
        }),
      )
    }
  } finally {
    release()
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main()
