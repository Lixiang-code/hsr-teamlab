import { BudgetTooShort, type RunBudget } from '../engine/budget'
import { resultTransfers } from '../engine/computeTask'

// 子线程只接收可重算的分块，不向主界面发送逐场日志。计时超限单独处理，不能当作计算错误重跑。
export function answerPart<T, R>(task: T, local: (task: T) => R) {
  try {
    const value = local(task)
    self.postMessage({ value }, { transfer: resultTransfers(value) })
  } catch (error) {
    self.postMessage({ error: error instanceof BudgetTooShort ? 'deadline' : 'failed' })
  }
}

type Lane = { worker: Worker; busy: boolean }
type Reply<R> = { value: R } | { error: 'failed' | 'deadline' }

// 短预算只使用已预热的计算线程。长预算允许在设备上限内增开线程。
export function parallelismFor(budget: RunBudget, capacity: number, ready = 0) {
  const fresh = 'samples' in budget ? 6 : budget.seconds <= 2 ? 1 : budget.seconds <= 4 ? 2 : 4
  return Math.max(1, Math.min(capacity, Math.max(fresh, ready)))
}
export class LocalPool<T extends { until: number }, R> {
  private lanes: Lane[] = []
  private single = false
  private waiters: Array<() => void> = []
  private active = 0
  constructor(private size: number) {}
  get readyCount() {
    return this.single ? 0 : this.lanes.length
  }
  get threads() {
    return this.single ? 1 : Math.max(1, this.active)
  }
  private lane() {
    if (this.single || this.size <= 1) return
    const idle = this.lanes.find((l) => !l.busy)
    if (idle) return idle
    if (this.lanes.length >= this.size) return
    try {
      const w = new Worker(self.location.href, { type: 'module', name: 'hsr-part' })
      const lane = { worker: w, busy: false }
      this.lanes.push(lane)
      return lane
    } catch {
      this.single = true
    }
  }

  async exec(task: T, local: (task: T) => R): Promise<R> {
    if (this.active >= this.size) await new Promise<void>((resume) => this.waiters.push(resume))
    else this.active++
    const lane = this.lane()
    try {
      if (!lane) return local(task)
      lane.busy = true
      const w = lane.worker
      // 极慢设备上的在途分块不占用剩余方案的时间，也不能在下一次提交后继续算。
      let timer: ReturnType<typeof setTimeout> | undefined
      const reply = await new Promise<Reply<R> | null>((done) => {
        if (Number.isFinite(task.until)) {
          const remaining = task.until - performance.timeOrigin - performance.now()
          if (remaining <= 0) {
            done({ error: 'deadline' })
            return
          }
          timer = setTimeout(() => {
            w.terminate()
            this.lanes.splice(this.lanes.indexOf(lane), 1)
            done({ error: 'deadline' })
          }, remaining)
        }
        w.onmessage = ({ data }: MessageEvent<Reply<R>>) => done(data)
        w.onerror = (e) => {
          e.preventDefault()
          done(null)
        }
        w.onmessageerror = () => done(null)
        try {
          w.postMessage({ part: task })
        } catch {
          done(null)
        }
      })
      clearTimeout(timer)
      if (!reply) {
        this.single = true
        w.terminate()
        this.lanes.splice(this.lanes.indexOf(lane), 1)
        return local(task)
      }
      if ('error' in reply) {
        if (reply.error === 'deadline') throw new BudgetTooShort()
        throw new Error('本机计算分块未完成。')
      }
      return reply.value
    } finally {
      if (lane) {
        const w = lane.worker
        w.onmessage = w.onmessageerror = w.onerror = null
        lane.busy = false
      }
      const next = this.waiters.shift()
      if (next) next()
      else this.active--
    }
  }
}
