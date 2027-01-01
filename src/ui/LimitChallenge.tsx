import { useEffect, useLayoutEffect, useRef, useMemo, useState } from 'react'
import {
  History,
  ChartNoAxesCombined,
  Pause,
  Play,
  Target,
  Trophy,
  RotateCcw,
  ChevronRight,
} from 'lucide-react'
import {
  chances,
  repeatable,
  startLimit,
  threshold,
  verifyLimit,
  type LimitRoute,
  type LimitState,
} from '../engine/limitSearch'
import { character, resolve, type Config } from '../engine/model'
import { outfitRule } from '../engine/outfitStudy'
import { openingPlans, techniques } from '../engine/techniques'
import { statNames } from '../engine/relicTypes'
import { limitHistory, taskKey } from './limitHistory'
import { LimitSpotlight } from './LimitSpotlight'
import { pauseLimit, runLimit, useLimit } from './limitSession'
import { runLocal, type BattleTrace } from './clientBattle'
import { useManualTask } from './manual'
import { deferred } from './Deferred'
import { Avatar, Hint } from './Symbols'
import { fmt, stat, Modal } from './common'
import { challengeLabel } from './ChallengePicker'
import { TacticGuide } from './BoardTactic'
import { GearPreview } from './GearPanel'
import './limit.css'

const Replay = deferred(() => import('./Results').then((m) => m.SeasonReplay))
const name = (id: string) => character(id).name
const unit = (cfg: Config, rule = outfitRule(cfg)) =>
  rule === 'points' ? '分' : rule === 'damage' ? '伤害' : cfg.encounter?.moc ? '轮' : '行动值'
