import { maxSurvivalHP, survivalGear } from '../src/engine/survivalGear'
import type { Outfit } from '../src/engine/benchKits'
import { seasonOrder } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { meets } from '../src/engine/seasonLife'
import { buildParty, benchGrades } from '../src/engine/teamBench'
import { stageSetup } from '../src/engine/stageSetup'
import { shot, type Shot } from './boardRound'
import type { Candidate } from './scoutSearch'
import { checkInvestment } from './scoutBudget'

export type Branch = Candidate & { ordinary?: Shot; control?: Shot[] }
type Evidence = Candidate & {
  trials: Shot[]
  best: Shot
  before: Shot
  qualified: boolean
  gain: number
  attackLoss: number
  pieces: number
}
export type RescueCase = Branch & {
  ordinary: Shot
  guided?: Shot
  debt?: Shot
  baseline?: Shot[]
  kits: Evidence[]
  decision: 'healthy' | 'no-gap' | 'defer' | 'pending' | 'unconfirmed' | 'confirmed'
}
type Checks = {
  target: SeasonTarget
  tier: number
  budget: number
  pilot: number
  real: number
  top: number
  diagnostic?: boolean
  shouldYield?: () => boolean
  testedSwap?: (candidate: Candidate) => Shot[] | undefined
}

// 每个分支独立作决定。只在一次试算内允许欠血，不能向真实样本透传该参数。
export function checkSurvival(branches: Branch[], cfg: Checks, simulate = shot) {
  const { target, tier, budget, pilot, real, top, diagnostic } = cfg
  const stats = {
    runs: 0,
    optimistic: 0,
    real: 0,
    checked: 0,
    reusedPilot: 0,
    reusedReal: 0,
    exceeded: 0,
    swaps: 0,
    confirmed: 0,
    pending: 0,
  }
  const cases: RescueCase[] = []
  const leaders = new Map<string, Evidence>()
  const compare = (a: Shot, b: Shot) => seasonOrder(target, a, b)
  function better(a: Shot, b: Shot) {
    const diff = compare(a, b)
    return diff < 0 || (diff === 0 && a.intact && !b.intact)
  }
  const clean = (r: Shot, sample: number) =>
    r.sample === sample && !r.survivalDebt && r.bossLeft === undefined
  const matched = (records?: Shot[]) =>
    records?.length === 2 && records.every((r, i) => clean(r, real + i)) ? records : undefined
  for (const { line, roles, choice, ordinary: prior, control } of branches) {
    if (line.style !== 'rush' || roles.$survival) continue
    checkInvestment(line, tier, roles)
    const known = prior && clean(prior, pilot) ? prior : undefined
    if ((stats.checked > 0 && cfg.shouldYield?.()) || stats.runs + (known ? 2 : 3) > budget) {
      stats.pending++
      break
    }
    const carry = line.team[0]
    function preview(limit?: number) {
      stats.runs++
      stats.optimistic++
      return simulate(
        line,
        tier,
        roles,
        target.id,
        pilot,
        choice,
        true,
        limit === undefined ? undefined : { carry, limit },
      )
    }
    if (known) stats.reusedPilot++
    const ordinary = known ?? preview()
    const row: RescueCase = { line, roles, choice, ordinary, kits: [], decision: 'healthy' }
    cases.push(row)
    stats.checked++
    if (!diagnostic && meets(target, ordinary) && ordinary.intact) continue
    row.guided = preview(0)
    if (!diagnostic && !row.guided.survivalDebt?.peak) {
      row.decision = 'no-gap'
      continue
    }
    const raw = buildParty({ ...line, roles }, target.id, benchGrades[tier])
    const base = choice ? stageSetup(raw, target.id, choice) : raw
    const limit = maxSurvivalHP(base, 0, 2)
    // 没有可替换主属性时，上一步零欠血引导已用完全相同的条件算过。
    if (limit === 0 && !diagnostic) {
      row.debt = row.guided
      stats.reusedPilot++
    } else row.debt = preview(limit)
    const debt = row.debt.survivalDebt
    if (
      !debt ||
      debt.exceeded ||
      !Number.isFinite(debt.peak) ||
      debt.peak > limit ||
      !meets(target, row.debt)
    ) {
      if (debt?.exceeded) stats.exceeded++
      row.decision = 'defer'
      continue
    }
    if (debt.peak <= 0 || (ordinary.intact && meets(target, ordinary))) {
      row.decision = 'no-gap'
      continue
    }
    // 原配和真实换装先各预留两场。预算紧时宁可少试一套，也不拿欠血试算入榜。
    const baseline = matched(control)
    const controlCost = baseline ? 0 : 2
    const lookup = line.defense?.length ? cfg.testedSwap : undefined
    if (stats.runs + controlCost + (lookup ? 0 : 2) > budget) {
      row.decision = 'pending'
      stats.pending++
      break
    }
    // 缺口按原始主C的等效生命计算。优先选择能补缺口的最低损失方案，最多两套。
    const gear = survivalGear(base, 0, debt.peak)
      .filter((g) => g.gain >= debt.peak)
      .slice(0, 2)
    if (!gear.length) {
      row.decision = 'defer'
      continue
    }
    function verify(tested: Outfit, cached?: Shot[]) {
      const trials =
        cached ?? [real, real + 1].map((s) => simulate(line, tier, tested, target.id, s, choice, false))
      if (cached) stats.reusedReal += cached.length
      else {
        stats.runs += trials.length
        stats.real += trials.length
      }
      return { line, roles: tested, choice, trials, best: [...trials].sort(compare)[0] }
    }
    // 已登记的防御方案也会出现在原目录的实测或领先队换装中。先核对快照，再决定这对样本是否要补。
    const swaps = gear.map((g) => {
      const tested = { ...roles, $survival: g.token }
      const cached = matched(lookup?.({ line, roles: tested, choice }))
      return { ...g, tested, cached }
    })
    if (stats.runs + controlCost + (swaps[0].cached ? 0 : 2) > budget) {
      row.decision = 'pending'
      stats.pending++
      break
    }
    const original = verify(roles, baseline)
    row.baseline = original.trials
    row.decision = 'unconfirmed'
    for (const { tested, cached, gain, attackLoss, pieces } of swaps) {
      if (!cached && stats.runs + 2 > budget) break
      const actual = verify(tested, cached)
      stats.swaps++
      const evidence = {
        ...actual,
        before: original.best,
        gain,
        attackLoss,
        pieces,
        qualified: meets(target, actual.best),
      }
      row.kits.push(evidence)
      if (!evidence.qualified || !better(actual.best, original.best)) continue
      row.decision = 'confirmed'
      const prev = leaders.get(line.id)
      if (!prev || better(actual.best, prev.best)) leaders.set(line.id, evidence)
      if (!diagnostic) break
    }
    if (row.decision === 'confirmed') stats.confirmed++
  }
  const survival = [...leaders.values()].sort((a, b) => compare(a.best, b.best)).slice(0, top)
  return { stats, cases, survival }
}
