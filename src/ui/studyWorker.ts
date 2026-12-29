import {
  searchOutfits,
  type OutfitPreview,
  type OutfitRequest,
  type OutfitResult,
} from '../engine/outfitStudy'
import { searchJoint } from '../engine/joint'
import type { JointPreview, JointReport } from '../engine/jointRanking'
import type { JointRequest } from '../engine/poolInvestment'
import { searchPool, type PoolResult } from '../engine/poolSearch'
import type { PoolRequest } from '../engine/poolTeams'
import { recommendGold, type GoldResult } from '../engine/gold'
import type { GoldRequest } from '../engine/goldTypes'
import { searchWithBudget, type SearchRequest, type SearchResult } from '../engine/search'
import {
  solveAssignmentWithBudget,
  type AssignmentRequest,
  type AssignmentResult,
} from '../engine/assignment'
import { studyBlock, type StudyPart, type StudyClock } from '../engine/studyBudget'
import { reviewSeason, type SeasonReview } from '../engine/seasonReview'
import { searchOrder } from '../engine/orderStudy'
import type { OrderReport, OrderRequest } from '../engine/orderTypes'
import type { Config } from '../engine/model'
import type { RunBudget } from '../engine/budget'
import { LocalPool, answerPart, parallelismFor, type PartMessage } from './parallel'
import { progressGate } from './workerProgress'

export type StudyRequest =
  | SearchRequest
  | { assignment: AssignmentRequest }
  | { seasonReview: Config[] }
  | { gold: GoldRequest }
  | { pool: PoolRequest }
  | { joint: JointRequest }
  | { outfit: OutfitRequest }
  | { order: OrderRequest }
type StudyJob = StudyRequest & {
  started: number
  budget: RunBudget
  threads: number
}
type Reports = {
  result: SearchResult
  assignment: AssignmentResult
  seasonReview: SeasonReview
  gold: GoldResult
  pool: PoolResult
  joint: JointReport
  outfit: OutfitResult
  order: OrderReport
}
export type StudyResult = {
  [K in keyof Reports]: Pick<Reports, K> & Partial<Record<Exclude<keyof Reports, K>, never>>
}[keyof Reports]
export type StudyResponse =
  | StudyResult
  | { preview: JointPreview }
  | { outfitPreview: OutfitPreview }
  | { progress: string }
  | { error: string }

let pool: LocalPool<StudyPart, ReturnType<typeof studyBlock>> | undefined

// 仅复用预热线程。候选、策略、时钟和结果都归本次点击所有。
self.onmessage = async ({ data }: MessageEvent<StudyJob | PartMessage<StudyPart>>) => {
  if ('part' in data) return answerPart(data, studyBlock)
  try {
    // 与普通推演共用页面提交时刻。短预算优先利用已加载的主计算线程，
    // 避免冷启多个子线程挤掉最低两场。长预算及固定千场可以分块并行。
    const startTime = Math.min(performance.now(), data.started - performance.timeOrigin)
    const { budget, threads } = data
    const count =
      'joint' in data && data.joint.members.length > 4
        ? Math.min(4, threads)
        : parallelismFor(budget, threads, pool?.readyCount)
    const workers =
      count > 1
        ? (pool ??= new LocalPool<StudyPart, ReturnType<typeof studyBlock>>(threads))
        : undefined
    const due = progressGate('worker')
    const clock: StudyClock = {
      workers: count,
      startTime,
      progress: (progress) => {
        if (due()) self.postMessage({ progress })
      },
      execute: workers ? (part) => workers.exec(part, studyBlock) : undefined,
    }
    if ('order' in data) {
      self.postMessage({ order: await searchOrder(data.order, budget, clock) })
    } else if ('joint' in data) {
      const joint = await searchJoint(data.joint, budget, {
        ...clock,
        preview: (preview) => self.postMessage({ preview }),
      })
      self.postMessage({ joint })
    } else if ('outfit' in data) {
      const outfit = await searchOutfits(data.outfit, budget, {
        ...clock,
        preview: (outfitPreview) => self.postMessage({ outfitPreview }),
      })
      self.postMessage({ outfit })
    } else if ('pool' in data) {
      self.postMessage({ pool: await searchPool(data.pool, budget, clock) })
    } else if ('gold' in data) {
      self.postMessage({ gold: await recommendGold(data.gold, budget, clock) })
    } else if ('seasonReview' in data) {
      self.postMessage({
        seasonReview: await reviewSeason(data.seasonReview, budget, clock),
      })
    } else if ('assignment' in data) {
      const assignment = await solveAssignmentWithBudget(data.assignment, budget, clock)
      self.postMessage({ assignment })
    } else {
      const result = await searchWithBudget(data, budget, clock)
      self.postMessage({ result })
    }
    workers?.finish()
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : '当前方案无法完成比较',
    })
  }
}
