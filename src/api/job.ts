import { parentPort } from 'node:worker_threads'
import { computeTask, resultTransfers } from '../engine/computeTask'
import type { Request } from '../engine/scheduler'
parentPort!.on('message', (request: Request) => {
  try {
    const value = computeTask(request)
    parentPort!.postMessage({ value }, resultTransfers(value))
  } catch {
    parentPort!.postMessage({ error: '当前配置无法完成推演' })
  }
})
