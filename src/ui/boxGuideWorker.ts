import { warpJob } from './boxWarpJob'
import type { WarpInputs } from '../engine/warpSearch'
import { farmJob, type FarmRequest } from './boxFarmJob'
import type { TestRow } from '../engine/boxGuide'
import type { BoxPart } from '../engine/boxJoint'
import {
  guidePlan,
  runGuide,
  reviewGuideCones,
  type ConeReview,
  type Update,
  type GuideHint,
  type GuideProgress,
  type SearchInput,
} from '../engine/boxSearch'
import type { SeasonTarget } from '../engine/seasonTargets'

export type { GuideProgress }
export type GuideMessage =
  | {
      type: 'results'
      progress: GuideProgress
      rows: TestRow[]
      hints: GuideHint[]
      finished?: boolean
    }
  | { type: 'joint'; plan: ReturnType<typeof guidePlan> }
  | { type: 'error'; message: string }
type Request =
  | { type: 'run'; input: SearchInput }
  | { type: 'review'; input: ConeReview }
  | { type: 'joint'; box: SearchInput['box']; targets: SeasonTarget[]; lists: BoxPart[][] }
const send = (msg: GuideMessage) => self.postMessage(msg)

function calculate(request: Exclude<Request, { type: 'joint' }>) {
  let last = -Infinity
  let rows: TestRow[] = [],
    hints: GuideHint[] = []
  function publish(progress: GuideProgress, finished = false) {
    last = performance.now()
    send({ type: 'results', progress, rows, hints, finished })
    rows = []
    hints = []
  }
  const update: Update = (progress, row, hint) => {
    if (row) rows.push(row)
    if (hint) hints.push(hint)
    if (performance.now() - last >= 340) publish(progress)
  }
  const result =
    request.type === 'review'
      ? reviewGuideCones(request.input, update)
      : runGuide(request.input, update)
  publish(result, true)
}
self.onmessage = async ({
  data,
}: MessageEvent<
  | Request
  | { type: 'farm'; input: FarmRequest }
  | { type: 'warp'; input: WarpInputs; restoreOnly?: boolean }
>) => {
  try {
    if (data.type === 'warp') await warpJob(data.input, (m) => self.postMessage(m), data.restoreOnly)
    else if (data.type === 'farm') await farmJob(data.input, (m) => self.postMessage(m))
    else if (data.type === 'joint')
      send({ type: 'joint', plan: guidePlan(data.targets, data.lists, data.box) })
    else calculate(data)
  } catch (e) {
    send({ type: 'error', message: e instanceof Error ? e.message : '本机试算失败，请重试。' })
  }
}
