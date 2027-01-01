import { useState } from 'react'
import { ChartColumn, ChevronDown } from 'lucide-react'
import { damageReadout } from '../engine/damageReadout'
import type { Event } from '../engine/rotation'
import { fmt, stat } from './common'
import './hits.css'

const reading = (n: number) => (n !== 0 && Math.abs(n) < 0.05 ? fmt(n, 3) : stat(n))
const pct = (n: number) => reading(n) + '%'
const gauge = (n: number | null) => (n === null ? '—' : reading(n))

export function HitTable({ event, expanded = false }: { event: Event; expanded?: boolean }) {
  const [open, toggle] = useState(() =>
    [
      'field-saber',
      'field-ratio',
      'field-luna',
      'field-light',
      'decimation',
      'verdict',
      'orbit6',
      'orbit',
      'interpret',
      'disclosure',
      'peerage',
      'cipher',
      'herta3',
      'garment',
      'netherwing',
      'evernight',
      'exo-break',
      'crimson',
      'foxian',
      'sampo-e4',
      'welt-e6',
      'luocha-e6',
      'dragon',
      'lord',
      'welt',
      'topaz',
      'jingliu',
      'bounce',
      'volley',
      'mei-e2',
    ].includes(new URLSearchParams(location.search).get('case') ?? ''),
  )
  const hits = event.segments
  if (!hits?.length) return null
  const critical = hits.reduce((n, s) => n + Number(!!s.crit), 0)
  const brokenAt = hits.findIndex((s) => s.before != null && s.before > 0 && s.after === 0)
  const stats = (
    <span>
      {event.split === 'unknown' ? '合并判定' : hits.length + ' 段'} · {critical} 段暴击
      {brokenAt >= 0 ? ' · 第 ' + (brokenAt + 1) + ' 段击破' : ''}
    </span>
  )
  if (expanded)
    return (
      <div className="hits-root">
        <div className="rd-hit-stats">{stats}</div>
        <HitDetails event={event} hits={hits} />
      </div>
    )
  return (
    <details className="hits-root" open={open} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        <ChartColumn size={16} aria-hidden />
        <strong>分段结算</strong>
        {stats}
        <ChevronDown size={16} aria-hidden className="hits-arrow" />
      </summary>
      {open && <HitDetails event={event} hits={hits} />}
    </details>
  )
}

function HitDetails({ event, hits }: { event: Event; hits: NonNullable<Event['segments']> }) {
  const readout = damageReadout(event)
  const attack = hits.some((s) => s.mult > 0)
  const toughness = hits.some((s) => s.before != null || s.after != null)
  const showBreak = toughness || hits.some((s) => s.breakDamage > 0)
  const direct = hits.reduce((n, s) => n + s.damage, 0)
  const instant = hits.reduce((n, s) => n + s.breakDamage, 0)
  return (
    <div className="hits-inside">
      <div className="hits-totals">
        <span>
          {event.name} · {event.action}
        </span>
        <span>
          直伤合计 <b>{reading(direct)}</b>
        </span>
        {showBreak && (
          <span>
            即时击破 <b>{reading(instant)}</b>
          </span>
        )}
      </div>
      {(readout.overkill > 0 || event.supportRatio) && (
        <p className="hint">
          预计跳字合计 <b>{fmt(readout.total, 0)}</b>
          {event.supportRatio ? ' · 含迷迷声援 ' + pct(event.supportRatio * 100) : ''}
          {readout.overkill > 0 ? ' · 含过量直伤 ' + reading(readout.overkill) : ''}
          。独立机制另计，战报成绩仍按有效扣血计算。
        </p>
      )}
      <div className="hits-list">
        <table aria-label={event.name + event.action + '分段结算'}>
          <thead>
            <tr>
              <th scope="col">段序</th>
              {attack && <th scope="col">攻击力倍率</th>}
              <th scope="col">基础伤害</th>
              <th scope="col">增伤</th>
              <th scope="col">暴击 / 暴伤</th>
              {toughness && <th scope="col">韧性前 → 后</th>}
              <th scope="col">有效直伤</th>
              {showBreak && <th scope="col">即时击破</th>}
            </tr>
          </thead>
          <tbody>
            {hits.map((s, i) => (
              <tr key={i} className={s.after === 0 && !!s.before ? 'hits-broken' : ''}>
                <th scope="row">
                  {s.target ? '敌 ' + s.target + ' · ' : ''}第 {i + 1} 段
                  {s.after === 0 && !!s.before && <span>击破</span>}
                  {s.step && <small> {s.step}</small>}
                  {s.modifiers?.map((label) => (
                    <small key={label}> {label}</small>
                  ))}
                  {s.virtualBreak && <span>虚韧性击破</span>}
                </th>
                {attack && <td data-label="攻击力倍率">{s.mult > 0 ? pct(s.mult) : '—'}</td>}
                <td data-label="基础伤害">
                  {reading(s.raw)}
                  {s.weltCrit && <small className="hits-critical">　瓦尔特 E6</small>}
                  {s.meiAttack && <small className="hits-critical">　阮·梅 E2</small>}
                </td>
                <td data-label="增伤">{pct(s.bonus)}</td>
                <td data-label="暴击 / 暴伤">
                  <span className={s.crit ? 'hits-critical' : ''}>
                    {s.modifiers?.includes('真实伤害') ? '不参与' : s.crit ? '暴击' : '未暴击'}
                  </span>
                  {(s.crit || s.critBonus > 0) && <span className="hits-cd"> {pct(s.critBonus)}</span>}
                </td>
                {toughness && (
                  <td data-label="韧性前 → 后">
                    {gauge(s.before)} → {gauge(s.after)}
                    {s.exoAfter != null && (
                      <small>
                        {' '}
                        虚韧 {gauge(s.exoBefore ?? 0)} → {gauge(s.exoAfter)}
                      </small>
                    )}
                  </td>
                )}
                <td data-label="有效直伤">
                  <b>{reading(s.damage)}</b>
                  {!!s.windDamage && <small>　风化 +{reading(s.windDamage)}</small>}
                </td>
                {showBreak && (
                  <td data-label="即时击破">
                    {reading(s.breakDamage)}
                    {!!s.superDamage && <small> 含超击破 {reading(s.superDamage)}</small>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {toughness &&
          (event.split === 'last' ? (
            <strong>分段削韧比例待核，可削韧时在末段统一结算。</strong>
          ) : event.split === 'verified' ? (
            '按已录入的分段数据削韧。'
          ) : (
            ''
          ))}
        {event.approximateHits && <strong>部分伤害或削韧分配含近似值。</strong>}
        {event.split === 'unknown' && <strong>段数或比例未核实，整招合并成一次判定。</strong>}
        {attack && '倍率仅列攻击力部分。'}
        暴伤仅在暴击时生效。基础伤害包含生命、防御等适用分量。表内不含独立附伤与后续跳伤。
      </p>
    </div>
  )
}
