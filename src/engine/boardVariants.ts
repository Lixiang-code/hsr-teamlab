import { boardTeam, compareTeams } from './leaderboard'
import { teamOutfits, type Outfit } from './benchKits'
import { lineupById, type Lineup } from './lineups'
import { bestRace, sprintProgress, type SortKind } from './rush'
import { outfitStars, outfitPaidCone } from './teamBudget'
import { benchGrades } from './teamBench'
import type { SeasonTarget } from './seasonTargets'
import type { SeasonRow } from './seasonRanking'
import type { BenchData, BenchRow, FundingSide } from './teamBench'

export const originalId = (id: string) => id.replace(/~(base|gold)$/, '')

// 原配与分金行只有胜出下标不同。保留创建显示行时的目录对象，避免榜单刷新后
// 已打开的旧详情按同名新队（可能新增了保命方案）解释下标。
const originals = new WeakMap<Lineup, Lineup>()
const kits = new WeakMap<Lineup, Map<number, Outfit[]>>()
export function boardOutfits(line: Lineup, tier: number): readonly Outfit[] {
  const key = originals.get(line) ?? line
  let grades = kits.get(key)
  if (!grades) kits.set(key, (grades = new Map()))
  let rows = grades.get(tier)
  if (!rows) grades.set(tier, (rows = teamOutfits(key, benchGrades[tier])))
  return rows
}

// 展示用编号不进入队伍名册。更新时 installDiscoveries 会同步清除这批临时查找项。
function displayLine(line: Lineup, side: FundingSide, row: BenchRow) {
  const id = line.id + '~' + side
  const known = lineupById.get(id)
  if (
    known &&
    originals.get(known) === line &&
    known.variantIndices?.length === row.tiers.length &&
    known.variantIndices.every((keys, i) => keys === row.tiers[i]?.variants?.[side].picks)
  )
    return known
  const copy: Lineup = { ...line, id }
  copy.variantIndices = Array.from(row.tiers, (t) => t?.variants?.[side].picks)
  originals.set(copy, line)
  lineupById.set(id, copy)
  return copy
}

// 先对比本目标的原始分配与最佳变体，再做用户筛选。未过关的速通不能仅靠额外伤害占第二名。
export function rankedEntries(data: BenchData, tier: number, kind: SortKind, mode: number): BenchRow[] {
  return data.rows.flatMap((row): BenchRow[] => {
    const variants = row.tiers[tier]?.variants
    const line = lineupById.get(row.id)
    if (!variants || !line || row.variant) return [row]
    function entry(side: FundingSide) {
      const display = displayLine(line!, side, row)
      const tiers = row.tiers.slice()
      tiers[tier] = { ...variants![side].mark, variant: side }
      return boardTeam(data, { ...row, id: display.id, variant: side, tiers }, display, {
        tier,
        kind,
        mode,
      })
    }
    const base = entry('base')
    const gold = entry('gold')
    if (compareTeams(gold, base) >= 0) return [base.row]
    if (kind !== 'output' && !gold.priority[0]) {
      // 未过的变体必须和原配都完成全程实测，且进度严格胜出。不能用原配缺测占位。
      if (kind !== 'sprint') return [base.row]
      const original = bestRace(variants.base.mark, mode, kind)
      if (sprintProgress(original.trial, original.index) === undefined) return [base.row]
    }
    return [gold.row, base.row]
  })
}

export function winsStage(row: SeasonRow, original: SeasonRow, mode: SeasonTarget['mode']) {
  if (mode === 'as' || mode === 'pf') return (row.score ?? 0) > (original.score ?? 0)
  if (row.bestAV == null) return false
  if (original.bestAV == null) return true
  if (mode === 'moc' && row.bestTurn !== original.bestTurn)
    return (row.bestTurn ?? Infinity) < (original.bestTurn ?? Infinity)
  return row.bestAV < original.bestAV
}

// 处理单份光锥冲突时只能在本行的星魂和付费光锥组合内换装。
function compatible(row: SeasonRow, tier: number, line: Lineup) {
  if (!row.alternatives?.length) return row
  const grade = benchGrades[tier]
  return {
    ...row,
    alternatives: row.alternatives.filter((item) =>
      line.team.every(
        (id) =>
          outfitStars(id, grade, item.roles) === outfitStars(id, grade, row.roles) &&
          outfitPaidCone(id, grade, item.roles) === outfitPaidCone(id, grade, row.roles),
      ),
    ),
  }
}
export function seasonEntries(
  rows: SeasonRow[],
  tier: number,
  mode: SeasonTarget['mode'],
): SeasonRow[] {
  if (tier === 2) return rows
  return rows.flatMap((row): SeasonRow[] => {
    const line = lineupById.get(row.id)
    if (!row.paired || !line || row.optimisticSample != null) return [row]
    const { paired, ...winner } = row
    const base = compatible(paired, tier, line)
    if (!winsStage(row, paired, mode)) return [{ ...base, id: row.id, variant: 'base' }]
    return [
      { ...compatible(winner, tier, line), variant: 'gold' },
      { ...base, id: row.id + '~base', variant: 'base' },
    ]
  })
}
