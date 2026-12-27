import { Cpu } from 'lucide-react'
import type { RunBudget } from '../engine/budget'
import type { ReactNode } from 'react'
import type { BattleProgress } from './manual'
import './local.css'

// 进度只对应当前阶段。训练、抽样和配速各自使用独立的计数单位。
export function OperationStatus({
  active = false,
  budget,
  progress,
  children,
}: {
  active?: boolean
  budget?: RunBudget
  progress?: BattleProgress | null
  children?: ReactNode
}) {
  const running = active ? progress : null
  // 单次计算与战报汇总是一步完成的操作，只标阶段，避免在批量接近完成时突然显示 0 / 1。
  const timed = budget && 'seconds' in budget
  const measured = running && running.total > 1
  const stage = running?.stage || '准备中'
  return (
    <span className="operation-status">
      <span className="operation-device">
        <Cpu size={14} aria-hidden />
        本机计算
        {running && running.threads > 0 && ' · ' + running.threads + ' 线程'}
      </span>
      {active ? (
        <>
          <span className="operation-stage" role="status">
            {stage}
          </span>
          {measured && (
            <>
              <span className="operation-count" aria-hidden>
                {Math.floor(running.done).toLocaleString('zh-CN')} / {timed && '预计 '}
                {Math.ceil(running.total).toLocaleString('zh-CN')}
              </span>
              <progress
                aria-label={stage + (timed ? '预计进度' : '进度')}
                value={running.done}
                max={running.total}
              />
            </>
          )}
        </>
      ) : children ? (
        <span>{children}</span>
      ) : null}
    </span>
  )
}
