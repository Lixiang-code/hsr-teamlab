import { useState } from 'react'
import { ChartNoAxesColumn } from 'lucide-react'
import type { BrowserReport } from '../engine/analysis'
import { damagePairKeys, singleDamageKeys, type DamageKey } from '../engine/damageTags'
import { Hint } from './Symbols'
import { fmt, stat } from './common'
import './damage-composition.css'

const labels: Record<DamageKey, string> = {
  basic: '普攻伤害',
  skill: '战技伤害',
  ult: '终结技伤害',
  follow: '追加攻击伤害',
  memo: '忆灵伤害',
  memoSkill: '忆灵技伤害',
  elation: '欢愉伤害',
  basicElation: '强普转欢愉',
  elationSkill: '欢愉技伤害',
  trueDamage: '真实伤害',
  additional: '附加伤害',
  break: '击破伤害',
  superBreak: '超击破伤害',
  dot: '持续伤害',
  summon: '召唤物伤害',
  assist: '助战技伤害',
  technique: '秘技伤害',
  basicOrSkill: '普攻或战技',
  skillOrUlt: '战技或终结技',
  ultOrFollow: '终结技或追加攻击',
}
const origin = [
  ['direct', '直伤（含附加）', 'var(--damage-direct, #2cb399)'],
  ['breakDamage', '击破', '#f8b654'],
  ['follow', '追击', '#9b85ed'],
  ['dot', '持续伤害', '#5aa7ed'],
  ['chain', '敌方连锁', '#d17b64'],
  ['turbulence', '记忆紊流', '#7a81a4'],
] as const

function share(amount: number, base: number) {
  if (!base) return '—'
  const percentage = (100 * amount) / base
  return percentage > 0 && percentage < 0.05 ? '＜0.1%' : stat(percentage) + '%'
}
export function DamageComposition({ report }: { report: BrowserReport }) {
  const [front, cut] = useState(false)
  const [all, toggle] = useState(false)
  const c = report.combat
  if (!c) return null
  const values = front ? c.damageTags300 : c.damageTags
  const base = front ? report.damage300.mean : report.mean
  const avg = report.n > 1 ? '场均' : ''
  const current = singleDamageKeys
    .filter((k) => all || values[k] > 0)
    .sort((a, b) => values[b] - values[a])
  const entry = (k: DamageKey) => {
    const value = values[k] ?? 0
    return (
      <div key={k} data-tag={k} className="dt-row" data-empty={!value || undefined}>
        <span className="dt-label">{labels[k]}</span>
        <span className="dt-amount" title={value.toString()}>
          {fmt(value)}
        </span>
        <b className="dt-share">{share(value, base)}</b>
        <div className="dt-track" aria-hidden>
          <i style={{ width: (base ? Math.min(100, (100 * value) / base) : 0) + '%' }} />
        </div>
      </div>
    )
  }
  const categories = origin.filter(([k]) => c[k] > 0)
  return (
    <section className="enc-distribution damage-types" aria-label="伤害构成">
      <div className="dt-top">
        <h3>
          <ChartNoAxesColumn size={17} />
          伤害构成
          <Hint title="如何读伤害类型">
            <p>
              每项用实际结算的伤害除以当前时窗的全队总伤。批量按全部样本累计后算占比。前 300 行动值
              不包含恰好 300 行动值发生的伤害。
            </p>
            <p>
              同一段可有多个标签。例如姬子·启行的助战也属于战技。超击破包含在击破里，击破引发的持续伤害同时计入击破与持续伤害。
            </p>
            <p>
              银狼LV.999持有「好活当赏」时，强化普攻的弹射与末击计入「强普转欢愉」和「欢愉伤害」。仍能触发施放普攻的效果，但不计入普攻增伤或普攻与战技增伤的覆盖范围。盲盒独立结算。
            </p>
            <p>
              忆灵包括独立行动和连携中的忆灵部分，忆灵技只列对应技能。召唤物另计神君、账账等。欢愉伤害包含欢愉技和欢愉附伤。真伤按独立结算统计，不继承触发招式的类型。
            </p>
            <p>
              标签可用来初筛增益。实际收益还取决于生效对象、覆盖时间和技能特例。敌方机制和场地伤害也计入总伤，未必对应某个技能标签。
            </p>
          </Hint>
        </h3>
        <div className="dt-period" role="group" aria-label="伤害统计时窗">
          <button type="button" aria-pressed={!front} onClick={() => cut(false)}>
            全程
          </button>
          <button type="button" aria-pressed={front} onClick={() => cut(true)}>
            前 300 行动值
          </button>
        </div>
        <div className="dt-total">
          {avg}总伤 <b>{fmt(base)}</b>
        </div>
      </div>
      <div className="dt-caption">
        <span>同一段伤害可计入多项，占比不相加。</span>
        <label>
          <input type="checkbox" checked={all} onChange={(e) => toggle(e.target.checked)} />
          显示零值
        </label>
      </div>
      {values.basicElation > 0 && (
        <p className="dt-conversion">
          全队普攻来源 <b>{share(values.basic + values.basicElation, base)}</b> · 普攻伤害{' '}
          {share(values.basic, base)}，强普转欢愉 {share(values.basicElation, base)}
          。转化部分已计入欢愉伤害，不受普攻增伤影响。
        </p>
      )}
      <div className="dt-grid" aria-live="polite">
        {current.map(entry)}
      </div>
      {!current.length && (
        <p className="hint">{base ? '当前时窗只有未归类的场地或机制伤害。' : '当前时窗内没有伤害。'}</p>
      )}
      <details className="dt-pairs">
        <summary>
          组合增益覆盖 <small>同一段只计一次</small>
        </summary>
        <div className="dt-grid">{damagePairKeys.map(entry)}</div>
      </details>
      <details className="dt-origin">
        <summary>
          全程伤害来源 <small>按结算来源拆分，不重复计入</small>
        </summary>
        <div className="enc-bar" aria-hidden>
          {categories.map(([key, , color]) => (
            <span
              key={key}
              style={{
                background: color,
                width: (report.mean ? (100 * c[key]) / report.mean : 0) + '%',
              }}
            />
          ))}
        </div>
        <div className="enc-legend">
          {categories.map(([key, label, color]) => (
            <div key={key}>
              <span>
                <i style={{ background: color }} />
                {label}
              </span>
              <b>{share(c[key], report.mean)}</b>
              <small>{fmt(c[key])}</small>
            </div>
          ))}
        </div>
        {!categories.length && <small>本场没有伤害。</small>}
      </details>
    </section>
  )
}
