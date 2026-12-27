import { analyzeSummary } from './analysis'
import {
  balancedTrials,
  BudgetTooShort,
  deadline,
  softTargets,
  type RunBudget,
  type TrialResult,
} from './budget'
import {
  conditionalStride,
  damageExpectation,
  expectationPlan,
  mergeConditional,
} from './damageExpectation'
import { estimate, type PreparedEstimate } from './estimate'
import { analysisConfigs } from './hall'
import { resolve, type Config, type Query } from './model'
import { bestPolicy, trainingPlan, trainOption } from './rotation'
import { sampleBlock, width, type ChosenPolicy } from './samples'
import type { Policy } from './strategy'
import { SCREEN_START, speedTrials } from './sweep'

type Format = 'battle' | 'speed' | 'conditional'
type Training = {
  kind: 'train'
  offset?: number
  config: Config
  option: Policy
  health: number
  trials: number
}
type Block = {
  kind: 'samples'
  config: Config
  policy: ChosenPolicy
  start: number
  count: number
  format: Format
}
export type LocalTrial = (Training | Block) & { until: number }
export type TrialValue = number | Float64Array
export type Dispatch = (task: LocalTrial) => Promise<TrialValue>
type Progress = (stage: string, done: number, total: number) => void
function guard(until: number) {
  if (performance.timeOrigin + performance.now() >= until) throw new BudgetTooShort()
}
export function computeTrial(task: LocalTrial): TrialValue {
  const { config, until } = task
  const check = until === Infinity ? undefined : () => guard(until)
  check?.()
  if (task.kind === 'train') {
    const team = config.team.map(resolve)
    if (task.offset === undefined)
      return trainOption(config, team, task.option, task.trials, task.health, check)
    const scores = new Float64Array(task.trials)
    for (let k = 0; k < scores.length; k++)
      scores[k] = trainOption(config, team, task.option, 1, task.health, check, task.offset + k)
    return scores
  }
  if (task.format === 'conditional') {
    const rows = new Float64Array(task.count * conditionalStride)
    const result = damageExpectation(
      config,
      config.team.map(resolve),
      task.policy,
      task.count,
      task.start,
      { rows, guard: check },
    )
    if (!result) throw Error('该组合的条件期望无法核对，请改用完整推演。')
    return rows
  }
  return sampleBlock(config, task.policy, task.start, task.count, {
    speed: task.format === 'speed',
    guard: check,
  })
}
async function policies(
  configs: Config[],
  workers: number,
  send: Dispatch,
  until: number,
  progress: Progress,
  gridTime?: { startTime: number; seconds: number },
) {
  const plans = configs.map((c) => trainingPlan(c, c.team.map(resolve)))
  const scores = plans.map(() => [] as number[])
  const jobs = plans.flatMap((plan, i) =>
    plan.options.length <= 1 ? [] : plan.options.map((option, j) => ({ i, j, option })),
  )
  let speedTraining: number | undefined
  if (jobs.length && gridTime) {
    // 大网格若逐档跑满训练，第一批正式样本就可能超时。保留每个候选的独立训练编号，
    // 先各两场，同一网格各策略始终等量。通常给训练一半时间，最高仍是原有的训练场数。
    const timed = await balancedTrials<Float64Array>(
      { seconds: gridTime.seconds / 2 },
      jobs.length,
      async (index, offset, trials, end) => {
        const { i, option } = jobs[index]
        return (await send({
          kind: 'train',
          config: configs[i],
          health: plans[i].health,
          option,
          trials,
          offset,
          until: end + performance.timeOrigin,
        })) as Float64Array
      },
      {
        startTime: gridTime.startTime,
        workers,
        minSamples: 2,
        maxSamples: plans[0].trials,
        onProgress: (n, target) =>
          progress('策略试跑', Math.round(n * jobs.length), target * jobs.length),
      },
    )
    speedTraining = timed.samples
    for (const [k, { i, j }] of jobs.entries()) {
      let sum = 0
      for (const values of timed.blocks[k]) for (const score of values) sum += score
      scores[i][j] = sum
    }
  } else if (jobs.length) {
    let cursor = 0,
      done = 0
    progress('智能训练', 0, jobs.length)
    async function train() {
      while (cursor < jobs.length) {
        guard(until)
        const { i, j, option } = jobs[cursor++]
        const { health, trials } = plans[i]
        scores[i][j] = (await send({
          kind: 'train',
          config: configs[i],
          option,
          health,
          trials,
          until,
        })) as number
        progress('智能训练', ++done, jobs.length)
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(jobs.length, workers) }, train))
    } finally {
      cursor = jobs.length
    }
  }
  return { chosen: plans.map((p, i) => bestPolicy(p, scores[i])), speedTraining }
}

