import { useEffect, useRef, useState } from 'react'
import { graceMs, type RunBudget } from '../engine/budget'
import { previewInterval, type JointPreview } from '../engine/jointRanking'
import { workerLimit } from './clientBattle'
import type { OutfitPreview } from '../engine/outfitStudy'
import type { StudyRequest, StudyResponse, StudyResult } from './studyWorker'

// 每个求解页仅启动一个调度线程。只有点击运行才创建，同一页内的后续比较可复用已加载的引擎。
export function useStudyWorker() {
  const thread = useRef<Worker | null>(null)
  const limit = useRef<number | undefined>(undefined)
  const idle = useRef<number | undefined>(undefined)
  const [completed, finish] = useState<StudyResult>()
  const [progress, mark] = useState('')
  const [error, report] = useState('')
  const [latest, update] = useState<JointPreview>()
  const [outfitPreview, showOutfit] = useState<OutfitPreview>()

  function dispose() {
    window.clearTimeout(limit.current)
    window.clearTimeout(idle.current)
    const w = thread.current
    if (!w) return
    thread.current = null
    w.onmessage = w.onerror = w.onmessageerror = null
    w.terminate()
  }
  useEffect(() => dispose, [])

  function stop() {
    dispose()
    update(undefined)
    showOutfit(undefined)
    mark('')
  }
  function fail(message: string) {
    stop()
    report(message)
  }
  function clear() {
    if (thread.current?.onmessage) stop()
    report('')
    update(undefined)
    showOutfit(undefined)
    finish(undefined)
  }
  function submit(request: StudyRequest, budget: RunBudget) {
    // 每次只提交一个任务，收到唯一的终态消息后才能复用。取消时立即销毁，旧进度无法混入。
    if (thread.current?.onmessage) return
    const started = performance.timeOrigin + performance.now()
    const joint = 'joint' in request
    const outfit = 'outfit' in request
    let displayed = performance.now()
    const assign = 'assignment' in request
    const review = 'seasonReview' in request
    const gold = 'gold' in request
    const pool = 'pool' in request
    window.clearTimeout(idle.current)
    try {
      const w = (thread.current ??= new Worker(new URL('./studyWorker.ts', import.meta.url), {
        type: 'module',
      }))
      if (review) {
        finish(undefined)
        report('')
      }
      mark('准备运行')
      const interrupted = () => {
        if (thread.current !== w) return
        if (!w.onmessage) return dispose()
        if (joint) fail('联合求解中断，未使用未完成的组合排名。')
        else if (review) fail('整套复核中断，请重试。')
        else if (outfit) fail('本关选装中断，请减少参选队员或增加预算。')
        else if (pool) fail('队伍对比未完成，请减少候选或延长预算。')
        else if (gold) fail('加金对照未完成，请减少可投入项目后重试。')
        else
          fail(
            assign ? '本机分队未完成，请减少候选后重试。' : '浏览器计算线程中断，请减少环境数后再试。',
          )
      }
      w.onerror = w.onmessageerror = interrupted
      w.onmessage = ({ data }: MessageEvent<StudyResponse>) => {
        if (thread.current !== w) return
        if ('outfitPreview' in data) {
          const now = performance.now()
          if (outfit && now - displayed >= previewInterval) {
            displayed = now
            showOutfit(data.outfitPreview)
          }
          return
        }
        if ('preview' in data) {
          // 页面从后台恢复时 Worker 消息可能挤在同一帧，显示端再限一次频率。
          const now = performance.now()
          if (joint && now - displayed >= previewInterval) {
            displayed = now
            update(data.preview)
          }
          return
        }
        if ('progress' in data) {
          if (review) {
            const now = performance.now()
            if (now - displayed < previewInterval) return
            displayed = now
          }
          return mark(data.progress)
        }
        if ('error' in data) return fail(data.error)
        if (
          joint !== 'joint' in data ||
          outfit !== 'outfit' in data ||
          assign !== 'assignment' in data ||
          review !== 'seasonReview' in data ||
          gold !== 'gold' in data ||
          pool !== 'pool' in data
        )
          return interrupted()
        window.clearTimeout(limit.current)
        w.onmessage = null
        mark('')
        update(undefined)
        showOutfit(undefined)
        finish(data)
        idle.current = window.setTimeout(() => {
          if (thread.current === w && !w.onmessage) dispose()
        }, 60000)
      }
      const device = navigator as Navigator & {
        deviceMemory?: number
        userAgentData?: { mobile: boolean }
      }
      const threads = workerLimit(
        device.hardwareConcurrency,
        device.deviceMemory,
        device.userAgentData?.mobile || matchMedia('(pointer:coarse)').matches,
      )
      // 联合模式需要自动跑完所有终点各两场，此后由统一计时器停止补样。
      if (!joint && 'seconds' in budget)
        limit.current = window.setTimeout(
          () => fail('时间预算已耗尽，请增加秒数或减少候选。'),
          budget.seconds * 1000 + graceMs,
        )
      w.postMessage({ ...request, budget, threads, started })
    } catch {
      fail(assign ? '当前浏览器不支持后台计算。' : '无法创建浏览器计算线程。')
    }
  }
  return {
    result: completed?.result,
    assignment: completed?.assignment,
    seasonReview: completed?.seasonReview,
    gold: completed?.gold,
    pool: completed?.pool,
    joint: completed?.joint,
    outfit: completed?.outfit,
    outfitPreview,
    latest,
    progress,
    busy: !!progress,
    error,
    fail,
    clear,
    stop,
    submit,
  }
}
