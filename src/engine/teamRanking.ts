import type { summary } from './search'

export type TeamGoal = 'damage300' | 'progress' | 'zero' | 'survival'
export type Numbers = ReturnType<typeof summary> & { zero: number }
export type Metric = 'zero' | 'win' | 'alive' | 'damage300' | 'score' | 'clearAV'
export const metrics: Record<TeamGoal, Metric[]> = {
  damage300: ['damage300', 'zero', 'win', 'clearAV', 'alive'],
  progress: ['score', 'win', 'zero', 'clearAV', 'alive', 'damage300'],
  zero: ['zero', 'win', 'clearAV', 'score', 'alive', 'damage300'],
  survival: ['alive', 'win', 'score', 'zero', 'clearAV', 'damage300'],
}

function priority(x: Numbers, key: Metric) {
  if (key === 'clearAV') return x.clearAV == null ? 0 : -x.clearAV
  return x[key] ?? 0
}

export function difference(a: Numbers, b: Numbers, goal: TeamGoal) {
  for (const key of metrics[goal]) {
    const delta = priority(a, key) - priority(b, key)
    if (Math.abs(delta) > 1e-7) return { key, delta }
  }
  return { key: metrics[goal][0], delta: 0 }
}
