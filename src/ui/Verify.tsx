import { ReplayPicker, useReplayChoice } from './ReplayPicker'
import { OperationStatus } from './OperationStatus'
import type { BattleProgress } from './manual'
import { useState } from 'react'
import { fieldChecks } from '../engine/field'
import './field.css'
import { ClipboardCheck, FlaskConical, FileUp, Download, BookOpen } from 'lucide-react'
import { DecisionReview } from './DecisionReview'
import {
  compare,
  auditDecisions,
  decisionHeader,
  parseObservations,
  observationHeader,
} from '../engine/compare'
import type { BrowserAnalysis as Analysis } from '../engine/analysis'
import type { Config } from '../engine/model'
import { download } from './common'
export function Verify({
  data,
  cfg,
  busy,
  progress,
  run,
  cancel,
}: {
  data: Analysis | null
  cfg: Config
  busy: boolean
  progress: BattleProgress | null
  run: () => void
  cancel: () => void
}) {
  const [record, change] = useState(''),
    [msg, set] = useState('')
  const [result, show] = useState<
    ReturnType<typeof compare> | ReturnType<typeof auditDecisions> | null
  >(null)
  const [decisionOnly, mode] = useState(new URLSearchParams(location.search).get('audit') === 'auto')
  const choice = useReplayChoice(cfg, data?.report)
  const trace = choice.trace
  const audit = result && 'breakdown' in result ? result : null
  const header = decisionOnly ? decisionHeader : observationHeader(!!cfg.encounter)
  const input = (value: string) => {
    change(value)
    set('')
    show(null)
  }
  const check = () => {
    if (!trace) return
    try {
      const rows = parseObservations(record, decisionOnly)
      show(decisionOnly ? auditDecisions(rows, trace.events) : compare(rows, trace.events))
      set('')
    } catch (e) {
      show(null)
      set((e as Error).message)
    }
  }
  return (
    <div className="layout verify">
      <section className="card">
        <h2>
          <ClipboardCheck size={20} />
          实战记录比对
        </h2>
        <details className="field-links">
          <summary>公开录像对照 · 4 个开场</summary>
          <p className="hint">
            打开样例后点击「开始推演」。可从回放跳到原片时间，逐项检查出手、选人、用点和伤害。
          </p>
          {Object.entries(fieldChecks).map(([id, v]) => (
            <a key={id} target="_blank" rel="noreferrer" href={'/?case=' + id}>
              <span>{v.edition}</span>
              {v.title} ↗
            </a>
          ))}
        </details>
        <div className="seg" role="group" aria-label="比对范围">
          {['完整事件', '只看决策'].map((v, i) => (
            <button
              key={v}
              className={decisionOnly === !!i ? 'active' : ''}
              aria-pressed={decisionOnly === !!i}
              onClick={() => {
                mode(!!i)
                set('')
                show(null)
              }}
            >
              {v}
            </button>
          ))}
        </div>
        {decisionOnly && (
          <p className="hint">
            只填我方主动普攻、战技、终结技和再现出手。忽略敌人、追击、受控强制技和秘技。回合内摸牌、强化准备并入最终出手，资源按实际出招前后记录。
          </p>
        )}
        <p className="hint">
          从开战起逐行记录，可只填角色和动作。粘贴表格或导入 CSV、TSV、JSON，记录仅在浏览器内处理。
        </p>
        {!data && (
          <div className="manual-status tip">
            <OperationStatus active={busy} progress={progress}>
              生成轨迹后即可比对
            </OperationStatus>
            {busy ? (
              <button className="cancel-run" onClick={cancel}>
                取消计算
              </button>
            ) : (
              <button type="button" className="primary verify-run" onClick={run}>
                运行一次并生成轨迹
              </button>
            )}
          </div>
        )}
        {data && data.report.n > 1 ? (
          <ReplayPicker
            state={choice}
            verify
            onChange={() => {
              set('')
              show(null)
            }}
          />
        ) : (
          <label>
            比对轨迹
            <select aria-label="比对轨迹" disabled>
              <option>
                {trace ? '首条 · 样本 1 · ' + trace.events.length + ' 次事件' : '尚未生成轨迹'}
              </option>
            </select>
          </label>
        )}
        <div className="tip">
          {cfg.encounter ? '实战模型' : '固定单靶'} ·{' '}
          {cfg.strategy === 'auto' ? '官方自动拟合' : '智能寻优'} · 种子 {cfg.seed}
        </div>
        <textarea
          rows={9}
          aria-label="实战记录"
          value={record}
          onChange={(e) => input(e.target.value)}
          placeholder={
            decisionOnly
              ? header + '\n停云,战技,丹恒,3,2,,,'
              : header + '\n停云,战技,,,2,,丹恒\n娜塔莎,普攻,,,3,,'
          }
        />
        <div className="row between wrap">
          <label className="secondary file">
            <FileUp size={16} />
            选择记录
            <input
              type="file"
              accept=".json,.csv,.tsv,.txt"
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (!f) return
                input('')
                if (f.size > 3e6) {
                  set('文件超过 3 MB，请截取开战后的部分记录')
                  return
                }
                try {
                  input(await f.text())
                } catch {
                  set('无法读取文件，请重新选择或粘贴文本')
                }
              }}
            />
          </label>
          <button disabled={!trace || !record.trim()} onClick={check} className="primary">
            开始比对
          </button>
        </div>
        {decisionOnly && trace && <DecisionReview events={trace.events} report={audit} />}
        {msg && (
          <p role="alert" className="warning">
            {msg}
          </p>
        )}
        {result && (
          <div className="fold" role="status" style={{ overflowWrap: 'anywhere' }}>
            <h3>
              {result.matched} / {result.total} 行吻合
            </h3>
            <p>{result.first ? '首次分歧在第 ' + result.first + ' 行' : '提供的字段均吻合'}</p>
            {result.diffs.length > 15 && (
              <p className="hint">以下列出前 15 处分歧。优先排查首个错位的事件。</p>
            )}
            {result.diffs.slice(0, 15).map((x) => (
              <p className="hint" key={x.index}>
                第 {x.index} 行　{x.reason}
              </p>
            ))}
          </div>
        )}
        <p className="hint">
          行动值（累计 AV）、能量和韧性的容差为 0.005。伤害、生命、损血与治疗容差为
          1，零值严格核对。无法观察的字段留空。
        </p>
        <button className="link" onClick={() => download('实战记录模板.csv', '\uFEFF' + header + '\n')}>
          <Download size={15} />
          下载当前模式的 CSV 表头
        </button>
        {cfg.encounter && !decisionOnly && (
          <p className="hint">
            敌方生命与韧性取本次事件结束后的剩余值。敌方出手也占一行，单敌角色列填“敌方”，多敌填“敌方
            1”等对应编号，动作填“敌方攻击”。受击损血只填扣除护盾后的生命损失。
          </p>
        )}
        <p className="hint">
          分位轨迹按总伤害选取，同分时按击杀耗时从长到短排序。实战与推演的随机结果独立，单条吻合率只反映已填字段。
        </p>
      </section>
      <div className="stack">
        <section className="card">
          <h2>
            <FlaskConical size={19} />
            当前验证范围
          </h2>
          <div className="tip">已对照部分公开视频的面板和跳字，尚无独立整场验证的还原率。</div>
          <ul className="notes">
            <li>
              <b>
                已收录 1.0 至 4.8 上线的内容。4.x
                已接入欢愉、忆灵、助战与联动。部分分段、自动选择、首领计时及伤害仍待实测，逐项限制见资料库。
              </b>
              按满级和已收录的强化后数值建模。星魂 E0 至 E6 可调，技能等级随星魂变化。
            </li>
            <li>
              <b>配速。</b>
              全精度推进剩余路程，终结技插入不占自然行动。窗口按左闭右开计算，恰好压线的行动排除，自然同刻暂按站位，单次群拉新归零者按拉前顺序处理。混合插队仍需实测。
            </li>
            <li>
              <b>固定单靶。</b>
              目标不出手，按预设的韧性状态比较同一时间窗的直伤。实战模型可另填各属性抗性和控制抵抗。
            </li>
            <li>
              <b>实战模型。</b>
              图鉴敌人按已录入的攻击方式和拟合顺序出手，每波至多 5
              名。支持削韧、击破、减益、净化、分摊、召唤物及部分额外行动。可选择单敌连续补位或 2 至 5
              名同时在场的敌人。全数击杀才算通过。
            </li>
            <li>
              <b>待核实项。</b>
              未覆盖完整关卡脚本、所有敌人被动、特殊阶段和全部出招分支。部分角色的强化循环、装备叠层和动态效果仍不完整。未知分段合并判暴，未核实削韧比例的多段攻击按末段总扣，可能影响达标率。
            </li>
            <li>
              <b>决策。</b>
              官方自动模式依据公开观察拟合。智能模式只在有限的候选手法中选择。固定单靶优先比较总直伤。实战模型用
              12
              条与报告分开的训练样本比较候选，先看击杀次数，再看全员存活次数，最后综合有效伤害与击杀时间。
            </li>
          </ul>
        </section>
        <section className="card">
          <h2>
            <BookOpen size={19} />
            研究依据
          </h2>
          <p className="hint">数字和公式的来源可逐项核对。公告只说明逻辑有调整。</p>
          <div className="sourceLinks">
            {[
              ['行动值与速度', 'https://hsr.keqingmains.com/misc/speed-guide/'],
              ['直伤计算', 'https://www.prydwen.gg/star-rail/guides/damage-formula'],
              ['自动战斗观察', 'https://wikiwiki.jp/star-rail/オート戦闘'],
              ['官方调整公告', 'https://hsr.hoyoverse.com/en-us/news/166468'],
              [
                '基础数值快照',
                'https://github.com/Mar-7th/StarRailRes/tree/03907e798b46f9eb109a1f882055cdf49ce3d374/index_min/cn',
              ],
            ].map(([t, url]) => (
              <a href={url} target="_blank" rel="noreferrer" key={t}>
                {t} ↗
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
