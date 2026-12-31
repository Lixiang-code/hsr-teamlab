import { sprintMetric, sprintTime } from './sprintDisplay'
import type { Trial } from '../engine/teamBench'
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, Shirt } from 'lucide-react'
import { boardOutfits, originalId } from '../engine/boardVariants'
import { bucket } from '../engine/boardViews'
import { getBoardStatus, getRevision } from '../engine/liveBoard'
import { boardData } from '../engine/boardDelivery'
import {
  RankGear,
  gearPage,
  lockedKit,
  type LockedBench,
  benchOutfit,
  benchPages,
  PreviewButton,
} from './RankGear'
import { gearCode } from './investment'
import { OrderTag, tunedSlot } from './BoardOrder'
import { WarehouseGuide } from './BoardWarehouse'
import { useBoardRevision } from './LiveBoard'
import { fitStages, kitIndex, picks, rankedWarehouse, readComparison } from '../engine/benchWinners'
import {
  benchGrades,
  benchNames,
  benchModes,
  benchSamples,
  type TierMark,
  sprintModes,
  pressureStages,
  pressureNames,
} from '../engine/teamBench'
import { bestRace, comparePriority, type SortKind } from '../engine/rush'
import { teamCones } from '../engine/stock'
import { survivalLabel } from '../engine/survivalGear'
import { coneName } from './ConeFit'
import { roleFor } from '../engine/relicPlans'
import { character, type Config } from '../engine/model'
import type { Lineup } from '../engine/lineups'
import { fmt, stat } from './common'
import { BudgetNote, BudgetTag, MemberMark, memberBudget, budgetChange } from './TeamBudget'
import { Avatar } from './Symbols'
import { gradeLabel } from '../engine/gradeStars'
import './rank-details.css'

// 左栏与右栏的选中行共用同一关卡和快照。切换评分靶或速通靶后，成员、用金、预览和载入一起更新。
export function RankLineup({
  line,
  tier,
  locked,
  stage,
  hero,
  open,
  load,
  badges,
  optimistic = false,
}: {
  line: Lineup
  tier: number
  locked?: LockedBench
  stage: string
  hero?: string
  open: (slot: number) => void
  load?: () => void
  badges?: ReactNode
  optimistic?: boolean
}) {
  const roles = benchOutfit(line, tier, stage, locked)
  const cones = teamCones(line, tier, roles)
  const change = budgetChange({ line, tier, roles })
  const sprint = sprintModes.findIndex((id) => id === stage)
  const index = sprint >= 0 ? sprint : benchModes.findIndex((id) => id === stage)
  const label = tier === 0 ? '低配' : gradeLabel(benchGrades[tier])
  return (
    <aside className="rd-squad">
      <div className="rd-heading">
        <h3>{line.name}</h3>
        {badges}
        {line.ex?.length ? <em>奇缘</em> : null}
      </div>
      <div className="tb-strip" aria-live="polite">
        <strong>
          {label} · {benchNames[index]}
          {sprint >= 0 ? '速通靶' : '评分靶'}
        </strong>
        <BudgetTag line={line} tier={tier} roles={roles} compact />
        <OrderTag roles={roles} />
      </div>
      <WarehouseGuide
        choice={
          locked ? locked.warehouses[fitStages.indexOf(stage)] : rankedWarehouse(line.id, tier, stage)
        }
        fielded={line.team.includes('1511')}
      />
      <div className="rd-crew">
        {line.team.map((id, i) => {
          const name = character(id).name
          const gear = cones[i]
          return (
            <button
              type="button"
              key={id}
              className={id === hero ? 'rd-current' : undefined}
              aria-label={'查看' + name + '的配装'}
              onClick={() => open(i)}
            >
              <Avatar id={id} size={40} />
              <span>
                <span className="rd-name">
                  <strong>{name}</strong>
                  <MemberMark line={line} tier={tier} roles={roles} i={i} />
                  {line.ex?.includes(id) && <em>奇缘</em>}
                </span>
                <small>
                  {roleFor(id, roles[id]).title} · {coneName(gear.cone)} 叠{gear.rank}
                </small>
              </span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          )
        })}
      </div>
      <div className={'rd-actions' + (optimistic ? ' rk-opt-actions' : '')}>
        <PreviewButton
          open={() => open(hero ? Math.max(0, line.team.indexOf(hero)) : tunedSlot(line, roles))}
        />
        {load && (
          <button type="button" className="primary" onClick={load}>
            {optimistic ? '载入正式配装' : '载入队伍'} <ArrowUpRight size={15} />
          </button>
        )}
      </div>
      <details className="rd-info">
        <summary>配队思路与分金</summary>
        <p>{line.why}</p>
        {change && <p>相对原配 · {change}</p>}
        <BudgetNote tier={tier} />
      </details>
    </aside>
  )
}

