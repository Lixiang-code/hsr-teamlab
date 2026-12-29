import { BudgetTooShort, type RunBudget } from '../engine/budget'
import { resultTransfers } from '../engine/computeTask'
import type { Config } from '../engine/model'

type Task = { until: number; config: Config }
export type PartMessage<T extends Task> = { part: T | Omit<T, 'config'> | null }
// 一个子线程同一时刻只接一个分块。连续使用同一份配置时，只再发送样本范围、策略等分块参数。
// 缓存仅属于当前提交，空消息释放最后一份配置，换线程后必须重新发送。
let config: Config | undefined

// 子线程只接收可重算的分块，不向主界面发送逐场日志。计时超限单独处理，不能当作计算错误重跑。
export function answerPart<T extends Task, R>({ part }: PartMessage<T>, local: (task: T) => R) {
  if (part === null) {
    config = undefined
    return
  }
  try {
    if ('config' in part) config = part.config
    if (!config) throw Error('计算分块缺少配置')
    const value = local(Object.assign(part, { config }) as T)
    self.postMessage({ value }, { transfer: resultTransfers(value) })
  } catch (error) {
    self.postMessage({ error: error instanceof BudgetTooShort ? 'deadline' : 'failed' })
  }
}

type Lane = { worker: Worker; busy: boolean; config?: Config }
type Reply<R> = { value: R } | { error: 'failed' | 'deadline' }

// 短预算只使用已预热的计算线程。长预算允许在设备上限内增开线程。
export function parallelismFor(budget: RunBudget, capacity: number, ready = 0) {
  const fresh = 'samples' in budget ? 6 : budget.seconds <= 2 ? 1 : budget.seconds <= 4 ? 2 : 4
  return Math.max(1, Math.min(capacity, Math.max(fresh, ready)))
}
export class LocalPool<T extends Task, R> {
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
  finish() {
    if (this.single) {
      for (const lane of this.lanes) lane.worker.terminate()
      this.lanes = []
      return
    }
    for (const lane of this.lanes) {
      if (!lane.config) continue
      lane.config = undefined
      lane.worker.postMessage({ part: null } satisfies PartMessage<T>)
    }
  }
  private lane(config: Config): Lane | undefined {
    if (this.single || this.size <= 1) return
    const idle =
      this.lanes.find((l) => !l.busy && l.config === config) ?? this.lanes.find((l) => !l.busy)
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
    const lane = this.lane(task.config)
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
          if (lane.config === task.config) {
            const { config, ...part } = task
            w.postMessage({ part } satisfies PartMessage<T>)
          } else {
            w.postMessage({ part: task } satisfies PartMessage<T>)
            lane.config = task.config
          }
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
