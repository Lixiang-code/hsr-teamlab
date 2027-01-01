import { revisedTraceRules } from './traceRevision'
import { autoVersion } from './auto'
import { kingStage } from './challengeKing'
import { affectedByElationUpdate, billing, usesHitUpdate } from './elation'
import { buildKey, ideas, importedBuild, mainChoices, type Build } from './challengeSearch'
import { jointProbe, nextFocus, type Focus } from './limitFocus'
import { querySchema, resolve, version, type Config } from './model'
import { entryOptions, plannedEntry, setEntry } from './opening'
import { compareRecord, outfitConfigs, outfitRule, type OutfitStats } from './outfitStudy'
import { createRelicSession } from './relicFarm'
import { optimize, run, trainingPlan } from './rotation'
import { tacticMatches, tacticStage, type Tactic } from './tactic'
import type { TacticTrace } from './tacticBattle'

export const limitRevision = [version, autoVersion, 1].join('/')
// 按机制区分旧档。王棋改动不影响其他关卡的续跑。
function rulesFor(input: Config) {
  const pearl =
    !input.encounter?.rules?.pearlLowReduction &&
    input.team.some((m) => m.id === '1503' && (m.eidolon ?? 0) >= 5)
  const ids = input.team.map((m) => m.id)
  const changed = usesHitUpdate(ids, input.encounter?.rules?.oceanPerHit)
  const suffix =
    (pearl ? '/pearl-talent-12' : '') +
    (changed ? '/hit-2' : '') +
    (revisedTraceRules(
      ids,
      tacticStage(input),
      input.team.map((m) => m.cone),
      input.encounter,
    )
      ? '/traces-1'
      : '')
  if (kingStage(tacticStage(input))) return limitRevision + '/king-9' + suffix
  if (input.team.some((m) => billing[m.id] != null)) return limitRevision + '/elation-5' + suffix
  const elation = affectedByElationUpdate(ids, input.encounter?.challenge)
  const doubleJester = input.team.filter((m) => m.set1 === '133' && m.set2 === '133').length > 1
  return limitRevision + (elation || doubleJester ? '/elation-3' : '') + suffix
}
type ShotResult = OutfitStats['best']
type Rule = OutfitStats['rule']
export type LimitRoute = Build & {
  id: number
  best: ShotResult
  seed: number
  checks: (number | null)[]
}
export type LimitState = {
  revision: string
  input: Config
  rule: Rule
  goal?: number
  elapsed: number
  improvedAt: number
  direction: string
  rounds: number
  tests: number
  plans: number
  routes: LimitRoute[]
  focus?: Focus
}

export function startLimit(input: Config, goal?: number): LimitState {
  const { config } = querySchema.parse({ config: { ...input, samples: 1 } })
  if (
    goal != null &&
    (!Number.isFinite(goal) || goal < 0 || (config.encounter?.moc && !Number.isInteger(goal)))
  )
    throw Error('请检查目标值，混沌轮数填写非负整数。')
  return {
    revision: rulesFor(config),
    input: config,
    rule: outfitRule(config),
    goal,
    elapsed: 0,
    improvedAt: 0,
    direction: '原配开场',
    rounds: 0,
    tests: 0,
    plans: 0,
    routes: [],
  }
}

function value(s: LimitState, r: ShotResult) {
  if (s.rule === 'points') return r.score
  if (s.rule === 'damage') return r.damage300
  return r.clear == null ? null : (r.spentCycles ?? r.clear)
}
export function threshold(s: LimitState) {
  if (s.goal != null) return s.goal
  const best = s.routes[0] && value(s, s.routes[0].best)
  if (best == null) return null
  if (s.rule !== 'clear') return Math.min(best, Math.ceil(best * 0.99))
  return s.input.encounter?.moc ? best : Math.ceil(best * 1.05 * 10) / 10
}
export function chances(s: LimitState, route: LimitRoute, target = threshold(s)) {
  const hit = (v: number | null) =>
    v != null && (target == null || (s.rule === 'clear' ? v <= target : v >= target))
  const n = route.checks.length,
    hits = route.checks.filter(hit).length
  // 小样本的偶然全中不能立即挤掉反复验证过的路线。只用于排序，界面显示原始次数。
  const z = 1.96,
    p = n ? hits / n : 0
  const lower = n
    ? (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n)
    : 0
  const peak = value(s, s.routes[0].best)
  const repeats = route.checks.filter(
    (x) => x != null && peak != null && (s.rule === 'clear' ? x <= peak : x >= peak),
  ).length
  return { n, hits, lower, repeats, reached: hit(value(s, route.best)) }
}
export function repeatable(s: LimitState, exclude?: LimitRoute, target = threshold(s)) {
  const ranked = s.routes
    .map((r) => ({ r, ...chances(s, r, target) }))
    .filter((x) => x.hits && x.r !== exclude)
  return ranked.sort((a, b) => b.lower - a.lower)[0]?.r
}

