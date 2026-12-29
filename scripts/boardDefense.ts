import type { WorkLog } from './boardPlan'
import { sameOutfit, teamOutfits, type Outfit } from '../src/engine/benchKits'
import type { Lineup } from '../src/engine/lineups'
import { benchGrades, benchSamples, buildParty } from '../src/engine/teamBench'
import { seasonTargets } from '../src/engine/seasonTargets'
import { pilotCount, real } from './boardRound'
import { checkInvestment } from './scoutBudget'

// 只在尾部插入已验证的合法方案，原配和库存分支的下标不变。原始真实样本可复用，
// 但第一个增益选出的赢家可能已更换，需要重选其它增益及最后四场。
export function addDefense(line: Lineup, g: number, roles: Outfit) {
  const grade = benchGrades[g]
  if (!roles.$survival || line.style !== 'rush' || !grade) throw Error('仅接受有生存换装的三拐一')
  checkInvestment(line, g, roles)
  const options = teamOutfits(line, grade)
  if (options.some((o) => sameOutfit(line.team, o, roles))) return
  const { $survival, ...base } = roles
  if (!options.some((o) => sameOutfit(line.team, o, base))) throw Error('原配未登记')
  const item = { id: line.id, grade, roles, afterBudget: true }
  const next = { ...line, defense: [...(line.defense ?? []), item] }
  const extended = teamOutfits(next, grade)
  if (extended.length !== options.length + 1 || extended.at(-1) !== roles)
    throw Error('保命配装编号异常')
  buildParty({ ...line, roles }, seasonTargets[0].id, grade)
  return { item, next }
}

export function defensePilots(log: WorkLog): WorkLog {
  if (
    Object.keys(log.ready).length ||
    log.screen?.bench?.deferred?.length ||
    log.core.some((r) => r?.length !== benchSamples)
  )
    throw Error('请先复核被暂缓的常规榜配装')
  const nodes: WorkLog['nodes'] = {}
  for (const t of real) {
    const node = log.nodes[t.id]
    if (!node || node.complete || node.sets.some((r) => !r?.length)) continue
    nodes[t.id] = { sets: node.sets.map((set) => set.slice(0, pilotCount)), extras: [] }
  }
  return { id: log.id, tier: log.tier, ready: {}, core: log.core.slice(), nodes }
}
