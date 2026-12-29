// 每个目标固定一个账号假设，六场一起比较。正式榜不拼接不同叠影的最佳场。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Outfit } from '../src/engine/benchKits'
import type { Lineup } from '../src/engine/lineups'
import type { StageRecord } from '../src/engine/seasonRanking'
import { retained } from '../src/engine/seasonLife'
import { publishedTargets } from '../src/engine/seasonTargets'
import type { Tactic } from '../src/engine/tactic'
import { benchGrades, benchSamples, benchSeed } from '../src/engine/teamBench'
import type { WarehouseChoice, WarehouseResult } from '../src/engine/warehouse'
import { better, orderBest, orderMetric, resultPriority } from './boardOrder'
import { rollSchema, shot, type PassiveTrial, type Shot } from './boardRound'

export const warehouseVersion = 'warehouse-1/' + rollSchema
export const warehousePlanFile = 'warehouse-plan.json'
export const warehouseCacheFile = 'warehouse-cache.json'
export const warehouseRunLimit = 5 * benchSamples + 1
export type PassiveInput = {
  line: Pick<Lineup, 'id' | 'team' | 'ex'>
  g: number
  stage: string
  roles: Outfit
  choice?: string
  tactic?: Tactic
  engine?: string
  // 低、中、高配需要与已发布的正式成绩核对。顶配直接重测。
  base?: StageRecord
}
export type WarehouseTask = PassiveInput & { key: string }
export type WarehouseRecord = {
  runs: number
  skipped?: 'stale' | 'not-qualified'
  winner?: { choice: WarehouseChoice; shots: Shot[]; optimistic: Shot }
  extra?: WarehouseResult[]
}
export type WarehousePlan = { schema: string; jobId: string; tasks: WarehouseTask[] }
type WarehouseCache = { schema: string; records: Record<string, WarehouseRecord> }
export function getWarehouseCache(dir: string): WarehouseCache {
  const file = join(dir, warehouseCacheFile)
  if (existsSync(file)) {
    const c = JSON.parse(readFileSync(file, 'utf8'))
    if (
      c?.schema === warehouseVersion &&
      c.records &&
      typeof c.records === 'object' &&
      !Array.isArray(c.records)
    )
      return c
  }
  return { schema: warehouseVersion, records: {} }
}
export function saveWarehousePlan(dir: string, plan: WarehousePlan) {
  const path = join(dir, warehousePlanFile)
  const data = JSON.stringify(plan) + '\n'
  if (existsSync(path) && readFileSync(path, 'utf8') === data) return
  const temp = path + '.' + process.pid + '.tmp'
  writeFileSync(temp, data)
  renameSync(temp, path)
}
export function warehouseTask(input: PassiveInput): WarehouseTask {
  const { line, g, stage, roles, choice, tactic, engine, base } = input
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        warehouseVersion,
        benchSeed,
        benchSamples,
        line.id,
        line.team,
        line.ex,
        g,
        stage,
        Object.entries(roles).sort(),
        choice,
        tactic,
        engine,
        base,
      ]),
    )
    .digest('hex')
    .slice(0, 32)
  return { ...input, key }
}
const targets = new Map(publishedTargets().map((t) => [t.id, t]))
const samples = Array.from({ length: benchSamples }, (_, i) => i)
export function evaluateWarehouse(task: WarehouseTask, play = shot): WarehouseRecord {
  const { g, stage, roles, tactic, choice, base } = task
  const grade = benchGrades[g]
  const top = grade === '极高'
  const target = targets.get(stage)
  if (task.key !== warehouseTask(task).key || !grade || (!top && (!target || !base)))
    throw Error('仓库技计划已过期或缺少正式基准')
  const line = { ...task.line, name: task.line.id, why: '' }
  const fielded = line.team.includes('1511')
  let runs = 0
  function trial(options: Partial<WarehouseChoice>, sample: number, optimistic = false) {
    if (++runs > warehouseRunLimit) throw Error('仓库技试算超出上限')
    const probe: PassiveTrial = { choice: options, seen: new Set(), tactic }
    const result = play(
      line,
      g,
      roles,
      stage,
      sample,
      choice,
      optimistic,
      undefined,
      undefined,
      undefined,
      probe,
    )
    return { seen: probe.seen, result }
  }
  if (top) {
    // 先在月茧与防火墙同时生效的轨迹上判断时刻能否计时。原装未看到时刻也不能提前剪掉。
    const initial: WarehouseChoice = { moon: true, wall: true, ...(!fielded && { aha: 0 }) }
    const main = samples.map((i) => trial(initial, i))
    let selected = initial
    let shots = main.map((p) => p.result)
    if (!fielded && main.some((p) => p.seen.has('aha'))) {
      const alt: WarehouseChoice = { ...initial, aha: 5 }
      const other = main.map((p, i) => (p.seen.has('aha') ? trial(alt, i).result : p.result))
      if (better(resultPriority(stage, other), resultPriority(stage, shots))) {
        selected = alt
        shots = other
      }
    }
    const sample = orderMetric(stage) === 'damage' ? 0 : orderBest(stage, shots).sample
    const optimistic = trial(selected, sample, true).result
    return { runs, winner: { choice: selected, shots, optimistic } }
  }

  // 只在提名后探测原装六场。缺失的历史触发标志绝不能直接当作没有触发。
  const normal = samples.map((i) => trial({}, i))
  const best = orderBest(
    stage,
    normal.map((p) => p.result),
  )
  if (
    best.sample !== base!.sample ||
    best.score !== base!.score ||
    best.bestAV !== base!.bestAV ||
    best.bestTurn !== base!.bestTurn ||
    Math.abs(best.damage300 - base!.damage300) > 0.001
  )
    return { runs, skipped: 'stale' }
  if (retained(target!, best) || !retained(target!, trial({}, best.sample, true).result))
    return { runs, skipped: 'not-qualified' }
  const extra: WarehouseResult[] = []
  function examine(key: keyof WarehouseChoice, options: WarehouseChoice) {
    if (!normal.some((p) => p.seen.has(key))) return
    const shots = normal.map((p, i) => (p.seen.has(key) ? trial(options, i).result : p.result))
    const best = orderBest(stage, shots)
    if (!retained(target!, best)) return
    extra.push({
      choice: options,
      score: best.score,
      bestAV: best.bestAV,
      bestTurn: best.bestTurn,
      sample: best.sample,
      passed: shots.filter((r) => retained(target!, r)).length,
      runs: benchSamples,
    })
  }
  examine('moon', { moon: true, wall: false })
  examine('wall', { moon: false, wall: true })
  if (!fielded) {
    examine('aha', { moon: false, wall: false, aha: 0 })
    if (grade !== '低') examine('aha', { moon: false, wall: false, aha: 1 })
  }
  return { runs, extra }
}
