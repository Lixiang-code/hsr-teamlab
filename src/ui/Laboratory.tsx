import { memberCode } from './investment'
import { BudgetSelect, useBudget, budgetLabel } from './Budget'
import { useMemo, useState } from 'react'
import { useStudyWorker } from './useStudyWorker'
import { ArrowRight, Download, Play, Plus, Square } from 'lucide-react'
import {
  effectOptions,
  asConfig,
  currentOptions,
  preselected,
  gradedPresets,
  demoBase,
  type Decision,
} from '../engine/choices'
import { getStage } from '../engine/stages'
import { stageSetup } from '../engine/stageSetup'
import { version, character, resolve, type Config } from '../engine/model'
import type { SearchResult, Scenario, Goal, Candidate } from '../engine/search'
import { activeStage, Environment, Points, scoreUnit, stageTitle } from './Stages'
import { stat, fmt, download } from './common'
import { coneName } from './ConeFit'

const query = new URLSearchParams(location.search)
const goals: Record<Goal, string> = {
  damage300: '前 300 行动值总伤',
  progress: '关卡得分与通关',
  total: '全程有效伤害',
  survival: '全员存活率',
  personal: '比较位个人伤害',
}
const display = (x: number | null) => (x === null ? '—' : stat(x))
const sign = (x: number) => (x > 0 ? '+' : '') + stat(x)
const perc = (x: number) => stat(x * 100) + '%'
const methods = {
  exRank: '奇缘星魂',
  relic: '定位与遗器',
  cone: '仅换光锥',
  spend: '一魂或光锥',
  position: '相邻站位',
}
type Props = { input: Config; load: (config: Config, base?: { name: string; config: Config }) => void }
function metrics(x: Candidate) {
  const d = x.diff
  if (!d) return '固定基准'
  const rate = d.field === 'win' || d.field === 'alive',
    step = d.field === 'score'
  const label = rate ? (d.field === 'win' ? '通关率' : '全员存活率') : step ? '得分' : '均伤'
  const diff = rate
    ? sign(100 * d.mean) + ' 个百分点'
    : step
      ? sign(d.mean)
      : d.percent !== null
        ? sign(d.percent) + '%'
        : fmt(d.mean, 1)
  return (
    label +
    ' ' +
    diff +
    '　' +
    d.better +
    ' 胜 ' +
    d.worse +
    ' 负' +
    (d.margin != null && Math.abs(d.mean) <= d.margin ? ' · 方向未定' : '') +
    (d.both ? ' · 同通关 ' + d.both + ' 对，平均节省 ' + display(d.saved) + ' 行动值' : '')
  )
}
function ResultView({ result, load }: { result: SearchResult; load: Props['load'] }) {
  return (
    <section className="lab-report" aria-label="求解结果">
      <div className="row between wrap">
        <h2>按{goals[result.goal]}比较</h2>
        <button
          type="button"
          className="secondary"
          onClick={() => download('多环境取舍-' + version + '.json', JSON.stringify(result, null, 2))}
        >
          <Download size={14} />
          导出全部结果
        </button>
      </div>
      {result.budget && (
        <p>
          本机 · {budgetLabel(result.budget)} · 实际耗时 {fmt((result.elapsedMs ?? 0) / 1000, 2)} 秒 ·{' '}
          {result.results.length} 个环境共享预算
        </p>
      )}
      {result.budget && 'seconds' in result.budget && result.results[0].rows[0].n < 12 && (
        <p className="warning">
          每项已完成 {result.results[0].rows[0].n} 场，补足后仍不足 12 场，建议增加预算验证小差距。
        </p>
      )}
      {result.screeningSkipped && (
        <p className="warning">剩余时间不足以完成独立初筛，已用同号样本比较所有方案。</p>
      )}
      {result.results.length > 1 && (
        <div className="lab-overview">
          <h3>不同环境的首选</h3>
          {result.results.map((r, i) => (
            <div key={i}>
              <span>{stageTitle(getStage(r.stage))}</span>
              <b>{r.rows[0].label}</b>
              <small>{r.rows[0].index === 0 ? '基准领先或并列' : metrics(r.rows[0])}</small>
            </div>
          ))}
        </div>
      )}
      <p className="hint">
        每个环境单独排序。胜负按同号样本计算，连续指标配对差的约 95%
        区间含零时标为方向未定。小样本不保证全局最优。
      </p>
      {result.results.map((group, i) => {
        const base = group.rows.find((x) => !x.index)!
        const stage = group.stage === 'current' ? activeStage(base.config) : getStage(group.stage)
        const unit = scoreUnit(stage)
        const winner = group.rows[0]
        const preferShort = group.rows.slice().sort((x, y) => y.damage300 - x.damage300)[0]
        const preferLong = group.rows.slice().sort((x, y) => y.total - x.total)[0]
        return (
          <div className="result-stage" key={i}>
            <h3>
              {stageTitle(stage)}　
              {
                stage?.choices?.find(
                  (x) =>
                    x.key ===
                    (base.config.encounter?.challengeChoice ?? group.choice ?? stage.choices?.[0]?.key),
                )?.name
              }
            </h3>
            <div className="lab-best">
              本组排首位　<b>{winner.label}</b>　·　{winner.n} 场 / 方案
            </div>
            {preferShort.index !== preferLong.index && (
              <p className="lab-split">
                两个窗口的排序不同。前 300 行动值领先的是{preferShort.label}，全程均伤领先的是
                {preferLong.label}。
              </p>
            )}
            {group.rows.map((r) => (
              <article key={r.index} className="lab-candidate">
                <div className="row between wrap">
                  <b>{r.label}</b>
                  <span>{metrics(r)}</span>
                </div>
                <dl>
                  {unit && (
                    <div>
                      <dt>{unit}</dt>
                      <dd>
                        <Points value={r.score} stage={stage} />
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>前 300 行动值</dt>
                    <dd>{fmt(r.damage300)}</dd>
                  </div>
                  <div>
                    <dt>全程均伤</dt>
                    <dd>{fmt(r.total)}</dd>
                  </div>
                  <div>
                    <dt>通关率</dt>
                    <dd>{r.config.encounter ? perc(r.win) : '—'}</dd>
                  </div>
                  <div>
                    <dt>通关行动值</dt>
                    <dd>{display(r.clearAV)}</dd>
                  </div>
                  <div>
                    <dt>全员存活</dt>
                    <dd>{perc(r.alive)}</dd>
                  </div>
                  <div>
                    <dt>首次击破行动值</dt>
                    <dd>{display(r.breakAV)}</dd>
                  </div>
                  <div>
                    <dt>比较位均伤</dt>
                    <dd>{fmt(r.personal)}</dd>
                  </div>
                  <div>
                    <dt>回合 / 终结技</dt>
                    <dd>
                      {stat(r.turns)} / {stat(r.ults)}
                    </dd>
                  </div>
                  <div>
                    <dt>场均击杀</dt>
                    <dd>{stat(r.kills)}</dd>
                  </div>
                </dl>
                <div className="row wrap">
                  <button
                    className="link"
                    onClick={() =>
                      load(r.config, r.index ? { name: base.label, config: base.config } : undefined)
                    }
                  >
                    {r.index ? '载入这对配置' : '载入基准队伍'} <ArrowRight size={14} />
                  </button>
                  {!!r.index && (
                    <button
                      className="link"
                      onClick={() =>
                        download(
                          '求解对照-' + group.stage + '-' + r.index + '.json',
                          JSON.stringify({ config: r.config, baseline: base.config }, null, 2),
                        )
                      }
                    >
                      导出对照
                    </button>
                  )}
                </div>
              </article>
            ))}
            {!!group.screened.length && (
              <p>初筛停止　{group.screened.map((s) => s.label).join('、')}。初筛结果不混入复核。</p>
            )}
            <p className="hint">
              {group.pilotSamples && <>独立初筛每套 {group.pilotSamples} 场。 </>}共 {group.simulations}{' '}
              场，另计智能策略训练。每场同时读两段伤害，短窗口与提前结束均不补算。通关和首次击破行动值
              仅对达成样本求均值。
            </p>
          </div>
        )
      })}
    </section>
  )
}
export function Laboratory({ input, load }: Props) {
  const recipes = useMemo(query.get('fixed') === '1' ? preselected : gradedPresets, [])
  const initial = recipes.find((x) => x.key === query.get('decision')) ?? recipes[0]
  const firstStage = getStage(query.get('stage') ?? undefined)
  const [recipe, choose] = useState(
    query.get('decision') === 'user'
      ? 'user'
      : query.get('decision') === 'effects'
        ? 'effects'
        : initial.key,
  )
  const [slot, setSlot] = useState(0),
    [kind, setKind] = useState<keyof typeof methods>('cone')
  const [scenes, stages] = useState<Scenario[]>(() =>
    firstStage
      ? [
          {
            stage: firstStage.id,
            choice: firstStage.choices?.find((x) => x.key === query.get('choice'))?.key,
          },
        ]
      : [{ stage: 'avg-moc' }, { stage: 'avg-pf' }],
  )
  const [goal, setGoal] = useState<Goal>('damage300')
  const budget = useBudget()
  const [prune, screen] = useState(true),
    [strategy, selectStrategy] = useState<Config['strategy']>('auto')
  const { progress, busy, error, fail, result, clear, stop, submit } = useStudyWorker()
  const own = recipe === 'user',
    effects = recipe === 'effects'
  const draft = useMemo(() => {
    try {
      return {
        decision: effects
          ? effectOptions(input, scenes[0].stage, scenes[0].choice)
          : own
            ? currentOptions(input, slot, kind)
            : recipes.find((x) => x.key === recipe)!,
      }
    } catch (e) {
      return { warning: (e as Error).message }
    }
  }, [recipe, slot, kind, input, scenes])
  const base = { ...(own || effects ? input : { ...input, seed: 2026, sp: 3 }), strategy }
  const d = draft.decision
  function run() {
    if (busy || !d) return
    clear()
    const markers = scenes.map((s) =>
      [s.stage, s.choice ?? getStage(s.stage)?.choices?.[0]?.key ?? ''].join('/'),
    )
    if (new Set(markers).size !== markers.length) {
      fail('有重复的挑战环境，请改选关卡或增益。')
      return
    }
    submit({ decision: d, scenes, input: base, goal, prune }, budget)
  }
  function add() {
    const next = ['avg-as', 'avg-king', 'avg-pf', 'avg-moc', 'current'].find((k) =>
      scenes.every((s) => s.stage !== k),
    )!
    clear()
    stages([...scenes, { stage: next }])
  }
  function bring(stage: Scenario) {
    try {
      const c =
        own || effects
          ? base
          : asConfig(stage.stage === 'current' ? base : { ...demoBase(), strategy }, d!.options[0])
      load({
        ...(stage.stage === 'current' ? c : stageSetup(c, stage.stage, stage.choice)),
        samples: base.samples,
      })
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <div className="laboratory">
      <section className="lab-card">
        <div className="row between wrap">
          <h2>选择取舍</h2>
          <a href="/?view=evidence" target="_blank" rel="noreferrer">
            查看固定对照 ↗
          </a>
        </div>
        <div className="lab-row">
          <label>
            比较方案
            <select
              disabled={busy}
              aria-label="比较方案"
              value={recipe}
              onChange={(e) => {
                clear()
                choose(e.target.value)
                if (e.target.value === 'effects') {
                  const use = scenes.find((s) => (getStage(s.stage)?.choices?.length ?? 0) > 1)
                  stages([
                    use ??
                      (input.encounter?.challenge &&
                      getStage(input.encounter.challenge)?.choices?.length
                        ? { stage: 'current' }
                        : { stage: 'king-48-normal' }),
                  ])
                }
              }}
            >
              <option value="user">我的队伍 · 单项调整</option>
              <option value="effects">我的队伍 · 关卡增益</option>
              {recipes.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          {own && (
            <>
              <label>
                比较队员
                <select
                  disabled={busy}
                  value={slot}
                  onChange={(e) => {
                    clear()
                    setSlot(+e.target.value)
                  }}
                >
                  {input.team.map((m, i) => (
                    <option key={i} value={i}>
                      {character(m.id).name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                调整内容
                <select
                  disabled={busy}
                  value={kind}
                  onChange={(e) => {
                    clear()
                    setKind(e.target.value as keyof typeof methods)
                  }}
                >
                  {Object.entries(methods).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
        {draft.warning && <p className="warning">{draft.warning}</p>}
        {d && (
          <>
            <p>
              {d.why}{' '}
              <a href={d.source} target="_blank" rel="noreferrer">
                参考资料 ↗
              </a>
            </p>
            <p className="lab-crew">
              {d.options[0].team.map((m, j) => (
                <span key={j} className={j === d.slot ? 'slot' : ''}>
                  {j + 1}　{character(m.id).name}
                </span>
              ))}
            </p>
            <div className="option-tiles">
              {d.options.map((o, i) => {
                const m = o.team[d.slot],
                  u = resolve(m)
                return effects ? (
                  <article key={i} className="lab-effect-card">
                    <b>{i ? o.label : '基准 · ' + o.label}</b>
                    <p>{o.detail}</p>
                  </article>
                ) : (
                  <details key={i}>
                    <summary>
                      <b>{i ? o.label : '基准 · ' + o.label}</b>
                      <small>
                        {stat(u.spd)} 速 · {coneName(m.cone)} {m.rank} 叠
                      </small>
                    </summary>
                    <p>{o.detail}</p>
                    {o.team.map((x, j) => (
                      <p key={j}>
                        {character(x.id).name} · {memberCode(x)}
                        {x.exRank ? ' · 奇缘' : ''} · {stat(resolve(x).spd)} 速 · {coneName(x.cone)} 叠
                        {x.rank} · {x.relicFit?.grade ?? '手填'}
                      </p>
                    ))}
                  </details>
                )
              })}
            </div>
          </>
        )}
      </section>
      <section className="lab-card">
        <div className="row between wrap">
          <h2>挑战环境</h2>
          <button className="secondary" onClick={add} disabled={busy || effects || scenes.length >= 4}>
            <Plus size={14} />
            增加环境
          </button>
        </div>
        <p>
          {effects
            ? '选择一个赛期关卡，按当前队伍逐个比较增益。'
            : '选择赛期节点或按当期关卡校准的通用假想敌。每个环境使用同一组候选，最多四个环境。通用靶不带赛期增益。'}
        </p>
        <div className="scenario-grid">
          {scenes.map((s, i) => (
            <div key={i}>
              <Environment
                input={base}
                scene={s}
                disabled={busy}
                index={i}
                remove={
                  scenes.length > 1
                    ? () => {
                        clear()
                        stages(scenes.filter((_, j) => i !== j))
                      }
                    : undefined
                }
                change={(v) => {
                  clear()
                  stages(scenes.map((prev, j) => (j === i ? v : prev)))
                }}
              />
              <button className="link" disabled={busy || (!own && !d)} onClick={() => bring(s)}>
                带{own ? '我的' : '基准'}队伍单独推演 <ArrowRight size={14} />
              </button>
            </div>
          ))}
        </div>
      </section>
      <section className="lab-card">
        <div className="lab-row">
          <label>
            排序目标
            <select
              disabled={busy}
              value={goal}
              onChange={(e) => {
                clear()
                setGoal(e.target.value as Goal)
              }}
            >
              {Object.entries(goals).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            出招策略
            <select
              disabled={busy}
              value={strategy}
              onChange={(e) => {
                clear()
                selectStrategy(e.target.value as Config['strategy'])
              }}
            >
              <option value="auto">官方自动拟合</option>
              <option value="smart">智能寻优</option>
            </select>
          </label>
          <BudgetSelect onChange={clear} kind="study" />
          {d && d.options.length >= 4 && (
            <label className="lab-check">
              <input
                type="checkbox"
                checked={prune}
                disabled={busy}
                onChange={(e) => {
                  clear()
                  screen(e.target.checked)
                }}
              />
              独立初筛
            </label>
          )}
        </div>
        <p>
          {'seconds' in budget
            ? '所有方案与环境共享预算。每项试跑 2 场后等量追加。到时若每项少于 12 场，最多再用 2 秒补足。'
            : '每个入选方案在每个环境固定复核 1,000 场。'}
          {d && d.options.length >= 4 && prune && '独立初筛每项 2 场，保留基准、首位备选和并列项。'}
          智能训练和初筛都计入限时。不同环境分别排序。
        </p>
        <div className="row wrap">
          {busy ? (
            <button className="secondary" onClick={stop}>
              <Square size={14} />
              停止
            </button>
          ) : (
            <button type="button" className="primary" onClick={run} disabled={!d}>
              <Play size={14} />
              开始求解
            </button>
          )}
          <span role="status">
            {progress ||
              (!d
                ? '请调整候选'
                : result
                  ? '复核完成'
                  : d.options.length + ' 套候选 · ' + scenes.length + ' 个环境 · 点击后在本机运行')}
          </span>
        </div>
        {error && (
          <p role="alert" className="warning">
            {error}
          </p>
        )}
      </section>
      {result && <ResultView result={result} load={load} />}
      <p className="hint">
        固定案例用于比较常见取舍。换人会同时换上该位置的推荐装备。手填面板保留原设定。奇缘星魂只在明确启用的战斗配置中生效。模型近似和样本波动可能改变排序。
      </p>
    </div>
  )
}
