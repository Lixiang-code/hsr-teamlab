import type { Trial } from '../engine/teamBench'
import { stat } from './numbers'
import { sprintProgress } from '../engine/rush'

// 标记按原始行动值判断。299.99 不能因保留一位小数变成看似超时的 300。
export function sprintTime(value: number) {
  return value < 300 && value >= 299.95 ? '<300' : stat(value)
}

export function sprintMetric(trial: Trial, mode: number) {
  const time = trial.bestAV
  if (time != null) {
    const value = sprintTime(time)
    const fast = time < 300
    return {
      state: 'clear',
      value,
      label: value + ' 行动值',
      note: fast ? '300 内' : '',
      fast,
    } as const
  }
  // 旧快照没有继续测试 300 之后的战斗。不能以评分靶均伤推算清场时刻或剩余生命。
  const progress = sprintProgress(trial, mode)
  if (progress == null)
    return {
      state: 'pending',
      value: '待补测',
      label: '待补测',
      note: '仅测 300',
      fast: false,
    } as const
  const value = stat(Math.min(99.9, progress * 100)) + '%'
  const note = trial.bestWipe == null ? '未通关' : trial.bestWipe ? '团灭' : '超时'
  return { state: 'progress', value, label: '推进 ' + value, note, fast: false } as const
}
