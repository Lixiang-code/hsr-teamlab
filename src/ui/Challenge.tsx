import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronRight,
  Cpu,
  LoaderCircle,
  RotateCcw,
  SlidersHorizontal,
  SquarePen,
  Swords,
  Trophy,
  Shirt,
  ChevronLeft,
} from 'lucide-react'
import {
  challengeSeconds,
  type ChallengeResult,
  type ChallengeProgress,
} from '../engine/challengeSearch'
import { type Config, character, querySchema, resolve } from '../engine/model'
import type { BrowserAnalysis } from '../engine/analysis'
import { startingSkills } from '../engine/teamBench'
import { pointLimit } from '../engine/capacity'
import { coneConflicts } from '../engine/coneAllocation'
import type { OutfitStats } from '../engine/outfitStudy'
import { statNames } from '../engine/relicTypes'
import { roleFor } from '../engine/relicPlans'
import { itemName } from '../engine/gearChoices'
import { useManualTask, type BattleProgress } from './manual'
import { runLocal } from './clientBattle'
import { Avatar, Hint } from './Symbols'
import { BudgetSelect, useBudget } from './Budget'
import { OperationStatus } from './OperationStatus'
import { OutfitStudy } from './OutfitStudy'
import { activeStage } from './Stages'
import { CalculationSwitch, ErrorSelect } from './Estimate'
import { TacticGuide } from './BoardTactic'
import { WarehouseGuide } from './BoardWarehouse'
import { withoutWarehouse } from './warehouseDisplay'
import { TeamFaces } from './HeroIndex'
import { fmt, stat, Modal } from './common'
import type { PartyActions } from './Party'
import { ChallengePicker, challengeLabel } from './ChallengePicker'
import { GearPreview } from './GearPanel'
import { LimitChallenge } from './LimitChallenge'
import './challenge.css'

export type ChallengeRun = {
  config: Config
  analysis: BrowserAnalysis
  ms: number
  batch?: ChallengeResult
}
const key = 'hsr:challenge-seconds:1'
function preferred() {
  try {
    const n = Number(localStorage.getItem(key))
    if (challengeSeconds.includes(n)) return n
  } catch {}
  return 8
}

function mark(s: OutfitStats) {
  if (s.rule === 'damage') return fmt(s.damage300) + ' 均伤'
  if (s.rule === 'points') return fmt(s.best.score ?? 0) + ' 分'
  if (s.best.clear == null) return '未通关'
  return (
    (s.best.spentCycles != null ? s.best.spentCycles + 'T · ' : '') + stat(s.best.clear) + ' 行动值'
  )
}
const rate = (s: OutfitStats) => stat(100 * s.win) + '%'
const phases = ['原配测试', '配装与排轴', '手法搜索', '复测']
function Running({
  seconds,
  started,
  info,
  finish,
  cancel,
  settling,
}: {
  seconds: number
  started: number
  info?: ChallengeProgress
  finish: () => void
  cancel: () => void
  settling: boolean
}) {
  const [now, tick] = useState(() => performance.now())
  useEffect(() => {
    const id = setInterval(() => tick(performance.now()), 150)
    return () => clearInterval(id)
  }, [])
  const spent = Math.min(seconds, Math.max(0, now - started) / 1000)
  const phase = info?.phase ?? phases[0]
  return (
    <div className="ch-running">
      <div className="ch-split">
        <h2 role="status">
          <LoaderCircle size={17} className="spin" />
          {settling || spent === seconds ? '正在汇总' : phase}
        </h2>
        <span>
          {spent.toFixed(1)} / {seconds} 秒 · {Math.floor((spent / seconds) * 100)}%
        </span>
      </div>
      <progress aria-label="推演预算已用" max={seconds} value={spent} />
      <div className="ch-steps">
        {phases.map((t) => (
          <span key={t} aria-current={phase === t ? 'step' : undefined}>
            {t}
          </span>
        ))}
      </div>
      <div className="ch-now">
        <span>{phase === '复测' ? '复测领先' : '试跑领先'}</span>
        <b>{info?.best ? mark(info.best) : '—'}</b>
        <small>
          已测 {info?.plans ?? 0} 套 · {fmt(info?.trials ?? 0)} 场
        </small>
      </div>
      <div className="ch-split">
        <button className="link" onClick={cancel}>
          取消计算
        </button>
        <button className="secondary" onClick={finish} disabled={settling}>
          提前结算
        </button>
      </div>
    </div>
  )
}