// 样本和首动顺序只保留到汇总。提前完成的候选不会多取样，仍用原编号依次累加。
function assemble(config: Config, blocks: Float64Array[], n: number, speed: boolean) {
  const stride = width(config),
    rows = new Float64Array(n * stride)
  const orders = new Float64Array(speed ? n * 4 : 0)
  let k = 0
  for (const slice of blocks) {
    const count = slice.length / (stride + (speed ? 4 : 0))
    if (!Number.isInteger(count)) throw Error('样本数据不完整')
    rows.set(slice.subarray(0, count * stride), k * stride)
    if (speed) orders.set(slice.subarray(count * stride), k * 4)
    k += count
  }
  if (k !== n) throw Error('未完成同号配对')
  return { rows, orders }
}

function preciseEnough(
  samples: TrialResult<Float64Array>,
  subjects: { format: Format; config: Config }[],
  percent: number,
) {
  if (samples.samples < 64) return false
  return subjects.every(({ format, config }, i) => {
    let n = 0,
      mean = 0,
      m2 = 0
    const stride = format === 'conditional' ? conditionalStride : width(config)
    for (const part of samples.blocks[i]) {
      for (let p = format === 'conditional' ? 8 : 0; p < part.length; p += stride) {
        const gap = part[p] - mean
        mean += gap / ++n
        m2 += gap * (part[p] - mean)
      }
    }
    return mean > 0 && 1.96 * Math.sqrt(m2 / (n - 1) / n) <= (mean * percent) / 100
  })
}

// 仅浏览器手动发起时使用本路径。预计算评分、脚本和 Node 兼容接口继续使用固定样本入口。
export async function clientTrials(
  q: Query,
  budget: RunBudget,
  precision: number,
  includeRounds: boolean,
  workers: number,
  send: Dispatch,
  progress: Progress,
  startTime = performance.now(),
) {
  const until = deadline(budget, startTime, true) + performance.timeOrigin
  const grid = speedTrials(q)
  if (grid && grid.current < 0) throw Error('请保留一个可比较的当前速度。')
  const configs = grid?.configs ?? analysisConfigs(q)
  const { chosen, speedTraining } = await policies(
    configs,
    workers,
    send,
    until,
    progress,
    grid && 'seconds' in budget ? { startTime, seconds: budget.seconds } : undefined,
  )
  const estimates: PreparedEstimate[] = new Array(configs.length)
  const subjects = configs.flatMap((config, i) => {
    const policy = chosen[i]
    let format: Format = grid ? 'speed' : 'battle'
    let reasons: string[] = []
    if (precision && !config.encounter) {
      const team = config.team.map(resolve)
      const plan = expectationPlan(config, team)
      if (plan.mode === 'analytic') {
        const analytic = damageExpectation(config, team, policy)
        if (analytic) {
          estimates[i] = { policy, pilot: analytic }
          return []
        }
      } else if (plan.mode === 'conditional') {
        format = 'conditional'
        reasons = plan.reasons
      }
    }
    return [{ index: i, config, policy, format, reasons }]
  })
  if (!subjects.length) return estimate(q, precision, estimates, 1)
  const trials = await balancedTrials<Float64Array>(
    budget,
    subjects.length,
    async (i, start, count, endAt) => {
      const { format, policy, config } = subjects[i]
      return (await send({
        kind: 'samples',
        config,
        policy,
        format,
        start: start + (grid ? SCREEN_START : 0),
        count,
        until: endAt + performance.timeOrigin,
      })) as Float64Array
    },
    {
      startTime,
      workers,
      maxBlock: 16,
      minSamples: grid ? softTargets.speed : precision ? softTargets.estimate : softTargets.battle,
      maxSamples: precision && 'seconds' in budget ? 384 : undefined,
      enough: precision ? (r) => preciseEnough(r, subjects, precision) : undefined,
      onProgress: (n, target) =>
        progress(
          'seconds' in budget && performance.now() > startTime + budget.seconds * 1000
            ? '补足样本'
            : grid
              ? '配速比较'
              : precision
                ? '快速预估'
                : '推演',
          Math.round(n * subjects.length),
          target * subjects.length,
        ),
    },
  )
  const { samples, blocks } = trials
  progress('汇总战报', 0, 1)
  const prepared = subjects.map(({ index, config, policy, format, reasons }, i) => {
    if (format === 'conditional') {
      estimates[index] = { policy, pilot: mergeConditional(blocks[i], reasons) }
      return undefined
    }
    const result = { policy, ...assemble(config, blocks[i], samples, !!grid) }
    blocks[i].length = 0
    if (precision) estimates[index] = result
    return result
  })
  if (precision) return estimate(q, precision, estimates, samples)
  const batches = prepared.map((p) => p!)
  const actual = { ...q, config: { ...q.config, samples } }
  if (grid) {
    const result = analyzeSummary(actual, [batches[grid.current]], false, [
      grid.result(batches, samples),
    ])
    if (speedTraining) result.speedTraining = speedTraining
    return result
  }
  return analyzeSummary(actual, batches, includeRounds)
}
