import {
  balancedTrials,
  BudgetTooShort,
  deadline,
  softTargets,
  validBudget,
  type RunBudget,
} from './budget'
import { configSchema, resolve, type Config } from './model'
import { EPS } from './math'
import { getStage } from './stages'
import { run, optimize } from './rotation'
import { orderGear, quantizedOrderDelta } from './orderGear'
import { orderPoints, pickTimes, type OrderPair, type OrderTime } from './orderPoints'
import { OrderTrace } from './orderTrace'
import { optimisticConfig } from './optimistic'
import { studyBlock, type StudyClock, type StudySample } from './studyBudget'
import type { OrderReport, OrderScore, OrderRequest, OrderOption } from './orderTypes'

type Metric = OrderReport['metric']
type Sample = Pick<
  StudySample,
  'damage300' | 'remainingHP' | 'clear' | 'spentCycles' | 'score' | 'order'
>
type Gear = NonNullable<ReturnType<typeof orderGear>>
type Proposal = { fit: Gear; config: Config; pairs: OrderPair[] }
type Probe = Proposal & { pair: OrderPair; score: OrderScore; flipped: boolean }
const probeLimit = 12
const finalistLimit = 4

// 行动顺序不同可能只改变浮点加法次序。如 163.9323988188233 和 163.93239881882326。
// 仅在比较成绩时消除舍入噪声。判定换序仍看引擎实际事件编号。
function difference(a: number, b: number) {
  const d = a - b
  return Math.abs(d) <= Math.max(EPS, 128 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b))) ? 0 : d
}

function rule(c: Config): Metric {
  const f = c.encounter
  const stage = getStage(f?.challenge)
  if (!f || stage?.ratingTarget) return 'damage'
  if (f.moc) return 'moc'
  if (stage && !stage.neutral && (stage.mode === 'as' || stage.mode === 'pf')) return 'score'
  return 'clear'
}

function compareWin(a: OrderScore, b: OrderScore, metric: Metric) {
  if (metric === 'score' && a.bestScore !== b.bestScore) return (b.bestScore ?? 0) - (a.bestScore ?? 0)
  if (a.bestAV === null || b.bestAV === null)
    return Number(b.bestAV !== null) - Number(a.bestAV !== null)
  if (metric === 'moc' && a.bestTurn !== b.bestTurn)
    return (a.bestTurn ?? Infinity) - (b.bestTurn ?? Infinity)
  return difference(a.bestAV, b.bestAV)
}
export function compareOrders(a: OrderScore, b: OrderScore, metric: Metric) {
  if (metric === 'damage') return difference(b.damage300, a.damage300)
  const d = compareWin(a, b, metric)
  if (d || a.bestAV !== null) return d
  return difference(a.meanRemaining ?? 0, b.meanRemaining ?? 0) || difference(b.damage300, a.damage300)
}
function single(s: Sample): OrderScore {
  return {
    bestAV: s.clear,
    meanAV: s.clear,
    bestTurn: s.spentCycles ?? null,
    bestScore: s.score,
    damage300: s.damage300,
    clearRate: Number(s.clear !== null),
    meanRemaining: s.remainingHP ?? null,
  }
}
// 最佳轮次、积分和用时取自同一场。其余统计量随完整同号分块增量合并。
function collect(metric: Metric) {
  let n = 0,
    damage = 0,
    clear = 0,
    duration = 0,
    remaining = 0
  let best: OrderScore | undefined
  return {
    add(s: Sample) {
      const x = single(s)
      n++
      damage += x.damage300
      clear += x.clearRate
      duration += x.bestAV ?? 0
      remaining += x.meanRemaining ?? 0
      if (!best || compareWin(x, best, metric) < 0) best = x
    },
    result(): OrderScore {
      if (!best) throw new BudgetTooShort()
      return {
        ...best,
        damage300: damage / n,
        clearRate: clear / n,
        meanAV: clear ? duration / clear : null,
        meanRemaining: best.meanRemaining === null ? null : remaining / n,
      }
    },
  }
}

export function proposeOrders(config: Config, points: OrderPair[], limit = probeLimit) {
  const unique = new Map<string, Proposal>()
  const seen = new Set<string>()
  for (const p of points) {
    // 不同轮次的交点若落在同一副词条档，整套实装只试一次。
    const target = quantizedOrderDelta(p.delta)
    if (Math.abs(target) > 10) continue
    const key = p.slot + '/' + target
    if (seen.has(key)) {
      unique.get(key)?.pairs.push(p)
      continue
    }
    if (unique.size >= limit) continue
    seen.add(key)
    const fit = orderGear(config.team[p.slot], p.delta)
    if (!fit || Math.abs(fit.delta) > 10) continue
    const team = config.team.slice()
    team[p.slot] = fit.member
    unique.set(key, { fit, config: { ...config, team }, pairs: [p] })
  }
  return Array.from(unique.values())
}

