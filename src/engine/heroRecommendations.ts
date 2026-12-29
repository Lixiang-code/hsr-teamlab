import { teamOutfits, type Outfit } from './benchKits'
import { rankedEntries, seasonEntries, originalId } from './boardVariants'
import { benchIndices, picks, seasonLife, seasonStamp } from './benchWinners'
import { starGroup } from './gradeStars'
import { lineupById, type Lineup } from './lineups'
import { comparePriority, styleOf, type StyleFilter } from './rush'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from './seasonRanking'
import type { SeasonTarget } from './seasonTargets'
import { modes } from './stages'
import {
  benchGrades,
  benchModes,
  outputMark,
  sprintModes,
  type BenchData,
  type BenchRow,
} from './teamBench'
import { budgetCap, outfitCost, outfitStars } from './teamBudget'

export type HeroPick = {
  line: Lineup
  tier: number
  stage: string
  roles: Outfit
  score?: BenchRow
  target?: SeasonTarget
  row?: SeasonRow
  samples: number
  mode: number
}
export type HeroQuery =
  | { kind: 'season'; nodes: { target: SeasonTarget; data: SeasonSnapshot }[] }
  | { kind: 'output' | 'sprint'; data: BenchData; mode: number }

// 单靶的配装编号来自同批发布索引。换榜会重建阵容对象，不跨对象复用编号。
const kits = new WeakMap<Lineup, Map<number, Outfit[]>>()
function benchRoles(line: Lineup, tier: number, slot: number) {
  const index = benchIndices(line, tier)?.[slot]
  if (index == null) return
  if (!index) return line.roles ?? {}
  const cache = kits.get(line) ?? new Map<number, Outfit[]>()
  if (!cache.has(tier)) {
    cache.set(tier, teamOutfits(line, benchGrades[tier]))
    kits.set(line, cache)
  }
  return cache.get(tier)![index]
}

type Candidate = { pick: HeroPick; priority: number[]; cost: number }
function compare(a: Candidate, b: Candidate) {
  const x = a.pick
  const y = b.pick
  const performance =
    x.target && x.row && y.row
      ? seasonOrder(x.target, x.row, y.row)
      : comparePriority(a.priority, b.priority)
  return performance || (a.cost === b.cost ? 0 : a.cost - b.cost) || x.line.id.localeCompare(y.line.id)
}

export function heroPicks(
  hero: string,
  stars: number,
  style: StyleFilter,
  query: HeroQuery,
  tier: number,
): HeroPick[] {
  const grade = benchGrades[tier]
  if (!grade) return []
  const limit = starGroup(hero) === '开拓者及四星' ? 6 : stars
  if (!budgetCap(grade) && outfitStars(hero, grade) > limit) return []
  const best = new Map<string, Candidate>()
  function eligible(id: string) {
    const line = lineupById.get(id)
    if (line?.team.includes(hero) && (style === 'all' || styleOf(line) === style)) return line
  }
  function offer(pick: HeroPick, priority: number[] = []) {
    const { line, roles } = pick
    // 先按本分路的实装筛选，再在同档合并分路，避免高星纪录挤掉可用搭配。
    if (pick.samples < 1 || outfitStars(hero, grade, roles) > limit) return
    const cost = budgetCap(grade) ? outfitCost(line.team, grade, roles) : Infinity
    const entry = { pick, priority, cost }
    const key = originalId(line.id)
    const old = best.get(key)
    if (!old || compare(entry, old) < 0) best.set(key, entry)
  }

  if (query.kind === 'season') {
    // 同一玩法的节点使用相同的通关/积分口径。loadSeason 已合并正式复核的单关发现。
    const retired = new Set(
      (seasonLife() ?? [])
        .filter((e) => e.misses >= 3 && !e.review)
        .map((e) => [e.mode, e.tier, e.id].join('/')),
    )
    for (const { target, data } of query.nodes) {
      if (data.id !== target.id || (data.stamp && data.stamp !== seasonStamp(target.id))) continue
      const mode = modes.indexOf(target.mode)
      const pool = (data.rows[tier] ?? []).filter((row) => eligible(row.id))
      for (const row of seasonEntries(pool, tier, target.mode)) {
        const line = eligible(originalId(row.id))
        if (!line || retired.has([target.mode, tier, line.id].join('/'))) continue
        if (row.pending || row.optimisticSample != null || (row.tested ?? row.candidates) < 1) continue
        offer({
          line,
          tier,
          stage: target.id,
          target,
          roles: row.roles,
          row,
          samples: row.samples ?? data.samples,
          mode,
        })
      }
    }
  } else {
    const { data, mode, kind } = query
    if (data.stamp && data.stamp !== picks.stamp) return []
    const sprint = kind === 'sprint'
    const pool = data.rows.filter((row) => eligible(row.id))
    for (const score of rankedEntries({ ...data, rows: pool }, tier, kind, mode)) {
      const line = eligible(score.id)
      if (!line) continue
      const mark = score.tiers[tier]
      if (!mark || mark.tested === 0) continue
      // 输出综合沿用四靶的原始分，实际载入混沌靶。速通必须逐靶筛星魂后才可取最快。
      for (const [i, stage] of (sprint ? sprintModes : benchModes).entries()) {
        if (mode !== i && !(mode === -1 && (sprint || i === 0))) continue
        const m = mark.modes[i]
        if (!m) continue
        const roles = benchRoles(line, tier, i + (sprint ? benchModes.length : 0))
        if (!roles) continue
        const samples = (sprint ? m.sprint.samples : m.samples) ?? data.samples
        let priority = [m.front]
        if (sprint) {
          // 通关永远优先。都未通关时按本靶标尺对照输出，不能把其他靶的分数挪过来。
          const time = m.sprint.bestAV
          priority =
            m.sprint.clear && time != null ? [1, -time] : [0, outputMark(m.front, data.anchors[i])]
        } else if (mode === -1) {
          if (mark.modes.length !== benchModes.length) continue
          priority = [
            mark.modes.reduce((n, item, k) => n + outputMark(item.front, data.anchors[k]), 0) /
              benchModes.length,
          ]
        }
        offer({ line, tier, stage, roles, score, samples, mode: sprint ? i : mode }, priority)
      }
    }
  }
  return [...best.values()].sort(compare).map((c) => c.pick)
}
