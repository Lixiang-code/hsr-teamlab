import {
  bestRecord,
  compareLocal,
  scopes,
  type Source,
  type GuideGrade,
  type TestRow,
} from '../engine/boxGuide'
import { guidePlan, runGuide } from '../engine/boxSearch'
import { trialStatus } from '../engine/boxGuideEvidence'
import type { PersonalBox } from '../engine/personalBox'
import type { BoxConeTable } from '../engine/boxConeScores'
import type { SeasonTarget } from '../engine/seasonTargets'
import { guideHistory, guideSpace, saveGuide } from './boxGuideCache'

export type FarmPlan = {
  rows: TestRow[]
  sample: number
  count: number
  hits: number
  wins: number
  score: number
  turns: number
  won: boolean
}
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

export function farmPlan(
  box: PersonalBox,
  targets: SeasonTarget[],
  rows: TestRow[],
): FarmPlan | undefined {
  const lists = targets.map((t) =>
    rows.filter((r) => r.stage === t.id && r.trials.length >= scopes.quick.samples),
  )
  if (!targets.length || lists.some((l) => !l.length)) return
  if (targets.length === 1) {
    const target = targets[0]
    const row = lists[0].sort(
      (a, b) => b.trials.length - a.trials.length || compareLocal(target, a, b),
    )[0]
    const { score, bestTurn, bestAV, sample } = bestRecord(row, target)
    return {
      rows: [row],
      sample,
      score: score ?? 0,
      turns: bestTurn ?? 0,
      won: bestAV !== null,
      count: row.trials.length,
      wins: row.trials.filter((t) => t[2] !== null).length,
      hits: row.trials.filter((t) => trialStatus(target, t) === 'pass').length,
    }
  }
  const joint = guidePlan(targets, lists, box)
  if (!joint) return
  const { best, count, hits, wins } = joint.summary
  return {
    rows: joint.keys.map((key, i) => lists[i].find((r) => r.key === key)!),
    count,
    hits,
    wins,
    sample: best.sample,
    score: best.score,
    turns: best.turns,
    won: best.won,
  }
}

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
