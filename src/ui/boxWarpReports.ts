import type { WarpDepth } from '../engine/warpSearch'
import type { PersonalBox } from '../engine/personalBox'
import type { WarpPick } from '../engine/boxWarp'
import type { GuideGrade } from '../engine/boxGuide'
import type { WarpReport } from './useBoxWarp'
import { warpRule } from './boxWarpCache'

// 按挑战组保存。勾选顺序、当前标签和公开榜单批次不影响已经算完的个人报告。
export function reportKey(
  box: PersonalBox,
  picks: WarpPick[],
  group: string,
  grade: GuideGrade,
  afterOnly: boolean,
  depth: WarpDepth = 'wide',
) {
  const selected = picks
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => (p.kind === 'hero' ? [p.kind, p.id, p.to] : [p.kind, p.id, p.from, p.to, p.copies]))
  // 上一版所有完整报告均来自智能广搜，保留原键。逐场样本的键不区分搜索方式。
  return JSON.stringify([
    warpRule,
    box,
    selected,
    group,
    grade,
    afterOnly,
    ...(depth === 'quick' ? [depth] : []),
  ])
}

let db: Promise<IDBDatabase> | undefined
function open() {
  if (!db)
    db = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('hsr.personal.warp.reports', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('reports').createIndex('saved', 'saved')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
      req.onblocked = () => reject(Error('报告存储被占用'))
    })
  return db
}

export async function readReports(keys: string[]) {
  if (!keys.length) return []
  const store = (await open()).transaction('reports').objectStore('reports')
  return Promise.all(
    keys.map(
      (key) =>
        new Promise<WarpReport | undefined>((resolve, reject) => {
          const req = store.get(key)
          req.onerror = () => reject(req.error)
          req.onsuccess = () => resolve(req.result?.report)
        }),
    ),
  )
}

// 每次只写已完成分组。清空选择、临时缺项或停止计算都不会写入空报告。
export async function saveReport(key: string, report: WarpReport, onlyMissing = false) {
  const conn = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = conn.transaction('reports', 'readwrite')
    const store = tx.objectStore('reports')
    const write = () => {
      store.put({ saved: Date.now(), report }, key)
      const count = store.count()
      count.onsuccess = () => {
        let excess = count.result - 256
        if (excess <= 0) return
        const oldest = store.index('saved').openCursor()
        oldest.onsuccess = () => {
          if (oldest.result && excess-- > 0) {
            oldest.result.delete()
            oldest.result.continue()
          }
        }
      }
    }
    if (onlyMissing) {
      const prior = store.getKey(key)
      prior.onsuccess = () => {
        if (prior.result === undefined) write()
      }
    } else write()
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
