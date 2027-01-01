import type { ChallengeProgress, ChallengeResult } from '../engine/challengeSearch'
import { defaultBudget, graceMs, type RunBudget } from '../engine/budget'
import type { Query } from '../engine/model'
import type { Analysis, BrowserAnalysis } from '../engine/analysis'
import type { Estimate } from '../engine/estimate'
import { progressGate } from './workerProgress'

export type BattleProgress = {
  stage: string
  done: number
  total: number
  threads: number
  challenge?: ChallengeProgress
}
export type OnProgress = (status: BattleProgress) => void
export type BattleTrace = Analysis['report']['first']
type Extra = {
  challengeSeconds?: number
  budget?: RunBudget
  replay?: { index: number; policy?: Analysis['report']['policy'] }
  includeRounds?: boolean
}
export type BattleJob = { started: number; query: Query; precision: number; threads: number } & Extra
export type BattleReply =
  | ({ type: 'progress' } & BattleProgress)
  | { type: 'result'; value: ChallengeResult | BrowserAnalysis | Estimate | BattleTrace }
  | { type: 'error'; error: string }

// 为 UI 留出一个核心。手机及低内存设备更保守，不依赖浏览器一定提供内存信息。
export function workerLimit(cores: number, memory?: number, mobile = false) {
  const cpu = Number.isFinite(cores) ? Math.max(1, Math.floor(cores) - 1) : 1
  const ram = memory && memory <= 2 ? 1 : memory && memory <= 4 ? 2 : 6
  return Math.min(cpu, ram, mobile ? 2 : 6)
}

let worker: Worker | null = null
let idle: number | undefined
function release() {
  window.clearTimeout(idle)
  worker?.terminate()
  worker = null
}

export function newBattleWorker() {
  return new Worker(new URL('./battleWorker.ts', import.meta.url), {
    type: 'module',
    name: 'hsr-battle',
  })
}
// 普通战斗和回放共用一个任务槽。取消时终止整组 worker，避免同步结算挡住取消信号。
export function runLocal<T>(
  query: Query,
  precision: number,
  signal: AbortSignal,
  report?: OnProgress,
  {
    includeRounds = false,
    replay,
    budget = defaultBudget,
    challengeSeconds,
    settle,
  }: Extra & { settle?: AbortSignal } = {},
): Promise<T> {
  return new Promise((accept, reject) => {
    if (signal.aborted) return reject(new DOMException('已取消推演', 'AbortError'))
    if (worker?.onmessage) return reject(new Error('已有推演在运行，请先停止当前任务。'))
    window.clearTimeout(idle)
    const started = performance.timeOrigin + performance.now()
    const device = navigator as Navigator & {
      deviceMemory?: number
      userAgentData?: { mobile: boolean }
    }
    const threads = workerLimit(
      device.hardwareConcurrency,
      device.deviceMemory,
      device.userAgentData?.mobile || matchMedia('(pointer:coarse)').matches,
    )
    const startup = '无法启动浏览器计算线程，请刷新页面后重试。'
    let current: Worker
    try {
      current = worker ??= newBattleWorker()
    } catch {
      return reject(new Error(startup))
    }
    let limit: number | undefined
    const finish = (failure?: Error) => {
      if (worker !== current) return
      window.clearTimeout(limit)
      signal.removeEventListener('abort', cancel)
      settle?.removeEventListener('abort', stop)
      window.removeEventListener('pagehide', cancel)
      current.onmessage = current.onmessageerror = current.onerror = null
      if (failure) {
        release()
        reject(failure)
      } else idle = window.setTimeout(release, 60000)
    }
    const stop = () => current.postMessage({ settle: true })
    settle?.addEventListener('abort', stop, { once: true })
    const cancel = () => finish(new DOMException('已取消推演', 'AbortError'))
    signal.addEventListener('abort', cancel, { once: true })
    window.addEventListener('pagehide', cancel, { once: true })
    current.onerror = current.onmessageerror = () => finish(new Error(startup))
    const due = progressGate('display')
    current.onmessage = ({ data }: MessageEvent<BattleReply>) => {
      if (current !== worker || signal.aborted) return
      if (data.type === 'progress') {
        if (due()) report?.(data)
        return
      }
      if (data.type === 'error') return finish(new Error(data.error))
      finish()
      accept(data.value as T)
    }
    // 连同首次加载、策略训练共用截止时刻。大部分任务会在工作线程内较早停止并交还已配平的前缀。
    if (!replay && 'seconds' in budget) {
      limit = window.setTimeout(
        () => finish(new Error('时间预算已耗尽，本次未取到完整统计。可增加秒数或减少候选。')),
        budget.seconds * 1000 + graceMs,
      )
    }
    try {
      current.postMessage({
        started,
        query,
        precision,
        ...(challengeSeconds ? { challengeSeconds } : {}),
        includeRounds,
        budget: replay ? { samples: 1 } : budget,
        threads: replay ? 1 : threads,
        ...(replay ? { replay } : {}),
      } satisfies BattleJob)
    } catch {
      finish(new Error('无法读取本次配置，请检查队伍与关卡。'))
    }
  })
}
