import { StatIcon } from './Symbols'
import { rolePlans, planFor } from '../engine/relicPlans'
import { subKeys, statNames, type BudgetGrade } from '../engine/relicTypes'
import { nativeElation } from '../engine/elationBaseStats'
import { stat } from './common'
import './roles.css'

export function RoleSelect({
  id,
  selected = 'main',
  grade,
  select,
  disabled = false,
}: {
  id: string
  selected?: string
  grade?: BudgetGrade
  select: (key: string) => void
  disabled?: boolean
}) {
  const roles = rolePlans[id],
    plan = planFor(id, selected, grade)
  const weights = plan.weights
  return (
    <div className="role-select">
      {roles.length > 1 ? (
        <div className="role-tabs" role="group" aria-label="配装定位">
          {roles.map((p) => (
            <button
              type="button"
              key={p.key}
              aria-pressed={selected === p.key}
              data-role={p.key}
              disabled={disabled}
              onClick={() => {
                if (p.key !== selected) select(p.key)
              }}
            >
              {p.title}
            </button>
          ))}
        </div>
      ) : (
        <b>{plan.title}</b>
      )}
      <div className="role-stats" aria-label="副属性评分">
        {subKeys
          .filter((k) => weights[k])
          .sort((a, b) => weights[b]! - weights[a]!)
          .map((k) => (
            <span
              key={k}
              data-stat={k}
              className={weights[k] === 10 ? 'fav' : weights[k]! < 0 ? 'avoid' : ''}
            >
              <StatIcon name={k} size={13} />
              {statNames[k]}
              {k.endsWith('Pct') ? '%' : ''} <b>{weights[k]}</b>
            </span>
          ))}
      </div>
    </div>
  )
}
export function SpeedConversion({ id, speed }: { id: string; speed: number }) {
  if (!['1506', '1502', '1513', '1511'].includes(id)) return null
  const increase = nativeElation(id, speed, 0, 0, 0)
  return (
    <p className="speed-conversion">
      <StatIcon name="spd" size={13} />
      入场速度 {stat(speed)} · 本人速度行迹提供 <StatIcon name="elation" size={13} />
      <b>{stat(increase)}%</b> 欢愉度
      {id === '1506' &&
        (speed < 160 ? ' · 未到 160 速' : speed >= 260 ? ' · 已达上限' : ' · 260 速封顶')}
    </p>
  )
}
