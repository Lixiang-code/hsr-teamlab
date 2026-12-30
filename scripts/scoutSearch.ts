import { type Lineup, lineups } from '../src/engine/lineups'
import { character, identity, version } from '../src/engine/model'
import { type SeasonSnapshot, seasonOrder } from '../src/engine/seasonRanking'
import { meets } from '../src/engine/seasonLife'
import { seasonTargets, seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { type Outfit, teamOutfits, sameOutfit } from '../src/engine/benchKits'
import { benchGrades, buildParty } from '../src/engine/teamBench'
import { budgetCap, outfitPaidCone, outfitStars } from '../src/engine/teamBudget'
import { limitedCones } from '../src/engine/stock'
import { screenCandidate } from '../src/engine/optimistic'
import { shot, type Shot } from './boardRound'
import { checkSurvival, type Branch } from './scoutRescue'
import { gateTeam } from './scoutGate'
import { pairedMisses, reviewPriority } from './scoutRisk'
import { checkInvestment, investmentKey, investmentPilots, scoutPlan } from './scoutBudget'
import {
  Groups,
  propose,
  enumerate,
  automaticPool,
  rosterKey,
  validatePool,
  type SearchMethod,
} from './scoutGroups'

export type ScoutRequest = {
  node: string
  tier: number
  budget: number // 乐观、真实复核均按一次完整推演计数
  method?: SearchMethod
  pool?: string[]
  opening?: Lineup['team']
  required?: string[]
  avoid?: string[]
  seed?: number
  top?: number
  refine?: boolean
  rescue?: boolean
  gate?: boolean
  source?: Lineup[]
  history?: SeasonSnapshot
  skipKnown?: boolean
  excludeTeams?: string[]
  shouldYield?: () => boolean
}

export type Candidate = { line: Lineup; roles: Outfit; choice?: string }
export type PendingReview = Candidate & { reason: 'deferred' | 'budget' | 'gate' }
export type Verified = Candidate & {
  best: Shot
  clear: number
  samples: number
  trials: Shot[]
  cost: number
  ms: number
  single: string[]
  qualified: boolean
}
type Preview = Candidate & { best: Shot; deferred: boolean }
export const pilotSample = 730000
export const realSample = 731000
export const verifyCount = 2

export function getTarget(id: string) {
  const target = seasonTargets.find((t) => t.id === id)
  if (!target) throw Error('需要指定已登记的正式节点 ' + id)
  return target
}

// 保留原配，速度鞋、充能绳、开场提前、双人联动和资源让渡各取代表。
// 优先主输出和影响多名队员的组合，避免按装备目录顺序截断。
export function initialVariants(line: Lineup, tier: number, all: Outfit[]) {
  const grade = benchGrades[tier]
  const picks = new Set(investmentPilots(line, tier, all))
  const lead = line.team[0]
  const focus = picks.size > 1
  const baseline = focus ? investmentKey(line, tier, all[0]) : ''
  const basePlans = line.team.map((id) => scoutPlan(id, tier, all[0]))
  const tags = new Set<string>()
  const ranked = all.slice(1).map((roles) => {
    const traits = new Set<string>()
    const changed: string[] = []
    if (Object.keys(roles).some((k) => k.startsWith('@'))) traits.add('resource')
    // 同一件速度鞋在主输出不同星魂下可能对应不同的节奏，优先试集中投入下的联动方案。
    const shifted = focus && investmentKey(line, tier, roles) !== baseline
    for (const [i, id] of line.team.entries()) {
      const before = basePlans[i]
      const now = scoutPlan(id, tier, roles)
      if (roles[id] === all[0][id] && now.mains.every((k, j) => before.mains[j] === k)) continue
      changed.push(id)
      if (now.mains[1] !== before.mains[1]) traits.add('boots')
      if (now.mains[3] !== before.mains[3]) traits.add('rope')
      if (now.sets[2] === '308' && before.sets[2] !== '308') traits.add('opening')
      if (now.mains[2] !== before.mains[2] && ['hpPct', 'defPct'].includes(now.mains[2]))
        traits.add('survive')
    }
    if (changed.length > 1) traits.add('pair')
    if (shifted && changed.length) traits.add('linked')
    return {
      roles,
      traits,
      rank:
        Number(changed.includes(lead)) * 2 +
        Number(changed.length > 1) +
        (shifted
          ? 2 +
            Number(outfitStars(lead, grade, roles) >= 2) +
            Number(!!outfitPaidCone(lead, grade, roles)) +
            Number(grade === '高' && outfitStars(lead, grade, roles) === 6)
          : 0),
    }
  })
  ranked.sort((a, b) => b.rank - a.rank)
  for (const { roles, traits } of ranked) {
    if ([...traits].some((t) => !tags.has(t))) {
      picks.add(roles)
      for (const tag of traits) tags.add(tag)
    }
  }
  if (picks.size === 1 && ranked.length) picks.add(ranked[0].roles)
  return [...picks]
}

function validate(s: ScoutRequest) {
  for (const [field, value, min] of [
    ['budget', s.budget, 1],
    ['seed', s.seed ?? 0, 0],
    ['top', s.top ?? 2, 1],
    ['tier', s.tier, 0],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < min) throw Error('参数无效 ' + field)
  }
  if (!benchGrades[s.tier]) throw Error('档位应为 0、3、1 或 2')
  if (s.history && (s.history.id !== s.node || !s.history.rows[s.tier]))
    throw Error('历史节点或档位不匹配')
  if (s.avoid?.some((id) => !character(id))) throw Error('避让名单含有无效角色')
  const reserved = new Set(s.avoid?.map(identity))
  if (s.required?.some((id) => !character(id) || reserved.has(identity(id))))
    throw Error('必选成员不可缺失或与避让名单冲突')
}

function training(s: ScoutRequest, target: SeasonTarget) {
  const source = s.source ?? lineups
  const rows = new Map(s.history?.rows[s.tier].map((r) => [r.id, r]))
  if (!rows.size) return source
  return [...source].sort((a, b) => {
    const x = rows.get(a.id),
      y = rows.get(b.id)
    return x && y ? seasonOrder(target, x, y) : Number(!!y) - Number(!!x)
  })
}

export function resources(line: Lineup, roles: Outfit, tier: number) {
  checkInvestment(line, tier, roles)
  // 生存快照仍须重建并校验部位。普通配装与正式复核共用同一光锥分配，省去整队遗器重建。
  if (roles.$survival !== undefined) buildParty({ ...line, roles }, undefined, benchGrades[tier])
  const single = limitedCones(line, tier, roles)
  if (new Set(single).size !== single.length) return
  return [...single]
}

// 暂缓队保留当时的站位、配装与增益。续算时只补同编号的真实样本，不重跑乐观初筛。
export function verifyPreview(
  { line, roles, choice }: Candidate,
  target: SeasonTarget,
  tier: number,
  simulate = shot,
): Verified | undefined {
  const started = performance.now()
  const single = resources(line, roles, tier)
  if (!single) return
  const trials = Array.from({ length: verifyCount }, (_, i) =>
    simulate(line, tier, roles, target.id, realSample + i, choice, false),
  )
  const best = [...trials].sort((a, b) => seasonOrder(target, a, b))[0]
  return {
    line,
    roles,
    choice,
    single,
    trials,
    best,
    samples: trials.length,
    clear: trials.filter((t) => t.bestAV !== null).length,
    cost: trials.length,
    ms: Math.round(performance.now() - started),
    qualified: meets(target, best),
  }
}

// 缓存只活在本次搜索的同一关卡、档位内。复用目录也让救援可以按原配装对象精确取回样本。
function prepare(line: Lineup, tier: number, target: SeasonTarget) {
  const all = teamOutfits(line, benchGrades[tier])
  return { all, fits: initialVariants(line, tier, all), choices: seasonChoices(target, line) }
}

function rosterBranches(
  lines: Lineup[],
  target: SeasonTarget,
  tier: number,
  seed: number,
  cap: number,
  read = (line: Lineup) => prepare(line, tier, target),
) {
  const queue = lines.filter((l) => l.style === 'rush')
  if (!queue.length) return []
  const first = seed % queue.length
  const groups = [...queue.slice(first), ...queue.slice(0, first)].slice(0, cap).map((line) => {
    const { fits, choices } = read(line)
    const round =
      Math.floor(seed / queue.length) + (budgetCap(benchGrades[tier]) === undefined ? 0 : first)
    return fits.map((_, index) => ({
      line,
      roles: fits[(index + round) % fits.length],
      choice: choices[Math.floor(round / fits.length) % choices.length],
    }))
  })
  return Array.from({ length: Math.max(...groups.map((g) => g.length)) }, (_, i) =>
    groups.flatMap((g) => g.slice(i, i + 1)),
  ).flat()
}

// 已登记的三拐一单独轮转，保留其星魂、奇缘和站位，不必作为“新发现”再次注册。
export function rescueRegistered(
  input: Pick<ScoutRequest, 'tier' | 'node' | 'seed' | 'budget' | 'source' | 'top' | 'shouldYield'>,
  simulate = shot,
) {
  validate(input)
  const target = getTarget(input.node)
  const { tier, budget, seed = 0, top = 2, source = lineups } = input
  const branches = rosterBranches(source, target, tier, seed, budget)
  return checkSurvival(
    branches,
    {
      target,
      tier,
      budget,
      top,
      pilot: pilotSample + (seed % 500),
      real: realSample,
      shouldYield: input.shouldYield,
    },
    simulate,
  )
}

// 输入是已达标且按成绩排序的未登记队伍。
export function selectNominees<T extends Verified>(novel: T[], top: number) {
  // 第二席及以后优先为其他队让出单份光锥与热门队员。
  const picks: T[] = []
  const occupied = new Set<string>()
  const usage = (v: Verified) => [...v.line.team.map(identity), ...v.single]
  while (picks.length < top && novel.length) {
    const overlap = (v: Verified) => usage(v).filter((id) => occupied.has(id)).length
    const selected = novel.reduce((a, b) => (overlap(a) <= overlap(b) ? a : b))
    picks.push(selected)
    for (const id of usage(selected)) occupied.add(id)
    novel.splice(novel.indexOf(selected), 1)
  }
  return picks
}

export function scout(input: ScoutRequest, simulate = shot) {
  validate(input)
  const target = getTarget(input.node)
  const { tier, budget, seed = 0, top = 2, required = [], method = 'directed', avoid = [] } = input
  const blocked = new Set(avoid.map(identity))
  const visible = training(input, target)
  const recovery =
    method === 'directed'
      ? reviewPriority(target, pairedMisses(target, tier, input.history, visible))
      : undefined
  const registered = new Set(visible.map((l) => rosterKey(l.team)))
  const excluded = new Set(input.excludeTeams)
  const omitted = (team: string[]) => {
    const key = rosterKey(team)
    return excluded.has(key) || (input.skipKnown && registered.has(key))
  }
  const source = visible.filter((l) => !l.team.some((id) => blocked.has(identity(id))))
  const pool =
    input.pool?.filter((id) => !blocked.has(identity(id))) ??
    automaticPool(source, required, tier, seed, avoid)
  validatePool(pool, required)
  if (method === 'enumerate' && pool.length > 12) throw Error('小池枚举上限为 12 人')
  const groups =
    method === 'enumerate'
      ? undefined
      : new Groups(pool, required, source, tier, seed, method, input.opening)
  const started = performance.now()
  const rescue = input.rescue && method === 'directed'
  const eligible = rescue
    ? source.filter(
        (l) =>
          l.style === 'rush' &&
          !omitted(l.team) &&
          l.team.every((id) => pool.includes(id)) &&
          required.every((id) => l.team.includes(id)),
      )
    : []
  const byTeam = new Map(eligible.map((line) => [rosterKey(line.team), line]))
  const rescueBudget =
    rescue && budget >= 7 && (eligible.length || budget >= 16)
      ? Math.min(36, Math.max(7, Math.floor(budget * 0.2)))
      : 0
  // 定向策略最多用 12% 预算复查领先队，尤其关注辅助抢先手及主输出换鞋换绳。
  const reserve =
    method === 'directed' && pool.length <= 12 && input.refine !== false
      ? Math.min(24, Math.floor((budget * 0.12) / verifyCount) * verifyCount)
      : 0
  const searchLimit = budget - reserve - rescueBudget
  const stats = {
    runs: 0,
    optimistic: 0,
    real: 0,
    teams: 0,
    groups: 0,
    doubleSwaps: 0,
    deferred: 0,
    audited: 0,
    riskReviews: 0,
    refinements: 0,
    gateRuns: 0,
    gateAudited: 0,
    gateDeferred: 0,
    gateSkipped: 0,
    gateSaved: 0,
    investments: 0,
    skippedKnown: 0,
    skippedHistory: 0,
    pending: 0,
    firstPass: null as number | null,
    firstPassMs: null as number | null,
    ms: 0,
  }
  const elapsed = () => Math.round(performance.now() - started)
  function skip(team: string[]) {
    if (!omitted(team)) return false
    if (input.skipKnown && registered.has(rosterKey(team))) stats.skippedKnown++
    else stats.skippedHistory++
    return true
  }
  const order = (a: { best: Shot }, b: { best: Shot }) => seasonOrder(target, a.best, b.best)
  const verified: Verified[] = []
  const frontier: Verified[] = []
  const screened: Preview[] = []
  const pendingReviews: PendingReview[] = []
  const gates: (ReturnType<typeof gateTeam> & { line: Lineup; skipped: number })[] = []
  const prepared = new WeakMap<Lineup, ReturnType<typeof prepare>>()
  function read(line: Lineup) {
    let entry = prepared.get(line)
    if (!entry) {
      entry = prepare(line, tier, target)
      prepared.set(line, entry)
    }
    return entry
  }
  // 只留三拐一的普通乐观样本与同号真实对照。引导、欠血、额外主属性均不走此表。
  const saved = new WeakMap<Lineup, Map<string, Branch>>()
  function branch({ line, roles, choice }: Candidate) {
    let entries = saved.get(line)
    if (!entries) {
      entries = new Map()
      saved.set(line, entries)
    }
    // 防御换装会重建对象，按完整装配（含保命快照）和增益比较，不能只按角色或定位复用。
    const key = JSON.stringify([
      choice,
      Object.keys(roles)
        .sort()
        .map((k) => [k, roles[k]]),
    ])
    let item = entries.get(key)
    if (!item) {
      item = { line, roles, choice }
      entries.set(key, item)
    }
    return item
  }
  const preview = (line: Lineup): Preview | undefined | null => {
    const { all, fits: outfits, choices } = read(line)
    // 留出一支队的真实复核预算。其他关键分支未试完时，本队不得判负。
    const normal = outfits.length + choices.length - 1
    const remaining = searchLimit - stats.runs - normal - verifyCount
    if (remaining < 0) return
    // 窗口里连续付出额外试算而没有省回成本时，回到普通分支比较。
    if (
      input.gate &&
      method === 'directed' &&
      outfits.length > 1 &&
      remaining > 0 &&
      (stats.gateRuns < 12 || stats.gateSaved > -4)
    ) {
      const gate = gateTeam({ line, tier, target, seed, simulate, remaining, kits: all, choices })
      if (gate.runs < 0 || gate.runs > remaining || !Number.isSafeInteger(gate.runs))
        throw Error('队伍预筛超出预算')
      const skipped = gate.defer ? normal : 0
      gates.push({ line, ...gate, skipped })
      stats.runs += gate.runs
      stats.optimistic += gate.runs
      stats.gateRuns += gate.runs
      stats.gateAudited += Number(gate.audited)
      stats.gateDeferred += Number(gate.defer)
      stats.gateSkipped += skipped
      stats.gateSaved += skipped - gate.runs
      if (gate.defer) {
        // 鞋绳试探没有选出实装方案。保留原队，后续需先补常规初筛。
        pendingReviews.push({ line, roles: all[0], choice: choices[0], reason: 'gate' })
        return null
      }
    }
    const take = (roles: Outfit, choice?: string) => {
      const best = simulate(line, tier, roles, target.id, pilotSample, choice, true)
      stats.runs++
      stats.optimistic++
      if (rescueBudget && line.style === 'rush') branch({ line, roles, choice }).ordinary = best
      return { line, roles, choice, best }
    }
    const primary = outfits.map((o) => take(o, choices[0])).sort(order)[0]
    if (budgetCap(benchGrades[tier]) !== undefined)
      stats.investments += new Set(outfits.map((o) => investmentKey(line, tier, o))).size
    const winner = [primary, ...choices.slice(1).map((c) => take(primary.roles, c))].sort(order)[0]
    const { best } = winner
    const check = screenCandidate(
      target.mode === 'moc'
        ? { optimistic: -(best.bestTurn ?? Infinity), target: -5 }
        : { optimistic: best.score ?? 0, target: target.goal },
    )
    const deferred = check.decision === 'defer' || (target.mode !== 'pf' && best.bestAV === null)
    if (deferred) stats.deferred++
    stats.teams++
    return { ...winner, deferred }
  }
  function evaluate(candidate: Candidate): Verified | undefined {
    const result = verifyPreview(candidate, target, tier, (...args) => {
      const trial = simulate(...args)
      stats.runs++
      stats.real++
      if (stats.firstPass === null && meets(target, trial)) {
        stats.firstPass = stats.runs
        stats.firstPassMs = elapsed()
      }
      return trial
    })
    if (!result) return
    if (rescueBudget && candidate.line.style === 'rush') branch(candidate).control = result.trials
    return { ...result, cost: stats.runs, ms: elapsed() }
  }
  function verify(p: Preview) {
    const result = evaluate(p)
    if (!result) return
    if (p.deferred) stats.audited++
    verified.push(result)
    // 后面每个六人组只需前两支做起点。保留同分先到者，完整榜单在组间搜索结束后再排。
    frontier.push(result)
    frontier.sort(order)
    if (frontier.length > 2) frontier.pop()
  }

  function enumerateReal(line: Lineup) {
    const outfits = teamOutfits(line, benchGrades[tier])
    const choices = seasonChoices(target, line)
    // 小池基准遍历全部合法四人、配装和可选增益，严格使用同号真实样本。
    if (stats.runs + outfits.length * choices.length * verifyCount > budget) {
      stats.pending++
      return
    }
    let winner: Verified | undefined
    for (const roles of outfits)
      for (const choice of choices) {
        const result = evaluate({ line, roles, choice })
        if (result && (!winner || order(result, winner) < 0)) winner = result
      }
    stats.teams++
    if (winner) verified.push(winner)
  }

  const verifyAll = method === 'full' || method === 'enumerate'
  const exhaustive = groups ? undefined : enumerate(pool, required)
  let exhausted = false
  // 在完整初筛或两场真实对照之间让位。来不及复核的已筛候选会带着配装进入 pendingReviews。
  const yielding = () => stats.runs > 0 && input.shouldYield?.()
  while (stats.runs < searchLimit && !yielding()) {
    if (exhaustive) {
      const next = exhaustive.next()
      if (next.done) {
        exhausted = true
        break
      }
      if (!skip(next.value)) enumerateReal(propose(next.value))
      if (stats.pending) break
      continue
    }
    const bestSeeds = frontier.map((x) => x.line.team)
    const batch = groups!.next(bestSeeds)
    if (!batch) {
      break
    }
    stats.groups++
    const fresh: Preview[] = []
    for (const team of batch.teams) {
      if (yielding()) break
      // 已登记和已测队仍可作为下一组六选的起点，过滤发生在真正使用预算之前。
      if (skip(team)) continue
      const probe = preview(byTeam.get(rosterKey(team)) ?? propose(team))
      if (probe === null) continue
      if (!probe) {
        stats.pending++
        break
      }
      if (batch.extra.length === 2 && batch.extra.every((id) => team.includes(id))) stats.doubleSwaps++
      screened.push(probe)
      if (verifyAll) verify(probe)
      else fresh.push(probe)
    }
    if (!verifyAll && fresh.length) {
      // 给冷门双换、单份资源冲突的备选以及暂缓队保留真实复测机会。
      fresh.sort(order)
      const leaders = new Set(fresh.filter((x) => !x.deferred).slice(0, 2))
      const novel = fresh.find((x) => !registered.has(rosterKey(x.line.team)))
      const audit = fresh.filter((x) => x.deferred)
      if (novel) leaders.add(novel)
      const offset = seed + stats.groups
      const scheduled = audit.length ? audit[offset % audit.length] : undefined
      // 原有抽查位若与领跑/新队重合，不额外占用预算。
      const priority =
        scheduled && !leaders.has(scheduled)
          ? recovery?.(
              audit.filter((p) => !leaders.has(p)),
              offset,
            )
          : undefined
      if (scheduled) leaders.add(priority ?? scheduled)
      for (const p of leaders) {
        if (stats.runs + verifyCount > searchLimit || yielding()) break
        if (priority === p && priority !== scheduled) stats.riskReviews++
        verify(p)
      }
    }
    if (stats.pending) break
  }

  // 小池已走完或还剩复查预算时，用剩余样本核对尚未复测的预选。
  const tested = new Set(verified.map((x) => x.line.id))
  if (!verifyAll)
    for (const p of screened.sort(order)) {
      if (stats.runs + verifyCount > searchLimit || yielding()) break
      if (!tested.has(p.line.id)) verify(p)
    }
  verified.sort(order)
  if (reserve && !yielding()) {
    const queues = verified.slice(0, 2).map(({ line, roles, choice }) => {
      const grade = benchGrades[tier]
      const allocation = budgetCap(grade) !== undefined ? investmentKey(line, tier, roles) : undefined
      const original = line.team.map((id) => scoutPlan(id, tier, roles))
      function rating(o: Outfit) {
        // 对领先配装复查鞋、绳和先手时，优先固定已验证的星魂与专光配置。
        let n = allocation !== undefined && investmentKey(line, tier, o) === allocation ? 4 : 0
        for (const [i, id] of line.team.entries()) {
          const next = scoutPlan(id, tier, o)
          const current = original[i]
          if (next.sets[2] !== current.sets[2] && next.sets[2] === '308') n += 4
          if (next.sets[0] !== current.sets[0] && next.sets[0] === '110') n += 3
          if (next.mains[1] !== current.mains[1]) n += 2
          if (next.mains[3] !== current.mains[3]) n += 2
        }
        return n
      }
      return read(line)
        .all.filter((o) => !sameOutfit(line.team, roles, o))
        .map((roles) => ({ line, choice, roles, rating: rating(roles) }))
        .sort((a, b) => b.rating - a.rating)
    })
    // 两队轮流复核，首达标与首次被找回的成本不会因更换优胜配装而增加。
    const limit = Math.min(budget - rescueBudget, stats.runs + reserve)
    for (let j = 0; stats.runs + verifyCount <= limit && queues.some((q) => q.length); ++j) {
      if (yielding()) break
      const i = j % queues.length
      const next = queues[i].shift()
      if (!next) continue
      const result = evaluate(next)
      if (!result) continue
      stats.refinements++
      const previous = verified[i]
      if (order(result, previous) < 0) {
        verified[i] = { ...result, cost: previous.cost, ms: previous.ms }
      }
    }
    verified.sort(order)
  }
  const attempts = rescueBudget
    ? screened.filter((p) => p.line.style === 'rush' && (p.deferred || !p.best.intact)).sort(order)
    : []
  const exact = attempts.filter((p) => byTeam.has(rosterKey(p.line.team)))
  const fresh = attempts.filter((p) => !byTeam.has(rosterKey(p.line.team)))
  const rescuePool = [...new Set([...eligible, ...gates.filter((g) => g.defer).map((g) => g.line)])]
  const extras = rescueBudget ? rosterBranches(rescuePool, target, tier, seed, rescueBudget, read) : []
  // 未获首选的配装也可能在补测队列里。共享同一分支，领先队后续换装不会覆盖旧对照。
  const queue = new Set([...exact, ...fresh, ...extras].map(branch))
  const result = checkSurvival(
    [...queue],
    {
      target,
      tier,
      top,
      budget: yielding() ? 0 : rescueBudget,
      shouldYield: input.shouldYield,
      pilot: pilotSample,
      real: realSample,
      testedSwap: (candidate) => branch(candidate).control,
    },
    simulate,
  )
  stats.runs += result.stats.runs
  stats.real += result.stats.real
  stats.optimistic += result.stats.optimistic
  stats.pending += result.stats.pending
  for (const recovered of result.survival) {
    const { line, roles, trials } = recovered
    const single = resources(line, roles, tier)
    if (!single) continue
    const v = {
      ...recovered,
      clear: trials.filter((t) => t.bestAV !== null).length,
      samples: trials.length,
      single,
      cost: stats.runs,
      ms: elapsed(),
    }
    const idx = verified.findIndex((x) => x.line.id === line.id)
    if (idx < 0) verified.push(v)
    else if (order(v, verified[idx]) < 0) verified[idx] = v
    if (stats.firstPass === null) {
      stats.firstPass = stats.runs
      stats.firstPassMs = elapsed()
    }
  }
  verified.sort(order)
  const novel = verified.filter((v) => v.qualified && !registered.has(rosterKey(v.line.team)))
  const picks = selectNominees(novel, top)
  // 计入组内抽查、尾部补测和生存复测。已按真实规则跑过的队伍即使未达标也不再入队。
  const completed = new Set(verified.map((v) => rosterKey(v.line.team)))
  for (const { line, roles, choice, deferred } of screened)
    pendingReviews.push({ line, roles, choice, reason: deferred ? 'deferred' : 'budget' })
  stats.ms = elapsed()
  return {
    version,
    node: target.id,
    tier,
    method,
    pool,
    stats,
    exhausted,
    screened: screened.map((x) => x.line.team),
    pendingReviews: pendingReviews.filter((p) => !completed.has(rosterKey(p.line.team))),
    best: verified[0],
    candidates: picks.map((x) => x.line),
    gates,
    survival: result.survival,
    cases: result.cases,
    rescueStats: result.stats,
    verified,
  }
}
