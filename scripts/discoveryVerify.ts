import { sameOutfit, teamOutfits, type Outfit } from '../src/engine/benchKits'
import { starGroup } from '../src/engine/gradeStars'
import { lineupById, type Lineup } from '../src/engine/lineups'
import { character, identity } from '../src/engine/model'
import { meets } from '../src/engine/seasonLife'
import { seasonOrder, type SeasonRow, type SeasonSnapshot } from '../src/engine/seasonRanking'
import { seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { limitedCones } from '../src/engine/stock'
import { benchGrades, benchSamples, pressureStages } from '../src/engine/teamBench'
import { trialSeries } from './boardAggregate'
import { chooseNode, pilotCount, shot, type Shot } from './boardRound'
import { official, rating, type Policy, type Evidence } from './discoveryPolicy'
import { alternativeFor, type Alternative } from './discoveryAlternatives'
import { checkInvestment } from './scoutBudget'

type Input = {
  line: Lineup
  tier: number
  target: SeasonTarget
  history: SeasonSnapshot
  policy?: Policy
  suggestion?: { roles: Outfit; choice?: string }
}
export type DiscoveryResult = {
  runs: number
  row: SeasonRow
  reference?: SeasonRow
  reason: string
  qualified: boolean
  competition?: Evidence
  alternative?: Alternative
}

function stock(line: Lineup, tier: number, roles: Outfit) {
  checkInvestment(line, tier, roles)
  const ids = limitedCones(line, tier, roles)
  if (new Set(ids).size !== ids.length) throw Error('复测配装重复使用单件光锥')
  return ids.join('/')
}

// 同一主输出优先，然后按共同角色数、队伍类型确定最接近的一组。组内比最强的已登记打法。
export function admission(input: Input, row: SeasonRow): Omit<DiscoveryResult, 'row' | 'runs'> {
  const result = advantage(input, row)
  const { line, target, tier, history } = input
  const { reference } = result
  if (
    !result.qualified &&
    (!reference ||
      !input.policy ||
      lineupById.get(reference.id)!.team.every((id) => line.team.includes(id)))
  )
    return result
  const scored =
    !result.qualified && input.policy
      ? rating(line, target, tier, row, history, input.policy)
      : undefined
  if (!result.qualified && !scored) return result
  // 独立入围和百分位入围都要看其他主输出。仍保留原入围理由、对照和六场成绩。
  const alternative = alternativeFor(target, history, { line, tier, row, reference })
  return { ...result, ...scored, qualified: true, alternative }
}

function advantage({ line, tier, target, history }: Input, row: SeasonRow) {
  checkInvestment(line, tier, row.roles)
  const pool = history.rows[tier]
    .flatMap((r) => {
      const other = lineupById.get(r.id)
      if (r.id === line.id || !other || !official(r, history.samples)) return []
      const shared = other.team.filter((id) => line.team.includes(id)).length
      const same = other.team[0] === line.team[0]
      const similarity = Number(same) * 10 + shared * 2 + Number(other.style === line.style)
      return [{ line: other, row: r, same, shared, similarity }]
    })
    .sort((a, b) => seasonOrder(target, a.row, b.row) || a.line.id.localeCompare(b.line.id))
  const duplicate = pool.find((p) => p.shared === 4)
  const peers = pool.filter((p) => p.same || p.shared >= 2)
  const opponent =
    duplicate ?? peers.reduce((a, b) => (b.similarity > a.similarity ? b : a), peers[0] ?? pool[0])
  const reference = opponent?.row
  const result = (qualified: boolean, reason: string) => ({ qualified, reason, reference })
  if (!meets(target, row)) return result(false, '六场真实复测未达本节点及格线')
  if (duplicate) return result(false, '相同四名角色已登记，换位不重复入围')
  if (!reference) return result(false, '同档没有完整的已登记成绩，等待复核')
  checkInvestment(opponent.line, tier, reference.roles)
  const ranking = (a: SeasonRow, b: SeasonRow) => seasonOrder(target, a, b)
  const points = target.mode === 'pf' || target.mode === 'as'
  const delta = (row.score ?? 0) - (reference.score ?? 0)
  const av = reference.bestAV
  const gain = (av ?? 0) - (row.bestAV ?? Infinity)
  const turns =
    target.mode === 'moc' ? (reference.bestTurn ?? Infinity) - (row.bestTurn ?? Infinity) : 0
  const close = points
    ? delta >= -(target.mode === 'pf' ? 1000 : 80)
    : turns >= 0 && av !== null && gain >= -Math.max(10, av * 0.1)
  const faster = av !== null && gain >= Math.max(5, av * 0.03)
  const clearLead = points
    ? delta >= (target.mode === 'pf' ? 500 : 40) || (delta === 0 && faster)
    : turns > 0 || (turns === 0 && faster)
  const passed = pool.filter((p) => meets(target, p.row))
  if (!passed.length) return result(true, '补位 · 同档首次找到达标队')
  if (points && delta === 0 && faster && ranking(row, reference) < 0)
    return result(true, '同分提速 · 明显快于近似打法')
  if (ranking(row, passed[0].row) < 0) return result(true, '冲分 · 超过同档已达标最高成绩')
  if (!opponent.same && ranking(row, passed[Math.ceil(passed.length / 4) - 1].row) <= 0)
    return result(true, '新打法 · 同档未登记该主输出，成绩达到达标队前四分之一')
  if (opponent.same && !passed.some((p) => p.same)) return result(true, '补位 · 同主输出首次在该档达标')
  if (!meets(target, reference)) return result(false, '近似阵容未达标，尚无同打法的有效优势证据')
  if (clearLead && ranking(row, reference) < 0) return result(true, '冲分 · 明显领先近似打法')
  if (!close) return result(false, '虽已达标，成绩与近似打法差距较大')

  // 热门程度只用同关同档已达标队统计。换掉的角色与替代者按角色身份计算占用。
  const front = passed.slice(0, 20)
  const uses = new Map<string, number>()
  for (const p of front)
    for (const id of p.line.team.map(identity)) uses.set(id, (uses.get(id) ?? 0) + 1)
  const count = (id: string) => uses.get(identity(id)) ?? 0
  const occupied = line.team.map(identity)
  const released = opponent.line.team
    .filter((id) => !occupied.includes(identity(id)))
    .sort((a, b) => count(b) - count(a))
  const added = line.team.filter((id) => !opponent.line.team.map(identity).includes(identity(id)))
  if (
    released.length &&
    count(released[0]) >= Math.max(2, Math.ceil(front.length / 4)) &&
    count(released[0]) > Math.max(0, ...added.map(count))
  )
    return result(true, '让位 · 成绩接近并让出热门角色' + character(released[0]).name)
  const limited = (l: Lineup) => l.team.filter((id) => starGroup(id) === '其他限定五星').length
  if (tier === 0 && limited(line) < limited(opponent.line))
    return result(true, '低配补位 · 减少仅靠限定抽取的五星角色，成绩接近')
  const cones = limitedCones(line, tier, row.roles)
  const previous = limitedCones(opponent.line, tier, reference.roles)
  if (previous.length > cones.length && cones.every((id) => previous.includes(id)))
    return result(true, '让位 · 成绩接近并减少单件光锥占用')
  const stable =
    target.mode === 'pf'
      ? row.trials!.filter((t) => (t[0] ?? 0) >= (target.goal ?? 0)).length
      : row.clear
  const baseline =
    target.mode === 'pf'
      ? reference.trials?.filter((t) => (t[0] ?? 0) >= (target.goal ?? 0)).length
      : reference.clear
  if (baseline !== undefined && stable >= baseline + 2)
    return result(true, '稳定通关 · 成绩接近且六场多成功至少两场')
  return result(false, '已达标，未见明确冲分、通关稳定性或阵容占用优势')
}

function fullHalf(target: SeasonTarget) {
  return pressureStages.some((stage) => stage === target.id)
}

// 按带定向建议时的最坏情况预留场次，结算时只扣 verifyDiscovery 实际执行的 runs。
export function discoveryRunLimit(line: Lineup, tier: number, target: SeasonTarget): number {
  const grade = benchGrades[tier]
  if (!grade) throw Error('复测档位无效')
  const kits = teamOutfits(line, grade).length
  if (fullHalf(target)) return kits * benchSamples
  const choices = seasonChoices(target, line).length
  // 每套先试默认增益，初胜者再试其余增益，最佳组合补满。
  const pilots = kits + choices - 1
  const topUp = benchSamples - pilotCount
  const base = pilots * pilotCount + topUp
  if (pilots === 1) return base
  // 只有配装和增益都可变时，建议组合才可能完全没试过。
  return base + (kits > 1 && choices > 1 ? benchSamples : topUp)
}

export function verifyDiscovery(input: Input, simulate = shot): DiscoveryResult {
  const { line, tier, target, history, suggestion } = input
  const grade = benchGrades[tier]
  if (!grade || history.id !== target.id || !history.rows[tier] || history.samples !== benchSamples)
    throw Error('复测需要相同关卡、档位和样本数的历史榜单')
  if (line.team.length !== 4 || new Set(line.team.map(identity)).size !== 4)
    throw Error('复测需要四位不冲突的角色')
  const kits = teamOutfits(line, grade)
  if (suggestion) checkInvestment(line, tier, suggestion.roles)
  const stockKeys = kits.map((o) => stock(line, tier, o))
  const choices = seasonChoices(target, line)
  const preferred = suggestion && {
    k: kits.findIndex((o) => sameOutfit(line.team, o, suggestion.roles)),
    option: suggestion.choice === undefined ? 0 : choices.indexOf(suggestion.choice),
  }
  if (preferred && (preferred.k < 0 || preferred.option < 0))
    throw Error('探索建议必须使用该队已登记的配装和该关卡可用的增益')
  let runs = 0
  const sets = kits.map(() => new Map<number, Shot[]>())
  function take(k: number, option: number, n: number) {
    const records = sets[k].get(option) ?? []
    sets[k].set(option, records)
    while (records.length < n) {
      const sample = records.length
      const r = simulate(line, tier, kits[k], target.id, sample, choices[option], false)
      if (
        r.survivalDebt ||
        r.bossLeft !== undefined ||
        r.sample !== sample ||
        !Number.isFinite(r.damage300) ||
        r.damage300 < 0 ||
        (target.mode === 'moc'
          ? r.bestAV !== null && (!Number.isSafeInteger(r.bestTurn) || r.bestTurn! < 0)
          : r.score === null || !Number.isFinite(r.score) || r.score < 0) ||
        (r.bestAV !== null && (!Number.isFinite(r.bestAV) || r.bestAV < 0))
      )
        throw Error('不接受乐观试算、主属性试探、缺号或无效的复测成绩')
      records.push(r)
      runs++
    }
    return records
  }
  function make(k: number, option: number, records: Shot[]): SeasonRow {
    const { bestAV, bestTurn, damage300, sample, score } = records.reduce((a, b) =>
      seasonOrder(target, a, b) <= 0 ? a : b,
    )
    const passed = records.filter((r) => r.bestAV !== null)
    const { trials } = trialSeries(records)
    if (!trials) throw Error('复测缺少真实逐场记录')
    return {
      id: line.id,
      roles: kits[k],
      ...(choices[option] ? { choice: choices[option] } : {}),
      candidates: kits.length,
      samples: records.length,
      trials,
      bestAV,
      bestTurn,
      damage300,
      sample,
      score,
      clear: passed.length,
      flawless: passed.filter((r) => r.intact).length,
      zero: passed.filter((r) => r.bestTurn === 0).length,
    }
  }
  const half = fullHalf(target)
  const primary = kits.map((_, k) => take(k, 0, half ? benchSamples : pilotCount))
  if (!half) {
    const start = chooseNode(target, { sets: primary, extras: [] }).k
    const extras = choices.slice(1).map((_, i) => take(start, i + 1, pilotCount))
    const best = chooseNode(target, { sets: primary, extras })
    take(best.k, best.option, benchSamples)
    if (preferred) take(preferred.k, preferred.option, benchSamples)
  }
  const full: SeasonRow[] = []
  const byStock = new Map<string, SeasonRow>()
  sets.forEach((map, k) => {
    for (const [option, records] of map) {
      const candidate = make(k, option, records)
      if (records.length === benchSamples) full.push(candidate)
      const key = stockKeys[k],
        prior = byStock.get(key)
      if (
        !prior ||
        seasonOrder(target, candidate, prior) < 0 ||
        (seasonOrder(target, candidate, prior) === 0 && records.length > prior.samples!)
      )
        byStock.set(key, candidate)
    }
  })
  const row = full.reduce((a, b) => (seasonOrder(target, a, b) <= 0 ? a : b))
  byStock.delete(stock(line, tier, row.roles))
  if (byStock.size) row.alternatives = [...byStock.values()]
  return { runs, row, ...admission(input, row) }
}
