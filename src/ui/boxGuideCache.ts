import { autoVersion } from '../engine/auto'
import { adjustBoxCrit } from '../engine/boxCrit'
import { version } from '../engine/model'
import { newMember } from '../engine/relics'
import type { GuideGrade, TestRow } from '../engine/boxGuide'
import type { GuideHint } from '../engine/boxSearch'
import type { PersonalBox } from '../engine/personalBox'
import type { SeasonTarget } from '../engine/seasonTargets'

// 每套实际库存、遗器档与引擎规则独立。切换试算范围不影响试过的编号。
export async function guideSpace(box: PersonalBox, grade: GuideGrade) {
  const data = JSON.stringify(['guide-1', version, autoVersion, grade, box])
  if (!globalThis.crypto?.subtle) return data
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
}
let database: Promise<IDBDatabase> | undefined
function open() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('hsr.personal.guide', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('results')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(Error('本机存储被占用'))
  }))
}
type Stored = TestRow & { gearRevision?: number }
// 旧版在换锥前定好暴击衣，未调副词条。只失效有差异的配装，保留其它各路的同号实测。
export function currentGuideRows(rows: Stored[], grade: GuideGrade) {
  const bodies = new Map<string, string>()
  const unchanged = new Map<string, boolean>()
  return rows.filter((row) => {
    if (row.gearRevision !== undefined) return row.gearRevision === 2
    const { team } = row.config
    const party = team.map((m) => m.id).join('/')
    return team.every((m) => {
      const role = [m.id, m.relicRole, m.eidolon].join('/')
      if (!bodies.has(role))
        bodies.set(role, newMember(m.id, grade, m.relicRole, m.eidolon).relicFit!.mains[0])
      if (m.relicFit?.mains[0] !== bodies.get(role)) return false
      const key = [party, role, m.cone, m.rank].join('/')
      if (!unchanged.has(key)) unchanged.set(key, adjustBoxCrit(m, team) === m)
      return unchanged.get(key)
    })
  })
}
const hintSpace = (space: string) => space + '/review-1'
export async function guideHistory(space: string, nodes: SeasonTarget[], grade: GuideGrade) {
  const db = await open()
  const store = db.transaction('results').objectStore('results')
  async function read<T>(prefix: string) {
    const groups = await Promise.all(
      nodes.map(
        (t) =>
          new Promise<T[]>((resolve, reject) => {
            const rows = store.getAll(IDBKeyRange.bound([prefix, t.id], [prefix, t.id, []]))
            rows.onsuccess = () => resolve(rows.result)
            rows.onerror = () => reject(rows.error)
          }),
      ),
    )
    return groups.flat()
  }
  const [rows, hints] = await Promise.all([read<Stored>(space), read<GuideHint>(hintSpace(space))])
  return {
    rows: currentGuideRows(rows, grade),
    hints: Object.fromEntries(hints.map((h) => [h.key, h.retry])),
  }
}
export async function saveGuide(space: string, rows: TestRow[], hints: GuideHint[]) {
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('results', 'readwrite')
    const store = tx.objectStore('results')
    for (const row of rows) store.put({ ...row, gearRevision: 2 }, [space, row.stage, row.key])
    for (const hint of hints) store.put(hint, [hintSpace(space), hint.stage, hint.key])
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
