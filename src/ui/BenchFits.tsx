import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronDown, Shirt } from 'lucide-react'
import { originalId } from '../engine/boardVariants'
import { boardUrl } from '../engine/liveBoard'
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
import { useBoardRevision } from './LiveBoard'
import { teamOutfits } from '../engine/benchKits'
import { kitIndex, picks, readComparison } from '../engine/benchWinners'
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
import { BudgetTag, MemberMark, memberBudget } from './TeamBudget'
import { Avatar } from './Symbols'
import { gradeLabel } from '../engine/gradeStars'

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
  const [preview, show] = useState(false)
  const initial = (which: typeof kind) =>
    mode >= 0 ? mode : which === 'sprint' ? bestRace(estimate, -1, which).index : 0
  const [index, choose] = useState(() => initial(kind))
  const output = tab === 'output'
  const stages = output ? benchModes : sprintModes
  const stage = stages[index]
  const roles = benchOutfit(line, tier, stage, locked)
  const below = (id: string) => estimate.optimisticBelow?.includes(id) ?? false
  const metric = (t: TierMark, i: number) => {
    const m = t.modes[i]
    if (output) return fmt(m.front)
    return m.sprint.bestAV == null ? '未通关' : stat(m.sprint.bestAV) + ' 行动值'
  }
  return (
    <section className="rk-opt-fit">
      <h3>
        {line.name} · {tier === 0 ? '低配' : gradeLabel(benchGrades[tier])}
      </h3>
      <p>各靶沿用正式上榜配装。乐观仅试算首场的有利随机结果，不计入正式成绩。</p>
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
                <small>{output ? samples + ' 场' : '通关 ' + m.sprint.clear + '/' + samples}</small>
              </span>
              <span>{metric(estimate, i)}</span>
            </button>
          )
        })}
      </div>
      <small>
        待复查表示乐观结果低于正式表现。各环境分别选装，点选一行可查看或载入对应的正式配装。
      </small>
      <div className="rk-opt-lineup">
        {line.team.map((id, i) => (
          <div key={id}>
            <Avatar id={id} size={39} />
            <span>{character(id).name}</span>
            <MemberMark line={line} tier={tier} roles={roles} i={i} />
          </div>
        ))}
      </div>
      <div className="tb-strip">
        <strong>
          {benchNames[index]} · {output ? '评分靶' : '速通靶'}
        </strong>
        <BudgetTag line={line} tier={tier} roles={roles} compact />
      </div>
      <div className="rk-opt-actions">
        <PreviewButton open={() => show(true)} />
        <button type="button" className="primary" onClick={() => apply(stage)}>
          载入正式配装 <ArrowUpRight size={15} />
        </button>
      </div>
      {preview && (
        <RankGear
          line={line}
          tier={tier}
          initial={stage}
          start={Math.max(0, line.team.indexOf(hero ?? ''))}
          pages={benchPages(line, tier, official, locked, true).map((p) => ({
            ...p,
            result: <>正式 · {p.result}</>,
          }))}
          close={() => show(false)}
          use={apply}
        />
      )}
    </section>
  )
}

type Details = { stamp: string; scores: Record<string, ((number | null)[] | null)[][]> }
let pending: Promise<Details> | undefined
let requested = ''
function read(stamp: string, revision: string) {
  if (requested !== stamp) {
    pending = undefined
    requested = stamp
  }
  return (pending ??= fetch(boardUrl('/outfit-scores.json', revision) + '?run=' + stamp)
    .then(async (r) => {
      if (!r.ok) throw Error()
      const data: Details = await r.json()
      if (data.stamp !== stamp) throw Error()
      return data
    })
    .catch((e) => {
      if (requested === stamp) pending = undefined
      throw e
    }))
}

export function BenchFits({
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
  const [info, show] = useState<Details>()
  const [error, fail] = useState(false)
  const stages = kind === 'pressure' ? pressureStages : kind === 'sprint' ? sprintModes : benchModes
  const names = kind === 'pressure' ? pressureNames : benchNames
  const stage = stages[index] ?? stages[0]
  const win = locked ? lockedKit(locked, stage) : kitIndex(line.id, tier, stage)
  const kits = teamOutfits(line, benchGrades[tier])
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
    read(stamp, revision).then(
      (v) => {
        if (active) show(v)
      },
      () => {
        if (active) fail(true)
      },
    )
    return () => {
      active = false
    }
  }, [open, stamp, revision, attempt])
  const scores = info?.stamp === stamp ? info.scores[originalId(line.id)]?.[tier] : undefined
  const rows =
    scores &&
    kits
      .map((_, k) => {
        const vals = scores[k]
        if (!vals) return { k, metric: '待测或初筛暂缓', priority: [-1] }
        const { value, turn, passed } = readComparison(vals, stage)
        const priority = [Number(passed), -(turn ?? 0), kind === 'output' || !passed ? value : -value]
        const metric =
          kind === 'output'
            ? fmt(value)
            : passed
              ? (turn !== null ? turn + 'T · ' : '') + stat(value) + ' 行动值'
              : kind === 'pressure'
                ? '未过 · ' + fmt(value)
                : '未通关'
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
          {names[index]} · {label(win)}
          <BudgetTag line={line} tier={tier} roles={kits[win]} compact />
          <small>比较 {kits.length} 套配装</small>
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
                ? '最快通关'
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
                        const start = Math.max(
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
