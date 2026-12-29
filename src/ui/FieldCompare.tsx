import { useMemo } from 'react'
import { ArrowUpRight, ExternalLink } from 'lucide-react'
import { atTime, compareField, fieldChecks, timeText } from '../engine/field'
import type { Event } from '../engine/rotation'
import type { Config } from '../engine/model'
import { scenarios } from '../engine/presets'
import { fmt } from './common'
import './field.css'

export function FieldCompare({
  cfg,
  events,
  pos,
  jump,
}: {
  cfg: Config
  events: Event[]
  pos: number
  jump: (n: number) => void
}) {
  const key = new URLSearchParams(location.search).get('case') ?? ''
  const source = Object.hasOwn(fieldChecks, key) ? fieldChecks[key] : undefined
  const checks = useMemo(() => (source ? compareField(source, events) : []), [source, events])
  const same = useMemo(() => {
    if (!source) return false
    const original = scenarios.find((x) => x.key === key)?.config
    return original && JSON.stringify(original) === JSON.stringify(cfg)
  }, [source, cfg, key])
  if (!source) return null
  const first = checks.find((c) => c.conflicts.length)
  const focus = checks.find((c) => c.at === pos)
  return (
    <section className="field-compare" aria-label="录像对照">
      <header>
        <strong>录像对照</strong>
        <span>{source.edition}</span>
        <a href={atTime(source, source.rows[0].time)} target="_blank" rel="noreferrer">
          查看原片 <ExternalLink size={13} />
        </a>
      </header>
      <p>{source.note}</p>
      {!same && <p className="field-notice">配置已调整。下列录像读数仍按原面板展示。</p>}
      <div className="field-diagnosis">
        {first
          ? '首次行动差异 ' + timeText(first.row.time) + ' · ' + first.conflicts[0]
          : '可核对的出手顺序、选人和用点一致'}
      </div>
      <div className="field-hint">
        点击动作跳转回放，点击时间查看原片。同角色的常规行动和终结技分别计次。百分比是本次样本差值，含暴击和随机落点差异。
      </div>
      <div className="field-line field-cap">
        <span>片中时间</span>
        <span>原片动作</span>
        <span>伤害 · 原片 / 推演</span>
      </div>
      {checks.map(({ row, ev, at, conflicts, calculated, delta }, i) => (
        <div key={i} className={'field-line' + (at === pos ? ' on' : '')}>
          <a href={atTime(source, row.time)} rel="noreferrer" target="_blank">
            {timeText(row.time)}
          </a>
          <button
            type="button"
            disabled={at < 0}
            data-event={at >= 0 ? at : undefined}
            onClick={() => jump(at)}
            aria-current={at === pos ? 'step' : undefined}
          >
            <span>
              {row.name} · {row.action} {ev && <ArrowUpRight size={12} />}
            </span>
            {(row.target || row.sp != null) && (
              <small>
                {[row.target, row.sp != null ? '余 ' + row.sp + ' 点' : ''].filter(Boolean).join(' · ')}
              </small>
            )}
            {!!conflicts.length && <small className="field-alert">{conflicts.join(' · ')}</small>}
          </button>
          <span>
            {row.damage != null ? (
              <>
                {fmt(row.damage)} / {calculated == null ? '—' : fmt(calculated)}
                {delta != null && (
                  <small>
                    {delta > 0 ? '+' : ''}
                    {delta.toFixed(3)}%
                  </small>
                )}
              </>
            ) : ev ? (
              ev.av.toFixed(2) + ' 行动值'
            ) : (
              '—'
            )}
          </span>
        </div>
      ))}
      {focus?.parts.length ? (
        <div className="field-parts">
          <strong>本次跳字 · 原片 / 推演</strong>
          {focus.parts.map((p, i) => (
            <div key={i}>
              <span>{p.label}</span>
              <span>
                {fmt(p.value)} / {p.sim == null ? '—' : fmt(p.sim, 1)}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}