function changes(cfg: Config, result: ChallengeResult) {
  const updates: { id: string; label: string; message: string }[] = []
  for (const [i, m] of result.config.team.entries()) {
    const before = cfg.team[i],
      items: string[] = []
    const delta = resolve(m).spd - resolve(before).spd
    if (Math.abs(delta) > 0.001)
      items.push('速度 ' + stat(resolve(before).spd) + ' → ' + stat(resolve(m).spd))
    if (m.relicRole !== before.relicRole) items.push(roleFor(m.id, m.relicRole).title)
    m.relicFit?.mains.forEach((k, j) => {
      const old = before.relicFit?.mains[j]
      if (old && k !== old)
        items.push(['躯干', '鞋', '球', '绳'][j] + ' ' + statNames[old] + ' → ' + statNames[k])
    })
    for (const k of ['set1', 'set2', 'planar'] as const)
      if (m[k] !== before[k] && m[k] && (k !== 'set2' || m[k] !== m.set1)) items.push(itemName(m[k]))
    if (items.length)
      updates.push({ id: m.id, label: character(m.id).name, message: items.join(' · ') })
  }
  return updates
}

export function ChallengeSummary({
  cfg,
  batch,
  apply,
}: {
  cfg: Config
  batch: ChallengeResult
  apply?: () => void
}) {
  const { config, original, winner, analysis, improved } = batch
  const [view, select] = useState<number>()
  const edits = changes(cfg, batch)
  const policy = analysis.report.policy
  const diff = winner.rule === 'points' ? (winner.best.score ?? 0) - (original.best.score ?? 0) : null
  return (
    <>
      <div className="ch-scores">
        <div>
          <small>原配 · 自动战斗</small>
          <b>{mark(original)}</b>
          {cfg.encounter && <small>通关 {rate(original)}</small>}
        </div>
        <ArrowRight size={20} />
        <div>
          <small>
            {improved ? '推荐方案' : '保留原配'} · 第 {winner.sample + 1} 场最佳
          </small>
          <b>
            {mark(winner)}
            {diff != null && diff > 0 && <em>+{fmt(diff)}</em>}
          </b>
          {cfg.encounter && <small>通关 {rate(winner)}</small>}
        </div>
      </div>
      <div className="ch-changes">
        {edits.map((e) => (
          <p key={e.id}>
            <b>{e.label}</b>
            {e.message}
          </p>
        ))}
        {config.encounter?.initiator && (
          <p>
            <b>开场</b>
            {character(config.encounter.initiator).name}开怪 · 秘技{' '}
            {config.encounter.techniques?.map((id) => character(id).name).join('、') || '全关'}
          </p>
        )}
        {config.strategy === 'smart' && (
          <p>
            <b>战技分配</b>主输出 {character(config.team[policy.carry].id).name} · 预留 {policy.reserve}{' '}
            点{policy.secondary ? ' · 副攻可用余点' : ''}
            {policy.bankForThree ? ' · 留点三阶强化' : ''}
            {policy.holdForDraw ? ' · 摸牌后开大' : ''}
            {policy.savePull ? ' · 保留拉条' : ''}
          </p>
        )}
        {config.tactic && <TacticGuide tactic={config.tactic} />}
        {!improved && <p>本次预算内没有经复测胜过原配的方案。</p>}
        <small>
          共测 {batch.plans} 套 · 含初筛 {fmt(batch.trials)} 场 ·{' '}
          {improved ? '原配和推荐各复测' : '原配统计'} {winner.n} 场
          {winner.n < 6 ? ' · 样本较少，建议延长预算' : ''}
        </small>
        <div className="row wrap">
          <button className="link" onClick={() => select(0)}>
            <Shirt size={15} />
            查看配装
          </button>
          {apply && edits.length > 0 && (
            <button className="link" onClick={apply}>
              应用推荐遗器
            </button>
          )}
        </div>
      </div>
      {view != null && (
        <Modal title="推演配装" wide className="ch-gear" close={() => select(undefined)}>
          <div className="equipment-area">
            <div className="party-tabs" role="group" aria-label="切换查看队员">
              {config.team.map((m, i) => (
                <button key={m.id} aria-pressed={view === i} onClick={() => select(i)}>
                  <Avatar id={m.id} size={30} />
                  <b>{character(m.id).name}</b>
                </button>
              ))}
            </div>
            <GearPreview member={config.team[view]} label="推演配装" />
          </div>
        </Modal>
      )}
    </>
  )
}
type RunActions = {
  single: boolean
  selectBudget: (v: boolean) => void
  precision: number
  set: (n: number) => void
  run: () => void
  busy: boolean
  progress: BattleProgress | null
  cancel: () => void
}
// 任务随本次应用会话保留。导航只断开视图，配置更新和显式取消才终止计算。
export function useChallengeSession(
  cfg: Config,
  visible: boolean,
  complete: (c: ChallengeRun, open: boolean) => void,
) {
  const onScreen = useRef(visible)
  onScreen.current = visible
  const job = useManualTask()
  const [seconds, choose] = useState(preferred)
  const [show, display] = useState(false)
  const [settling, freeze] = useState(false)
  const [running, setRunning] = useState(false)
  const timer = useRef(0),
    stop = useRef<AbortController | null>(null)
  useEffect(() => {
    job.cancel()
    display(false)
    setRunning(false)
  }, [cfg])
  function launch(multi: boolean) {
    if (job.busy) return
    const query = querySchema.safeParse({
      config: multi ? cfg : { ...cfg, strategy: 'auto', tactic: undefined, samples: 1 },
    })
    if (!query.success) {
      job.fail(coneConflicts(cfg.team).join('。') || '请检查队伍和战斗参数。')
      return
    }
    display(false)
    setRunning(multi)
    if (!multi) {
      void job.start(
        (signal, report) =>
          runLocal<BrowserAnalysis>(query.data, 0, signal, report, { budget: { samples: 1 } }),
        (analysis, ms) => complete({ config: query.data.config, analysis, ms }, onScreen.current),
      )
      return
    }
    freeze(false)
    const end = (stop.current = new AbortController())
    timer.current = performance.now()
    void job.start(
      (signal, report) =>
        runLocal<ChallengeResult>(query.data, 0, signal, report, {
          budget: { seconds },
          challengeSeconds: seconds,
          settle: end.signal,
        }),
      (result, ms) => {
        complete({ batch: result, analysis: result.analysis, config: result.config, ms }, false)
        display(true)
      },
    )
  }
  return { job, seconds, choose, show, display, settling, freeze, running, timer, stop, launch }
}

