import { lineups, type Lineup } from '../src/engine/lineups'
import { chars, identity } from '../src/engine/model'
import { profiles } from '../src/engine/profiles'
import {
  seasonOrder,
  type SeasonRow,
  type SeasonSnapshot,
  type StageRecord,
} from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { benchSamples } from '../src/engine/teamBench'
import { shot } from './boardRound'
import { enumerate, rosterKey, validatePool } from './scoutGroups'
import { getTarget, resources, scout, type Candidate, type ScoutRequest } from './scoutSearch'

type BlindInput = ScoutRequest & { history: SeasonSnapshot }

// 可见队训练出每个形态常见的相对站位，只允许读取角色通用定位作为弱先验。
// 每轮使用同一份名单，不能针对隐藏的四人重新排队。
function blindPool(eligible: Set<string>, visible: Lineup[]) {
  const positions = new Map<string, number[]>()
  for (const line of visible)
    line.team.forEach((id, i) => {
      const samples = positions.get(id) ?? []
      samples.push(i)
      positions.set(id, samples)
    })
  function position(id: string) {
    const samples = positions.get(id) ?? []
    const role = profiles[id].role
    const prior = role === '生存' ? 3 : role === '输出' ? 0 : 1.5
    return (prior + samples.reduce((v, i) => v + i, 0)) / (samples.length + 1)
  }
  return [...eligible].sort((a, b) => position(a) - position(b) || a.localeCompare(b))
}

export function holdOut(request: BlindInput, count: number) {
  const { node, tier, required = [], history, source = lineups } = request
  if (!Number.isSafeInteger(count) || count < 1) throw Error('隐藏数量至少为一')
  if (history.id !== node || !history.rows[tier]) throw Error('隐藏评测需要同档同节点的成绩')
  const target = getTarget(node)
  const blocked = new Set(request.avoid?.map(identity))
  const eligible = new Set(
    (request.pool ?? chars.map((c) => c.id)).filter((id) => !blocked.has(identity(id))),
  )
  const byId = new Map(source.map((l) => [l.id, l]))
  const ranked = [...history.rows[tier]]
    .filter(
      (row) =>
        !row.pending &&
        !row.screened &&
        row.tested === undefined &&
        (row.samples ?? history.samples) >= benchSamples,
    )
    .sort((a, b) => seasonOrder(target, a, b))
  const hidden: { line: Lineup; row: SeasonRow }[] = []
  const withheld = new Set<string>()
  const leads = new Set<string>()
  for (const row of ranked) {
    const line = byId.get(row.id)
    if (!line || leads.has(line.team[0]) || withheld.has(rosterKey(line.team))) continue
    if (!line.team.every((id) => eligible.has(id)) || !required.every((id) => line.team.includes(id)))
      continue
    if (target.mode === 'pf' ? (row.score ?? 0) < (target.goal ?? 0) : row.bestAV === null) continue
    hidden.push({ line, row })
    leads.add(line.team[0])
    withheld.add(rosterKey(line.team))
    if (hidden.length === count) break
  }
  if (!hidden.length) throw Error('所选范围缺少完整、可达标的历史强队')
  // 搜索端仅看剩余阵容和可见的同档记录。整组成员一致即排除，所有站位和别名一并隐藏。
  // 去除对照队编号、介绍和定位等可能含有答案的字段。原队站位与成绩仅在揭晓时读取。
  const publicIds = new Set(ranked.map((r) => r.id))
  const visible = source
    .filter((l) => publicIds.has(l.id) && !withheld.has(rosterKey(l.team)))
    .map(({ id, team }) => ({ id, team: [...team] as Lineup['team'], name: '', why: '' }))
  const visibleIds = new Set(visible.map((l) => l.id))
  const train: SeasonSnapshot = {
    id: node,
    version: history.version,
    samples: history.samples,
    runs: 0,
    rows: history.rows.map((_, i) =>
      i === tier
        ? ranked
            .filter((r) => visibleIds.has(r.id))
            .map((r) => ({
              id: r.id,
              roles: {},
              bestAV: r.bestAV,
              bestTurn: r.bestTurn,
              score: r.score,
              damage300: r.damage300,
              sample: 0,
              clear: r.clear,
              zero: r.zero,
              flawless: r.flawless,
              candidates: 1,
            }))
        : [],
    ),
  }
  // 全角色池的顺序与出题名单无关。不从隐藏队派生固定核心或替补。
  const pool = request.pool ?? blindPool(eligible, visible)
  return { hidden, blind: { ...request, source: visible, history: train, pool } }
}

