import { useState, type ReactNode } from 'react'
import { Flag, CheckCircle2, History, CircleX, Gauge } from 'lucide-react'
import type { Outcome, Progress } from '../engine/outcome'
import type { Stage } from '../engine/stageTypes'
import { fmt, stat } from './common'
import { Points, scoreUnit, stageTitle } from './Stages'
import { Hint } from './Symbols'
import './battle-outcome.css'

type View = 'clear' | 'zero' | 'failure'
type Reason = 'wipe' | 'timeout' | 'mechanic'
type Play = (index: number) => void
type Score = { mean: number; max: number }
type Props = {
  result: Outcome
  stage?: Stage
  score?: Score
  name?: string
  play?: Play
  children?: ReactNode
}
const reasons: Record<Reason, string> = { wipe: '全员阵亡', timeout: '超时', mechanic: '机制战败' }
const keys = Object.keys(reasons) as Reason[]
const percent = (p: number) =>
  p > 0 && p < 0.0005 ? '＜0.1%' : p < 1 && p > 0.9995 ? '＞99.9%' : stat(100 * p) + '%'
const count = (n: number) => n.toLocaleString('zh-CN')
const av = (value: number) => stat(value) + ' 行动值'
function Stat({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="bo-stat">
      <span>{label}</span>
      <b>{children}</b>
      {hint && <small>{hint}</small>}
    </div>
  )
}
function Replay({ index, play, what }: { index: number; play?: Play; what: string }) {
  if (!play) return null
  return (
    <button className="bo-replay" type="button" onClick={() => play(index)}>
      <History size={14} />
      回放{what}
      {what !== '本场' && ' · 第 ' + (index + 1) + ' 场'}
    </button>
  )
}
function Health({
  data,
  firstTurn,
  single,
  play,
}: {
  data: Progress
  firstTurn: boolean
  single: boolean
  play?: Play
}) {
  const { closest, meanRatio: ratio, boss } = data
  const left = closest.remaining
  const phase =
    closest.phases && closest.phases > 1
      ? closest.phase
        ? '第 ' + closest.phase + ' / ' + closest.phases + ' 阶段'
        : '首领未登场'
      : ''
  const multiple = data.count > 1
  return (
    <div className="bo-health">
      <div className="bo-hp">
        <div className="bo-hp-label">
          <span>
            {firstTurn
              ? single
                ? '首轮结束时 · '
                : '未达成 0T 的 ' + count(data.count) + ' 场 · 首轮结束时 · '
              : ''}
            {multiple ? '平均' : ''}
            {boss ? '首领剩余' : '敌方剩余生命'}
          </span>
          <b>
            {fmt(data.meanRemaining)}
            {ratio != null && ' · ' + percent(ratio)}
          </b>
          <Hint title="剩余生命">
            <p>
              {firstTurn
                ? '只统计未达成 0T 的场次，取 300 行动值的行动开始前或更早战败时的血量。'
                : '只统计此处选中的未通关场次。'}
            </p>
            <p>
              {boss
                ? '含首领还未进入的阶段，排除独立召唤物。分母按初始各阶段血量与实际已计入的回复计算。百分比按逐场剩余比例取平均。'
                : '本关不能单独确定首领血量，显示关卡剩余敌人的生命合计。'}
            </p>
          </Hint>
        </div>
        {ratio != null && (
          <div className="bo-track" aria-hidden="true">
            <i style={{ width: Math.min(100, 100 * ratio) + '%' }} />
          </div>
        )}
      </div>
      <div className="bo-nearest">
        {multiple && (
          <span>
            最少剩余{' '}
            <b>
              {fmt(left)}
              {closest.total != null && ' · ' + percent(left / closest.total)}
            </b>
          </span>
        )}
        {phase && (
          <small>
            {multiple ? '该场 · ' : ''}
            {phase}
          </small>
        )}
        {!single && <Replay index={closest.index} play={play} what={multiple ? '剩余最少场次' : ''} />}
      </div>
    </div>
  )
}

