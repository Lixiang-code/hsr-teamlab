import type { EnemySpec } from './model'

export type Mode = 'pf' | 'as' | 'king' | 'moc'
export type Stage = {
  id: string
  mode: Mode
  peak?: {
    period: number
    title: string
    role: 'knight' | 'king' | 'plight'
    knight?: number
    gameStageId: number
    tags: number[]
    eliteGroups: number[]
  }
  neutral?: boolean
  calibrated?: boolean
  ratingTarget?: boolean
  sprintTarget?: boolean
  season?: string
  floor?: number
  side?: string
  choices?: { key: string; name: string; note?: string }[]
  hard?: boolean
  bossSlot?: number
  name: string
  level: number
  limit: number
  waves: EnemySpec[][]
  reserves?: EnemySpec[][]
  source: string
  note: string
  caveat: string
}
