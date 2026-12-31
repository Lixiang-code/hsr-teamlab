import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { guideSources, quickBudget, scopes, type GuideGrade } from '../engine/boxGuide'
import { getRevision } from '../engine/liveBoard'
import type { PersonalBox } from '../engine/personalBox'
import { loadSeason } from '../engine/seasonRanking'
import type { SeasonTarget } from '../engine/seasonTargets'
import { modeNames } from '../engine/stages'
import { prepareBoards } from './LiveBoard'
import { activeList, orderSeasons } from './seasonOrder'
import { boxGuideScores, makeGuideWorker } from './useBoxGuide'
import type { FarmRequest, FarmReply, FarmPlan } from './boxFarmJob'

export type FarmScope = 'trio' | 'pair' | 'solo'
export type FarmGroup = { id: string; title: string; nodes: SeasonTarget[] }
type Entry = { plan?: FarmPlan; attempted?: boolean; added?: number }
export const farmNames = { ...modeNames, king: '异相仲裁' }

export function farmGroups(nodes: SeasonTarget[], scope: FarmScope): FarmGroup[] {
  return orderSeasons(nodes).flatMap(({ mode }) => {
    const all = nodes.filter((n) => n.mode === mode)
    const groups =
      scope === 'solo'
        ? all.map((t) => [t])
        : mode === 'king'
          ? [all.slice(0, 3), ...all.slice(3).map((t) => [t])]
          : [all.slice(0, scope === 'pair' ? 2 : 3)]
    return groups.map((nodes) => ({
      nodes,
      id: nodes.map((t) => t.id).join('/'),
      title:
        nodes.length === 1
          ? nodes[0].label
          : mode === 'king'
            ? '三骑士'
            : scope === 'trio'
              ? '星启三队'
              : '常规双队',
    }))
  })
}

type Progress = { label: string; done: number; total: number; phase: string }
type Task = { worker: Worker; abort?: () => void }
function request(
  task: Task,
  input: FarmRequest,
  progress?: (p: Extract<FarmReply, { type: 'progress' }>) => void,
) {
  return new Promise<Extract<FarmReply, { type: 'picked' }>>((resolve, reject) => {
    const w = task.worker
    task.abort = () => reject(Error('已停止'))
    w.onerror = () => reject(Error('计算线程中断，已完成的挑战会保留。'))
    w.onmessage = ({ data }: MessageEvent<FarmReply>) => {
      if (data.type === 'error') reject(Error(data.message))
      else if (data.type === 'progress') progress?.(data)
      else resolve(data)
    }
    w.postMessage({ type: 'farm', input })
  })
}

