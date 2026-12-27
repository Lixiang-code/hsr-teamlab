import { lineups, type Lineup } from './lineups'
import { outputMark, type BenchData, type BenchRow } from './teamBench'
import { ranking, styleOf, type SortKind, type StyleFilter } from './rush'

export type BoardOptions = { tier: number; mode: number; kind: SortKind; style: StyleFilter }
export type BoardTeam = { line: Lineup; row: BenchRow; score: number; priority: number[] }
export type BoardGroup = { lead: BoardTeam; variants: BoardTeam[] }
export type HeroEntry = { id: string; groups: BoardGroup[]; strong: number }

function compare(a: BoardTeam, b: BoardTeam) {
  for (let i = 0; i < a.priority.length; i++) {
    // 未通关的用时都是负无穷，不能直接相减。
    if (a.priority[i] !== b.priority[i]) return b.priority[i] - a.priority[i]
  }
  return 0
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// 只与已经上榜的代表比较。若 A 和 B、B 和 C 相似，但 A 和 C 不相似，C 可以独立上榜。
function groupRanked(ordered: BoardTeam[]) {
  const groups: BoardGroup[] = []
  for (const team of ordered) {
    let best: BoardGroup | undefined
    let overlap = 1
    for (const g of groups) {
      const common = g.lead.line.team.filter((id) => team.line.team.includes(id)).length
      if (common > overlap) {
        overlap = common
        best = g
      }
    }
    if (best) best.variants.push(team)
    else groups.push({ lead: team, variants: [] })
  }
  return groups
}

export function compareHeroes(a: HeroEntry, b: HeroEntry, breadth: boolean) {
  const best = compare(a.groups[0].lead, b.groups[0].lead)
  const strong = b.strong - a.strong
  return breadth ? strong || best : best || strong
}

export function buildLeaderboard(
  data: BenchData,
  { tier, mode, kind, style }: BoardOptions,
  candidates: Lineup[] = lineups,
) {
  const rows = new Map(data.rows.map((r) => [r.id, r]))
  const ordered: BoardTeam[] = []
  for (const line of candidates) {
    if (style !== 'all' && styleOf(line) !== style) continue
    const row = rows.get(line.id)
    if (!row) throw new Error('缺少队伍评分 ' + line.id)
    const mark = row.tiers[tier]
    const exact = mark.modes.map((m, i) => outputMark(m.front, data.anchors[i]))
    const score =
      mode < 0 || kind === 'pressure'
        ? exact.reduce((sum, value) => sum + value, 0) / exact.length
        : exact[mode]
    // 速通和实关先比较通关表现，仅将最后用于破同分的整数分换回完整精度。
    const priority = ranking(mark, mode, kind)
    priority[priority.length - 1] = score
    ordered.push({ line, row, score, priority })
  }
  ordered.sort((a, b) => compare(a, b) || byId(a.line.id, b.line.id))
  const teams = groupRanked(ordered)
  // 以同档、同玩法、同类型代表队的前四分之一为门槛，临界同分全部计入。
  const cutoff = teams[Math.ceil(teams.length / 4) - 1]?.lead
  const pools = new Map<string, BoardTeam[]>()
  for (const team of ordered) {
    for (const id of team.line.team) {
      const pool = pools.get(id) ?? []
      pool.push(team)
      pools.set(id, pool)
    }
  }
  const heroes: HeroEntry[] = []
  for (const [id, pool] of pools) {
    // 角色可能只出现于派生队。以全部实测阵容为起点，单独对每个角色去重。
    const groups = groupRanked(pool)
    const strong = groups.filter((g) => compare(g.lead, cutoff) <= 0).length
    heroes.push({ id, groups, strong })
  }
  heroes.sort((a, b) => compareHeroes(a, b, false) || byId(a.id, b.id))
  return { teams, heroes, count: ordered.length, cutoff }
}
