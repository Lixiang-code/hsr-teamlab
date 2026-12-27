import { balancedTrials, softTargets, validBudget, type RunBudget } from './budget'
import { prepareGold, type GoldMatrix } from './goldCandidates'
import type { GoldSpend } from './goldTypes'
import { JointTotals } from './jointTotals'
import { previewInterval, type JointPreview, type JointReport } from './jointRanking'
import { version } from './model'
import { preparePool } from './poolTeams'
import { teamGoldRequest, type JointRequest } from './poolInvestment'
import {
  studyBlock,
  type StudyClock,
  type StudyOption,
  type StudyPart,
  type StudySample,
} from './studyBudget'
import { difference } from './teamRanking'

type JointClock = StudyClock & { preview?: (preview: JointPreview) => void }
type Trial = StudyOption & { totals: JointTotals; spend: GoldSpend[]; cost: number }
type Group = { positions: number[]; matrix: GoldMatrix; trials: Trial[]; complete: boolean }

// 不依据零金表现剪枝。先为每一支队独立展开所有加金终点，再把各队的实际战斗放入一条队列。
export function jointGroups(req: JointRequest) {
  const pool = preparePool(req)
  return pool.configs.map((cfg, i): Group => {
    const matrix = prepareGold(teamGoldRequest(cfg, req), true)
    const complete = matrix.allFree.length <= 2 || matrix.paths.length * matrix.allFree.length <= 64
    if (complete) matrix.share(matrix.allFree)
    return { positions: pool.groups[i], matrix, trials: [], complete }
  })
}

// 按队轮流取一个配置，避免第一支队的数十个变体占满实时预览。
function queueNew(groups: Group[]) {
  const entries = groups.map(({ matrix, trials }) => {
    const previous = trials.length
    const charges = new Map<number, GoldSpend[]>()
    for (const path of matrix.paths) for (const pair of path.pairs) charges.set(pair.paid, path.spend)
    for (let i = previous; i < matrix.configs.length; i++) {
      const spend = charges.get(i) ?? []
      trials.push({
        config: matrix.configs[i],
        focus: 0,
        collectTeam: true,
        totals: new JointTotals(),
        spend,
        cost: spend.reduce((n, s) => n + s.count, 0),
      })
    }
    return trials.slice(previous)
  })
  const result: Trial[] = []
  for (let i = 0; i < Math.max(...entries.map((list) => list.length)); i++)
    for (const list of entries) if (list[i]) result.push(list[i])
  return result
}

