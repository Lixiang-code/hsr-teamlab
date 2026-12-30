import type { ReactNode } from 'react'
import { ChevronRight, Sparkles } from 'lucide-react'
import { character } from '../engine/model'
import type { SeasonTrial } from '../engine/seasonRanking'
import type { SeasonTarget } from '../engine/seasonTargets'
import { getStage } from '../engine/stages'
import { fmt, stat } from './common'
import { coneName } from './ConeFit'
import { coneSuffix } from './investment'
import { Avatar, ConeIcon } from './Symbols'

export function StageEffect({
  target,
  choice,
}: {
  target: SeasonTarget
  choice?: { name: string; note?: string }
}) {
  return (
    <div className="sb-effect">
      <b>
        <Sparkles size={15} />
        {choice?.name ?? (target.mode === 'moc' ? '记忆紊流' : '本关规则')}
      </b>
      <p>{choice?.note || getStage(target.id)?.note}</p>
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

export function InspectMember({
  id,
  mark,
  extra,
  role,
  cone,
  rank,
  note = coneSuffix(cone, rank),
  open,
}: {
  id: string
  mark: ReactNode
  extra?: boolean
  role: ReactNode
  cone: string
  rank: number
  note?: string
  open: () => void
}) {
  return (
    <button
      type="button"
      className="sb-inspect"
      aria-label={'查看' + character(id).name + '的配装'}
      onClick={open}
    >
      <Avatar id={id} size={40} />
      <span className="sb-character">
        <b>
          {character(id).name}
          {mark}
          {extra && <em>奇缘</em>}
        </b>
        <span>{role}</span>
      </span>
      <span className="sb-cone">
        <ConeIcon id={cone} size={30} />
        <span>
          {coneName(cone)}
          <small>
            叠影 {rank}
            {note}
          </small>
        </span>
      </span>
      <ChevronRight size={16} />
    </button>
  )
}
