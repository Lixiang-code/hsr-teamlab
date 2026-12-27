import { createOutcome, type Outcome } from './outcome'
import { stats } from './analysis'
import { damageExpectation, expectationPlan, type DamageExpectation } from './damageExpectation'
import { autoVersion } from './auto'
import { scoreHall, analysisConfigs } from './hall'
import { resolve, type Config, type Query } from './model'
import { run, optimize } from './rotation'
import { unpack, width, type PreparedBatch, type ChosenPolicy } from './samples'

// 用独立先导样本决定正式样本量，避免遇到一批低波动结果就立即停止。
// 样本 0 起始的正式序列与完整推演一致，先导组不混入正式统计。
export const pilotSize = 32,
  pilotStart = 400000
const minimum = 64,
  maximum = 384
const z = 1.96
type Round = { cycles: number; won: boolean; alive: boolean }
type Result = Omit<DamageExpectation, 'mode'> & {
  stageScore?: ReturnType<typeof stats>
  zeroClears?: number
  outcome?: Outcome
  mode: DamageExpectation['mode'] | 'sample'
}
function prepare(c: Config, policy?: ChosenPolicy) {
  const team = c.team.map(resolve)
  return { c, team, policy: policy ?? optimize(c, team), plan: expectationPlan(c, team) }
}
type Input = ReturnType<typeof prepare>
function sample(
  { c, team, policy, plan }: Input,
  n: number,
  start: number,
  rounds?: Round[],
  rows?: Float64Array,
): Result {
  const results = start === 0 ? createOutcome(c) : undefined
  const stageScores: number[] = [],
    totals: number[] = [],
    totals300: number[] = [],
    owners = team.map(() => [] as number[])
  for (let k = 0; k < n; k++) {
    const r = rows ? unpack(c, rows, k) : run(c, team, policy, k + start)
    totals.push(r.total)
    totals300.push(r.damage300)
    if (r.combat) results?.add(k, r.combat)
    if (r.combat?.stageScore != null) stageScores.push(r.combat.stageScore)
    for (let j = 0; j < 4; j++) owners[j].push(r.units[j].damage)
    if (r.combat)
      rounds?.push({
        cycles: r.combat.spentCycles,
        won: r.combat.clearAV !== null,
        alive: r.combat.alive,
      })
  }
  const { mean, sd } = stats(totals)
  const window = stats(totals300)
  const outcome = results?.finish()
  return {
    ...(outcome ? { outcome } : {}),
    ...(outcome?.zero?.rule === 'peak' ? { zeroClears: outcome.zero.clears } : {}),
    ...(stageScores.length ? { stageScore: stats(stageScores) } : {}),
    mode: 'sample',
    mean,
    sd,
    variance: sd * sd,
    meanSE: sd / Math.sqrt(n),
    runs: n,
    damage300: {
      mean: window.mean,
      sd: window.sd,
      variance: window.sd * window.sd,
      meanSE: window.sd / Math.sqrt(n),
      lower: null,
      upper: null,
    },
    by: owners.map((a) => {
      const { mean, sd } = stats(a)
      return { mean, variance: sd * sd }
    }),
    lower: null,
    upper: null,
    reasons: plan.mode === 'sample' ? plan.reasons : ['出现需要完整结算的状态，采用逐场抽样'],
    integrated: 0,
    sampled: 0,
  }
}
function calculate(p: Input, n: number, start: number, rounds?: Round[]): Result {
  if (p.plan.mode !== 'sample') {
    const r = damageExpectation(p.c, p.team, p.policy, n, start)
    if (r) return r
  }
  return sample(p, n, start, rounds)
}
export function planningSize(
  pilot: Pick<Result, 'mode' | 'mean' | 'meanSE' | 'runs'>,
  percent: number,
) {
  if (pilot.mode === 'analytic') return 1
  if (!pilot.mean) return maximum
  const n = pilot.runs * ((z * pilot.meanSE * 100) / (percent * pilot.mean)) ** 2
  return Math.min(maximum, Math.max(minimum, Math.ceil(n / 16) * 16))
}
// 短窗直接复用整场样本，独立报告实际误差。不要因短窗的高波动或零伤害扩大整场计算预算。
function precision(
  { mean, meanSE }: Pick<Result, 'mean' | 'meanSE'>,
  direct: boolean,
  percent: number,
) {
  const halfWidth = direct ? 0 : meanSE * z
  const relative = direct ? 0 : mean > 0 && halfWidth > 0 ? (halfWidth / mean) * 100 : null
  return { halfWidth, relative, met: relative !== null && relative <= percent }
}
// 二项比例用 Wilson 区间。即使观察到全胜或全败，也不会给出零宽区间。
export function proportion(k: number, n: number) {
  const rate = k / n,
    d = 1 + (z * z) / n,
    mid = (rate + (z * z) / (2 * n)) / d
  const gap = (z * Math.sqrt((rate * (1 - rate)) / n + (z * z) / (4 * n * n))) / d
  return {
    n,
    k,
    rate,
    lo: k === 0 ? 0 : Math.max(0, mid - gap),
    hi: k === n ? 1 : Math.min(1, mid + gap),
  }
}
// 需要逐场对账的星启模式仅使用完整抽样。先导样本的起点、规模和正式样本顺序保持不变。
export function hallPilot(config: Config, percent: number) {
  const input = prepare(config)
  const pilot = sample(input, pilotSize, pilotStart)
  return { policy: input.policy, samples: planningSize(pilot, percent) }
}
// 解析和条件期望保留原路径。在混合对照中，它们也需要参与确定全队统一的样本数。
export type IntegratedPilot = { policy: ChosenPolicy; pilot: Result }
export type PreparedEstimate = PreparedBatch | IntegratedPilot