export function limitRecord(c: Config, shot: ReturnType<typeof run>): ShotResult {
  const f = shot.combat
  return {
    score: f?.stageScore ?? null,
    clear: f?.clearAV ?? null,
    spentCycles: c.encounter?.moc ? f?.spentCycles : undefined,
    remainingHP: f?.remainingHP,
    damage300: shot.damage300,
  }
}
export function verifyLimit(route: LimitRoute, shot: ReturnType<typeof run>) {
  const a = route.best,
    b = limitRecord(route.config, shot)
  if (
    a.score !== b.score ||
    a.clear !== b.clear ||
    a.spentCycles !== b.spentCycles ||
    Math.abs(a.damage300 - b.damage300) > 1e-5
  )
    throw Error('这场成绩与当前规则不一致，请重新开始凹分。')
}

// 相同轮次用同一随机流比较。奇数序列专供复测，不拿初筛时打出的高分算达标率。
function seedFor(c: Config, index: number, check = false) {
  return (c.seed + Math.imul(2 * index + Number(check), 0x85ebca6b)) >>> 0
}
function pick<T>(rows: T[], i: number): T | undefined {
  return rows[i % rows.length]
}
const retained = 10
const windowSize = 256

// 星神开大才会升格。真珠底本可先用首大为真珠补能，再把下一次留给升格。
// 按实际站位生成候选，不限定关卡、配速、随机数或抓人对象。
export function ascensionTactic(c: Config, variant = 0): Tactic | undefined {
  const stage = tacticStage(c)
  const team = c.team.map((m) => m.id)
  const god = team.indexOf('1511')
  const fox = team.indexOf('1505')
  const trail = team.indexOf('8009')
  const pearl = team.indexOf('1503')
  if (!stage || god < 0 || (fox < 0 && trail < 0)) return
  const skills = c.encounter?.techniques
  const opener = c.encounter?.initiator ?? (skills?.includes('1505') ? '1505' : undefined)
  const firstUlt =
    fox >= 0 && pearl >= 0 && opener === '1505' && skills?.includes('1503')
      ? { slot: fox, turnOf: pearl }
      : undefined
  const hold = []
  if (fox >= 0) hold.push({ slot: fox, cast: firstUlt ? 2 : 1 })
  if (trail >= 0) hold.push({ slot: trail, cast: 1 })
  return {
    v: 1,
    stage,
    team,
    choice: c.encounter?.challengeChoice,
    window: 'afterUlt',
    at: god + 1,
    firstUlt,
    // 额外回合用点顺序与升格后的两次留大独立试探，另留一组只等升格。
    relay:
      firstUlt && trail >= 0 && variant < 8
        ? {
            trailSkillFirst: !(variant & 1),
            waitForSkill: !(variant & 2),
            saveNext: !(variant & 4),
          }
        : undefined,
    hold,
    aim: 'auto',
  }
}

