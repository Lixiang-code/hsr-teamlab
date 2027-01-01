import { startLimit, type LimitState } from '../engine/limitSearch'
import { querySchema } from '../engine/model'

export function taskKey(s: LimitState) {
  return JSON.stringify([s.revision, s.input, s.goal ?? null])
}

export function validateLimit(s: LimitState) {
  const initial = startLimit(s.input, s.goal)
  if (s.revision !== initial.revision) throw Error('战斗规则已更新，旧任务无法续算。')
  if (
    s.rule !== initial.rule ||
    ![s.rounds, s.tests, s.plans].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    !Number.isFinite(s.elapsed) ||
    !Array.isArray(s.routes) ||
    s.routes.length > 10
  )
    throw Error('凹分进度不完整')
  for (const route of s.routes) {
    if (
      !querySchema.safeParse({ config: route.config }).success ||
      !Array.isArray(route.checks) ||
      !route.policy ||
      !route.best ||
      !Number.isInteger(route.seed)
    )
      throw Error('凹分记录不完整')
  }
  return s
}

let database: Promise<IDBDatabase> | undefined
function open() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('hsr.limit.history', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('tasks')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(Error('存储被占用'))
  }))
}
type Entry = { state: LimitState; saved: number }

// 活动任务仍逐轮写原来的本机记录，切换前把上一份完整进度归档。
export async function archiveLimit(state: LimitState) {
  const db = await open()
  const key = taskKey(state)
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('tasks', 'readwrite')
    const store = tx.objectStore('tasks')
    const prev = store.get(key)
    prev.onsuccess = () => {
      if (!prev.result || prev.result.state.rounds <= state.rounds)
        store.put({ state, saved: Date.now() }, key)
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
export async function previousLimit(input: LimitState) {
  const key = taskKey(input)
  const db = await open()
  return new Promise<LimitState>((resolve, reject) => {
    const req = db.transaction('tasks').objectStore('tasks').get(key)
    req.onsuccess = () => {
      const cached = req.result?.state
      try {
        if (cached && cached.rounds > input.rounds && taskKey(cached) === key)
          return resolve(validateLimit(cached))
      } catch {
        /* 单条损坏不影响新建任务。 */
      }
      resolve(input)
    }
    req.onerror = () => reject(req.error)
  })
}
export async function limitHistory(active?: LimitState) {
  const db = await open()
  const entries = await new Promise<Entry[]>((resolve, reject) => {
    const req = db.transaction('tasks').objectStore('tasks').getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const key = active && taskKey(active)
  const records = entries
    .sort((a, b) => b.saved - a.saved)
    .flatMap((entry) => {
      try {
        const state = validateLimit(entry.state)
        return taskKey(state) === key ? [] : [state]
      } catch {
        return []
      }
    })
  return active ? [active, ...records] : records
}
