import { Worker } from 'node:worker_threads'
import { defaultThreads } from './capacity'
import {
  BattleScheduler,
  transferList,
  type Message,
  type Request,
  type Result,
} from '../engine/scheduler'
export type { Request } from '../engine/scheduler'
type Work = {
  task: Request
  signal: AbortSignal
  accept: (v: unknown) => void
  reject: (error: Error) => void
}
type Lane = { worker: Worker; running?: Work; alarm?: NodeJS.Timeout }
export { defaultThreads }

// 有界常驻线程池。小请求使用一个线程，长批次只投递一小段工作，允许其他请求轮流进入。
export class SimulationPool extends BattleScheduler {
  private lanes: Lane[] = []
  private queue: Work[] = []
  private closed = false
  constructor(
    private url: URL,
    size = defaultThreads(),
  ) {
    super(size)
    if (size > 4) throw Error('线程数需为 1 至 4')
    for (let i = 0; i < size; i++) this.build(i)
  }
  private build(i: number) {
    const lane: Lane = { worker: new Worker(this.url) }
    this.lanes[i] = lane
    lane.worker.on('message', (reply: Message) => {
      const job = lane.running
      if (!job) return
      clearTimeout(lane.alarm)
      lane.running = undefined
      if (job.signal.aborted) job.reject(new Error('已取消推演'))
      else if ('error' in reply) job.reject(new Error(reply.error))
      else job.accept(reply.value)
      this.pump()
    })
    lane.worker.on('error', () => console.error('推演工作线程异常'))
    lane.worker.on('exit', () => {
      clearTimeout(lane.alarm)
      lane.running?.reject(new Error('计算超时或工作线程已退出'))
      if (!this.closed) {
        this.build(i)
        this.pump()
      }
    })
  }
  private pump() {
    if (this.closed) return
    for (const lane of this.lanes) {
      if (lane.running) continue
      let current = this.queue.shift()
      while (current?.signal.aborted) {
        current.reject(new Error('已取消推演'))
        current = this.queue.shift()
      }
      if (!current) return
      lane.running = current
      const t = current.task
      lane.alarm = setTimeout(() => void lane.worker.terminate(), 70000)
      lane.worker.postMessage(t, transferList(t))
    }
  }
  protected send<T extends Request>(task: T, signal: AbortSignal): Promise<Result[T['kind']]> {
    return new Promise((resolve, reject) => {
      if (this.closed || signal.aborted) {
        reject(new Error('已取消推演'))
        return
      }
      this.queue.push({ task, signal, accept: (v) => resolve(v as Result[T['kind']]), reject })
      this.pump()
    })
  }
  async close() {
    this.closed = true
    for (const work of this.queue.splice(0)) work.reject(new Error('线程池关闭'))
    await Promise.all(this.lanes.map((l) => l.worker.terminate()))
  }
}
