import { analysisConfigs } from './hall'
import type { Analysis, BrowserAnalysis } from './analysis'
import { width, type PreparedBatch, type ChosenPolicy } from './samples'
import { sweepChunks, type SweepChunk, type SweepPiece } from './sweep'
import { resolve, type Config, type Query } from './model'
import { trainingPlan, bestPolicy } from './rotation'
import type { Policy } from './strategy'
import {
  type Estimate,
  type PreparedEstimate,
  type IntegratedPilot,
  pilotSize,
  pilotStart,
  pilotRequirement,
  planningSize,
  usesSample,
} from './estimate'

type FinalTask =
  | {
      kind: 'analyze'
      query: Query
      prepared?: PreparedBatch[]
      includeRounds?: boolean
      sweep?: SweepPiece[]
    }
  | { kind: 'estimate'; query: Query; precision: number; prepared?: PreparedEstimate[] }
export type Request =
  | FinalTask
  | ({ kind: 'summary' } & Omit<Extract<FinalTask, { kind: 'analyze' }>, 'kind'>)
  | { kind: 'json'; report: FinalTask }
  | { kind: 'policy'; config: Config }
  | { kind: 'train'; config: Config; option: Policy; trials: number; health: number }
  | { kind: 'block'; config: Config; policy: ChosenPolicy; start: number; count: number }
  | { kind: 'sweep'; config: Config; chunk: SweepChunk }
  | { kind: 'pilot'; config: Config }
export type Result = {
  analyze: Analysis
  summary: BrowserAnalysis
  policy: ChosenPolicy
  train: number
  block: Float64Array
  sweep: SweepPiece
  estimate: Estimate
  pilot: IntegratedPilot
  json: Uint8Array
}
export type Message = { value: unknown } | { error: string }

// 交付最终任务时转移汇总数组的所有权。只有 HTTP 返回值才需要额外编码成 JSON。
export function transferList(task: Request): ArrayBuffer[] {
  const report = task.kind === 'json' ? task.report : task
  if (report.kind !== 'analyze' && report.kind !== 'summary' && report.kind !== 'estimate') return []
  return report.prepared?.flatMap((p) => ('rows' in p ? [p.rows.buffer as ArrayBuffer] : [])) ?? []
}

// 进度只在每一阶段的分块边界报告。各次请求独立维护计数，线程完成顺序不影响结果。
export abstract class BattleScheduler {
  constructor(readonly size: number) {
    if (!Number.isSafeInteger(size) || size < 1) throw Error('工作线程数必须为正整数')
  }
  // 浏览器即使只能开启一个工作线程，也能顺序处理分块并报告进度。
  protected get chunked() {
    return this.size > 1
  }
  protected abstract send<T extends Request>(task: T, signal: AbortSignal): Promise<Result[T['kind']]>
  protected progress(_stage: string, _done: number, _total: number) {}

