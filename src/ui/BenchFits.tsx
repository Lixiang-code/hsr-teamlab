import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronDown, Shirt } from 'lucide-react'
import { boardUrl } from '../engine/liveBoard'
import { RankGear, gearPage, lockedKit, type LockedBench } from './RankGear'
import { useBoardRevision } from './LiveBoard'
import { teamOutfits } from '../engine/benchKits'
import { kitIndex, picks, readComparison } from '../engine/benchWinners'
import {
  benchGrades,
  benchNames,
  benchModes,
  sprintModes,
  pressureStages,
  pressureNames,
} from '../engine/teamBench'
import { comparePriority, type SortKind } from '../engine/rush'
import { teamCones } from '../engine/stock'
import { survivalLabel } from '../engine/survivalGear'
import { coneName } from './ConeFit'
import { roleFor } from '../engine/relicPlans'
import { character, type Config } from '../engine/model'
import type { Lineup } from '../engine/lineups'
import { fmt, stat } from './common'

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
}: {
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
          base[i].cone !== trial[i].cone || (roles[id] ?? 'main') !== (line.roles?.[id] ?? 'main'),
      )
      .map((id) => {
        const i = line.team.indexOf(id)
        const old = base[i]
        const next = trial[i]
        return (
          character(id).name +
          ' · ' +
          roleFor(id, roles[id]).title +
          (old.cone !== next.cone ? ' ＋ ' + coneName(next.cone) + ' S' + next.rank : '')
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
  const scores = info?.stamp === stamp ? info.scores[line.id]?.[tier] : undefined
  const rows = scores
    ?.map((vals, k) => {
      if (!vals) return { k, metric: '待测或初筛暂缓', priority: [-1] }
      const { value, turn, passed } = readComparison(vals, stage)
      const priority = [Number(passed), -(turn ?? 0), kind === 'output' || !passed ? value : -value]
      const metric =
        kind === 'output'
          ? fmt(value)
          : passed
            ? (turn !== null ? turn + 'T · ' : '') + stat(value) + ' AV'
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
              ? '前 300 AV 均伤'
              : kind === 'sprint'
                ? '最快通关'
                : '最低耗轮和该轮数的最快用时，未通过时列最高 300 AV 伤害'}{' '}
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
                            (id) => (roles[id] ?? 'main') !== (line.roles?.[id] ?? 'main'),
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
                              (kind === 'output' ? '前 300 AV 均伤 ' : '') +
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
          start={preview.start}
          close={() => inspect(undefined)}
          use={apply}
        />
      )}
    </section>
  )
}
