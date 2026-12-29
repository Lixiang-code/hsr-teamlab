// 两个作业必须从同一份完成的基线分叉。低中配目录只读，高配副本独占自己的日志。
import assert from 'node:assert/strict'
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { budgetRule, highBudgetRule } from '../src/engine/liveBoard'

type Status = {
  kind: string
  schema: string
  jobId: string
  state: 'done' | 'running' | 'failed' | 'paused'
  budget?: boolean
  budgetRule?: string
  selector: { tiers?: number[] }
  updatedAt: number
  completed: number
  total: number
  errorCount: number
}
const read = (path: string): Status => JSON.parse(readFileSync(path, 'utf8'))

export function budgetPair(dir: string, source = process.env.BOARD_LOWER_CACHE) {
  const high = read(join(dir, 'status.json'))
  if (!source) return { status: high }
  const marker = join(dir, 'lower-finished.json')
  const joined = existsSync(marker) && read(marker)
  if (joined && joined.jobId !== high.jobId) return { status: high }
  const lower = joined || read(join(source, 'status.json'))
  assert.ok(
    high.jobId &&
      high.jobId === lower.jobId &&
      high.schema === lower.schema &&
      high.budget &&
      high.budgetRule === highBudgetRule &&
      high.selector.tiers?.join() === '1' &&
      lower.budget &&
      [budgetRule, 'high-16-1', highBudgetRule].includes(lower.budgetRule ?? '') &&
      lower.selector.tiers?.join() === '0,3',
    '要求同一基线的高配和低中配分金作业',
  )
  if (!joined) {
    assert.notEqual(realpathSync(dir), realpathSync(source))
    assert.ok(!existsSync(join(source, 'offline.json')))
    for (const file of ['roster.json', 'control.json']) {
      const a = join(dir, file),
        b = join(source, file)
      if (existsSync(a) || existsSync(b))
        assert.ok(readFileSync(a).equals(readFileSync(b)), '名册或基线不同')
    }
  }
  const jobs = [high, lower]
  const state =
    jobs.find((s) => s.state === 'failed') ??
    jobs.find((s) => s.state === 'paused') ??
    jobs.find((s) => s.state === 'running') ??
    high
  const status = {
    ...high,
    state: state.state,
    errorCount: high.errorCount + lower.errorCount,
    updatedAt: Math.max(...jobs.filter((s) => s.state === state.state).map((s) => s.updatedAt)),
    completed: high.completed + lower.completed,
    total: high.total + lower.total,
  }
  return { status, high, lower, source: joined ? undefined : source }
}

// 发布器校验所有低中配日志后才封存。完成后不再访问旧目录，空闲探索可在新副本继续。
export function finishMirror(dir: string, pair: ReturnType<typeof budgetPair>) {
  if (
    !pair.source ||
    pair.lower?.state !== 'done' ||
    pair.lower.errorCount ||
    pair.lower.completed !== pair.lower.total
  )
    return
  const marker = join(dir, 'lower-finished.json')
  const temp = marker + '.' + process.pid
  writeFileSync(temp, JSON.stringify(pair.lower))
  renameSync(temp, marker)
}
