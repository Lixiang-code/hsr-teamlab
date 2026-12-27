// 候选来自人工定义的配装取舍，筛选样本与最终复核分离，结果可按配置单独复算。
import { version, type Config } from './model'
import { stageSetup } from './stageSetup'
import { asConfig, demoBase, type Decision } from './choices'
import { getStage } from './stages'
import { stats } from './analysis'
import { softTargets, type RunBudget } from './budget'
import {
  studyTrials,
  studyBlock,
  type StudySample as Sample,
  type StudyClock,
  type StudyOption,
} from './studyBudget'

export type Goal = 'damage300' | 'total' | 'progress' | 'survival' | 'personal'
export type Scenario = { stage: string; choice?: string }
export type SearchRequest = {
  decision: Decision
  scenes: Scenario[]
  input: Config
  goal: Goal
  prune: boolean
}
const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
const conditional = (a: (number | null)[]) => {
  const v = a.filter((x) => x !== null)
  return v.length ? avg(v) : null
}
export function summary(samples: Sample[]) {
  const scores = samples.map((x) => x.score)
  return {
    n: samples.length,
    damage300: avg(samples.map((x) => x.damage300)),
    total: avg(samples.map((x) => x.total)),
    personal: avg(samples.map((x) => x.personal)),
    alive: avg(samples.map((x) => x.alive)),
    win: avg(samples.map((x) => Number(x.clear !== null))),
    turns: avg(samples.map((x) => x.turns)),
    ults: avg(samples.map((x) => x.ults)),
    kills: avg(samples.map((x) => x.kills)),
    sp: avg(samples.map((x) => x.sp)),
    score: conditional(scores),
    breakAV: conditional(samples.map((x) => x.breakAV)),
    clearAV: conditional(samples.map((x) => x.clear)),
  }
}
type Summary = ReturnType<typeof summary>
function order(m: Summary, goal: Goal) {
  if (goal === 'progress') return [m.score ?? 0, m.win, m.alive, -(m.clearAV ?? 1e6), m.damage300]
  if (goal === 'survival') return [m.alive, m.win, m.score ?? 0, m.damage300]
  return [m[goal], m.alive, m.win, -(m.clearAV ?? 1e6)]
}
function rank(x: Summary, y: Summary, goal: Goal) {
  const left = order(x, goal),
    right = order(y, goal)
  for (const [i, val] of left.entries()) if (Math.abs(val - right[i]) > 1e-7) return right[i] - val
  return 0
}
// 双侧 95% 的 Student t 分位。小样本按自由度查表，较大样本用正态分位的渐近展开。
const critical = [
  0, 12.706205, 4.302653, 3.182446, 2.776445, 2.570582, 2.446912, 2.364624, 2.306004, 2.262157,
  2.228139, 2.200985, 2.178813, 2.160369, 2.144787, 2.13145, 2.119905, 2.109816, 2.100922, 2.093024,
  2.085963, 2.079614, 2.073873, 2.068658, 2.063899, 2.059539, 2.055529, 2.051831, 2.048407, 2.04523,
  2.042272,
]
export function critical95(df: number) {
  if (df < critical.length) return critical[df]
  const z = 1.959963984540054
  return (
    z +
    (z ** 3 + z) / (4 * df) +
    (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2) +
    (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * df ** 3)
  )
}
function paired(xs: Sample[], base: Sample[], goal: Goal) {
  const field =
    goal === 'progress'
      ? base[0].score !== null
        ? 'score'
        : 'win'
      : goal === 'survival'
        ? 'alive'
        : goal
  const value = (x: Sample) => (field === 'win' ? Number(x.clear !== null) : x[field]!)
  const diffs = xs.map((x, i) => value(x) - value(base[i]))
  const s = stats(diffs),
    b = avg(base.map(value))
  const same = xs.flatMap((x, i) =>
    x.clear == null || base[i].clear == null ? [] : [base[i].clear! - x.clear],
  )
  const proportion = field === 'alive' || field === 'win'
  return {
    field,
    mean: s.mean,
    percent: b > 0 && !proportion ? (100 * s.mean) / b : null,
    // 仅连续指标提供小样本配对 t 区间。通关率/存活率直接提供配对胜负次数。
    margin:
      proportion || xs.length < 2 ? null : (s.sd * critical95(xs.length - 1)) / Math.sqrt(xs.length),
    better: diffs.filter((x) => x > 1e-7).length,
    worse: diffs.filter((x) => x < -1e-7).length,
    both: same.length,
    saved: same.length ? avg(same) : null,
  }
}
export type Candidate = Summary & {
  index: number
  label: string
  config: Config
  diff: ReturnType<typeof paired> | null
}
export type ResultSet = {
  stage: string
  choice?: string
  rows: Candidate[]
  screened: { index: number; label: string; pilot: Summary }[]
  simulations: number
  pilotStart?: number
  pilotSamples?: number
}
export type SearchResult = {
  version: string
  goal: Goal
  results: ResultSet[]
  budget?: RunBudget
  elapsedMs?: number
  screeningSkipped?: boolean
}
export const validationSize = 12
function prepare(q: SearchRequest, progress?: (v: string) => void) {
  const { decision: d, scenes, goal } = q
  if (scenes.length < 1 || scenes.length > 4 || d.options.length < 2 || d.options.length > 6)
    throw Error('可同时比较 1 至 4 个环境、2 至 6 套方案。')
  return scenes.map(({ stage, choice }) => {
    const title = getStage(stage)?.name ?? '当前环境'
    const prepared = d.options.map((o, index) => {
      const initial =
        stage === 'current' || d.key === 'user' || d.key === 'effects'
          ? q.input
          : { ...demoBase(), strategy: q.input.strategy, seed: q.input.seed }
      const c = asConfig({ ...initial, samples: validationSize }, o)
      const config =
        stage === 'current'
          ? o.choice
            ? { ...c, encounter: { ...c.encounter!, challengeChoice: o.choice } }
            : c
          : stageSetup(c, stage, o.choice ?? choice)
      if (
        !config.encounter &&
        (d.axis === '奇缘开关' || d.axis === '奇缘星魂' || d.key.startsWith('ex-'))
      )
        throw Error('比较奇缘星魂请使用战斗场景。固定单靶不结算独立追击和神君。')
      const subject = d.options[0].team[d.slot].id
      const focus = d.axis === '相邻站位' ? config.team.findIndex((x) => x.id === subject) : d.slot
      progress?.(title + ' · 设定策略 · ' + o.label)
      const option: StudyOption = { config, focus }
      return { index, label: o.label, ...option }
    })
    if ((goal === 'progress' || goal === 'survival') && !prepared[0].config.encounter)
      throw Error('固定单靶没有通关和生存条件，请改选伤害目标。')
    return { stage, choice, prepared }
  })
}
type Prepared = ReturnType<typeof prepare>[number]
const pilotStart = 600000
function shortlist({ prepared }: Prepared, samples: Sample[][], goal: Goal) {
  const pilots = prepared
    .map(({ index, label }) => ({ index, label, pilot: summary(samples[index]) }))
    .sort((a, b) => rank(a.pilot, b.pilot, goal))
  const leader = pilots.find((p) => p.index !== 0)!
  // 保留基准、排首位的备选及所有同分项。
  const excluded = pilots.filter((p) => p.index !== 0 && rank(p.pilot, leader.pilot, goal) > 0)
  return {
    retained: prepared.filter((p) => !excluded.some((v) => v.index === p.index)),
    screened: excluded,
  }
}
function groupResult(
  stage: Scenario,
  selected: ReturnType<typeof shortlist>,
  values: Sample[][],
  goal: Goal,
  simulations: number,
): ResultSet {
  const rows = selected.retained.map(({ index, label, config }, i) => ({
    index,
    label,
    config: { ...config, samples: values[i].length },
    ...summary(values[i]),
    diff: index ? paired(values[i], values[0], goal) : null,
  }))
  rows.sort((a, b) => rank(a, b, goal))
  return { ...stage, rows, screened: selected.screened, simulations }
}
// 服务端、固定案例与旧版复算继续采用原三场初筛和十二场复核。
export function search(q: SearchRequest, progress?: (v: string) => void): SearchResult {
  const results = prepare(q, progress).map((group) => {
    const { stage, choice, prepared } = group
    const screen = q.prune && prepared.length >= 4
    function take(p: (typeof prepared)[number], start: number, count: number) {
      progress?.((start ? '初筛' : '复核') + ' · ' + p.label)
      const result = studyBlock({ ...p, start, count, until: Infinity })
      p.policy = result.policy
      return result.rows
    }
    const selected = screen
      ? shortlist(
          group,
          prepared.map((p) => take(p, pilotStart, 3)),
          q.goal,
        )
      : { retained: prepared, screened: [] }
    return groupResult(
      { stage, choice },
      selected,
      selected.retained.map((p) => take(p, 0, validationSize)),
      q.goal,
      (screen ? prepared.length * 3 : 0) + selected.retained.length * validationSize,
    )
  })
  return { version, goal: q.goal, results }
}