// 只对照同一靶子、同一套正式上榜装。试算没有其他配装的成绩，也没有可重放的正式战报。
export function OptimisticFit({
  line,
  tier,
  official,
  estimate,
  locked,
  hero,
  mode,
  kind,
  apply,
}: {
  line: Lineup
  tier: number
  official: TierMark
  estimate: TierMark
  locked: LockedBench
  hero?: string
  mode: number
  kind: 'output' | 'sprint'
  apply: (stage: string, cfg?: Config) => void
}) {
  const [tab, select] = useState(kind)
  const [preview, show] = useState<number>()
  const initial = (which: typeof kind) =>
    mode >= 0 ? mode : which === 'sprint' ? bestRace(estimate, -1, which).index : 0
  const [index, choose] = useState(() => initial(kind))
  const output = tab === 'output'
  const stages = output ? benchModes : sprintModes
  const stage = stages[index]
  const below = (id: string) => estimate.optimisticBelow?.includes(id) ?? false
  const metric = (t: TierMark, i: number) => {
    const m = t.modes[i]
    if (output) return fmt(m.front)
    return sprintMetric(m.sprint, i).label
  }
  return (
    <section className="rk-opt-fit rd-layout">
      <RankLineup
        line={line}
        tier={tier}
        locked={locked}
        hero={hero}
        stage={stage}
        open={show}
        load={() => apply(stage)}
        optimistic
      />
      <section className="rd-results">
        <div className="rd-meta">沿用正式上榜配装 · 乐观仅试算一场</div>
        <div className="race-tabs" role="group" aria-label="分项内容">
          {(['output', 'sprint'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={tab === k}
              onClick={() => {
                select(k)
                choose(initial(k))
              }}
            >
              {k === 'output' ? '前 300 行动值输出' : '速通靶'}
            </button>
          ))}
        </div>
        <div className="rk-opt-table">
          <div>
            <span>环境</span>
            <span>{output ? '正式均伤' : '正式最快'}</span>
            <span>乐观单场</span>
          </div>
          {benchNames.map((name, i) => {
            const m = official.modes[i]
            const samples = (output ? m.samples : m.sprint.samples) ?? benchSamples
            const result = sprintMetric(m.sprint, i)
            const projected = estimate.modes[i].sprint
            const forecast = sprintMetric(projected, i)
            const pair =
              m.sprint.sample != null && projected.sample != null
                ? m.sprint.sample === projected.sample
                  ? '同号 · 第 ' + (projected.sample + 1) + ' 场'
                  : '旧版异号 · 第 ' + (projected.sample + 1) + ' 场'
                : undefined
            const note =
              result.state === 'clear'
                ? (result.fast ? '300 内 · ' : '') + '通关 ' + m.sprint.clear + '/' + samples
                : result.note
            return (
              <button
                type="button"
                key={name}
                data-stage={stages[i]}
                aria-pressed={index === i}
                onClick={() => choose(i)}
              >
                <span>
                  {name}
                  {below(stages[i]) && <small className="rk-opt-review">待复查</small>}
                </span>
                <span>
                  {metric(official, i)}
                  <small>{output ? samples + ' 场' : note}</small>
                </span>
                <span>
                  {metric(estimate, i)}
                  {!output && forecast.note && <small>{forecast.note}</small>}
                  {!output && pair && <small>{pair}</small>}
                </span>
              </button>
            )
          })}
        </div>
        <details className="rd-info">
          <summary>乐观试算与待复查</summary>
          <p>
            各靶分别选装。乐观试算沿用正式上榜配装，输出用首场，速通优先沿用正式最佳场的样本号。试算不计入正式成绩，低于正式表现时标记为「待复查」。
          </p>
        </details>
      </section>
      {preview != null && (
        <RankGear
          line={line}
          tier={tier}
          initial={stage}
          start={preview}
          pages={benchPages(line, tier, official, locked, true).map((p) => ({
            ...p,
            result: <>正式 · {p.result}</>,
          }))}
          close={() => show(undefined)}
          use={apply}
        />
      )}
    </section>
  )
}