// 标准复核只试少量高优先级窗口。持续搜索还轮流检查已真实开出的大招，
// 将选敌与延后到队友行动、转场或击破交叉，条件不满足时仍有正常的等待上限。
function timing(parent: Build, trace: TacticTrace, round: number): Build | undefined {
  const c = parent.config,
    stage = tacticStage(c)
  if (!stage || !trace.ults.length) return
  const cast = trace.ults[round % trace.ults.length]
  if (cast.cast > 64) return
  const windows: [Tactic['window'], number][] = [['ready', 1]]
  if (cast.near >= 0) windows.push(['acted', cast.near + 1])
  if (cast.wave < trace.waves) windows.push(['wave', cast.wave + 1])
  if (cast.phase < trace.phases) windows.push(['phase', cast.phase + 1])
  if (!cast.broken && trace.firstBreak < Infinity) windows.push(['break', 1])
  for (let i = 0; i < c.team.length; i++)
    if (i !== cast.slot && i !== cast.near) windows.push(['acted', i + 1])
  const index = Math.floor(round / trace.ults.length)
  const [window, at] = windows[index % windows.length]
  const aim = trace.multi
    ? (['auto', 'center', 'finish', 'focus'] as const)[Math.floor(index / windows.length) % 4]
    : 'auto'
  const tactic: Tactic = {
    v: 1,
    stage,
    team: c.team.map((m) => m.id),
    choice: c.encounter?.challengeChoice,
    window,
    at,
    hold: [{ slot: cast.slot, cast: cast.cast }],
    aim,
  }
  if (tacticMatches(tactic, c)) return { config: { ...c, tactic }, policy: parent.policy }
}

// 同一角色换不同主属性时复用副词条分布。只缓存精确的遗器期望，不缓存战斗。
// 改方案时重新装到该角色身上，星魂、当前光锥及其他队员仍按本轮配置计算。
export function limitRelics(solve = createRelicSession()): typeof solve {
  const results = new Map<string, ReturnType<typeof solve>>()
  return (mains, weights, budget) => {
    const key = JSON.stringify([mains, weights, budget])
    const saved = results.get(key)
    if (saved) return saved
    const result = solve(mains, weights, budget)
    if (results.size >= 64) results.delete(results.keys().next().value!)
    results.set(key, result)
    return result
  }
}

