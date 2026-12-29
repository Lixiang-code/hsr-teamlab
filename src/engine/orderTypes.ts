import type { Config, Member } from './model'

export type OrderRequest = { config: Config; scope: 'all' | 'ally' | 'enemy'; slot?: number }
export type OrderScore = {
  damage300: number
  clearRate: number
  meanAV: number | null
  bestAV: number | null
  bestTurn: number | null
  bestScore: number | null
  meanRemaining: number | null
}
export type OrderOption = {
  slot: number
  before: number
  after: number
  costs: { key: string; value: number }[]
  member: Member
  kind: 'ally' | 'enemy'
  wave: number
  // 按基准第 1 场实际先后。复测命中时两者次序颠倒。
  first: string
  second: string
  firstTurn: number
  secondTurn: number
  firstAV: number
  secondAV: number
  // 第一次确认换序的正式样本号，从 0 开始，及该场换序后的两次行动值（按新顺序）。
  witness: {
    originalFirst: number
    originalSecond: number
    sample: number
    earlier: number
    later: number
  }
  flips: number
  comparable: number
  optimistic: OrderScore
  confirmed: OrderScore
  improves: boolean
}
export type OrderReport = {
  baseline: OrderScore
  optimistic: OrderScore | null
  metric: 'damage' | 'moc' | 'clear' | 'score'
  candidates: number
  probes: number
  checked: number
  samples: number
  elapsedMs: number
  options: OrderOption[]
  reason?: string
}
