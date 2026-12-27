import type { Config } from './model'

/** before / after 都能在零金与付费侧复核。@高等标记只取目标主属性和权重，不升级遗器预算。 */
export type GoldRule = {
  id: string
  unlock: { eidolon: number } | { cone: string; rank?: number }
  before: string[]
  after: string[]
  title: string
  note: string
  source: string
  allies?: string[]
  target?: string
}
export type GoldGoal = import('./teamStudy').TeamGoal
export type GoldRequest = {
  input: Config
  coins: 1 | 2
  goal: GoldGoal
  enabled: string[]
  allowRanks: boolean
  refit: boolean
}
export type GoldItem = {
  key: string
  slot: number
  kind: 'eidolon' | 'cone'
  cone?: string
  original: number
  cap: number
  standard: boolean
  pinned: boolean
  type: string
}
export type GoldSpend = { item: GoldItem; count: number }
