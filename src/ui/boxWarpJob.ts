import { recoverWarp, syncWarpRows } from './boxWarpSync'
import { compareWarp, type WarpInputs, type WarpProgress, type WarpHistory } from '../engine/warpSearch'
import { readWarp } from './boxWarpCache'
import { guideHistory, guideSpace, saveGuide } from './boxGuideCache'

export type WarpResult = Omit<ReturnType<typeof compareWarp>, 'updates'> & {
  volatile: boolean
  synced: number
  recovered?: boolean
}
export type WarpMessage =
  | { type: 'progress'; progress: WarpProgress; batch?: WarpHistory }
  | { type: 'result'; result: WarpResult }
  | { type: 'empty' }
  | { type: 'error'; message: string }

export async function warpJob(
  input: WarpInputs,
  send: (msg: WarpMessage) => void,
  restoreOnly = false,
) {
  const space = await guideSpace(input.box, input.grade)
  let volatile = false
  const [history, cache] = await Promise.all([
    guideHistory(space, input.nodes, input.grade).catch(() => {
      volatile = true
      return { rows: [], hints: {}, completedDepth: undefined }
    }),
    readWarp(input).catch(() => {
      volatile = true
      return new Map()
    }),
  ])
  if (restoreOnly) {
    const synced = await syncWarpRows(space, input, history, cache)
    const report = recoverWarp(input, history, cache)
    if (report) send({ type: 'result', result: { ...report, synced, volatile } })
    else send({ type: 'empty' })
    return
  }
  // 求解为同步循环。让主线程在每轮进度消息时提交已完成的样本，关页后可接着补算。
  let last = -Infinity
  let batch: WarpHistory = new Map()
  const { updates, ...result } = compareWarp(
    input,
    history.rows,
    cache,
    (progress) => {
      if (performance.now() - last < 340) return
      last = performance.now()
      send({ type: 'progress', progress, batch: batch.size ? batch : undefined })
      batch = new Map()
    },
    undefined,
    (key, data) => batch.set(key, data),
    history.hints,
    history.completedDepth,
  )
  if (batch.size)
    send({
      type: 'progress',
      progress: { ...result.stats, phase: '保存本组结果', done: 1, total: 1 },
      batch,
    })
  const synced = await syncWarpRows(space, input, history, cache).catch(() => {
    volatile = true
    return 0
  })
  if (!volatile && result.depth === 'wide' && result.before && !history.completedDepth) {
    await saveGuide(space, input.grade, [], [], undefined, input.nodes).catch(() => {
      volatile = true
    })
  }
  send({ type: 'result', result: { ...result, volatile, synced } })
}
