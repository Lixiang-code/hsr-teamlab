import { useRef, useState, type KeyboardEvent } from 'react'
import { ArrowRight, ArrowUp, Grid2X2, ArrowLeftRight, ChevronDown } from 'lucide-react'
import type { PairCell, PairResult } from '../engine/analysis'
import { battleLimit, getStage } from '../engine/stages'
import { scoreUnit } from './Stages'
import { resolve, type Config, type Pair } from '../engine/model'
import { Avatar, Hint } from './Symbols'
import { preferredPair, type PairGoal } from './pairRank'
import { fmt, stat } from './common'
import './pair.css'

type Props = {
  cfg: Config
  pair: Pair
  goal: PairGoal
  apply: (cell: PairCell) => void
  busy: boolean
  result: PairResult
}
type Metric = keyof Pick<
  PairCell,
  | 'stageScore'
  | 'score'
  | 'damage300'
  | 'winRate'
  | 'aliveRate'
  | 'clearAV'
  | 'turnsX'
  | 'turnsY'
  | 'orderRate'
>

// 细扫使用原刻度精度。普通步长也要避免两档因为浮点误差显示成同一个值。
function pace(n: number, step: number, digits = 3) {
  return step <= 0.1 || !Number.isInteger(step * 10) ? fmt(n, digits) : stat(n)
}
function metricText(key: Metric, n: number | null, fine = false, compact = false) {
  if (n === null) return '—'
  if (key === 'score' || key === 'damage300') return fmt(n)
  if (key.endsWith('Rate')) return (fine ? fmt(n * 100, 2) : stat(n * 100)) + '%'
  return compact ? stat(n) : fmt(n, 2)
}
// 格内优先显示相对当前队伍的增减，完整数值保留在对照和点选说明里。
function percentChange(n: number, base: number) {
  const difference = n - base
  if (!difference) return '0%'
  const pct = (Math.abs(difference) * 100) / base
  const sign = difference > 0 ? '+' : '−'
  if (pct < 0.05) return sign + '<0.1%'
  return sign + stat(pct) + '%'
}
function reasoning(
  goal: PairGoal,
  x: string,
  y: string,
  real: boolean,
  canKill: boolean,
  scored: boolean,
) {
  if (goal === 'order')
    return (
      '先比较两人都出过手时，' +
      x +
      '先于' +
      y +
      '出手的比例。比例相同时，选择前 300 AV 全队平均伤害更高的组合。'
    )
  if (goal === 'turns')
    return '先比较' + x + '在整个推演窗口内的平均行动次数，次数相同再看前 300 AV 全队平均伤害。'
  if (goal === 'damage300') return '按全队前 300 AV 的平均伤害排序。'
  if (scored) return '先看关卡成绩，再按通关率、全员存活率、整场伤害和通关速度排序。'
  if (canKill) return '依次比较通关率、全员存活率、整场伤害和通关速度。'
  return real ? '优先全员存活，再比较整场伤害。' : '以整场直伤排序。'
}
// 表格和色标共用同一条色阶。深色下由沉暗至明亮，避免压黑高分区。
const palette = [
  'light-dark(#eef7f3, #171e32)',
  'light-dark(#daefe6, #1d2641)',
  'light-dark(#bce6d5, #232f50)',
  'light-dark(#93d4bc, #293860)',
  'light-dark(#65c1a5, #304270)',
  'light-dark(#35a58a, #374b80)',
  'light-dark(#19836c, #3d5490)',
  'light-dark(#126b59, #455ca0)',
  'light-dark(#0c5347, #5065b0)',
]

function speedChange(delta: number) {
  if (!delta) return '不变'
  return (delta > 0 ? '+' : '−') + fmt(Math.abs(delta), 3)
}

