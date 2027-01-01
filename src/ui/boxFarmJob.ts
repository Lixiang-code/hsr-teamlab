import { type Source, type GuideGrade, type TestRow } from '../engine/boxGuide'
import { runGuide } from '../engine/boxSearch'
import type { PersonalBox } from '../engine/personalBox'
import type { BoxConeTable } from '../engine/boxConeScores'
import type { SeasonTarget } from '../engine/seasonTargets'
import { guideHistory, guideSpace, saveGuide } from './boxGuideCache'

import { farmPlan, type FarmPlan } from '../engine/boxPlan'
export { farmPlan, type FarmPlan }
export type FarmRequest = {
  box: PersonalBox
  grade: GuideGrade
  targets: SeasonTarget[]
  // 只读请求不携带候选，即使没有成绩也绝不启动战斗。
  fill?: { lists: Source[][]; scores?: BoxConeTable }
}
export type FarmReply =
  | { type: 'progress'; done: number; total: number; phase: string }
  | { type: 'picked'; plan?: FarmPlan; volatile: boolean; done: number; reused: number }
  | { type: 'error'; message: string }

// 在攻略 Worker 中逐组读写，主线程只接收选中的配装。补算不替换用户正在续跑的搜索进度。
export async function farmJob(
  { box, targets, grade, fill }: FarmRequest,
  send: (result: FarmReply) => void,
) {
  const space = await guideSpace(box, grade)
  let volatile = false
  const history = await guideHistory(space, targets, grade).catch(() => {
    volatile = true
    return { rows: [] }
  })
  const rows = new Map(history.rows.map((r) => [r.key, r]))
  const existing = farmPlan(box, targets, history.rows)
  if (!fill || existing) {
    send({ type: 'picked', plan: existing, volatile, done: 0, reused: 0 })
    return
  }
  if (fill.lists.some((l) => !l.length)) {
    send({ type: 'picked', volatile, done: 0, reused: 0 })
    return
  }
  const batch = new Map<string, TestRow>()
  let last = -Infinity
  const p = runGuide(
    { box, grade, ...fill, depth: 'quick', known: {}, history: Object.fromEntries(rows) },
    (progress, r) => {
      if (r) {
        const prev = rows.get(r.key)
        const merged = prev
          ? { ...r, trials: prev.trials.concat(r.trials), damage: prev.damage.concat(r.damage) }
          : r
        rows.set(r.key, merged)
        batch.set(r.key, merged)
      }
      if (!progress.planning && performance.now() - last >= 340) {
        send({ type: 'progress', done: progress.done, total: progress.total, phase: progress.phase })
        last = performance.now()
      }
    },
  )
  if (batch.size)
    await saveGuide(space, grade, [...batch.values()], []).catch(() => {
      volatile = true
    })
  send({
    type: 'picked',
    plan: farmPlan(box, targets, [...rows.values()]),
    volatile,
    done: p.done,
    reused: p.reused,
  })
}
