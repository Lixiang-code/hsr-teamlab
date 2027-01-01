import { balancedTrials, softTargets, validBudget, type RunBudget } from './budget'
import { coneConflicts } from './coneAllocation'
import { teamOutfits } from './benchKits'
import { numericEdits, mainEdits } from './editKeys'
import { previewInterval } from './jointRanking'
import type { Lineup } from './lineups'
import { inDamageWindow } from './math'
import { character, configSchema, type Config, type Member } from './model'
import { roleFor } from './relicPlans'
import { equipRecommended, savedKit } from './relics'
import { getStage } from './stages'
import { studyBlock, type StudyClock, type StudySample } from './studyBudget'

export type OutfitGoal = 'best' | 'damage300'
type Rule = 'clear' | 'points' | 'damage'
type RecordSample = Pick<StudySample, 'clear' | 'spentCycles' | 'score' | 'remainingHP' | 'damage300'>
export type OutfitStats = {
  rule: Rule
  n: number
  damage300: number
  alive: number
  win: number
  zero: number
  best: RecordSample
  sample: number
}
export type OutfitRequest = { input: Config; fixed: string[]; goal: OutfitGoal }
type State = { index: number; team: Member[]; stats: OutfitStats }
export type OutfitPreview = { percent: number; samples: number; best?: State }
export type OutfitResult = { states: State[]; samples: number; elapsedMs: number }

const gearEdits = new Set<string>([
  ...numericEdits,
  ...mainEdits,
  'role',
  'set1',
  'set2',
  'planar',
  'budget',
  'panel',
])

// 已改星魂、光锥和初始能量不妨碍试穿遗器，换装始终保留这些字段。
export function protectedGear(m: Member) {
  const fit = m.relicFit
  if (m.mode === 'panel') return '手填面板'
  if (!fit) return '手填属性'
  if (fit.grade === '自定义' || fit.packed || fit.profileGrade) return '自定义词条'
  if (fit.manualMains || m.manualFields?.some((k) => gearEdits.has(k))) return '手改遗器'
  const [one, two, planar] = roleFor(m.id, m.relicRole).sets
  if (m.set1 !== one || m.set2 !== two || m.planar !== planar) return '自选套装'
  if (!savedKit(m)) return '自选属性'
  return ''
}

const role = (m: Member) => m.relicRole ?? 'main'

export function outfitPlan(input: Config, fixed: string[]) {
  const original = input.team.map(role)
  const locks: string[] = input.team.map(protectedGear)
  const line: Lineup = {
    id: 'current',
    name: '当前队伍',
    why: '',
    team: input.team.map((m) => m.id) as Lineup['team'],
    roles: Object.fromEntries(input.team.map((m) => [m.id, role(m)])),
    ex: input.team.filter((m) => m.exRank).map((m) => m.id),
  }
  if (
    !line.team.some(
      (id) => ['丰饶', '存护'].includes(character(id).path) || ['1409', '1503'].includes(id),
    )
  )
    line.style = 'rush'
  const stars = Object.fromEntries(input.team.map((m) => [m.id, m.eidolon ?? 0]))
  const grades = new Set(
    input.team.flatMap((m, i) => {
      const grade = m.relicFit?.grade
      return grade && grade !== '自定义' && !locks[i] ? [grade] : []
    }),
  )
  // 混合档位取候选并集，真正换装时按每个队员自己的预算重建。
  const choices = [...grades].flatMap((grade) => teamOutfits(line, grade, stars))
  for (const [i, m] of input.team.entries()) {
    if (!locks[i] && !choices.some((o) => (o[m.id] ?? 'main') !== role(m))) locks[i] = '无适用分支'
  }
  const plans = new Map([[original.join('/'), original]])
  for (const choice of choices) {
    const keys = input.team.map((m, i) =>
      locks[i] || fixed.includes(m.id) ? role(m) : (choice[m.id] ?? 'main'),
    )
    plans.set(keys.join('/'), keys)
  }
  return { locks, roles: [...plans.values()] }
}

export function outfitConfigs(input: Config, fixed: string[]) {
  const conflicts = coneConflicts(input.team)
  if (conflicts.length) throw Error(conflicts.join('。') + '。遗器试穿保留光锥，请先调整。')
  const { roles } = outfitPlan(input, fixed)
  return roles.map((keys, index) => {
    if (!index) return input
    const team = input.team.map((m, i) => {
      const grade = m.relicFit?.grade
      if (!grade || grade === '自定义' || keys[i] === role(m)) return m
      const relicRole = keys[i] === 'main' ? undefined : keys[i]
      return equipRecommended({ ...m, relicRole }, grade, true)
    })
    return { ...input, team }
  })
}

export function outfitRule(input: Config): Rule {
  const stage = getStage(input.encounter?.challenge)
  if (!input.encounter || stage?.ratingTarget) return 'damage'
  if (stage && !stage.neutral && (stage.mode === 'pf' || stage.mode === 'as')) return 'points'
  return 'clear'
}

export function outfitGoals(input: Config): OutfitGoal[] {
  return outfitRule(input) === 'damage' ? ['damage300', 'best'] : ['best', 'damage300']
}