function opening(config: Config, policy: ReturnType<typeof optimize>, guard: () => void) {
  guard()
  const trace = new OrderTrace()
  const result = run(
    config,
    config.team.map(resolve),
    policy,
    0,
    false,
    false,
    undefined,
    guard,
    undefined,
    trace,
  )
  const f = result.combat
  const sample: Sample = {
    clear: f?.clearAV ?? null,
    score: f?.stageScore ?? null,
    damage300: result.damage300,
    remainingHP: f?.remainingHP,
    spentCycles: config.encounter?.moc ? f?.spentCycles : undefined,
  }
  return { steps: trace.steps, sample }
}

type Observation = { flips: number; comparable: number; witness?: OrderOption['witness'] }
// 两边都必须发生这两个自然回合。击杀、控制、换波导致一次行动消失，均不算抢先。
// 同一行动值按实际出手序号判定，避免界面四舍五入使一次换序消失。
export function checkFlip(
  count: Observation,
  original: OrderTime[],
  changed: OrderTime[],
  sample: number,
) {
  const [a, b] = original,
    [x, y] = changed
  if (!a || !b || !x || !y || a[0] >= b[0]) return
  count.comparable++
  if (y[0] >= x[0]) return
  count.flips++
  count.witness ??= { sample, originalFirst: a[1], originalSecond: b[1], earlier: y[1], later: x[1] }
}

function shortlist(probes: Probe[], metric: Metric, maximum: number) {
  // 同一乐观基准的相对比较仅用于分配复核槽位。给敌我、队内和降速返还分别留机会。
  const sorted = probes
    .slice()
    .sort(
      (a, b) =>
        Number(b.flipped) - Number(a.flipped) ||
        compareOrders(a.score, b.score, metric) ||
        Math.abs(a.fit.delta) - Math.abs(b.fit.delta),
    )
  const chosen = new Set<Probe>()
  const keep = (p?: Probe) => {
    if (p && chosen.size < maximum) chosen.add(p)
  }
  keep(sorted[0])
  keep(sorted.find((p) => p.pair.kind !== sorted[0].pair.kind))
  keep(sorted.find((p) => p.fit.delta < 0))
  // 最后一个位置优先抽查一个便宜但乐观未换序的方案。
  if (maximum >= 4)
    keep(
      sorted.filter((p) => !p.flipped).sort((a, b) => Math.abs(a.fit.delta) - Math.abs(b.fit.delta))[0],
    )
  for (const p of sorted) keep(p)
  return [...chosen]
}

