import type { Lineup } from './lineups'
import type { SeasonRow, SeasonSnapshot } from './seasonRanking'

export type Discovery = {
  node: string
  tier: number
  line: Lineup
  row: SeasonRow
  reference?: SeasonRow
  reason: string
  why: string
  at: number
}
export type DiscoveryFeed = {
  items: Discovery[]
  checked: number
  verified: number
  runs: number
  visits?: Record<string, number>
  updatedAt?: number
}
const empty: DiscoveryFeed = { items: [], checked: 0, verified: 0, runs: 0 }
let current = empty
let registry = new Map<string, Discovery>()
const key = (id: string, tier: number, node: string) => node + '/' + tier + '/' + id
export const getDiscoveries = () => current
export const discoveryAt = (id: string, tier: number, node: string) => registry.get(key(id, tier, node))

// 有独立试验记录才可用。只向查找表注册临时队，不向其他关卡或常规榜补虚构的战绩。
export function installFindings(lines: Map<string, Lineup>, data: DiscoveryFeed = empty) {
  current = data
  registry = new Map()
  for (const item of data.items) {
    if (!lines.has(item.line.id)) lines.set(item.line.id, item.line)
    registry.set(key(item.line.id, item.tier, item.node), item)
  }
}

// 读取发起时那一代的发现，避免下载途中换榜导致不同代成绩拼接。全榜晋升后以全榜行优先。
export function appendFindings(snapshot: SeasonSnapshot, feed: DiscoveryFeed) {
  const rows = snapshot.rows.map((r) => [...r])
  const ids = rows.map((r) => new Set(r.map((x) => x.id)))
  for (const d of feed.items) {
    if (d.node !== snapshot.id || !ids[d.tier] || ids[d.tier].has(d.line.id)) continue
    rows[d.tier].push(d.row)
    ids[d.tier].add(d.line.id)
  }
  return { ...snapshot, rows }
}
