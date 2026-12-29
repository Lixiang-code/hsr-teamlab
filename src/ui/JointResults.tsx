import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Coins, Download, Square } from 'lucide-react'
import { character, type Config, type Member } from '../engine/model'
import type { GoldSpend } from '../engine/goldTypes'
import {
  jointConfig,
  jointRanks,
  jointWays,
  stateOf,
  type JointPreview,
  type JointReport,
  type JointStats,
  type Placement,
} from '../engine/jointRanking'
import { difference, type TeamGoal } from '../engine/teamRanking'
import { softTargets } from '../engine/budget'
import { fmt, stat, download, Modal } from './common'
import { Avatar, Hint } from './Symbols'
import { MemberDiff, priceLabel } from './GoldView'
import { Cards, Faces, Summary, PoolGoal, type PoolLoad } from './PoolReport'
import { Points, activeStage, scoreUnit, stageTitle } from './Stages'
import { budgetLabel } from './Budget'
import './joint.css'

const names = (team: Member[]) => team.map((m) => character(m.id).name).join(' / ')
const rate = (x: number) => stat(100 * x) + '%'
const signed = (x: number) => (x > 0 ? '+' : '') + stat(x)
function purchases(ids: string[], spend: GoldSpend[]) {
  return (
    spend
      .map(({ item, count }) => character(ids[item.slot]).name + ' ' + priceLabel(item, count))
      .join(' ＋ ') || '不加金'
  )
}
function planName(data: JointReport, item: Placement) {
  const team = data.teams[item.roster]
  if (item.path < 0) return item.state === 0 ? '原装 · 不加金' : '仅调整遗器'
  return purchases(
    team.input.team.map((m) => m.id),
    team.paths[item.path].spend,
  )
}
function value(s: JointStats, goal: TeamGoal, config: Config) {
  if (goal === 'damage300') return '300 行动值 ' + fmt(s.damage300)
  if (goal === 'survival') return '全员存活 ' + rate(s.alive)
  if (goal === 'zero') return '0T ' + rate(s.zero)
  if (s.score === null) return '通关 ' + rate(s.win)
  const stage = activeStage(config)
  return (
    <>
      {scoreUnit(stage)} <Points stage={stage} value={s.score} />
    </>
  )
}
function gain(data: JointReport, x: Placement, y: Placement, goal: TeamGoal) {
  const base = stateOf(data, y).stats
  const { delta, key } = difference(stateOf(data, x).stats, base, goal)
  if (!delta) return '持平'
  if (key === 'damage300')
    return (
      '300 行动值总伤 ' +
      (base.damage300 > 0 ? signed((delta / base.damage300) * 100) + '%' : signed(delta))
    )
  if (key === 'clearAV') return (delta > 0 ? '通关提前 ' : '通关延后 ') + stat(Math.abs(delta)) + ' 行动值'
  if (key === 'score') {
    const stage = activeStage(data.request.input)
    if (stage?.mode !== 'king' || !stage.hard) return scoreUnit(stage) + ' ' + signed(delta)
  }
  return (
    (key === 'zero' ? '0T 率' : key === 'alive' ? '存活率' : '通关率') +
    ' ' +
    signed(delta * 100) +
    ' 个百分点'
  )
}
function replaced(a: Member[], b: Member[]) {
  const lost = a.filter((x) => !b.some((y) => x.id === y.id))
  const added = b.filter((x) => !a.some((y) => x.id === y.id))
  return lost.length ? '换下 ' + names(lost) + '，换入 ' + names(added) : '四人保持不变'
}

export function JointProgress({
  goal,
  env,
  coins,
  latest,
  stop,
}: {
  goal: TeamGoal
  env: Config
  coins: number
  latest?: JointPreview
  stop: () => void
}) {
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  const lead = latest?.leading,
    progress = latest?.percent ?? 0
  return (
    <section className="pool-view joint-live pool-box" aria-label="联合求解进度">
      <div className="pool-line">
        <h2>{latest?.stage ?? '正在整理队伍和投入'}</h2>
        <span className="grow" />
        <strong>{progress}%</strong>
      </div>
      <progress max={100} value={progress} aria-label="联合求解完成度" />
      <small>
        {latest
          ? '已覆盖 ' + fmt(latest.completed) + ' 组配置 · 每组已计入 ' + fmt(latest.samples) + ' 场'
          : '最多投入 ' + coins + ' 金 · 正在准备全部合法四人队'}
      </small>
      {lead && (
        <div className="joint-leader" aria-live="polite">
          <small>暂时领先 · 以最终报告为准</small>
          <div className="pool-squad">
            {lead.ids.map((id) => (
              <div key={id}>
                <Avatar id={id} size={50} />
                <b>{character(id).name}</b>
              </div>
            ))}
          </div>
          <b>{purchases(lead.ids, lead.spend)}</b>
          <p>
            {value(lead.stats, goal, env)}
            {goal !== 'damage300' && ' · 300 行动值 ' + fmt(lead.stats.damage300)}
          </p>
        </div>
      )}
      <div className="pool-line">
        <small>自动完成全部配置。中途停止会保留候选设置。</small>
        <span className="grow" />
        <button className="secondary" onClick={stop}>
          <Square size={14} />
          停止求解
        </button>
      </div>
    </section>
  )
}