type OrderClock = StudyClock & { maxSamples?: number }
export async function searchOrder(
  request: OrderRequest,
  budget: RunBudget,
  clock: OrderClock = {},
): Promise<OrderReport> {
  const now = clock.now ?? (() => performance.now())
  const startTime = clock.startTime ?? now()
  const end = deadline(budget, startTime)
  const hard = deadline(budget, startTime, true)
  if (!validBudget(budget) || ('samples' in budget && budget.samples !== 1000))
    throw Error('请选择限时或固定千场。')
  const config = configSchema.parse(request.config)
  if (
    !['all', 'enemy', 'ally'].includes(request.scope) ||
    (request.slot !== undefined && (!Number.isInteger(request.slot) || !config.team[request.slot]))
  )
    throw Error('请选择队内成员和有效的换序范围。')
  const guard = () => {
    if (now() >= hard) throw new BudgetTooShort()
  }
  const metric = rule(config)
  clock.progress?.('读取原配的实际行动顺序')
  const units = config.team.map(resolve)
  const policy = optimize(config, units, guard)
  const initial = opening(config, policy, guard)
  const points = orderPoints(
    initial.steps,
    units.map((u) => u.c.name),
    request,
  )
  const candidates = proposeOrders(config, points)
  const empty: OrderReport = {
    metric,
    baseline: single(initial.sample),
    optimistic: null,
    candidates: candidates.length,
    probes: 0,
    checked: 0,
    options: [],
    samples: 0,
    elapsedMs: now() - startTime,
  }
  if (!candidates.length)
    return {
      ...empty,
      reason: points.length
        ? '没有可按等预算换词条的配装。请检查手填面板、锁定属性或可用副词条。'
        : '当前战斗未找到能在 10 速以内互换先后的行动。可放宽换序范围或更换关卡。',
    }
  const preview = opening(optimisticConfig(config), policy, guard)
  const probes: Probe[] = []
  const start = now()
  for (const candidate of candidates) {
    // 先给每种出手关系留一次机会。慢设备上将剩余时间优先交还同号实测。
    if (probes.length >= 2 && now() - start >= (end - start) * 0.3) break
    clock.progress?.('乐观换序试算 · ' + (probes.length + 1) + ' / ' + candidates.length)
    const guess = opening(optimisticConfig(candidate.config), policy, guard)
    const flipped = candidate.pairs.find((p) => {
      const seen: Observation = { flips: 0, comparable: 0 }
      checkFlip(seen, pickTimes(preview.steps, p.keys), pickTimes(guess.steps, p.keys), 0)
      return seen.flips > 0
    })
    probes.push({
      ...candidate,
      score: single(guess.sample),
      pair: flipped ?? candidate.pairs[0],
      flipped: !!flipped,
    })
  }
  const selected = shortlist(probes, metric, finalistLimit)
  const tasks = [config, ...selected.map((p) => p.config)]
  const counters = tasks.map(() => collect(metric))
  const observations: Observation[] = selected.map(() => ({ flips: 0, comparable: 0 }))
  const orders = selected.map((p) => p.pair.keys)
  const originalKeys = orders.flat()
  initial.sample.order = pickTimes(initial.steps, originalKeys)
  const policies = tasks.map((_, i) => (i === 0 ? policy : undefined))
  let baseline: Sample[] = []
  let completed = 0
  const trials = await balancedTrials<Sample[]>(
    budget,
    tasks.length,
    async (index, offset, count, until) => {
      // 第一次测序的正式样本直接留作 0 号基线。Worker 只接收原配/换装，不传乐观配置。
      const first = index === 0 && offset === 0
      if (first && count === 1) return [initial.sample]
      const part = {
        config: tasks[index],
        policy: policies[index],
        start: offset + Number(first),
        count: count - Number(first),
        orderKeys: index ? orders[index - 1] : originalKeys,
        focus: 0,
        collectOutfit: true,
        until: performance.timeOrigin + until,
      }
      const data = clock.execute
        ? await clock.execute(part)
        : studyBlock(part, () => performance.timeOrigin + now())
      policies[index] = data.policy
      return first ? [initial.sample, ...data.rows] : data.rows
    },
    {
      startTime,
      now,
      workers: clock.workers,
      minSamples: softTargets.speed,
      maxSamples: clock.maxSamples,
      onProgress: (n, target) =>
        clock.progress?.('同号正式复核 · 每套 ' + Math.floor(n) + ' / ' + target + ' 场'),
      commit: (index, rows) => {
        if (!index) baseline = rows
        for (const [i, row] of rows.entries()) {
          counters[index].add(row)
          if (index)
            checkFlip(
              observations[index - 1],
              baseline[i].order!.slice(2 * index - 2, 2 * index),
              row.order!,
              completed + i,
            )
        }
        if (index === tasks.length - 1) completed += rows.length
      },
    },
  )
  const official = counters[0].result()
  const options: OrderOption[] = []
  for (const [i, p] of selected.entries()) {
    const { witness, flips, comparable } = observations[i]
    if (!witness) continue
    const confirmed = counters[i + 1].result()
    const { slot, kind, wave, first, second, firstAV, secondAV } = p.pair
    options.push({
      slot,
      kind,
      wave,
      first,
      second,
      firstTurn: Number(p.pair.keys[0].split(':').at(-1)),
      secondTurn: Number(p.pair.keys[1].split(':').at(-1)),
      firstAV,
      secondAV,
      witness,
      flips,
      comparable,
      member: p.fit.member,
      costs: p.fit.costs,
      before: units[slot].spd,
      after: resolve(p.fit.member).spd,
      optimistic: p.score,
      confirmed,
      improves: compareOrders(confirmed, official, metric) < 0,
    })
  }
  options.sort(
    (a, b) =>
      compareOrders(a.confirmed, b.confirmed, metric) ||
      b.flips - a.flips ||
      Math.abs(a.after - a.before) - Math.abs(b.after - b.before),
  )
  return {
    ...empty,
    baseline: official,
    optimistic: single(preview.sample),
    probes: probes.length,
    checked: selected.length,
    samples: trials.samples,
    options,
    elapsedMs: now() - startTime,
    ...(!options.length ? { reason: '同号复核未确认指定的出手顺序变化，建议保留原配。' } : {}),
  }
}
