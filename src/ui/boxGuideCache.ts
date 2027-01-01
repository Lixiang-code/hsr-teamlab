import type { GuideBaseline } from '../engine/warpSearch'
import { revisedTraceRules } from '../engine/traceRevision'
import { benchGrades } from '../engine/teamBench'
import { autoVersion } from '../engine/auto'
import { affectedByElationUpdate, usesHitUpdate } from '../engine/elation'
import { adjustBoxCrit } from '../engine/boxCrit'
import { version } from '../engine/model'
import { newMember } from '../engine/relics'
import type { Depth, GuideGrade, TestRow } from '../engine/boxGuide'
import type { GuideHint, GuideProgress } from '../engine/boxSearch'
import type { PersonalBox } from '../engine/personalBox'
import type { SeasonTarget } from '../engine/seasonTargets'

export const guideRevision = 'guide-1'
export const gearRevision = 10
// 只淘汰实际受机制修正影响的队伍。单独上阵的昔涟或海瑟音仍可沿用原成绩。
export function staleTeam(
  ids: string[],
  revision = 0,
  stage = '',
  pearlEidolon = 0,
  cones: string[] = [],
) {
  return (
    (revision < 3 && ids.includes('1506')) ||
    (revision < 4 && ids.includes('1410') && ids.includes('1415')) ||
    (revision < 5 && affectedByElationUpdate(ids, stage)) ||
    (revision < 6 && stage.startsWith('king-48-')) ||
    (revision < 7 && ids.includes('1503') && ids.includes('1505')) ||
    (revision < 8 && pearlEidolon >= 5 && ids.includes('1503')) ||
    (revision < 9 && usesHitUpdate(ids)) ||
    (revision < 10 && revisedTraceRules(ids, stage, cones))
  )
}
// 每套实际库存、遗器档与引擎规则独立。切换试算范围不影响试过的编号。
export async function guideSpace(box: PersonalBox, grade: GuideGrade) {
  const data = JSON.stringify([guideRevision, version, autoVersion, grade, box])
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
function staleRow(row: Stored) {
  const { team } = row.config
  return staleTeam(
    team.map((m) => m.id),
    row.gearRevision,
    row.stage,
    team.find((m) => m.id === '1503')?.eidolon,
    team.map((m) => m.cone),
  )
}
// 旧版在换锥前定好暴击衣，未调副词条。只失效有差异的配装，保留其它各路的同号实测。
export function currentGuideRows(rows: Stored[], grade: GuideGrade) {
  const bodies = new Map<string, string>()
  const unchanged = new Map<string, boolean>()
  return rows.filter((row) => {
    const { team } = row.config
    if (staleRow(row)) return false
    if (row.gearRevision !== undefined)
      return [2, 3, 4, 5, 6, 7, 8, 9, gearRevision].includes(row.gearRevision)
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
// 换锥后暴击重分也会改变乐观试探。旧提示只影响剪枝，不应为此清空正式成绩。
const hintSpace = (space: string) => space + '/review-' + gearRevision
// 范围只影响进度，成绩仍可跨范围共用。同一次事务提交任务进度与同号样本。
export type GuideCheckpoint = {
  depth: Depth
  quickFinalists?: number
  finished: boolean
  started: number
  progress?: GuideProgress
}
function jobKey(space: string, nodes: SeasonTarget[], revision = gearRevision) {
  return [space + '/task-' + revision, ...nodes.map((t) => t.id)]
}
// 续跑进度会被下一次快算覆盖。单独记录整组已完成的最高搜索深度，不改动进度。
function baselineKey(space: string, nodes: SeasonTarget[]) {
  return [space + '/baseline-' + gearRevision, ...nodes.map((t) => t.id)]
}
function finishedDepth(job?: GuideCheckpoint): GuideBaseline | undefined {
  return job?.finished && (job.depth === 'wide' || job.depth === 'full') ? job.depth : undefined
}
function noteBaseline(
  store: IDBObjectStore,
  space: string,
  nodes: SeasonTarget[],
  depth: GuideBaseline,
) {
  const key = baselineKey(space, nodes)
  const previous = store.get(key)
  previous.onsuccess = () => {
    if (previous.result !== 'full') store.put(depth, key)
  }
}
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
  const job = (revision: number) =>
    new Promise<GuideCheckpoint | undefined>((resolve, reject) => {
      const req = store.get(jobKey(space, nodes, revision))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  const verified = new Promise<GuideBaseline | undefined>((resolve, reject) => {
    const req = store.get(baselineKey(space, nodes))
    req.onsuccess = () =>
      resolve(req.result === 'wide' || req.result === 'full' ? req.result : undefined)
    req.onerror = () => reject(req.error)
  })
  const [rows, hints, checkpoint, v9, v8, v7, v4, v3, v2, baseline] = await Promise.all([
    read<Stored>(space),
    read<GuideHint>(hintSpace(space)),
    job(gearRevision),
    job(9),
    job(8),
    job(7),
    job(4),
    job(3),
    job(2),
    verified,
  ])
  const valid = currentGuideRows(rows, grade)
  const previous = v9 ?? v8 ?? v7 ?? v4 ?? v3 ?? v2
  const rulesChanged = rows.some(staleRow)
  const keys = new Set(valid.map((r) => r.key))
  return {
    rows: valid,
    completedDepth:
      baseline ?? finishedDepth(checkpoint) ?? (!rulesChanged ? finishedDepth(previous) : undefined),
    checkpoint:
      checkpoint ??
      (previous && rulesChanged ? { ...previous, finished: false, progress: undefined } : previous),
    rulesChanged: rulesChanged && !checkpoint,
    hints: Object.fromEntries(hints.filter((h) => keys.has(h.key)).map((h) => [h.key, h.retry])),
  }
}
// 读写在同一事务内，避免另一个标签页用旧进度覆盖已恢复或已补满的记录。
function keepLonger(
  store: IDBObjectStore,
  space: string,
  grade: GuideGrade,
  row: TestRow,
  next?: () => void,
) {
  const key = [space, row.stage, row.key]
  const read = store.get(key)
  read.onsuccess = () => {
    const old = read.result as Stored | undefined
    if (!old || old.trials.length < row.trials.length || !currentGuideRows([old], grade).length)
      store.put({ ...row, gearRevision }, key)
    next?.()
  }
}
export async function saveGuide(
  space: string,
  grade: GuideGrade,
  rows: TestRow[],
  hints: GuideHint[],
  job?: { nodes: SeasonTarget[]; checkpoint: GuideCheckpoint },
  searchedNodes?: SeasonTarget[],
) {
  const db = await open()
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('results', 'readwrite')
    const store = tx.objectStore('results')
    if (searchedNodes) noteBaseline(store, space, searchedNodes, 'wide')
    if (job) {
      const key = jobKey(space, job.nodes)
      const prev = store.get(key)
      prev.onsuccess = () => {
        if (!prev.result || prev.result.started <= job.checkpoint.started) {
          const prior = finishedDepth(prev.result)
          const depth = prior === 'full' ? prior : (finishedDepth(job.checkpoint) ?? prior)
          if (depth) noteBaseline(store, space, job.nodes, depth)
          store.put(job.checkpoint, key)
        }
      }
    }
    for (const row of rows) keepLonger(store, space, grade, row)
    for (const hint of hints) store.put(hint, [hintSpace(space), hint.stage, hint.key])
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}

// 同号样本从第 1 场起连续保存。合并时整行择长，不能拼接两台设备的相同编号。
// 整份备份共用一个事务。按小批次还原配装，避免一次展开所有关卡的波次和遗器。
type Incoming = { grade: GuideGrade; row: TestRow; retry?: boolean }
export async function mergeGuide(box: PersonalBox, entries: Iterator<Incoming>) {
  const db = await open()
  const spaces = new Map(
    await Promise.all(benchGrades.map(async (grade) => [grade, await guideSpace(box, grade)] as const)),
  )
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('results', 'readwrite')
    const store = tx.objectStore('results')
    let failed = false
    function next() {
      if (failed) return
      try {
        const item = entries.next()
        if (item.done) return
        const { grade, row, retry } = item.value
        const space = spaces.get(grade)!
        keepLonger(store, space, grade, row, next)
        if (retry !== undefined) {
          const { stage, key } = row
          store.put({ stage, key, retry }, [hintSpace(space), stage, key])
        }
      } catch (error) {
        failed = true
        tx.abort()
        reject(error)
      }
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    for (let i = 0; i < 32; i++) next()
  })
}
