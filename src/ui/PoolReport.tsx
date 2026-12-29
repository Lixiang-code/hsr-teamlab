import { useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Download, Trophy } from 'lucide-react'
import { character, resolve, type Config, type Member } from '../engine/model'
import { battleLimit } from '../engine/stages'
import type { TeamGoal } from '../engine/teamStudy'
import { availableGoals } from '../engine/poolTeams'
import type { PoolResult } from '../engine/poolSearch'
import { roleFor } from '../engine/relicPlans'
import { softTargets } from '../engine/budget'
import { memberCode } from './investment'
import { activeStage, Points, scoreUnit, stageTitle } from './Stages'
import { budgetLabel } from './Budget'
import { coneName } from './ConeFit'
import { Avatar, Hint } from './Symbols'
import { download, fmt, Modal, stat } from './common'

export type PoolLoad = (config: Config, baseline?: { name: string; config: Config }) => void
type Row = PoolResult['teams'][number]
type Ranking = PoolResult['rankings'][number]
type Change = Ranking['versusBase'][number]
const goals: Record<TeamGoal, string> = {
  damage300: '前 300 行动值总伤',
  progress: '关卡成绩与通关',
  zero: '0T 通关率',
  survival: '全员存活率',
}
const percent = (v: number) => stat(v * 100) + '%'
const av = (v: number | null) => (v == null ? '—' : stat(v) + ' 行动值')
const names = (team: Member[]) => team.map((x) => character(x.id).name).join(' / ')
const tactics = (c: Config) =>
  c.encounter?.techniques?.map((id) => character(id).name).join('、') || '无'
const signed = (n: number) => (n > 0 ? '+' : '') + stat(n)
function stageName(config: Config) {
  const stage = activeStage(config)
  return stage ? stageTitle(stage) : config.encounter ? '自定义实战' : '固定单靶'
}

export function PoolGoal({
  input,
  goal,
  change,
  disabled = false,
}: {
  input: Config
  goal: TeamGoal
  change: (goal: TeamGoal) => void
  disabled?: boolean
}) {
  return (
    <label className="pool-goal">
      优先比较
      <select
        aria-label="队伍排序目标"
        disabled={disabled}
        value={goal}
        onChange={(e) => change(e.target.value as TeamGoal)}
      >
        {availableGoals(input).map((v) => (
          <option key={v} value={v}>
            {goals[v]}
          </option>
        ))}
      </select>
    </label>
  )
}

function metric(row: Row, goal: TeamGoal) {
  const s = row.stats
  if (goal === 'progress' && s.score != null)
    return <Points stage={activeStage(row.config)} value={s.score} />
  if (goal === 'damage300') return fmt(s.damage300)
  return percent(goal === 'zero' ? s.zero : goal === 'survival' ? s.alive : s.win)
}

function changeText(change: Change, base: Row) {
  const n = change.delta
  if (!n) return '持平'
  if (change.metric === 'damage300')
    return (
      '300 行动值 ' +
      (base.stats.damage300 > 0 ? signed((100 * n) / base.stats.damage300) + '%' : signed(n))
    )
  if (change.metric === 'clearAV') return (n > 0 ? '通关提前 ' : '通关延后 ') + av(Math.abs(n))
  if (change.metric === 'score') {
    const stage = activeStage(base.config)
    if (!(stage?.mode === 'king' && stage.hard)) return scoreUnit(stage) + ' ' + signed(n)
  }
  const label = change.metric === 'alive' ? '存活率' : change.metric === 'zero' ? '0T 率' : '通关率'
  return label + ' ' + signed(100 * n) + ' 个百分点'
}

function swaps(team: Member[], base: Member[]) {
  const missing = (a: Member[], b: Member[]) => a.filter((x) => !b.some((m) => x.id === m.id))
  if (!missing(base, team).length) return '保留参照队四人'
  return '换下 ' + names(missing(base, team)) + '，换入 ' + names(missing(team, base))
}

export function Faces({ team }: { team: Member[] }) {
  return (
    <span className="pool-faces" aria-hidden="true">
      {team.map((m) => (
        <Avatar key={m.id} id={m.id} size={32} />
      ))}
    </span>
  )
}

export function Cards({ row }: { row: Pick<Row, 'config'> }) {
  return (
    <div className="pool-squad">
      {row.config.team.map((m, i) => (
        <div key={m.id}>
          <Avatar id={m.id} size={54} />
          <b>{character(m.id).name}</b>
          <small>
            {i + 1} 位 · {memberCode(m)}
            {m.exRank ? ' · 奇缘' : ''}
          </small>
        </div>
      ))}
    </div>
  )
}

