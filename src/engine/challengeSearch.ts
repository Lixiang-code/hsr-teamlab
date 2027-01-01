import { analyzeSummary, type BrowserAnalysis } from './analysis'
import { BudgetTooShort } from './budget'
import { computeTrial, type Dispatch } from './clientTrials'
import { configSchema, resolve, type Config } from './model'
import { entryOptions, setEntry } from './opening'
import { orderPoints } from './orderPoints'
import { proposeOrders } from './orderStudy'
import { OrderTrace } from './orderTrace'
import {
  addSamples,
  outfitConfigs,
  outfitDifference,
  outfitRule,
  outfitStats,
  protectedGear,
  type OutfitStats,
} from './outfitStudy'
import { createRelicSession } from './relicFarm'
import { planFor } from './relicPlans'
import { budgetOf, hasRelicPreset, relicKit, type Mains } from './relics'
import { gearCritCap } from './relicTypes'
import { optimize, run, trainingPlan } from './rotation'
import { unpack, width, type ChosenPolicy } from './samples'
import { maxSurvivalHP, survivalGear } from './survivalGear'
import { tacticStage, tacticMatches } from './tactic'
import { TacticTrace } from './tacticBattle'
import { proposeTactics } from './tacticCandidates'

export const challengeSeconds = [1, 2, 3, 5, 8, 15, 30, 60]
export type ChallengePhase = '原配测试' | '配装与排轴' | '手法搜索' | '复测'
export type ChallengeProgress = {
  phase: ChallengePhase
  trials: number
  plans: number
  best?: OutfitStats
}
export type ChallengeResult = {
  config: Config
  analysis: BrowserAnalysis
  original: OutfitStats
  winner: OutfitStats
  improved: boolean
  stopped: boolean
  seconds: number
  trials: number
  plans: number
}
type Clock = {
  started: number
  dispatch?: Dispatch
  parallel?: number
  stop?: () => boolean
  progress?: (info: ChallengeProgress) => void
}
export type Build = { config: Config; policy: ChosenPolicy }
type Probe = Build & { stats: OutfitStats }
type Finalist = Build & { stats: OutfitStats; blocks: Float64Array[] }

// 初筛与战报使用不同的样本区间。每个选项沿用原队员的星魂、光锥和培养预算。
const trainingStart = 20000
export function ideas(parent: Build, limit: number, guard: () => void, sample = trainingStart) {
  const { config, policy } = parent
  const team = config.team.map(resolve)
  const order = new OrderTrace(),
    actions = new TacticTrace()
  const opening = run(
    config,
    team,
    policy,
    sample,
    false,
    false,
    undefined,
    guard,
    undefined,
    order,
    actions,
  )
  const points = orderPoints(
    order.steps,
    team.map((u) => u.c.name),
    { scope: 'all' },
  )
  const orders = proposeOrders(config, points, limit).map((x) => ({ ...parent, config: x.config }))
  const tactics: Build[] = tacticStage(config)
    ? proposeTactics(config, team, actions, policy.carry)
        .filter((t) => tacticMatches(t, config))
        .map((tactic) => ({ ...parent, config: { ...config, tactic } }))
    : []
  return { opening, orders, tactics, actions }
}

// 榜单通过手法携带开怪方案。进入搜索时展开到关卡，以免覆盖后续尝试的新开局。
export function importedBuild(base: Build, input: Config): Build | undefined {
  if (!input.tactic || !tacticMatches(input.tactic, input)) return
  const { opening, ...tactic } = input.tactic
  const c = opening ? setEntry(base.config, opening) : base.config
  return {
    config: {
      ...c,
      tactic: tactic.hold.length || tactic.aim !== 'auto' || tactic.firstShots ? tactic : undefined,
    },
    policy: base.policy,
  }
}

