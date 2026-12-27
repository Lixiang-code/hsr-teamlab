import { solveBudgets } from '../engine/relicFarm'
import type { Budget, RelicPlan } from '../engine/relicTypes'
// 只在用户明确要求重算自选方案后加载此模块，不占用战斗线程池。
self.onmessage = (
  e: MessageEvent<{ mains: RelicPlan['mains']; weights: RelicPlan['weights']; budget: Budget }>,
) => {
  try {
    const { mains, weights, budget } = e.data
    self.postMessage({ value: solveBudgets(mains, weights, [budget])[0] })
  } catch (err) {
    self.postMessage({ error: err instanceof Error ? err.message : '配装计算失败' })
  }
}