export function Summary({ row }: { row: Pick<Row, 'config' | 'stats'> }) {
  const stage = activeStage(row.config),
    s = row.stats
  const finite = !!row.config.encounter && !stage?.ratingTarget
  return (
    <dl className="pool-stats">
      {s.score != null && (
        <div>
          <dt>{scoreUnit(stage)}</dt>
          <dd>
            <Points stage={stage} value={s.score} />
          </dd>
        </div>
      )}
      <div>
        <dt>前 300 行动值总伤</dt>
        <dd>{fmt(s.damage300)}</dd>
      </div>
      <div>
        <dt>全程总伤</dt>
        <dd>{fmt(s.total)}</dd>
      </div>
      {finite && (
        <>
          <div>
            <dt>0T 通关率</dt>
            <dd>{percent(s.zero)}</dd>
          </div>
          <div>
            <dt>通关率</dt>
            <dd>{percent(s.win)}</dd>
          </div>
          <div>
            <dt>平均通关用时</dt>
            <dd>{av(s.clearAV)}</dd>
          </div>
        </>
      )}
      {row.config.encounter && (
        <div>
          <dt>全员存活率</dt>
          <dd>{percent(s.alive)}</dd>
        </div>
      )}
    </dl>
  )
}

function TeamDetails({
  row,
  data,
  ranking,
  close,
  load,
}: {
  row: Row
  data: PoolResult
  ranking: Ranking
  close: () => void
  load: PoolLoad
}) {
  const first = ranking.order[0]
  const [reference, choose] = useState(
    first === row.index ? (row.index === 0 ? ranking.order[1] : 0) : first,
  )
  const [personal, show] = useState(false)
  const alternate = data.teams[reference]
  const stage = activeStage(row.config)
  const real = !!row.config.encounter && !stage?.ratingTarget
  const both = alternate ? [row, alternate] : [row]
  const caption = (x: Row) => '#' + (ranking.order.indexOf(x.index) + 1) + ' ' + names(x.config.team)
  const baseline = alternate ? { name: caption(alternate), config: alternate.config } : undefined
  return (
    <Modal title="队伍数据对照" wide close={close}>
      <div className="pool-details">
        <div className="pool-line">
          <Faces team={row.config.team} />
          <b>{caption(row)}</b>
        </div>
        <div className="seg">
          <button className={!personal ? 'active' : ''} onClick={() => show(false)}>
            队伍指标
          </button>
          <button className={personal ? 'active' : ''} onClick={() => show(true)}>
            队员与行动
          </button>
        </div>
        {personal ? (
          <>
            {row.config.team.map((m, i) => {
              const x = row.units[i]
              return (
                <article key={m.id} className="pool-person">
                  <Avatar id={m.id} size={42} />
                  <div>
                    <b>
                      {character(m.id).name} · {memberCode(m)}
                      {m.exRank ? ' · 奇缘' : ''} · 战前 {stat(resolve(m).spd)} 速
                    </b>
                    <small>
                      {m.mode === 'panel'
                        ? '手填面板'
                        : roleFor(m.id, m.relicRole).title +
                          ' · ' +
                          coneName(m.cone) +
                          (m.cone ? ' · 叠影 ' + m.rank : '')}
                    </small>
                  </div>
                  <div>
                    <b>全程均伤 {fmt(x.damage)}</b>
                    <small>
                      行动 {stat(x.turns)} 次 · 终结技 {stat(x.ults)} 次
                    </small>
                  </div>
                </article>
              )
            })}
            <p>每场统计到战斗结束。提前通关会减少后续行动，个人均伤不含无法归属到角色的场地伤害。</p>
          </>
        ) : (
          <>
            {alternate && (
              <>
                <label>
                  对照队伍
                  <select
                    aria-label="选择对照队伍"
                    value={reference}
                    onChange={(e) => choose(Number(e.target.value))}
                  >
                    {ranking.order
                      .filter((i) => i !== row.index)
                      .map((i) => (
                        <option key={i} value={i}>
                          {caption(data.teams[i])}
                        </option>
                      ))}
                  </select>
                </label>
                <p>{swaps(row.config.team, alternate.config.team)}</p>
              </>
            )}
            <div className="pool-table">
              <table>
                <thead>
                  <tr>
                    <th>每队 {fmt(data.samples)} 场</th>
                    {both.map((x, i) => (
                      <th key={x.index}>{i ? '对照队' : '所选队'}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {row.stats.score != null && (
                    <tr>
                      <th>{scoreUnit(stage)}</th>
                      {both.map((x) => (
                        <td key={x.index}>
                          <Points stage={stage} value={x.stats.score} />
                        </td>
                      ))}
                    </tr>
                  )}
                  <tr>
                    <th>前 300 行动值总伤</th>
                    {both.map((x) => (
                      <td key={x.index}>{fmt(x.stats.damage300)}</td>
                    ))}
                  </tr>
                  <tr>
                    <th>全程总伤</th>
                    {both.map((x) => (
                      <td key={x.index}>{fmt(x.stats.total)}</td>
                    ))}
                  </tr>
                  {real && (
                    <>
                      <tr>
                        <th>0T 通关率</th>
                        {both.map((x) => (
                          <td key={x.index}>{percent(x.stats.zero)}</td>
                        ))}
                      </tr>
                      <tr>
                        <th>全员存活且 0T</th>
                        {both.map((x) => (
                          <td key={x.index}>{percent(x.stats.zeroAlive)}</td>
                        ))}
                      </tr>
                      <tr>
                        <th>通关率</th>
                        {both.map((x) => (
                          <td key={x.index}>{percent(x.stats.win)}</td>
                        ))}
                      </tr>
                      <tr>
                        <th>平均通关用时</th>
                        {both.map((x) => (
                          <td key={x.index}>{av(x.stats.clearAV)}</td>
                        ))}
                      </tr>
                      <tr>
                        <th>全员存活且通关</th>
                        {both.map((x) => (
                          <td key={x.index}>{percent(x.stats.flawless)}</td>
                        ))}
                      </tr>
                    </>
                  )}
                  {row.config.encounter && (
                    <>
                      <tr>
                        <th>全员存活率</th>
                        {both.map((x) => (
                          <td key={x.index}>{percent(x.stats.alive)}</td>
                        ))}
                      </tr>
                      <tr>
                        <th>首次击破</th>
                        {both.map((x) => (
                          <td key={x.index}>{av(x.stats.breakAV)}</td>
                        ))}
                      </tr>
                      <tr>
                        <th>平均击杀数</th>
                        {both.map((x) => (
                          <td key={x.index}>{stat(x.stats.kills)}</td>
                        ))}
                      </tr>
                    </>
                  )}
                  <tr>
                    <th>战技点 · 初始 → 结束</th>
                    {both.map((x) => (
                      <td key={x.index}>
                        {x.config.sp} → {stat(x.stats.sp)}
                      </td>
                    ))}
                  </tr>
                  {row.config.encounter && (
                    <tr>
                      <th>开场秘技</th>
                      {both.map((x) => (
                        <td key={x.index}>{tactics(x.config)}</td>
                      ))}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <small>
              通关用时只计通关样本，首次击破只计发生击破的样本。
              {row.config.encounter?.moc
                ? '混沌回忆全程消耗 0 轮才计 0T，换波前后分别计轮。'
                : '整场累计 300 行动值前通关计 0T。'}
            </small>
          </>
        )}
        <div className="row wrap">
          <button className="primary" onClick={() => load(row.config, baseline)}>
            {alternate ? '带到挑战对照' : '带到挑战'} <ArrowRight size={15} />
          </button>
          <button
            className="secondary"
            onClick={() =>
              download(
                '四人队伍对照.json',
                JSON.stringify({ config: row.config, baseline: alternate?.config }, null, 2),
              )
            }
          >
            导出所选配置
          </button>
        </div>
      </div>
    </Modal>
  )
}

export function PoolReport({
  data,
  back,
  load,
}: {
  data: PoolResult
  back: () => void
  load: PoolLoad
}) {
  const [goal, setGoal] = useState(data.goal)
  const [page, turn] = useState(0)
  const [details, inspect] = useState<Row>()
  const ranking = data.rankings.find((x) => x.goal === goal)!
  const { order, tied, runnerUp } = ranking
  const winner = data.teams[order[0]],
    base = data.teams[0]
  const config = winner.config
  const pages = Math.ceil(order.length / 5)
  const title =
    order.length === 1
      ? '唯一合法阵容'
      : tied > 1
        ? tied + ' 队并列第一'
        : runnerUp?.uncertain
          ? '本批领先 · 建议复核'
          : '本批最优阵容'
  const uncertain = data.samples < softTargets.study || !!runnerUp?.uncertain
  const stage = activeStage(config)
  // 对每个落选者只找一个保留三名共同队友的一换一对照，避免混淆多个人的收益。
  const swapsFromBest = data.members.flatMap((m, i) => {
    if (winner.positions.includes(i)) return []
    const other = order
      .map((id) => data.teams[id])
      .find(
        (team) =>
          team.positions.includes(i) &&
          team.positions.filter((j) => winner.positions.includes(j)).length === 3,
      )
    if (!other) return []
    const removed = winner.positions.find((j) => !other.positions.includes(j))!
    return [{ row: other, removed: data.members[removed], added: m }]
  })
  const limitedSP = data.teams.some((t) => t.config.sp !== base.config.sp)
  const caption = goal === 'progress' ? scoreUnit(stage) || '通关率' : goals[goal]
  return (
    <section className="pool-view" aria-label="队伍对比结果">
      <div className="pool-line">
        <button className="link" onClick={back}>
          <ChevronLeft size={15} />
          调整候选与关卡
        </button>
        <span className="grow" />
        <button
          className="secondary"
          onClick={() => download('队伍对比.json', JSON.stringify({ ...data, goal }, null, 2))}
        >
          <Download size={14} />
          导出报告
        </button>
      </div>
      <article className="pool-box pool-best">
        <div>
          <div className="pool-line">
            <Trophy size={18} />
            <h2>{title}</h2>
          </div>
          <p className="pool-help">
            {stageName(config)} · {battleLimit(config)} 行动值 ·{' '}
            {config.strategy === 'auto' ? '官方自动拟合' : '智能寻优'}
          </p>
          <Cards row={winner} />
          {order.length > 1 && (
            <p>
              {swaps(config.team, base.config.team)}
              {winner.index !== 0
                ? '，较参照队' + changeText(ranking.versusBase[winner.index], base)
                : ''}
              。
            </p>
          )}
        </div>
        <div>
          <Summary row={winner} />
          <div className="pool-line">
            <button className="primary" onClick={() => load(config)}>
              采用这支队伍
              <ArrowRight size={15} />
            </button>
            <button className="secondary" onClick={() => inspect(winner)}>
              查看明细
            </button>
          </div>
        </div>
      </article>
      {!!swapsFromBest.length && (
        <div className="pool-swaps">
          <b>保留三人时，替补换谁最好？</b>
          <small>各取该候选成绩最高的一换一组合，点击查看与首名的差异。</small>
          {swapsFromBest.map(({ row, removed, added }) => (
            <button key={added.id} onClick={() => inspect(row)}>
              <span>
                <Avatar id={removed.id} size={25} />
                {character(removed.id).name}
              </span>
              <ArrowRight size={14} />
              <span>
                <Avatar id={added.id} size={25} />
                {character(added.id).name}
              </span>
              <strong>较首名{changeText(ranking.versusBest[row.index], winner)}</strong>
              <ChevronRight size={14} />
            </button>
          ))}
        </div>
      )}
      <div className="pool-line">
        <h2>{data.teams.length} 支阵容</h2>
        <Hint title="队伍排名依据">
          <p>
            每个组合按相同编号试跑。角色装备不变，按候选顺序排站位。参照队是第一支满足必选和身份约束的队伍。
          </p>
          <p>
            按关卡成绩时先比积分或星级，再比通关率、0T 率、通关用时、全员存活率和前 300 行动值
            总伤。按伤害时先比 300 行动值总伤。各项目标下同分时按后续指标解开并列。
          </p>
          <p>
            首两队配对差的参考区间包含零、同号样本偏少或用时比较的通关编号不一致时，建议复核。选队和排序用了同一批数据。
          </p>
        </Hint>
        <span className="grow" />
        <PoolGoal
          input={config}
          goal={goal}
          change={(next) => {
            setGoal(next)
            turn(0)
          }}
        />
      </div>
      <small>
        本机 {budgetLabel(data.budget)} · 每队 {fmt(data.samples)} 场 · 共 {fmt(data.simulations)} 场 ·
        耗时 {stat(data.elapsedMs / 1000)} 秒。切换排序不再试跑。
      </small>
      {limitedSP && (
        <p className="pool-note">部分组合的战技点上限更低，初始点数已按各队上限调整。可在明细核对。</p>
      )}
      {runnerUp && (
        <p className="pool-note">
          第一名与第二名相比，{changeText(runnerUp, data.teams[order[1]])}。
          {runnerUp.delta !== 0 &&
            '该项同号对照 ' +
              runnerUp.wins +
              ' 胜、' +
              runnerUp.losses +
              ' 负、' +
              (runnerUp.n - runnerUp.wins - runnerUp.losses) +
              ' 平。'}
          {uncertain && '差距尚不稳定，可延长预算或换种子复核。'}
        </p>
      )}
      <div className="pool-box pool-list">
        {order.slice(page * 5, page * 5 + 5).map((id, i) => {
          const row = data.teams[id]
          return (
            <button className="pool-rank" key={id} onClick={() => inspect(row)}>
              <strong>{page * 5 + i + 1}</strong>
              <Faces team={row.config.team} />
              <span>
                <b>{names(row.config.team)}</b>
                <small>{id === 0 ? '参照队' : swaps(row.config.team, base.config.team)}</small>
              </span>
              <span>
                <b>
                  {caption} {metric(row, goal)}
                </b>
                <small>
                  {id === 0
                    ? '与当前候选顺序一致'
                    : '较参照' + changeText(ranking.versusBase[id], base)}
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
        <TeamDetails
          data={data}
          ranking={ranking}
          row={details}
          close={() => inspect(undefined)}
          load={load}
        />
      )}
    </section>
  )
}