export function buildKey({ config, policy }: Build) {
  return JSON.stringify([
    config.team,
    config.tactic,
    config.strategy,
    policy,
    config.encounter?.initiator,
    config.encounter?.techniques,
  ])
}
function collect(s: OutfitStats, c: Config, rows: Float64Array) {
  const count = rows.length / width(c)
  for (let i = 0; i < count; i++) {
    const r = unpack(c, rows, i),
      f = r.combat
    addSamples(s, [
      {
        clear: f?.clearAV ?? null,
        spentCycles: c.encounter?.moc ? f?.spentCycles : undefined,
        damage300: r.damage300,
        remainingHP: f?.remainingHP,
        score: f?.stageScore ?? null,
        alive: Number(f?.alive ?? true),
      },
    ])
  }
}
// 实际替换一件主属性，按原档重新求整套副词条，不能直接在面板叠加速度或充能。
export function* mainChoices(base: Build, only?: number, solve = createRelicSession()) {
  let cursor = 0
  const { config, policy } = base
  const slots = config.team
    .map((_, i) => i)
    .sort((a, b) => Number(b === policy.carry) - Number(a === policy.carry))
  for (const i of slots) {
    const member = config.team[i],
      fit = member.relicFit
    if (!fit || protectedGear(member)) continue
    const { weights } = planFor(member.id, member.relicRole, fit.grade)
    const core = (['atkPct', 'hpPct', 'defPct'] as const)
      .slice()
      .sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0))[0]
    const alternatives: [number, Mains[number]][] = [
      [1, fit.mains[1] === 'spd' ? core : 'spd'],
      [3, fit.mains[3] === 'err' ? core : 'err'],
    ]
    if (fit.mains[0] === 'crit' || fit.mains[0] === 'cd')
      alternatives.push([0, fit.mains[0] === 'crit' ? 'cd' : 'crit'])
    if (fit.mains[2] === 'bonus' || ((weights.crit ?? 0) > 0 && fit.mains[2] === core))
      alternatives.push([2, fit.mains[2] === 'bonus' ? core : 'bonus'])
    for (const [slot, main] of alternatives) {
      if (only !== undefined && cursor++ !== only) continue
      const mains: Mains = [...fit.mains]
      mains[slot] = main
      const budget = budgetOf(fit.grade)
      const packed =
        budget && !hasRelicPreset(member, fit.grade, mains) ? solve(mains, weights, budget) : undefined
      const next = relicKit(member, fit.grade, mains, undefined, packed).member
      if (resolve(next).crit <= gearCritCap + 1e-8) {
        const team = config.team.slice()
        team[i] = next
        yield { config: { ...config, team }, policy }
      } else yield undefined
    }
  }
}

function interleave(groups: Build[][]) {
  return Array.from({ length: Math.max(0, ...groups.map((g) => g.length)) }, (_, i) =>
    groups.flatMap((g) => (g[i] ? [g[i]] : [])),
  ).flat()
}

