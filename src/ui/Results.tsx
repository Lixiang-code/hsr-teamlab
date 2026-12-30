import { ReplayPicker, useReplayChoice } from './ReplayPicker'
import { KingReport } from './KingHealth'
import { Avatar, Hint } from './Symbols'
import { Trajectory, createCursor, type Cursor } from './ReplayWorkspace'
export { Trajectory } from './ReplayWorkspace'
import { pointLimit } from '../engine/capacity'
import { observationHeader } from '../engine/compare'
import { EncounterReport } from './Encounter'
import { useMemo, useRef, useState, useLayoutEffect, useSyncExternalStore } from 'react'
import { Download, Crosshair, ArrowUpRight, ArrowDownRight, Info, Play } from 'lucide-react'
import type { BrowserAnalysis as Analysis, Analysis as FullAnalysis } from '../engine/analysis'
import { character, type Config } from '../engine/model'
import { getStage } from '../engine/stages'
import { scoreUnit, Points, activeStage } from './Stages'
import { BattleOutcome, OutcomeCompare } from './BattleOutcome'
import { colors, download, fmt, stat } from './common'
import './damage300.css'
type Context = { data: Analysis; cfg: Config }
type Trace = FullAnalysis['report']['first']
function Distribution({ r }: { r: Analysis['report'] }) {
  const max = Math.max(...r.buckets)
  return (
    <div className="hist">
      <div className="row between">
        <span>伤害分布</span>
        <span>{fmt(r.n)} 次</span>
      </div>
      <div className="bars">
        {r.buckets.map((v, i) => (
          <div
            key={i}
            title={
              fmt(r.min + ((r.max - r.min) * i) / r.buckets.length) +
              ' 至 ' +
              fmt(r.min + ((r.max - r.min) * (i + 1)) / r.buckets.length) +
              ' · ' +
              v +
              ' 次'
            }
            style={{ height: Math.max(3, (100 * v) / max) + '%', opacity: 0.43 + (0.57 * v) / max }}
          />
        ))}
      </div>
      <div className="row between">
        <small>{fmt(r.min)}</small>
        <small>{fmt(r.max)}</small>
      </div>
    </div>
  )
}
function Count({ data, cfg, play }: Context & { play?: (index: number) => void }) {
  const r = data.report
  const outcome = r.combat?.outcome
  if (!outcome) return <DamageCount cfg={cfg} data={data} />
  const single = r.n === 1
  return (
    <BattleOutcome result={outcome} stage={activeStage(cfg)} score={r.stageScore} play={play}>
      <div className="damage300-summary bo-damage">
        <div>
          <span>{single ? '前 300 行动值总伤' : '前 300 行动值平均总伤'}</span>{' '}
          <b>{fmt(r.damage300.mean)}</b>
        </div>
        <div>
          <span>{single ? '单次有效伤害' : '平均有效伤害'}</span> <b>{fmt(r.mean)}</b>
        </div>
        {single ? (
          <div>
            剩余战技点{' '}
            <b>
              {r.first?.sp ?? '—'} / {pointLimit(cfg.team)}
            </b>
          </div>
        ) : (
          <details>
            <summary>全部样本 · 伤害分布</summary>
            <div className="bo-dist">
              <Distribution r={r} />
              <div>
                <span>
                  有效伤害中位数 <b>{fmt(r.median)}</b>
                </span>
                <span>
                  P05 – P95{' '}
                  <b>
                    {fmt(r.p05)} – {fmt(r.p95)}
                  </b>
                </span>
                <span>
                  均值 95% 置信区间 <b>± {fmt(r.ci ?? 0, 1)}</b>
                </span>
                {cfg.manualSettings?.includes('threshold') && (
                  <span>
                    手动目标 {fmt(cfg.threshold)} · 达成 <b>{stat(100 * r.rate)}%</b>
                  </span>
                )}
              </div>
            </div>
          </details>
        )}
      </div>
    </BattleOutcome>
  )
}
function DamageCount({ data, cfg }: Context) {
  const stage = getStage(cfg.encounter?.challenge)
  const r = data.report,
    policy = r.policy,
    single = r.n === 1
  return (
    <section className={stage?.ratingTarget ? 'summary score-summary' : 'summary'}>
      <div className="sumLeft">
        <div className="row metricLabel">
          <Crosshair size={16} />
          {stage?.ratingTarget
            ? single
              ? '前 300 行动值总伤'
              : '前 300 行动值平均总伤'
            : cfg.encounter
              ? single
                ? '单次有效伤害'
                : '平均有效伤害'
              : single
                ? '单次总直伤'
                : '平均总直伤'}
          <span>{stage?.ratingTarget ? '末波末敌锁血' : cfg.encounter ? '扣除溢出' : '单体靶'}</span>
        </div>
        <div className="big">{fmt(r.mean)}</div>
        <div className="sumNote">
          {single ? '首条轨迹 · 种子 ' + cfg.seed : '均值 95% 置信区间　± ' + fmt(r.ci ?? 0, 1)}
        </div>
      </div>
      {single ? (
        <div className="sumRight">
          <div>
            自然行动　<b>{r.by.reduce((s, x) => s + x.turns, 0)}</b>
          </div>
          <div>
            终结技　<b>{r.by.reduce((s, x) => s + x.ults, 0)}</b>
          </div>
        </div>
      ) : (
        <Distribution r={r} />
      )}
      {r.damage300 && !stage?.ratingTarget && (
        <div className="damage300-summary">
          <div className="damage300-value">
            <span>{single ? '前 300 行动值总伤' : '前 300 行动值平均总伤'}</span>
            <b>{fmt(r.damage300.mean)}</b>
          </div>
          <small>统计 0 ≤ 行动值 &lt; 300。短窗口或提前结束只计已推演部分。</small>
        </div>
      )}
      <div className="sumFooter">
        {single ? (
          <>
            <div>
              剩余战技点{' '}
              <b>
                {r.first?.sp ?? '—'} / {pointLimit(cfg.team)}
              </b>
            </div>
            <div>
              主输出 <b>{character(cfg.team[policy.carry].id).name}</b>
            </div>
          </>
        ) : (
          <>
            <div>
              中位数 <b>{fmt(r.median)}</b>
            </div>
            <div>
              P05 – P95{' '}
              <b>
                {fmt(r.p05)} – {fmt(r.p95)}
              </b>
            </div>
            {cfg.manualSettings?.includes('threshold') && (
              <div>
                手动目标 {fmt(cfg.threshold)} · 达成 <b>{stat(100 * r.rate)}%</b>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
function ComparePanel({ data, cfg }: Context) {
  const stage = getStage(cfg.encounter?.challenge)
  const { delta, delta300, reference, report, paired } = data
  if (!delta || !reference) return null
  const up = delta.mean >= 0
  return (
    <section className="card">
      <div className="row between">
        <h2>对照方案</h2>
        <small>同种子 · 配对 {fmt(delta.n)} 次</small>
      </div>
      {data.environmentDiff && (
        <div className="warning" style={{ marginTop: 12 }}>
          两组环境或初始战技点不同，不能把差值单独归因于配装。
        </div>
      )}
      {report.combat?.outcome && reference.combat?.outcome && (
        <OutcomeCompare current={report.combat.outcome} reference={reference.combat.outcome} />
      )}
      <div className="row splitData">
        <div>
          <small>基准均值</small>
          <h3>{fmt(reference.mean)}</h3>
        </div>
        <div>
          <small>当前均值</small>
          <h3>{fmt(report.mean)}</h3>
        </div>
        <div>
          <small>平均差值</small>
          <h3 className={up ? 'good' : 'loss'}>
            {up ? <ArrowUpRight size={18} /> : <ArrowDownRight size={18} />}
            {fmt(delta.mean)}{' '}
            {reference.mean > 0 ? '(' + fmt((100 * delta.mean) / reference.mean, 2) + '%)' : ''}
          </h3>
        </div>
      </div>
      {stage && report.stageScore && reference.stageScore && data.scoreDelta && (
        <div className="stage-score stage-assessment">
          <div>
            <span>
              {scoreUnit(stage)} · 当前 <Points stage={stage} value={report.stageScore.mean} /> 对基准{' '}
              <Points stage={stage} value={reference.stageScore.mean} />
            </span>
            <b>
              差值{' '}
              {stage.mode === 'king' && stage.hard ? (
                stat(100 * data.scoreDelta.mean) + ' 个百分点'
              ) : (
                <Points stage={stage} value={data.scoreDelta.mean} />
              )}
            </b>
          </div>
          {stage.peak && report.combat?.zeroClears != null && reference.combat?.zeroClears != null && (
            <div>
              <span>
                0T 通关率 · 当前 {stat((100 * report.combat.zeroClears) / report.n)}% 对基准{' '}
                {stat((100 * reference.combat.zeroClears) / reference.n)}%
              </span>
              <b>
                差值{' '}
                {stat(
                  100 *
                    (report.combat.zeroClears / report.n - reference.combat.zeroClears / reference.n),
                )}{' '}
                个百分点
              </b>
            </div>
          )}
        </div>
      )}
      {delta300 && reference.damage300 && report.damage300 && (
        <div className="damage300-comparison">
          <h3>前 300 行动值平均总伤</h3>
          <div className="damage300-values">
            <div>
              <small>基准</small>
              <b>{fmt(reference.damage300.mean)}</b>
            </div>
            <div>
              <small>当前</small>
              <b>{fmt(report.damage300.mean)}</b>
            </div>
            <div>
              <small>同种子平均差</small>
              <b className={delta300.mean >= 0 ? 'good' : 'loss'}>
                {delta300.mean > 0 ? '+' : ''}
                {fmt(delta300.mean)}
                {reference.damage300.mean > 0
                  ? '（' + fmt((100 * delta300.mean) / reference.damage300.mean, 2) + '%）'
                  : ''}
              </b>
            </div>
          </div>
          {delta300.ci != null && (
            <p className="hint">
              差值 95% 置信区间　{fmt(delta300.mean - delta300.ci)} 至{' '}
              {fmt(delta300.mean + delta300.ci)}
            </p>
          )}
        </div>
      )}
      {report.combat && reference.combat && (
        <div className="tip" style={{ marginTop: 12 }}>
          全员存活　{stat(reference.combat.aliveRate * 100)}% → {stat(report.combat.aliveRate * 100)}%
        </div>
      )}
      {paired && report.combat?.outcome && reference.combat?.outcome && (
        <div className="pair-report">
          <div>
            <small>仅当前击杀</small>
            <b>{fmt(paired.nowOnly)} 场</b>
          </div>
          <div>
            <small>仅基准击杀</small>
            <b>{fmt(paired.baseOnly)} 场</b>
          </div>
          <div>
            <small>双方均击杀</small>
            <b>{fmt(paired.both)} 场</b>
          </div>
          <div>
            <small>双方均未击杀</small>
            <b>{fmt(paired.neither)} 场</b>
          </div>
          {paired.saved && (
            <p className="hint">
              双方都击杀的同号样本中，当前方案
              {Math.abs(paired.saved.mean) < 0.005
                ? '平均耗时相同'
                : (paired.saved.mean > 0 ? '平均提前 ' : '平均推迟 ') +
                  fmt(Math.abs(paired.saved.mean), 3) +
                  ' 行动值'}
              。
            </p>
          )}
        </div>
      )}
      <p className="hint">
        伤害差值 95% 置信区间　
        {delta.ci === null
          ? '单次无区间'
          : fmt(delta.mean - delta.ci) + ' 至 ' + fmt(delta.mean + delta.ci) + '。仅反映抽样波动。'}
      </p>
    </section>
  )
}
const emptySubscribe = () => () => {}
const emptyPosition = () => undefined
function Details({
  data,
  cfg,
  trace,
  index,
  cursor,
  jump,
  initialLog,
}: {
  cfg: Config
  data?: Analysis
  trace?: Trace
  index: number
  cursor?: Cursor
  jump: () => void
  initialLog: boolean
}) {
  const [log, set] = useState(initialLog)
  const wrap = useRef<HTMLDivElement>(null)
  const pos = useSyncExternalStore(
    log && cursor ? cursor.subscribe : emptySubscribe,
    cursor?.read ?? emptyPosition,
  )?.pos
  useLayoutEffect(() => {
    const box = wrap.current,
      row = box?.querySelector<HTMLElement>('[aria-current]')
    if (row && box) box.scrollTop = row.offsetTop - (box.clientHeight - row.offsetHeight) / 2
  }, [log, pos, trace])
  const r = data?.report,
    p = r?.policy,
    team = cfg.team
  const exportCsv = (trace: Trace) =>
    download(
      '推演日志-' + (index + 1) + '.csv',
      '\uFEFF' +
        observationHeader(!!cfg.encounter) +
        '\n' +
        trace.events
          .map((e) =>
            [
              e.name,
              e.action,
              e.av,
              e.damage,
              e.sp,
              e.energy,
              e.target,
              ...(e.frame
                ? [
                    e.frame.enemyHP,
                    e.frame.toughness,
                    e.frame.incoming,
                    e.frame.healing,
                    e.frame.breakDamage,
                  ]
                : []),
            ].join(','),
          )
          .join('\n'),
    )
  return (
    <section className="card breakdown">
      <div className="row between wrap">
        {!data ? (
          <button className="link" onClick={jump}>
            返回回放
          </button>
        ) : (
          <div className="underTabs">
            <button className={!log ? 'active' : ''} onClick={() => set(false)}>
              伤害构成
            </button>
            <button className={log ? 'active' : ''} onClick={() => set(true)}>
              事件日志
            </button>
          </div>
        )}
        {trace && (
          <button className="link" onClick={() => exportCsv(trace)}>
            <Download size={15} />
            导出所选轨迹
          </button>
        )}
      </div>
      {log && !trace ? (
        <p className="hint">请先生成所选场次的回放，再查看或导出事件日志。</p>
      ) : log && trace ? (
        <div className="scroll tableWrap rp-table" ref={wrap}>
          <table>
            <thead>
              <tr>
                {[
                  '事件',
                  '行动值',
                  '角色',
                  '动作',
                  '目标',
                  cfg.encounter ? '有效伤害' : '直伤合计',
                  '其中附伤',
                  '暴击段',
                  '战技点',
                  '能量',
                  '决策依据',
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trace.events.map((e, i) => (
                <tr key={i} aria-current={pos === i ? 'step' : undefined}>
                  <td>
                    <button
                      aria-label={'回放第 ' + (i + 1) + ' 条事件'}
                      onClick={() => {
                        cursor?.move(i)
                        jump()
                      }}
                    >
                      <Play size={13} />#{i + 1}
                    </button>
                  </td>
                  <td>{fmt(e.av, 3)}</td>
                  <td style={{ color: colors[e.slot] }}>{e.name}</td>
                  <td>{e.action}</td>
                  <td>{e.target}</td>
                  <td>{fmt(e.damage)}</td>
                  <td>
                    {e.extra || e.additions?.length
                      ? fmt(e.extra + (e.additions?.reduce((v, x) => v + x.damage, 0) ?? 0))
                      : '—'}
                  </td>
                  <td>{e.hits ? e.crits + '/' + e.hits : '—'}</td>
                  <td>{e.sp}</td>
                  <td>{stat(e.energy)}</td>
                  <td>{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        r &&
        p && (
          <>
            <div className="contribution">
              {r.by.map((u, i) => (
                <div className="row" key={i}>
                  <span className="who">
                    <Avatar id={team[i].id} size={23} /> {character(team[i].id).name}
                  </span>
                  <div className="barLine">
                    <i
                      style={{
                        background: colors[Math.min(4, i)],
                        width: (100 * u.damage) / (r.mean || 1) + '%',
                      }}
                    />
                  </div>
                  <b>{fmt(u.damage)}</b>
                  <small>
                    {fmt(u.turns, 2)} 动 · {fmt(u.ults, 2)} 大
                  </small>
                </div>
              ))}
            </div>
            <div className="tip">
              <Info size={15} />{' '}
              {cfg.strategy === 'smart'
                ? cfg.encounter
                  ? '在独立训练样本上比较 ' +
                    p.count +
                    ' 组候选，优先击杀，其次保全队员，再看伤害与击杀时间。' +
                    (p.autoBase ? '本次沿用拟合自动。' : '')
                  : p.autoBase
                    ? '比较 ' + p.count + ' 组候选后沿用拟合自动，它在训练样本中的平均总直伤最高。'
                    : '按窗口总直伤比较 ' +
                      p.count +
                      ' 组策略，预留 ' +
                      p.reserve +
                      ' 点，' +
                      (p.secondary ? '允许副攻消耗余点' : '优先给主输出留点') +
                      '。'
                : '自动模式使用社区观察和规则拟合，尚未用实战校准。'}
              主输出为{character(team[p.carry].id).name}。
              {team[p.carry].id === '1213' &&
                (p.bankForThree
                  ? '饮月在不能三阶强化时普攻留点。'
                  : '饮月优先使用可支付的最高阶普攻。')}
              {team[p.carry].id === '1201' &&
                (p.holdForDraw ? '青雀倾向于摸牌后再开大。' : '青雀能量充足时优先开大。')}
            </div>
          </>
        )
      )}
    </section>
  )
}
// 已核对的单场只需要这条轨迹。播放、轴与日志共用游标，不触发二次计算。
export function SeasonReplay({ cfg, trace, index }: { cfg: Config; trace: Trace; index: number }) {
  const [log, setLog] = useState(false)
  const cursor = useMemo(() => createCursor(trace.events), [trace])
  return log ? (
    <Details
      cfg={cfg}
      trace={trace}
      index={index}
      cursor={cursor}
      jump={() => setLog(false)}
      initialLog
    />
  ) : (
    <Trajectory
      cfg={cfg}
      trace={trace}
      index={index}
      cursor={cursor}
      showLog={() => setLog(true)}
      highlightTactics
    />
  )
}
export function Results(props: Context & { compact?: boolean; best?: number }) {
  const [tab, choose] = useState(props.compact && props.data.report.n === 1 ? 1 : 0)
  const r = props.data.report
  const choice = useReplayChoice(props.cfg, r)
  const { trace, index } = choice
  const picker = <ReplayPicker state={choice} />
  const positions = useMemo(() => new Map<number, Cursor>(), [r])
  const cursor = useMemo(() => {
    if (!trace) return
    if (!positions.has(index)) positions.set(index, createCursor(trace.events))
    return positions.get(index)
  }, [positions, index, trace])
  const [openLog, selectLog] = useState(false)
  const navigate = (to: number) => {
    choose(to)
    requestAnimationFrame(() =>
      document
        .querySelector(to === 1 ? '.timeline.rp' : '.rp-table')
        ?.scrollIntoView({ block: 'start' }),
    )
  }
  const timeline = trace && (
    <Trajectory
      key={index}
      cfg={props.cfg}
      trace={trace}
      index={index}
      cursor={cursor}
      inlineDetails={!props.compact}
      showLog={
        props.compact
          ? () => {
              selectLog(true)
              navigate(2)
            }
          : undefined
      }
    />
  )
  const details = (
    <Details
      {...props}
      trace={trace}
      index={index}
      cursor={cursor}
      initialLog={openLog}
      jump={() => {
        if (props.compact) navigate(1)
        else document.querySelector('.timeline')?.scrollIntoView({ block: 'start' })
      }}
    />
  )
  if (props.compact)
    return (
      <div className="stack">
        <div className="report-tabs" role="group" aria-label="报告内容">
          {['总览', '行动回放', '伤害与日志', ...(props.cfg.encounter ? ['战场结算'] : [])].map(
            (k, j) => (
              <button
                aria-pressed={tab === j}
                key={k}
                onClick={() => {
                  selectLog(false)
                  choose(j)
                }}
              >
                {k}
              </button>
            ),
          )}
        </div>
        {props.best != null && tab === 0 && (
          <button
            className="secondary ch-replay"
            onClick={() => {
              choice.openSample(props.best!)
              choose(1)
            }}
          >
            <Play size={15} />
            回放最佳场 · 第 {props.best + 1} 场
          </button>
        )}
        {tab === 0 && (
          <>
            <Count
              {...props}
              play={(index) => {
                choice.openSample(index)
                choose(1)
              }}
            />
            <KingReport id={props.cfg.encounter?.challenge} data={props.data} />
            <ComparePanel {...props} />
            <section className="card dmg-card">
              <h2>
                队伍贡献
                <Hint title="队伍贡献">
                  <p>
                    按队员实际造成的平均伤害统计。战场事件和关卡伤害可能没有角色归属，成员占比之和可能小于
                    100%。
                  </p>
                </Hint>
              </h2>
              {props.cfg.team.map((m, i) => {
                const rate = r.mean > 0 ? (100 * r.by[i].damage) / r.mean : 0
                return (
                  <div key={m.id} className="dmg-row">
                    <Avatar id={m.id} size={42} />
                    <div>
                      <div className="row between">
                        <b>{character(m.id).name}</b>
                        <span>
                          {fmt(r.by[i].damage)} · {stat(rate)}%
                        </span>
                      </div>
                      <div className="dmg-track">
                        <i style={{ width: Math.min(rate, 100) + '%', background: colors[i] }} />
                      </div>
                    </div>
                  </div>
                )
              })}
            </section>
          </>
        )}
        {tab === 1 && timeline}
        {(tab === 1 || tab === 2) && picker}
        {tab === 2 && details}
        {tab === 3 && <EncounterReport cfg={props.cfg} data={props.data} />}
      </div>
    )
  return (
    <div className="stack">
      <Count {...props} />
      <KingReport id={props.cfg.encounter?.challenge} data={props.data} />
      <ComparePanel {...props} />
      <EncounterReport cfg={props.cfg} data={props.data} />
      {picker}
      {timeline}
      {details}
    </div>
  )
}
