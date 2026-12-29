import { memberSchema, type Config } from './model'
import { outfitRelicGrade, outfitStars } from './teamBudget'
import { buildGrade } from './gradeStars'
import { installDiscoveries, lineupById, type Lineup, type DefensePlan } from './lineups'
import { discoveryAt, type DiscoveryFeed } from './discoveries'
import { sameOutfit, teamOutfits, type Outfit } from './benchKits'
import {
  benchGrades,
  benchModes,
  pressureStages,
  sprintModes,
  buildParty,
  type RecordMode,
  type Trial,
} from './teamBench'
import { comparePriority, racePriority } from './rush'
import snapshot from './benchPicks.json'
import season from './seasonPicks.json'
import { stageSetup } from './stageSetup'

export type KitResult = { roles: Outfit; modes: RecordMode[]; pressure: Trial[] }
export type Comparison = { value: number; turn: number | null; passed: boolean }
export const fitStages: readonly string[] = [...benchModes, ...sprintModes, ...pressureStages]

// 固定顺序使完全相同的成绩保留原案。不同目标独立比较，不能用均伤替换实关最速。
export function optimalKits(options: KitResult[]) {
  if (!options.length) throw Error('没有待比较配装')
  const best = (key: (o: KitResult) => number[]) =>
    options.reduce((k, o, j) => (comparePriority(key(o), key(options[k])) < 0 ? j : k), 0)
  const output = benchModes.map((_, i) => best((o) => [o.modes[i].front]))
  const sprint = sprintModes.map((_, i) =>
    best((o) => [...racePriority(o.modes[i].sprint, false, i), o.modes[i].front]),
  )
  const live = pressureStages.map((_, i) => best((o) => racePriority(o.pressure[i], true)))
  const modes = output.map((k, i) => ({
    ...options[k].modes[i],
    baseFront: options[0].modes[i].front,
    sprint: options[sprint[i]].modes[i].sprint,
  }))
  const pressure = live.map((k, i) => options[k].pressure[i])
  return { modes, pressure, picks: [...output, ...sprint, ...live] }
}
// 明细只在主动展开后下载，格式依次为四靶均伤、四靶最快、上下半最佳轮次和该场 AV。
// 未通关的实关用负的前 300 AV 最高伤害标识，便于和通关样本区分。
export function compactResults(entry: KitResult) {
  return [
    ...entry.modes.map((m) => m.front),
    ...entry.modes.map((m) => m.sprint.bestAV),
    ...entry.pressure.flatMap((t) => [t.bestTurn ?? null, t.turnAV ?? -(t.bestDamage ?? 0)]),
  ]
}
export function readComparison(values: (number | null)[], stage: string): Comparison {
  const i = fitStages.indexOf(stage)
  if (i < 0) throw Error('未登记的评分环境')
  if (i < 8) return { value: values[i] ?? 0, turn: null, passed: values[i] !== null }
  const pos = 8 + 2 * (i - 8)
  return { value: Math.abs(values[pos + 1] ?? 0), turn: values[pos], passed: values[pos] !== null }
}

export type BenchIndex = {
  version: string
  stamp: string
  builds: number
  picks: Record<string, number[][]>
}
export type SeasonIndex = {
  replays?: Record<string, { engine: string; done: number; total: number; complete: boolean }>
  findings?: DiscoveryFeed
  discoveries?: Lineup[]
  defense?: DefensePlan[]
  lifecycle?: import('./seasonLife').LifeSummary
  ids: string[]
  stamps?: Record<string, string>
  targets: Record<string, [number, string | null][][]>
}
export let picks = snapshot as BenchIndex
let seasonData = season as unknown as SeasonIndex
let slots = new Map(seasonData.ids.map((id, i) => [id, i]))
export const seasonLife = () => seasonData.lifecycle
export const seasonStamp = (id: string) => seasonData.stamps?.[id]
export function installIndexes(next: BenchIndex, monthly: SeasonIndex) {
  const index = new Map(monthly.ids.map((id, i) => [id, i]))
  installDiscoveries(monthly.discoveries ?? [], monthly.defense, monthly.findings)
  picks = next
  seasonData = monthly
  slots = index
}
export function knownStage(stage: string) {
  return fitStages.includes(stage) || Object.hasOwn(seasonData.targets, stage)
}
function seasonPick(id: string, tier: number, stage: string) {
  const slot = slots.get(id)
  if (slot !== undefined) return seasonData.targets[stage]?.[tier]?.[slot]
  const found = discoveryAt(id, tier, stage)
  if (!found) return
  const line = lineupById.get(id) ?? found.line
  const k = teamOutfits(line, benchGrades[tier]).findIndex((o) =>
    sameOutfit(line.team, o, found.row.roles),
  )
  if (k < 0) throw Error('本期发现的配装已过期，请刷新页面')
  return [k, found.row.choice ?? null] as const
}
export function benchIndices(line: Lineup, tier: number) {
  return line.variantIndices?.[tier] ?? picks.picks[line.id]?.[tier]
}
export function kitIndex(id: string, tier: number, stage: string) {
  const indices = lineupById.get(id)?.variantIndices?.[tier]
  if (indices) return indices[fitStages.indexOf(stage)] ?? 0
  return picks.picks[id]?.[tier]?.[fitStages.indexOf(stage)] ?? seasonPick(id, tier, stage)?.[0] ?? 0
}
export function winningLine(line: Lineup, tier: number, stage: string): Lineup {
  const k = kitIndex(line.id, tier, stage)
  if (!k) return line
  const roles = teamOutfits(line, benchGrades[tier])[k]
  if (!roles) throw Error('配装快照过期，请刷新页面')
  return { ...line, roles }
}
export function rankedParty(line: Lineup, tier: number, stage: string) {
  const party = buildParty(winningLine(line, tier, stage), stage, benchGrades[tier])
  const choice = seasonPick(line.id, tier, stage)?.[1]
  return choice ? stageSetup(party, stage, choice) : party
}

// 跨过尚无快照的关卡也能认出上一套上榜配装。仅自动更换未被手改过的整队预设。
export function followsPreset(cfg: Config, line: Lineup, tier: number) {
  if (
    tier < 0 ||
    cfg.team.length !== 4 ||
    cfg.team.some(
      (m, i) => m.id !== line.team[i] || m.manualFields?.length || m.eidolonPinned || m.conePinned,
    )
  )
    return false
  const grade = benchGrades[tier]
  if (!grade || cfg.team.some((m) => buildGrade(m) !== grade)) return false
  // 保存、导入会重排对象字段。按成员结构统一键顺序，仍然逐项核对遗器、初始资源和星魂等。
  const actual = cfg.team.map((m) => memberSchema.safeParse(m))
  if (actual.some((m) => !m.success)) return false
  const all = teamOutfits(line, grade)
  const winners = new Set([0, ...(picks.picks[line.id]?.[tier] ?? [])])
  for (const id of Object.keys(seasonData.targets)) {
    const pick = seasonPick(line.id, tier, id)
    if (pick) winners.add(pick[0])
  }
  return all.some(
    (o, k) =>
      winners.has(k) &&
      cfg.team.every(
        (m) =>
          (m.relicRole ?? 'main') === (o[m.id] ?? 'main') &&
          m.relicFit?.grade === outfitRelicGrade(m.id, grade, o) &&
          (m.eidolon ?? 0) === outfitStars(m.id, grade, o),
      ) &&
      buildParty({ ...line, roles: o }, benchModes[0], grade).team.every(
        (m, i) => JSON.stringify(memberSchema.parse(m)) === JSON.stringify(actual[i].data),
      ),
  )
}
