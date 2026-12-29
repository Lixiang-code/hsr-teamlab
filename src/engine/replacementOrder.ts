import type { Lineup } from './lineups'
import { identity } from './model'

type Candidate = { id: string }
type Evidence = { best: number; partners: Map<string, number>; total: number }

// 换人只看留下的角色形态。站位和同阵容的不同配装不重复计票。
export function replacementRanking(
  team: readonly Candidate[],
  slot: number,
  presets: readonly Pick<Lineup, 'team'>[],
) {
  const kept = new Set(team.filter((_, i) => i !== slot).map((m) => m.id))
  const occupied = new Set([...kept].map(identity))
  const records = new Map<string, Evidence>()
  const seen = new Set<string>()
  for (const preset of presets) {
    const ids = [...preset.team].sort()
    const signature = ids.join(',')
    if (seen.has(signature)) continue
    seen.add(signature)
    const shared = ids.filter((id) => kept.has(id))
    for (const id of ids) {
      const row = records.get(id) ?? { best: 0, partners: new Map<string, number>(), total: 0 }
      row.total++
      row.best = Math.max(row.best, shared.length)
      for (const other of shared) {
        row.partners.set(other, (row.partners.get(other) ?? 0) + 1)
      }
      records.set(id, row)
    }
  }

  // 先看单套最多匹配几人，再看搭配覆盖面。同档用余弦相似度减弱热门角色的出场量偏差。
  const scores = new Map<string, number>()
  for (const [id, row] of records) {
    let score = 0
    for (const [partner, count] of row.partners) {
      score += count / Math.sqrt(row.total * records.get(partner)!.total)
    }
    scores.set(id, score)
  }
  function priority(id: string) {
    if (occupied.has(identity(id))) return -2
    if (id === team[slot]?.id) return -1
    return records.get(id)?.best ?? 0
  }
  const compare = (a: Candidate, b: Candidate) =>
    priority(b.id) - priority(a.id) ||
    (records.get(b.id)?.partners.size ?? 0) - (records.get(a.id)?.partners.size ?? 0) ||
    (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0)
  return { compare, matching: priority }
}
export function replacementOrder(...args: Parameters<typeof replacementRanking>) {
  return replacementRanking(...args).compare
}
