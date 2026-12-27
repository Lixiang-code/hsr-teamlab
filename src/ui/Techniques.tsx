import { useId, useState } from 'react'
import { Check, ChevronDown, Sparkles } from 'lucide-react'
import { character, type Config } from '../engine/model'
import { techniques } from '../engine/techniques'
import './techniques.css'

const labels = { attack: '先手', field: '领域', buff: '增益', other: '其他' } as const

export function Techniques({ config, onChange }: { config: Config; onChange: (next: Config) => void }) {
  const [message, inform] = useState('')
  const group = useId()
  const encounter = config.encounter
  if (!encounter) return null
  const members = config.team.map((m) => character(m.id))
  const selected = (encounter.techniques ?? []).filter(
    (id) => members.some((c) => c.id === id) && techniques[id],
  )

  const charges = selected.filter((x) => x === '1202').length
  function save(ids: string[], note: string) {
    if (!encounter) return
    inform(note)
    onChange({ ...config, encounter: { ...encounter, techniques: ids } })
  }

  function toggle(id: string) {
    const name = character(id).name
    const { kind } = techniques[id]
    if (selected.includes(id)) {
      save(
        selected.filter((k) => k !== id),
        '已取消' + name + '的秘技。',
      )
      return
    }
    const exclusive = kind === 'attack' || kind === 'field'
    const replaced = exclusive ? selected.filter((k) => techniques[k].kind === kind) : []
    const next = selected.filter((k) => !replaced.includes(k))
    const note = replaced.length
      ? labels[kind] +
        '秘技限一名，已用' +
        name +
        '替换' +
        replaced.map((k) => character(k).name).join('、') +
        '。'
      : '已启用' + name + '的秘技。'
    save([...next, id], note)
  }

  return (
    <details className="tech-root">
      <summary>
        <Sparkles size={15} aria-hidden />
        <strong>战前秘技</strong>
        <span>
          {selected.length
            ? [...new Set(selected)]
                .map((id) => character(id).name + (id === '1202' && charges > 1 ? ' ×' + charges : ''))
                .join(' · ')
            : '未启用'}
        </span>
        <ChevronDown className="tech-toggle" size={15} aria-hidden />
      </summary>
      <div className="tech-controls">
        <p>先手与领域各限一名，改选时自动替换同类。增益和其他秘技可以并用。</p>
        <button
          type="button"
          className="link"
          disabled={!selected.length}
          onClick={() => save([], '已取消全部战前秘技。')}
        >
          全部取消
        </button>
      </div>
      <div className="tech-options" role="group" aria-label="启用战前秘技">
        {members.map((c) => {
          const spec = techniques[c.id]
          const active = selected.includes(c.id)
          const ref = group + '-' + c.id
          return (
            <button
              type="button"
              key={c.id}
              className="tech-option"
              aria-label={c.name + '的战前秘技'}
              aria-describedby={ref}
              aria-pressed={active}
              disabled={!spec}
              onClick={() => toggle(c.id)}
            >
              <span className="tech-name">
                <span className="tech-tick">{active && <Check size={13} aria-hidden />}</span>
                <strong>{c.name}</strong>
                {spec && <span className="tech-kind">{labels[spec.kind]}</span>}
              </span>
              <span id={ref} className="tech-caption">
                <span className="tech-brief">{spec?.summary ?? '暂无可用规则'}</span>
                {spec?.limits && <span className="tech-bound">{spec.limits}</span>}
              </span>
            </button>
          )
        })}
      </div>
      {!!charges && (
        <label className="tech-charge">
          停云秘技次数
          <select
            aria-label="停云秘技次数"
            value={charges}
            onChange={(e) => {
              const n = Number(e.target.value)
              const ids = selected.filter((x) => x !== '1202')
              ids.splice(selected.indexOf('1202'), 0, ...Array<string>(n).fill('1202'))
              save(ids, '战前施放 ' + n + ' 次，每次回能 50，最多恢复至能量上限。')
            }}
          >
            {[1, 2, 3].map((n) => (
              <option value={n} key={n}>
                {n} 次 · 回能 {50 * n}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="tech-message" role="status">
        {message || '按当前队伍设置，仅在开场结算。连续补位不重复施放。'}
      </p>
    </details>
  )
}
