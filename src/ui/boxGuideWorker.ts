import type { TestRow } from '../engine/boxGuide'
import type { BoxPart } from '../engine/boxJoint'
import {
  guidePlan,
  runGuide,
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
  | { type: 'joint'; box: SearchInput['box']; targets: SeasonTarget[]; lists: BoxPart[][] }
const send = (msg: GuideMessage) => self.postMessage(msg)

function calculate(input: SearchInput) {
  let last = -Infinity
  let rows: TestRow[] = [],
    hints: GuideHint[] = []
  function publish(progress: GuideProgress, finished = false) {
    last = performance.now()
    send({ type: 'results', progress, rows, hints, finished })
    rows = []
    hints = []
  }
  const result = runGuide(input, (progress, row, hint) => {
    if (row) rows.push(row)
    if (hint) hints.push(hint)
    if (performance.now() - last >= 340) publish(progress)
  })
  publish(result, true)
}
self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    if (data.type === 'joint')
      send({ type: 'joint', plan: guidePlan(data.targets, data.lists, data.box) })
    else calculate(data.input)
  } catch (e) {
    send({ type: 'error', message: e instanceof Error ? e.message : '本机试算失败，请重试。' })
  }
}
