import { topWarehouseSchema, type WarehouseChoice } from './warehouse'
import { memberSchema, type Config } from './model'
import { outfitRelicGrade, outfitStars } from './teamBudget'
import { buildGrade } from './gradeStars'
import {
  builtInLineups,
  installDiscoveries,
  lineupById,
  type Lineup,
  type DefensePlan,
  type OrderPlan,
} from './lineups'
import { discoveryAt, type DiscoveryFeed } from './discoveries'
import { sameOutfit, teamOutfits, validOrderFields, type Outfit } from './benchKits'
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
import { tacticMatches, tacticSchema, type Tactic } from './tactic'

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
  warehouse?: Record<string, Record<string, WarehouseChoice>>
  tactics?: Record<string, Record<string, Tactic>>
  replays?: Record<string, { engine: string; done: number; total: number; complete: boolean }>
  findings?: DiscoveryFeed
  discoveries?: Lineup[]
  defense?: DefensePlan[]
  orders?: OrderPlan[]
  lifecycle?: import('./seasonLife').LifeSummary
  ids: string[]
  stamps?: Record<string, string>
  targets: Record<string, [number, string | null][][]>
}

// 同一批配装会被后续榜单反复引用。只记住上批验过的内容与目录大小，不缓存可变的队伍对象。
declare const __HSR_ORDER_SIZES__: Record<string, number> | undefined
const packagedSizes = typeof __HSR_ORDER_SIZES__ === 'undefined' ? undefined : __HSR_ORDER_SIZES__
let validatedOrders = new Map<string, number>()
function* checkOrders(
  roster: Lineup[],
  season: SeasonIndex,
  bundledOrders = false,
): Generator<void, Map<string, number>> {
  const sizes = new Map<string, number>()
  const slots = new Map(season.ids.map((id, i) => [id, i]))
  // 直链和切关只下载索引。操作必须同时匹配当批名册、站位、节点和获胜配装的增益。
  for (const [stage, entries] of Object.entries(season.tactics ?? {})) {
    if (!season.targets[stage] || !entries || typeof entries !== 'object' || Array.isArray(entries))
      throw Error('本期操作节点无效')
    for (const [key, tactic] of Object.entries(entries)) {
      const [id, tier] = key.split('/')
      const slot = slots.get(id)
      const grade = Number(tier)
      const target = slot == null ? undefined : season.targets[stage][grade]?.[slot]
      if (
        slot == null ||
        !benchGrades[grade] ||
        !target ||
        key !== roster[slot]?.id + '/' + grade ||
        !Number.isSafeInteger(target[0]) ||
        target[0] < 0 ||
        !tacticSchema.safeParse(tactic).success ||
        tactic.stage !== stage ||
        tactic.choice !== (target[1] ?? undefined) ||
        tactic.team.some((id, i) => roster[slot].team[i] !== id)
      )
        throw Error('本期操作与队伍或增益不匹配')
      yield
    }
  }
  if (season.orders === undefined) return sizes
  if (!Array.isArray(season.orders)) throw Error('调速配装目录格式无效')
  const lines = new Map(roster.map((l) => [l.id, l]))
  const groups = new Map<string, { line: Lineup; tier: number; roles: Outfit[] }>()
  for (const fit of season.orders) {
    const line = lines.get(fit?.id)
    const tier = benchGrades.findIndex((g) => g === fit?.grade)
    if (!line || tier < 0 || !slots.has(fit.id)) throw Error('调速配装与队伍或档位不匹配')
    const key = fit.id + '/' + tier
    const group = groups.get(key)
    if (group) group.roles.push(fit.roles)
    else groups.set(key, { line, tier, roles: [fit.roles] })
  }
  const validated = new Map<string, number>()
  for (const [key, { line, tier, roles }] of groups) {
    const grade = benchGrades[tier]
    const defense = season.defense?.filter((d) => d.id === line.id && d.grade === grade)
    const signature = JSON.stringify([key, line.team, line.roles, line.style, line.ex, defense, roles])
    let size = validatedOrders.get(signature)
    if (size === undefined && bundledOrders) {
      size =
        packagedSizes?.[key] ??
        teamOutfits({ ...line, defense, orders: undefined }, grade).length + roles.length
    }
    if (size === undefined) {
      const kits = teamOutfits({ ...line, defense, orders: undefined }, grade)
      for (const fit of roles) {
        if (!validOrderFields(line, fit)) throw Error('调速配装字段无效')
        const { $order, ...source } = fit
        if (
          !kits.some((o) => sameOutfit(line.team, o, source)) ||
          kits.some((o) => sameOutfit(line.team, o, fit))
        )
          throw Error('调速配装重复或来源无效')
        // 连同配锥、分金、保命一起还原，校验目标角色、可付词条与档差。
        buildParty({ ...line, roles: fit }, undefined, grade)
        kits.push(fit)
      }
      size = kits.length
    }
    const slot = slots.get(line.id)!
    for (const target of Object.values(season.targets)) {
      const item = target[tier]?.[slot]
      if (item == null) continue
      const pick = item[0]
      if (!Number.isInteger(pick) || pick < 0 || pick >= size) throw Error('本期调速配装序号无效')
    }
    validated.set(signature, size)
    sizes.set(key, size)
    yield
  }
  validatedOrders = validated
  return sizes
}
export function validateOrderPlans(roster: Lineup[], season: SeasonIndex) {
  const check = checkOrders(roster, season)
  let result = check.next()
  while (!result.done) result = check.next()
  return result.value
}

