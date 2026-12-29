import { Download } from 'lucide-react'
import { decisionCsv, type auditDecisions } from '../engine/compare'
import type { Event } from '../engine/rotation'
import { autoVersion } from '../engine/auto'
import { fmt, download, stat } from './common'
import './decisions.css'

export function DecisionReview({
  events,
  report,
}: {
  events: Event[]
  report?: ReturnType<typeof auditDecisions> | null
}) {
  const sequence = events.filter((e) => e.decision)
  const difference = report?.divergence
  const count = report?.first ?? 0
  const start = Math.max(0, count - 3)
  return (
    <div className="decision-audit">
      <div className="row between wrap">
        <b>
          {sequence[0]?.decision?.method === 'smart' ? '智能寻优' : '自动拟合 · ' + autoVersion}　
          {sequence.length} 次出手
        </b>
        <button
          className="link"
          onClick={() => download('推演决策.csv', '\uFEFF' + decisionCsv(events))}
        >
          <Download size={14} />
          导出推演决策
        </button>
      </div>
      {report && (
        <>
          <div className="decision-stats">
            {report.breakdown.map((r) => (
              <div key={r.field}>
                <small>{r.title}</small>
                <strong>
                  {r.matched} / {r.observed}
                </strong>
              </div>
            ))}
          </div>
          <p>
            从开战起连续吻合 {report.prefix}{' '}
            次。字段分母只含有记录的行。首次分歧后，后续差异可能由之前的状态变化引起。
          </p>
          {difference && (
            <div className="decision-issue">
              <b>
                第 {count} 次实测　{difference.actual.name} · {difference.actual.action}　
                {difference.actual.target}
              </b>
              {difference.predicted ? (
                <>
                  <p>
                    推演　{difference.predicted.name} · {difference.predicted.action}　
                    {difference.predicted.target}
                  </p>
                  <p>{difference.predicted.reason}</p>
                </>
              ) : (
                <p>推演已结束，没有对应动作。</p>
              )}
            </div>
          )}
        </>
      )}
      <div className="decision-list" key={count}>
        {sequence.slice(start, start + 8).map((e, j) => (
          <details
            key={start + j}
            open={count === start + j + 1}
            className={count === start + j + 1 ? 'different' : ''}
          >
            <summary>
              <small>{start + j + 1}</small>
              <b>
                {e.name} · {e.action}
              </b>
              <span>{e.target}</span>
              <small>{fmt(e.av, 2)} 行动值</small>
            </summary>
            <div>
              战技点 {e.decision!.beforeSP} → {e.sp}　·　能量 {stat(e.decision!.beforeEnergy)} →{' '}
              {stat(e.energy)}
              <br />
              {e.reason}
            </div>
          </details>
        ))}
      </div>
      {sequence.length > 8 && (
        <small>这里显示{count ? '首次分歧附近' : '开头'}的出手。导出可查看完整序列。</small>
      )}
    </div>
  )
}
