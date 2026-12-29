import { lineups, type Lineup } from './lineups'
import { chars } from './model'
import { outputMark, type BenchData, type BenchRow } from './teamBench'
import { ranking, styleOf, type SortKind, type StyleFilter } from './rush'

export type BoardOptions = { tier: number; mode: number; kind: SortKind; style: StyleFilter }
export type BoardTeam = { line: Lineup; row: BenchRow; score: number; priority: number[] }
export type BoardGroup = { lead: BoardTeam; variants: BoardTeam[] }
export type HeroEntry = { id: string; groups: BoardGroup[]; strong: number }

export function compareTeams(a: BoardTeam, b: BoardTeam) {
  for (let i = 0; i < a.priority.length; i++) {
    // 未通关的用时都是负无穷，不能直接相减。
    if (a.priority[i] !== b.priority[i]) return b.priority[i] - a.priority[i]
  }
  return 0
}

// 输入按成绩从高到低排列。显示时使用的其他排序条件不能拆分并列名次。
export function competitionRanks<T>(items: readonly T[], compare: (a: T, b: T) => number): number[] {
  let rank = 0
  return items.map((item, i) => {
    if (!i || compare(item, items[i - 1]) !== 0) rank = i + 1
    return rank
  })
}

// 目录版本号只精确到版本。同版本中稍后首次开放的角色单列，包括中途开启的联动。
// 依据 https://wiki.biligame.com/sr/历史跃迁 及 https://gachareview.com/timeline/
const laterDebuts = new Set([
  '1204',
  '1203',
  '1207',
  '1005',
  '1111',
  '1208',
  '1110',
  '1112',
  '1210',
  '1302',
  '1215',
  '1305',
  '1306',
  '1304',
  '1315',
  '1314',
  '1218',
  '1222',
  '1225',
  '1402',
  '1404',
  '1405',
  '1406',
  '1014',
  '1015',
  '1412',
  '1414',
  '1501',
  '1505',
  '1508',
  '1509',
  '1513',
])
const debut = new Map(
  chars.map(({ id, release }) => {
    const [major, minor] = release.split('.').map(Number)
    return [id, (major * 100 + minor) * 2 + Number(laterDebuts.has(id))] as const
  }),
)

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// 只与已经上榜的代表比较。若 A 和 B、B 和 C 相似，但 A 和 C 不相似，C 可以独立上榜。
export function groupRanked<T extends { line: Lineup }>(ordered: T[]) {
  type Group = { lead: T; variants: T[] }
  const groups: Group[] = []
  // 只访问同队员的代表。按本行编号复用计数，重合数相同时选排名靠前的代表。
  const owners = new Map<string, number[]>()
  const counts = new Uint8Array(ordered.length)
  const touched = new Int32Array(ordered.length)
  for (let i = 0; i < ordered.length; i++) {
    const team = ordered[i]
    let best = -1
    let overlap = 1
    for (const id of team.line.team) {
      const prior = owners.get(id)
      if (!prior) continue
      for (const j of prior) {
        if (touched[j] !== i) {
          touched[j] = i
          counts[j] = 1
          continue
        }
        const common = ++counts[j]
        if (common > overlap || (common === overlap && j < best)) {
          overlap = common
          best = j
        }
      }
    }
    if (best >= 0) groups[best].variants.push(team)
    else {
      for (const id of team.line.team) {
        const prior = owners.get(id)
        if (prior) prior.push(groups.length)
        else owners.set(id, [groups.length])
      }
      groups.push({ lead: team, variants: [] })
    }
  }
  return groups
}

// 相对排名只计算主行，展开原配和派生队都不会改变名次。搜索时每条命中记录独占一组。
// 全榜名次仍在折叠之前按所有参赛方案计算。
export function visiblePeers<T extends { line: Lineup }>(
  source: readonly { lead: T; variants: T[] }[],
  compare: (a: T, b: T) => number,
) {
  let peerCount = 0
  const groups = source.map(({ lead, variants }) => {
    const peer = variants.find((team) => lead.line.team.every((id, i) => id === team.line.team[i]))
    if (peer) peerCount++
    return { lead, peer, variants: peer ? variants.filter((team) => team !== peer) : variants }
  })
  const positions = competitionRanks(groups, (a, b) => compare(a.lead, b.lead))
  const ranks = new Map(groups.map(({ lead }, i) => [lead.line.id, positions[i]] as const))
  return { groups, ranks, peerCount }
}

