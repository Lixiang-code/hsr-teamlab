import { newBattleWorker } from './clientBattle'
import { useSyncExternalStore } from 'react'
import type { LimitState } from '../engine/limitSearch'
import { archiveLimit, previousLimit, taskKey, validateLimit } from './limitHistory'

const key = 'hsr:limit-run:1'
type Snapshot = {
  state?: LimitState
  running: boolean
  preparing?: boolean
  error?: string
  unsaved?: boolean
}
const listeners = new Set<() => void>()
let generation = 0
let worker: Worker | undefined
let snapshot: Snapshot | undefined
let unlock: (() => void) | undefined
function read(): Snapshot {
  try {
    const stored = localStorage.getItem(key)
    if (!stored) return { running: false }
    return { state: validateLimit(JSON.parse(stored)), running: false }
  } catch (e) {
    return {
      running: false,
      error:
        e instanceof Error && e.message.startsWith('战斗规则') ? e.message : '无法读取上次的凹分记录。',
    }
  }
}
function get() {
  if (!snapshot) {
    snapshot = read()
    window.addEventListener('pagehide', () => {
      if (get().running) pauseLimit()
    })
    window.addEventListener('storage', (e) => {
      if (e.key === key && !get().running) publish(read())
    })
  }
  return snapshot
}
function publish(next: Snapshot) {
  snapshot = next
  listeners.forEach((f) => f())
}
function subscribe(f: () => void) {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}
export const useLimit = () => useSyncExternalStore(subscribe, get)
function commit(state: LimitState) {
  let unsaved = false
  try {
    localStorage.setItem(key, JSON.stringify(state))
  } catch {
    unsaved = true
  }
  publish({ state, running: true, unsaved })
}
export function pauseLimit(error?: string) {
  generation++
  const last = get()
  if (last.state && !last.preparing && last.running) void archiveLimit(last.state).catch(() => {})
  worker?.terminate()
  worker = undefined
  unlock?.()
  unlock = undefined
  publish({ ...get(), running: false, preparing: false, error })
}

// 单独的计算线程持有冻结队伍。切页和查看回放都不会借用或替换原挑战任务。
export function runLimit(input: LimitState, viewOnly = false) {
  const previous = get()
  if (previous.running) return
  const token = ++generation
  const active = () => token === generation && get().running
  publish({ ...previous, running: true, preparing: true, error: undefined })
  async function launch() {
    if (!active()) return
    let state = input
    const prior = previous.state
    const switching = prior && taskKey(prior) !== taskKey(input)
    if (prior && !switching && prior.rounds > state.rounds) state = prior
    try {
      if (prior && switching) await archiveLimit(prior)
      state = await previousLimit(state)
    } catch {
      if (switching) {
        if (active()) pauseLimit('上一份任务未能归档，已保留当前进度。请检查浏览器存储。')
        return
      }
    }
    if (!active()) return
    if (viewOnly) {
      commit(state)
      pauseLimit()
      return
    }
    try {
      const w = newBattleWorker()
      worker = w
      w.onmessage = ({ data }) => {
        if (w !== worker) return
        if (data.error) pauseLimit(data.error)
        else commit(data.state)
      }
      w.onerror = () => {
        if (w === worker) pauseLimit('计算线程异常，已保留最近一次完整结果。')
      }
      w.postMessage({ limit: state })
      commit(state)
    } catch {
      pauseLimit('无法启动计算线程，请刷新后重试。')
    }
  }
  if (navigator.locks) {
    void navigator.locks
      .request(key, { ifAvailable: true }, (lock) => {
        if (!active()) return
        if (!lock) return pauseLimit('另一个标签页正在凹分，请先在那里暂停。')
        return new Promise<void>((resolve) => {
          unlock = resolve
          void launch()
        })
      })
      .catch(() => {
        if (active()) pauseLimit('无法取得本机任务，请稍后重试。')
      })
  } else void launch()
}