// 每轮只保留有限个可继续展开的父方案和复测窗口，次数与耗时不参与终止判断。
export function limitRunner(s: LimitState) {
  if (s.revision !== rulesFor(s.input)) throw Error('战斗规则已更新，请重新开始凹分。')
  const origin = s.input
  const config = plannedEntry({ ...origin, strategy: 'auto', tactic: undefined })
  const base: Build = { config, policy: optimize(config, config.team.map(resolve)) }
  const entries = entryOptions(config)
  // 玩家当前由其他人开怪或少开了秘技，也保留一次绯英拿底本的合法开局。
  const foxEntry = entries.find(
    (e) => e.initiator === '1505' && e.techniques.includes('1503') && e.techniques.length === 4,
  )

  const king = kingStage(tacticStage(config))
  const solveRelics = limitRelics()
  // 同套实装换开怪、手法或种子时沿用解析后的战前属性。换装必然产生新队员数组。
  const panels = new WeakMap<Config['team'], ReturnType<typeof resolve>[]>()
  function units(c: Config) {
    const held = panels.get(c.team)
    if (held) return held
    const team = c.team.map(resolve)
    panels.set(c.team, team)
    return team
  }
  const rank = (a: LimitRoute, b: LimitRoute) =>
    compareRecord(b.best, a.best, s.rule).delta || a.id - b.id
  // 只比较同一轮、同种子的本次表现，避免用旧的幸运峰值挑选交叉候选。
  const samples = new Map<LimitRoute, ShotResult>()
  // 只有成绩与复测窗口会变。索引只保留活跃路线，避免每场反复序列化整队遗器。
  const active = new Map(s.routes.map((r) => [buildKey(r), r]))
  function remember(b: Build, seed: number, shot: ReturnType<typeof run>, check?: LimitRoute) {
    const best = limitRecord(b.config, shot)
    const key = check ? '' : buildKey(b)
    let r = check ?? active.get(key)
    s.tests++

    if (!r) {
      r = { config: b.config, policy: b.policy, id: ++s.plans, seed, best, checks: [] }
      s.routes.push(r)
      active.set(key, r)
    } else if (compareRecord(best, r.best, s.rule).delta > 0) {
      r.seed = seed
      r.best = best
    }
    if (check) {
      r.checks.push(value(s, best))
      if (r.checks.length > windowSize) r.checks.shift()
    }
    samples.set(r, best)
    s.routes.sort(rank)
    return r
  }
  function play(b: Build, seed: number, check?: LimitRoute) {
    const c = { ...b.config, seed }
    return remember(b, seed, run(c, units(c), b.policy, 0), check)
  }
  function step() {
    const started = performance.now()
    samples.clear()
    const prior = s.routes[0]
    const previous = prior?.best
    const target = threshold(s)
    const wasAtGoal = s.goal != null && prior && chances(s, prior).reached
    const round = s.rounds
    const seed = seedFor(config, round)
    // 回访原配、最高分、复测领先和新分支。即使原配领先也不会停止试探。
    const stable = repeatable(s)
    // 每四轮固定留一轮给其他路线，原配和全部合法开局的遍历也始终保留。
    const focus = round % 4 === 3 ? undefined : s.focus
    const from = s.routes.find((r) => r.id === focus?.from)
    const to = s.routes.find((r) => r.id === focus?.to)
    const parent =
      [
        base,
        prior,
        focus?.reversal ? from : (stable ?? to ?? prior),
        pick(s.routes, Math.floor(round / 4)),
      ][round % 4] ?? base
    const trace = ideas({ config: { ...parent.config, seed }, policy: parent.policy }, 8, () => {}, 0)
    const recent = [remember(parent, seed, trace.opening)]
    const seen = new Set([buildKey(parent)])
    function test(b: Build | undefined) {
      if (!b || seen.has(buildKey(b))) return
      seen.add(buildKey(b))
      recent.push(play({ config: { ...b.config, seed: origin.seed }, policy: b.policy }, seed))
    }
    if (round === 0) test(importedBuild(base, origin))
    if (round % 8 === 0) {
      const source = round % 16 === 0 ? base : (prior ?? base)
      const c = source.config
      const entry =
        foxEntry &&
        round % 16 === 0 &&
        c.team.some((m) => m.id === '8009') &&
        (c.encounter?.initiator !== '1505' || c.encounter?.techniques?.length !== 4)
          ? setEntry(c, foxEntry)
          : c
      const tactic = ascensionTactic(entry, Math.floor(round / 8) % 9)
      if (tactic) test({ ...source, config: { ...entry, tactic } })
    }
    // 轮盘的决策是打到第几枪。每轮只多试一个手法，仍与普通路线共用种子，
    // 炸膛与受击对象由实战决定。绯英队交替尝试换底本控伤和普通收尾。
    if (king) {
      const linked = round % 2 === 0 && foxEntry
      const source = linked ? base : parent
      const c = linked ? setEntry(source.config, linked) : source.config
      // 同一停枪方案也要覆盖首个额外回合普攻、自然回合战技的分支。
      const trailVariant = (Math.floor(round / 8) + Math.floor(round / 2) + 1) % 2
      const t = (linked && ascensionTactic(c, trailVariant)) || c.tactic
      const tactic: Tactic = t
        ? { ...t }
        : {
            v: 1,
            stage: king.id,
            choice: c.encounter?.challengeChoice,
            team: c.team.map((m) => m.id),
            aim: 'auto',
            window: 'none',
            at: 1,
            hold: [],
          }
      tactic.firstShots = pick([4, 3, 4, 5, 4, 4, 3, 5], round)
      if (tactic.relay && linked) {
        // 同一开局与停枪选择轮流尝试回合开始开大、自然出手之后开大。
        const afterAction = (Math.floor(round / 16) + round / 2) % 2 === 0
        const controlFeast = round % 8 !== 4
        const finishOnTrail = afterAction && controlFeast && Math.floor(round / 32) % 2 === 0
        const thirdRelay = finishOnTrail && Math.floor(round / 64) % 2 === 0
        tactic.relay = { ...tactic.relay, afterAction, controlFeast, finishOnTrail, thirdRelay }
      }
      test({ ...source, config: { ...c, tactic } })
    }
    // 原配按序覆盖全部合法开局，其他方案还会与开怪、手法、换装交叉。
    for (let k = 0; k < 2; k++) {
      const entry = pick(entries, round * 2 + k)
      if (entry) {
        const from = Math.floor((round * 2) / Math.max(1, entries.length)) % 2 === 0 ? base : parent
        test({ ...from, config: setEntry(from.config, entry) })
      }
    }
    test(pick(trace.orders, round))
    test(pick(trace.tactics, round))
    if (!focus) test(timing(parent, trace.actions, round))
    const smart: Config = { ...parent.config, strategy: 'smart' }
    const plan = trainingPlan(smart, units(smart))
    const policy = pick(
      plan.options.filter((p) => !p.autoBase),
      round,
    )
    if (policy) test({ config: smart, policy: { ...policy, count: plan.count, autoBase: false } })
    if (round % 3 !== 1) {
      const fitted = pick(outfitConfigs(parent.config, []).slice(1), Math.floor(round / 2))
      if (fitted) test({ ...parent, config: fitted })
    } else {
      const next = mainChoices(parent, Math.floor(round / 3) % 16, solveRelics).next().value
      if (next) test(next)
    }
    // 有竞争时把一次额外的施放窗口试探让给缺失的交叉组合，其他方向照常搜索。
    let joint: Build | undefined
    if (from && to) {
      const ranked = recent
        .slice()
        .sort((a, b) => compareRecord(samples.get(b)!, samples.get(a)!, s.rule).delta)
      joint = jointProbe(to, from, ranked, new Set(active.keys()), round)
    }
    // 如果本轮各分支都只改了同一项，继续围绕上升中的路线尝试相邻配速断点。
    const extraOrder =
      focus && !joint && trace.orders.length > 1 ? pick(trace.orders, round + 1) : undefined
    if (focus) test(joint ?? extraOrder ?? timing(parent, trace.actions, round))
    // 保留独立的挑战席。低命中率绝不影响最高分记录，落选开局仍能在下一轮遍历时重试。
    const candidate = pick(recent, round)
    // 复核使用独立随机流。同轮每条路线只测一次，给发生反超的两条路线同号复测。
    // 平稳时释放重复复测的名额给下一轮新种子，反超时补测两名竞争者。
    const leaders = new Set([s.routes[0], stable, to, from, candidate, s.routes[1]])
    const checkSeed = seedFor(config, round, true)
    let checked = 0
    for (const r of leaders) {
      if (!r) continue
      play(r, checkSeed, r)
      if (++checked >= 5) break
    }
    const reliable = repeatable(s)
    const best = s.routes[0]
    // 默认达标线会跟着纪录移动。用旧线重排同一批样本，过滤纯门槛变化和同分换序。
    const fixed = target === threshold(s) ? reliable : repeatable(s, undefined, target)
    const swap =
      stable &&
      fixed &&
      stable !== fixed &&
      chances(s, fixed, target).lower > chances(s, stable, target).lower
    const gained = previous && value(s, previous) !== value(s, best.best)
    const hit = s.goal != null && !wasAtGoal && chances(s, best).reached
    s.focus = nextFocus(
      s.focus,
      prior && (hit || (gained && best !== prior))
        ? { from: prior.id, to: best.id, kind: hit ? 'target' : 'record' }
        : swap
          ? { from: stable.id, to: fixed.id, kind: 'repeat' }
          : gained
            ? { from: best.id, to: best.id, kind: 'gain' }
            : undefined,
      s.routes,
    )
    const keep = new Set([
      s.routes[0],
      reliable,
      stable,
      candidate,
      s.routes.find((r) => r.id === 1),
      s.routes.find((r) => r.id === s.focus?.from),
      s.routes.find((r) => r.id === s.focus?.to),
      ...recent.slice(-2),
    ])
    for (const r of s.routes) if (keep.size < retained) keep.add(r)
    s.routes = s.routes.filter((r) => keep.has(r))
    for (const [key, r] of active) if (!keep.has(r)) active.delete(key)
    s.rounds++
    s.elapsed += performance.now() - started
    if (s.routes[0].best !== previous) s.improvedAt = s.elapsed
    s.direction = joint
      ? focus?.reversal
        ? '反复换位 · 联合复核'
        : '交叉验证开局、配装与手法'
      : extraOrder
        ? '复核相邻配速断点'
        : from && to && from !== to
          ? '同号复核竞争路线'
          : ['原配与秘技', '高分路线排轴', '复测与手法', '交叉换装'][round % 4]
  }
  return step
}
