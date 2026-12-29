// 一次只发一个工作窗口，按队列独立轮转。晋升和退役复查共享日志锁，不能共享排队条件。
const turns = [
  'order',
  'discover',
  'tactic',
  'promote',
  'review',
  'warehouse',
  'order',
  'discover',
  'tactic',
  'promote',
  'survival',
  'warehouse',
] as const
export type IdleKind = (typeof turns)[number]
export type IdleInputs = {
  jobId: string
  maintenance: boolean
  plan?: number
  tactic?: number
  warehouse?: number
  assessment?: number
  roster: number
  discovery: number
}
export type IdleJob = { kind: IdleKind; revision: string }
const seconds = '30'
export function idleCommand(kind: IdleKind) {
  const time = ['--seconds', seconds]
  if (kind === 'order' || kind === 'tactic' || kind === 'warehouse' || kind === 'discover')
    return { script: 'board-' + kind, args: time }
  const action =
    kind === 'review'
      ? ['review', '--auto', '--assess']
      : kind === 'promote'
        ? ['idle', '--promote']
        : ['survival']
  return { script: 'board-maintain', args: [...action, '--slice', '320', ...time] }
}

function revision(kind: IdleKind, input: IdleInputs) {
  const { jobId, maintenance, roster, discovery } = input
  if (kind === 'order' || kind === 'tactic' || kind === 'warehouse') {
    const plan = kind === 'order' ? input.plan : input[kind]
    return plan === undefined ? undefined : jobId + '/' + plan
  }
  if (!maintenance) return
  const generation = jobId + '/' + roster
  if (kind === 'review') return generation + '/' + (input.assessment ?? 0)
  return kind === 'promote' ? generation + '/' + discovery : generation
}

export class IdleRotation {
  cursor: number
  private waiting = new Map<IdleKind, string>()
  private retryAt = new Map<IdleKind, number>()
  constructor(cursor = 0) {
    this.cursor = Number.isSafeInteger(cursor) && cursor >= 0 && cursor < turns.length ? cursor : 0
  }
  take(input: IdleInputs, now = Date.now()): IdleJob | undefined {
    for (let i = 0; i < turns.length; i++) {
      const kind = turns[this.cursor]
      this.cursor = (this.cursor + 1) % turns.length
      const rev = revision(kind, input)
      if (rev === undefined || this.waiting.get(kind) === rev || (this.retryAt.get(kind) ?? 0) > now)
        continue
      return { kind, revision: rev }
    }
  }
  finish(job: IdleJob, code: number, now = Date.now()) {
    const { kind, revision } = job
    // 退出码 3 表示当前输入已处理完毕。只休眠这一种队列，失败也只退避该队列。
    if (code === 3) this.waiting.set(kind, revision)
    else this.waiting.delete(kind)
    if (code !== 0 && code !== 3) this.retryAt.set(kind, now + 180_000)
    else this.retryAt.delete(kind)
  }
}