export async function searchJoint(
  req: JointRequest,
  budget: RunBudget,
  clock: JointClock = {},
): Promise<JointReport> {
  if (!validBudget(budget) || ('samples' in budget && budget.samples !== 1000))
    throw Error('请选择限时或固定千场。')
  const now = clock.now ?? (() => performance.now())
  const startTime = clock.startTime ?? now()
  const workers = Math.max(1, clock.workers ?? 1)
  const fixed = 'samples' in budget ? budget.samples : 0
  const timed = !fixed
  const groups = jointGroups(req)
  const allocations = groups.reduce((n, g) => n + g.matrix.paths.length, 0)
  if (!allocations) throw Error('没有可以投入的合法组合，请调整项目、战技点或金数。')
  const trials = queueNew(groups)
  const reserve = groups.reduce((n, g) => n + (g.complete ? 0 : g.matrix.paths.length), 0)
  let done = 0,
    last = -Infinity,
    shown = 0,
    leader: Trial | undefined
  const better = (a: Trial, b: Trial) => {
    const d = difference(a.totals.stats(), b.totals.stats(), req.goal).delta
    return d > 0 || (d === 0 && a.cost < b.cost)
  }
  function publish(stage: string, percent: number, total: number, samples: number) {
    if (!clock.preview) return
    const time = now()
    if (time - last < previewInterval) return
    last = time
    shown = Math.max(shown, Math.min(99.9, Math.floor(percent * 10) / 10))
    clock.preview({
      stage,
      percent: shown,
      completed: done,
      total,
      samples,
      leading: leader
        ? {
            ids: leader.config.team.map((m) => m.id),
            spend: leader.spend,
            stats: leader.totals.stats(),
          }
        : undefined,
    })
  }
  async function block(t: Trial, start: number, count: number, until: number) {
    const part: StudyPart = {
      config: t.config,
      policy: t.policy,
      focus: 0,
      collectTeam: true,
      start,
      count,
      until: performance.timeOrigin + until,
    }
    const result = clock.execute
      ? await clock.execute(part)
      : studyBlock(part, () => performance.timeOrigin + now())
    if (result.rows.length !== count) throw Error('联合对比样本不完整，请重新开始。')
    t.policy = result.policy
    return result.rows
  }
  // 联合模式的例外：无论 2 秒能否覆盖，每个终点先取得同编号的两场。
  // 不会按一次超时的部分结果给结论；用户仍可通过终止 Worker 随时停止。
  async function cover(queue: Trial[], est: number, label: string) {
    let cursor = 0
    async function lane() {
      while (cursor < queue.length) {
        const t = queue[cursor++]
        t.totals.add(await block(t, 0, 2, Infinity))
        done++
        if (!leader || better(t, leader)) leader = t
        const pct = timed ? (85 * done) / est : (100 * 2 * done) / est / fixed
        publish(label, pct, est, 2)
      }
    }
    await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, lane))
  }
  await cover(trials, trials.length + reserve, '试跑全部队伍与投入')
  // 大矩阵在每支队内部另取一套有潜力的零金换装，交叉到其所有投入。
  // 只限制额外交叉数，原有的任何一队、任何一笔费用、对应的换装和未换装均不会被删去。
  for (const g of groups)
    if (!g.complete) {
      const extra = g.matrix.allFree.filter((i) => i !== 0)
      const pick = extra.reduce((a, b) => (better(g.trials[b], g.trials[a]) ? b : a))
      g.matrix.share([pick])
    }
  const additional = queueNew(groups)
  trials.push(...additional)
  if (additional.length) await cover(additional, trials.length, '补齐共用换装对照')
  const cost = Math.max(0.01, now() - startTime)
  let observed = 2
  // 第二阶段沿用首两场及已选策略。只有整个编号区间在所有终点都完成才更新统计。
  const result = await balancedTrials<StudySample[]>(
    budget,
    trials.length,
    (i, start, count, end) => block(trials[i], start, count, end),
    {
      now,
      startTime,
      workers,
      minSamples: softTargets.study,
      initial: { samples: 2, blocks: trials.map(() => []), elapsedMs: cost },
      commit: (i, rows) => {
        const t = trials[i]
        t.totals.add(rows)
        if (i === 0 || !leader || better(t, leader)) leader = t
        if (i === trials.length - 1) observed = t.totals.n
      },
      onProgress: (value, target) => {
        const p = timed
          ? 85 + (14 * Math.max(0, value - 2)) / Math.max(1, target - 2)
          : (100 * value) / target
        publish('同号样本复核', p, trials.length, observed)
      },
    },
  )
  const teams = groups.map(({ positions, matrix, trials: local, complete }) => ({
    positions,
    input: matrix.input,
    complete,
    paths: matrix.paths,
    free: matrix.allFree,
    states: local.map((t) => {
      if (t.totals.n !== result.samples) throw Error('联合对比样本没有对齐。')
      return t.totals.state(t.config.team)
    }),
  }))
  return {
    request: req,
    budget,
    version,
    teams,
    samples: result.samples,
    configurations: trials.length,
    simulations: result.samples * trials.length,
    allocations,
    elapsedMs: Math.max(0, now() - startTime),
    warnings: [...new Set(groups.flatMap((g) => g.matrix.warnings))],
  }
}
