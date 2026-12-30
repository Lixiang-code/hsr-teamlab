// 只向新目录导入经过版本和输入核对的记录。旧目录可继续提供上一批的成绩。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { benchSamples } from '../src/engine/teamBench'
import { baseStages, real, rollSchema, storeLog, type Spec } from './boardRound'
import { type Control, type WorkLog } from './boardPlan'
import { diffRuleSnapshots, type RuleScope, type RuleSnapshot } from './boardRuleScope'
import { readRules, inputKey, inputDigest, type RuleRecord } from './boardRuleCache'

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'))
export function trustedPrevious(dir: string) {
  try {
    const source = readRules(dir)
    const status = read<
      Control & {
        state: string
        errorCount: number
        completed: number
        total: number
        budget?: boolean
      }
    >(join(dir, 'status.json'))
    if (
      source?.jobId &&
      source.jobId === status.jobId &&
      status.schema === rollSchema &&
      status.state === 'done' &&
      status.completed === status.total &&
      status.total > 0 &&
      status.errorCount === 0 &&
      !status.budget &&
      !status.screen &&
      !existsSync(join(dir, 'control.lock')) &&
      !existsSync(join(dir, 'offline.json'))
    )
      return source
  } catch {
    /* 没有可验证的旧版记录时重新计算。 */
  }
}
function raw(dir: string, s: Spec) {
  const text = readFileSync(join(dir, inputKey(s) + '.json'), 'utf8')
  const log = JSON.parse(text) as WorkLog
  if (
    log.id !== s.line.id ||
    log.tier !== s.g ||
    log.preservedCore ||
    log.preservedPressure ||
    log.screen ||
    Object.keys(log.ready).length ||
    log.core.length !== s.options.length ||
    !log.core.every(
      (rows) =>
        rows.length === benchSamples &&
        rows.every(
          (cols, n) => cols.length === baseStages.length && cols.every((r) => r?.sample === n),
        ),
    )
  )
    throw Error('缺少完整的原始逐场日志')
  for (const { id } of real) {
    if (s.paused?.includes(id)) continue
    const node = log.nodes[id]
    if (
      !node ||
      node.complete ||
      node.sets.length !== s.options.length ||
      node.sets.some((set) => !set || set.length < 2)
    )
      throw Error('实关未完成')
  }
  return log
}
export type AutoPlan = { scope: RuleScope; teams: string[]; nodes: string[]; all: number }
export function autoPlan(
  dir: string,
  list: Spec[],
  current: RuleSnapshot,
  previous?: RuleRecord,
): AutoPlan {
  const scope = diffRuleSnapshots(previous?.snapshot, current)
  const teams = new Set<string>()
  for (const s of list) {
    if (
      scope.full ||
      s.line.team.some((id) => scope.heroes.includes(id)) ||
      previous?.inputs?.[inputKey(s)] !== inputDigest(s)
    )
      teams.add(s.line.id)
    if (teams.has(s.line.id)) continue
    try {
      raw(dir, s)
    } catch {
      teams.add(s.line.id)
    }
  }
  const nodes = [...scope.nodes]
  // 同批既需整队重算又需局部刷新时，基础十列沿用合跑分组，实关仍逐节点失效。
  if (teams.size && nodes.some((n) => baseStages.includes(n)))
    for (const id of baseStages) if (!nodes.includes(id)) nodes.push(id)
  return { scope, teams: [...teams], nodes, all: new Set(list.map((s) => s.line.id)).size }
}

export function applyAutoPlan(source: string, dir: string, list: Spec[], plan: AutoPlan, job: Control) {
  if (plan.scope.full || plan.teams.length === plan.all) return
  job.kind = 'incremental'
  const mixed = !!(plan.nodes.length && plan.teams.length)
  job.selector = mixed
    ? { teams: [...new Set(list.map((s) => s.line.id))] }
    : plan.nodes.length
      ? { nodes: plan.nodes }
      : { teams: plan.teams }
  for (const s of list) {
    if (plan.teams.includes(s.line.id)) continue
    const log = raw(source, s)
    if (mixed) {
      // 任务号与清空的列一并落盘。调度器只补空列，断点恢复不会二次清空。
      log.boardJob = job.jobId
      if (plan.nodes.some((n) => baseStages.includes(n))) log.core = []
      for (const id of plan.nodes) delete log.nodes[id]
    }
    storeLog(dir, log)
  }
  copyOptimizers(source, dir, plan)
}

// 仅复用上代计划中可归属的缓存项。旧版未标注来源的乐观项和未晋升队的探索成绩一律重测。
export function copyOptimizers(source: string, dir: string, plan: AutoPlan) {
  const allowed = (id: string, stage: string) =>
    id && stage && !plan.scope.full && !plan.teams.includes(id) && !plan.nodes.includes(stage)
  for (const name of ['order', 'warehouse', 'tactic', 'outlook']) {
    const index = name === 'outlook' ? 'outlook-keys.json' : name + '-plan.json'
    const file = name === 'outlook' ? 'outlook.json' : name + '-cache.json'
    if (!existsSync(join(source, index)) || !existsSync(join(source, file))) continue
    const planData = read<{
      schema?: string
      tasks: { id?: string; line?: { id: string }; stage: string; key: string }[]
    }>(join(source, index))
    const old = read<{ schema: string; records: Record<string, unknown> }>(join(source, file))
    if (!old?.schema || (name !== 'outlook' && planData.schema !== old.schema)) continue
    const records: Record<string, unknown> = Object.create(null)
    for (const t of planData.tasks) {
      const id = t.line?.id ?? t.id
      if (id && allowed(id, t.stage) && Object.hasOwn(old.records, t.key))
        records[t.key] = old.records[t.key]
    }
    writeFileSync(join(dir, file), JSON.stringify({ schema: old.schema, records }))
  }
}
