import type { Config } from './model'

// 固定快照同时包含两套完整输入。网页只在用户打开对照时读快照，载入后走正常的手动推演入口。
export type EvidenceSide = {
  label: string
  exCount?: number
  lordHits?: number
  shortUlt: number
  longUlt: number
  score: number | null
  alive: number
  firstBreak: number | null
  kills: number
  damage: number
  damage300: number
  personal: number
  spd: number
  turns: number
  ults: number
  attacks: number
  segments: number
  follows: number
  full: number
  teamUlts: number
  weight: number | null
  first: number | null
  second: number | null
  firstCount: number
  secondCount: number
  cleared: number
  clearAV: number | null
}
export type EvidenceRow = {
  key: string
  id: string
  team: string[]
  axis?: string
  group?: string
  referenceTeam?: string[]
  decision?: string
  stageId?: string
  teamSource?: string
  subject: number
  title: string
  note: string
  source: string
  stage: string
  fixed: boolean
  config: Config
  baseline: Config
  a: EvidenceSide
  b: EvidenceSide
  scoreDiff?: number
  scoreMargin?: number
  delta: number
  delta300: number
  margin300: number
  margin: number
  median: number
  wins: number
  matched: number
  timeSaved: number | null
}
export type Evidence = { version: string; rows: EvidenceRow[] }
