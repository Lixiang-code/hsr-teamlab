import type { ReactNode } from 'react'
import { Sparkles, Trophy, Lightbulb } from 'lucide-react'
import type { SeasonTrial } from '../engine/seasonRanking'
import type { SeasonTarget } from '../engine/seasonTargets'
import { getStage } from '../engine/stages'
import { fmt, stat } from './common'

export function StageSummary({
  target,
  choice,
  why,
  heading = '配队思路',
  children,
}: {
  target: SeasonTarget
  choice?: { name: string; note?: string }
  why: string
  heading?: string
  children: ReactNode
}) {
  return (
    <div className="sb-summary">
      <div className="sb-overview">
        <b>
          <Trophy size={16} />
          {target.season} · {target.label}
        </b>
        {children}
      </div>
      <section className="sb-rationale">
        <b>
          <Lightbulb size={16} />
          {heading}
        </b>
        <p>{why}</p>
      </section>
      <div className="sb-effect">
        <b>
          <Sparkles size={15} />
          {choice?.name ?? (target.mode === 'moc' ? '记忆紊流' : '本关规则')}
        </b>
        <p>{choice?.note || getStage(target.id)?.note}</p>
      </div>
    </div>
  )
}

export function StageAttempts({
  target,
  trials,
  sample,
}: {
  target: SeasonTarget
  trials: SeasonTrial[]
  sample: number
}) {
  const points = target.mode === 'pf' || target.mode === 'as'
  return (
    <div className="sb-attempts">
      {trials.map(([score, turn, av, intact], index) => (
        <div key={index} data-best={index === sample || undefined}>
          <span>第 {index + 1} 场</span>
          <b>
            {points && score != null
              ? fmt(score, 1) + ' 分'
              : av == null
                ? '未通关'
                : target.mode === 'moc' && turn != null
                  ? turn + 'T'
                  : score != null && target.maxScore === 3
                    ? score + ' 星'
                    : '通关'}
          </b>
          <span>
            {av != null ? stat(av) + ' 行动值' : points ? '未通关' : intact ? '无减员' : '有减员'}
          </span>
        </div>
      ))}
    </div>
  )
}