export async function searchWithBudget(
  q: SearchRequest,
  budget: RunBudget,
  clock: StudyClock = {},
): Promise<SearchResult> {
  const { now = () => performance.now() } = clock
  const startTime = clock.startTime ?? now()
  clock.progress?.('准备候选策略')
  const groups = prepare(q)
  const count = q.decision.options.length
  const screen = q.prune && count >= 4
  const chosen = groups.map((group) => ({
    retained: group.prepared,
    screened: [] as ResultSet['screened'],
  }))
  // 不按环境拆预算。所有环境和候选在同一个计时器里配对，包含初筛和正式复核。
  const measured = await studyTrials(
    budget,
    groups.flatMap((g) => g.prepared),
    { ...clock, startTime },
    softTargets.study,
    screen
      ? {
          offset: pilotStart,
          select: (pilots) =>
            groups.flatMap((group, j) => {
              const start = j * count
              const retained = shortlist(group, pilots.slice(start, start + count), q.goal)
              chosen[j] = retained
              return retained.retained.map((p) => start + p.index)
            }),
        }
      : undefined,
  )
  const results = groups.map(({ stage, choice }, i) => {
    const start = i * count,
      selected = chosen[i]
    const values = selected.retained.map((p) => measured.rows.get(start + p.index)!)
    const simulations = measured.calls.slice(start, start + count).reduce((a, b) => a + b, 0)
    return {
      ...groupResult({ stage, choice }, selected, values, q.goal, simulations),
      ...(measured.pilots ? { pilotStart, pilotSamples: 2 } : {}),
    }
  })
  return {
    version,
    goal: q.goal,
    results,
    budget,
    elapsedMs: now() - startTime,
    screeningSkipped: screen && !measured.pilots,
  }
}
