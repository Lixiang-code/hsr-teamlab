// 有些 Linux 运行时把 1.8 核的 cgroup 配额报告为 1。只在能确认有小数配额和
// 多个可用 CPU 时允许第二个任务，实际 CPU 消耗仍由原服务的 cgroup 限制。
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'

export function poolWidth(reported: number, requested: number, cpuMax = '', allowed = '') {
  const upper = Math.min(4, Math.max(1, Math.trunc(requested || 2)))
  let n = Math.max(1, reported)
  if (n === 1 && upper > 1) {
    const [quota, period] = cpuMax.trim().split(/\s+/).map(Number)
    if (
      period > 0 &&
      quota > period &&
      quota < 2 * period &&
      /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/.test(allowed)
    ) {
      const multiple =
        allowed.split(',').length > 1 || Number(allowed.split('-')[1]) > Number(allowed.split('-')[0])
      if (multiple) n = 2
    }
  }
  return Math.min(upper, n)
}
export function defaultThreads() {
  const n = availableParallelism(),
    max = Number(process.env.HSR_THREADS) || 2
  if (n === 1 && max > 1 && process.platform === 'linux') {
    try {
      const path = readFileSync('/proc/self/cgroup', 'utf8').match(/^0::(\/.*)$/m)?.[1]
      const allowed = readFileSync('/proc/self/status', 'utf8').match(
        /^Cpus_allowed_list:\s*([0-9,-]+)/m,
      )?.[1]
      if (path && allowed && !path.split('/').includes('..')) {
        return poolWidth(n, max, readFileSync(join('/sys/fs/cgroup', path, 'cpu.max'), 'utf8'), allowed)
      }
    } catch {
      /* 未挂载或不可读时使用运行时的保守值。 */
    }
  }
  return poolWidth(n, max)
}
