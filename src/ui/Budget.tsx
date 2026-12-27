import { Hint } from './Symbols'
import { useId, useSyncExternalStore } from 'react'
import { defaultBudget, softTargets, graceMs, type RunBudget } from '../engine/budget'
import './budget.css'

// 浏览器偏好与队伍配置分开。URL、历史方案与预计算证据中的固定样本数都不改变预算。
const key = 'hsr:budget:1'
const seconds = Array.from({ length: 10 }, (_, i) => i + 1)
const choice = (value: number): RunBudget =>
  value === 1000 ? { samples: 1000 } : seconds.includes(value) ? { seconds: value } : defaultBudget
function initial() {
  try {
    return choice(Number(localStorage.getItem(key)))
  } catch {
    return defaultBudget
  }
}
let shared = initial()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function current() {
  return shared
}
const one: RunBudget = { samples: 1 }

export function useBudget(single = false): RunBudget {
  const budget = useSyncExternalStore(subscribe, current)
  return single ? one : budget
}

export function budgetLabel(budget: RunBudget, unit = '场') {
  if ('seconds' in budget) return budget.seconds + ' 秒'
  return budget.samples === 1 ? (unit === '组' ? '1 组' : '单次推演') : '1,000 ' + unit
}

const targets = {
  battle: '每队 ' + softTargets.battle + ' 场',
  speed: '每档配速 ' + softTargets.speed + ' 场',
  estimate: '抽样预估每队 ' + softTargets.estimate + ' 场',
  study: '各环境每个入选方案 ' + softTargets.study + ' 场',
  joint: '每个联合配置 ' + softTargets.study + ' 场',
  season: '整套 6 组，限时最多 24 组，固定千组除外',
  assign: '入选分队复核 ' + softTargets.assignment + ' 组',
}
export function BudgetSelect({
  kind = 'battle',
  single,
  onChange,
  unit = '场',
}: {
  kind?: keyof typeof targets
  single?: boolean
  onChange: (single: boolean) => void
  unit?: string
}) {
  const budget = useBudget()
  const id = useId()
  return (
    <div className="budget-select">
      <div className="budget-caption">
        <label htmlFor={id}>推演预算</label>
        <Hint title="限时与补足样本">
          {kind === 'joint' ? (
            <p>
              所有队伍共用一次预算。每个联合配置自动完成首两场后，按剩余时间均衡补样。若首两场已超出补时上限，直接结算。
            </p>
          ) : (
            <p>
              秒数是本次计算的时间上限，可提前结束。多队、多方案和多个环境共用一次预算。各项先试跑 2
              场，再按实测耗时分配相同场数。
            </p>
          )}
          <p>
            最低目标为{targets[kind]}。时间到时若样本不足，只为补足目标最多延长 {graceMs / 1000}{' '}
            秒。仍不足时以实际场数为准。
          </p>
          {kind === 'estimate' && (
            <p>抽样误差满足目标可提前结束。解析期望只算一次，固定 1,000 场仅用于需要抽样的方案。</p>
          )}
          {kind !== 'estimate' && <p>固定 1,000 {unit}不受限时影响，每个入选方案都按固定数量推演。</p>}
        </Hint>
      </div>
      <select
        id={id}
        aria-label="推演预算"
        value={single ? 'single' : 'seconds' in budget ? budget.seconds : budget.samples}
        onChange={(e) => {
          const value = e.currentTarget.value
          if (value !== 'single') {
            shared = choice(Number(value))
            try {
              localStorage.setItem(key, value)
            } catch {}
            for (const update of listeners) update()
          }
          onChange(value === 'single')
        }}
      >
        {seconds.map((n) => (
          <option key={n} value={n}>
            {n} 秒
          </option>
        ))}
        <option value="1000">固定 1,000 {unit}</option>
        {single !== undefined && <option value="single">单次推演</option>}
      </select>
    </div>
  )
}
