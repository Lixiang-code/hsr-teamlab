import { BudgetSelect, useBudget, budgetLabel } from './Budget'
import { OperationStatus } from './OperationStatus'
import { useMemo, useState, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Settings2,
  Crosshair,
  Flag,
  Footprints,
  LoaderCircle,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Swords,
  Timer,
} from 'lucide-react'
import {
  resolve,
  querySchema,
  scanSchema,
  pairSchema,
  type Config,
  type Scan,
  type Member,
} from '../engine/model'
import { getStage, battleLimit } from '../engine/stages'
import { previewScan, previewPair, speedBounds } from '../engine/speedGrid'
import type { BrowserAnalysis as Analysis } from '../engine/analysis'
import { useManualTask, requestRun } from './manual'
import { stat, fmt, Modal } from './common'
import { Avatar, Hint, StatIcon } from './Symbols'
import { scoreUnit, CurrentRules } from './Stages'
import { PairResults } from './PairSweep'
import {
  around,
  steps,
  firstChange,
  pairSpeeds,
  previewAt,
  newSpeeds,
  type SpeedGoal,
} from './speedPlan'
import { OrderSpeed } from './OrderSpeed'
import { SingleResults } from './SpeedResults'
import './speed.css'
type Props = {
  cfg: Config
  startPair: boolean
  back: () => void
  edit: () => void
  challenge: () => void
  setStrategy: (v: Config['strategy']) => void
  apply: (team: Member[], caption: string) => void
}
const byTime = (a: { first: number; i: number }, b: { first: number; i: number }) =>
  a.first - b.first || a.i - b.i
const speedText = (n: number, step: number) =>
  step < 0.1 || !Number.isInteger(step * 10) ? fmt(n, 3) : stat(n)
