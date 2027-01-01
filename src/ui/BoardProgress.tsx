import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  CircleAlert,
  Compass,
  Gauge,
  Swords,
  Boxes,
} from 'lucide-react'
import { getDiscoveries } from '../engine/discoveries'
import { gradeLabel } from '../engine/gradeStars'
import { benchGrades } from '../engine/teamBench'
import { modeNames } from '../engine/stages'
import { activeList } from './seasonOrder'
import { discoveryRows, writeDiscovery } from './SeasonDiscoveries'
import { Avatar } from './Symbols'
import type { BoardManifest } from '../engine/liveBoard'
import { Modal } from './common'

const number = (n: number) => n.toLocaleString('zh-CN')
// 离完成还差一项时不能四舍五入到 100%。
const percent = (done: number, total: number) =>
  (Math.floor((done * 1000) / total) / 10).toFixed(1) + '%'

// 正式仿真有固定目标。探索会随阵容和配装变化反复选出新候选。
function hasExploration(s: BoardManifest) {
  return !!(s.orderTotal || s.tacticTotal || s.warehouseTotal || getDiscoveries().runs)
}

const phases = {
  base: '新榜重算',
  optimizers: '新榜优化',
  replay: '新榜回放验收',
  cutover: '新榜发布中',
  blocked: '新榜待复核',
}

function formatTime(timestamp: number) {
  const time = new Date(timestamp)
  const today = time.toDateString() === new Date().toDateString()
  return (
    (today ? '' : time.getMonth() + 1 + ' 月 ' + time.getDate() + ' 日 ') +
    time.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
  )
}

// 页头和弹窗共用同一口径。独立重建时不混入线上旧榜的完成数。
export function progressSummary(status: BoardManifest) {
  const published = formatTime(status.publishedAt)
  if (status.rebuild) {
    const { phase, done: shown = 0, total: target = 0 } = status.rebuild
    return {
      status,
      published,
      budget: false,
      exploring: false,
      shown,
      target,
      label: phases[phase],
      percent: target ? percent(shown, target) : undefined,
    }
  }
  const budget = !!status.budget && !!status.jobTarget
  const shown = budget ? (status.jobDone ?? 0) : status.completed
  const target = budget ? status.jobTarget! : status.total
  const exploring = status.state === 'done' && shown === target && hasExploration(status)
  const label =
    status.state === 'done'
      ? exploring
        ? '已出榜'
        : '已完成'
      : status.state === 'failed'
        ? '部分待重试'
        : status.state === 'paused'
          ? '计算暂停'
          : status.state === 'ready'
            ? '部分已发布'
            : budget
              ? status.highBudget
                ? '阵容重新分金'
                : '低中配重新分金'
              : status.kind === 'incremental'
                ? '增量更新'
                : '全量更新'
  return { status, published, budget, exploring, shown, target, label, percent: percent(shown, target) }
}

type Summary = ReturnType<typeof progressSummary>

function Meter({
  title,
  value = 0,
  total,
  unit = '项',
  primary = false,
}: {
  title: string
  value?: number
  total?: number
  unit?: string
  primary?: boolean
}) {
  if (!total) return null
  const count = number(value) + ' / ' + number(total) + ' ' + unit
  return (
    <div
      className={primary ? 'bp-meter bp-current' : 'bp-meter'}
      data-complete={value === total || undefined}
    >
      <strong>{title}</strong>
      <span>{count}</span>
      <b>{percent(value, total)}</b>
      <progress max={total} value={value} aria-label={title} aria-valuetext={count} />
    </div>
  )
}