// 初次载入可能已累积数千套调速配装。分队校验，整代通过后才让榜单切换。
export async function validateOrderBatches(roster: Lineup[], season: SeasonIndex) {
  // 用随包的逐组签名建立基准。新增队伍或改动一套配装只使相关档位失效。
  // 当前发布的手法、各关下标和发生变更的调速组仍完整校验。
  if (!validatedOrders.size && bundled.orders?.length && season.orders?.length) {
    const init = checkOrders([...builtInLineups, ...(bundled.discoveries ?? [])], bundled, true)
    while (!init.next().done) {
      /* 只建立签名 */
    }
  }
  const check = checkOrders(roster, season)
  let start = performance.now()
  let result = check.next()
  while (!result.done) {
    if (performance.now() - start > 8) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      start = performance.now()
    }
    result = check.next()
  }
  return result.value
}
export let picks = snapshot as BenchIndex
export const bundled = season as unknown as SeasonIndex
let seasonData = bundled
let slots = new Map(seasonData.ids.map((id, i) => [id, i]))
export const seasonLife = () => seasonData.lifecycle
export const seasonStamp = (id: string) => seasonData.stamps?.[id]
export function installIndexes(next: BenchIndex, monthly: SeasonIndex) {
  const index = new Map(monthly.ids.map((id, i) => [id, i]))
  installDiscoveries(monthly.discoveries ?? [], monthly.defense, monthly.findings, monthly.orders)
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
  // 混沌上下半还保留常规靶的旧配装索引，操作优化可能已为实关更换配装。
  if (seasonData.tactics?.[stage]?.[id + '/' + tier]) return seasonPick(id, tier, stage)?.[0] ?? 0
  return picks.picks[id]?.[tier]?.[fitStages.indexOf(stage)] ?? seasonPick(id, tier, stage)?.[0] ?? 0
}
export function winningLine(line: Lineup, tier: number, stage: string): Lineup {
  const k = kitIndex(line.id, tier, stage)
  if (!k) return line
  const roles = teamOutfits(line, benchGrades[tier])[k]
  if (!roles) throw Error('配装快照过期，请刷新页面')
  return { ...line, roles }
}
export function rankedWarehouse(id: string, tier: number, stage: string) {
  if (benchGrades[tier] !== '极高') return
  const value = seasonData.warehouse?.[stage]?.[id] ?? discoveryAt(id, tier, stage)?.row.warehouse
  if (value !== undefined) return topWarehouseSchema.parse(value)
}
export function rankedParty(line: Lineup, tier: number, stage: string) {
  const party = buildParty(winningLine(line, tier, stage), stage, benchGrades[tier])
  const choice = seasonPick(line.id, tier, stage)?.[1]
  const cfg = choice ? stageSetup(party, stage, choice) : party
  const tactic = seasonData.tactics?.[stage]?.[line.id + '/' + tier]
  const choiceOfPassives = rankedWarehouse(line.id, tier, stage)
  if (choiceOfPassives) cfg.warehouse = choiceOfPassives
  return tactic && tacticMatches(tactic, cfg) ? { ...cfg, tactic } : cfg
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
