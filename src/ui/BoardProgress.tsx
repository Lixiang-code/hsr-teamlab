import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, BookOpen, ChevronRight, CircleAlert } from 'lucide-react'
import type { BoardManifest } from '../engine/liveBoard'
import { Modal } from './common'

const number = (n: number) => n.toLocaleString('zh-CN')
// 离完成还差一项时不能四舍五入到 100%。
const percent = (done: number, total: number) =>
  (Math.floor((done * 1000) / total) / 10).toFixed(1) + '%'

// 每次发布都可能加入新的候选。三种优化独立计数，不用累计历史任务估算剩余时间。
function pendingWork(s: BoardManifest) {
  const tasks = [
    { label: '配速优化', left: (s.orderTotal ?? 0) - (s.orderDone ?? 0) },
    { label: '操作优化', left: (s.tacticTotal ?? 0) - (s.tacticDone ?? 0) },
    { label: '仓库技复核', left: (s.warehouseTotal ?? 0) - (s.warehouseDone ?? 0) },
  ].filter((task) => task.left > 0)
  if (!tasks.length) return
  const label = tasks.length === 1 ? tasks[0].label : '后台优化'
  return label + '剩 ' + number(tasks.reduce((sum, task) => sum + task.left, 0)) + ' 项'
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
      pending: undefined,
      shown,
      target,
      label: phases[phase],
      percent: target ? percent(shown, target) : undefined,
    }
  }
  const budget = !!status.budget && !!status.jobTarget
  const shown = budget ? (status.jobDone ?? 0) : status.completed
  const target = budget ? status.jobTarget! : status.total
  const pending = status.state === 'done' && shown === target ? pendingWork(status) : undefined
  const label =
    status.state === 'done'
      ? pending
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
  return { status, published, budget, pending, shown, target, label, percent: percent(shown, target) }
}

type Summary = ReturnType<typeof progressSummary>

function Meter({
  title,
  value = 0,
  total,
  unit = '项',
  note,
  primary = false,
  rolling = false,
}: {
  title: string
  value?: number
  total?: number
  unit?: string
  note?: string
  primary?: boolean
  rolling?: boolean
}) {
  if (!total) return null
  const count = number(value) + ' / ' + number(total) + ' ' + unit
  return (
    <div
      className={primary ? 'bp-meter bp-current' : 'bp-meter'}
      data-complete={value === total || undefined}
    >
      <strong>
        {title}
        {note && <small>{note}</small>}
      </strong>
      <span>{count}</span>
      <b>{rolling && value < total ? '剩 ' + number(total - value) + ' 项' : percent(value, total)}</b>
      <progress max={total} value={value} aria-label={title} aria-valuetext={count} />
    </div>
  )
}

function ProgressList({ summary }: { summary: Summary }) {
  const { status: s, budget, pending, shown, target, label } = summary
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
  const wins = (count?: number) => (count == null ? undefined : '胜出 ' + number(count))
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
      {pending && (
        <p className="bp-pending">
          {summary.published} 发布时，{pending}。新候选会增加待处理项数。
        </p>
      )}
      <div className="bp-group">
        <Meter
          rolling
          title="配速优化"
          value={s.orderDone}
          total={s.orderTotal}
          note={wins(s.orderWins)}
        />
        <Meter
          rolling
          title="操作优化"
          value={s.tacticDone}
          total={s.tacticTotal}
          note={wins(s.tacticWins)}
        />
        <Meter rolling title="仓库技复核" value={s.warehouseDone} total={s.warehouseTotal} />
      </div>
      <div className="bp-group">
        {budget && <Meter title="正式仿真" value={s.completed} total={s.total} unit="场" />}
        {budget && <Meter title="高配分金累计" value={s.highDone} total={s.highTotal} unit="套" />}
        {!budget && s.kind === 'incremental' && (
          <Meter title="本批任务" value={s.jobDone} total={s.jobTarget} />
        )}
        <Meter title="队伍档位覆盖" value={s.covered} total={s.expected} unit="组" />
      </div>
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
          <h3>后台优化</h3>
          <p>
            正式榜发布后仍会继续探索。各项显示发布时的完成数和总数。新增候选可能让待处理项数上升，胜出数只统计复测后成绩提高的方案。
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
