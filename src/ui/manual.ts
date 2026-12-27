import { useEffect, useRef, useState } from 'react'
import type { RunBudget } from '../engine/budget'
import type { Query } from '../engine/model'
import { runLocal, type BattleProgress, type OnProgress } from './clientBattle'
export type { BattleProgress } from './clientBattle'

// 只由明确的启动按钮调用 start。编辑和离开页面可取消任务，过期响应不能替换新结果。
export function useManualTask() {
  const active = useRef<AbortController | null>(null)
  const [progress, updateProgress] = useState<BattleProgress | null>(null)
  const [busy, pending] = useState(false)
  const [error, fail] = useState('')
  useEffect(() => () => active.current?.abort(), [])
  function cancel() {
    active.current?.abort()
    active.current = null
    pending(false)
    updateProgress(null)
    fail('')
  }
  async function start<T>(
    work: (signal: AbortSignal, report: OnProgress) => Promise<T>,
    accept: (result: T, ms: number) => void,
  ) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    updateProgress(null)
    pending(true)
    fail('')
    const then = performance.now()
    try {
      const value = await work(controller.signal, (next) => {
        if (active.current === controller && !controller.signal.aborted) updateProgress(next)
      })
      if (!controller.signal.aborted && active.current === controller)
        accept(value, performance.now() - then)
    } catch (e) {
      if (!controller.signal.aborted && active.current === controller)
        fail(e instanceof Error ? e.message : '推演未完成')
    } finally {
      if (active.current === controller) {
        active.current = null
        pending(false)
        updateProgress(null)
      }
    }
  }
  return { busy, error, fail, cancel, start, progress }
}

export function requestRun<T>(
  query: Query,
  precision: number,
  signal: AbortSignal,
  report?: OnProgress,
  budget?: RunBudget,
) {
  return runLocal<T>(query, precision, signal, report, { budget })
}
