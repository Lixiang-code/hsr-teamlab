import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, ChevronRight, Pin, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react'
import { character, version } from '../engine/model'
import type { SeasonTarget } from '../engine/seasonTargets'
import {
  cachedSeason,
  loadSeason,
  type SeasonSnapshot,
  type SeasonTrial,
} from '../engine/seasonRanking'
import { getRevision } from '../engine/liveBoard'
import { prepareBoards, watchSeasonNodes } from './LiveBoard'
import {
  planRules,
  recommendSeason,
  summarizePlan,
  type SeasonPlan,
  type PlanEntry,
  type PlanBias,
} from '../engine/seasonPlans'
import legacy from '../engine/legacyTrials.json'
import { boardTiers } from '../engine/teamBench'
import { getStage } from '../engine/stages'
import { presetParty } from './RankGear'
import { OrderTag } from './BoardOrder'
import { TacticTag } from './BoardTactic'
import { Avatar, Hint } from './Symbols'
import { MemberMark, BudgetRules, BudgetTag } from './TeamBudget'
import { fmt, stat } from './common'
import { BudgetSelect, useBudget } from './Budget'
import { useStudyWorker } from './useStudyWorker'
import './season-plans.css'

type Props = {
  nodes: SeasonTarget[]
  target: SeasonTarget
  revision: string
  tier: number
  bias: PlanBias
  pair: boolean
  free: boolean
  locks: Record<string, string>[]
  change: (patch: { target?: SeasonTarget; pair?: boolean; free?: boolean; tier?: number }) => void
  preview: (p: PlanEntry, g: number) => void
  use: (p: PlanEntry[], g: number) => void
}
const gradeNames = ['低配', '高配', '顶配', '中配']
const oldRecords =
  legacy.version === version ? (legacy.records as unknown as Record<string, SeasonTrial[]>) : {}
const title = (t: SeasonTarget) =>
  t.label === '节点一' ? '上半 · 节点一' : t.label === '节点二' ? '下半 · 节点二' : t.label
const goalName = (nodes: SeasonTarget[]) =>
  nodes[0].mode !== 'king'
    ? '三星'
    : nodes.length > 1
      ? '九星'
      : nodes[0].maxScore === 1
        ? '通关'
        : '三星'
type Observed = NonNullable<SeasonPlan['summary']>
function total(nodes: SeasonTarget[], s: Observed) {
  const { mode } = nodes[0],
    { best: b } = s
  if (mode === 'pf')
    return fmt(b.score) + ' 分 · ' + (b.cleared === nodes.length ? stat(b.av) + ' 行动值' : '未清场')
  if (mode === 'as') return fmt(b.score) + ' 分'
  if (!b.won) return '未通关'
  const label = mode === 'moc' ? b.turns + 'T' : nodes[0].maxScore === 1 ? '' : b.score + ' 星'
  return (
    <>
      {label && label + ' · '}
      <span>{stat(b.av)} 行动值</span>
    </>
  )
}
function part(p: PlanEntry, trial?: SeasonTrial) {
  const { row: r, target: t } = p
  const [points, turn, av] = trial ?? [r.score, r.bestTurn, r.bestAV]
  if (t.mode === 'pf')
    return fmt(points ?? 0) + ' 分 · ' + (av == null ? '未清场' : stat(av) + ' 行动值')
  if (t.mode === 'as') return fmt(points ?? 0) + ' 分'
  if (av === null) return '未通关'
  return (
    (t.mode === 'moc' ? turn + 'T · ' : t.maxScore === 3 ? points + ' 星 · ' : '') +
    stat(av) +
    ' 行动值'
  )
}
function Totals({ nodes, s }: { nodes: SeasonTarget[]; s: SeasonPlan['summary'] }) {
  if (!s)
    return (
      <>
        <b>待复核</b>
        <small>只有单关成绩</small>
      </>
    )
  const goal = goalName(nodes)
  return (
    <>
      <b className={!s.wins ? 'sp-missed' : ''}>{total(nodes, s)}</b>
      <small>
        {s.wins ? '通关 ' + s.wins + '/' + s.count : s.count + ' 组均未通过'}
        {s.zero > 0 && ' · 0T ' + s.zero + '/' + s.count}
        {s.wins > 0 && goal !== '通关' && ' · ' + goal + ' ' + s.hits + '/' + s.count}
      </small>
    </>
  )
}