// 取同一场的完整成绩。不能把最少耗轮与另一场的最快 AV 拼成一条记录。
export function compareRecord(a: RecordSample, b: RecordSample, rule: Rule) {
  if (rule === 'points' && a.score !== b.score)
    return { key: 'score', delta: (a.score ?? 0) - (b.score ?? 0) }
  if (rule !== 'damage') {
    if (a.clear !== null && b.clear !== null) {
      if (a.spentCycles !== b.spentCycles)
        return { key: 'cycles', delta: (b.spentCycles ?? 0) - (a.spentCycles ?? 0) }
      return { key: 'av', delta: b.clear - a.clear }
    }
    if (a.clear !== b.clear) return { key: 'clear', delta: a.clear === null ? -1 : 1 }
    if (a.remainingHP != null && b.remainingHP != null && a.remainingHP !== b.remainingHP)
      return { key: 'hp', delta: b.remainingHP - a.remainingHP }
  }
  return { key: 'peak', delta: a.damage300 - b.damage300 }
}

export function outfitDifference(a: OutfitStats, b: OutfitStats, goal: OutfitGoal) {
  if (goal === 'damage300') return { key: 'damage300', delta: a.damage300 - b.damage300 }
  return compareRecord(a.best, b.best, a.rule)
}

// 每块只保留累计指标及最佳样本编号。0T 与通关比例均不参与最佳成绩排序。
export function addSamples(stats: OutfitStats, rows: (RecordSample & { alive: number })[]) {
  for (const row of rows) {
    const win = row.clear !== null
    const zero =
      row.clear !== null &&
      (row.spentCycles === undefined ? inDamageWindow(row.clear) : row.spentCycles === 0)
    if (!stats.n || compareRecord(row, stats.best, stats.rule).delta > 0) {
      const { clear, spentCycles, score, remainingHP, damage300 } = row
      stats.best = { clear, spentCycles, score, remainingHP, damage300 }
      stats.sample = stats.n
    }
    stats.n++
    stats.damage300 += (row.damage300 - stats.damage300) / stats.n
    stats.alive += (row.alive - stats.alive) / stats.n
    stats.win += (Number(win) - stats.win) / stats.n
    stats.zero += (Number(zero) - stats.zero) / stats.n
  }
}

export function outfitStats(rows: StudySample[], rule: Rule = 'clear'): OutfitStats {
  const stats: OutfitStats = {
    rule,
    n: 0,
    damage300: 0,
    alive: 0,
    win: 0,
    zero: 0,
    sample: 0,
    best: { clear: null, score: null, damage300: 0 },
  }
  addSamples(stats, rows)
  return stats
}

export function outfitOrder(states: State[], goal: OutfitGoal) {
  return [...states].sort((a, b) => outfitDifference(b.stats, a.stats, goal).delta || a.index - b.index)
}

export async function searchOutfits(
  { input, goal, fixed }: OutfitRequest,
  budget: RunBudget,
  clock: StudyClock & { preview?: (value: OutfitPreview) => void } = {},
): Promise<OutfitResult> {
  if (!validBudget(budget) || ('samples' in budget && budget.samples !== 1000))
    throw Error('请选择限时或固定千场。')
  const now = clock.now ?? (() => performance.now())
  const startTime = clock.startTime ?? now()
  if (!outfitGoals(input).includes(goal)) throw Error('此环境不支持当前目标。')
  const configs = outfitConfigs(configSchema.parse(input), fixed)
  if (configs.length < 2) throw Error('没有可以与原配比较的分支。')
  const rule = outfitRule(input)
  const states = configs.map(({ team }, index) => ({ index, team, stats: outfitStats([], rule) }))
  const policies = configs.map((): ReturnType<typeof studyBlock>['policy'] | undefined => undefined)
  let last = startTime
  let percent = 0
  const result = await balancedTrials(
    budget,
    configs.length,
    async (index, start, count, endAt) => {
      const part = {
        config: configs[index],
        focus: 0,
        collectOutfit: true,
        policy: policies[index],
        start,
        count,
        until: performance.timeOrigin + endAt,
      }
      const value = clock.execute
        ? await clock.execute(part)
        : studyBlock(part, () => performance.timeOrigin + now())
      policies[index] = value.policy
      return value.rows
    },
    {
      now,
      startTime,
      workers: clock.workers,
      minSamples: softTargets.study,
      // 仅接收所有方案都完成的连续样本块，避免先算完的队伍进入不公平对比。
      commit: (index, chunk) => addSamples(states[index].stats, chunk),
      onProgress: (done, target) => {
        const time = now()
        if (!clock.preview || time - last < previewInterval) return
        last = time
        percent = Math.max(percent, Math.min(99, Math.floor((100 * done) / target)))
        const samples = states[0].stats.n
        const leader = samples ? outfitOrder(states, goal)[0] : undefined
        clock.preview({ percent, samples, best: leader && { ...leader, stats: { ...leader.stats } } })
      },
    },
  )
  return { states, samples: result.samples, elapsedMs: result.elapsedMs }
}
