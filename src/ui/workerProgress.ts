import { previewInterval } from '../engine/jointRanking'

// 每个任务独立计时。Worker 减少消息拷贝，页面另挡住后台标签恢复时挤在同一帧的更新。
// 只用于中间进度，完成、失败和取消都直接交付。
export function progressGate(surface: 'worker' | 'display', last = -Infinity) {
  // 展示端留出约一帧的传输抖动余量，仍不超过每秒三次。
  const interval = surface === 'display' ? Math.ceil(1000 / 3) : previewInterval
  let next = last + interval
  return (time = performance.now()) => {
    if (time < next) return false
    next = time + interval
    return true
  }
}
