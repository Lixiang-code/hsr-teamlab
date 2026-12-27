// 客户端运行目标和用于复现的实际样本数分开保存，服务端数字快照不读本模块。
export type RunBudget = { seconds: number } | { samples: 1 | 1000 }
export const defaultBudget: RunBudget = { seconds: 2 }
export function validBudget(b: RunBudget) {
  return 'seconds' in b
    ? Number.isInteger(b.seconds) && b.seconds >= 1 && b.seconds <= 10
    : b.samples === 1 || b.samples === 1000
}

export class BudgetTooShort extends Error {
  constructor() {
    super('时间不足，未能让所有方案各完成两场。请增加秒数、减少候选，或使用固定 1,000 场。')
  }
}
export const softTargets = { battle: 32, speed: 4, estimate: 64, study: 12, assignment: 8 } as const
export const graceMs = 2000
export function deadline(budget: RunBudget, start: number, extra = false) {
  if ('samples' in budget) return Infinity
  const ms = budget.seconds * 1000 + (extra ? graceMs : 0)
  // 留时间给数值归并和线程间传输，不在截止点上再发一轮。
  return start + ms - Math.min(80, ms * 0.04)
}

export type TrialResult<T> = { samples: number; blocks: T[][]; elapsedMs: number }
type Options<T> = {
  startTime?: number
  now?: () => number
  workers?: number
  maxBlock?: number
  maxSamples?: number
  minSamples?: number
  initial?: TrialResult<T>
  // 大矩阵可在整轮全部完成后直接归并，已提交的块不再存入 blocks。
  commit?: (index: number, block: T) => void
  onProgress?: (done: number, target: number) => void
  enough?: (data: TrialResult<T>) => boolean
}