export function compareHeroes(a: HeroEntry, b: HeroEntry, breadth: boolean) {
  const best = compareTeams(a.groups[0].lead, b.groups[0].lead)
  // 最佳成绩榜只衡量最佳队表现。强队数仅在用户选择广度排序时参与比较。
  return breadth ? b.strong - a.strong || best : best
}

export function newestFirst(a: string, b: string) {
  return (debut.get(b) ?? -1) - (debut.get(a) ?? -1) || byId(a, b)
}

function displayOrder(a: HeroEntry, b: HeroEntry, breadth: boolean) {
  return compareHeroes(a, b, breadth) || newestFirst(a.id, b.id)
}

export function rankHeroes(heroes: readonly HeroEntry[], breadth: boolean) {
  const ordered = [...heroes].sort((a, b) => displayOrder(a, b, breadth))
  const ranks = competitionRanks(ordered, (a, b) => compareHeroes(a, b, breadth))
  return ordered.map((hero, i) => ({ hero, rank: ranks[i] }))
}

export function boardTeam(
  data: BenchData,
  row: BenchRow,
  line: Lineup,
  { tier, mode, kind }: Omit<BoardOptions, 'style'>,
): BoardTeam {
  const mark = row.tiers[tier]
  const score =
    mode < 0 || kind === 'pressure'
      ? mark.modes.reduce((sum, m, i) => sum + outputMark(m.front, data.anchors[i]), 0) /
        mark.modes.length
      : outputMark(mark.modes[mode].front, data.anchors[mode])
  return { line, row, score, priority: ranking(mark, mode, kind, score) }
}

export function sortBoard(
  data: BenchData,
  { tier, mode, kind }: Omit<BoardOptions, 'style'>,
  candidates: Lineup[] = lineups,
) {
  const rows = new Map(data.rows.map((r) => [r.id, r]))
  const all: BoardTeam[] = []
  for (const line of candidates) {
    const row = rows.get(line.id)
    if (!row) throw new Error('缺少队伍评分 ' + line.id)
    all.push(boardTeam(data, row, line, { tier, mode, kind }))
  }
  // 全体名次包含所有派生和队伍类型。筛选后的名次、强队线与每人的独立搭配另算。
  all.sort((a, b) => compareTeams(a, b) || byId(a.line.id, b.line.id))
  const overall = competitionRanks(all, compareTeams)
  const absoluteRanks = new Map(all.map(({ line }, i) => [line.id, overall[i]] as const))
  return { all, absoluteRanks }
}

// 类型及待复查筛选不改变原始次序。角色榜另按职责分组，浏览器无需提前对每个角色重复分组。
export function boardView(
  { all, absoluteRanks }: ReturnType<typeof sortBoard>,
  style: StyleFilter,
  accept?: (team: BoardTeam) => boolean,
) {
  const ordered =
    style === 'all' && !accept
      ? all
      : all.filter((t) => (style === 'all' || styleOf(t.line) === style) && (!accept || accept(t)))
  const teams = groupRanked(ordered)
  // 以同档、同玩法、同类型代表队的前四分之一为门槛，临界同分全部计入。
  const cutoff = teams[Math.ceil(teams.length / 4) - 1]?.lead
  return { teams, ordered, absoluteRanks, count: ordered.length, cutoff }
}

export function buildLeaderboard(
  data: BenchData,
  options: BoardOptions,
  candidates: Lineup[] = lineups,
) {
  const view = boardView(sortBoard(data, options, candidates), options.style)
  const { teams, ordered, cutoff } = view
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
    const strong = groups.filter((g) => compareTeams(g.lead, cutoff) <= 0).length
    heroes.push({ id, groups, strong })
  }
  heroes.sort((a, b) => displayOrder(a, b, false))
  const ranks = competitionRanks(teams, (a, b) => compareTeams(a.lead, b.lead))
  return { ...view, ranks, heroes }
}
