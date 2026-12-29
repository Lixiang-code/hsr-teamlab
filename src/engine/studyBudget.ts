import { balancedTrials, BudgetTooShort, deadline, type RunBudget } from './budget'
import { inDamageWindow } from './math'
import { resolve, type Config } from './model'
import { run, optimize } from './rotation'
import { OrderTrace } from './orderTrace'
import { pickTimes, type OrderTime } from './orderPoints'

export type StudySample = {
  damage300: number
  total: number
  personal: number
  score: number | null
  alive: number
  clear: number | null
  spentCycles?: number
  remainingHP?: number
  turns: number
  ults: number
  breakAV: number | null
  kills: number
  sp: number
  // 加金报告只保留每个分块的队员合计。随整块首样本一起保留或舍弃。
  teamTotals?: { turns: number; ults: number; damage: number }[]
  order?: OrderTime[]
}
export type StudyPart = {
  config: Config
  policy?: ReturnType<typeof optimize>
  focus: number
  start: number
  count: number
  until: number
  collectTeam?: boolean
  collectOutfit?: boolean
  orderKeys?: string[]
}
export type StudyClock = {
  startTime?: number
  now?: () => number
  progress?: (message: string) => void
  workers?: number
  execute?: (part: StudyPart) => Promise<ReturnType<typeof studyBlock>>
}
type Screen = {
  offset: number
  select: (pilots: StudySample[][]) => number[]
}
export type StudyOption = Pick<StudyPart, 'config' | 'policy' | 'focus' | 'collectTeam'>

// 混沌换波会重排行动条。累计 AV 反映伤害窗口，不能据此推断已消耗的整轮。
export function zeroClear({ clear, spentCycles }: StudySample) {
  return clear !== null && (spentCycles === undefined ? inDamageWindow(clear) : spentCycles === 0)
}

// 工作线程只取排序、同号比较及分队所需的数值。绝对截止时间可跨线程比较。
export function studyBlock(part: StudyPart, now = () => performance.timeOrigin + performance.now()) {
  const { config, focus, start, count, until } = part
  const guard = Number.isFinite(until)
    ? () => {
        if (now() >= until) throw new BudgetTooShort()
      }
    : undefined
  guard?.()
  const team = config.team.map(resolve)
  // 只在这个候选的第一块寻优。之后在所有线程按同一策略继续正式序列。
  const policy = part.policy ?? optimize(config, team, guard)
  const rows: StudySample[] = []
  const totals = part.collectTeam ? team.map(() => ({ turns: 0, ults: 0, damage: 0 })) : undefined
  for (let i = 0; i < count; i++) {
    guard?.()
    const trace = part.orderKeys ? new OrderTrace() : undefined
    const r = run(config, team, policy, start + i, false, false, undefined, guard, undefined, trace)
    const f = r.combat,
      x = r.units[focus]
    if (totals)
      for (let j = 0; j < totals.length; j++) {
        totals[j].turns += r.units[j].turns
        totals[j].ults += r.units[j].ults
        totals[j].damage += r.units[j].damage
      }
    rows.push({
      ...(trace && part.orderKeys ? { order: pickTimes(trace.steps, part.orderKeys) } : {}),
      damage300: r.damage300,
      total: r.total,
      personal: x.damage,
      score: f?.stageScore ?? null,
      clear: f?.clearAV ?? null,
      ...(part.collectOutfit && f ? { remainingHP: f.remainingHP } : {}),
      ...((part.collectTeam || part.collectOutfit) && f && config.encounter?.moc
        ? { spentCycles: f.spentCycles }
        : {}),
      alive: Number(f?.alive ?? true),
      turns: x.turns,
      ults: x.ults,
      breakAV: f?.breakAV ?? null,
      kills: f?.kills ?? 0,
      sp: r.sp,
    })
  }
  if (totals && rows.length) rows[0].teamTotals = totals
  return { rows, policy }
}

// 取舍和分队共用一次计时。前两场始终使用正式编号，便于从导出配置精确重放。
export async function studyTrials(
  budget: RunBudget,
  tasks: StudyOption[],
  { now = () => performance.now(), startTime = now(), progress, workers = 1, execute }: StudyClock,
  minSamples: number,
  screen?: Screen,
) {
  const all = tasks.map((_, i) => i)
  const calls = tasks.map(() => 0)
  const timings = tasks.map(() => 0)
  const end = deadline(budget, startTime)
  const sample = async (i: number, start: number, count: number, endAt: number) => {
    const t = now()
    const { config, focus, policy } = tasks[i]
    const part: StudyPart = {
      config,
      policy,
      focus,
      start,
      count,
      until: performance.timeOrigin + endAt,
    }
    if (tasks[i].collectTeam) part.collectTeam = true
    const value = execute ? await execute(part) : studyBlock(part, () => performance.timeOrigin + now())
    timings[i] += Math.max(0, now() - t)
    calls[i] += count
    tasks[i].policy = value.policy
    return value.rows
  }
  let last = -Infinity
  const options = (label: string) => ({
    workers,
    startTime,
    now,
    onProgress: (done: number, target: number) => {
      const time = now()
      if (time - last < 100 && done > 0 && done < target) return
      last = time
      progress?.(
        (time >= end ? '补足样本' : label) + ' · 每项 ' + Math.floor(done) + ' / ' + target + ' 场',
      )
    },
  })
  const timed = 'seconds' in budget
  let retained = all
  let pilots: StudySample[][] | undefined
  // 限时情况下必须先确保每队在每个环境都有两场可直接比较的结果。
  // 只在还够完整筛一遍时另取独立编号。固定模式直接筛选，再给每个入选项足额场数。
  const before = now()
  const warm =
    timed && screen
      ? await balancedTrials(budget, tasks.length, sample, {
          ...options('各方案试跑'),
          maxSamples: 2,
          minSamples: 2,
        })
      : undefined
  const cost = now() - before
  const warmMs = timings.slice()
  if (screen && (!timed || end - now() > cost)) {
    try {
      const preliminary = await balancedTrials(
        budget,
        tasks.length,
        (i, start, n, endAt) => sample(i, screen.offset + start, n, endAt),
        { ...options('独立初筛'), maxSamples: 2 },
      )
      pilots = preliminary.blocks.map((chunks) => chunks.flat())
      retained = screen.select(pilots)
    } catch (error) {
      // 截止时若初筛矩阵不完整，保留已经齐全的正式样本，不能只筛掉后跑的候选。
      if (!(error instanceof BudgetTooShort) || !warm) throw error
    }
  }
  const initial = warm && {
    samples: warm.samples,
    blocks: retained.map((i) => warm.blocks[i]),
    elapsedMs: retained.reduce((s, i) => s + warmMs[i], 0) / Math.min(workers, retained.length),
  }
  const measured = await balancedTrials(
    budget,
    retained.length,
    (i, start, count, endAt) => sample(retained[i], start, count, endAt),
    { ...options(pilots ? '独立复核' : '同号比较'), initial, minSamples },
  )
  const rows = new Map(retained.map((id, i) => [id, measured.blocks[i].flat()] as const))
  return { rows, pilots, calls, samples: measured.samples, elapsedMs: now() - startTime }
}
