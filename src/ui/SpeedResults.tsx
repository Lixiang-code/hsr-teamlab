import { useState } from 'react'
import { ChevronRight, ArrowRight, ChevronDown, TrendingUp, Check } from 'lucide-react'
import type { BrowserAnalysis as Analysis } from '../engine/analysis'
import { getStage, battleLimit } from '../engine/stages'
import { character, type Config } from '../engine/model'
import { Avatar, Hint } from './Symbols'
import { fmt, stat } from './common'
import { scoreUnit, Points } from './Stages'
import { bestSingle, metric, type SpeedPoint, type SpeedGoal } from './speedPlan'
function signed(n: number, digits = 1) {
  return (n > 0 ? '+' : '') + fmt(n, digits)
}
const percent = (fraction: number | null) => (fraction == null ? '—' : stat(fraction * 100) + '%')
function gain(v: number, origin: number) {
  if (v === origin) return '不变'
  const change = origin ? (v / origin - 1) * 100 : v
  return signed(change, Math.abs(change) < 0.1 ? 3 : 1) + (origin ? '%' : '')
}
function Curve({
  points,
  goal,
  y,
  focus,
  pick,
  base,
  best,
  label,
  pace,
}: {
  points: SpeedPoint[]
  goal: SpeedGoal
  y: number
  focus: SpeedPoint
  pick: (p: SpeedPoint) => void
  base: SpeedPoint
  best: SpeedPoint
  label: string
  pace: (n: number) => string
}) {
  const values = points.map((p) => metric(p, goal, y))
  const good = values.filter((v) => v != null) as number[]
  if (!good.length) return <p className="pace-no-data">两人没有在同一场内都出手，无法判断先后。</p>
  const high = Math.max(...good),
    low = Math.min(...good)
  const f = (v: number | null) =>
    v == null ? '—' : goal === 'order' ? percent(v) : goal === 'turns' ? fmt(v, 2) + ' 动' : fmt(v, 1)
  const first = points[0].spd,
    last = points.at(-1)!.spd
  const x = (n: number) => 12 + ((n - first) / (last - first || 1)) * 576
  const height = (v: number) => (high === low ? 79 : 145 - ((v - low) / (high - low)) * 128)
  const path = points
    .map((p, i) => {
      const value = values[i]
      return value == null
        ? ''
        : (i === 0 || values[i - 1] === null ? 'M' : 'L') + x(p.spd) + ' ' + height(value)
    })
    .join(' ')
  const select = (i: number) => pick(points[Math.max(0, Math.min(points.length - 1, i))])
  function pickAt(e: React.PointerEvent<HTMLInputElement>) {
    const bounds = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - bounds.left) * 600) / bounds.width
    pick(points.reduce((p, q) => (Math.abs(px - x(q.spd)) < Math.abs(px - x(p.spd)) ? q : p)))
  }
  const tags = [
    { p: base, key: 'base' },
    { p: best, key: 'best' },
    { p: focus, key: 'pick' },
  ]
  return (
    <section className="pace-card pace-curve">
      <div className="pace-line">
        <h2>
          <TrendingUp size={18} /> {label}
        </h2>
        <small>点选曲线查看各档</small>
      </div>
      <div className="pace-chart">
        <div className="pace-scale">
          <span>{f(high)}</span>
          <span>{high === low ? '' : f(low)}</span>
        </div>
        <div className="pace-plot">
          <svg
            role="img"
            aria-label={'速度与' + label + '的关系'}
            viewBox="0 0 600 160"
            preserveAspectRatio="none"
          >
            {[17, 49, 81, 113, 145].map((n) => (
              <path key={n} d={'M12 ' + n + ' H588'} stroke="var(--line)" strokeDasharray="5 5" />
            ))}
            <path
              d={path}
              fill="none"
              stroke="var(--brand)"
              strokeWidth="2.5"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            {points.length <= 61 &&
              points.map((v, i) =>
                values[i] != null ? (
                  <circle key={v.spd} cx={x(v.spd)} cy={height(values[i]!)} r={3} fill="var(--brand)" />
                ) : null,
              )}
            {tags.map(({ p, key }) => {
              const v = metric(p, goal, y)
              return v == null ? null : (
                <g key={key}>
                  <path
                    d={'M' + x(p.spd) + ' 6 V153'}
                    stroke={key === 'base' ? 'var(--muted)' : 'var(--brand)'}
                    strokeDasharray="4 3"
                    opacity=".65"
                  />
                  <circle
                    cx={x(p.spd)}
                    cy={height(v)}
                    r={key === 'pick' ? 8 : 5}
                    fill={key === 'pick' ? 'none' : key === 'base' ? 'var(--muted)' : 'var(--brand)'}
                    stroke={key === 'pick' ? 'var(--brand)' : 'var(--card)'}
                    strokeWidth={2}
                  />
                </g>
              )
            })}
          </svg>
          <input
            type="range"
            min={0}
            max={points.length - 1}
            step="1"
            onPointerDown={(e) => {
              e.preventDefault()
              e.currentTarget.focus()
              e.currentTarget.setPointerCapture(e.pointerId)
              pickAt(e)
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) pickAt(e)
            }}
            aria-label="选择比较档位"
            aria-valuetext={pace(focus.spd) + ' 速'}
            value={points.indexOf(focus)}
            onChange={(e) => select(Number(e.target.value))}
          />
        </div>
      </div>
      <div className="pace-line pace-ticks">
        <small>{pace(first)} 速</small>
        <b>
          {pace(focus.spd)} 速 · {f(metric(focus, goal, y))}
        </b>
        <small>{pace(last)} 速</small>
      </div>
      <div className="pace-chart-actions">
        <button
          type="button"
          onClick={() => select(points.indexOf(focus) - 1)}
          disabled={focus === points[0]}
        >
          上一档
        </button>
        <button onClick={() => pick(base)}>当前 {pace(base.spd)}</button>
        <button onClick={() => pick(best)}>推荐 {pace(best.spd)}</button>
        <button
          type="button"
          onClick={() => select(points.indexOf(focus) + 1)}
          disabled={focus === points.at(-1)}
        >
          下一档
        </button>
      </div>
    </section>
  )
}
export function SingleResults({
  result,
  cfg,
  slot,
  y,
  goal,
  step,
  apply,
}: {
  result: Analysis
  cfg: Config
  slot: number
  y: number
  goal: SpeedGoal
  step: number
  apply: (raw: number) => void
}) {
  const [selected, pick] = useState<SpeedPoint | null>(null)
  const base = result.scanCurrent
  if (!base || !result.points.length) return <p role="alert">缺少原速对照，请重新比较。</p>
  const stage = getStage(cfg.encounter?.challenge),
    score = scoreUnit(stage)
  const actor = character(cfg.team[slot].id),
    peer = character(cfg.team[y].id)
  const rows = result.points.map((p) => (p.spd === base.spd ? base : p))
  const points = rows.includes(base) ? rows : [...rows, base].sort((a, b) => a.spd - b.spd)
  const best = bestSingle(points, base, goal, y),
    view = selected ?? best
  const end = battleLimit(cfg)
  const change = best.spd - base.spd
  const speed = (n: number) =>
    step < 0.1 ||
    !Number.isInteger(step * 10) ||
    points.some((p) => p.spd !== n && stat(p.spd) === stat(n))
      ? fmt(n, 4)
      : stat(n)
  const frontName = '前 ' + fmt(Math.min(end, 300)) + ' 行动值全队伤害'
  const noOrder = goal === 'order' && points.every((p) => p.firstRate[y] == null)
  const label = {
    damage300: frontName,
    order: actor.name + '先动率',
    turns: actor.name + '平均行动次数',
    stage: score,
  }[goal]
  const before = metric(base, goal, y),
    after = metric(best, goal, y)
  const blocked = goal === 'order' && after === 0
  const success = after !== null && before !== null && after > before
  const text = noOrder
    ? '没有两人都出手的样本'
    : goal === 'order'
      ? actor.name + '先于' + peer.name + '出手的比例 ' + percent(before) + ' → ' + percent(after)
      : goal === 'turns'
        ? '平均行动 ' +
          fmt(base.turns, 2) +
          ' → ' +
          fmt(best.turns, 2) +
          ' 次' +
          (success ? '，增加 ' + fmt(best.turns - base.turns, 2) + ' 次' : '')
        : goal === 'stage'
          ? score + ' ' + fmt(before ?? 0, 2) + ' → ' + fmt(after ?? 0, 2)
          : frontName + ' ' + gain(best.damage300, base.damage300)
  const all = [base, view]
  const counts = !!cfg.encounter && !stage?.ratingTarget
  return (
    <div className="pace-outcome">
      <div className="pace-verdict">
        <Avatar id={actor.id} size={52} />
        <div>
          <small>
            {actor.name} · {result.points.length} 档 · 每档 {fmt(result.scanSamples)} 场
          </small>
          <h2>
            {blocked
              ? '这个范围内，' + actor.name + '没有抢到先手'
              : goal === 'turns' && !success
                ? '这个范围内没有增加行动次数'
                : noOrder
                  ? '先手顺序无法判断'
                  : !change
                    ? '当前 ' + speed(base.spd) + ' 速已是本轮首选'
                    : '建议试试 ' + speed(best.spd) + ' 速（' + signed(change, 3) + '）'}
          </h2>
          <p>
            {text}
            {(blocked || (goal === 'turns' && !success)) && change !== 0
              ? '。同分时，' + speed(best.spd) + ' 速的伤害更高。'
              : ''}
            {goal !== 'damage300' ? ' · ' + frontName + ' ' + gain(best.damage300, base.damage300) : ''}
          </p>
        </div>
        <Hint title="如何选择推荐速度">
          <p>
            每档和当前配速都使用同号样本，结果只适用于本次队伍和环境。行动次数统计全程，先动率只统计两人都出过普攻或战技的场次。
          </p>
          <p>
            先比较所选目标，同分时优先前段伤害更高、改动更小的方案。关卡成绩相同时还会考虑通关率、生存和全程伤害。
          </p>
          <p>只改速度，未折算其他属性损失。对照会把调速前的队伍保留为基准，点击开始推演才会复核。</p>
        </Hint>
      </div>
      <div className="pace-out-grid">
        <Curve {...{ points, goal, y, base, best, pick, label }} pace={speed} focus={view} />
        <section className="pace-card pace-compare">
          <h2>和当前队伍相比</h2>
          <table aria-label="当前与所选配速">
            <thead>
              <tr>
                <th>面板速度</th>
                <th>当前</th>
                <th>{view === best ? '推荐' : '选中'}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th>{actor.name}</th>
                {all.map((v, i) => (
                  <td key={i}>{speed(v.spd)} 速</td>
                ))}
              </tr>
              <tr>
                <th>{frontName}</th>
                {all.map((v, i) => (
                  <td key={i}>{fmt(v.damage300)}</td>
                ))}
              </tr>
              {end > 300 && (
                <tr>
                  <th>全程队伍伤害</th>
                  {all.map((v, i) => (
                    <td key={i}>{fmt(v.score)}</td>
                  ))}
                </tr>
              )}
              <tr>
                <th>个人平均行动</th>
                {all.map((v, i) => (
                  <td key={i}>{fmt(v.turns, 2)} 次</td>
                ))}
              </tr>
              <tr>
                <th>先于{peer.name}出手</th>
                {all.map((v, i) => (
                  <td key={i}>{percent(v.firstRate[y])}</td>
                ))}
              </tr>
              {score && (
                <tr>
                  <th>{score}</th>
                  {all.map((v, i) => (
                    <td key={i}>
                      <Points stage={stage} value={v.stageScore} />
                    </td>
                  ))}
                </tr>
              )}
              {counts && (
                <tr>
                  <th>通关率</th>
                  {all.map((v, i) => (
                    <td key={i}>{percent(v.winRate)}</td>
                  ))}
                </tr>
              )}
              {cfg.encounter && (
                <tr>
                  <th>全员存活率</th>
                  {all.map((v, i) => (
                    <td key={i}>{percent(v.aliveRate)}</td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
          <button className="primary" onClick={() => apply(view.raw)} disabled={base === view}>
            {base === view ? (
              <>
                <Check size={16} />
                已是当前配速
              </>
            ) : (
              <>
                带去对照 <ArrowRight size={15} />
              </>
            )}
          </button>
          <small>
            {base === view ? '可在曲线中点选其他速度。' : '仅改面板速度，调速前的队伍将作为复核基准。'}
          </small>
        </section>
      </div>
      <details className="pace-card pace-data">
        <summary>
          查看全部速度与行动明细 <ChevronDown size={16} />
        </summary>
        <div className="pace-scroll">
          <table>
            <thead>
              <tr>
                {[
                  '面板速度',
                  '自然行动',
                  '自然末动行动值',
                  '推演平均行动',
                  frontName,
                  ...(end > 300 ? ['全程队伍伤害'] : []),
                  '先于' + peer.name,
                  ...(score ? [score] : []),
                  ...(counts ? ['通关率', '通关行动值'] : []),
                  '',
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.spd} className={p === best ? 'pace-highlight' : ''}>
                  <td>
                    {speed(p.spd)}
                    {p === base ? ' · 当前' : p === best ? ' · 推荐' : ''}
                  </td>
                  <td>{p.base}</td>
                  <td>{p.last == null ? '—' : fmt(p.last, 3)}</td>
                  <td>{fmt(p.turns, 2)}</td>
                  <td>{fmt(p.damage300)}</td>
                  {end > 300 && <td>{fmt(p.score)}</td>}
                  <td>{percent(p.firstRate[y])}</td>
                  {score && (
                    <td>
                      <Points stage={stage} value={p.stageScore} />
                    </td>
                  )}
                  {counts && (
                    <>
                      <td>{percent(p.winRate)}</td>
                      <td>{p.clearAV == null ? '—' : fmt(p.clearAV, 2)}</td>
                    </>
                  )}
                  <td>
                    <button className="link" disabled={p === base} onClick={() => apply(p.raw)}>
                      采用
                      <ChevronRight size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