export function usesSample(config: Config) {
  return !!config.encounter || expectationPlan(config, config.team.map(resolve)).mode === 'sample'
}
export function integratedPilot(config: Config): IntegratedPilot {
  const input = prepare(config)
  return { policy: input.policy, pilot: calculate(input, pilotSize, pilotStart) }
}
// 先导块按样本号复位后，只用第一列总伤计算所需样本数，保留原加法顺序与标准误。
export function pilotRequirement(config: Config, rows: Float64Array, percent: number) {
  const stride = width(config)
  if (rows.length !== pilotSize * stride) throw Error('先导样本表长度不符')
  const { mean, sd } = stats(Array.from({ length: pilotSize }, (_, i) => rows[i * stride]))
  return planningSize(
    { mode: 'sample', mean, meanSE: sd / Math.sqrt(pilotSize), runs: pilotSize },
    percent,
  )
}
// 实测预算模式下，传入的每个分块已经是正式样本（包括前两场），不再重跑先导和条件期望。
export function estimate(
  query: Query,
  percent = 2,
  prepared?: PreparedEstimate[],
  actualCount?: number,
) {
  if (
    actualCount !== undefined &&
    (!prepared || !Number.isSafeInteger(actualCount) || actualCount < 1 || actualCount > 10000)
  )
    throw Error('实际样本数不合法')
  if (query.scan || query.pair || ![1, 2, 5].includes(percent))
    throw Error('快速预估仅用于伤害与配队，精度可选 1%、2% 或 5%')
  const configs = analysisConfigs(query)
  if (prepared && prepared.length !== configs.length) throw Error('预估样本表长度不符')
  const inputs = configs.map((config, i) => prepare(config, prepared?.[i].policy))
  const plans = inputs.map((p, i) => {
    const entry = prepared?.[i]
    const packed = !!entry && 'rows' in entry
    if (entry && actualCount === undefined && packed !== (p.plan.mode === 'sample'))
      throw Error('预估样本表模式不符')
    return entry ?? { policy: p.policy, pilot: calculate(p, pilotSize, pilotStart) }
  })
  const n =
    actualCount ??
    Math.max(
      ...plans.map((v, i) =>
        'rows' in v ? v.rows.length / width(inputs[i].c) : planningSize(v.pilot, percent),
      ),
    )
  if (
    plans.some(
      (v, i) =>
        'rows' in v &&
        (!Number.isInteger(n) ||
          (actualCount === undefined && (n < minimum || n > maximum)) ||
          v.rows.length !== width(inputs[i].c) * n),
    )
  )
    throw Error('预估样本表长度不符')
  const matches = inputs.map(() => [] as Round[])
  const sides = inputs.map((p, j) => {
    const plan = plans[j]
    const direct = 'pilot' in plan && plan.pilot.mode === 'analytic'
    const result =
      'rows' in plan
        ? sample(p, n, 0, matches[j], plan.rows)
        : direct || actualCount !== undefined
          ? plan.pilot
          : calculate(p, n, 0, matches[j])
    return {
      ...result,
      ...precision(result, direct, percent),
      damage300: { ...result.damage300, ...precision(result.damage300, direct, percent) },
      pilot: direct || actualCount !== undefined ? 0 : pilotSize,
      capped: !direct && (actualCount === undefined ? n === maximum : n >= maximum),
      policy: p.policy,
      team: p.team.map((u) => u.c.name),
      combat: !!p.c.encounter,
      ...(p.c.encounter?.challenge ? { stageId: p.c.encounter.challenge } : {}),
      ...(matches[j].length ? { clears: proportion(matches[j].filter((x) => x.won).length, n) } : {}),
    }
  })
  const hall = query.hall
    ? scoreHall(matches[0], matches[1], query.hall.season, query.hall.floor, matches[2])
    : null
  return {
    percent,
    seed: query.config.seed,
    version: autoVersion,
    sides,
    hall: hall
      ? {
          ...hall,
          ...(hall.prismatic != null ? { rainbow: proportion(hall.prismatic, hall.n) } : {}),
          three: proportion(hall.counts[3], hall.n),
          pass: proportion(hall.clears, hall.n),
        }
      : null,
    delta: query.baseline ? sides[0].mean - sides[1].mean : null,
    delta300: query.baseline ? sides[0].damage300.mean - sides[1].damage300.mean : null,
  }
}
export type Estimate = ReturnType<typeof estimate>
