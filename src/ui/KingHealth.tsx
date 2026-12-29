import type { BrowserAnalysis as Analysis } from '../engine/analysis'
import { kingStage, kingHealth } from '../engine/challengeKing'
import { fmt, stat } from './common'
import { Hint } from './Symbols'
import './king-health.css'

export function KingHP({ id }: { id?: string }) {
  const stage = kingStage(id)
  if (!stage) return null
  const hp = kingHealth(stage)
  return (
    <div className="king-hp">
      <span>
        三阶段生命 <b>{fmt(hp.initial)}</b>
      </span>
      <span>
        含首次满额回血 <b>{fmt(hp.nominal)}</b>
      </span>
      <Hint title="王棋血量怎么算">
        <p>
          第一、二阶段各 {fmt(hp.one)}，第三阶段 {fmt(hp.three)}。二阶段首次见底会尝试回满{' '}
          {fmt(hp.firstHeal)}，因此常见的名义血量为 {fmt(hp.nominal)}。
        </p>
        <p>
          实际回血取决于可回复上限。饕噬和欢愉负债能直接压低生命，紧握手单独承伤。战报可查看每笔差额。
        </p>
      </Hint>
    </div>
  )
}
export function KingReport({ id, data }: { id?: string; data: Analysis }) {
  const stage = kingStage(id)
  const r = data.report,
    c = r.combat
  const bal = c?.kingBalance
  if (!stage || !bal || !c) return null
  const hp = kingHealth(stage)
  const single = r.n === 1
  const clear = r.first?.combat?.clearAV
  const first = r.first?.combat?.kingBalance
  const number = (n: number) => fmt(n)
  const list = (b: typeof bal, front: number, total: number) => [
    ['三条初始血量', number(hp.initial)],
    ['二阶段首次实际回血', '+ ' + number(b.firstHeal)],
    ['后续实际回血', '+ ' + number(b.laterHeal)],
    ['饕噬额外压血', '− ' + number(b.suppressed)],
    ['欢愉负债直接压血', '− ' + number(b.debtLoss)],
    ['首领剩余生命（含未进入阶段）', '− ' + number(b.remaining)],
    ['独立手部承伤', '+ ' + number(b.hands)],
    [single ? '全程有效伤害' : '全程总伤', number(total)],
    ['其中前 300 行动值', number(front)],
    ['其中 300 行动值起', number(Math.max(0, total - front))],
  ]
  return (
    <section className="card king-summary" aria-label="王棋生命结算">
      <div className="row between wrap">
        <h2>
          王棋生命结算
          <Hint title="血量与战报伤害">
            <p>
              名义血量包含三条初始生命和二阶段一次满额回血。首领受到的有效伤害、生命上限占用和实际回血是不同的数值。
            </p>
            <p>
              饕噬额外压血和跨阶段负债流失不计伤害。负债阻止的回血已经体现在实际回血里。独立紧握手额外承伤，普通手与首领共用血条。战报包含轮盘和魔术秀等关卡伤害。
            </p>
            <p>
              前 300 行动值只算首轮，包含开场，不包含恰好在 300 行动值
              触发的事件。整场统计截至通关、团灭或时限，均值包含未通关的场次。
            </p>
          </Hint>
        </h2>
      </div>
      <div className="king-cells">
        <div>
          <small>名义血量</small>
          <b>{number(hp.nominal)}</b>
        </div>
        <div>
          <small>{single ? '前 300 行动值' : '前 300 行动值均伤'}</small>
          <b>{number(r.damage300.mean)}</b>
        </div>
        <div>
          <small>{single ? '全程伤害' : '全程均伤'}</small>
          <b>{number(r.mean)}</b>
        </div>
      </div>
      <details>
        <summary>查看回血、压血与各阶段伤害</summary>
        <div className="king-math">
          <table>
            <thead>
              <tr>
                <th>结算项目</th>
                <th>{single ? '本场' : '场均'}</th>
              </tr>
            </thead>
            <tbody>
              {list(bal, r.damage300.mean, r.mean).map(([label, value], i) => (
                <tr key={label} className={i === 7 ? 'king-total' : ''}>
                  <td>{label}</td>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          {single ? '首场首领承伤' : '首领场均承伤'}按阶段依次为 {number(bal.phase1)}、
          {number(bal.phase2)}、{number(bal.phase3)}。
        </p>
        {single && first && (
          <p>
            {r.first?.combat?.phases?.map((p) => '第 ' + p.phase + ' 阶段 ' + stat(p.av) + ' 行动值 · ')}
            {clear == null ? '首场未通关' : '首场 ' + stat(clear) + ' 行动值通关'}
          </p>
        )}
        <p>首回按实际恢复量列示。独立手部另计，压血不计伤害。单项显示取整后相加可能有尾差。</p>
      </details>
    </section>
  )
}