  private track(stage: string, total: number) {
    let done = 0,
      last = 0
    const interval = Math.max(1, Math.ceil(total / 100))
    if (total > 0) this.progress(stage, 0, total)
    return (count: number) => {
      done += count
      if (done === total || done - last >= interval) {
        this.progress(stage, done, total)
        last = done
      }
    }
  }
  async estimate(query: Query, precision = 2, signal = new AbortController().signal) {
    const task = await this.prepareEstimate(query, precision, signal)
    this.progress(task.prepared ? '汇总战报' : '快速预估', 0, 1)
    return this.send(task, signal)
  }
  async analyze(query: Query, signal = new AbortController().signal, includeRounds = false) {
    const task = await this.prepareAnalysis(query, signal, includeRounds)
    this.progress(
      task.prepared || task.sweep ? '汇总战报' : query.scan || query.pair ? '配速比较' : '推演',
      0,
      1,
    )
    return this.send(task, signal)
  }
  async summary(query: Query, signal = new AbortController().signal, includeRounds = false) {
    const task = await this.prepareAnalysis(query, signal, includeRounds, false)
    this.progress(
      task.prepared || task.sweep ? '汇总战报' : query.scan || query.pair ? '配速比较' : '推演',
      0,
      1,
    )
    return this.send({ ...task, kind: 'summary' }, signal)
  }
  // HTTP 的大型回放在计算线程中编码后直接移交字节。命令行和本地调用仍接收对象。
  async json(query: Query, precision: number | null, signal: AbortSignal, includeRounds = false) {
    const report =
      precision === null
        ? await this.prepareAnalysis(query, signal, includeRounds)
        : await this.prepareEstimate(query, precision, signal)
    return this.send({ kind: 'json', report }, signal)
  }
  private policies(configs: Config[], signal: AbortSignal) {
    // 先确定每支队的候选数量，进度统一计数。同分取首位仍由原顺序决定。
    const plans = configs.map((config) =>
      config.strategy === 'smart' && config.encounter
        ? trainingPlan(config, config.team.map(resolve))
        : null,
    )
    const advance = this.track(
      '智能训练',
      plans.reduce((n, p) => n + (p && p.options.length > 1 ? p.options.length : 0), 0),
    )
    return configs.map(async (config, k) => {
      const plan = plans[k]
      if (!plan) return this.send({ kind: 'policy', config }, signal)
      const scores: number[] = []
      if (plan.options.length > 1)
        await this.distribute(plan.options.length, async (i) => {
          scores[i] = await this.send(
            {
              kind: 'train',
              config,
              option: plan.options[i],
              trials: plan.trials,
              health: plan.health,
            },
            signal,
          )
          advance(1)
        })
      return bestPolicy(plan, scores)
    })
  }
  private async prepareEstimate(
    query: Query,
    precision: number,
    signal: AbortSignal,
  ): Promise<Extract<FinalTask, { kind: 'estimate' }>> {
    const task = { kind: 'estimate', query, precision } as const
    if (!this.chunked || query.scan || query.pair || ![1, 2, 5].includes(precision)) return task
    const configs = analysisConfigs(query)
    const sampled = configs.map(usesSample)
    if (!sampled.some(Boolean)) return task
    // 正式样本和独立先导都分块。只有普通抽样可以走数值表，解析及条件期望沿用逐段积分。
    const active = configs.filter((_, i) => sampled[i])
    const policies = this.policies(active, signal)
    let index = 0
    const prepared: PreparedEstimate[] = await Promise.all(
      configs.map(async (config, i) => {
        if (!sampled[i]) return this.send({ kind: 'pilot', config }, signal)
        return {
          policy: await policies[index++],
          rows: new Float64Array(pilotSize * width(config)),
        }
      }),
    )
    const batches = prepared.filter((p): p is PreparedBatch => 'rows' in p)
    await this.blocks(active, batches, 0, pilotSize, signal, pilotStart)
    const n = Math.max(
      ...batches.map((p, i) => pilotRequirement(active[i], p.rows, precision)),
      ...prepared.map((p) => ('pilot' in p ? planningSize(p.pilot, precision) : 1)),
    )
    for (const [i, batch] of batches.entries()) batch.rows = new Float64Array(n * width(active[i]))
    await this.blocks(active, batches, 0, n, signal)
    return { ...task, prepared }
  }
  private async prepareAnalysis(
    query: Query,
    signal: AbortSignal,
    includeRounds: boolean,
    withTrace = true,
  ): Promise<Extract<FinalTask, { kind: 'analyze' }>> {
    const task: Extract<FinalTask, { kind: 'analyze' }> = { kind: 'analyze', query, includeRounds }
    if (!this.chunked) return task
    if (query.scan || query.pair) {
      const chunks = sweepChunks(query, this.size)
      if (chunks.length) {
        // 每次只投递至多一轮，取消时不继续计算剩余档位。原始网格顺序决定同分时的优先级。
        const pieces: SweepPiece[] = []
        const advance = this.track(
          '配速比较',
          chunks.reduce((n, c) => n + ('points' in c ? c.points.length : c.cells.length), 0),
        )
        await this.distribute(chunks.length, async (k) => {
          const chunk = chunks[k]
          pieces[k] = await this.send({ kind: 'sweep', config: query.config, chunk }, signal)
          advance('points' in chunk ? chunk.points.length : chunk.cells.length)
        })
        task.sweep = pieces
      }
    }
    // 按本次实际战斗总数分流。拟合自动的六场单队、双队和三队保持一次投递。
    const teams = query.hall?.third ? 3 : query.hall || query.baseline ? 2 : 1
    const train = [query.config, query.baseline].some(
      (c) => c?.strategy === 'smart' && (!!c.encounter || !!query.hall),
    )
    if (!train && query.config.samples * teams < 32) return task
    const configs = analysisConfigs(query)
    // 每个队伍仅训练一次。分配全局样本号，保留双方配对、浮点求和及分位回放顺序。
    const policies = await Promise.all(this.policies(configs, signal))
    const prepared = configs.map((config, i) => ({
      policy: policies[i],
      rows: new Float64Array(config.samples * width(config)),
    }))
    await this.blocks(configs, prepared, withTrace ? 1 : 0, query.config.samples, signal)
    return { ...task, prepared }
  }
  protected get maxBlockSize() {
    return 64
  }
  private async blocks(
    configs: Config[],
    prepared: PreparedBatch[],
    first: number,
    samples: number,
    signal: AbortSignal,
    offset = 0,
  ) {
    const tasks: Extract<Request, { kind: 'block' }>[] = []
    // 带回放的推演在汇总时计算首场。纯统计和快速预估从第 0 场分块。
    const count = Math.min(
      this.maxBlockSize,
      Math.max(4, Math.ceil((samples - first) / (this.size * 3))),
    )
    for (let start = first; start < samples; start += count) {
      for (const [i, config] of configs.entries()) {
        tasks.push({
          kind: 'block',
          config,
          policy: prepared[i].policy,
          start: start + offset,
          count: Math.min(count, samples - start),
        })
      }
    }
    if (!tasks.length) return
    const advance = this.track(offset ? '先导抽样' : '推演', configs.length * samples)
    await this.distribute(tasks.length, async (k) => {
      const t = tasks[k]
      const buffer = await this.send(t, signal)
      const stride = width(t.config)
      if (buffer.length !== stride * t.count) throw Error('样本分块不完整')
      prepared[k % configs.length].rows.set(buffer, (t.start - offset) * stride)
      advance(t.count)
    })
  }
  private async distribute(count: number, run: (index: number) => Promise<void>) {
    let next = 0
    const consume = async () => {
      while (next < count) await run(next++)
    }
    try {
      await Promise.all(Array.from({ length: Math.min(this.size, count) }, consume))
    } finally {
      // 任一工作线程失败时，其他在途任务完成后也不再取新任务。
      next = count
    }
  }
}