function Failures({ result, single, play }: { result: Outcome; single: boolean; play?: Play }) {
  const [choice, pick] = useState<Reason>()
  const options = keys.filter((k) => result.reasons[k])
  const failure = (choice && result.reasons[choice]) || result.failure!
  return (
    <>
      <div className="bo-stats">
        <Stat
          label={single ? '战斗结束' : '平均结束用时'}
          hint={single ? undefined : choice ? reasons[choice] + '场次' : '仅未通关场次'}
        >
          {av(failure.meanEndAV)}
        </Stat>
        {single ? (
          <Stat label="未通关原因">{reasons[options[0]]}</Stat>
        ) : (
          options.map((k) => {
            const n = result.reasons[k]?.count ?? 0
            return (
              <Stat
                key={k}
                label={reasons[k]}
                hint={
                  options.length > 1
                    ? '占未通关场次的 ' + percent(n / result.failure!.count)
                    : undefined
                }
              >
                {count(n)} 场
              </Stat>
            )
          })
        )}
      </div>
      <div className="bo-more">
        {options.length > 1 && (
          <div className="bo-filter" role="group" aria-label="按失败原因查看剩余生命">
            <button type="button" aria-pressed={!choice} onClick={() => pick(undefined)}>
              全部未通关
            </button>
            {options.map((k) => (
              <button type="button" key={k} aria-pressed={choice === k} onClick={() => pick(k)}>
                {reasons[k]}
              </button>
            ))}
          </div>
        )}
        <Health data={failure} single={single} firstTurn={false} play={play} />
      </div>
    </>
  )
}

