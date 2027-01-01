// 对一个已经完成的实关配置独立搜索，绝不将分支加入智能打法的训练维度。
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Config, type Unit, resolve } from '../src/engine/model'
import { tacticStage, type Tactic } from '../src/engine/tactic'
import { entryLink, linkedEntry } from '../src/engine/opening'
import { proposeTactics } from '../src/engine/tacticCandidates'
export { proposeTactics }
import { TacticTrace } from '../src/engine/tacticBattle'
import { benchGrades, benchSamples, prepareParty } from '../src/engine/teamBench'
import { lineupById, type Lineup } from '../src/engine/lineups'
import { sameOutfit, teamOutfits, validOrderFields } from '../src/engine/benchKits'
import { optimisticConfig } from '../src/engine/optimistic'
import { run, optimize } from '../src/engine/rotation'
import { publishedTargets } from '../src/engine/seasonTargets'
import { seasonOrder } from '../src/engine/seasonRanking'
import { kingRounds } from '../src/engine/challengeKing'
import { orderKey, orderBest, orderPriority, better, type OrderTask } from './boardOrder'
import { pilotCount, rollSchema, type Shot } from './boardRound'

export const tacticSchema = 'tactic-2/' + rollSchema
export const tacticPlanFile = 'tactic-plan.json'
export const tacticCacheFile = 'tactic-cache.json'
export const tacticRunLimit = 12
export type TacticTask = OrderTask & { substitute?: OrderTask['roles'] }
export type TacticPlanFile = { jobId: string; schema: string; tasks: TacticTask[] }
type Probe = { tactic: Tactic; shots: Shot[] }
export type TacticRecord = {
  runs: number
  skipped?: string
  corrected?: Shot
  winner?: Probe & { optimistic: Shot }
}
type Search = TacticRecord & { probes?: Probe[] }
export type TacticCache = { schema: string; records: Record<string, TacticRecord> }
export function getTacticCache(dir: string): TacticCache {
  const file = join(dir, tacticCacheFile)
  if (existsSync(file)) {
    const c = JSON.parse(readFileSync(file, 'utf8'))
    if (
      c?.schema === tacticSchema &&
      c.records &&
      typeof c.records === 'object' &&
      !Array.isArray(c.records)
    )
      return c
  }
  return { schema: tacticSchema, records: {} }
}
export function saveTacticPlan(dir: string, plan: TacticPlanFile) {
  const file = join(dir, tacticPlanFile),
    data = JSON.stringify(plan) + '\n'
  if (existsSync(file) && readFileSync(file, 'utf8') === data) return
  const tmp = file + '.' + process.pid + '.tmp'
  writeFileSync(tmp, data)
  renameSync(tmp, file)
}
export function tacticKey(line: Lineup, t: Omit<TacticTask, 'key' | 'rank'>) {
  return orderKey(line, {
    ...t,
    replay: JSON.stringify([
      tacticSchema,
      ...(entryLink(line.team) ? ['opening-v1'] : []),
      t.replay,
      t.substitute && Object.entries(t.substitute).sort(),
    ]),
  })
}

