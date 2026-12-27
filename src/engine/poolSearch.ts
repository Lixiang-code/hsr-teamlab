import { validBudget, softTargets, type RunBudget } from './budget'
import { version } from './model'
import { studyTrials, type StudySample, type StudyClock } from './studyBudget'
import { teamStudy } from './teamStudy'
import { availableGoals, preparePool, type PoolRequest } from './poolTeams'

// 直接对每个合法四人组合试跑，最多 C(6,4)=15 队。不按角色评分提前淘汰。
export function poolReport(
  prepared: ReturnType<typeof preparePool>,
  rows: Map<number, StudySample[]>,
  goal: PoolRequest['goal'],
) {
  const { configs, groups } = prepared
  const { n, states, compare, pair } = teamStudy(configs, rows, goal)
  const teams = configs.map((config, index) => ({
    index,
    positions: groups[index],
    config: { ...config, samples: n },
    stats: states[index].stats,
    units: states[index].units,
  }))
  // 各种排序读相同的样本。保留排名、与参照的差值和首两名的配对差，不传逐场记录。
  const rankings = availableGoals(configs[0]).map((key) => {
    const order = teams.map((t) => t.index).sort((a, b) => compare(b, a, key).delta || a - b)
    const first = order[0]
    return {
      goal: key,
      order,
      tied: order.filter((id) => compare(first, id, key).delta === 0).length,
      runnerUp: order.length > 1 ? pair(first, order[1], key) : undefined,
      versusBase: teams.map((t) => pair(t.index, 0, key)),
      versusBest: teams.map((t) => pair(t.index, first, key)),
    }
  })
  return { teams, samples: n, goal, rankings }
}
export async function searchPool(req: PoolRequest, budget: RunBudget, clock: StudyClock = {}) {
  if (!validBudget(budget) || ('samples' in budget && budget.samples !== 1000))
    throw Error('队伍对比需要限时或固定千场预算。')
  const now = clock.now ?? (() => performance.now())
  const startTime = clock.startTime ?? now()
  clock.progress?.('整理候选队伍')
  const prepared = preparePool(req)
  const result = await studyTrials(
    budget,
    prepared.configs.map((config) => ({ config, focus: 0, collectTeam: true })),
    { ...clock, startTime },
    softTargets.study,
  )
  const summary = poolReport(prepared, result.rows, req.goal)
  return {
    ...summary,
    version,
    budget,
    opening: req.opening,
    members: req.members,
    required: req.required,
    elapsedMs: Math.max(0, now() - startTime),
    simulations: prepared.configs.length * result.samples,
    attempted: result.calls.reduce((sum, n) => sum + n, 0),
  }
}
export type PoolResult = Awaited<ReturnType<typeof searchPool>>