export async function searchChallenge(
  input: Config,
  seconds: number,
  clock: Clock,
): Promise<ChallengeResult> {
  if (!challengeSeconds.includes(seconds)) throw Error('请选择有效的挑战预算。')
  const start = clock.started,
    end = start + seconds * 1000
  const now = () => performance.now()
  const remaining = () => end - now()
  const stop = () => !!clock.stop?.()
  const cfg: Config = { ...input, strategy: 'auto', tactic: undefined }
  const rule = outfitRule(cfg),
    goal = rule === 'damage' ? 'damage300' : 'best'
  const compare = (a: OutfitStats, b: OutfitStats) => outfitDifference(a, b, goal).delta
  const auto = optimize(cfg, cfg.team.map(resolve))
  const base = { config: cfg, policy: auto }
  const dispatch = clock.dispatch ?? (async (t) => computeTrial(t))
  const lanes = clock.parallel ?? 1
  let trials = 0,
    plans = 1,
    lastYield = now()
  const update = (phase: ChallengePhase, best?: OutfitStats) =>
    clock.progress?.({ phase, trials, plans, best })
  async function yieldControl() {
    if (now() - lastYield < 35) return
    await new Promise<void>((resume) => setTimeout(resume, 0))
    lastYield = now()
  }
  async function block(b: Build, offset: number, n: number, until: number) {
    const values = await dispatch({
      config: b.config,
      policy: b.policy,
      kind: 'samples',
      start: offset,
      count: n,
      format: 'battle',
      until: until + performance.timeOrigin,
    })
    if (typeof values === 'number') throw Error('样本格式异常')
    trials += n
    return values
  }
  const finalist = (b: Build): Finalist => ({ ...b, stats: outfitStats([], rule), blocks: [] })
  const original = finalist(base)
  update('原配测试')
  // 首两场留给最终的同号复测，绝不据此生成候选。冷启动也优先交付原配。
  const seed = await block(base, 0, 2, Math.max(end, now() + 500))
  collect(original.stats, cfg, seed)
  original.blocks.push(seed)
  update('原配测试', original.stats)
  const shortlist: Probe[] = []
  const seen = new Set([buildKey(base)])
  const searchEnd = now() + Math.max(0, remaining()) * 0.52
  const pilot = seconds >= 15 ? 5 : seconds >= 5 ? 3 : 2
  const guard = () => {
    if (now() >= searchEnd || stop()) throw new BudgetTooShort()
  }
  async function screen(queue: Build[], phase: ChallengePhase, until = searchEnd) {
    for (let i = 0; i < queue.length;) {
      await yieldControl()
      guard()
      if (now() >= until) return
      const batch: Build[] = []
      while (i < queue.length && batch.length < lanes) {
        const option = queue[i++]
        const k = buildKey(option)
        if (seen.has(k)) continue
        seen.add(k)
        batch.push(option)
      }
      const probes = await Promise.all(
        batch.map(async (b) => {
          try {
            const stats = outfitStats([], rule)
            collect(stats, b.config, await block(b, trainingStart, pilot, searchEnd))
            return { ...b, stats }
          } catch (e) {
            if (e instanceof BudgetTooShort) return
            throw e
          }
        }),
      )
      for (const p of probes)
        if (p) {
          shortlist.push(p)
          plans++
        }
      shortlist.sort((a, b) => compare(b.stats, a.stats))
      shortlist.length = Math.min(shortlist.length, 5)
      update(phase, shortlist[0]?.stats)
    }
  }
  try {
    await yieldControl()
    guard()
    const cap = seconds <= 2 ? 4 : seconds < 15 ? 10 : 18
    const { opening, orders, tactics } = ideas(base, cap, guard)
    trials++
    const gear = outfitConfigs(cfg, [])
      .slice(1, cap + 1)
      .map((config) => ({ config, policy: auto }))
    const survival: Build[] = []
    if (opening.combat && !opening.combat.alive && remaining() > 2600) {
      const slot = auto.carry
      const gap = maxSurvivalHP(cfg, slot, 1)
      if (gap > 0)
        for (const x of survivalGear(cfg, slot, gap)) survival.push({ config: x.config, policy: auto })
    }
    const imported = importedBuild(base, input)
    if (imported) tactics.unshift(imported)
    const smart: Config = { ...cfg, strategy: 'smart' }
    const plan = trainingPlan(smart, smart.team.map(resolve))
    const policies = plan.options
      .filter((p) => !p.autoBase)
      .slice(0, cap)
      .map((p) => ({ config: smart, policy: { ...p, count: plan.count, autoBase: false } }))
    const entries = entryOptions(cfg)
      .slice(0, cap)
      .map((entry) => ({ config: setEntry(cfg, entry), policy: auto }))
    const span = searchEnd - now()
    await screen(interleave([entries, orders, gear, survival]), '配装与排轴', searchEnd - span * 0.62)
    // 短预算先保证排轴、预设换装和手法。额外求解留足复测时间，并在每件之间接受提前结算。
    const mainEnd = searchEnd - span * 0.43
    const choices = mainChoices(base)
    while (mainEnd - now() > 350 && seconds >= 5) {
      await yieldControl()
      guard()
      const next = choices.next()
      if (next.done) break
      if (next.value) await screen([next.value], '配装与排轴')
    }
    const fitted = shortlist.slice(0, 2)
    await screen(interleave([tactics, policies]), '手法搜索', searchEnd - span * 0.3)
    // 换装后行动机会也可能改变，沿领先分支再提取一轮断点和施放时机。
    for (const top of fitted) {
      guard()
      const extra = ideas(top, 4, guard)
      trials++
      const cross = shortlist
        .filter((p) => p.config.tactic || p.config.strategy === 'smart')
        .map((p) => ({
          config: { ...p.config, team: top.config.team, encounter: top.config.encounter },
          policy: p.policy,
        }))
      await screen(interleave([extra.tactics, extra.orders, cross]), '手法搜索')
    }
  } catch (e) {
    if (!(e instanceof BudgetTooShort)) throw e
  }
  const final = [original]
  let best = original
  const choose = () => final.reduce((a, b) => (compare(b.stats, a.stats) > 1e-7 ? b : a))
  update('复测', original.stats)
  // 只有完整配平的样本块能进入统计。提前结算或预算用尽时丢弃半轮。
  const finishAt = end - Math.min(110, seconds * 20)
  try {
    for (const b of shortlist.slice(0, seconds < 3 ? 1 : 3)) {
      await yieldControl()
      if (stop() || now() >= finishAt) break
      const f = finalist(b)
      const rows = await block(b, 0, 2, finishAt)
      collect(f.stats, b.config, rows)
      f.blocks.push(rows)
      final.push(f)
    }
    let n = 2
    while (original.stats.n < 10000 && !stop() && now() < finishAt) {
      await yieldControl()
      if (stop()) break
      const offset = original.stats.n
      const count = Math.min(n, 10000 - offset)
      const then = now()
      // 等各线程结束当前轮，再复用线程池。慢线程超时不能影响下一次挑战。
      const settled = await Promise.allSettled(final.map((f) => block(f, offset, count, finishAt)))
      const blocks = settled.map((item) => {
        if (item.status === 'rejected') throw item.reason
        return item.value
      })
      for (const [i, f] of final.entries()) {
        collect(f.stats, f.config, blocks[i])
        f.blocks.push(blocks[i])
      }
      best = choose()
      update('复测', best.stats)
      // 限制单次派发的工作量，使停止请求能在下一个块边界生效。
      n = Math.max(1, Math.min(32, count * 2, Math.floor((count * 95) / Math.max(1, now() - then))))
    }
  } catch (e) {
    if (!(e instanceof BudgetTooShort)) throw e
  }
  best = choose()
  const samples = best.stats.n
  const pack = (f: Finalist) => {
    const rows = new Float64Array(width(f.config) * samples)
    let offset = 0
    for (const a of f.blocks) {
      rows.set(a, offset)
      offset += a.length
    }
    return { rows, policy: f.policy }
  }
  const config = configSchema.parse({ ...best.config, samples })
  const improved = best !== original
  const analysis = analyzeSummary(
    improved ? { config, baseline: cfg } : { config },
    improved ? [pack(best), pack(original)] : [pack(best)],
  )
  return {
    config,
    analysis,
    original: original.stats,
    winner: best.stats,
    improved,
    stopped: stop(),
    seconds,
    trials,
    plans,
  }
}