const targets = new Map(publishedTargets().map((t) => [t.id, t]))
export function solveTactics(
  c: Config,
  units: Unit[],
  sample = 0,
  priority?: number[],
  standby?: Config,
): Search {
  const stage = tacticStage(c)!,
    target = targets.get(stage)
  if (
    !target ||
    c.strategy !== 'auto' ||
    c.tactic ||
    !Number.isInteger(sample) ||
    sample < 0 ||
    sample >= benchSamples
  )
    throw Error('操作优化需要当前实关的自动基线')
  let policy = optimize(c, units)
  let runs = 0
  function trial(i: number, tactic?: Tactic, trace?: TacticTrace, optimistic = false): Shot {
    if (++runs > tacticRunLimit) throw Error('操作复核超过单项预算')
    const input = tactic ? { ...c, tactic } : c
    const r = run(
      optimistic ? optimisticConfig(input) : input,
      units,
      policy,
      i,
      false,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      trace,
    )
    const f = r.combat!,
      av = f.clearAV
    return {
      sample: i,
      bestAV: av,
      bestTurn:
        av === null
          ? null
          : target!.mode === 'moc'
            ? f.spentCycles
            : target!.mode === 'king'
              ? kingRounds(av)
              : null,
      score: f.stageScore ?? null,
      damage300: r.damage300,
      intact: f.alive,
      wipe: f.defeat,
      kills: f.kills,
    }
  }
  let trace = new TacticTrace()
  const base = trial(sample, undefined, trace)
  const value = orderPriority(stage, base)
  if (priority && (better(priority, value) || better(value, priority))) {
    // 旧规则成绩不可混入新样本。只先补同配装的五场基准，由下一次发布独立提名。
    const six = Array.from({ length: benchSamples }, (_, i) => (i === sample ? base : trial(i)))
    return { runs, skipped: 'baseline', corrected: orderBest(stage, six) }
  }
  let reference = base
  if (standby) {
    // 深度试探仅追加一个当前档内已登记的换装，不接受上档装备或额外金数。
    if (
      standby.strategy !== 'auto' ||
      standby.tactic ||
      tacticStage(standby) !== stage ||
      standby.encounter?.challengeChoice !== c.encounter?.challengeChoice ||
      standby.team.some((m, i) => m.id !== c.team[i].id)
    )
      throw Error('备用配置与基线不匹配')
    c = standby
    units = c.team.map(resolve)
    policy = optimize(c, units)
    trace = new TacticTrace()
    reference = trial(sample, undefined, trace)
  }
  const candidates = proposeTactics(c, units, trace, policy.carry).slice(0, standby ? 2 : 3)
  const opening = linkedEntry(c)
  if (opening) {
    // 借用原有操作试探的最后一个名额，保持每项复核的总预算不变。
    if (candidates.length === (standby ? 2 : 3)) candidates.pop()
    candidates.push({
      v: 1,
      stage,
      team: c.team.map((m) => m.id),
      choice: c.encounter?.challengeChoice,
      aim: 'auto',
      window: 'none',
      at: 1,
      hold: [],
      opening,
    })
  }
  if (!candidates.length) return { runs, skipped: 'no-window' }
  // 与正式配装初筛复用同一批编号。基线最佳场只校验版本，不用于选择有利随机数。
  const probes = candidates.map((tactic) => {
    const seen = new TacticTrace()
    const shots = Array.from({ length: pilotCount }, (_, i) => trial(i, tactic, seen))
    return { tactic, shots, changed: seen.changed, links: seen.links, best: orderBest(stage, shots) }
  })
  // 分场未过时，鼓励能推进机制、清掉更多敌人的分支。已过按正式评分比较。
  const selected = probes
    .filter((p) => p.changed)
    .sort((a, b) => {
      if (a.best.bestAV === null && b.best.bestAV === null)
        return b.links - a.links || b.best.kills - a.best.kills || seasonOrder(target, a.best, b.best)
      return seasonOrder(target, a.best, b.best)
    })[0]
  if (!selected) return { runs, probes, skipped: 'unchanged' }
  const tactic = selected.tactic
  const shots = Array.from(
    { length: benchSamples },
    (_, i) => selected.shots.find((s) => s.sample === i) ?? trial(i, tactic),
  )
  const best = orderBest(stage, shots)
  if (seasonOrder(target, best, base) >= 0 || seasonOrder(target, best, reference) >= 0)
    return { runs, probes, skipped: 'not-better' }
  const optimistic = trial(best.sample, tactic, undefined, true)
  return { runs, probes, winner: { tactic, shots, optimistic } }
}
export function evaluateTactic(task: TacticTask): TacticRecord {
  const line = lineupById.get(task.id),
    grade = benchGrades[task.tier]
  if (
    !line ||
    !grade ||
    tacticKey(line, task) !== task.key ||
    !task.priority?.length ||
    !task.priority.every(Number.isFinite)
  )
    throw Error('操作计划与名册不一致')
  const { $order, ...plain } = task.roles
  if (
    ($order !== undefined && !validOrderFields(line, task.roles)) ||
    !teamOutfits(line, grade).some((o) => sameOutfit(line.team, o, plain))
  )
    throw Error('操作计划配装无效')
  if (
    task.substitute &&
    !teamOutfits(line, grade).some((o) => sameOutfit(line.team, o, task.substitute!))
  )
    throw Error('未登记的备用装')
  const standby = task.substitute
    ? prepareParty({ ...line, roles: task.substitute }, grade)(task.stage, task.choice)
    : undefined
  const c = prepareParty({ ...line, roles: task.roles }, grade)(task.stage, task.choice)
  const { probes, ...record } = solveTactics(
    c,
    c.team.map(resolve),
    task.sample,
    task.priority,
    standby,
  )
  return record
}
