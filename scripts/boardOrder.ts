// 配速只对当期正式赢家作局部探索。原始记录、装配编号和六场分母不变。
// 缓存包括没有找到提升的项，不能因为发布批次或名次变化而把它们再跑一遍。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { orderToken } from '../src/engine/boardOrderGear'
import { type Outfit, sameOutfit, teamOutfits } from '../src/engine/benchKits'
import { lineupById, type Lineup } from '../src/engine/lineups'
import { character } from '../src/engine/model'
import {
  benchModes,
  sprintModes,
  benchGrades,
  benchSamples,
  benchSeed,
  buildParty,
} from '../src/engine/teamBench'
import { orderPoints, stepKeys, type OrderPair } from '../src/engine/orderPoints'
import { OrderTrace } from '../src/engine/orderTrace'
import { proposeOrders } from '../src/engine/orderStudy'
import { seasonOrder } from '../src/engine/seasonRanking'
import { publishedTargets } from '../src/engine/seasonTargets'
import { EPS } from '../src/engine/math'
import { rollSchema, shot, type Shot } from './boardRound'
import { sprintTrial } from './boardAggregate'

export const orderSchema = 'order-1/' + rollSchema
export const orderPlanFile = 'order-plan.json'
export const orderCacheFile = 'order-cache.json'
export const orderRunLimit = 18
export type OrderTask = {
  key: string
  id: string
  tier: number
  stage: string
  roles: Outfit
  choice?: string
  rank: number
  sample?: number
  priority?: number[]
  replay?: string
}
export type OrderPlanFile = { jobId: string; schema: string; tasks: OrderTask[] }
export type OrderRecord = {
  runs: number
  winner?: { roles: Outfit; shots: Shot[]; optimistic?: Shot }
  skipped?: string
}
export type OrderCache = { schema: string; records: Record<string, OrderRecord> }

export function getOrderCache(dir: string): OrderCache {
  const path = join(dir, orderCacheFile)
  if (existsSync(path)) {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    if (
      data.schema === orderSchema &&
      data.records &&
      typeof data.records === 'object' &&
      !Array.isArray(data.records)
    )
      return data
  }
  return { schema: orderSchema, records: {} }
}
export function saveOrderPlan(dir: string, plan: OrderPlanFile) {
  const path = join(dir, orderPlanFile),
    content = JSON.stringify(plan) + '\n'
  if (existsSync(path) && readFileSync(path, 'utf8') === content) return
  const tmp = path + '.' + process.pid + '.tmp'
  writeFileSync(tmp, content)
  renameSync(tmp, path)
}
export function orderKey(line: Lineup, t: Omit<OrderTask, 'rank' | 'key'>) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        orderSchema,
        benchSeed,
        benchSamples,
        line.team,
        line.ex,
        t.id,
        t.tier,
        t.stage,
        t.choice,
        t.sample,
        t.priority,
        t.replay,
        Object.entries(t.roles).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      ]),
    )
    .digest('hex')
    .slice(0, 32)
}

// 各项从高到低比较。用同一场的得分、通关、轮次和耗时，不能拼接最优数值。
const targets = new Map(publishedTargets().map((t) => [t.id, t]))
export function orderMetric(stage: string) {
  if (benchModes.some((id) => id === stage)) return 'damage'
  if (sprintModes.some((id) => id === stage)) return 'sprint'
  const target = targets.get(stage)
  if (!target) throw Error('未登记的配速目标 ' + stage)
  return target.mode
}
export function orderPriority(
  stage: string,
  r: Pick<Shot, 'bestAV' | 'bestTurn' | 'score' | 'damage300' | 'progress'>,
) {
  const mode = orderMetric(stage)
  const cleared = r.bestAV != null
  if (mode === 'damage') return [r.damage300]
  if (mode === 'sprint') return [Number(cleared), cleared ? -r.bestAV! : (r.progress ?? 0)]
  return [
    mode === 'pf' || mode === 'as' ? (r.score ?? 0) : 0,
    Number(cleared),
    mode === 'moc' && cleared ? -(r.bestTurn ?? Infinity) : 0,
    cleared ? -r.bestAV! : r.damage300,
  ]
}
export function better(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i]
    if (Math.abs(d) > Math.max(EPS, Math.max(Math.abs(a[i]), Math.abs(b[i])) * 128 * Number.EPSILON))
      return d > 0
  }
  return false
}
export function orderBest(stage: string, shots: Shot[]) {
  // 比配装时容忍浮点误差，但选回放编号必须和正式速通榜完全一致。
  // 不能让仓库技用另一场的乐观预估，导致整队的角色贡献缺失。
  if (sprintModes.some((id) => id === stage)) {
    const { sample } = sprintTrial(shots)
    // 老版短窗全败时没有进度，和 projectedSample 一样沿用首场。
    return sample === undefined ? shots[0] : shots.find((r) => r.sample === sample)!
  }
  const t = targets.get(stage)
  return shots.reduce((a, b) =>
    (t ? seasonOrder(t, b, a) < 0 : better(orderPriority(stage, b), orderPriority(stage, a))) ? b : a,
  )
}
export function resultPriority(stage: string, shots: Shot[]) {
  return orderMetric(stage) === 'damage'
    ? [shots.reduce((n, r) => n + r.damage300, 0) / shots.length]
    : orderPriority(stage, orderBest(stage, shots))
}