type Details = { stamp: string; scores: Record<string, ((number | null)[] | null)[][]> }
let pending: Promise<Details> | undefined
let requested = ''
function read(stamp: string, revision: string, id: string) {
  const name = 'views/fits-' + bucket(originalId(id)) + '.json'
  if (revision === getRevision() && getBoardStatus()?.transfer?.files[name]) {
    return boardData<Pick<Details, 'scores'>>(name, revision).then(({ scores }) => ({ stamp, scores }))
  }
  const key = revision + '/' + stamp
  if (requested !== key) {
    pending = undefined
    requested = key
  }
  return (pending ??= boardData<Details>('outfit-scores.json', revision, { suffix: '?run=' + stamp })
    .then((data) => {
      if (data.stamp !== stamp) throw Error()
      return data
    })
    .catch((e) => {
      if (requested === key) pending = undefined
      throw e
    }))
}

export function BenchFits({
  rankDetails,
  sprint,
  line,
  tier,
  kind,
  index,
  choose,
  locked,
  apply,
  hero,
  registeredStars,
}: {
  rankDetails?: boolean
  sprint?: Trial
  hero?: string
  registeredStars?: number
  line: Lineup
  tier: number
  kind: SortKind
  index: number
  choose: (index: number) => void
  locked?: LockedBench
  apply?: (stage: string, preview?: Config) => void
}) {
  const [open, toggle] = useState(false)
  const [preview, inspect] = useState<{ page: ReturnType<typeof gearPage>; start: number }>()
  const [info, show] = useState<Details & { revision: string }>()
  const [error, fail] = useState(false)
  const stages = kind === 'pressure' ? pressureStages : kind === 'sprint' ? sprintModes : benchModes
  const names = kind === 'pressure' ? pressureNames : benchNames
  const stage = stages[index] ?? stages[0]
  const win = locked ? lockedKit(locked, stage) : kitIndex(line.id, tier, stage)
  const kits = boardOutfits(line, tier)
  const label = (k: number) => {
    if (k === 0) return '原配'
    const roles = kits[k]
    if (!roles) return '未收录'
    if (roles.$survival) return character(line.team[0]).name + ' · ' + survivalLabel(roles.$survival)
    const base = teamCones(line, tier, line.roles ?? {})
    const trial = teamCones(line, tier, roles)
    return line.team
      .filter(
        (id, i) =>
          base[i].cone !== trial[i].cone ||
          base[i].rank !== trial[i].rank ||
          (roles[id] ?? 'main') !== (line.roles?.[id] ?? 'main') ||
          memberBudget(id, tier, roles).stars !== memberBudget(id, tier, line.roles).stars,
      )
      .map((id) => {
        const i = line.team.indexOf(id)
        const old = base[i]
        const next = trial[i]
        const before = memberBudget(id, tier, line.roles).stars
        const { stars: after, promoted, relicGrade } = memberBudget(id, tier, roles)
        const from = gearCode(before, old.cone, old.rank)
        const to = gearCode(after, next.cone, next.rank)
        return (
          character(id).name +
          ' · ' +
          [
            from !== to ? from + '→' + to : '',
            promoted ? '遗器升至' + gradeLabel(relicGrade) : '',
            (roles[id] ?? 'main') !== (line.roles?.[id] ?? 'main') ? roleFor(id, roles[id]).title : '',
            old.cone !== next.cone || old.rank !== next.rank
              ? coneName(next.cone) + ' · 叠影 ' + next.rank
              : '',
          ]
            .filter(Boolean)
            .join(' ＋ ')
        )
      })
      .join(' ＋ ')
  }
  const live = useBoardRevision()
  const revision = locked?.revision ?? live
  const stamp = locked?.stamp ?? picks.stamp
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!open) return
    let active = true
    fail(false)
    read(stamp, revision, line.id).then(
      (v) => {
        if (active) show({ ...v, revision })
      },
      () => {
        if (active) fail(true)
      },
    )
    return () => {
      active = false
    }
  }, [open, stamp, revision, line.id, attempt])
  const scores =
    info?.stamp === stamp && info.revision === revision
      ? info.scores[originalId(line.id)]?.[tier]
      : undefined
  // 追加的调速只在胜出的目标发布成绩。保留下标以便载入，不能把其余空列当成零伤或未过。
  const column = kind === 'pressure' ? 9 + 2 * index : kind === 'sprint' ? 4 + index : index
  const candidates = kits.flatMap((roles, k) =>
    !roles.$order || k === win || scores?.[k]?.[column] != null ? [k] : [],
  )
  const rows =
    scores &&
    candidates
      .map((k) => {
        const vals = scores[k]
        if (!vals) return { k, metric: '待测或初筛暂缓', priority: [-1] }
        // 配装对照的历史数组只有通关用时。仅上榜配装可从同批明细取到准确进度。
        if (kind === 'sprint' && k === win && sprint) {
          const result = sprintMetric(sprint, index)
          return { k, metric: [result.label, result.note].filter(Boolean).join(' · '), priority: [1] }
        }
        const { value, turn, passed } = readComparison(vals, stage)
        const priority = [Number(passed), -(turn ?? 0), kind === 'output' || !passed ? value : -value]
        const metric =
          kind === 'output'
            ? fmt(value)
            : passed
              ? kind === 'sprint'
                ? sprintTime(value) + ' 行动值' + (value < 300 ? ' · 300 内' : '')
                : (turn !== null ? turn + 'T · ' : '') + stat(value) + ' 行动值'
              : kind === 'pressure'
                ? '未过 · ' + fmt(value)
                : '无全程记录'
        return { k, metric, priority }
      })
      .sort(
        (a, b) => Number(b.k === win) - Number(a.k === win) || comparePriority(a.priority, b.priority),
      )
  return (
    <section className="bf">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          toggle(!open)
        }}
      >
        <Shirt size={15} />
        <span>
          {rankDetails ? (
            <>
              {names[index]} · 比较 {candidates.length} 套配装
            </>
          ) : (
            <>
              {names[index]} · {label(win)}
              <OrderTag roles={kits[win]} />
              <BudgetTag line={line} tier={tier} roles={kits[win]} compact />
              <small>比较 {candidates.length} 套配装</small>
            </>
          )}
        </span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <>
          <div className="bf-controls">
            <select aria-label="配装对比环境" value={index} onChange={(e) => choose(+e.target.value)}>
              {names.map((n, i) => (
                <option key={n} value={i}>
                  {n}
                </option>
              ))}
            </select>
            {apply && (
              <button className="link" onClick={() => apply(stage)}>
                载入上榜配装 <ArrowUpRight size={14} />
              </button>
            )}
          </div>
          <small>
            {kind === 'output'
              ? '前 300 行动值均伤'
              : kind === 'sprint'
                ? '最快通关行动值，缺少明细的备选仅展示已有通关记录'
                : '最低耗轮和该轮数的最快用时，未通过时列最高 300 行动值伤害'}{' '}
            · 同队每个环境单独选装
          </small>
          {!rows ? (
            error ? (
              <button className="link" onClick={() => retry((n) => n + 1)}>
                读取失败，重试
              </button>
            ) : (
              <small>正在读取配装成绩…</small>
            )
          ) : (
            <div className="bf-rows">
              {rows.map(({ k, metric }) => (
                <div key={k} data-kit={k}>
                  <span>
                    {k === win && <b>上榜</b>}
                    {label(k)}
                    <OrderTag roles={kits[k]} />
                    {kits[k] && <BudgetTag line={line} tier={tier} roles={kits[k]} compact />}
                  </span>
                  <strong>{metric}</strong>
                  {scores?.[k] && kits[k] && (
                    <button
                      className="link bf-inspect"
                      type="button"
                      aria-label={'查看第 ' + (k + 1) + ' 套配装'}
                      onClick={() => {
                        const roles = kits[k]
                        const start = roles.$order
                          ? tunedSlot(line, roles)
                          : Math.max(
                              0,
                              line.team.findIndex(
                                (id) =>
                                  (roles[id] ?? 'main') !== (line.roles?.[id] ?? 'main') ||
                                  roles['!' + id] ||
                                  memberBudget(id, tier, roles).stars !==
                                    memberBudget(id, tier, line.roles).stars,
                              ),
                            )
                        const title =
                          kind === 'pressure'
                            ? '混沌实关 · ' + names[index]
                            : names[index] + (kind === 'output' ? '评分靶' : '速通靶')
                        inspect({
                          page: gearPage(
                            { ...line, roles },
                            tier,
                            stage,
                            title,
                            (k === win ? '上榜' : '备选') +
                              ' · ' +
                              (kind === 'output' ? '前 300 行动值均伤 ' : '') +
                              metric,
                            undefined,
                            undefined,
                            k !== win
                              ? undefined
                              : locked
                                ? locked.warehouses[fitStages.indexOf(stage)]
                                : rankedWarehouse(line.id, tier, stage),
                          ),
                          start,
                        })
                      }}
                    >
                      查看
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {preview && (
        <RankGear
          line={line}
          tier={tier}
          initial={preview.page.id}
          pages={[preview.page]}
          start={hero ? Math.max(0, line.team.indexOf(hero)) : preview.start}
          registeredStars={registeredStars}
          close={() => inspect(undefined)}
          use={apply}
        />
      )}
    </section>
  )
}
