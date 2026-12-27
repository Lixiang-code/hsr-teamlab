import { balancedTrials, softTargets, validBudget, type RunBudget } from './budget'
import { inDamageWindow } from './math'
import { version } from './model'
import { prepareGold, type GoldMatrix } from './goldCandidates'
import type { GoldRequest, GoldGoal } from './goldTypes'
import { summary } from './search'
import { difference, metrics, teamStudy } from './teamStudy'
import { studyBlock, studyTrials, type StudySample, type StudyClock } from './studyBudget'

// 从原队、零金换装、投入不换装、投入并换装四类状态中选取同目标下的最优项。
// 每笔投入独立比较整套终点，不用单金排行剪掉二魂或跨队员组合。
export function goldReport(matrix: GoldMatrix, rows: Map<number, StudySample[]>, goal: GoldGoal) {
  const { configs, paths, allFree } = matrix
  if (!paths.length) throw Error('没有符合条件的投入方案。')
  const { n, states, compare, pair, best } = teamStudy(configs, rows, goal)
  const free = best(allFree)
  const ranked = paths
    .map((path) => {
      const paid = best(path.pairs.map((x) => x.paid))
      const sameGear = path.pairs.find((p) => p.paid === paid)!.free
      const before = best(path.pairs.map((x) => x.free))
      return {
        ...path,
        before,
        paid,
        sameGear,
        unchanged: path.pairs[0].paid,
        versusCurrent: pair(paid, 0),
        versusFree: pair(paid, free),
        investmentOnly: pair(paid, sameGear),
      }
    })
    .sort((a, b) => compare(b.paid, a.paid).delta)
  const first = ranked[0].paid
  return {
    samples: n,
    states,
    free,
    ranked,
    runnerUp: ranked.length > 1 ? pair(first, ranked[1].paid) : undefined,
    tied: ranked.filter((x) => !compare(first, x.paid).delta).length,
    warnings: matrix.warnings,
  }
}

export async function recommendGold(req: GoldRequest, budget: RunBudget, clock: StudyClock = {}) {
  if (!validBudget(budget) || ('samples' in budget && budget.samples !== 1000))
    throw Error('加金对照需要限时或固定千场预算。')
  if (!Object.hasOwn(metrics, req.goal)) throw Error('请选择比较目标。')
  const now = clock.now ?? (() => performance.now())
  const start = clock.startTime ?? now()
  clock.progress?.('整理加金与同档配装')
  const matrix = prepareGold(req)
  // 小规模直接交叉。大规模先给每套零金装备两条独立编号，只用来找共用对照，
  // 不用这两场给任何加金路径排名，也不淘汰原装或关键金前后分支。
  const full = matrix.paths.length * matrix.allFree.length
  const complete = full <= 64 || matrix.allFree.length <= 2 || matrix.paths.length === 1
  let common: number[] = matrix.allFree
  let pilotCalls = 0
  if (!complete) {
    clock.progress?.('筛选共用零金配装 · 每套 2 场')
    const pilots = await balancedTrials(
      budget,
      matrix.allFree.length,
      async (i, offset, count, until) => {
        const config = matrix.configs[matrix.allFree[i]]
        const part = {
          config,
          focus: 0,
          start: 640000 + offset,
          count,
          until: performance.timeOrigin + until,
        }
        const block = clock.execute
          ? await clock.execute(part)
          : studyBlock(part, () => performance.timeOrigin + now())
        return block.rows
      },
      { now, startTime: start, workers: clock.workers, minSamples: 2, maxSamples: 2 },
    )
    const trials = pilots.blocks.map((blocks, i) => {
      const rows = blocks.flat()
      const zero = rows.filter((x) => x.clear != null && inDamageWindow(x.clear)).length / rows.length
      return { index: matrix.allFree[i], stats: { ...summary(rows), zero } }
    })
    trials.sort((a, b) => difference(b.stats, a.stats, req.goal).delta)
    common = [0, trials.find((x) => x.index !== 0)!.index]
    pilotCalls = trials.length * pilots.samples
  }
  matrix.share(common)
  const measured = await studyTrials(
    budget,
    matrix.configs.map((config) => ({ config, focus: 0, collectTeam: true })),
    { ...clock, startTime: start },
    softTargets.study,
  )
  const result = goldReport(matrix, measured.rows, req.goal)
  return {
    ...result,
    version,
    budget,
    request: { ...req, input: matrix.input },
    common,
    complete,
    pilotCalls,
    simulations: matrix.configs.length * measured.samples + pilotCalls,
    attempted: measured.calls.reduce((a, b) => a + b, pilotCalls),
    elapsedMs: Math.max(0, now() - start),
  }
}
export type GoldResult = Awaited<ReturnType<typeof recommendGold>>