function Exploration({ status: s }: { status: BoardManifest }) {
  const feed = getDiscoveries()
  const latest = discoveryRows(feed, activeList())[0]
  const params = new URLSearchParams({ view: 'season' })
  if (latest) {
    writeDiscovery(params, {
      mode: latest.target.mode,
      node: latest.node,
      tier: latest.tier,
      members: latest.line.team.map((id) => ({ id })),
    })
  }
  const studies = [
    {
      Icon: Gauge,
      title: '配速优化',
      action: '调整队员的出手顺序',
      done: s.orderDone,
      total: s.orderTotal,
      wins: s.orderWins,
    },
    {
      Icon: Swords,
      title: '操作优化',
      action: '尝试换目标、调整开大时机',
      done: s.tacticDone,
      total: s.tacticTotal,
      wins: s.tacticWins,
    },
    {
      Icon: Boxes,
      title: '仓库技复核',
      action: '对比仓库技对成绩的影响',
      done: s.warehouseDone,
      total: s.warehouseTotal,
      wins: undefined,
    },
  ]
  return (
    <section className="bp-explore" aria-label="持续探索">
      <h3>
        <Compass size={18} aria-hidden />
        持续探索
      </h3>
      {!!feed.runs && (
        <p>
          已筛选 {number(feed.checked)} 组阵容，复核 {number(feed.verified)} 组，推演{' '}
          {number(feed.runs)} 场。
        </p>
      )}
      {latest && (
        <a
          className="bp-discovery"
          href={'/?' + params}
          target="_blank"
          rel="noopener noreferrer"
          title="在新标签页查看这支队伍的成绩"
        >
          <span className="bp-discovery-meta">
            <b>最近发现</b>
            <span>
              {latest.target.mode === 'king' ? '异相仲裁' : modeNames[latest.target.mode]} ·{' '}
              {latest.target.label} ·{' '}
              {latest.tier === 0 ? '低配' : gradeLabel(benchGrades[latest.tier])}
            </span>
            <ChevronRight size={16} aria-hidden />
          </span>
          <span className="bp-discovery-team">
            <span className="bp-faces">
              {latest.line.team.map((id) => (
                <Avatar id={id} size={26} key={id} />
              ))}
            </span>
            <strong>{latest.line.name}</strong>
          </span>
          {latest.reason && <span className="bp-reason">{latest.reason}</span>}
        </a>
      )}
      {studies.map(({ Icon, title, action, done = 0, total, wins }) =>
        total ? (
          <div key={title} className="bp-study">
            <div>
              <strong>
                <Icon size={15} aria-hidden />
                {title}
              </strong>
              <span>{action}</span>
            </div>
            <div>
              {wins != null && <b>{number(wins)} 项胜出</b>}
              <span>已分析 {number(done)} 项</span>
              {done < total && <span className="bp-plan">计划再试 {number(total - done)} 项</span>}
            </div>
          </div>
        ) : null,
      )}
    </section>
  )
}

function ProgressList({ summary }: { summary: Summary }) {
  const { status: s, budget, shown, target, label } = summary
  if (s.rebuild) {
    const { phase, updatedAt } = s.rebuild
    return (
      <>
        {target ? (
          <Meter
            primary
            title={label}
            value={shown}
            total={target}
            unit={phase === 'replay' ? '条' : '项'}
          />
        ) : (
          <strong className={phase === 'blocked' ? 'bp-warning' : undefined}>{label}</strong>
        )}
        <div className="bp-rebuild">
          <p>
            {phase === 'blocked'
              ? '新榜尚未通过检查，继续显示当前榜单。'
              : phase === 'cutover'
                ? '新榜已通过验收，正在同步成绩与配装。'
                : '当前榜单仍可查看。新榜通过全部检查后会自动替换。'}
          </p>
          <small>
            进度更新于 {formatTime(updatedAt)}
            {phase === 'replay' && ' · 按已核对的正式成绩统计'}
          </small>
        </div>
      </>
    )
  }
  return (
    <>
      <Meter
        primary
        title={
          s.state === 'done' && shown === target
            ? budget
              ? '高配分金已完成'
              : '正式仿真已完成'
            : label
        }
        value={shown}
        total={target}
        unit={budget ? '套新配装' : '场'}
      />
      <div className="bp-group">
        {budget && <Meter title="正式仿真" value={s.completed} total={s.total} unit="场" />}
        {budget && <Meter title="高配分金累计" value={s.highDone} total={s.highTotal} unit="套" />}
        {!budget && s.kind === 'incremental' && (
          <Meter title="本批任务" value={s.jobDone} total={s.jobTarget} />
        )}
        <Meter title="队伍档位覆盖" value={s.covered} total={s.expected} unit="组" />
      </div>
      {hasExploration(s) && <Exploration status={s} />}
      {!!s.errors && <p className="bp-warning">有 {number(s.errors)} 个队伍档位等待复核。</p>}
    </>
  )
}