export function Challenge({
  a,
  control,
  latest,
  session,
  openReport,
}: {
  a: PartyActions
  control: RunActions
  latest?: ChallengeRun
  session: ReturnType<typeof useChallengeSession>
  openReport: () => void
}) {
  const { cfg, go, open, replaceConfig } = a
  const { precision, set, single, selectBudget } = control
  const budget = useBudget(single && !precision)
  const { job, seconds, choose, show, display, settling, freeze, running, timer, stop, launch } =
    session
  const env = activeStage(cfg),
    skills = cfg.encounter?.techniques ?? []
  const busy = control.busy || job.busy
  const batch = show && latest?.batch
  const expanded = !!batch || (running && job.busy)
  return (
    <div className="battle-area challenge-page">
      <div className="party-heading">
        <h1>选择挑战</h1>
        <button className="return-team" onClick={() => go(8)}>
          <TeamFaces ids={cfg.team.map((m) => m.id)} size={31} /> 编辑队伍
          <ChevronRight size={14} />
        </button>
      </div>
      {job.error && (
        <div className="warning" role="alert">
          {job.error}
        </div>
      )}
      {expanded ? (
        <section className="battle-card ch-panel">
          <div className="ch-split ch-brief">
            <b>{challengeLabel(a)}</b>
            {!job.busy && (
              <button className="link" onClick={() => display(false)}>
                <ChevronLeft size={15} />
                返回选关
              </button>
            )}
          </div>
          {job.busy ? (
            <Running
              started={timer.current}
              seconds={seconds}
              info={job.progress?.challenge}
              cancel={job.cancel}
              finish={() => {
                freeze(true)
                stop.current?.abort()
              }}
              settling={settling}
            />
          ) : (
            batch &&
            latest && (
              <>
                <div className="ch-split">
                  <h2>
                    <Trophy size={17} />
                    {batch.stopped ? '提前结算' : '推演完成'}
                  </h2>
                  <small>本机计算 · {stat(latest.ms / 1000)} 秒</small>
                </div>
                <ChallengeSummary
                  cfg={cfg}
                  batch={batch}
                  apply={() => a.autoEquip({ ...cfg, team: batch.config.team })}
                />
                <div className="ch-split">
                  <button className="link" onClick={() => launch(true)}>
                    <RotateCcw size={15} />
                    重新推演 · {seconds} 秒
                  </button>
                  <button className="primary" onClick={openReport}>
                    查看战报
                    <ArrowRight size={16} />
                  </button>
                </div>
              </>
            )
          )}
        </section>
      ) : (
        <>
          <div className="battle-layout">
            <section className="battle-card ch-pick">
              <ChallengePicker a={a} />
              <div className="ch-split ch-setup">
                {cfg.encounter && (
                  <div className="tactic-bar">
                    <button className="link" onClick={() => open('settings')}>
                      战前秘技
                      {cfg.encounter.initiator
                        ? ' · ' + character(cfg.encounter.initiator).name + '开怪'
                        : ''}
                    </button>
                    <div>
                      {cfg.team.map((m) => (
                        <span
                          key={m.id}
                          title={
                            character(m.id).name +
                            (skills.includes(m.id) ? ' · 秘技已启用' : ' · 秘技未启用')
                          }
                          role="img"
                          aria-label={
                            character(m.id).name + (skills.includes(m.id) ? '秘技已启用' : '秘技未启用')
                          }
                          className={skills.includes(m.id) ? '' : 'rest'}
                        >
                          <Avatar id={m.id} size={28} />
                        </span>
                      ))}
                    </div>
                    <button
                      className="link"
                      onClick={() =>
                        replaceConfig({
                          ...cfg,
                          encounter: {
                            ...cfg.encounter!,
                            initiator: undefined,
                            techniques: skills.length ? [] : startingSkills(cfg.team.map((m) => m.id)),
                          },
                        })
                      }
                    >
                      {skills.length ? '全部关闭' : '推荐开启'}
                    </button>
                  </div>
                )}
                <button className="link" onClick={() => open('settings')}>
                  <SquarePen size={14} />
                  战技点 {cfg.sp} / {pointLimit(cfg.team)} · 种子 {cfg.seed}
                </button>
              </div>
              <WarehouseGuide
                choice={cfg.warehouse}
                fielded={cfg.team.some((m) => m.id === '1511')}
                remove={() => replaceConfig(withoutWarehouse(cfg))}
              />
              {cfg.tactic && (
                <TacticGuide
                  tactic={cfg.tactic}
                  remove={() => replaceConfig({ ...cfg, tactic: undefined })}
                >
                  <small>
                    仅对当前队伍、站位、关卡和增益生效。立即挑战使用自动战斗，批量推演会比较这套手法。
                  </small>
                </TacticGuide>
              )}
            </section>
            <section className="battle-card ch-launch">
              <div className="ch-action">
                <div>
                  <b>用当前配装打 1 场</b>
                  <small>自动战斗 · 直接查看本场回放</small>
                </div>
                <div className="battle-start">
                  <button className="primary" disabled={busy} onClick={() => launch(false)}>
                    <Swords size={17} />
                    {job.busy ? '挑战中…' : '立即挑战'}
                  </button>
                </div>
              </div>
              <div className="ch-action">
                <div>
                  <b>
                    寻找更好的打法{' '}
                    <Hint title="批量推演">
                      <p>
                        保持角色、星魂、光锥和遗器档位，按关卡目标比较配装、行动顺序、选敌和开大时机。保留手动设置的属性。时间越充足，能尝试的方案越多，不保证全局最优。
                      </p>
                      <p>
                        先试跑筛选，再用独立的相同样本编号复测。计分关看最高分，混沌优先少用轮次，评分靶看前
                        300 行动值均伤。可提前结算。站内切页继续计算，刷新或关页会结束本次挑战。
                      </p>
                    </Hint>
                  </b>
                  <small>本机优化配速、遗器主属性与手法 · 保留原队伍</small>
                </div>
                <div className="ch-batch">
                  <button disabled={busy} onClick={() => launch(true)}>
                    <Cpu size={17} />
                    批量推演
                  </button>
                  <select
                    value={seconds}
                    disabled={busy}
                    aria-label="批量推演时间"
                    onChange={(e) => {
                      const n = Number(e.target.value)
                      choose(n)
                      try {
                        localStorage.setItem(key, String(n))
                      } catch {}
                    }}
                  >
                    {challengeSeconds.map((n) => (
                      <option key={n} value={n}>
                        {n} 秒
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <LimitChallenge cfg={cfg} busy={busy} />
              {latest?.batch && (
                <button className="link" onClick={() => display(true)}>
                  查看上次推演结果
                  <ChevronRight size={14} />
                </button>
              )}
            </section>
            <details
              className="ch-advanced"
              key={a.baseline ?? 'normal'}
              open={a.baseline ? true : undefined}
            >
              <summary>更多设置 · 原配复测{a.baseline ? ' · 对照 ' + a.baseline : ''}</summary>
              <div className="ch-tools">
                <div className="row between wrap">
                  <button className="link" onClick={() => open('settings')}>
                    <SlidersHorizontal size={15} />
                    敌人、秘技与起始资源
                  </button>
                  {env?.peak ? (
                    <button className="link" onClick={a.toKnights}>
                      三骑士分队 <ChevronRight size={14} />
                    </button>
                  ) : (
                    <button className="link" onClick={() => go(4)}>
                      多队混沌回忆 <ChevronRight size={14} />
                    </button>
                  )}
                </div>
                <OutfitStudy cfg={cfg} disabled={busy} apply={a.autoEquip} />
                {a.baseline && (
                  <div className="ch-split">
                    <b>对照 · {a.baseline}</b>
                    <button className="link" onClick={a.compare}>
                      取消对照
                    </button>
                  </div>
                )}
                <small>
                  按已载入的配置和操作复测，不搜索新配装。{a.baseline ? '基准对照只在此处生效。' : ''}
                </small>
                <CalculationSwitch precision={precision} set={set} />
                <div className="battle-options">
                  <BudgetSelect
                    kind={precision ? 'estimate' : 'battle'}
                    single={precision ? undefined : single}
                    onChange={selectBudget}
                  />
                  {!!precision && <ErrorSelect precision={precision} set={set} />}
                  <label>
                    轮数
                    <select
                      disabled={!!env}
                      value={cfg.cycles}
                      onChange={(e) => replaceConfig({ ...cfg, cycles: +e.target.value })}
                    >
                      {env ? (
                        <option value={cfg.cycles}>{env.limit} 行动值</option>
                      ) : (
                        Array.from({ length: Math.max(cfg.cycles, 10) }, (_, i) => (
                          <option key={i} value={i + 1}>
                            {i + 1} 轮
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                </div>
                {control.busy ? (
                  <div className="ch-split">
                    <OperationStatus budget={budget} active progress={control.progress} />
                    <button className="link" onClick={control.cancel}>
                      取消计算
                    </button>
                  </div>
                ) : (
                  <button className="secondary ch-original" disabled={busy} onClick={control.run}>
                    {a.baseline ? '开始对照' : precision ? '快速预估' : '复测原配'}
                  </button>
                )}
              </div>
            </details>
          </div>
        </>
      )}
    </div>
  )
}
