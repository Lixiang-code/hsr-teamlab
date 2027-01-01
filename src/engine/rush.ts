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
import { allocateCones } from './coneAllocation'
import { pointLimit } from './capacity'
import { neutralStages } from './stages'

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
    count: trials.reduce((n, t) => n + (t.samples ?? benchSamples), 0),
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
// 缺少完整时限的旧快照只能证明短窗口内没有清场。完整实测的零进度也应排在它之前。
export function sprintProgress(t: Trial, mode?: number) {
  const { progress, limit } = t
  if (
    limit == null ||
    progress == null ||
    !(progress >= 0 && progress <= 1) ||
    !Number.isFinite(progress)
  )
    return
  if (
    mode == null ? !neutralStages.some((s) => s.limit === limit) : neutralStages[mode]?.limit !== limit
  )
    return
  return progress
}

// 只比较各场的实际最佳记录。零轮是游戏的轮次判定，不从显示 AV 反推。
export function racePriority(t: Trial, live: boolean, mode?: number) {
  const cleared = t.clear > 0
  if (!live && !cleared) {
    const progress = sprintProgress(t, mode)
    return [0, Number(progress !== undefined), 0, progress ?? 0]
  }
  const turns = live ? (t.bestTurn ?? (t.zero ? 0 : 1)) : 0
  const time = live ? (t.turnAV ?? t.bestAV) : t.bestAV
  return [
    Number(cleared),
    cleared ? -turns : 0,
    cleared ? -(time ?? Infinity) : 0,
    cleared ? 0 : (t.bestDamage ?? 0),
  ]
}
export function comparePriority(a: readonly number[], b: readonly number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]
  return 0
}
// 合看时选一条能直接载入的记录，绝不把不同关的最快时间和最低耗轮拼在一起。
export function bestRace(tier: TierMark, mode: number, kind: SortKind) {
  const live = kind === 'pressure'
  const trials = live ? tier.pressure : tier.modes.map((m) => m.sprint)
  const key = (i: number) => racePriority(trials[i], live, i)
  const index =
    mode >= 0
      ? mode
      : trials.reduce((best, _, i) => (comparePriority(key(i), key(best)) < 0 ? i : best), 0)
  return { index, trial: trials[index], priority: key(index) }
}
export function ranking(tier: TierMark, mode: number, kind: SortKind, exactMark?: number) {
  const mark = exactMark ?? (mode < 0 || kind === 'pressure' ? tier.score : tier.marks[mode])
  if (kind === 'output') return [mark]
  const { priority, trial, index } = bestRace(tier, mode, kind)
  // 新记录同进度或同通关时间就并列。只有旧版短窗口未过时沿用输出分排序。
  if (kind === 'sprint' && !trial.clear && sprintProgress(trial, index) === undefined)
    return [...priority, mark]
  return priority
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
export function trialStage(kind: SortKind, mode: number, mark?: TierMark) {
  if (mark && kind !== 'output' && mode < 0) mode = bestRace(mark, mode, kind).index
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
  const team = allocateCones([...c.team.slice(0, 3), last])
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
      encounter: c.encounter ? { ...c.encounter, initiator: undefined, techniques } : undefined,
    },
  }
}
