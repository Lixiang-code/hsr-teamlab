import { autoVersion } from '../engine/auto'
import { version } from '../engine/model'
import type { WarpInputs, WarpHistory, WarpSamples } from '../engine/warpSearch'
import { guideRevision, gearRevision } from './boxGuideCache'
// 抽卡缓存独立于库存。只有通过当前实装核验的样本才会并入个人攻略。
export const warpRule = [version, autoVersion, guideRevision, gearRevision, 'wide-1'].join('/')
let db: Promise<IDBDatabase> | undefined
function database() {
  return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('hsr.personal.warp', 1)
    req.onupgradeneeded = () => {
      const table = req.result.createObjectStore('samples')
      table.createIndex('saved', 'saved')
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(Error('存储被占用'))
    req.onsuccess = () => resolve(req.result)
  }))
}
export async function readWarp(input: Pick<WarpInputs, 'nodes' | 'grade'>) {
  const conn = await database()
  const table = conn.transaction('samples').objectStore('samples')
  const ranges = input.nodes.map(
    (n) =>
      new Promise<[string, WarpSamples][]>((resolve, reject) => {
        const from = [warpRule, input.grade, n.id]
        const req = table.getAll(IDBKeyRange.bound(from, [...from, []]))
        req.onerror = () => reject(req.error)
        req.onsuccess = () => resolve(req.result.map((r) => [r.key, r.data]))
      }),
  )
  return new Map((await Promise.all(ranges)).flat())
}
export async function persistWarp(grade: WarpInputs['grade'], updates: WarpHistory) {
  const conn = await database()
  return new Promise<void>((resolve, reject) => {
    const tx = conn.transaction('samples', 'readwrite')
    const table = tx.objectStore('samples')
    const saved = Date.now()
    let fresh = 0
    for (const [key, data] of updates) {
      const stage = JSON.parse(key)[0]
      const id = [warpRule, grade, stage, key]
      const read = table.get(id)
      read.onsuccess = () => {
        if (!read.result) fresh++
        if (!read.result || read.result.data.trials.length < data.trials.length)
          table.put({ key, data, saved }, id)
      }
    }
    const count = table.count()
    count.onsuccess = () => {
      let remove = count.result + fresh - 60000
      if (remove <= 0) return
      const oldest = table.index('saved').openCursor()
      oldest.onsuccess = () => {
        if (oldest.result && remove > 0) {
          remove--
          oldest.result.delete()
          oldest.result.continue()
        }
      }
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}

// 只检查是否有旧样本。切换选择时不读取大批战斗数据，也不启动求解器。
export async function hasWarpHistory(
  groups: { grade: WarpInputs['grade']; group: { nodes: WarpInputs['nodes'] } }[],
) {
  const conn = await database()
  const store = conn.transaction('samples').objectStore('samples')
  const checks = groups.map(({ group, grade }) =>
    Promise.all(
      group.nodes.map(
        (t) =>
          new Promise<boolean>((resolve, reject) => {
            const prefix = [warpRule, grade, t.id]
            const req = store.getKey(IDBKeyRange.bound(prefix, [...prefix, []]))
            req.onsuccess = () => resolve(req.result != null)
            req.onerror = () => reject(req.error)
          }),
      ),
    ),
  )
  return (await Promise.all(checks)).some((parts) => parts.every(Boolean))
}