// 一条进度只表示该节点的全部档位，不能用队伍覆盖率或默认样本量代替。
export function NodeProgress({ snapshot, label }: { snapshot?: SeasonSnapshot; label?: string }) {
  const replay = snapshot?.replay
  if (!replay || replay.total <= 0) return null
  const done = replay.complete
  const percent = Math.min(99, Math.floor((100 * replay.done) / replay.total))
  const value = done ? '已复算' : '复算 ' + (percent === 0 && replay.done > 0 ? '<1' : percent) + '%'
  return (
    <span
      className="sb-replay"
      data-node={snapshot?.id}
      data-progress={done ? 100 : percent}
      data-complete={done || undefined}
      title={'本节点全档进度 ' + fmt(replay.done) + ' / ' + fmt(replay.total)}
    >
      {label && label + ' · '}战甲修正 · {value}
    </span>
  )
}

function PlanActions({
  plan,
  tier,
  use,
  hold,
}: {
  plan: SeasonPlan
  tier: number
  use: Props['use']
  hold: (fixed: boolean) => void
}) {
  const { seasonReview: review, clear, submit, progress, busy, error, stop } = useStudyWorker()
  const budget = useBudget()
  const nodes = plan.picks.map((p) => p.target)
  const observed = useMemo(
    () =>
      review &&
      summarizePlan(
        plan.picks.map((p) => p.target),
        review.trials,
        review.start,
      ),
    [plan, review],
  )
  useEffect(() => {
    hold(!!review || busy)
    return () => hold(false)
  }, [busy, review, hold])
  const run = () =>
    submit(
      {
        seasonReview: plan.picks.map(({ line, row, target }) =>
          presetParty(
            { ...line, roles: row.roles },
            tier,
            target.id,
            row.choice,
            row.tactic,
            row.warehouse,
          ),
        ),
      },
      budget,
    )
  return (
    <div className="sp-actions">
      <div className="sp-action-bar">
        <div className="sp-active">
          <b>
            {gradeNames[tier]} ·{' '}
            {plan.picks.length === 1 ? nodes[0].label : '已选 ' + plan.picks.length + ' 队'}
          </b>
          {busy && <small>{progress}</small>}
        </div>
        <BudgetSelect kind="season" unit="组" onChange={clear} />
        <button type="button" className="secondary" onClick={busy ? stop : run}>
          <RefreshCw size={15} />
          {busy ? '停止复核' : review ? '重新复核' : '复核本档'}
        </button>
        <button type="button" className="primary" onClick={() => use(plan.picks, tier)}>
          {nodes.length === 1 ? '带入挑战' : '选定整套'}
          <ArrowRight size={16} />
        </button>
      </div>
      {error && (
        <p className="sp-err" role="alert">
          {error}
        </p>
      )}
      {observed && review && (
        <div className="sp-result" role="status">
          <div>
            <strong>本机复核 · {observed.count} 组</strong>
            <small>
              用时 {stat(review.elapsedMs / 1000)} 秒 · 最佳组第 {observed.best.sample + 1} 场
            </small>
          </div>
          {plan.picks.map((p, i) => (
            <div key={p.target.id}>
              <small>{p.target.label}</small>
              <b>{part(p, observed.best.parts[i])}</b>
            </div>
          ))}
          <div>
            <Totals nodes={nodes} s={observed} />
            {observed.prism > 0 && (
              <small>
                棱彩 {observed.prism}/{observed.count}
              </small>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// 快照与本批有效的锁队一起保留。每个视图只求解已请求的倾向，最多缓存两种倾向 × 两种锁队状态。
function planBatch(
  targets: SeasonTarget[],
  data: SeasonSnapshot[],
  revision: string,
  locks: Props['locks'],
) {
  const cache = new Map<string, (SeasonPlan | undefined)[]>()
  function plans(bias: PlanBias, free: boolean) {
    const key = bias + '/' + free
    let table = cache.get(key)
    if (!table) {
      table = boardTiers.map((g) =>
        recommendSeason(targets, data, g, bias, free ? {} : locks[g], oldRecords),
      )
      cache.set(key, table)
    }
    return table
  }
  return { revision, data, locks, plans }
}

function PlanTable({ targets, options }: { targets: SeasonTarget[]; options: Props }) {
  const { revision, tier, bias, locks, free, change, preview, use } = options
  const [batch, set] = useState(() => {
    const data = targets.map((t) => cachedSeason(t, revision))
    if (data.every((s): s is SeasonSnapshot => !!s)) return planBatch(targets, data, revision, locks)
  })
  const [fixed, hold] = useState(false)
  const data = batch?.data
  const update = !!batch && batch.revision !== revision
  const [failed, fail] = useState(false)
  const [retry, reload] = useState(0)
  const key = targets.map((t) => t.id).join('/')
  useEffect(() => {
    if (fixed || batch?.revision === revision) return
    let active = true
    const leave = watchSeasonNodes(targets)
    const valid = () => active && getRevision() === revision
    fail(false)
    const load = async () => {
      await prepareBoards()
      if (!valid()) return
      try {
        const d = await Promise.all(targets.map((t) => loadSeason(t, revision)))
        if (valid()) set(planBatch(targets, d, revision, locks))
      } catch {
        if (valid()) fail(true)
      }
    }
    void load()
    return () => {
      leave()
      active = false
    }
  }, [key, revision, retry, fixed, batch, locks])
  const plans = batch?.plans(bias, free)
  if (failed && !plans)
    return (
      <div className="sb-error" role="alert">
        部分关卡的成绩尚未就绪。
        <button className="link" onClick={() => reload((n) => n + 1)}>
          重试
        </button>
      </div>
    )
  if (!plans)
    return (
      <div className="sb-waiting" role="status">
        正在读取同一批次的各关成绩…
      </div>
    )
  const selected = plans[boardTiers.findIndex((g) => g === tier)]
  const rules = planRules(targets)
  const { mode } = targets[0]
  const solo = targets.length === 1
  const note =
    mode === 'moc'
      ? '三星需无减员且合计 ≤ ' + rules.full + 'T'
      : mode === 'king'
        ? solo
          ? targets[0].label + '独立选队，可复用骑士角色'
          : '三骑士各 3 星，王棋可复用角色'
        : '三星线 ' + fmt(rules.full) + ' 分' + (mode === 'as' ? ' · 需全部通关' : ' · 按合计分数')
  return (
    <>
      {update && (
        <div className="sb-error" role="status">
          {fixed
            ? '有新版成绩，复核仍使用选定时的方案。'
            : failed
              ? '新版读取失败，保留上一批推荐。'
              : '正在更新整套成绩…'}
          {(fixed || failed) && (
            <button
              type="button"
              className="link"
              onClick={() => {
                hold(false)
                reload((n) => n + 1)
              }}
            >
              {fixed ? '结束复核并更新' : '重试'}
            </button>
          )}
        </div>
      )}
      <div className={'sp-sheet sp-cols-' + targets.length}>
        <div className="sp-heading">
          <h2>
            {bias === 'rush' ? <Sparkles size={19} /> : <ShieldCheck size={20} />}
            {targets[0].season}{' '}
            <Hint title="整套推荐怎么算">
              <p>整套推荐只采用正式成绩。单关与本期发现中的乐观试算不会参与分队、增益或配装选择。</p>
              <p>冲分看最佳组，稳定通关看重复达标的表现。选中档位后可用新样本复核整套。</p>
              <p>
                同档位一起分配所有节点，包含派生队。先在单关选定想保留的阵容，可在这里补齐其他队。同一角色和单份光锥只用一次。遇到冲突时一起比较让出光锥后的实测备选。
              </p>
              <p>
                冲分优先争取通关，再看混沌总耗轮、虚构与末日合计分数、仲裁总星数和通关
                行动值。虚构只需合计达线，无需各队清场。
              </p>
              <p>
                稳定通关看各队通关次数，样本少时保守估计。虚构按平均分和最低分各占一半选择。统计行显示这套阵容的最佳组与达标次数。
              </p>
              <p>
                有完整逐场明细时，冲分按同编号逐组比较。旧版只有汇总的节点用各队单关最佳筛选。只有可对应的场次才会合计，未对齐时请复核。点队伍查看该关原始最佳记录与配装。
              </p>
              <p>
                榜单样本参与过选装，次数仅供参考。复核从第 31 场起另跑，每关相同编号。混沌各关采用榜单的
                5 轮窗口，未过仅代表本窗口内未过。
              </p>
              <BudgetRules />
            </Hint>
          </h2>
          {targets.map((t, i) => (
            <NodeProgress key={t.id} snapshot={data?.[i]} label={t.label} />
          ))}
          <span className="sp-goal">
            {!solo && <b>{targets.length * 4} 人不重复</b>}
            {note}
          </span>
        </div>
        <div className="sp-line sp-head">
          <span>档位</span>
          {targets.map((t) => (
            <span key={t.id}>{title(t)}</span>
          ))}
          <span>{solo ? '最佳成绩' : '最佳组'} · 达标次数</span>
        </div>
        {plans.map((plan, idx) => {
          const g = boardTiers[idx]
          const active = g === tier
          return (
            <div className={'sp-line sp-row' + (active ? ' is-active' : '')} key={g} data-tier={g}>
              <button
                type="button"
                className="sp-tier"
                onClick={() => change({ tier: g })}
                aria-pressed={active}
              >
                {gradeNames[g]}
                {active && <Check size={14} />}
              </button>
              {!plan ? (
                <div className="sp-no">
                  {!free && targets.some((t) => locks[g][t.id])
                    ? '已选阵容暂时无法补齐，试试取消保留。'
                    : '暂无完整且不重复的阵容。'}
                </div>
              ) : (
                <>
                  {plan.picks.map((p, i) => {
                    const { target: t, row: r, line: l } = p
                    const trial = plan.summary?.best.parts[i]
                    const skill = getStage(t.id)?.choices?.find((x) => x.key === r.choice)?.name
                    const names = l.team.map((id) => character(id).name).join(' / ')
                    return (
                      <button
                        type="button"
                        key={t.id}
                        className="sp-team"
                        data-lineup={l.id}
                        title={names + ' · ' + (skill ?? l.name)}
                        aria-label={gradeNames[g] + ' ' + t.label + ' 查看配装 ' + names}
                        onClick={() => preview(p, g)}
                      >
                        <span className="sp-node-label">
                          {t.label === '星启第三队' ? '星启' : t.label}
                        </span>
                        <span className="sp-faces">
                          {l.team.map((id, index) => (
                            <span key={id} title={character(id).name}>
                              <Avatar id={id} size={44} />
                              <MemberMark line={l} tier={g} roles={r.roles} i={index} />
                            </span>
                          ))}
                        </span>
                        <span className="sp-points">
                          {solo && <b>{l.name}</b>}
                          <span>
                            {!free && locks[g][t.id] === l.id && <Pin size={12} />}
                            {p.alternate && (solo ? '备选光锥' : '备选光锥 · ')}
                            {solo && skill && <Sparkles size={13} />}
                            {skill ?? (solo ? '' : l.name)}
                          </span>
                          {(!solo || !plan.summary) && <b>{part(p, trial)}</b>}
                        </span>
                        <span className="sp-tags">
                          <BudgetTag line={l} tier={g} roles={r.roles} compact />
                          {(r.roles.$order || r.tactic) && (
                            <span className="sp-tuning">
                              <OrderTag roles={r.roles} />
                              <TacticTag tactic={r.tactic} />
                            </span>
                          )}
                        </span>
                        {!plan.summary && (
                          <small>
                            {t.mode === 'pf' ? '单关最高' : '通关 ' + r.clear + '/' + p.samples}
                          </small>
                        )}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    className="sp-total"
                    aria-label={'选择' + gradeNames[g] + '方案'}
                    onClick={() => change({ tier: g })}
                  >
                    <Totals nodes={targets} s={plan.summary} />
                    <ChevronRight size={16} />
                  </button>
                </>
              )}
            </div>
          )
        })}
        <div className="sp-caption">
          <span>
            {selected?.summary
              ? solo
                ? '点队伍查看关卡增益和四人配装。'
                : '分项取同一组，点队伍查看单关最佳场。'
              : '单关各取最佳场，建议复核整套。'}
          </span>
          {selected && (
            <span>
              {selected.summary &&
                selected.summary.prism > 0 &&
                '棱彩 ' + selected.summary.prism + '/' + selected.summary.count + ' · '}
              {selected.summary &&
                (solo ? '本档最佳第 ' : '本档最佳组第 ') +
                  (selected.summary.best.sample + 1) +
                  ' 场 · '}
              {selected.picks.some((p) => p.row.pending)
                ? '旧成绩待更新'
                : selected.picks.some((p) => p.row.budgetPending)
                  ? '用金方案待补测'
                  : !selected.summary || selected.summary.count < 6
                    ? '样本较少，建议复核'
                    : '自动战斗拟合'}
            </span>
          )}
        </div>
      </div>
      {selected && (
        <PlanActions
          key={JSON.stringify([bias, free, batch?.locks, tier, batch?.revision, retry])}
          hold={hold}
          plan={selected}
          tier={tier}
          use={use}
        />
      )}
    </>
  )
}

export function SeasonPlans(props: Props) {
  const { target, nodes, pair, locks, free, change } = props
  const king = target.mode === 'king'
  const solo = king && getStage(target.id)?.peak?.role !== 'knight'
  const targets = solo ? [target] : nodes.slice(0, !king && pair ? 2 : 3)
  const pinned = targets.filter((t) => locks.some((p) => p[t.id]))
  const missing = pinned.some((t) => locks.some((p) => !p[t.id]))
  return (
    <section className="sp" aria-label="整套分队">
      <div className="sp-scope">
        <b>分队范围</b>
        <div className="sp-choice" role="group" aria-label="分队范围">
          {king
            ? [nodes[0], ...nodes.slice(3)].map((t, i) => (
                <button
                  type="button"
                  key={t.id}
                  aria-pressed={i === 0 ? !solo : t === target}
                  onClick={() => change({ target: t })}
                >
                  {i === 0 ? '三骑士' : t.label}
                </button>
              ))
            : [false, true].map((two) => (
                <button
                  type="button"
                  key={String(two)}
                  aria-pressed={two === pair}
                  onClick={() =>
                    change({ pair: two, target: two && target === nodes[2] ? nodes[0] : target })
                  }
                >
                  {two ? '常规双队' : '星启三队'}
                </button>
              ))}
        </div>
        {!!pinned.length && (
          <label>
            <input type="checkbox" checked={!free} onChange={() => change({ free: !free })} />
            保留已选 {pinned.length} 队{missing && ' · 无成绩的档位另选'}
          </label>
        )}
      </div>
      <PlanTable key={targets.map((t) => t.id).join('/')} targets={targets} options={props} />
    </section>
  )
}