function delta(target: SeasonTarget, found: StageRecord, reference: StageRecord) {
  const comparable = reference.bestAV !== null && found.bestAV !== null
  return {
    better: seasonOrder(target, found, reference) < 0,
    points: found.score !== null && reference.score !== null ? found.score - reference.score : null,
    turnsSaved:
      comparable && found.bestTurn !== null && reference.bestTurn !== null
        ? reference.bestTurn - found.bestTurn
        : null,
    avSaved: comparable ? reference.bestAV! - found.bestAV! : null,
    damage300: found.damage300 - reference.damage300,
  }
}

export function hiddenBenchmark(input: BlindInput, count: number, simulate = shot) {
  const target = getTarget(input.node)
  const { hidden, blind } = holdOut(input, count)
  const results = scout(blind, simulate)
  const seen = new Set(results.screened.map(rosterKey))
  const verified = new Map(results.verified.map((v) => [rosterKey(v.line.team), v]))
  const registered = new Set((input.source ?? lineups).map((l) => rosterKey(l.team)))
  const alternative = results.verified.find(
    (v) => v.qualified && !registered.has(rosterKey(v.line.team)),
  )
  // 揭晓后重放旧方案。使用与搜索和旧榜都独立的同号样本，单独记账，仅供裁判。
  let judgeRuns = 0
  function replay({ line, roles, choice }: Candidate) {
    if (!resources(line, roles, input.tier)) return null
    const measures = Array.from({ length: benchSamples }, (_, i) => {
      judgeRuns++
      return simulate(line, input.tier, roles, target.id, 732000 + i, choice, false)
    })
    return measures.sort((a, b) => seasonOrder(target, a, b))[0]
  }
  const challenger = alternative ? { team: alternative.line.team, best: replay(alternative) } : null
  const cases = hidden.map(({ line, row }) => {
    const original = replay({ line, roles: row.roles, choice: row.choice })
    const key = rosterKey(line.team)
    const match = verified.get(key)
    const recovered = match ? replay(match) : null
    return {
      id: line.id,
      team: line.team,
      historyBest: { sample: row.sample, bestTurn: row.bestTurn, bestAV: row.bestAV, score: row.score },
      original,
      screened: seen.has(key),
      verified: !!match,
      sameOrder: match?.line.team.join() === line.team.join(),
      qualified: match?.qualified ?? false,
      runsToFind: match?.cost ?? null,
      recovered,
      recoveryDelta: recovered && original ? delta(target, recovered, original) : null,
      alternativeDelta: challenger?.best && original ? delta(target, challenger.best, original) : null,
    }
  })
  const total = cases.length
  return {
    sourceVersion: input.history.version,
    requested: count,
    hidden: total,
    screenedRate: cases.filter((c) => c.screened).length / total,
    recoveryRate: cases.filter((c) => c.verified).length / total,
    qualifiedRate: cases.filter((c) => c.qualified).length / total,
    cases,
    challenger,
    judgeRuns,
    results,
  }
}

export function compareSearch(request: ScoutRequest, simulate = shot) {
  const target = getTarget(request.node)
  const pool = request.pool
  if (!pool || pool.length > 12) throw Error('对照实验需要指定 4 至 12 名候选')
  const blocked = new Set(request.avoid?.map(identity))
  const included = pool.filter((id) => !blocked.has(identity(id)))
  validatePool(included, request.required ?? [])
  const legal = [...enumerate(included, request.required ?? [])].length
  const exhaustive = scout(
    { ...request, method: 'enumerate', budget: Number.MAX_SAFE_INTEGER },
    simulate,
  )
  if (exhaustive.stats.teams !== legal || exhaustive.verified.length !== legal)
    throw Error('枚举对照缺少有效复测')
  const best = exhaustive.best
  const methods = (['five', 'random', 'full', 'directed'] as const).map((method) => {
    const result = scout({ ...request, method }, simulate)
    return {
      method,
      stats: result.stats,
      best: result.best ?? null,
      delta: result.best ? delta(target, result.best.best, best.best) : null,
      foundTeam: result.verified.some((v) => v.line.id === best.line.id),
      foundWinner: result.verified.some((v) => seasonOrder(target, v.best, best.best) === 0),
    }
  })
  return {
    node: target.id,
    tier: request.tier,
    budget: request.budget,
    pool: included,
    legal,
    reference: { best, stats: exhaustive.stats },
    methods,
  }
}