const precise = (n: number) => Number(n.toFixed(6))
const delta = (v: number) => (v > 0 ? '+' + fmt(v, 3) : fmt(v, 3))
function stageTitle(cfg: Config) {
  const f = cfg.encounter,
    m = f?.moc
  return (
    getStage(f?.challenge)?.name ??
    (m
      ? '混沌回忆 · ' +
        m.floor +
        ' 层' +
        (m.side === 'upper' ? '上半' : m.side === 'lower' ? '下半' : '第三队')
      : f
        ? f.waves
          ? '分波实战'
          : '自定义实战'
        : '固定单靶')
  )
}
function Preview({
  cfg,
  x,
  y,
  axis,
  other,
  step,
  goal,
  extend,
}: {
  extend?: (speed: number) => void
  cfg: Config
  x: number
  y: number
  axis: number[]
  other: number[]
  step: number
  goal: SpeedGoal
}) {
  const end = battleLimit(cfg)
  const original = resolve(cfg.team[x]).spd,
    second = resolve(cfg.team[y]).spd
  const pair = other.length > 0
  const baseline = useMemo(() => previewAt(cfg, x, original), [cfg, x, original])
  const target = useMemo(() => firstChange(cfg, x, y, axis, goal), [cfg, x, y, axis, goal])
  const [expanded, showTimeline] = useState(false)
  const nextSpeed =
    target == null && extend
      ? firstChange(cfg, x, y, previewScan(cfg, around(cfg, x, 50)).speeds, goal)
      : undefined
  const suggested = target ?? axis.at(-1) ?? original
  const [drag, move] = useState<number | null>(null)
  const [alt, change] = useState<number | null>(null)
  const index = drag ?? Math.max(0, axis.indexOf(suggested)),
    speed = axis[index] ?? original
  const idy = alt ?? Math.max(0, other.indexOf(second)),
    speedY = other[idy] ?? second
  const show = previewAt(cfg, x, speed, pair ? { slot: y, speed: speedY } : undefined)
  const before = baseline[x],
    now = show[x]
  const order = goal === 'order'
  const extra = now.schedule.length - before.schedule.length
  const firstChanged = before.first - now.first
  const early = now.first - show[y].first
  const firstNote = !now.schedule.length
    ? '窗口内没有自然行动'
    : order
      ? Math.abs(early) < 1e-7
        ? '两人首动在同一时刻'
        : now.name +
          ' 比 ' +
          show[y].name +
          (early < 0 ? ' 早 ' : ' 晚 ') +
          fmt(Math.abs(early), 2) +
          ' 行动值出手'
      : extra === 0
        ? (Math.abs(speed - original) > 1e-7
            ? delta(speed - original) + ' 速，仍是 '
            : '当前速度预计 ') +
          now.schedule.length +
          ' 次自然行动'
        : extra > 0
          ? '预计多行动 ' + extra + ' 次'
          : '预计少行动 ' + -extra + ' 次'
  const adjusted = Math.abs(speed - original) > 1e-7 || Math.abs(speedY - second) > 1e-7
  const rows = [...show].sort(byTime)
  return (
    <section className={'pace-card pace-preview' + (expanded ? ' expanded' : '')} aria-label="行动预览">
      <div className="pace-line">
        <h2>
          行动预览{' '}
          <Hint title="自然行动怎么算">
            <p>根据面板速度、入场加速和行动提前排出时间。数字越小，起手越早。同一时刻按站位展示。</p>
            <p>
              预览只计算自然行动，不包含战斗中的拉条、推条、控制、插队或击杀。开始比较后按战斗引擎实际结果选择配速。
            </p>
          </Hint>
        </h2>
        <span className="pace-estimate">入场估算 · {fmt(end)} 行动值</span>
        <button
          type="button"
          className="pace-toggle"
          aria-expanded={expanded}
          onClick={() => showTimeline(!expanded)}
        >
          {expanded ? '收起' : '展开行动轴'}
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      <div className="pace-callout">
        <span className="pace-fact-icon">
          <Timer size={21} />
        </span>
        <div>
          <b>{firstNote}</b>
          <p>
            {now.name}　{speedText(original, step)} → {speedText(speed, step)} 速
            {Math.abs(firstChanged) > 1e-6
              ? '，首次行动' +
                (firstChanged > 0 ? '提前 ' : '推迟 ') +
                fmt(Math.abs(firstChanged), 2) +
                ' 行动值'
              : '，首次行动时间不变'}
          </p>
        </div>
      </div>
      <div className="pace-timeline">
        <div className="pace-axis">
          <span>首动顺序</span>
          <div>
            {[0, 0.25, 0.5, 0.75, 1].map((n) => (
              <span key={n}>{fmt(n * end, 1)}</span>
            ))}
          </div>
          <span>行动</span>
        </div>
        {rows.map((unit, position) => {
          const selected = unit.i === x || (pair && unit.i === y)
          return (
            <div key={unit.id} className={'pace-track-row' + (selected ? ' selected' : '')}>
              <div className="pace-track-who">
                <span>{position + 1}</span>
                <Avatar id={unit.id} size={32} />
                <div>
                  <b>{unit.name}</b>
                  <small>{unit.schedule.length ? fmt(unit.first, 2) + ' 行动值' : '窗口外'}</small>
                </div>
              </div>
              <div className="pace-rail" aria-label={unit.name + '的自然行动'}>
                {[0, 0.25, 0.5, 0.75, 1].map((n) => (
                  <i key={n} style={{ left: n * 100 + '%' }} />
                ))}
                {selected &&
                  adjusted &&
                  baseline[unit.i].schedule.map((av, j) => (
                    <span
                      key={'old' + j}
                      className="pace-ghost"
                      style={{ left: (av * 100) / end + '%' }}
                      title={'原配速 · ' + fmt(av, 3) + ' 行动值'}
                    />
                  ))}
                {unit.schedule.map((av, j) => (
                  <span
                    key={j}
                    className="pace-hit"
                    title={'第 ' + (j + 1) + ' 次 · ' + fmt(av, 3) + ' 行动值'}
                    style={{ left: (av * 100) / end + '%' }}
                  />
                ))}
              </div>
              <div className="pace-count">
                {unit.schedule.length !== baseline[unit.i].schedule.length && (
                  <small>{baseline[unit.i].schedule.length} → </small>
                )}
                <b>{unit.schedule.length}</b>
              </div>
            </div>
          )
        })}
      </div>
      <div className="pace-legend">
        <span>
          <i />
          预览行动
        </span>
        <span>
          <i />
          原行动
        </span>
        <span>未计战斗中拉条和插队</span>
      </div>
      <div className="pace-adjust">
        {(pair ? [x, y] : [x]).map((i) => {
          const a = i === x ? axis : other,
            v = i === x ? index : idy,
            shift = i === x ? move : change,
            c = baseline[i],
            dest = a[v] ?? c.spd
          return (
            <div className="pace-slider" key={i}>
              <div className="pace-line">
                <b>试调 {c.name}</b>
                <div>
                  <strong>{speedText(dest, step)} 速</strong> <small>({delta(dest - c.spd)})</small>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(a.length - 1, 0)}
                step={1}
                value={v}
                aria-label={'预览' + c.name + '速度'}
                aria-valuetext={fmt(dest, 3) + ' 速'}
                disabled={a.length < 2}
                onChange={(e) => shift(Number(e.target.value))}
              />
              <div className="pace-line">
                <small>{a.length ? speedText(a[0], step) : '—'}</small>
                <button
                  type="button"
                  disabled={!a.includes(c.spd)}
                  onClick={() => shift(a.indexOf(c.spd))}
                >
                  当前 {speedText(c.spd, step)}
                </button>
                <small>{a.length ? speedText(a.at(-1)!, step) : '—'}</small>
              </div>
            </div>
          )
        })}
        <div className="pace-preview-note">
          {target != null ? (
            <button
              className="link"
              onClick={() => {
                move(null)
                change(null)
              }}
            >
              <RotateCcw size={13} /> 看{order ? '先手' : '多动'}临界档 {speedText(target, step)} 速
            </button>
          ) : nextSpeed != null ? (
            <button className="link" onClick={() => extend?.(nextSpeed)}>
              扩大范围，试试 {stat(nextSpeed)} 速{order ? '抢先手' : '多动一次'}{' '}
              <ChevronRight size={14} />
            </button>
          ) : (
            <span>{order ? '试着拉开两人的速度差' : '按所选速度估算自然行动'}</span>
          )}
          <small>拖动仅预览，不修改装备</small>
        </div>
      </div>
    </section>
  )
}
function values(s: Scan) {
  return { min: String(precise(s.min)), max: String(precise(s.max)), step: String(s.step) }
}
export function SpeedDesk({ cfg, startPair, apply, back, edit, challenge, setStrategy }: Props) {
  const team = cfg.team.map(resolve)
  const budget = useBudget()
  const [dual, pairMode] = useState(startPair)
  const [ordering, showOrder] = useState(false)
  const [x, first] = useState(0),
    [y, second] = useState(1)
  const [range, scope] = useState(10),
    [manual, write] = useState(() => values(around(cfg, 0, 10)))
  const [radius, setRadius] = useState(3),
    [step, incr] = useState('1')
  const [goal, aim] = useState<SpeedGoal>('damage300')
  const [elapsed, setElapsed] = useState(0)
  const [result, report] = useState<Analysis | null>(null)
  const [settings, config] = useState(false)
  const [picking, pick] = useState<'x' | 'y'>('y')
  const { start, cancel, fail, error, busy, progress } = useManualTask()
  const end = battleLimit(cfg),
    stage = getStage(cfg.encounter?.challenge)
  const heading = useRef<HTMLDivElement>(null)
  const scan = range
    ? around(cfg, x, range)
    : { slot: x, min: Number(manual.min), max: Number(manual.max), step: Number(manual.step) }
  const pair = { x, y, radius, step: Number(step) }
  const grid = previewScan(cfg, scan),
    paired = previewPair(cfg, pair)
  const plans = dual ? paired : grid
  const options: { key: SpeedGoal; label: string; icon: typeof Timer }[] = [
    { key: 'damage300', label: '全队伤害更高', icon: Swords },
    { key: 'turns', label: '增加行动次数', icon: Footprints },
    { key: 'order', label: '比队友先动', icon: Flag },
    ...(scoreUnit(stage) ? [{ key: 'stage' as const, label: '关卡成绩更高', icon: Crosshair }] : []),
  ]
  const bounds = speedBounds(cfg.team[x])
  const invalid = dual
    ? !pairSchema.safeParse(pair).success
      ? '选择两名不同的队员，速度间隔需要在 0.05 至 10 之间。'
      : paired.count < 2
        ? '这组速度无法调整，请更换队员或间隔。'
        : ''
    : !scanSchema.safeParse(scan).success
      ? scan.max <= scan.min
        ? '结束速度要大于起始速度。'
        : scan.step < 0.05 || scan.step > 20
          ? '每档速度差需在 0.05 至 20 之间。'
          : (scan.max - scan.min) / scan.step > 250.000001
            ? '最多比较 251 档，请增大间隔或缩小范围。'
            : '请输入有效的起始和结束速度。'
      : !grid.count
        ? '这个范围没有可用档位。' +
          team[x].c.name +
          '的面板速度可调范围是 ' +
          fmt(bounds.min, 3) +
          ' 至 ' +
          fmt(bounds.max, 3) +
          '。'
        : grid.count === 1 && grid.includesCurrent
          ? '范围里只有当前速度，请扩大范围。'
          : ''
  function reset() {
    cancel()
    report(null)
  }
  function assign(i: number) {
    if (!dual || picking === 'x') {
      if (i === y) second(x)
      if (i !== x) {
        first(i)
        if (!range) write(values(around(cfg, i, 10)))
      }
      if (dual) pick('y')
    } else {
      if (i === x) first(y)
      second(i)
      pick('x')
    }
    reset()
  }
  function goTop() {
    requestAnimationFrame(() =>
      heading.current?.scrollIntoView({ block: 'start', behavior: 'instant' }),
    )
  }
  function launch() {
    if (invalid || busy) return
    const parsed = querySchema.safeParse({
      config: { ...cfg, samples: 1 },
      ...(dual ? { pair } : { scan }),
    })
    if (!parsed.success) {
      fail('请检查当前队伍、环境和速度范围。')
      return
    }
    void start(
      (signal, reportProgress) => requestRun<Analysis>(parsed.data, 0, signal, reportProgress, budget),
      (value, ms) => {
        setElapsed(ms)
        if (dual ? !value.pair : !value.points.length || !value.scanCurrent) {
          fail('没有可比较的档位，请重新选择范围。')
          return
        }
        report(value)
        goTop()
      },
    )
  }
  const name = team[x].c.name,
    other = team[y].c.name
  const axis = dual ? pairSpeeds(cfg, pair, 'x') : grid.speeds
  const peer = dual ? pairSpeeds(cfg, pair, 'y') : []
  const aimText =
    goal === 'damage300'
      ? '前 ' + fmt(Math.min(300, end)) + ' 行动值全队伤害'
      : goal === 'turns'
        ? name + '的场均行动次数'
        : goal === 'order'
          ? name + '先于' + other + '出手的比例'
          : scoreUnit(stage)
  const submitText = dual ? '比较 ' + paired.count + ' 组配速' : '比较 ' + grid.count + ' 档速度'
  const goals = (
    <div role="group" className="pace-goals" aria-label="比较目标">
      {options.map(({ key, icon: Icon, label }) => (
        <button type="button" key={key} aria-pressed={goal === key} onClick={() => aim(key)}>
          <Icon size={15} />
          {label}
        </button>
      ))}
    </div>
  )
  const orderPicker = !dual && goal === 'order' && (
    <label className="pace-before">
      <span>让{name}先于</span>
      <select aria-label="希望抢先的队友" value={y} onChange={(e) => second(+e.target.value)}>
        {team.map(
          (m, j) =>
            j !== x && (
              <option key={j} value={j}>
                {m.c.name} · {stat(m.spd)} 速
              </option>
            ),
        )}
      </select>
    </label>
  )
  return (
    <div className="speed-desk">
      <div className="pace-context">
        <button type="button" className="link" onClick={back}>
          <ArrowLeft size={15} />
          返回队伍
        </button>
        <div>
          <button className="pace-context-btn" onClick={challenge}>
            <Crosshair size={15} />
            {stageTitle(cfg)} · {fmt(end)} 行动值 <ChevronDown size={14} />
          </button>
          <button className="pace-context-btn" onClick={() => config(true)}>
            <Settings2 size={15} />
            {cfg.strategy === 'auto' ? '拟合自动' : '智能寻优'}
          </button>
        </div>
      </div>
      <div className="pace-heading" ref={heading}>
        <div>
          <h1>{result ? '配速对比结果' : '配速助手'}</h1>
          <p>
            {result
              ? '本机耗时 ' +
                fmt(elapsed / 1000, 2) +
                ' 秒 · 按' +
                aimText +
                '排序。切换目标复用本批结果。'
              : '选队员，看看调到多少速能多动一次、抢到先手或打出更高的伤害。'}
          </p>
        </div>
        {!result && (
          <button
            type="button"
            className="secondary os-open"
            disabled={busy}
            onClick={() => showOrder(true)}
          >
            <ArrowRightLeft size={16} />
            顺序优化
          </button>
        )}
        {result && (
          <button
            className="secondary"
            onClick={() => {
              reset()
              goTop()
            }}
          >
            <SlidersHorizontal size={16} />
            修改条件
          </button>
        )}
      </div>
      {(cfg.encounter?.moc || (stage && !stage.neutral)) && <CurrentRules cfg={cfg} />}
      {result ? (
        <div className="pace-results">
          {result.speedTraining != null && (
            <small>
              智能策略每档每个候选试跑 {result.speedTraining} 场，与正式比较分开。小差距可增加预算复核。
            </small>
          )}
          <div className="pace-reorder">
            {goals}
            {orderPicker}
          </div>
          {dual && result.pair ? (
            <PairResults
              cfg={cfg}
              pair={pair}
              result={result.pair}
              goal={goal}
              busy={busy}
              apply={(cell) =>
                apply(
                  newSpeeds(cfg, [
                    { slot: x, raw: cell.rawX },
                    { slot: y, raw: cell.rawY },
                  ]),
                  '调速前 · ' + name + '、' + other,
                )
              }
            />
          ) : (
            <SingleResults
              key={goal + '-' + y}
              result={result}
              goal={goal}
              slot={x}
              y={y}
              cfg={cfg}
              step={scan.step}
              apply={(raw) =>
                apply(
                  newSpeeds(cfg, [{ slot: x, raw }]),
                  '调速前 · ' + name + ' ' + stat(team[x].spd) + ' 速',
                )
              }
            />
          )}
        </div>
      ) : (
        <div className="pace-layout">
          <section className="pace-card pace-control">
            <div className="pace-line">
              <h2>选谁调速？</h2>
              <div className="pace-switch" role="group" aria-label="调速人数">
                {[false, true].map((v) => (
                  <button
                    key={+v}
                    type="button"
                    aria-pressed={v === dual}
                    onClick={() => {
                      if (v !== dual) {
                        reset()
                        pairMode(v)
                        pick('y')
                      }
                    }}
                  >
                    {v ? '双人配速' : '单人调速'}
                  </button>
                ))}
              </div>
            </div>
            {dual && (
              <div className="pace-pair-pick">
                {(['x', 'y'] as const).map((k, i) => (
                  <button type="button" key={k} onClick={() => pick(k)} aria-pressed={picking === k}>
                    第{['一', '二'][i]}人 · {i ? other : name}
                  </button>
                ))}
                <button
                  type="button"
                  aria-label="交换两人顺序"
                  onClick={() => {
                    first(y)
                    second(x)
                    reset()
                    if (!range) write(values(around(cfg, y, 10)))
                  }}
                >
                  <ArrowRightLeft size={16} />
                </button>
              </div>
            )}
            <div className="pace-heroes" role="group" aria-label="选择调速队员">
              {team.map((u, i) => (
                <button
                  key={u.id}
                  type="button"
                  aria-label={u.c.name}
                  aria-pressed={i === x || (dual && i === y)}
                  onClick={() => assign(i)}
                >
                  <Avatar id={u.id} size={42} />
                  <span>
                    <b>{u.c.name}</b>
                    <small title={'面板速度 ' + u.spd}>
                      <StatIcon name="spd" />
                      {stat(u.spd)} 速
                    </small>
                  </span>
                  {dual && (i === x || i === y) && <em>{i === x ? 1 : 2}</em>}
                </button>
              ))}
            </div>
            <div className="pace-question">
              <h2>想改善什么？</h2>
              {goals}
              {orderPicker}
              <p>
                {goal === 'turns'
                  ? '比较' + name + '在 ' + fmt(end) + ' 行动值内实际能行动几次。'
                  : goal === 'order'
                    ? '比较' + name + '和' + other + '首次普攻或战技的先后顺序。'
                    : goal === 'damage300'
                      ? '按前 ' + fmt(Math.min(300, end)) + ' 行动值内的全队总伤排序。'
                      : '优先比较' + scoreUnit(stage) + '，再比较通关和生存。'}
              </p>
            </div>
            <div className="pace-question">
              <div className="pace-line">
                <h2>尝试哪些速度？</h2>
                <Hint title="比较范围">
                  <p>
                    只改所选队员的面板速度，保留其他属性。未扣除换装可能损失的词条。当前速度始终作为同条件对照，装备固定的速度下限不能减掉。
                  </p>
                  <p>
                    按时间比较时，所有候选与原配速共用预算。先各跑 2
                    场，再按耗时分配相同场数。各档使用相同的样本编号。
                    {cfg.strategy === 'smart'
                      ? '每档独立选择策略。限时时各候选等量训练，按剩余预算控制场数。'
                      : ''}
                  </p>
                </Hint>
              </div>
              {dual ? (
                <div className="pace-pair-form">
                  <label>
                    各自上下浮动
                    <select
                      value={radius}
                      onChange={(e) => {
                        setRadius(+e.target.value)
                        reset()
                      }}
                    >
                      {[2, 3, 4].map((n) => (
                        <option key={n} value={n}>
                          各 {n} 档（{2 * n + 1} × {2 * n + 1}）
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    每档速度差
                    <input
                      type="number"
                      min=".05"
                      max="10"
                      step="any"
                      value={step}
                      onChange={(e) => {
                        incr(e.target.value)
                        reset()
                      }}
                    />
                  </label>
                </div>
              ) : (
                <>
                  <div className="pace-ranges" role="group" aria-label="调速范围">
                    {[...steps, 0].map((v) => (
                      <button
                        key={v}
                        onClick={() => {
                          if (!v && range) write(values(scan))
                          scope(v)
                          reset()
                        }}
                        aria-pressed={range === v}
                      >
                        {v ? '±' + v + ' 速' : '自定义'}
                      </button>
                    ))}
                  </div>
                  {!range && (
                    <div className="pace-inputs">
                      {(['min', 'max', 'step'] as const).map((k, i) => (
                        <label key={k}>
                          {['起始速度', '结束速度', '每档速度差'][i]}
                          <input
                            inputMode="decimal"
                            type="number"
                            min={i === 2 ? 0.05 : 1}
                            max={i === 2 ? 20 : 1000}
                            step="any"
                            value={manual[k]}
                            onChange={(e) => {
                              write({ ...manual, [k]: e.target.value })
                              reset()
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </>
              )}
              {!invalid && (
                <div className="pace-limits">
                  {[axis, ...(dual ? [peer] : [])].map((a, i) => (
                    <span key={i}>
                      {i ? other : name}
                      {' · '}
                      <b>
                        {speedText(a[0], dual ? pair.step : scan.step)} –{' '}
                        {speedText(a[a.length - 1], dual ? pair.step : scan.step)}
                      </b>{' '}
                      速
                    </span>
                  ))}
                  {!dual && <span>每 {fmt(scan.step, 3)} 速一档</span>}
                </div>
              )}
              {!invalid && (plans.skipped > 0 || (!dual && !grid.includesCurrent)) && (
                <small>
                  {plans.skipped > 0 ? '跳过 ' + plans.skipped + ' 个不可用档位。' : ''}
                  {!dual && !grid.includesCurrent ? '另算当前速度作为对照。' : ''}
                </small>
              )}
              {invalid && (
                <div className="pace-error" role="alert">
                  {invalid}
                </div>
              )}
            </div>
            {error && (
              <div className="pace-error" role="alert">
                {error}
              </div>
            )}
            <div className="pace-submit">
              <BudgetSelect kind="speed" onChange={reset} />
              <button
                type="button"
                className="primary pace-run"
                disabled={busy || !!invalid}
                onClick={launch}
              >
                {busy ? (
                  <>
                    <LoaderCircle size={17} className="spin" />
                    正在比较…
                  </>
                ) : (
                  <>
                    <Play size={15} fill="currentColor" />
                    {invalid ? '开始比较' : submitText}
                  </>
                )}
              </button>
              <OperationStatus budget={budget} active={busy} progress={progress}>
                {!invalid &&
                  ('seconds' in budget
                    ? '全部配速共用 ' + budgetLabel(budget) + ' · 可提前结束'
                    : '每' +
                      (dual ? '组' : '档') +
                      ' ' +
                      budgetLabel(budget) +
                      ' · 共 ' +
                      fmt((plans.count + Number(!dual && !grid.includesCurrent)) * budget.samples) +
                      ' 场')}
              </OperationStatus>
              {busy && (
                <button type="button" onClick={cancel} className="secondary">
                  取消比较
                </button>
              )}
            </div>
          </section>
          {invalid ? (
            <section className="pace-card pace-empty">请先检查速度范围</section>
          ) : (
            <Preview
              key={[x, y, range, scan.min, scan.max, scan.step, step, radius, dual, goal].join('/')}
              cfg={cfg}
              x={x}
              y={y}
              axis={axis}
              other={peer}
              extend={
                !dual && range > 0
                  ? (target) => {
                      const current = team[x].spd
                      write(
                        values({
                          slot: x,
                          min: Math.min(target, current),
                          max: Math.max(target, current),
                          step: 1,
                        }),
                      )
                      scope(0)
                      reset()
                    }
                  : undefined
              }
              step={dual ? pair.step : scan.step}
              goal={goal}
            />
          )}
        </div>
      )}
      {ordering && (
        <OrderSpeed cfg={cfg} stage={stageTitle(cfg)} close={() => showOrder(false)} apply={apply} />
      )}
      {settings && (
        <Modal title="战斗设置" close={() => config(false)}>
          <div className="seg">
            {(['auto', 'smart'] as const).map((k) => (
              <button
                type="button"
                key={k}
                className={cfg.strategy === k ? 'active' : ''}
                onClick={() => {
                  config(false)
                  if (cfg.strategy !== k) setStrategy(k)
                }}
              >
                {k === 'auto' ? '官方自动拟合' : '智能寻优'}
              </button>
            ))}
          </div>
          <p className="pace-modal-text">
            {stageTitle(cfg)} · {end} 行动值 · 种子 {cfg.seed}
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              config(false)
              edit()
            }}
          >
            敌人、秘技与起始资源 <ChevronRight size={14} />
          </button>
        </Modal>
      )}
    </div>
  )
}
