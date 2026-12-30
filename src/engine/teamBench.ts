import { referenceLineups, type Lineup } from './lineups'
import { defaultConfig, defaultEncounter, type Config } from './model'
import { techniques } from './techniques'
import { boardCritCap } from './relicTypes'
import { newMember } from './relics'
import { budgetCap, outfitCost, outfitRelicGrade, outfitStars } from './teamBudget'
import { allocateCones } from './coneAllocation'
import { restoreSurvivalGear } from './survivalGear'
import { restoreOrderGear } from './boardOrderGear'
import { outfitCones } from './benchKits'
import { stageSetup } from './stageSetup'

import type { Grade } from './relicTypes'
// 档位编号也用于已有的分享链接。中配追加为 3，保留原来 0/1/2 的含义。
export const benchGrades = ['低', '高', '极高', '中'] as const
export const boardTiers = [0, 3, 1, 2] as const
export const benchModes = ['rating-moc', 'rating-pf', 'rating-as', 'rating-king'] as const
export const sprintModes = ['sprint-moc', 'sprint-pf', 'sprint-as', 'sprint-king'] as const
export const pressureStages = ['hall-1037-upper', 'hall-1037-lower'] as const
export const pressureNames = ['漆黑残响 · 上半', '漆黑残响 · 下半']
export type Trial = {
  samples?: number
  // 旧版 300 行动值速通没有下列字段，不推算完整时限的成绩。
  limit?: number
  progress?: number
  fast300?: number
  bestWipe?: boolean
  bestTurn?: number | null
  turnAV?: number | null
  sample?: number
  bestDamage?: number
  damage300?: number
  meanCycles?: number | null
  clear: number
  flawless: number
  wipe: number
  meanAV: number | null
  zero: number
  bestAV: number | null
}
export const benchNames = ['混沌', '虚构', '末日', '王棋']
export const benchSamples = 6
export const benchSeed = 2026
export type RecordMode = {
  samples?: number
  baseFront?: number
  front: number
  low: number
  high: number
  kills: number
  alive: number
  sprint: Trial
}
export type FundingSide = 'base' | 'gold'
// 按配装和关卡复测。前四项为评分靶，后四项为速通靶，空项仍待采样。
export type RoleStat = {
  kit?: string[]
  damage: number[]
  protect: number[]
  samples: number
  total: number
  best?: boolean
}
export type TierMark = {
  roles?: (RoleStat | null)[]
  variant?: FundingSide
  variants?: Record<FundingSide, { mark: TierMark; picks: number[] }>
  optimistic?: TierMark
  optimisticBelow?: string[]
  screened?: number
  tested?: number
  candidates?: number
  pending?: boolean
  score: number
  marks: number[]
  modes: RecordMode[]
  pressure: Trial[]
}
export type BenchRow = { variant?: FundingSide; id: string; tiers: TierMark[]; specialties: number[] }
export type BenchData = {
  version: string
  seed: number
  samples: number
  stamp?: string
  anchors: number[]
  referenceCount: number
  rows: BenchRow[]
}
export type Family = { fixed: string[]; options: Lineup[] }

