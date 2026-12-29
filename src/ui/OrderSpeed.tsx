import { useState } from 'react'
import { ArrowRight, ArrowRightLeft, Check, Play } from 'lucide-react'
import { softTargets } from '../engine/budget'
import { character, resolve, type Config, type Member } from '../engine/model'
import type { OrderOption, OrderReport, OrderRequest, OrderScore } from '../engine/orderTypes'
import { statNames, type SubKey } from '../engine/relicTypes'
import { activeStage, Points, scoreUnit } from './Stages'
import { BudgetSelect, useBudget } from './Budget'
import { Avatar, Hint, StatIcon } from './Symbols'
import { fmt, Modal, stat } from './common'
import { useStudyWorker } from './useStudyWorker'
import './order-speed.css'

type Props = {
  cfg: Config
  stage: string
  apply: (team: Member[], caption: string) => void
  close: () => void
}
const scopes = { all: '全部', ally: '队内先后', enemy: '敌我先后' } as const
const signed = (n: number) => (n > 0 ? '+' : '') + (Math.abs(n) < 0.05 ? fmt(n, 3) : stat(n))
const rate = (n: number) => stat(n * 100) + '%'
const name = (item: OrderOption) => character(item.member.id).name

function outcome(s: OrderScore, metric: OrderReport['metric'], cfg: Config) {
  if (metric === 'damage') return fmt(s.damage300)
  if (metric === 'score') return <Points stage={activeStage(cfg)} value={s.bestScore} />
  if (s.bestAV === null) return '未通关'
  return (
    <>
      {s.bestTurn !== null && metric === 'moc' && s.bestTurn + ' 轮 · '}
      {stat(s.bestAV)} 行动值
    </>
  )
}

function advantage(report: OrderReport, item: OrderOption) {
  if (!item.improves) return '未超过原配'
  const { baseline: a, metric } = report
  const b = item.confirmed
  if (metric === 'score' && b.bestScore != null && b.bestScore !== a.bestScore)
    return '最高分 ' + signed(b.bestScore - (a.bestScore ?? 0))
  if (metric !== 'damage' && b.bestAV !== null) {
    if (a.bestAV === null) return '首次通关'
    if (metric === 'moc' && a.bestTurn !== b.bestTurn && a.bestTurn != null && b.bestTurn != null)
      return '少用 ' + (a.bestTurn - b.bestTurn) + ' 轮'
    return '提前 ' + fmt(a.bestAV - b.bestAV, 3) + ' 行动值'
  }
  if (
    metric !== 'damage' &&
    b.meanRemaining != null &&
    a.meanRemaining != null &&
    a.meanRemaining > b.meanRemaining
  )
    return '平均少剩 ' + fmt(a.meanRemaining - b.meanRemaining) + ' 生命'
  return (
    '均伤 ' +
    (a.damage300
      ? signed(((b.damage300 - a.damage300) / a.damage300) * 100) + '%'
      : '+' + fmt(b.damage300))
  )
}

function ActionOrder({ item }: { item: OrderOption }) {
  const { first, second, firstTurn, secondTurn, witness } = item
  return (
    <div className="os-evidence">
      <div>
        <b>
          第 {item.wave} 波 · 第 {witness.sample + 1} 场 · 行动值
        </b>
        <span>
          可比 {item.comparable} 场，换序 {item.flips} 场
        </span>
      </div>
      {[
        {
          left: first,
          right: second,
          leftTurn: firstTurn,
          rightTurn: secondTurn,
          a: witness.originalFirst,
          b: witness.originalSecond,
        },
        {
          left: second,
          right: first,
          leftTurn: secondTurn,
          rightTurn: firstTurn,
          a: witness.earlier,
          b: witness.later,
        },
      ].map(({ left, right, leftTurn, rightTurn, a, b }, i) => (
        <div className="os-lane" key={i}>
          <span>{i ? '调速后' : '原配'}</span>
          <span>
            <b>{left}</b>
            <span>第 {leftTurn} 动</span>
            <small title={String(a)}>{fmt(a, 3)}</small>
          </span>
          <ArrowRight size={14} aria-label="先于" />
          <span>
            <b>{right}</b>
            <span>第 {rightTurn} 动</span>
            <small title={String(b)}>{fmt(b, 3)}</small>
          </span>
        </div>
      ))}
    </div>
  )
}

