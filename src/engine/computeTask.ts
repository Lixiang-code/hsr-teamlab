import { analyze, analyzeSummary } from './analysis'
import { sampleBlock } from './samples'
import { sweepChunk } from './sweep'
import { optimize, trainOption } from './rotation'
import { resolve } from './model'
import { estimate, integratedPilot } from './estimate'
import type { Request, Result } from './scheduler'

// 线程之间只传递配置、分块结果与最终战报。所有场次都在工作线程内由同一引擎结算。
export function computeTask<T extends Request>(task: T): Result[T['kind']]
export function computeTask(task: Request): Result[keyof Result] {
  switch (task.kind) {
    case 'block':
      return sampleBlock(task.config, task.policy, task.start, task.count)
    case 'train':
      return trainOption(
        task.config,
        task.config.team.map(resolve),
        task.option,
        task.trials,
        task.health,
      )
    case 'sweep':
      return sweepChunk(task.config, task.chunk)
    case 'policy':
      return optimize(task.config, task.config.team.map(resolve))
    case 'pilot':
      return integratedPilot(task.config)
    case 'estimate':
      return estimate(task.query, task.precision, task.prepared)
    case 'summary':
      return analyzeSummary(task.query, task.prepared, task.includeRounds, task.sweep)
    case 'analyze':
      return analyze(task.query, task.prepared, task.includeRounds, task.sweep)
    case 'json':
      return new TextEncoder().encode(JSON.stringify(computeTask(task.report)))
  }
}
export function resultTransfers(value: unknown): ArrayBuffer[] {
  if (value instanceof Float64Array || value instanceof Uint8Array) return [value.buffer as ArrayBuffer]
  return []
}
