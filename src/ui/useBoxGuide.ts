import { syncWarpRows } from './boxWarpSync'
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
import { prepareBoards, watchSeasonNodes } from './LiveBoard'
import { guideHistory, guideSpace, saveGuide, type GuideCheckpoint } from './boxGuideCache'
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
export function boxGuideScores() {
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
export function makeGuideWorker() {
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
  const [local, setLocal] = useState<Pick<Ready, 'box' | 'nodes' | 'grade'>>()
  const localGrade =
    local?.nodes === nodes && local.box === box && local.grade === grade ? grade : undefined
  const [results, setResults] = useState<Map<string, TestRow>>(new Map())
  const [running, busy] = useState(false),
    [progress, show] = useState<GuideProgress>()
  const [message, tell] = useState(''),
    [warning, warn] = useState('')
  const [depth, setDepth] = useState<Depth>('wide')
  const pickedDepth = useRef(false)
  const [checkpoint, remember] = useState<GuideCheckpoint>()
  const [retry, reload] = useState(0)
  const worker = useRef<Worker | undefined>(undefined)
  const ready = data?.nodes === nodes && data.box === box && data.grade === grade ? data : undefined
  const [plan, setPlan] = useState<ReturnType<typeof boxJoint>>(),
    [matching, match] = useState(false)
  useEffect(() => {
    if (!opened) return
    let cancelled = false
    pickedDepth.current = false
    warn('')
    tell('')
    show(undefined)
    remember(undefined)
    setData(undefined)
    setLocal(undefined)
    busy(false)
    setResults(new Map())
    setPlan(undefined)
    const leave = watchSeasonNodes(nodes)
    async function initial() {
      const boards = prepareBoards().finally(leave)
      const space = await guideSpace(box, grade)
      if (cancelled) return
      const cache = guideHistory(space, nodes, grade)
        .catch(() => {
          if (!cancelled) warn(storageWarning)
          return { rows: [], hints: {}, checkpoint: undefined, rulesChanged: false }
        })
        .then(async (history) => {
          // 已通过规则、库存和档位检查的本机成绩，可在公开榜单和光锥评分到齐前浏览。
          if (!cancelled) {
            setResults(new Map(history.rows.map((row) => [row.key, row])))
            setLocal({ box, nodes, grade })
            // 历史只决定初始选择，不能覆盖等待期间玩家刚选的试算范围。
            const saved = history.checkpoint
            if (!pickedDepth.current)
              setDepth(saved && !(saved.depth === 'deep' && saved.finished) ? saved.depth : 'wide')
          }
          // 兼容改版前已经算过的抽卡样本，也覆盖之后确实补到目标角色或光锥的情况。
          if (!cancelled) {
            const added = await syncWarpRows(space, { box, grade, nodes }, history).catch(() => {
              if (!cancelled) warn('抽卡记录暂时无法同步，已保留原有攻略。')
              return 0
            })
            if (added && !cancelled) setResults(new Map(history.rows.map((row) => [row.key, row])))
          }
          return history
        })
      const rating = boxGuideScores().catch(() => undefined)
      await boards
      if (cancelled) return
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
      const saved = history.checkpoint
      if (saved) {
        remember(saved)
        // 旧快算只做两场初测。保留真实成绩，但不能把旧分母当作新版补测进度。
        if (saved.depth === 'quick' && saved.quickFinalists !== scopes.quick.finalists) {
          tell(
            saved.finished
              ? '已保留旧版快算成绩。点「重算」可为入围队伍补到 6 场。'
              : '已恢复旧版快算进度，可续跑并补测入围队伍。',
          )
        } else {
          show(saved.progress)
          tell(saved.finished ? scopes[saved.depth].name + '完成' : '已恢复上次进度，可续跑。')
        }
      }
      if (history.rulesChanged)
        tell('战斗机制已更新。已排除受影响的旧成绩，重新试算时会复用其他队伍的成绩。')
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
      leave()
      cancelled = true
      worker.current?.terminate()
      worker.current = undefined
    }
  }, [nodes, grade, box, opened, retry])

  // 组合只读取已完成的同号试算。候选较多时也不占用 UI 线程。
  useEffect(() => {
    setPlan(undefined)
    match(false)
    if (!active || !localGrade || nodes.length === 1 || running || !results.size) return
    const rows = Array.from(results.values()).filter((r) => r.trials.length >= 2)
    const lists = nodes.map((t) =>
      rows.filter((r) => r.stage === t.id).map(({ key, config, trials }) => ({ key, config, trials })),
    )
    if (lists.some((list) => !list.length)) return
    let joint: Worker
    try {
      joint = makeGuideWorker()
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
  }, [active, localGrade, nodes, running, results, box])
  function stop() {
    worker.current?.terminate()
    worker.current = undefined
    busy(false)
    tell('已停止。再次开始将跳过已完成的场次。')
  }
  function run(depth: Depth | 'review', solo?: Source, verify?: TestRow, onSuccess?: () => void) {
    if (!ready || worker.current) return
    const { space } = ready
    const rows = new Map(results)
    let w: Worker
    try {
      w = makeGuideWorker()
    } catch {
      tell('此浏览器暂时无法使用本机计算线程。')
      return
    }
    worker.current = w
    const task =
      !solo && !verify && depth !== 'review'
        ? {
            depth,
            started: Date.now(),
            quickFinalists: depth === 'quick' ? scopes.quick.finalists : undefined,
          }
        : undefined
    function persist(
      batch: TestRow[],
      hints: Extract<GuideMessage, { type: 'results' }>['hints'],
      progress?: GuideProgress,
      finished = false,
    ) {
      const checkpoint = task && { ...task, progress, finished }
      if (checkpoint) remember(checkpoint)
      if (checkpoint || batch.length || hints.length)
        void saveGuide(space, grade, batch, hints, checkpoint && { nodes, checkpoint }).catch(() =>
          warn(storageWarning),
        )
    }
    // 启动即记录任务。续跑重新对齐当前候选队列，只复用编号连续的实测。
    if (task)
      persist(
        [],
        [],
        checkpoint?.depth === depth &&
          !checkpoint.finished &&
          checkpoint.quickFinalists === task.quickFinalists
          ? checkpoint.progress
          : undefined,
      )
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
      persist([...batch.values()], data.hints, data.progress, !!data.finished && !review)
      if (data.finished && review) return checkCones(data.progress)
      show(data.progress.total ? data.progress : undefined)
      if (!data.finished) return
      if (depth === 'review')
        return finish(data.progress.total ? '整套光锥复核完成' : '已复核光锥，无需重复试算。')
      if (depth === 'deep') setDepth('wide')
      finish(
        solo || verify
          ? (verify?.name ?? solo!.line.name) + ' · 6 场完成'
          : scopes[depth].name + '完成',
      )
      // 仅主任务完整结束后启动附加关卡，中止、报错、单队补测均不触发。
      if (task) onSuccess?.()
    }
    if (depth === 'review') return checkCones()
    const adaptive = !solo && !verify && depth !== 'full'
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
    localGrade,
    depth,
    setDepth: (value: Depth) => {
      pickedDepth.current = true
      setDepth(value)
    },
    checkpoint,
    results,
    progress,
    running,
    run,
    verify: (row: TestRow) => run('wide', undefined, row),
    stop,
    plan,
    matching,
    message,
    warning,
    retry: () => reload((i) => i + 1),
  }
}
