import { lineups, type Lineup } from './lineups'
import {
  type BenchRow,
  type TierMark,
  type Trial,
  benchSamples,
  benchModes,
  sprintModes,
  pressureStages,
  startingSkills,
  buildParty,
} from './teamBench'
import { type Grade } from './relicTypes'
import { type Config, character } from './model'
import { pointLimit } from './capacity'

export type StyleFilter = 'all' | 'rush' | 'duo' | 'safe'
export const styleNames = { all: '全部', rush: '三拐一', duo: '无生存多核', safe: '带生存' }
export type SortKind = 'output' | 'sprint' | 'pressure'
export function styleOf(l: Lineup): StyleFilter {
  return l.style ?? 'safe'
}
export const referenceFor = (l: Lineup) => (l.vs ? lineups.find((s) => s.id === l.vs) : undefined)

// 无生存与带生存各自统计，通关后不会再受击。通关用时只在确实通关的场次间求均值。
export function summarize(trials: Trial[]) {
  const clear = trials.reduce((s, t) => s + t.clear, 0)
  return {
    count: trials.length * benchSamples,
    clear,
    meanAV: clear ? trials.reduce((s, v) => s + v.clear * (v.meanAV ?? 0), 0) / clear : null,
    flawless: trials.reduce((s, v) => s + v.flawless, 0),
    zero: trials.reduce((s, v) => s + v.zero, 0),
    wipe: trials.reduce((s, v) => s + v.wipe, 0),
  }
}
export function sprintSummary(tier: TierMark, mode: number) {
  return summarize((mode < 0 ? tier.modes : [tier.modes[mode]]).map((m) => m.sprint))
}
export function ranking(tier: TierMark, mode: number, kind: SortKind) {
  const mark = mode < 0 ? tier.score : tier.marks[mode]
  if (kind === 'output') return [mark]
  if (kind === 'pressure') {
    const t = summarize(mode < 0 ? tier.pressure : [tier.pressure[mode]])
    return [t.zero, t.clear, -(t.meanAV ?? Infinity), tier.score]
  }
  const r = sprintSummary(tier, mode)
  return [r.clear, -(r.meanAV ?? Infinity), mark]
}
export function recommendFor(
  id: string,
  byId: Map<string, BenchRow>,
  tier: number,
  mode: number,
  kind: SortKind,
  filter: StyleFilter,
) {
  const pool = lineups.filter((l) => (l.focus ?? l.team).includes(id))
  const available = (['all', 'rush', 'duo', 'safe'] as const).filter(
    (k) => k === 'all' || pool.some((l) => styleOf(l) === k),
  )
  const eligible = pool.filter((l) => filter === 'all' || styleOf(l) === filter)
  const ranked = eligible.map((line) => {
    const entry = byId.get(line.id)?.tiers[tier]
    return { line, priority: entry ? ranking(entry, mode, kind) : [0] }
  })
  ranked.sort((a, b) => {
    for (let i = 0; i < a.priority.length; i++) {
      if (a.priority[i] === b.priority[i]) continue
      return b.priority[i] - a.priority[i]
    }
    return 0
  })
  // 不以输出分淘汰速通队。综合列表对各流派分别设展示线，让无生存核心不会被折进生存队。
  const limits = new Map<string, number>()
  const all = ranked.map((x) => x.line)
  const shortlist = ranked
    .filter(({ line, priority }) => {
      if (kind !== 'output') return true
      const key = styleOf(line)
      if (!limits.has(key)) limits.set(key, priority[0] * 0.7)
      return priority[0] >= limits.get(key)!
    })
    .map((x) => x.line)
  return { all, shortlist, available }
}
export function trialStage(kind: SortKind, mode: number) {
  return (kind === 'pressure' ? pressureStages : kind === 'sprint' ? sprintModes : benchModes)[
    Math.max(0, mode)
  ]
}
// 只更换指定的第四位，保留前三人的实际站位、面板与星魂。旧队有自定义秘技时只替换换出者的秘技。
export function withSustain(c: Config, l: Lineup, grade: Grade) {
  const vs = referenceFor(l)
  if (
    !vs ||
    !l.team.every((id, i) => c.team[i].id === id) ||
    !vs.team.slice(0, 3).every((id, i) => c.team[i].id === id)
  )
    return
  const last = buildParty(vs, benchModes[0], grade).team[3]
  const team = [...c.team.slice(0, 3), last]
  const active = c.encounter?.techniques
  const original = startingSkills(l.team)
  const defaults = active?.length === original.length && original.every((id, i) => active[i] === id)
  // 默认开场按换人后的队伍重选，包含原第四位没有可用秘技的情况。手动关闭时保持关闭。
  const techniques = defaults ? startingSkills(vs.team) : active?.filter((id) => id !== l.team[3])
  if (
    !defaults &&
    techniques &&
    active?.includes(l.team[3]) &&
    startingSkills([...techniques, last.id]).includes(last.id)
  )
    techniques.push(last.id)
  return {
    name: '带生存 · ' + character(last.id).name,
    config: {
      ...c,
      team,
      sp: Math.min(c.sp, pointLimit(team)),
      encounter: c.encounter ? { ...c.encounter, techniques } : undefined,
    },
  }
}
