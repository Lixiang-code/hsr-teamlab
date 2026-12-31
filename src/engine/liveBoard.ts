// 客户端仅切换已完整发布的版本。无动态源时沿用随安装包发布的快照。
// 榜单配装规则独立于战斗版本。更新时不能将旧的投入成绩套用到新面板上。
export const budgetRule = 'relic-step-1'
// 第一版高配六魂沿用高配遗器，不能把那批分金成绩套在顶配遗器上。
export const highBudgetRule = 'high-16-2'
// 以文件内容建立链，允许浏览器漏过中间发布。无可用差异的文件只保留完整入口。
export type BoardTransfer = {
  v: 1
  files: Record<string, string>
  history: {
    revision: string
    changes: Record<string, [from: string, to: string, patch: string]>
  }[]
}
export type BoardManifest = {
  rebuild?: {
    phase: 'base' | 'optimizers' | 'replay' | 'cutover' | 'blocked'
    updatedAt: number
    done?: number
    total?: number
  }
  transfer?: BoardTransfer
  fileSet?: string
  highBudget?: boolean
  highDone?: number
  highTotal?: number
  orderDone?: number
  orderTotal?: number
  orderWins?: number
  warehouseDone?: number
  warehouseTotal?: number
  warehouseStale?: number
  tacticDone?: number
  tacticTotal?: number
  tacticWins?: number
  tacticDeep?: number
  tacticClose?: number
  tacticDeferred?: number
  tacticWaiting?: number
  tacticMismatch?: number
  budgetRule?: string
  active: true
  revision: string
  version: string
  stamp: string
  publishedAt: number
  state: 'running' | 'done' | 'failed' | 'ready' | 'paused'
  kind: 'full' | 'incremental'
  completed: number
  total: number
  covered: number
  expected: number
  round: number
  kit: number
  errors: number
  probes?: number
  jobId?: string
  jobDone?: number
  jobTarget?: number
  budget?: boolean
}
let current: BoardManifest | undefined
let installed = ''
const watchers = new Set<() => void>()
export const getBoardStatus = () => current
export const getRevision = () => installed
export function subscribeBoards(fn: () => void) {
  watchers.add(fn)
  return () => {
    watchers.delete(fn)
  }
}
export function activate(manifest: BoardManifest, dataChanged = true) {
  current = manifest
  if (dataChanged) installed = manifest.revision
  for (const fn of watchers) fn()
}
export const boardUrl = (path: string, revision = getRevision()) =>
  revision ? '/api/boards/' + revision + path : path