function ProgressHelp({ summary }: { summary?: Summary }) {
  const s = summary?.status
  if (s?.rebuild)
    return (
      <div className="hsr-help bp-help">
        <h3>新榜怎样上线</h3>
        <p>
          新榜先复用规则一致的成绩，补齐缺项，再优化配速、操作和仓库技。最后逐条回放核对，全部通过后一起更新成绩与配装。
        </p>
        <p>百分比只表示当前阶段的进度。验收时每条正式成绩可能要回放多场，按批次更新，耗时会有差异。</p>
        <p>当前榜的发布时间会保留到切换完成。页面每 3 分钟检查一次更新，刷新不会重复计算。</p>
      </div>
    )
  return (
    <div className="hsr-help bp-help">
      <h3>正式仿真与发布</h3>
      <p>
        进度对应上次发布的榜单。服务器先给每队每档跑出第一条记录，再轮流补充配装和样本。每 3
        分钟检查更新，浏览、刷新或切换档位都不会启动推演。
      </p>
      <p>
        正式仿真按有效场次统计。一个队伍档位在所有节点都有成绩才算覆盖。「待更新」表示还在补样本，期间保留旧成绩。配装和分数同时发布。
      </p>
      {summary?.budget && <p>本批分金按新增配装的完成数统计，已验证的原配继续参评。</p>}
      {s?.state === 'running' && !summary?.budget && (
        <p>
          当前试装为第 {s.round + 1} 轮、第 {s.kit + 1} 套。
        </p>
      )}
      {!!s?.probes && <p>已完成乐观初筛 {number(s.probes)} 场。</p>}
      {(!!s?.orderTotal || !!s?.tacticTotal || !!s?.warehouseTotal) && (
        <>
          <h3>持续探索</h3>
          <p>
            出榜后，系统会主动寻找新阵容，并尝试不同的配速和打法。最近发现来自本期通过复核的阵容，点开可查看同关同档成绩。
          </p>
          <p>
            已分析项数包含筛选后跳过的方案。胜出表示复测成绩超过原方案。计划再试的项数取自发布时的探索计划，下一批会随候选变化。
          </p>
        </>
      )}
      {!!s?.orderTotal && (
        <p>
          <b>配速优化</b>优先测试本期攻略和榜单前排。在同等预算下换速，复测六场后择优。
        </p>
      )}
      {!!s?.tacticTotal && (
        <p>
          <b>操作优化</b>在本期实关比较出手时机和选敌，固定同一操作方案复测六场。
        </p>
      )}
      {!!s?.tacticMismatch && (
        <p>有 {number(s.tacticMismatch)} 项旧基准已按当前规则复核，保留历史成绩。</p>
      )}
      {s?.tacticDeep != null && (
        <dl>
          <dt>上档达标，深入测试</dt>
          <dd>{number(s.tacticDeep)}</dd>
          <dt>档位差距较小</dt>
          <dd>{number(s.tacticClose ?? 0)}</dd>
          <dt>上档未达标，暂缓</dt>
          <dd>{number(s.tacticDeferred ?? 0)}</dd>
          <dt>等待上档成绩</dt>
          <dd>{number(s.tacticWaiting ?? 0)}</dd>
        </dl>
      )}
      {!!s?.warehouseTotal && (
        <>
          <h3>仓库技复核</h3>
          <p>
            顶配默认仓库技齐全。阿哈未上阵且战斗中出现阿哈时刻倒计时时，分别按无光锥和专锥叠影 5
            复核六场，整组择优计入正式成绩。阿哈上阵时按实际配装计算。
          </p>
          <p>低、中、高配只在正式未过线、乐观过线时补测。结果见乐观详情，正式成绩不变。</p>
          {!!s.warehouseStale && <p>{number(s.warehouseStale)} 项旧基准未能复现，已跳过。</p>}
        </>
      )}
    </div>
  )
}

export function BoardProgress({ summary, failed }: { summary?: Summary; failed: boolean }) {
  const [view, show] = useState<'closed' | 'progress' | 'help'>('closed')
  const trigger = useRef<HTMLButtonElement>(null)
  const help = useRef<HTMLButtonElement>(null)
  function back() {
    const nested = view === 'help'
    show(nested ? 'progress' : 'closed')
    requestAnimationFrame(() => (nested ? help : trigger).current?.focus({ preventScroll: true }))
  }
  return (
    <>
      <button
        type="button"
        title="榜单更新进度"
        aria-label="说明 · 榜单更新进度"
        className="hsr-hint"
        aria-haspopup="dialog"
        ref={trigger}
        onClick={() => show('progress')}
      >
        <CircleAlert size={16} />
      </button>
      {view !== 'closed' &&
        createPortal(
          <Modal title="榜单更新进度" className="bp-dialog" close={back}>
            {failed && (
              <p className="bp-warning">
                {summary ? '更新暂不可用，显示上次发布的进度。' : '暂时无法获取榜单进度。'}
              </p>
            )}
            {summary && <ProgressList summary={summary} />}
            <div className="bp-footer">
              {summary && (
                <span>
                  {summary.status.rebuild && '当前榜 '}
                  {summary.published} 发布
                </span>
              )}
              <button
                type="button"
                className="link"
                aria-haspopup="dialog"
                ref={help}
                onClick={() => show('help')}
              >
                <BookOpen size={15} />
                更新说明
                <ChevronRight size={14} />
              </button>
            </div>
          </Modal>,
          document.body,
        )}
      {view === 'help' &&
        createPortal(
          <Modal title="榜单更新说明" className="bp-dialog" close={back}>
            <ProgressHelp summary={summary} />
            <div className="bp-footer">
              <button type="button" className="link" onClick={back}>
                <ArrowLeft size={15} />
                返回进度
              </button>
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}