export function BattleOutcome({ result: r, stage, score, name, play, children }: Props) {
  const { samples: n, clears, zero } = r
  const [requested, select] = useState<View>()
  const view =
    requested === 'zero' && zero
      ? 'zero'
      : requested === 'failure' && r.failure
        ? 'failure'
        : clears
          ? 'clear'
          : 'failure'
  const early = view === 'zero' ? zero : undefined
  const failed = view === 'failure'
  const single = n === 1
  const timed = early ?? r
  const fastest = timed.fastest
  const other = n - clears
  const hits = early ? early.clears : failed ? other : clears
  const points = stage && !stage.neutral && (stage.mode === 'pf' || stage.mode === 'as')
  const heading = early
    ? hits
      ? '0T 通关'
      : '未达成 0T'
    : failed
      ? clears
        ? '未通关场次'
        : points
          ? '未清场'
          : '未通关'
      : points
        ? '已清场'
        : clears === n
          ? '已通关'
          : '部分通关'
  const icon = early ? <Gauge size={17} /> : failed ? <CircleX size={17} /> : <CheckCircle2 size={17} />
  const rule =
    zero?.rule === 'moc'
      ? '混沌按实际耗轮计 0T，换波重新起算首轮。'
      : '首轮需在 300 行动值前通关，恰好 300 行动值计入下一轮。'
  const tabs: [View, string][] = [['clear', '通关']]
  if (zero) tabs.push(['zero', '0T'])
  if (other) tabs.push(['failure', '未通关'])
  return (
    <section
      className="summary battle-outcome"
      aria-label="战斗结果"
      data-view={view}
      data-tone={early ? 'zero' : failed ? 'failure' : 'clear'}
    >
      <div className="bo-head">
        <div className="bo-stage">
          <Flag size={15} />
          {name}
          {stage ? stageTitle(stage) : zero?.rule === 'moc' ? '混沌回忆' : '自定义战斗'}
        </div>
        {tabs.length > 1 && (
          <div className="bo-tabs" role="group" aria-label="战报视角">
            {tabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                disabled={key === 'clear' && !clears}
                onClick={() => select(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="bo-body" aria-live="polite">
        <div className="bo-main">
          <span>
            {icon}
            {single
              ? '本场战果'
              : !clears && !early
                ? '本批战果'
                : early
                  ? '0T 通关率'
                  : failed && clears
                    ? '未通关占比'
                    : points
                      ? '清场率'
                      : '通关率'}
          </span>
          <strong className="big">{single || (!clears && !early) ? heading : percent(hits / n)}</strong>
          {!single && (
            <span>
              {failed && clears
                ? count(other) + ' / ' + count(n) + ' 场未通关'
                : !clears && !early
                  ? (points ? '清场率' : '通关率') + ' 0% · 共 ' + count(n) + ' 场'
                  : count(hits) +
                    ' / ' +
                    count(n) +
                    ' 场' +
                    (early ? '达成' : points ? '清场' : '通关')}
            </span>
          )}
        </div>
        {failed ? (
          <Failures result={r} play={play} single={single} />
        ) : (
          <>
            <div className="bo-stats">
              {fastest ? (
                <>
                  <Stat
                    label={single ? '通关用时' : early ? '最快 0T' : '最快通关'}
                    hint={!single && zero && !early ? fastest.cycles + 'T' : undefined}
                  >
                    {av(fastest.av)}
                  </Stat>
                  {!single && (
                    <Stat label="平均通关用时" hint={early ? '仅 0T 场次' : '仅通关场次'}>
                      {av(timed.meanAV!)}
                    </Stat>
                  )}
                  {!single && (
                    <Stat label="通关中位数" hint={'最慢 ' + av(timed.slowestAV!)}>
                      {av(timed.medianAV!)}
                    </Stat>
                  )}
                  {single && zero && <Stat label="实际耗轮">{fastest.cycles}T</Stat>}
                  {single && <Stat label="通关情况">{r.flawless ? '无减员通关' : '减员通关'}</Stat>}
                </>
              ) : r.fastest ? (
                <>
                  <Stat label="最快通关">{av(r.fastest.av)}</Stat>
                  <Stat label="最低耗轮" hint={av(r.bestTurn!.av)}>
                    {r.bestTurn!.cycles}T
                  </Stat>
                  {zero?.rule === 'peak' && (
                    <Stat label="最快场超出首轮">{av(Math.max(0, r.fastest.av - 300))}</Stat>
                  )}
                </>
              ) : (
                <>
                  <Stat label="整场结果">未通关</Stat>
                  {single ? (
                    <Stat label="首轮结束时">{early?.earlyDefeats ? '已战败' : '仍在战斗'}</Stat>
                  ) : (
                    <>
                      <Stat label="首轮内战败">{count(early?.earlyDefeats ?? 0)} 场</Stat>
                      <Stat label="进入后续轮次">{count(n - (early?.earlyDefeats ?? 0))} 场</Stat>
                    </>
                  )}
                </>
              )}
            </div>
            {early?.miss && (
              <div className="bo-more">
                <Health data={early.miss} single={single} firstTurn play={play} />
              </div>
            )}
          </>
        )}
      </div>
      <div className="bo-line">
        {zero && !early && !single && (
          <span className="zero-clears">
            0T 通关{' '}
            <b>
              {zero.clears} / {n}
            </b>{' '}
            · {percent(zero.clears / n)}
          </span>
        )}
        {early ? (
          <>
            <span>{rule}</span>
            {!single && clears > 0 && clears > early.clears && (
              <span>
                首轮后通关 <b>{count(clears - early.clears)} 场</b>
              </span>
            )}
          </>
        ) : (
          <>
            {zero && !single && !failed && r.bestTurn && r.fastest?.index !== r.bestTurn.index && (
              <span>
                最低耗轮 <b>{r.bestTurn.cycles}T</b> · {av(r.bestTurn.av)}
              </span>
            )}
            {!single && !failed && (
              <span>
                无减员通关 <b>{count(r.flawless)} 场</b>
              </span>
            )}
            {!failed && other > 0 && (
              <span>
                {keys
                  .filter((k) => r.reasons[k])
                  .map((k) => reasons[k] + ' ' + count(r.reasons[k]!.count) + ' 场')
                  .join(' · ')}
              </span>
            )}
          </>
        )}
        {score && stage && !(stage.mode === 'king' && stage.hard) && (
          <span className="stage-score">
            {scoreUnit(stage)}
            {single ? '' : ' · 场均'}{' '}
            <b>
              <Points stage={stage} value={score.mean} />
            </b>
            {!single && points && (
              <>
                {' '}
                · 最高 <Points stage={stage} value={score.max} />
              </>
            )}
          </span>
        )}
        {play && (single || (!failed && r.fastest)) && (
          <Replay
            play={play}
            index={single ? 0 : (fastest ?? r.fastest)!.index}
            what={single ? '本场' : '最快场次'}
          />
        )}
      </div>
      {children}
    </section>
  )
}

export function OutcomeCompare({ current, reference }: { current: Outcome; reference: Outcome }) {
  return (
    <div className="bo-compare">
      <div>
        <span>通关率</span>
        <b>
          {percent(reference.clears / reference.samples)} → {percent(current.clears / current.samples)}
        </b>
      </div>
      <div>
        <span>最快通关</span>
        <b>
          {reference.fastest ? av(reference.fastest.av) : '未通关'} →{' '}
          {current.fastest ? av(current.fastest.av) : '未通关'}
        </b>
      </div>
      <div>
        <span>平均通关用时</span>
        <b>
          {reference.meanAV != null ? av(reference.meanAV) : '—'} →{' '}
          {current.meanAV != null ? av(current.meanAV) : '—'}
        </b>
      </div>
    </div>
  )
}