export function useBoxFarm(
  box: PersonalBox,
  grade: GuideGrade,
  scope: FarmScope,
  onRunning: (value: boolean) => void,
) {
  const [nodes, setNodes] = useState<SeasonTarget[]>([])
  const groups = useMemo(() => farmGroups(nodes, scope), [nodes, scope])
  const [records, setRecords] = useState<Record<string, Entry>>({})
  const [loading, setLoading] = useState(true)
  const [progress, setProgress] = useState<Progress>()
  const [notice, notify] = useState('')
  const [volatile, warn] = useState(false)
  const [reload, retry] = useState(0)
  const current = useRef<Task | undefined>(undefined)
  function cancel() {
    const task = current.current
    current.current = undefined
    task?.abort?.()
    task?.worker.terminate()
  }

  // 换库存、档位或分组时，先清掉旧成绩再绘制，避免短暂显示上一份刷取清单。
  useLayoutEffect(() => {
    let disposed = false
    setRecords({})
    setLoading(true)
    notify('')
    warn(false)
    async function read() {
      const task = { worker: makeGuideWorker() }
      current.current = task
      await prepareBoards()
      if (disposed) return
      const active = activeList()
      setNodes(active)
      for (const group of farmGroups(active, scope)) {
        const r = await request(task, { box, grade, targets: group.nodes })
        if (disposed) return
        if (r.volatile) warn(true)
        if (r.plan) setRecords((prev) => ({ ...prev, [group.id]: { plan: r.plan } }))
      }
    }
    void read()
      .catch(() => {
        if (!disposed) notify('读取本机成绩失败，请重试。')
      })
      .finally(() => {
        if (!disposed) {
          cancel()
          setLoading(false)
        }
      })
    return () => {
      disposed = true
      cancel()
    }
  }, [box, grade, scope, reload])

  async function fill(missing: FarmGroup[]) {
    if (loading || current.current || !missing.length) return
    const initial = { label: '正在准备', phase: '核对阵容与库存', done: 0, total: 0 }
    let task: Task
    try {
      task = { worker: makeGuideWorker() }
    } catch {
      notify('此浏览器无法启动本机计算线程。')
      return
    }
    current.current = task
    setProgress(initial)
    notify('')
    onRunning(true)
    const alive = () => current.current === task
    try {
      await prepareBoards()
      if (!alive()) return
      if (nodes !== activeList()) {
        retry((n) => n + 1)
        return
      }
      const revision = getRevision()
      const rating = boxGuideScores().catch(() => undefined)
      const read = (group: FarmGroup) =>
        Promise.all(group.nodes.map((t) => loadSeason(t, revision).catch(() => undefined)))
      // 首组备齐就开算，计算时只预取下一组。进度先用页面显示的上限，逐组替换为实际场次。
      const perNode = quickBudget(scopes.quick.teams)
      let next = read(missing[0])
      const scores = await rating
      let total = missing.reduce((n, g) => n + g.nodes.length * perNode, 0),
        done = 0,
        offline = false,
        added = 0,
        empty = 0
      for (const [i, group] of missing.entries()) {
        const label = farmNames[group.nodes[0].mode] + ' · ' + group.title
        if (!alive()) return
        setProgress({ label, phase: '读取分路成绩', done, total })
        const data = await next
        if (!alive()) return
        if (revision !== getRevision()) throw Error('榜单刚刚更新，请重新补算。')
        if (data.some((s) => !s)) offline = true
        const lists = group.nodes.map((t, j) => guideSources(box, t, data[j]))
        const max = group.nodes.length * perNode
        if (i + 1 < missing.length) next = read(missing[i + 1])
        setProgress({ label, phase: '核对本机成绩', done, total })
        const result = await request(
          task,
          { box, grade, targets: group.nodes, fill: { lists, scores } },
          (p) => {
            if (alive())
              setProgress({ label, phase: p.phase, done: done + p.done, total: total - max + p.total })
          },
        )
        if (!alive()) return
        if (result.volatile) warn(true)
        done += result.done
        total += result.done - max
        const extra = result.done - result.reused
        added += extra
        if (!result.plan) empty++
        setRecords((prev) => ({
          ...prev,
          [group.id]: { plan: result.plan, attempted: true, added: extra },
        }))
      }
      notify(
        '新增 ' +
          added +
          ' 场实测。' +
          (empty ? '有 ' + empty + ' 组未凑齐可用队伍，可切换范围或在「我的攻略」尝试智能广搜。' : '') +
          (offline ? '部分节点使用本地预设。' : '') +
          (!scores ? '光锥评分不可用，已按图鉴选装。' : ''),
      )
    } catch (e) {
      if (alive()) notify(e instanceof Error ? e.message : '未能完成试算，可重试。')
    } finally {
      if (alive()) {
        cancel()
        setProgress(undefined)
        onRunning(false)
      }
    }
  }
  function stop() {
    cancel()
    setProgress(undefined)
    onRunning(false)
    notify('已停止，已完成的组会保留。下次只补缺失的挑战。')
  }
  return {
    groups,
    records,
    loading,
    notice,
    volatile,
    progress,
    fill,
    stop,
    refresh: () => retry((n) => n + 1),
  }
}