export async function evaluateOrder(task: OrderTask, play = shot): Promise<OrderRecord> {
  const { stage, roles, id, tier: g, choice, priority, sample = 0 } = task
  const line = lineupById.get(id)
  if (
    !line ||
    !benchGrades[g] ||
    roles.$order ||
    orderKey(line, task) !== task.key ||
    !Number.isInteger(sample) ||
    sample < 0 ||
    sample >= benchSamples ||
    !priority?.every(Number.isFinite) ||
    !teamOutfits(line, benchGrades[g]).some((o) => sameOutfit(line.team, o, roles))
  )
    throw Error('配速任务与名册不匹配 ' + id)
  let runs = 0
  const trial = (fit: Outfit, at: number, optimistic = false, trace?: OrderTrace) => {
    if (++runs > orderRunLimit) throw Error('配速探索超出单项上限')
    return play(line, g, fit, stage, at, choice, optimistic, undefined, undefined, trace)
  }
  const trace = new OrderTrace()
  const control = trial(roles, sample, false, trace)
  const mode = orderMetric(stage)
  // 速通与实关使用正式最佳样本号。若不同引擎无法重现该成绩，停止本项，不能拿新版配速覆盖旧版基线。
  if (mode !== 'damage') {
    const measured = orderPriority(stage, control)
    if (better(measured, priority) || better(priority, measured)) return { runs, skipped: 'baseline' }
  }
  const points = orderPoints(
    trace.steps,
    line.team.map((id) => character(id).name),
    { scope: 'all' },
  )
  if (!points.length) return { runs, skipped: 'no-crossing' }
  const config = buildParty({ ...line, roles }, stage, benchGrades[g])
  const candidates = proposeOrders(config, points, task.replay ? 3 : 4)
  if (!candidates.length) return { runs, skipped: 'no-gear' }
  const baselineTrace = new OrderTrace()
  const optimistic = trial(roles, sample, true, baselineTrace)
  const reference = orderPriority(stage, optimistic)
  const positions = (t: OrderTrace) => new Map(stepKeys(t.steps).map((key, i) => [key, i]))
  const predicted = positions(baselineTrace)
  const confirmed = positions(trace)
  // 对每份行动轴只建一次索引。原先较晚行动的角色抢先结束战斗时，原先较早行动的敌人可能不再出手。
  function crossed(
    before: Map<string, number>,
    after: Map<string, number>,
    pairs: OrderPair[],
    end?: number | null,
  ) {
    return pairs.some(({ keys: [a, b], kind, firstAV }) => {
      const i = before.get(a),
        j = before.get(b),
        x = after.get(a),
        y = after.get(b)
      if (i === undefined || j === undefined || i >= j || y === undefined) return false
      if (x !== undefined) return y < x
      return kind === 'enemy' && a.includes(':e:') && end != null && end < firstAV
    })
  }
  const probes = candidates
    .map((c, index) => {
      const fit = { ...roles, $order: orderToken(c.fit.member.id, c.fit.delta) }
      const probe = new OrderTrace()
      const result = trial(fit, sample, true, probe)
      const value = orderPriority(stage, result)
      const steps = positions(probe)
      return {
        fit,
        index,
        value,
        sequence: [...steps.keys()].join('|'),
        flipped: crossed(predicted, steps, c.pairs, result.bestAV),
      }
    })
    .sort(
      (a, b) =>
        Number(b.flipped) - Number(a.flipped) ||
        (better(a.value, b.value) ? -1 : better(b.value, a.value) ? 1 : 0),
    )
  // 同一乐观行动序列只占一个优先名额，仍可在乐观失真时复核同组另一种换装。
  const seen = new Set<string>()
  const ordered = probes.filter((p) => {
    if (seen.has(p.sequence)) return false
    seen.add(p.sequence)
    return true
  })
  const audit = Number.parseInt(task.key.slice(0, 6), 16) % 10 === 0
  const unreliable = better(orderPriority(stage, control), reference)
  const eligible = ordered.filter((x) => x.flipped || better(x.value, reference))
  const contenders = eligible.slice(0, 2)
  if (!contenders.length) contenders.push(ordered[0])
  if (audit || unreliable) {
    const spare = probes.find((x) => !contenders.includes(x))
    if (spare && contenders.length < 2) contenders.push(spare)
  }
  // 对比原赢家样本。先确认真实换序，再决定哪套值得补齐五场。未晋级的试跑不会进入任何正式统计。
  const finalists = contenders
    .flatMap((c) => {
      const real = new OrderTrace()
      const first = trial(c.fit, sample, false, real)
      if (!crossed(confirmed, positions(real), candidates[c.index].pairs, first.bestAV)) return []
      return [{ ...c, first, actual: orderPriority(stage, first) }]
    })
    .sort((a, b) => (better(a.actual, b.actual) ? -1 : better(b.actual, a.actual) ? 1 : 0))
  let best = priority
  let winner: OrderRecord['winner']
  for (const [i, c] of finalists.entries()) {
    // 初试落后也可能靠别的样本提分。首套未赢时保留改变了结果的另一条轴，避免同号差就误剪。
    const redundant = winner || !better(finalists[0].actual, c.actual)
    if (
      i &&
      redundant &&
      !audit &&
      !unreliable &&
      !better(c.actual, orderPriority(stage, control)) &&
      !better(c.value, reference)
    )
      continue
    const shots = Array.from({ length: benchSamples }, (_, i) =>
      i === sample ? c.first : trial(c.fit, i),
    )
    const value = resultPriority(stage, shots)
    if (better(value, best)) {
      winner = { roles: c.fit, shots }
      best = value
    }
  }
  if (winner && task.replay) {
    // 独立规则的节点不会由通用乐观守护进程补测。为它留出同号补测预算。
    winner.optimistic = trial(winner.roles, orderBest(stage, winner.shots).sample, true)
  }
  return winner ? { runs, winner } : { runs, skipped: 'not-better' }
}