function JointDetail({
  data,
  choices,
  initial,
  goal,
  load,
  close,
}: {
  data: JointReport
  choices: Placement[]
  initial: Placement
  goal: TeamGoal
  load: PoolLoad
  close: () => void
}) {
  const [selected, pick] = useState(initial)
  const [tab, choose] = useState(0)
  const group = data.teams[selected.roster]
  const current = stateOf(data, selected)
  const free = choices.find((x) => x.cost === 0)!
  const options = free.state === 0 ? choices : [...choices, { ...free, state: 0, sameGear: 0, raw: 0 }]
  const path = group.paths[selected.path]
  const input = group.input
  const base = jointConfig(data, selected, 0)
  const cfg = jointConfig(data, selected)
  const stage = activeStage(cfg)
  const raw: Placement = { ...selected, state: selected.raw }
  const same: Placement = { ...selected, state: selected.sameGear }
  const variants: [string, number][] = [
    ['原装零金', 0],
    ['本队零金优选', free.state],
    ...(path
      ? ([
          ['仅加金', raw.state],
          ['同装零金', same.state],
          ['加金优选', selected.state],
        ] as [string, number][])
      : []),
  ]
  const ready = selected.state !== 0
  const ways = jointWays(group, choices, selected.cost)
  return (
    <Modal title="本队投入与配装" close={close} wide>
      <div className="gold-detail joint-detail">
        <div className="pool-line">
          <Faces team={cfg.team} />
          <b>{names(cfg.team)}</b>
        </div>
        <label>
          按本队试跑成绩选择投入
          <select
            aria-label="本队加金方案"
            value={selected.state}
            onChange={(e) => pick(options.find((x) => x.state === Number(e.target.value))!)}
          >
            {options.map((x) => (
              <option key={x.state} value={x.state}>
                {x.cost} 金 · {planName(data, x)}
              </option>
            ))}
          </select>
        </label>
        <div className="seg">
          {['收益拆分', '配装与行动', '关键金依据'].map((name, i) => (
            <button className={tab === i ? 'active' : ''} onClick={() => choose(i)} key={name}>
              {name}
            </button>
          ))}
        </div>
        {tab === 0 && (
          <>
            <p>
              相对本队零金优选，{gain(data, selected, free, goal)}。
              {path && '只看同一套遗器下的加金收益，' + gain(data, selected, same, goal) + '。'}
            </p>
            <div className="gold-measures">
              <table>
                <thead>
                  <tr>
                    <th>方案</th>
                    <th>300 行动值</th>
                    {current.stats.score != null && <th>{scoreUnit(stage)}</th>}
                    {cfg.encounter && !stage?.ratingTarget && (
                      <>
                        <th>0T</th>
                        <th>通关</th>
                        <th>通关行动值</th>
                      </>
                    )}
                    {cfg.encounter && <th>全员存活</th>}
                  </tr>
                </thead>
                <tbody>
                  {variants.map(([name, id]) => {
                    const s = group.states[id].stats
                    return (
                      <tr key={name}>
                        <th>{name}</th>
                        <td>{fmt(s.damage300)}</td>
                        {s.score != null && (
                          <td>
                            <Points stage={stage} value={s.score} />
                          </td>
                        )}
                        {cfg.encounter && !stage?.ratingTarget && (
                          <>
                            <td>{rate(s.zero)}</td>
                            <td>{rate(s.win)}</td>
                            <td>{s.clearAV == null ? '—' : stat(s.clearAV)}</td>
                          </>
                        )}
                        {cfg.encounter && <td>{rate(s.alive)}</td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {path && (
              <small>
                同装零金使用加金优选的遗器，去掉新增星魂和光锥。该笔投入共试了 {path.pairs.length}{' '}
                组前后配装。
              </small>
            )}
            {ways.size > 1 && (
              <details className="joint-ways">
                <summary>同队投入 {selected.cost} 金 · 各类最佳方案</summary>
                {[...ways].map(([kind, item]) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={item.state === selected.state}
                    onClick={() => pick(item)}
                  >
                    <b>{kind}</b>
                    <span>{planName(data, item)}</span>
                    <strong>{value(stateOf(data, item).stats, goal, cfg)}</strong>
                  </button>
                ))}
                <small>按本次目标排序，各方案使用各自入选的遗器。点一行查看收益拆分。</small>
              </details>
            )}
            <Summary row={{ config: cfg, stats: current.stats }} />
          </>
        )}
        {tab === 1 && (
          <>
            {ready ? (
              current.team.map((m, i) => <MemberDiff key={m.id} before={input.team[i]} after={m} />)
            ) : (
              <p>保留该队原有装备与星魂。</p>
            )}
            <div className="gold-measures">
              <table>
                <thead>
                  <tr>
                    <th>全程平均</th>
                    <th>行动</th>
                    <th>终结技</th>
                    <th>个人伤害</th>
                  </tr>
                </thead>
                <tbody>
                  {current.units.map((u, i) => (
                    <tr key={i}>
                      <th>{character(current.team[i].id).name}</th>
                      <td>{stat(u.turns)}</td>
                      <td>{stat(u.ults)}</td>
                      <td>{fmt(u.damage)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {tab === 2 && (
          <>
            {!data.request.investment.refit && <small>本批只测原遗器，未启用关键金换装。</small>}
            {path?.rules.length ? (
              path.rules.map((r, i) => (
                <article key={i} className="gold-change">
                  <b>
                    {r.title}
                    {r.lost ? ' · 本次换下' : ''}
                  </b>
                  <p>{r.note}</p>
                  <a href={r.source} target="_blank" rel="noreferrer">
                    查看依据 ↗
                  </a>
                </article>
              ))
            ) : (
              <p>本项未触发专门的关键金换装规则。</p>
            )}
            <small>
              {group.complete
                ? '本队所有投入均对照了全部候选遗器。'
                : '各投入均对照原装、共用备选和本身触发的关键换装。'}
            </small>
          </>
        )}
        <div className="row wrap">
          <button
            className="primary"
            onClick={() => load(cfg, ready ? { name: '本队原装零金', config: base } : undefined)}
          >
            {ready ? '与本队原装对照' : '采用这支队伍'}
          </button>
          <button
            className="secondary"
            onClick={() =>
              download(
                '组队与加金.json',
                JSON.stringify({ config: cfg, baseline: ready ? base : undefined }, null, 2),
              )
            }
          >
            导出配置
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function JointResults({
  data,
  back,
  load,
}: {
  data: JointReport
  back: () => void
  load: PoolLoad
}) {
  const [goal, setGoal] = useState(data.request.goal)
  const [cost, filter] = useState(-1)
  const [page, turn] = useState(0)
  const [details, show] = useState<Placement>()
  const ranks = useMemo(() => jointRanks(data, goal), [data, goal])
  const { winner, start, zero, pinned, tied, perTeam, boards } = ranks
  const best = stateOf(data, winner),
    cfg = jointConfig(data, winner)
  const base = stateOf(data, start)
  const selections = cost < 0 ? ranks.best : boards[cost]
  const pages = Math.ceil(selections.length / 5)
  const max = data.request.investment.coins
  const env = activeStage(cfg)
  const changed = start.roster !== winner.roster
  function setCost(n: number) {
    filter(n)
    turn(0)
  }
  const leaders: [string, Placement][] = [
    ['原装最优', start],
    ['零金优选', zero],
  ]
  for (let n = 1; n <= max; n++) if (boards[n][0]) leaders.push(['+' + n + ' 金', boards[n][0]])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])
  return (
    <section className="pool-view joint-report" aria-label="联合求解结果">
      <div className="pool-line">
        <button className="link" onClick={back}>
          <ChevronLeft size={15} />
          调整候选与预算
        </button>
        <span className="grow" />
        <button
          className="secondary"
          onClick={() =>
            download(
              '组队加金联合报告.json',
              JSON.stringify({ ...data, goal, ranking: ranks }, null, 2),
            )
          }
        >
          <Download size={15} />
          导出报告
        </button>
      </div>
      <article className="pool-box pool-best">
        <div>
          <div className="pool-line">
            <Coins size={18} />
            <h2>{winner.cost ? '预算内优选 · 投入 ' + winner.cost + ' 金' : '优先保留预算'}</h2>
          </div>
          <p className="pool-help">
            {env ? stageTitle(env) : cfg.encounter ? '自定义实战' : '固定单靶'} · 最多投入 {max} 金
          </p>
          <Cards row={{ config: cfg }} />
          <b>{planName(data, winner)}</b>
          <p>
            {replaced(base.team, best.team)}。与原装最优队相比，{gain(data, winner, start, goal)}。
          </p>
        </div>
        <div>
          <Summary row={{ config: cfg, stats: best.stats }} />
          <div className="pool-line">
            <button
              className="primary"
              onClick={() =>
                load(
                  cfg,
                  winner.state !== start.state || changed
                    ? { name: '原装最优四人', config: jointConfig(data, start) }
                    : undefined,
                )
              }
            >
              带到挑战 <ArrowRight size={15} />
            </button>
            <button className="secondary" onClick={() => show(winner)}>
              查看投入明细
            </button>
          </div>
        </div>
      </article>
      <div className="pool-line">
        <b>
          100% · {data.teams.length} 队 · {fmt(data.allocations)} 种加金分配
        </b>
        <Hint title="联合排名口径">
          <p>
            先列出每支合法队伍可以投入的全部终点，再按相同编号试跑。没有可加金项目的队伍仍参与零金比较。每一档单独选优，允许更换成员或改变第一金的去向。
          </p>
          <p>
            「原装最优」只比较加入候选时的配装。「零金优选」还可采用本批关键金触发的免费换装。预算内持平先选花费较低者。站位按候选顺序，不另排全排列。
          </p>
          <p>
            所有完整配置各试两场，再按剩余时间均衡补样。队伍和加金分配全部覆盖，未遍历全部可能的遗器。
          </p>
        </Hint>
        <span className="grow" />
        <PoolGoal
          input={cfg}
          goal={goal}
          change={(g) => {
            setGoal(g)
            setCost(-1)
          }}
        />
      </div>
      <small>
        本机 · {budgetLabel(data.budget)} · {fmt(data.configurations)} 组配置 × {fmt(data.samples)} 场 ·
        用时 {stat(data.elapsedMs / 1000)} 秒。切换目标使用本批结果。
      </small>
      {(tied > 1 || data.samples < softTargets.study) && (
        <p className="pool-note">
          {tied > 1 ? tied + ' 支队伍并列。' : ''}
          {data.samples < softTargets.study ? '每组样本较少，建议缩小投入范围再复核。' : ''}
        </p>
      )}
      {changed && (
        <p className="pool-note">
          如果固定原装最优四人，加金后本队最佳为{planName(data, pinned)}。联合选择相比之下
          {gain(data, winner, pinned, goal)}。
        </p>
      )}
      <div className="joint-boards">
        {leaders.map(([label, item]) => {
          const s = stateOf(data, item)
          return (
            <button key={label} onClick={() => show(item)}>
              <b>{label}</b>
              <Faces team={s.team} />
              <span>
                {names(s.team)}
                <small>{planName(data, item)}</small>
              </span>
              <strong>{value(s.stats, goal, cfg)}</strong>
              <ChevronRight size={15} />
            </button>
          )
        })}
      </div>
      {!boards[max].length && (
        <small>勾选范围内没有恰好投入 {max} 金的合法方案，已保留更低费用。</small>
      )}
      {data.teams.some((t) => !t.complete) && (
        <small>
          换装较多的队伍，额外交叉一套通过前两场选出的共用备选，仍保留所有加金终点及其直接触发的换装。
        </small>
      )}
      {!!data.warnings.length && (
        <details>
          <summary>本次适用范围 · {data.warnings.length} 项</summary>
          {data.warnings.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </details>
      )}
      <div className="pool-line">
        <h2>各队最优分配</h2>
        <span className="grow" />
        <div className="seg" role="group" aria-label="投入档位排名">
          {[-1, ...boards.map((_, i) => i)].map((n) => (
            <button
              key={n}
              className={cost === n ? 'active' : ''}
              disabled={n >= 0 && !boards[n].length}
              onClick={() => setCost(n)}
            >
              {n < 0 ? '预算内' : n === 0 ? '零金' : '+' + n + ' 金'}
            </button>
          ))}
        </div>
      </div>
      <div className="pool-box pool-list">
        {selections.slice(page * 5, page * 5 + 5).map((item, j) => {
          const s = stateOf(data, item)
          return (
            <button key={item.roster} className="pool-rank" onClick={() => show(item)}>
              <strong>{page * 5 + j + 1}</strong>
              <Faces team={s.team} />
              <span>
                <b>{names(s.team)}</b>
                <small>{planName(data, item)}</small>
              </span>
              <span>
                <b>{value(s.stats, goal, cfg)}</b>
                <small>
                  {goal === 'damage300'
                    ? '全员存活 ' + rate(s.stats.alive)
                    : '300 行动值 ' + fmt(s.stats.damage300)}
                </small>
              </span>
              <ChevronRight size={15} />
            </button>
          )
        })}
      </div>
      {pages > 1 && (
        <div className="pool-line pool-paging">
          <button className="secondary" disabled={!page} onClick={() => turn(page - 1)}>
            上一页
          </button>
          {page + 1} / {pages}
          <button className="secondary" disabled={page + 1 === pages} onClick={() => turn(page + 1)}>
            下一页
          </button>
        </div>
      )}
      {details && (
        <JointDetail
          data={data}
          initial={details}
          choices={perTeam[details.roster]}
          goal={goal}
          close={() => show(undefined)}
          load={load}
        />
      )}
    </section>
  )
}
