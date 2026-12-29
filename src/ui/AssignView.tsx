import { BudgetSelect, useBudget, budgetLabel } from './Budget'
import { useState, useMemo } from 'react'
import { useStudyWorker } from './useStudyWorker'
import { Play, Square, Download, ArrowRight } from 'lucide-react'
import { coneName } from './ConeFit'
import { assignmentGroups } from '../engine/assignmentGroups'
import type { AssignmentRequest } from '../engine/assignment'
import { getStage } from '../engine/stages'
import { character, type Config } from '../engine/model'
import { demoBase, asConfig, gradedPresets } from '../engine/choices'
import { fmt, stat, download } from './common'
import { sharedKnightGoal, StageInfo } from './Stages'

const modes = { king: '异相仲裁', pf: '虚构叙事', as: '末日幻影' }

type Team = { name: string; config: Config }
const summary = (c: Config) => c.team.map((m) => character(m.id).name).join(' / ')
export function AssignView({
  input,
  saved,
  load,
}: {
  input: Config
  saved: Team[]
  load: (cfg: Config) => void
}) {
  const [groupId, select] = useState(() => {
    const peak = getStage(input.encounter?.challenge)?.peak
    const key =
      new URLSearchParams(location.search).get('group') ??
      (peak ? 'peak-' + peak.period + '-knights' : 'pf-2028-4')
    return assignmentGroups.find((x) => x.id === key)?.id ?? assignmentGroups[0].id
  })
  const group = assignmentGroups.find((x) => x.id === groupId)!
  const knights = group.mode === 'king'
  const stages = group.nodes.map((n) => getStage(n.id)!)
  const goal = sharedKnightGoal(stages)
  const points = (n: number, digits = 1) => fmt(n, digits) + (knights ? ' 星' : ' 分')
  const [choices, choose] = useState<Record<string, string>>({})
  const decisions = useMemo(gradedPresets, [])
  const teams: Team[] = useMemo(
    () => [
      { name: '当前队伍', config: input },
      ...[
        'elation',
        'herta',
        'break',
        'fei',
        'cast',
        'kafka',
        'luna',
        'argenti',
        'sunday',
        'rin',
        'welt',
      ].map((key) => {
        const d = decisions.find((x) => x.key === key)!
        const config = asConfig(demoBase(), d.options[0])
        return { name: '示例 · ' + character(config.team[0].id).name, config }
      }),
      ...saved,
    ],
    [input, decisions, saved],
  )
  const [selected, pick] = useState(() => {
    const examples = [1, 2, 3]
    if (!knights) return examples
    // 从仲裁页带来的队伍优先，默认不再用相同阵容的示例重复试跑。
    const roster = (i: number) =>
      teams[i].config.team
        .map((m) => m.id)
        .sort()
        .join(',')
    return [0, ...examples.filter((i) => roster(i) !== roster(0))]
  })
  const budget = useBudget()
  const { assignment: result, busy, error, clear: reset, stop, submit, progress } = useStudyWorker()
  function start() {
    if (busy) return
    reset()
    const request: AssignmentRequest = {
      group: groupId,
      teams: selected.map((j) => teams[j].config),
      choices: group.nodes.map((n) => choices[n.id] ?? null),
      seed: input.seed,
    }
    submit({ assignment: request }, budget)
  }
  const active = selected.map((i) => teams[i])
  return (
    <section className="laboratory">
      <section className="lab-card">
        <h2>{knights ? '异相仲裁 · 三骑士分队' : '选择赛期和节点增益'}</h2>
        <div className="lab-row">
          <label>
            挑战赛期
            <select
              aria-label="挑战赛期"
              disabled={busy}
              value={group.id}
              onChange={(e) => {
                reset()
                select(e.target.value)
                choose({})
              }}
            >
              {Object.entries(modes).map(([mode, title]) => (
                <optgroup key={mode} label={title}>
                  {assignmentGroups
                    .filter((x) => x.mode === mode)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {title} · {x.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        <div className="stage-goals" aria-label="本期目标">
          {knights ? (
            <>
              <b>三队合计最高 9 星</b>
              <span>每关最多 3 星</span>
              <span>各关独立计时</span>
              {goal && <div>{goal}</div>}
            </>
          ) : (
            <>
              <b>{group.nodes.length} 队总分</b>
              {group.starThresholds.map((n, i) => (
                <span key={i}>
                  {i + 1} 星 ≥ {fmt(n)}
                </span>
              ))}
              {group.prismaticThreshold != null && <span>虹星 ≥ {fmt(group.prismaticThreshold)}</span>}
            </>
          )}
        </div>
        <div className="scenario-grid">
          {group.nodes.map((n, i) => {
            const s = stages[i]
            return (
              <div className="stage-picker" key={n.id}>
                {!knights && <b>{s.name}</b>}
                <StageInfo
                  stage={s}
                  sharedGoal={!!goal}
                  choice={choices[n.id]}
                  label={'节点 ' + (i + 1) + ' 增益'}
                  disabled={busy}
                  select={(key) => {
                    reset()
                    choose({ ...choices, [n.id]: key })
                  }}
                />
              </div>
            )
          })}
        </div>
      </section>
      <section className="lab-card">
        <h2>候选队伍</h2>
        <p>
          选择 {group.nodes.length} 至 5
          支完整队伍，可使用当前队伍、已保存方案和示例。角色与单份光锥互斥。遇到冲突会试同档备选，保留固定和手选光锥。
        </p>
        <div className="team-choices">
          {teams.map(({ name, config }, i) => (
            <label key={i} className="team-choice">
              <input
                type="checkbox"
                disabled={busy || (selected.length >= 5 && !selected.includes(i))}
                checked={selected.includes(i)}
                onChange={(e) => {
                  reset()
                  pick(e.target.checked ? [...selected, i] : selected.filter((j) => j !== i))
                }}
              />
              <span>
                <b>{name}</b>
                <small>{summary(config)}</small>
              </span>
            </label>
          ))}
        </div>
        <p>
          {'seconds' in budget
            ? '各队在每个节点先试跑 2 场。有余量时独立初筛，再等量复核。所有节点共享预算，少于 8 组最多再用 2 秒补足。'
            : '每队每节点初筛 2 场，入选组合另跑 1,000 组复核。'}
          采用拟合自动，星级受关卡机制近似和样本量影响。
        </p>
        <div className="lab-row">
          <BudgetSelect onChange={reset} unit="组" kind="assign" />
          {busy ? (
            <button className="secondary" onClick={stop}>
              <Square size={14} />
              停止分队
            </button>
          ) : (
            <button className="primary" disabled={selected.length < group.nodes.length} onClick={start}>
              <Play size={14} />
              开始分队
            </button>
          )}
          <span role="status">
            {busy
              ? progress
              : selected.length +
                ' 支候选 · ' +
                group.nodes.length +
                (knights ? ' 个骑士关' : ' 个节点')}
          </span>
        </div>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
      </section>
      {result && (
        <section className="lab-report" aria-label="分队结果">
          <div className="row between wrap">
            <h2>
              {result.verificationSamples ? '复核' : '初筛'}
              {knights ? '总星数' : '总分'} {points(result.totals.mean)}
            </h2>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                download('分队复核-' + group.id + '.json', JSON.stringify(result, null, 2))
              }
            >
              <Download size={14} />
              导出分队
            </button>
          </div>
          {result.budget && (
            <p>
              本机 · {budgetLabel(result.budget, '组')} · 实际耗时{' '}
              {fmt((result.elapsedMs ?? 0) / 1000, 2)} 秒 · 共 {result.simulations} 场
            </p>
          )}
          <p className={result.verificationSamples ? '' : 'warning'}>{result.reason}</p>
          {result.totals.samples.length < 8 && (
            <p className="warning">补足后仍不足 8 组，建议增加预算复核达成率。</p>
          )}
          <p>
            最小 {points(result.totals.min, 0)} · 中位 {points(result.totals.median)} · 最大{' '}
            {points(result.totals.max, 0)}
          </p>
          <div className="lab-crew">
            {result.stars.map((x) => (
              <span key={x.stars}>
                {knights ? '至少 ' + x.stars + ' 星' : x.stars + ' 星 ≥ ' + fmt(x.threshold)}　
                {stat(100 * x.rate)}%
              </span>
            ))}
            {result.prismatic && (
              <span>
                虹星 ≥ {fmt(result.prismatic.threshold)}　{stat(100 * result.prismatic.rate)}%
              </span>
            )}
          </div>
          {result.assignment.map((r) => (
            <article key={r.nodeId} className="lab-candidate">
              <b>
                {getStage(r.nodeId)?.name} · {points(r.meanScore)}
              </b>
              <p>
                {summary(r.config)}　·　前 300 行动值 {fmt(r.damage300)}
              </p>
              {r.config.team.map((m, i) => {
                const previous = active[r.teamIndex].config.team[i]
                if (m.cone === previous.cone) return null
                return (
                  <p key={m.id}>
                    {character(m.id).name} · {coneName(previous.cone)} → {coneName(m.cone)} · 叠影 {m.rank}
                  </p>
                )
              })}
              <p>{r.reason}</p>
              {r.coneTrials && (
                <details>
                  <summary>光锥分配对照 · {r.coneTrials.length} 套</summary>
                  <p>
                    只列出与输入不同的光锥。各套在本关分别试跑 {result.pilotSamples}{' '}
                    场，整套推荐还需满足其他节点的占用。
                  </p>
                  {r.coneTrials.map((trial, index) => (
                    <p key={index}>
                      <b>
                        {trial.selected ? '已选 · ' : ''}
                        {points(trial.meanScore)}
                      </b>
                      {' · '}
                      {trial.changes
                        .map((m) => character(m.id).name + '换「' + coneName(m.cone) + '」叠影 ' + m.rank)
                        .join('、') || '沿用输入'}
                    </p>
                  ))}
                </details>
              )}
              <div className="row wrap">
                <button className="link" onClick={() => load(r.config)}>
                  载入该队复核 <ArrowRight size={14} />
                </button>
                <button
                  className="link"
                  onClick={() =>
                    download(r.nodeId + '.json', JSON.stringify({ config: r.config }, null, 2))
                  }
                >
                  导出单队
                </button>
              </div>
            </article>
          ))}
          <details>
            <summary>{knights ? '查看各队初筛星数' : '查看初筛分数'}</summary>
            <p>每格列出该节点独立试装的最佳先导成绩。整套推荐按同一组可用角色与光锥分配。</p>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>候选</th>
                    {group.nodes.map((x, i) => (
                      <th key={x.id}>
                        {knights ? '骑士 ' : '节点 '}
                        {i + 1}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.matrix.map((line, i) => (
                    <tr key={i}>
                      <td>{active[i].name}</td>
                      {line.map((x, j) => (
                        <td key={j}>{x ? points(x.meanScore) : '—'}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}
    </section>
  )
}