function duration(ms: number) {
  const n = Math.floor(ms / 1000)
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
}
function mark(s: LimitState, r: LimitRoute) {
  const b = r.best
  if (s.rule === 'points') return fmt(b.score ?? 0) + ' 分'
  if (s.rule === 'damage') return fmt(b.damage300) + ' 伤害'
  return b.clear == null
    ? '未通关'
    : (b.spentCycles != null ? b.spentCycles + 'T · ' : '') + stat(b.clear) + ' 行动值'
}
function goalLabel(s: LimitState) {
  const t = threshold(s)
  return t == null
    ? '通关'
    : (s.rule === 'clear' ? '≤ ' : '≥ ') +
        fmt(t, Number.isInteger(t) ? 0 : 1) +
        ' ' +
        unit(s.input, s.rule)
}
function entryText(c: Config) {
  const id = c.encounter?.initiator
  if (!id) return '固定单靶'
  return (
    name(id) +
    (c.encounter?.techniques?.includes(id) && techniques[id]?.kind === 'attack' ? '秘技' : '普攻') +
    '开怪'
  )
}
function LimitDetails({ s, r, close }: { s: LimitState; r: LimitRoute; close: () => void }) {
  const [slot, select] = useState(0)
  const c = r.config,
    p = r.policy
  const active = c.encounter?.techniques ?? []
  const disabled = c.team.filter((m) => !active.includes(m.id)).map((m) => name(m.id))
  const ordered = openingPlans(c.team.map(resolve), active).map((m) => name(m.id))
  const changes = c.team.flatMap((m, i) => {
    const before = s.input.team[i]
    const lines: string[] = []
    m.relicFit?.mains.forEach((k, j) => {
      if (k !== before.relicFit?.mains[j])
        lines.push(['躯干', '鞋', '球', '绳'][j] + '换' + statNames[k])
    })
    if (Math.abs(resolve(before).spd - resolve(m).spd) > 0.001)
      lines.push('速度 ' + stat(resolve(before).spd) + ' → ' + stat(resolve(m).spd))
    return lines.length ? [name(m.id) + ' · ' + lines.join('，')] : []
  })
  return (
    <Modal title={'打法与配装 · ' + mark(s, r)} wide className="ch-gear" close={close}>
      <div className="limit-instructions">
        {c.encounter && (
          <p>
            <b>{entryText(c)}</b>　秘技顺序 · {ordered.join(' → ') || '全部关闭'}
            {disabled.length > 0 && '　不开 · ' + disabled.join('、')}
            {active.includes('1503') &&
              c.encounter.initiator &&
              '　真珠的美学底本 · ' + name(c.encounter.initiator)}
          </p>
        )}
        {changes.map((v) => (
          <p key={v}>{v}</p>
        ))}
        {c.strategy === 'smart' ? (
          <p>
            主输出 · {name(c.team[p.carry].id)}　预留 {p.reserve} 战技点
            {p.secondary && ' · 副攻可用余点'}
            {p.savePull && ' · 保留拉条'}
            {p.bankForThree && ' · 留点三阶强化'}
            {p.holdForDraw && ' · 摸牌后开大'}
            {p.shortUlt && ' · 低能量终结技'}
          </p>
        ) : (
          <p>战技分配 · 自动战斗</p>
        )}
        {c.tactic && <TacticGuide tactic={c.tactic} />}
      </div>
      <div className="equipment-area">
        <div className="party-tabs" role="group" aria-label="查看凹分配装">
          {c.team.map((m, i) => (
            <button key={m.id} aria-pressed={slot === i} onClick={() => select(i)}>
              <Avatar id={m.id} size={30} />
              <b>
                {name(m.id)} · {stat(resolve(m).spd)} 速
              </b>
            </button>
          ))}
        </div>
        <GearPreview member={c.team[slot]} label="凹分配装" />
      </div>
    </Modal>
  )
}
type Selection = { s: LimitState; r: LimitRoute }
function Routes({ s }: { s: LimitState }) {
  const best = s.routes[0]
  const stable = repeatable(s)
  const [detail, show] = useState<Selection>()
  const [record, view] = useState<{ config: Config; trace: BattleTrace; score: string }>()
  const job = useManualTask()
  function replay(r: LimitRoute) {
    const config = { ...r.config, seed: r.seed, samples: 1 }
    void job.start(
      async (signal) => {
        const trace = await runLocal<BattleTrace>({ config }, 0, signal, undefined, {
          replay: { index: 0, policy: r.policy },
        })
        verifyLimit(r, trace)
        return trace
      },
      (trace) => view({ config, trace, score: mark(s, r) }),
    )
  }
  const other = repeatable(s, best) ?? s.routes.find((r) => r !== best && chances(s, r).reached)
  const rows = other ? [best, other] : [best]
  return (
    <>
      <div className="limit-line limit-target">
        <span>
          <Target size={15} />
          复测目标 <b>{goalLabel(s)}</b>
          {s.goal == null ? ' · 随最佳更新' : ''}
        </span>
        <Hint title="怎样比较达标率">
          <p>
            默认比较距最高分或最高伤害 1% 以内的成绩。计时关允许多用 5%
            行动值，混沌比较能否同轮通关。自定目标只影响达标统计。
          </p>
          <p>
            每套打法用另外的随机种子复测，最近 256
            场按当前目标重新计数。优先展示命中率高且证据较足的方案，样本少时波动较大。复测中打出的新高也会保留。
          </p>
          <p>最高记录来自实际模拟，不能证明理论极限。战斗回放按当场种子和操作还原。</p>
        </Hint>
      </div>
      <div className="limit-cards">
        {rows.map((r, i) => {
          const { n, hits, repeats } = chances(s, r)
          return (
            <section key={i} className="limit-card">
              <div className="limit-line">
                <b>
                  {i ? <ChartNoAxesCombined size={17} /> : <Trophy size={16} />}
                  {i
                    ? r === stable
                      ? '复测优选'
                      : s.goal != null
                        ? '其他达标路线'
                        : '接近最佳'
                    : '最高记录'}
                </b>
                {r === stable && !i && n >= 10 && <small>复测也领先</small>}
                <small>方案 {r.id}</small>
              </div>
              <strong>{mark(s, r)}</strong>
              <div className="limit-rate">
                {n ? (
                  <>
                    <b>
                      达标 {hits} / {n}
                    </b>{' '}
                    · {fmt((100 * hits) / n, 1)}% {n < 10 && ' · 样本较少'}
                  </>
                ) : (
                  '等待独立复测'
                )}
              </div>
              {n > 0 && (best.best.clear !== null || s.rule !== 'clear') ? (
                <small>
                  {s.rule === 'points'
                    ? '打出最高分'
                    : s.rule === 'damage'
                      ? '打出最高伤害'
                      : s.input.encounter?.moc
                        ? '同最少轮数通关'
                        : '追平最快用时'}{' '}
                  {repeats} / {n}
                </small>
              ) : null}
              <div className="limit-plan">
                {entryText(r.config)} ·{' '}
                {r.config.tactic
                  ? '定时或选敌'
                  : r.config.strategy === 'smart'
                    ? '战技分配优化'
                    : '自动操作'}
              </div>
              <div className="limit-line">
                <button className="link" onClick={() => show({ s, r })}>
                  打法与配装
                  <ChevronRight size={14} />
                </button>
                <button className="secondary" disabled={job.busy} onClick={() => replay(r)}>
                  <Play size={14} />
                  战斗回放
                </button>
              </div>
            </section>
          )
        })}
        {!other && <div className="limit-wait">暂未找到第二条达标路线</div>}
      </div>
      {job.error && <small role="alert">{job.error}</small>}
      {detail && <LimitDetails {...detail} close={() => show(undefined)} />}
      {record && (
        <Modal
          title={'凹分回放 · ' + record.score}
          wide
          className="tactic-replay-modal"
          close={() => view(undefined)}
        >
          <div className="sb-replay-caption">
            {entryText(record.config)} · 种子 {record.config.seed} · 成绩已核对
          </div>
          <details className="limit-actions">
            <summary>
              本场操作顺序 · {record.trace.events.filter((e) => e.decision).length} 个抉择点
            </summary>
            <ol>
              {record.trace.events
                .filter((e) => e.decision)
                .map((e, i) => (
                  <li key={i}>
                    <small>{stat(e.av)} 行动值</small>
                    <span>
                      <b>{e.name}</b> {e.action} → {e.target}
                    </span>
                    <small>
                      战技点 {e.decision?.beforeSP} → {e.sp}
                      {e.hits > 0 ? ' · 暴击 ' + e.crits + '/' + e.hits : ''}
                    </small>
                  </li>
                ))}
            </ol>
          </details>
          <Replay cfg={record.config} trace={record.trace} index={0} />
        </Modal>
      )}
    </>
  )
}
function HistoryDialog({
  current,
  choose,
  close,
}: {
  current?: LimitState
  choose: (s: LimitState, view: boolean) => void
  close: () => void
}) {
  const [rows, setRows] = useState<LimitState[]>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    let active = true
    void limitHistory(current)
      .then((records) => {
        if (active) setRows(records)
      })
      .catch(() => {
        if (active) {
          fail(true)
          setRows(current ? [current] : [])
        }
      })
    return () => {
      active = false
    }
  }, [current])
  return (
    <Modal title="凹分历史" close={close} className="limit-history" wide>
      <p>按当前浏览器中的队伍、配装、关卡与目标分别保存。查看记录不会启动搜索。</p>
      {failed && <p role="alert">暂时无法读取历史任务。</p>}
      {!rows ? (
        <p role="status">读取中…</p>
      ) : rows.length === 0 && !failed ? (
        <p>暂无可用记录。</p>
      ) : null}
      {rows?.map((row) => {
        const best = row.routes[0]
        return (
          <section className="limit-saved" key={taskKey(row)}>
            <div>
              <b>
                {current === row ? '当前 · ' : ''}
                {challengeLabel({ cfg: row.input })}
              </b>
              <div className="limit-saved-team">
                {row.input.team.map((m) => (
                  <span key={m.id}>
                    <Avatar id={m.id} size={25} />
                    {name(m.id)} · {stat(resolve(m).spd)} 速
                  </span>
                ))}
              </div>
              <small>
                目标 {row.goal == null ? '随最佳更新' : goalLabel(row)} · {fmt(row.tests)} 场 · 用时{' '}
                {duration(row.elapsed)}
              </small>
            </div>
            <div className="limit-saved-ops">
              <strong>{best ? mark(row, best) : '等待首轮'}</strong>
              <div className="limit-buttons">
                <button className="link" onClick={() => choose(row, true)}>
                  查看记录
                </button>
                <button className="secondary" onClick={() => choose(row, false)}>
                  <Play size={14} />
                  续算
                </button>
              </div>
            </div>
          </section>
        )
      })}
    </Modal>
  )
}
export function LimitChallenge({ cfg, busy }: { cfg: Config; busy: boolean }) {
  const [history, showHistory] = useState(false)
  const scrollToRun = useRef(false)
  const stage = useRef<HTMLDivElement>(null)
  const { state: s, running, error, unsaved, preparing } = useLimit()
  const [goal, setGoal] = useState('')
  const [issue, fail] = useState('')
  const [replacing, replace] = useState(false)
  const current = useMemo(() => {
    try {
      return JSON.stringify(startLimit(cfg).input)
    } catch {
      return ''
    }
  }, [cfg])
  const different = s && JSON.stringify(s.input) !== current
  useLayoutEffect(() => {
    if (!scrollToRun.current || !stage.current || preparing || !s) return
    if (running && !s.routes.length) return
    scrollToRun.current = false
    const rect = stage.current.getBoundingClientRect()
    if (rect.top < 90 || rect.top + Math.min(rect.height, 360) > window.innerHeight)
      stage.current.scrollIntoView({ block: 'center' })
  }, [running, preparing, s])
  function selectRun(state: LimitState, viewOnly = false) {
    scrollToRun.current = true
    showHistory(false)
    fail('')
    replace(false)
    runLimit(state, viewOnly)
  }
  const start = () => {
    try {
      selectRun(startLimit(cfg, goal.trim() ? Number(goal) : undefined))
    } catch {
      fail('请检查队伍、关卡和目标。目标须非负，混沌轮数为整数。')
    }
  }
  const field = (
    <label className="limit-goal">
      达标目标
      <input
        aria-label="凹分达标目标"
        type="number"
        min={0}
        step={cfg.encounter?.moc ? 1 : 'any'}
        value={goal}
        placeholder="跟随最佳"
        onChange={(e) => setGoal(e.target.value)}
      />
      {unit(cfg)}
    </label>
  )
  return (
    <>
      <div className="ch-action limit-launch">
        <div>
          <b>
            持续寻找极限成绩{' '}
            <Hint title="极限凹分">
              <p>
                固定队员、星魂、光锥和培养档位，轮流尝试战前秘技、开怪、遗器、配速、操作和不同随机结果。达标或暂时没有提升都不会自动结束。
              </p>
              <p>
                两条路线交替领先时，优先用相同随机条件复测，并交叉尝试开怪、配速和操作。每四轮保留一轮探索其他路线。
              </p>
              <p>
                仅在本机运行。切换站内页面可以继续计算，暂停或关页后可从最近保存的完整轮次续算。同一时间只运行一个任务。不同配置的进度可在「凹分历史」中找回。
              </p>
            </Hint>
          </b>
          {!s ? (
            <small>不限时 · 随时暂停 · 同时比较最高记录与达标率</small>
          ) : (
            <small>
              {running ? '正在凹分' : '已暂停'} · {duration(s.elapsed)} · {s.direction}
            </small>
          )}
        </div>
        <div className="limit-buttons">
          {!s && field}
          {!running && (
            <button type="button" className="link" disabled={busy} onClick={() => showHistory(true)}>
              <History size={15} />
              凹分历史
            </button>
          )}
          {running ? (
            <button className="secondary" onClick={() => pauseLimit()}>
              <Pause size={16} />
              暂停凹分
            </button>
          ) : s ? (
            <>
              <button className="link" onClick={() => replace(true)}>
                <RotateCcw size={14} />
                新任务
              </button>
              <button className="secondary" disabled={busy} onClick={() => selectRun(s)}>
                <Play size={15} />
                继续凹分
              </button>
            </>
          ) : (
            <button disabled={busy} className="secondary" onClick={start}>
              <Trophy size={16} />
              极限凹分
            </button>
          )}
        </div>
      </div>
      {(error || issue || unsaved) && (
        <p role="alert">{error || issue || (unsaved && '本机存储不足，当前进度只在此页有效。')}</p>
      )}
      {s && (
        <div className="limit-live" ref={stage}>
          {running && !preparing && (
            <LimitSpotlight
              key={taskKey(s)}
              s={s}
              score={s.routes[0] ? mark(s, s.routes[0]) : '正在试算'}
            />
          )}
          <div className="limit-line">
            <span>
              {s.input.team.map((m) => (
                <Avatar key={m.id} id={m.id} size={25} />
              ))}{' '}
              {challengeLabel({ cfg: s.input })}
            </span>
            <small>
              {unsaved ? '未保存' : '已存本机'} · 试探 {fmt(s.plans)} 次 · {fmt(s.tests)} 场 · 上次提升{' '}
              {duration(s.improvedAt)}
            </small>
          </div>
          {different && <small>凹分沿用启动时的队伍和关卡。要用当前设置，请暂停后新建任务。</small>}
          {s.routes.length > 0 ? (
            <Routes s={s} />
          ) : (
            <small>{running ? '正在比较首轮开局…' : '继续凹分后开始首轮'}</small>
          )}
        </div>
      )}
      {history && <HistoryDialog current={s} choose={selectRun} close={() => showHistory(false)} />}
      {replacing && (
        <Modal title="新建凹分任务" close={() => replace(false)}>
          <p>
            使用当前队伍挑战{challengeLabel({ cfg })}
            。已有相同配置与目标时自动续算，原任务会保存在凹分历史中。
          </p>
          {field}
          {issue && <p role="alert">{issue}</p>}
          <div className="row wrap">
            <button className="secondary" onClick={() => replace(false)}>
              保留原任务
            </button>
            <button className="primary" disabled={busy || running} onClick={start}>
              开始或续算
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
