import { defaultBudget, type RunBudget } from '../engine/budget'
import { runLocal, type OnProgress } from './clientBattle'
import { analysisConfigs, scoreHall, type HallOptions } from '../engine/hall'
import { version, type Query } from '../engine/model'
import type { BrowserAnalysis as Analysis } from '../engine/analysis'
type Plan = Query & { hall: HallOptions }
export type PairMemo = { keys: string[]; result: Analysis }
// 只在当前浏览器页内保留上一组报告。复用必须逐场重新计分，不能直接相乘两边通关率。
export async function hallRequest(
  plan: Plan,
  last: PairMemo | null,
  signal: AbortSignal,
  request?: (plan: Query, signal: AbortSignal) => Promise<Analysis>,
  report?: OnProgress,
  budget?: RunBudget,
) {
  const compute =
    request ??
    ((q: Query, s: AbortSignal) =>
      runLocal<Analysis>(q, 0, s, report, {
        includeRounds: budget ? 'samples' in budget : !!request,
        budget: budget ?? defaultBudget,
      }))
  // 时间预算的下一批样本数会随设备负载变化，须同批配对。只在定长模式暂存上一批的耗轮标记。
  const timed = budget ? 'seconds' in budget : !request
  if (timed) {
    const result = await compute(plan, signal)
    return { result, memo: { keys: [] as string[], result }, reused: '' }
  }
  const configs = analysisConfigs(plan),
    keys = configs.map((c) => JSON.stringify(c))
  const deliver = (result: Analysis, reused = '') => ({ result, memo: { keys, result }, reused })
  const previous = last?.result,
    old = previous?.rounds
  if (
    last &&
    last.keys.length === keys.length &&
    previous?.hall &&
    old?.version === version &&
    old.second &&
    (!plan.hall.third || (old.third && previous.hall.third))
  ) {
    const changes = keys.flatMap((key, i) => (key === last.keys[i] ? [] : [i]))
    if (!changes.length) return deliver(previous, '复用本页已算结果')
    // 仅一队改动时，用新队伍全量样本与同编号旧样本重新合并。切换模式时不复用。
    if (changes.length === 1) {
      const j = changes[0],
        next = await compute({ config: configs[j] }, signal)
      if (next.rounds?.version === version) {
        const first = j === 0 ? next.rounds.first : old.first
        const second = j === 1 ? next.rounds.first : old.second
        const third = j === 2 ? next.rounds.first : old.third
        const summary = scoreHall(first, second, plan.hall.season, plan.hall.floor, third)
        const names = ['上半', '下半', '第三队'].slice(0, keys.length).filter((_, i) => i !== j)
        return deliver(
          {
            ...previous,
            report: j === 0 ? next.report : previous.report,
            hall: {
              summary,
              lower: j === 1 ? next.report : previous.hall.lower,
              ...(third ? { third: j === 2 ? next.report : previous.hall.third } : {}),
            },
            rounds: { version, first, second, ...(third ? { third } : {}) },
          },
          '复用' + names.join('、') + '，重新配对',
        )
      }
    }
  }
  return deliver(await compute(plan, signal))
}
