import { isPlight } from '../engine/boxPlan'
import { readReports, saveReport, reportKey } from './boxWarpReports'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { guideSources, type GuideGrade } from '../engine/boxGuide'
import { getRevision } from '../engine/liveBoard'
import { loadSeason } from '../engine/seasonRanking'
import type { PersonalBox } from '../engine/personalBox'
import { virtualBox, type WarpPick } from '../engine/boxWarp'
import type { WarpInputs, WarpProgress, WarpDepth } from '../engine/warpSearch'
import { prepareBoards } from './LiveBoard'
import { guideSettings, modeSettings } from './boxGuideSettings'
import { persistWarp, hasWarpHistory } from './boxWarpCache'
import { activeList } from './seasonOrder'
import { boxGuideScores, makeGuideWorker } from './useBoxGuide'
import { farmGroups, farmNames, type FarmGroup, type FarmScope } from './useBoxFarm'
import type { WarpResult, WarpMessage } from './boxWarpJob'

// 参考名单是可选输入。网络不可用时，允许已有攻略及本地预设直接计算。
async function reference<T>(request: Promise<T>, ms = 3500): Promise<T | undefined> {
  let handle: number | undefined
  try {
    return await Promise.race([
      request.catch(() => undefined),
      new Promise<undefined>((resolve) => {
        handle = window.setTimeout(() => resolve(undefined), ms)
      }),
    ])
  } finally {
    window.clearTimeout(handle)
  }
}
type Task = { worker: Worker; cancel?: () => void }
type Progress = { group: string; index: number; total: number; step?: WarpProgress }
export type WarpGrade = GuideGrade | 'guide'
export type WarpReport = WarpResult & { group: FarmGroup; grade: GuideGrade }
function compare(
  task: Task,
  input: WarpInputs,
  onStep: (p: WarpProgress) => void,
  restoreOnly = false,
) {
  const writes: Promise<void>[] = []
  let failed = false
  return new Promise<WarpResult | undefined>((resolve, reject) => {
    task.cancel = () => reject(Error('已停止'))
    task.worker.onerror = () => reject(Error('本机计算中断，请重试。'))
    task.worker.onmessage = ({ data }: MessageEvent<WarpMessage>) => {
      if (data.type === 'progress') {
        if (data.batch)
          writes.push(
            persistWarp(input.grade, data.batch).catch(() => {
              failed = true
            }),
          )
        onStep(data.progress)
      } else if (data.type === 'result')
        void Promise.all(writes).then(() =>
          resolve({ ...data.result, volatile: data.result.volatile || failed }),
        )
      else if (data.type === 'empty') resolve(undefined)
      else reject(Error(data.message))
    }
    task.worker.postMessage({ type: 'warp', input, restoreOnly })
  })
}
type Selection = {
  depth: WarpDepth
  picks: WarpPick[]
  grade: WarpGrade
  mode: string
  scope: FarmScope
  includePlight: boolean
  plightAfterOnly: boolean
}
export function useBoxWarp(
  box: PersonalBox,
  onRunning: (v: boolean) => void,
  restored: WarpReport[],
  selection: Selection,
) {
  const { depth, picks, grade: selected, mode, scope, includePlight, plightAfterOnly } = selection
  const activeNodes = activeList()
  const groups = useMemo(() => {
    if (!picks.length) return []
    const defaultGrade = guideSettings().grade
    return farmGroups(activeNodes, scope)
      .filter((g) =>
        mode === 'plight'
          ? isPlight(g.nodes[0])
          : (mode === 'all' || g.nodes[0].mode === mode) && (includePlight || !isPlight(g.nodes[0])),
      )
      .map((group) => {
        const grade =
          selected === 'guide' ? modeSettings(group.nodes[0].mode, defaultGrade).grade : selected
        const afterOnly = plightAfterOnly && isPlight(group.nodes[0])
        return {
          group,
          grade,
          afterOnly,
          key: reportKey(box, picks, group.id, grade, afterOnly, depth),
        }
      })
  }, [box, picks, selected, depth, mode, scope, includePlight, plightAfterOnly, activeNodes])
  const [records, store] = useState(
    () =>
      new Map(
        restored.map((r) => [reportKey(box, picks, r.group.id, r.grade, !!r.afterOnly, r.depth), r]),
      ),
  )
  const reports = useMemo(() => groups.flatMap(({ key }) => records.get(key) ?? []), [groups, records])
  const [status, update] = useState<Progress>()
  const [notice, warn] = useState('')
  const [canRecover, offerRecovery] = useState(false)
  const [fresh, markFresh] = useState(false)
  const task = useRef<Task | undefined>(undefined)
  function clear() {
    markFresh(false)
    warn('')
  }
  // 旧版只保留最后一次选择。首次打开后把它也迁到分组缓存，不覆盖其他标签页的新结果。
  const initial = useRef(records)
  useLayoutEffect(() => {
    for (const [key, report] of initial.current)
      void saveReport(key, report, true).catch(() => warn('本机报告未能持久保存。'))
  }, [])
  function remember(entries: [string, WarpReport][]) {
    if (!entries.length) return
    store((prev) => {
      const copy = new Map(prev)
      for (const [key, report] of entries) copy.set(key, report)
      return copy
    })
  }
  useLayoutEffect(() => {
    let cancelled = false
    offerRecovery(false)
    const missing = groups.filter((g) => !records.has(g.key))
    if (missing.length)
      void readReports(missing.map((g) => g.key))
        .then((found) => {
          if (cancelled || task.current) return
          const entries: [string, WarpReport][] = []
          found.forEach((report, i) => {
            const { group, key, grade, afterOnly } = missing[i]
            if (
              report?.group?.id === group.id &&
              (report.depth ?? 'wide') === depth &&
              report.grade === grade &&
              !!report.afterOnly === afterOnly
            )
              entries.push([key, report])
          })
          remember(entries)
          const absent = missing.filter((_, i) => !found[i])
          if (absent.length)
            void hasWarpHistory(absent)
              .then((value) => {
                if (!cancelled && !task.current) offerRecovery(value)
              })
              .catch(() => {})
        })
        .catch(() => {
          if (!cancelled) warn('本机报告暂时无法读取。')
        })
    clear()
    return () => {
      cancelled = true
    }
  }, [groups])
  function cancel() {
    const t = task.current
    task.current = undefined
    t?.cancel?.()
    t?.worker.terminate()
    onRunning(false)
  }
  useLayoutEffect(() => cancel, [box, onRunning])
  async function start(restoreOnly = false) {
    if (task.current || !picks.length) return
    warn('')
    markFresh(true)
    let t: Task
    try {
      t = { worker: makeGuideWorker() }
    } catch {
      warn('此浏览器无法启动本机计算线程。')
      return
    }
    task.current = t
    const active = () => task.current === t
    onRunning(true)
    update({ group: '正在读取我的攻略与候选队伍', index: 0, total: 0 })
    try {
      if (restoreOnly) {
        let recovered = 0
        for (const [i, { group, key, grade, afterOnly }] of groups.entries()) {
          if (!active()) return
          if (records.has(key)) continue
          update({ group: '正在整理已有样本 · ' + group.title, index: i + 1, total: groups.length })
          const report = await compare(
            t,
            {
              box,
              picks,
              grade,
              nodes: group.nodes,
              depth,
              plightAfterOnly: afterOnly,
              beforeLists: [],
              afterLists: [],
            },
            () => {},
            true,
          )
          if (!report || !active()) continue
          const item = { group, grade, ...report }
          remember([[key, item]])
          await saveReport(key, item)
          recovered++
        }
        if (active()) {
          warn(
            recovered
              ? '已用现有样本整理 ' + recovered + ' 组，未启动新战斗。'
              : '没有满足当前选择的完整样本，可点计算补齐。',
          )
          offerRecovery(false)
        }
        return
      }
      offerRecovery(false)
      const { after } = virtualBox(box, picks)
      // 从上次抽卡页直接重开时，也尝试取得与「我的攻略」一致的当期候选。
      await reference(prepareBoards())
      if (!active()) return
      const revision = getRevision()
      // 同次比较冻结节点和候选。后台滚动发布只影响下次启动，读不到参考榜仍可用自己的队伍。
      const rating = reference(boxGuideScores())
      const sources = await Promise.all(
        groups.map(async ({ group: { nodes }, grade, afterOnly }) => {
          const data = await Promise.all(nodes.map((n) => reference(loadSeason(n, revision))))
          const lists = (b: PersonalBox) => nodes.map((n, k) => guideSources(b, n, data[k]))
          const beforeLists = afterOnly ? [] : lists(box)
          return {
            grade,
            offline: data.some((r) => !r),
            beforeLists,
            plightAfterOnly: afterOnly,
            afterLists: afterOnly || picks.some((p) => p.kind === 'hero') ? lists(after) : beforeLists,
          }
        }),
      )
      const scores = await rating
      let offline = false,
        volatile = false
      for (const [i, { group, key }] of groups.entries()) {
        if (!active()) return
        const { nodes } = group
        const progress = {
          group: farmNames[nodes[0].mode] + ' · ' + group.title,
          index: i + 1,
          total: groups.length,
        }
        update(progress)
        const { grade, beforeLists, afterLists } = sources[i]
        offline ||= sources[i].offline
        const result = await compare(
          t,
          {
            box,
            grade,
            picks,
            nodes,
            scores,
            beforeLists,
            depth,
            plightAfterOnly: sources[i].plightAfterOnly,
            afterLists,
          },
          (step) => {
            if (active()) update({ ...progress, step })
          },
        )
        if (!active()) return
        if (!result) throw Error('本组未返回计算结果')
        volatile ||= result.volatile
        const report = { group, grade, ...result }
        remember([[key, report]])
        await saveReport(key, report).catch(() => {
          volatile = true
        })
      }
      if (!active()) return
      warn(
        [
          offline ? '部分节点使用本地预设。' : '',
          !scores ? '光锥评分未载入，使用图鉴推荐。' : '',
          volatile ? '本机缓存不可用，部分记录无法复用或保存。' : '',
        ].join(''),
      )
    } catch (e) {
      if (active()) warn(e instanceof Error ? e.message : '比较失败，请重试。')
    } finally {
      if (active()) {
        cancel()
        update(undefined)
      }
    }
  }
  function stop() {
    cancel()
    update(undefined)
    warn('已停止。已完成的分组仍可查看，再次计算会优先复用已保存的样本。')
  }
  const restoredNote =
    !fresh && reports.length
      ? '已恢复上次比较 · ' +
        reports.length +
        '/' +
        groups.length +
        ' 组。更新「我的攻略」后可重新比较。'
      : ''
  return {
    reports,
    status,
    notice: notice || restoredNote,
    start: () => start(),
    recover: () => start(true),
    canRecover: canRecover && depth === 'wide',
    stop,
    clear,
  }
}