function Results({ report, cfg, close, apply }: Omit<Props, 'stage'> & { report: OrderReport }) {
  const [selected, choose] = useState(0)
  const { options, metric, samples, baseline } = report
  const item = options[selected]
  const goal =
    metric === 'damage'
      ? '前 300 行动值均伤'
      : metric === 'score'
        ? scoreUnit(activeStage(cfg)) || '关卡得分'
        : '最佳通关'
  const same = (s: OrderScore) => outcome(s, metric, cfg)
  const fewer = samples > 0 && samples < softTargets.speed
  const confirmed = item?.confirmed
  return (
    <div className="os-report">
      <div className="os-status">
        <strong>{options.some((x) => x.improves) ? '找到更优配速' : '建议保留原配'}</strong>
        <small>
          {report.candidates} 个候选 · 乐观试算 {report.probes} 套 · 正式复核 {report.checked} 套
          {samples > 0 && ' · 每套 ' + fmt(samples) + ' 场'} · {fmt(report.elapsedMs / 1000, 2)} 秒
        </small>
      </div>
      {fewer && <small className="os-caution">样本较少，建议增加预算后复核。</small>}
      {!item ? (
        <p className="os-empty">
          {report.reason || '本次未能在正式复核中确认换序。可尝试调整队员或换序范围。'}
        </p>
      ) : (
        <div className="os-results">
          <div className="os-list" role="group" aria-label="已确认换序的配速">
            {options.map((option, i) => (
              <button type="button" key={i} aria-pressed={i === selected} onClick={() => choose(i)}>
                <Avatar id={option.member.id} size={32} />
                <span>
                  <b>
                    {name(option)} · {signed(option.after - option.before)} 速
                  </b>
                  <small>
                    {option.kind === 'ally' ? '队内' : '敌我'} · {same(option.confirmed)}
                  </small>
                </span>
                {option.improves && <Check size={15} aria-label="优于原配" />}
              </button>
            ))}
          </div>
          <div className="os-detail">
            <div className="os-speed">
              <b>
                {name(item)} · {stat(item.before)} → {stat(item.after)} 速
              </b>
              <span data-improved={item.improves}>{advantage(report, item)}</span>
            </div>
            <div className="os-trade">
              {item.costs.map(({ key, value }) => (
                <span key={key} data-loss={value < 0}>
                  <StatIcon name={key} size={14} />
                  {statNames[key as SubKey] ?? key} {signed(value)}
                  {!['atk', 'hp', 'def', 'spd'].includes(key) && '%'}
                </span>
              ))}
            </div>
            <div className="os-stats">
              <span>正式复核</span>
              <span>原配</span>
              <span>调速后</span>
              <b>{goal}</b>
              <b>{same(baseline)}</b>
              <strong>{same(confirmed)}</strong>
              {metric === 'score' && (
                <>
                  <span>最高分场用时</span>
                  <span>{baseline.bestAV === null ? '未通关' : stat(baseline.bestAV) + ' 行动值'}</span>
                  <span>
                    {confirmed.bestAV === null ? '未通关' : stat(confirmed.bestAV) + ' 行动值'}
                  </span>
                </>
              )}
              {metric !== 'damage' && (
                <>
                  {baseline.bestAV == null &&
                    confirmed.bestAV == null &&
                    baseline.meanRemaining != null &&
                    confirmed.meanRemaining != null && (
                      <>
                        <span>平均敌方余血</span>
                        <span>{fmt(baseline.meanRemaining)}</span>
                        <span>{fmt(confirmed.meanRemaining)}</span>
                      </>
                    )}
                  <span>通关率</span>
                  <span>{rate(baseline.clearRate)}</span>
                  <span>{rate(confirmed.clearRate)}</span>
                  {(baseline.meanAV != null || confirmed.meanAV != null) && (
                    <>
                      <span>平均通关用时</span>
                      <span>{baseline.meanAV == null ? '—' : stat(baseline.meanAV) + ' 行动值'}</span>
                      <span>{confirmed.meanAV == null ? '—' : stat(confirmed.meanAV) + ' 行动值'}</span>
                    </>
                  )}
                  <span>前 300 行动值均伤</span>
                  <span>{fmt(baseline.damage300)}</span>
                  <span>{fmt(confirmed.damage300)}</span>
                </>
              )}
            </div>
            <ActionOrder item={item} />
            <div className="os-footer">
              <small>
                乐观初筛 · 仅供参考
                <br />
                {report.optimistic && same(report.optimistic)} → {same(item.optimistic)}
              </small>
              <button
                type="button"
                className={item.improves ? 'primary' : 'secondary'}
                onClick={() => {
                  const team = cfg.team.map((m, i) => (i === item.slot ? item.member : m))
                  close()
                  apply(team, '调速前 · ' + name(item) + ' ' + stat(item.before) + ' 速')
                }}
              >
                带去对照 <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function OrderSpeed({ cfg, stage, apply, close }: Props) {
  const [scope, setScope] = useState<OrderRequest['scope']>('all')
  const [slot, setSlot] = useState<number>()
  const { order, busy, progress, submit, stop, clear, error } = useStudyWorker()
  const budget = useBudget()
  return (
    <Modal title="顺序优化" className="order-speed" wide close={close}>
      <div className="os-context">
        {stage} · {cfg.strategy === 'auto' ? '拟合自动' : '智能寻优'}
        <Hint title="如何比较换序">
          <p>
            先跑原配，找出队友之间、队员与敌方之间有机会互换先后的行动。每套只微调一名队员的遗器副属性，增速扣去其他词条，降速按评分换回词条。换算采用同一档位的词条期望，实际背包可能没有对应装备。
          </p>
          <p>
            乐观成绩只用于初筛。正式复核用相同的随机编号比较原配和调速方案。通关用时只统计通关场次，计分关优先看最高分，混沌先看耗轮。样本少时最佳成绩波动较大。
          </p>
          <p>
            出手次数从本波开始计算，同一行动值看实际出手顺序。可比场次要求双方在两套配置中都出手，且原配先后与首次测序相同。下方举例取首次换序的场次，可能与最高分场不同。
          </p>
          <p>「带去对照」保留原配作基准，进入挑战页后可自行开始战斗。</p>
        </Hint>
      </div>
      <div className="os-control">
        <fieldset disabled={busy}>
          <div className="os-scope">
            <span>想改变的顺序</span>
            <div className="pace-switch" role="group" aria-label="换序范围">
              {(['all', 'ally', 'enemy'] as const).map((s) => (
                <button
                  type="button"
                  key={s}
                  disabled={s === 'enemy' && !cfg.encounter}
                  aria-pressed={scope === s}
                  onClick={() => {
                    if (scope === s) return
                    clear()
                    setScope(s)
                  }}
                >
                  {scopes[s]}
                </button>
              ))}
            </div>
          </div>
          <label>
            允许调速的队员
            <select
              aria-label="允许调速的队员"
              value={slot ?? ''}
              onChange={(e) => {
                clear()
                setSlot(e.target.value === '' ? undefined : +e.target.value)
              }}
            >
              <option value="">全队 · 每套调一人</option>
              {cfg.team.map((m, i) => (
                <option key={m.id} value={i}>
                  {character(m.id).name} · {stat(resolve(m).spd)} 速
                </option>
              ))}
            </select>
          </label>
          <BudgetSelect kind="speed" onChange={clear} />
        </fieldset>
        {busy ? (
          <button type="button" className="secondary" onClick={stop}>
            停止优化
          </button>
        ) : (
          <button
            className="primary"
            type="button"
            onClick={() => {
              clear()
              submit({ order: { config: cfg, scope, slot } }, budget)
            }}
          >
            <Play size={14} fill="currentColor" />
            {order ? '重新优化' : '开始优化'}
          </button>
        )}
      </div>
      {busy && (
        <div className="os-empty" role="status">
          {progress}
        </div>
      )}
      {error && (
        <p className="os-empty os-caution" role="alert">
          {error}
        </p>
      )}
      {!busy && !error && !order && (
        <p className="os-empty">
          <ArrowRightLeft size={17} />
          从实战行动轴寻找换序机会，按相同遗器预算比较调速前后。使用副词条期望，实际装备需自行核对。
        </p>
      )}
      {order && <Results cfg={cfg} report={order} close={close} apply={apply} />}
    </Modal>
  )
}
