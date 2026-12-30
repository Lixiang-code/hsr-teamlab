import { useEffect, useState, useRef } from 'react'
import {
  type Depth,
  type Source,
  type GuideGrade,
  type TestRow,
  guideSources,
  scopes,
} from '../engine/boxGuide'
import type { boxJoint } from '../engine/boxJoint'
import type { PersonalBox } from '../engine/personalBox'
import type { BoxConeTable } from '../engine/boxConeScores'
import { version } from '../engine/model'
import { loadSeason } from '../engine/seasonRanking'
import type { SeasonTarget } from '../engine/seasonTargets'
import { getRevision } from '../engine/liveBoard'
import { prepareBoards } from './LiveBoard'
import { guideHistory, guideSpace, saveGuide } from './boxGuideCache'
import type { GuideMessage, GuideProgress } from './boxGuideWorker'

type Ready = {
  box: PersonalBox
  nodes: SeasonTarget[]
  grade: GuideGrade
  lists: Source[][]
  space: string
  scores?: BoxConeTable
  hints: Record<string, boolean>
  offline: boolean
}
let table: Promise<BoxConeTable> | undefined
function scores() {
  return (table ??= fetch('/box-cone-scores.json?v=' + version, { cache: 'no-cache' })
    .then(async (r) => {
      if (!r.ok) throw Error()
      const t: BoxConeTable = await r.json()
      if (t.version !== version || !t.complete || t.schema !== 1 || !t.groups) throw Error()
      return t
    })
    .catch((e) => {
      table = undefined
      throw e
    }))
}
function makeWorker() {
  return new Worker(new URL('./boxGuideWorker.ts', import.meta.url), { type: 'module' })
}
const storageWarning = '未能保存到本机，本次仍可查看和载入结果。'
export function useBoxGuide(
  box: PersonalBox,
  nodes: SeasonTarget[],
  grade: GuideGrade,
  opened: boolean,
  active: boolean,
) {
  const [data, setData] = useState<Ready>()
  const [results, setResults] = useState<Map<string, TestRow>>(new Map())
  const [running, busy] = useState(false),
    [progress, show] = useState<GuideProgress>()
  const [message, tell] = useState(''),
    [warning, warn] = useState('')
  const [retry, reload] = useState(0)
  const worker = useRef<Worker | undefined>(undefined)
  const ready = data?.nodes === nodes && data.box === box && data.grade === grade ? data : undefined
  const [plan, setPlan] = useState<ReturnType<typeof boxJoint>>(),
    [matching, match] = useState(false)
  useEffect(() => {
    if (!opened) return
    let cancelled = false
    warn('')
    tell('')
    show(undefined)
    setData(undefined)
    busy(false)
    setResults(new Map())
    setPlan(undefined)
    async function initial() {
      const space = await guideSpace(box, grade)
      const cache = guideHistory(space, nodes, grade).catch(() => {
        if (!cancelled) warn(storageWarning)
        return { rows: [], hints: {} }
      })
      const rating = scores().catch(() => undefined)
      await prepareBoards()
      const revision = getRevision()
      const snaps = await Promise.all(
        nodes.map((target) => loadSeason(target, revision).catch(() => undefined)),
      )
      const [history, table] = await Promise.all([cache, rating])
      if (cancelled) return
      if (revision !== getRevision()) {
        reload((i) => i + 1)
        return
      }
      const lists = nodes.map((t, i) => guideSources(box, t, snaps[i]))
      setResults(new Map(history.rows.map((row) => [row.key, row])))
      setData({
        box,
        nodes,
        grade,
        space,
        lists,
        hints: history.hints,
        scores: table,
        offline: snaps.some((s) => !s),
      })
    }
    void initial().catch(() => {
      if (!cancelled) tell('配装资料未能载入，请重试。')
    })
    return () => {
      cancelled = true
      worker.current?.terminate()
      worker.current = undefined
    }
  }, [nodes, grade, box, opened, retry])

  // 组合只读取已完成的同号试算。候选较多时也不占用 UI 线程。
  useEffect(() => {
    setPlan(undefined)
    match(false)
    if (!active || !ready || nodes.length === 1 || running || !results.size) return
    const rows = Array.from(results.values()).filter((r) => r.trials.length >= 2)
    const lists = nodes.map((t) =>
      rows.filter((r) => r.stage === t.id).map(({ key, config, trials }) => ({ key, config, trials })),
    )
    if (lists.some((list) => !list.length)) return
    let joint: Worker
    try {
      joint = makeWorker()
    } catch {
      tell('本机不支持分队计算。')
      return
    }
    match(true)
    joint.onmessage = ({ data }: MessageEvent<GuideMessage>) => {
      if (data.type === 'joint') setPlan(data.plan)
      else if (data.type === 'error') tell(data.message)
      match(false)
      joint.terminate()
    }
    joint.onerror = () => {
      match(false)
      tell('整套匹配失败，仍可查看各路成绩。')
      joint.terminate()
    }
    joint.postMessage({ type: 'joint', lists, targets: nodes, box })
    return () => {
      joint.terminate()
    }
  }, [active, ready, nodes, running, results, box])
  function stop() {
    worker.current?.terminate()
    worker.current = undefined
    busy(false)
    tell('已停止。再次开始将跳过已完成的场次。')
  }
  function run(depth: Depth | 'review', solo?: Source, verify?: TestRow) {
    if (!ready || worker.current) return
    const rows = new Map(results)
    let w: Worker
    try {
      w = makeWorker()
    } catch {
      tell('此浏览器暂时无法使用本机计算线程。')
      return
    }
    worker.current = w
    busy(true)
    tell('')
    show(undefined)
    setPlan(undefined)
    function finish(text: string) {
      if (worker.current !== w) return
      worker.current = undefined
      w.terminate()
      busy(false)
      tell(text)
    }
    const scores = ready.scores
    const completed = () => Object.fromEntries([...rows].map(([key, r]) => [key, r.trials.length]))
    let review = !solo && !verify && depth !== 'quick' && nodes.length > 1
    function checkCones(previous?: GuideProgress) {
      review = false
      // 手动复核直接用当前显示的整套。搜索结束后则在全部六场数据（含旧记录）中选出整套。
      const finalists =
        !previous && plan
          ? plan.keys.map((k) => rows.get(k)!)
          : [...rows.values()].filter((r) => r.trials.length === scopes.full.samples)
      const lists = nodes.map((t) => finalists.filter((r) => r.stage === t.id))
      show({ done: 0, total: 0, reused: 0, phase: '核对跨队光锥占用' })
      w.postMessage({
        type: 'review',
        input: {
          box,
          grade,
          scores,
          targets: nodes,
          lists,
          known: completed(),
          previous,
        },
      })
    }
    w.onerror = () => finish('计算线程中断，已保留完成的场次。')
    w.onmessage = ({ data }: MessageEvent<GuideMessage>) => {
      if (worker.current !== w) return
      if (data.type === 'error') {
        finish(data.message)
        return
      }
      if (data.type !== 'results') return
      const batch = new Map<string, TestRow>()
      for (const row of data.rows) {
        const old = rows.get(row.key)
        const merged = old
          ? { ...row, trials: old.trials.concat(row.trials), damage: old.damage.concat(row.damage) }
          : row
        rows.set(row.key, merged)
        batch.set(merged.key, merged)
      }
      for (const h of data.hints) ready.hints[h.key] = h.retry
      if (batch.size) setResults(new Map(rows))
      if (batch.size || data.hints.length)
        void saveGuide(ready.space, grade, [...batch.values()], data.hints).catch(() =>
          warn(storageWarning),
        )
      if (data.finished && review) return checkCones(data.progress)
      show(data.progress.total ? data.progress : undefined)
      if (!data.finished) return
      if (depth === 'review')
        return finish(data.progress.total ? '整套光锥复核完成' : '已复核光锥，无需重复试算。')
      finish(
        solo || verify
          ? (verify?.name ?? solo!.line.name) + ' · 6 场完成'
          : scopes[depth].name + '完成',
      )
    }
    if (depth === 'review') return checkCones()
    const adaptive = !solo && !verify && (depth === 'deep' || depth === 'wide')
    w.postMessage({
      type: 'run',
      input: {
        box,
        depth,
        grade,
        lists: verify ? [] : solo ? [[solo]] : ready.lists,
        verify,
        solo: !!solo,
        scores,
        known: adaptive ? {} : completed(),
        history: adaptive
          ? Object.fromEntries([...rows].map(([k, { trials, damage }]) => [k, { trials, damage }]))
          : undefined,
        hints: adaptive ? ready.hints : undefined,
      },
    })
  }
  return {
    ready,
    results,
    progress,
    running,
    run,
    verify: (row: TestRow) => run('deep', undefined, row),
    stop,
    plan,
    matching,
    message,
    warning,
    retry: () => reload((i) => i + 1),
  }
}
