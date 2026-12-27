import { budgetLabel } from './Budget'
import type { RunBudget } from '../engine/budget'
import { getStage } from '../engine/stages'
import { StageScore } from './Stages'
import { ArrowRight, Calculator, Download } from 'lucide-react'
import type { Estimate } from '../engine/estimate'
import { colors, fmt, download, stat } from './common'
import './estimate.css'
import './damage300.css'

export const initialPrecision = () => {
  const q = new URLSearchParams(location.search)
  if (q.get('calc') !== 'fast') return 0
  const p = Number(q.get('error'))
  return [1, 2, 5].includes(p) ? p : 2
}
export function CalculationSwitch({ precision, set }: { precision: number; set: (n: number) => void }) {
  return (
    <div className="seg calc-switch" role="group" aria-label="计算方法">
      {[0, 2].map((n) => (
        <button
          key={n}
          type="button"
          aria-pressed={!!precision === !!n}
          className={!!precision === !!n ? 'active' : ''}
          onClick={() => {
            if (!!precision !== !!n) set(n)
          }}
        >
          {n ? '快速预估' : '完整推演'}
        </button>
      ))}
    </div>
  )
}
export function ErrorSelect({ precision, set }: { precision: number; set: (n: number) => void }) {
  return (
    <label>
      均值误差目标
      <select aria-label="均值误差目标" value={precision} onChange={(e) => set(Number(e.target.value))}>
        {[5, 2, 1].map((n) => (
          <option key={n} value={n}>
            ±{stat(n)}%
          </option>
        ))}
      </select>
    </label>
  )
}
type Side = Estimate['sides'][number]
const percent = (n: number) => stat(100 * n) + '%'
const margin = (n: number) => (n > 0 && n < 0.1 ? fmt(n, 3) : stat(n))
type Proportion = NonNullable<Side['clears']>
function band(v: Proportion) {
  return (
    <span>
      {percent(v.rate)}　
      <small>
        约 95% 区间　{percent(v.lo)} 至 {percent(v.hi)}
      </small>
    </span>
  )
}
const title = { analytic: '解析期望', conditional: '条件期望', sample: '自适应抽样' }
function EstimateSide({ value: v, name }: { value: Side; name: string }) {
  const direct = v.mode === 'analytic'
  const max = Math.max(1, ...v.by.map((u) => u.mean))
  return (
    <div className="forecast-side stack">
      <section className="card forecast-main">
        <div className="row between wrap">
          <span>
            {name}
            {v.combat ? '平均有效伤害' : '平均总直伤'}
          </span>
          <span className="calc-tag">{title[v.mode]}</span>
        </div>
        <strong>{fmt(v.mean)}</strong>
        <p>
          {direct ? (
            '逐段计算暴击期望，无需反复抽取暴击'
          ) : v.relative == null ? (
            '样本没有可估计的波动，无法判断误差'
          ) : (
            <>
              均值约 95% 区间　{fmt(Math.max(0, v.mean - v.halfWidth))} 至 {fmt(v.mean + v.halfWidth)}
            </>
          )}
        </p>
        {v.stageScore && (
          <StageScore
            stage={getStage(v.stageId)}
            mean={v.stageScore.mean}
            samples={v.runs}
            zeroClears={v.zeroClears}
            label="样本均值"
          />
        )}
        {v.damage300 && (
          <div className="damage300-forecast">
            <div className="damage300-value">
              <span>前 300 AV 平均总伤</span>
              <b>{fmt(v.damage300.mean)}</b>
            </div>
            {!direct && v.damage300.relative != null && (
              <p>
                均值约 95% 区间　{fmt(Math.max(0, v.damage300.mean - v.damage300.halfWidth))} 至{' '}
                {fmt(v.damage300.mean + v.damage300.halfWidth)}
              </p>
            )}
            <p>统计 0 ≤ AV &lt; 300。短窗口或提前结束只计已推演部分。</p>
          </div>
        )}
        <div className="forecast-foot">
          <span>{direct ? '1 条行动序列' : fmt(v.runs) + ' 个正式样本'}</span>
          <span>
            {direct
              ? '单场标准差 ' + fmt(v.sd)
              : v.relative == null
                ? '建议完整推演'
                : '相对半宽 ±' + margin(v.relative) + '%'}
          </span>
        </div>
      </section>
      <section className="card forecast-body">
        <h2>队员平均伤害</h2>
        {v.by.map((u, i) => (
          <div className="forecast-unit" key={i}>
            <div className="row between">
              <span>
                <i style={{ background: colors[i] }} />
                {v.team[i]}
              </span>
              <b>{fmt(u.mean)}</b>
            </div>
            <div>
              <b style={{ width: (100 * u.mean) / max + '%', background: colors[i] }} />
            </div>
          </div>
        ))}
        {v.combat && (
          <p className="hint">
            {getStage(v.stageId)?.ratingTarget
              ? '评分靶末波的最后一名敌人锁血，继续记录完整伤害。'
              : '总伤害扣除溢出，单列的敌间连锁与记忆紊流计入总量。'}
          </p>
        )}
        {v.clears && <div className="row between wrap forecast-metric">通关率{band(v.clears)}</div>}
        {direct && v.lower != null && v.upper != null && (
          <div className="row between wrap forecast-metric">
            理论伤害范围
            <b>
              {fmt(v.lower)} 至 {fmt(v.upper)}
            </b>
          </div>
        )}
        {!direct && (
          <div className="row between wrap forecast-metric">
            单场标准差<b>{fmt(v.sd)}</b>
          </div>
        )}
        <div className="forecast-info">
          {direct ? (
            '行动顺序不受随机判定影响。按各伤害段的暴击率和暴伤计算均值与方差。'
          ) : (
            <>
              {v.pilot > 0 ? '先导抽样 ' + fmt(v.pilot) + ' 场。' : ''}本次均值由 {fmt(v.runs)} 场计算。
              {v.mode === 'conditional' ? '不改变战斗状态的暴击直接取期望。' : ''}
            </>
          )}
          {v.reasons.length > 0 && <p>{v.reasons.join('。')}。</p>}
          {!direct && (!v.met || (v.damage300 && !v.damage300.met)) && (
            <p className="forecast-alert">当前未能确认达到误差目标，可用更大的预算或完整推演复核。</p>
          )}
        </div>
      </section>
    </div>
  )
}
export function EstimateResult({
  data,
  elapsed,
  full,
  budget,
}: {
  data: Estimate
  elapsed: number
  full: () => void
  budget: RunBudget
}) {
  return (
    <div className="forecast stack">
      <div className="row between wrap">
        <h2>
          <Calculator size={17} />
          伤害预估 <small>　本机耗时 {fmt(elapsed / 1000, 2)} 秒</small>
        </h2>
        <button
          className="link"
          onClick={() => download('伤害预估.json', JSON.stringify(data, null, 2))}
        >
          <Download size={14} />
          导出估算
        </button>
      </div>
      {data.hall && (
        <section className="card forecast-rates">
          <div>
            <small>{data.sides.length === 3 ? '三队通关率' : '双队通关率'}</small>
            {band(data.hall.pass)}
          </div>
          <div>
            <small>同场三星率</small>
            {band(data.hall.three)}
          </div>
          <div>
            <small>{data.hall.rainbow ? '同场棱彩星率' : '正式配对'}</small>
            {data.hall.rainbow && band(data.hall.rainbow)}
            <span>{fmt(data.hall.n)} 组</span>
          </div>
        </section>
      )}
      {data.delta != null && (
        <div className="tip damage300-forecast-delta">
          <span>
            当前减基准 <b>{(data.delta > 0 ? '+' : '') + fmt(data.delta)}</b>
          </span>
          {data.delta300 != null && (
            <span>
              前 300 AV 均值差 <b>{(data.delta300 > 0 ? '+' : '') + fmt(data.delta300)}</b>
            </span>
          )}
          <span>小幅差距请用同种子完整配对复核。</span>
        </div>
      )}
      <div className={'forecast-columns' + (data.sides.length === 1 ? ' single' : '')}>
        {data.sides.map((v, j) => (
          <EstimateSide
            key={j}
            value={v}
            name={
              data.hall
                ? j === 2
                  ? '第三队 · '
                  : j
                    ? '下半 · '
                    : '上半 · '
                : data.sides.length > 1
                  ? j
                    ? '基准 · '
                    : '当前 · '
                  : ''
            }
          />
        ))}
      </div>
      <section className="card forecast-bottom">
        <p>
          {data.sides.every((v) => v.mode === 'analytic')
            ? '解析结果采用当前模型和策略。单场伤害仍会波动，达标率和分位回放请用完整推演。'
            : '前 300 AV 复用整场样本，单独报告误差。短预算下可能只有少量样本，低概率事件和极端结果请增加预算复核。'}
        </p>
        <button className="primary" onClick={full}>
          开始完整推演 · {budgetLabel(budget, data.hall ? '组' : '场')}
          <ArrowRight size={15} />
        </button>
      </section>
    </div>
  )
}