// 一轮对应每个候选各取同等数量、相同编号的样本。慢方案获得更多计算时间。
// 先测两场并纳入最终统计。之后按上一轮的实际吞吐修正预期，避免冷启动或单次极慢的样本决定整批数量。
export async function balancedTrials<T>(
  budget: RunBudget,
  tasks: number,
  take: (index: number, start: number, count: number, endAt: number) => Promise<T> | T,
  options: Options<T> = {},
): Promise<TrialResult<T>> {
  const clock = options.now ?? (() => performance.now())
  const begin = options.startTime ?? clock()
  const timed = 'seconds' in budget
  const regular = deadline(budget, begin)
  const hard = deadline(budget, begin, true)
  const workers = options.workers ?? 1
  const block = options.maxBlock ?? 16
  const limit = Math.min(timed ? 10000 : budget.samples, options.maxSamples ?? Infinity)
  if (
    !Number.isSafeInteger(tasks) ||
    tasks < 1 ||
    !Number.isSafeInteger(workers) ||
    workers < 1 ||
    !Number.isSafeInteger(block) ||
    block < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    (timed && (!Number.isFinite(regular) || budget.seconds < 0))
  )
    throw Error('推演预算或候选数量无效')
  const floor = timed ? Math.min(options.minSamples ?? 0, limit) : 0
  if (!Number.isSafeInteger(floor) || floor < 0) throw Error('软下限不合法')
  const prior = options.initial
  const blocks = prior
    ? prior.blocks.map((row) => row.slice())
    : Array.from({ length: tasks }, () => [] as T[])
  let samples = prior?.samples ?? 0
  if (
    blocks.length !== tasks ||
    samples > limit ||
    (prior && (samples < 2 || (!options.commit && blocks.some((row) => !row.length))))
  )
    throw Error('前测与当前方案数量不匹配')
  const result = (): TrialResult<T> => ({ samples, blocks, elapsedMs: Math.max(0, clock() - begin) })
  let perRound = prior ? Math.max(0.01, prior.elapsedMs / samples) : 0
  let peak = perRound / Math.max(1, tasks / workers)
  const finishPilot = Math.min(2, limit)
  let target = timed ? Math.max(floor, finishPilot) : limit
  options.onProgress?.(samples, target)

  while (samples < limit) {
    // 达到软下限的分块恰好停在下限。只有基础截止前仍有余量才会继续下一轮。
    const started = clock()
    const filling = samples < floor
    const end = filling ? hard : regular
    const cutoff = timed ? begin + budget.seconds * 1000 + (filling ? graceMs : 0) : Infinity
    const remaining = end - started
    const pilot = samples < finishPilot
    if (remaining <= 0) {
      if (pilot) throw new BudgetTooShort()
      break
    }
    if (!pilot && timed && options.enough?.(result())) break
    let count = finishPilot - samples,
      groups = 1
    if (!pilot) {
      if (timed) {
        const affordable = Math.floor(remaining / perRound)
        if ((!filling && affordable < 1) || remaining < Math.min(peak, perRound) * 0.85) break
        target = Math.min(
          limit,
          Math.max(floor, samples + Math.max(0, Math.floor((regular - started) / perRound))),
        )
        // 只规划接下来的一小段，在最后一个时间片收小块长。
        const span = Math.min(220, remaining * 0.52)
        const planned = Math.max(
          1,
          Math.min((filling ? floor : limit) - samples, Math.floor(span / perRound)),
        )
        const parallel = Math.max(1, Math.ceil(workers / tasks))
        count = Math.max(
          1,
          Math.min(
            block,
            Math.ceil(planned / parallel),
            Math.floor(Math.min(55, remaining / 3) / peak),
          ),
        )
        groups = Math.max(1, Math.min(parallel * 2, Math.floor(planned / count)))
      } else {
        count = Math.min(block, limit - samples)
        groups = Math.max(
          1,
          Math.min(Math.ceil((workers * 2) / tasks), Math.floor((limit - samples) / count)),
        )
      }
    }
    const slots = tasks * groups
    const pending: T[] = new Array(slots)
    const complete = Array<number>(groups).fill(0)
    const times = Array<number>(tasks).fill(0)
    let cursor = 0,
      completed = 0
    const consume = async () => {
      while (cursor < slots) {
        if (clock() >= end) return
        const slot = cursor++,
          index = slot % tasks,
          part = Math.floor(slot / tasks)
        const then = clock()
        try {
          pending[slot] = await take(index, samples + part * count, count, end)
        } catch (e) {
          if (timed && e instanceof BudgetTooShort) return
          throw e
        }
        const finished = clock()
        // 即使最后一场很慢，也不能把超出实际预算的整块计入某一队。
        if (finished > cutoff) return
        times[index] += finished - then
        complete[part]++
        if (++completed % Math.max(1, Math.floor(tasks / 20)) === 0 && tasks > 1)
          options.onProgress?.(samples + (completed * count) / tasks, target)
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(workers, slots) }, consume))
    } finally {
      cursor = slots
    }
    let kept = 0
    // 只收完整前缀。某个线程提前完成的尾块不能给那支队带来额外样本。
    for (const n of complete) {
      if (n !== tasks) break
      for (let j = 0; j < tasks; j++) {
        const value = pending[kept * tasks + j]
        if (options.commit) options.commit(j, value)
        else blocks[j].push(value)
      }
      kept++
    }
    if (!kept) {
      if (pilot) throw new BudgetTooShort()
      break
    }
    const added = kept * count
    samples += added
    const observed = Math.max(0.01, (clock() - started) / added)
    const slowest = Math.max(0.01, ...times) / added
    // 初始每队只有一块。将实测各队平均单场成本相加，并按可用并发度预估下一轮。
    const parallelMean = Math.max(0.01, times.reduce((a, b) => a + b, 0) / (added * workers))
    const estimate = pilot ? Math.min(observed, Math.max(parallelMean, slowest / workers)) : observed
    perRound = pilot ? estimate : 0.3 * perRound + 0.7 * estimate
    peak = pilot ? slowest : 0.3 * peak + 0.7 * slowest
    options.onProgress?.(samples, target)
    if (kept < groups) break
  }
  return result()
}
