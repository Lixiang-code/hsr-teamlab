import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronDown, Shirt } from 'lucide-react'
import { boardUrl } from '../engine/liveBoard'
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
import { recommendedCone } from '../engine/conePlans'
import { coneName } from './ConeFit'
import { roleFor } from '../engine/relicPlans'
import { character } from '../engine/model'
import type { Lineup } from '../engine/lineups'
import { fmt, stat } from './common'

type Details = { stamp: string; scores: Record<string, ((number | null)[] | null)[][]> }
let pending: Promise<Details> | undefined
let requested = ''
function read() {
  const stamp = picks.stamp
  if (requested !== stamp) {
    pending = undefined
    requested = stamp
  }
  return (pending ??= fetch(boardUrl('/outfit-scores.json') + '?run=' + stamp)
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
  initialMode,
  apply,
}: {
  line: Lineup
  tier: number
  kind: SortKind
  initialMode: number
  apply?: (stage: string) => void
}) {
  const [open, toggle] = useState(false)
  const [info, show] = useState<Details>()
  const [error, fail] = useState(false)
  const [index, choose] = useState(Math.max(initialMode, 0))
  const stages = kind === 'pressure' ? pressureStages : kind === 'sprint' ? sprintModes : benchModes
  const names = kind === 'pressure' ? pressureNames : benchNames
  const stage = stages[index] ?? stages[0]
  const win = kitIndex(line.id, tier, stage)
  const kits = teamOutfits(line, benchGrades[tier])
  const label = (k: number) => {
    if (k === 0) return '原配'
    const roles = kits[k]
    if (!roles) return '未收录'
    return line.team
      .filter((id) => (roles[id] ?? 'main') !== (line.roles?.[id] ?? 'main'))
      .map((id) => {
        const old = recommendedCone(id, benchGrades[tier], line.roles?.[id])
        const next = recommendedCone(id, benchGrades[tier], roles[id])
        return (
          character(id).name +
          ' · ' +
          roleFor(id, roles[id]).title +
          (old.cone !== next.cone ? ' ＋ ' + coneName(next.cone) + ' S' + next.rank : '')
        )
      })
      .join(' ＋ ')
  }
  const revision = useBoardRevision()
  useEffect(() => {
    if (open) load()
  }, [open, revision])
  function load() {
    fail(false)
    const stamp = picks.stamp
    read().then(
      (v) => {
        if (stamp === picks.stamp) show(v)
      },
      () => {
        if (stamp === picks.stamp) fail(true)
      },
    )
  }
  const scores = info?.stamp === picks.stamp ? info.scores[line.id]?.[tier] : undefined
  const rows = scores
    ?.map((vals, k) => {
      if (!vals) return { k, metric: '待更新', priority: [-1] }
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
              <button className="link" onClick={load}>
                读取失败，重试
              </button>
            ) : (
              <small>正在读取配装成绩…</small>
            )
          ) : (
            <div className="bf-rows">
              {rows.map(({ k, metric }) => (
                <div key={k}>
                  <span>
                    {k === win && <b>上榜</b>}
                    {label(k)}
                  </span>
                  <strong>{metric}</strong>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}