export function PairResults({ cfg, pair, result, apply, busy, goal }: Props) {
  const { cells, current, samples } = result
  const best = preferredPair(result, goal)
  const axis = (slot: number) => {
    const u = resolve(cfg.team[slot])
    return { id: u.id, name: u.c.name, speed: u.spd }
  }
  const x = axis(pair.x),
    y = axis(pair.y)
  const summary = useRef<HTMLElement>(null)
  const [focus, select] = useState<{ result: PairResult; goal: PairGoal; index: number } | null>(null)
  const [mode, paint] = useState<{ result: PairResult; goal: PairGoal; metric: Metric } | null>(null)
  const stage = getStage(cfg.encounter?.challenge)
  const real = !!cfg.encounter
  const canKill = real && !stage?.ratingTarget
  const scored = cells[current]?.stageScore != null
  const comparable = cells.some((c) => c.orderRate !== null)
  const noOrder = goal === 'order' && !comparable
  const goalMetric: Record<PairGoal, Metric> = {
    damage300: 'damage300',
    order: 'orderRate',
    turns: 'turnsX',
    stage: scored ? 'stageScore' : canKill ? 'winRate' : stage?.ratingTarget ? 'damage300' : 'score',
  }
  const primary = goalMetric[goal]
  const labels: Record<Metric, string> = {
    stageScore: scoreUnit(stage) || '关卡成绩',
    winRate: '通关率',
    aliveRate: '全员存活率',
    score: real ? '整场队伍伤害' : '整场队伍直伤',
    damage300: '前 300 AV 队伍伤害',
    clearAV: '平均通关 AV',
    orderRate: x.name + '先动率',
    turnsX: x.name + '行动次数',
    turnsY: y.name + '行动次数',
  }
  const metrics: Metric[] = ['damage300', 'orderRate', 'turnsX', 'turnsY']
  if (!stage?.ratingTarget) metrics.push('score')
  if (scored) metrics.unshift('stageScore')
  if (real) metrics.push('aliveRate')
  if (canKill) metrics.push('winRate', 'clearAV')
  // 存在相差不到一个显示单位的比率时，保留之前的两位判别精度和热图配色。
  const fineRates = metrics.filter((key) => {
    if (!key.endsWith('Rate')) return false
    const rendered = new Map<string, string>()
    return cells.some((c) => {
      const value = c[key]
      if (value == null) return false
      if ((value > 0 && value < 0.0005) || (value > 0.9995 && value < 1)) return true
      const coarse = metricText(key, value),
        fine = metricText(key, value, true)
      if (rendered.has(coarse)) return rendered.get(coarse) !== fine
      rendered.set(coarse, fine)
      return false
    })
  })

  const format = (key: Metric, n: number | null, compact = false) => {
    if (key === 'stageScore' && n != null) {
      if (stage?.mode === 'king') return stage.hard ? stat(100 * n) + '%' : fmt(n, 2) + ' 星'
      return fmt(n, 1)
    }
    return metricText(key, n, fineRates.includes(key), compact)
  }
  const metric =
    mode?.result === result && mode.goal === goal && metrics.includes(mode.metric)
      ? mode.metric
      : primary
  const values = cells.map((c) => c[metric]).filter((n): n is number => n != null)
  const min = values.length ? Math.min(...values) : 0,
    max = values.length ? Math.max(...values) : 0
  const reverse = metric === 'clearAV'
  // 每种颜色对应本次扫描的区间；同值点使用统一色。
  function color(cell: PairCell) {
    const n = cell[metric]
    if (n == null) return { background: 'var(--subtle)', color: 'var(--muted)' }
    const scale = max === min ? 0.45 : (n - min) / (max - min)
    const i = Math.round((reverse ? 1 - scale : scale) * (palette.length - 1))
    return { background: palette[i], color: i >= 6 ? '#fff' : 'light-dark(#123e35, #fff)' }
  }
  const { radius, step } = pair
  const offsets = Array.from({ length: 2 * radius + 1 }, (_, i) => i - radius)
  const fractional = offsets.some((i) => !Number.isInteger(x.speed + i * step))
  const positions = new Map(cells.map((c, i) => [c.ix + ',' + c.iy, i]))
  const chosen = focus?.result === result && focus.goal === goal ? focus.index : best
  const candidate = cells[chosen],
    base = cells[current],
    top = cells[best]
  function choose(index: number) {
    select({ result, goal, index })
  }
  function move(e: KeyboardEvent<HTMLButtonElement>, cell: PairCell) {
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
    }
    const delta = directions[e.key]
    if (!delta) return
    e.preventDefault()
    for (let i = 1; i <= 2 * radius; i++) {
      const next = positions.get(cell.ix + i * delta[0] + ',' + (cell.iy + i * delta[1]))
      if (next === undefined) continue
      choose(next)
      e.currentTarget
        .closest('table')
        ?.querySelector<HTMLButtonElement>('[data-cell="' + next + '"]')
        ?.focus()
      break
    }
  }
  function speed(c: PairCell) {
    return x.name + ' ' + pace(c.x, step) + ' 速，' + y.name + ' ' + pace(c.y, step) + ' 速'
  }
  function description(c: PairCell) {
    return [speed(c), ...metrics.map((k) => labels[k] + ' ' + format(k, c[k]))].join('，')
  }
  if (!candidate || !base || !top)
    return <section className="card">没有可比较的配速点，请调整两人的面板速度或减小步长。</section>
  const comparison = [base, top, candidate]

  const noLead = goal === 'order' && top.orderRate === 0
  const title = noOrder
    ? '没有可比的先手记录'
    : chosen !== best
      ? chosen === current
        ? '当前配速'
        : '你选中的配速'
      : noLead
        ? '这些配速都没有抢到先手'
        : goal === 'turns' && top.turnsX <= base.turnsX
          ? '这些配速都没有增加行动次数'
          : best === current
            ? '建议保留当前配速'
            : '推荐配速'
  const goalLabel = {
    order: '优先让' + x.name + '先于' + y.name + '行动',
    turns: '优先增加' + x.name + '的行动次数',
    stage: '按关卡表现选择',
    damage300: '优先提高前 300 AV 总伤',
  }[goal]
  const change = candidate.damage300 - base.damage300
  const gainLabel = !change
    ? '持平'
    : base.damage300 === 0
      ? '增加 ' + fmt(change)
      : percentChange(candidate.damage300, base.damage300)
  const extras = [...new Set<Metric>([primary, 'damage300', 'orderRate'])]
  const denominator = metric === 'score' || metric === 'damage300' ? base[metric] : 0
  const cellText = (value: number | null) =>
    value !== null && denominator > 0 ? percentChange(value, denominator) : format(metric, value, true)
  const largestLabel = Math.max(...values.map((v) => cellText(v).length), 0)
  return (
    <div className="pair-results">
      <div className="pair-main">
        <section className="card pair-outcome" ref={summary} aria-label="配速建议">
          <div className="row between wrap">
            <h2>
              <ArrowLeftRight size={18} />
              {title}
            </h2>
            <Hint title="推荐依据">
              <p>
                {reasoning(goal, x.name, y.name, real, canKill, scored)}
                同分优先改动更小的组合。
              </p>
              <p>
                先动率只统计两人都打出普攻或战技的场次。同一 AV
                按实际出手先后区分。横线表示没有可比较的记录。
              </p>
              <p>
                每组使用相同的 {fmt(samples)}{' '}
                场样本，只改变面板速度。未折算换装时其他属性的损失，差距小时建议带回复核。
                {canKill ? '平均通关 AV 只统计通关场次。' : ''}
              </p>
            </Hint>
          </div>
          <p className="pair-purpose">{goalLabel}</p>
          <div className="pair-people">
            {([x, y] as const).map((u, i) => {
              const k = i === 0 ? 'x' : 'y'
              const delta = (i === 0 ? candidate.ix : candidate.iy) * step
              return (
                <div key={u.id} className="pair-person">
                  <Avatar id={u.id} size={38} />
                  <div>
                    <strong>{u.name}</strong>
                    <span>
                      {pace(base[k], step)} <ArrowRight size={12} aria-label="调至" />{' '}
                      <b>{pace(candidate[k], step)}</b> 速
                    </span>
                  </div>
                  <span className={'pair-adjust' + (delta === 0 ? ' unchanged' : '')}>
                    {speedChange(delta)}
                  </span>
                </div>
              )
            })}
          </div>
          <div className="pair-changes" aria-live="polite">
            {extras.map((k) => (
              <div key={k}>
                <div className="pair-line">
                  <span>
                    {k === 'orderRate' ? x.name + ' 比 ' + y.name + ' 先动的比例' : labels[k]}
                  </span>
                  {k === 'damage300' && (
                    <strong className={change < 0 ? 'pair-negative' : ''}>{gainLabel}</strong>
                  )}
                </div>
                <div className="pair-before">
                  <span>{format(k, base[k])}</span>
                  <ArrowRight size={14} aria-label="变为" />
                  <b>{format(k, candidate[k])}</b>
                </div>
              </div>
            ))}
          </div>
          {noOrder && <p className="pair-message">没有两人都出手的场次，暂时无法比较先后。</p>}
          {noLead && (
            <p className="pair-message">先动次数为零，已按伤害选出备选组合。可扩大速度差重试。</p>
          )}
          {battleLimit(cfg) < 300 && (
            <p className="pair-message">当前仅统计至 {fmt(battleLimit(cfg))} AV。</p>
          )}
          <div className="pair-action">
            <button
              type="button"
              className="primary"
              disabled={busy || chosen === current}
              onClick={() => apply(candidate)}
            >
              {chosen === current ? '已是当前配速' : '带回批量对照'}
              {chosen !== current && <ArrowRight size={16} aria-hidden />}
            </button>
            <small>
              {chosen === current
                ? '点选图中其他配速，查看与当前的差值。'
                : '前往挑战，以调整前的队伍为基准。'}
            </small>
          </div>
        </section>
        <section className="card pair-map">
          <div className="row between wrap">
            <h2>
              <Grid2X2 size={18} />
              两人的速度组合
            </h2>
            <select
              aria-label="热力图指标"
              className="pair-mode"
              value={metric}
              onChange={(e) => paint({ metric: e.target.value as Metric, result, goal })}
            >
              {metrics.map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="pair-axes">
            <span>
              <ArrowRight size={13} aria-hidden />
              {x.name}速度
            </span>
            <span>
              <ArrowUp size={13} aria-hidden />
              {y.name}速度
            </span>
            <small>
              {cells.length} 组 · 每组 {fmt(samples)} 场
            </small>
          </div>
          <div className="pair-scroll">
            <table
              className={
                'pair-chart pair-size-' +
                offsets.length +
                (fractional ? ' pair-fraction' : '') +
                (largestLabel > 7 ? ' pair-long' : '') +
                (largestLabel > 10 ? ' pair-extra' : '')
              }
              aria-label={x.name + '横轴，' + y.name + '纵轴，' + labels[metric] + '热力图'}
            >
              <thead>
                <tr>
                  <td aria-hidden>速度</td>
                  {offsets.map((i) => (
                    <th scope="col" key={i} className={i === candidate.ix ? 'pair-mark' : ''}>
                      <span>{pace(x.speed + i * step, step)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...offsets].reverse().map((j) => (
                  <tr key={j}>
                    <th scope="row" className={j === candidate.iy ? 'pair-mark' : ''}>
                      {pace(y.speed + j * step, step)}
                    </th>
                    {offsets.map((i) => {
                      const k = positions.get(i + ',' + j)
                      if (k === undefined)
                        return (
                          <td key={i}>
                            <span
                              className="pair-missing"
                              aria-label="速度不可用"
                              title="超出可调整范围"
                            >
                              ×
                            </span>
                          </td>
                        )
                      const c = cells[k]
                      const label =
                        description(c) +
                        (k === current ? '，当前配速' : '') +
                        (k === best && !noOrder ? '，推荐配速' : '')
                      return (
                        <td key={i}>
                          <button
                            type="button"
                            data-cell={k}
                            title={label}
                            aria-label={label}
                            style={color(c)}
                            aria-pressed={chosen === k}
                            tabIndex={chosen === k ? 0 : -1}
                            onKeyDown={(e) => move(e, c)}
                            onClick={() => choose(k)}
                          >
                            <span className="pair-number">{cellText(c[metric])}</span>
                            {k === current && <i className="pair-origin" aria-hidden />}
                            {k === best && !noOrder && <i className="pair-recommended" aria-hidden />}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pair-key">
            <button type="button" onClick={() => choose(current)}>
              <i className="pair-origin" aria-hidden />
              当前
            </button>
            {!noOrder && (
              <button type="button" onClick={() => choose(best)}>
                <i className="pair-recommended" aria-hidden />
                推荐
              </button>
            )}
            <span>
              <i className="pair-outline" aria-hidden />
              选中
            </span>
            <span className="pair-scale">
              {values.length === 0 ? (
                '无可比样本'
              ) : min === max ? (
                '全部为 ' + format(metric, min)
              ) : (
                <>
                  {format(metric, reverse ? max : min)}
                  <i style={{ background: 'linear-gradient(to right,' + palette.join(',') + ')' }} />
                  {format(metric, reverse ? min : max)}
                </>
              )}
            </span>
          </div>
          <div className="pair-picked" aria-live="polite">
            <strong>{speed(candidate)}</strong>
            <span>
              {labels[metric]} <b>{format(metric, candidate[metric])}</b>
            </span>
          </div>

          <div className="pair-map-guide">
            <span>
              {denominator > 0 && <span className="pair-number">格内显示相对当前配速的增减。</span>}
              点选格子或按方向键。
              {metric === 'clearAV' ? '颜色越深，通关越快。' : '颜色越深，数值越高。'}
              {cells.length < offsets.length ** 2 ? '× 表示无法调整到该速度。' : ''}
            </span>
            <button
              type="button"
              className="link"
              onClick={() => summary.current?.scrollIntoView({ block: 'center' })}
            >
              查看调整
              <ArrowUp size={13} />
            </button>
          </div>
        </section>
      </div>
      <details className="card pair-compare">
        <summary>
          <span>逐项对比</span>
          <small>当前、{noOrder ? '' : '推荐、'}选中</small>
          <ChevronDown size={16} />
        </summary>
        <div className="pair-comparison-scroll">
          <table aria-label="三组配速对照">
            <thead>
              <tr>
                <td>指标</td>
                <th scope="col">当前</th>
                {!noOrder && <th scope="col">推荐</th>}
                <th scope="col">选中</th>
              </tr>
            </thead>
            <tbody>
              {(['x', 'y'] as const).map((k) => (
                <tr key={k}>
                  <th scope="row">{k === 'x' ? x.name : y.name}速度</th>
                  {comparison.map((c, i) =>
                    noOrder && i === 1 ? null : <td key={i}>{pace(c[k], step, 6)}</td>,
                  )}
                </tr>
              ))}
              {metrics.map((k) => (
                <tr key={k}>
                  <th scope="row">{labels[k]}</th>
                  {comparison.map((c, i) =>
                    noOrder && i === 1 ? null : <td key={i}>{format(k, c[k])}</td>,
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