// 按队内先后选择领域与先手，保留所有可叠加的其他秘技。
export function startingSkills(ids: string[]) {
  const used = new Set<string>()
  return ids.filter((id) => {
    const kind = techniques[id]?.kind
    if (!kind) return false
    if (kind !== 'field' && kind !== 'attack') return true
    if (used.has(kind)) return false
    used.add(kind)
    return true
  })
}
// 同一套装备反复换关时只装配一次，每次仍走正式关卡校验并生成新配置。
export function prepareParty(l: Lineup, grade: Grade) {
  const cap = budgetCap(grade)
  if (cap !== undefined && outfitCost(l.team, grade, l.roles) > cap)
    throw Error('队伍超出星魂或光锥预算，或装配不合法')
  const team = l.team.map((id) => {
    const paid = cap !== undefined ? l.roles?.['!' + id] : undefined
    const relicGrade = outfitRelicGrade(id, grade, l.roles)
    const member = newMember(id, grade, l.roles?.[id], outfitStars(id, grade, l.roles), {
      relicGrade,
      paid,
    })
    return {
      ...member,
      ...(l.ex?.includes(id) ? { exRank: true } : {}),
      ...(paid || l.roles?.['#' + id] !== undefined ? { manualFields: [] } : {}),
    }
  })
  const base: Config = {
    ...defaultConfig(),
    team: allocateCones(team, outfitCones(l.roles), boardCritCap),
    seed: benchSeed,
    strategy: 'auto',
    samples: benchSamples,
    encounter: { ...defaultEncounter(), techniques: startingSkills(l.team) },
  }
  const token = l.roles?.$survival
  const order = l.roles?.$order
  return (mode: string, choice?: string) => {
    let config = stageSetup(base, mode, token === undefined ? choice : undefined)
    if (token !== undefined) {
      config = restoreSurvivalGear(config, token)
      if (choice) config = stageSetup(config, mode, choice)
    }
    return order === undefined ? config : restoreOrderGear(config, order)
  }
}
export function buildParty(l: Lineup, mode: string = benchModes[0], grade: Grade = '高'): Config {
  return prepareParty(l, grade)(mode)
}
// 保留未取整的分数，给预设快照和排行榜共用。
export function outputMark(front: number, anchor: number) {
  const ratio = front / anchor
  return 100 * (1 - Math.pow(0.15, Math.log1p(3 * Math.pow(ratio, 0.8)) / Math.log(4)))
}
// 评分只看 [0,300) AV 的实际输出。四档共用各模式高配第 90 百分位作参照。
export function scoreTeams(input: { id: string; results: RecordMode[][]; pressure?: Trial[][] }[]) {
  // 固定原有候选构成的标尺。新增阵容不让原有队伍的相同伤害变分。
  const original = new Set(referenceLineups.map((x) => x.id))
  const core = input.filter((r) => original.has(r.id))
  const reference = core.length ? core : input
  const anchors = benchModes.map((_, i) =>
    Math.max(
      1,
      reference.map((r) => r.results[1][i].baseFront ?? r.results[1][i].front).sort((a, b) => a - b)[
        Math.ceil(0.9 * reference.length) - 1
      ],
    ),
  )
  const rows = input.map((r) => {
    const tiers = r.results.map((modes, g) => {
      const exact = modes.map(({ front }, i) => outputMark(front, anchors[i]))
      return {
        modes,
        pressure: r.pressure?.[g] ?? [],
        score: Math.round(exact.reduce((s, x) => s + x, 0) / exact.length),
        marks: exact.map((x) => Math.round(x)),
      }
    })
    return { id: r.id, tiers, specialties: specialties(tiers) }
  })
  return { anchors, rows, referenceCount: reference.length }
}
// 一档同时达到绝对强度与明显的场景优势，另一档仍有同向优势。
export function specialties(tiers: Pick<TierMark, 'marks'>[]) {
  return benchModes.flatMap((_, i) => {
    const lead = tiers.map(
      ({ marks }) => marks[i] * 3 - marks.reduce((s, m, j) => s + (i === j ? 0 : m), 0),
    )
    return tiers.some(({ marks }, j) => marks[i] >= 75 && lead[j] >= 24) &&
      lead.filter((x) => x >= 12).length >= 2
      ? [i]
      : []
  })
}
// 按共同的核心成员归并。分支完整保留，绝不拼接未验证过的自选组合。
export function groupTeams(hero: string, options: Lineup[]): Family[] {
  const groups: Family[] = []
  const common = (ids: string[], l: Lineup) => ids.filter((x) => l.team.includes(x))
  for (const variant of options) {
    const matches = groups
      .map((g) => ({ g, fixed: common(g.fixed, variant) }))
      .filter(({ g }) => g.options[0].style === variant.style)
      .filter(
        ({ fixed, g }) =>
          fixed.length >= 3 ||
          (fixed.length === 2 &&
            fixed.includes(hero) &&
            g.options.every((v) => v.team[0] === variant.team[0]) &&
            fixed.includes(variant.team[0])),
      )
    matches.sort((a, b) => b.fixed.length - a.fixed.length || a.g.options.length - b.g.options.length)
    if (!matches.length) groups.push({ fixed: [...variant.team], options: [variant] })
    else {
      const { g, fixed } = matches[0]
      g.fixed = fixed
      g.options.push(variant)
    }
  }
  return groups
}
