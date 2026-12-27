import { useState } from 'react'
import { ArrowUpRight, Timer, ArrowLeftRight } from 'lucide-react'
import {
  benchModes,
  benchNames,
  benchSamples,
  sprintModes,
  pressureNames,
  pressureStages,
  type BenchRow,
  type TierMark,
} from '../engine/teamBench'
import { styleNames, sprintSummary, summarize, type SortKind } from '../engine/rush'
import type { Lineup } from '../engine/lineups'
import { character } from '../engine/model'
import { fmt, stat } from './common'
import './race.css'

export function TeamStyle({ line }: { line: Lineup }) {
  return (
    <span className={'race-tag ' + (line.style ?? 'safe')}>
      {line.style ? styleNames[line.style] : '带生存'}
    </span>
  )
}
export function RaceSummary({ data, mode, kind }: { data: TierMark; mode: number; kind: SortKind }) {
  const live = kind === 'pressure'
  const now = live
    ? summarize(mode < 0 ? data.pressure : [data.pressure[mode]])
    : sprintSummary(data, mode)
  const env = live ? '实关' : mode < 0 ? '四靶' : benchNames[mode]
  return (
    <div className="race-strip">
      <span>
        <Timer size={13} />
        {env}
        {live ? ' 0T' : '速通'}{' '}
        <b>
          {live ? now.zero : now.clear}/{now.count}
        </b>
      </span>
      {live && (
        <span>
          通关{' '}
          <b>
            {now.clear}/{now.count}
          </b>
        </span>
      )}
      {now.meanAV !== null ? (
        <span>
          通关均耗 <b>{stat(now.meanAV)} AV</b>
        </span>
      ) : (
        <span>{live ? '未通关' : '未在 300 AV 内打完'}</span>
      )}
      {live && (
        <span>
          团灭 <b>{now.wipe}</b>
        </span>
      )}
    </div>
  )
}
export function RacePanel({
  row,
  tier,
  action,
  kind = 'output',
  initialMode = -1,
  rival,
  reference,
  line,
  compare,
}: {
  row: BenchRow
  tier: number
  kind?: SortKind
  initialMode?: number
  action?: (id: string) => void
  rival?: BenchRow
  reference?: Lineup
  line?: Lineup
  compare?: (id: string) => void
}) {
  const [selected, view] = useState(kind)
  const data = row.tiers[tier],
    isLive = selected === 'pressure'
  const [vs, on] = useState(false)
  const other = vs && rival ? rival.tiers[tier] : undefined
  const modes = isLive ? pressureNames : benchNames,
    stageIds = isLive ? pressureStages : selected === 'sprint' ? sprintModes : benchModes
  const [target, choose] = useState(Math.max(0, initialMode))
  const rowIndex = target >= modes.length ? 0 : target
  const trial = (t: TierMark, i: number) => (isLive ? t.pressure[i] : t.modes[i].sprint)
  const time = (v: number | null) => (v == null ? '—' : stat(v))
  const rate = (v: number) => v + ' / ' + benchSamples
  function metric(t: TierMark, i: number) {
    const tt = trial(t, i)
    if (selected === 'output')
      return (
        <>
          <span>{t.marks[i]} 分</span>
          <span>{fmt(t.modes[i].front)}</span>
        </>
      )
    return (
      <>
        <span>{rate(tt.clear)}</span>
        <span>{time(tt.meanAV)}</span>
      </>
    )
  }
  const ours = line && character(line.team[3]).name,
    theirs = reference && character(reference.team[3]).name
  return (
    <div className="race-panel bench-details">
      <section className="race-tabs" role="group" aria-label="分项内容">
        {(['output', 'sprint', 'pressure'] as const).map((type, i) => (
          <button
            key={type}
            aria-pressed={selected === type}
            onClick={() => {
              view(type)
              choose((type === 'pressure') === (kind === 'pressure') ? Math.max(0, initialMode) : 0)
            }}
          >
            {['输出分', '速通靶', '混沌实关'][i]}
          </button>
        ))}
      </section>
      {rival && reference && line && (
        <section className="race-choice">
          <button className="race-compare" aria-pressed={vs} onClick={() => on(!vs)}>
            <ArrowLeftRight size={14} />
            {vs ? '关闭对照' : '对比生存位'} · {ours} / {theirs}
          </button>
        </section>
      )}
      {isLive ? (
        <section className="race-table race-live">
          <div className="race-head">
            <b>漆黑残响</b>
            <b>0T</b>
            <b>通关</b>
            <b>均耗 AV</b>
            <b>团灭</b>
          </div>
          {pressureNames.map((m, i) =>
            [data, other].map((entry, n) => {
              if (!entry) return null
              const t = entry.pressure[i]
              const side = i ? '下半' : '上半'
              return (
                <div key={m + n} className={other && !n ? 'race-current' : ''}>
                  <span>
                    {action && !n ? (
                      <button
                        className="link"
                        aria-label={'载入' + m}
                        onClick={() => action(pressureStages[i])}
                      >
                        {side}
                        <ArrowUpRight size={12} />
                      </button>
                    ) : (
                      side
                    )}
                    {other && <small>{n ? theirs : ours}</small>}
                  </span>
                  <span>{rate(t.zero)}</span>
                  <span>
                    {rate(t.clear)}
                    {t.clear !== t.flawless && <small>无减员 {t.flawless}</small>}
                  </span>
                  <span>{time(t.meanAV)}</span>
                  <span>{rate(t.wipe)}</span>
                </div>
              )
            }),
          )}
        </section>
      ) : (
        <section className="race-table">
          <div className="race-head">
            <b>玩法</b>
            {other ? (
              <>
                <b>
                  {ours}
                  <small>{selected === 'output' ? '评分' : '通关'}</small>
                </b>
                <b>{selected === 'output' ? '前 300 AV' : '均耗 AV'}</b>
                <b>
                  {theirs}
                  <small>{selected === 'output' ? '评分' : '通关'}</small>
                </b>
                <b>{selected === 'output' ? '前 300 AV' : '均耗 AV'}</b>
              </>
            ) : selected === 'output' ? (
              <>
                <b>输出分</b>
                <b>前 300 AV</b>
                <b>场均击杀</b>
                <b>全员存活</b>
              </>
            ) : (
              <>
                <b>通关</b>
                <b>通关均耗 AV</b>
                <b>无减员通关</b>
                <b>团灭</b>
              </>
            )}
          </div>
          {modes.map((m, i) => {
            const t = trial(data, i)
            return (
              <div key={m} className={other ? 'race-dual' : ''}>
                {action ? (
                  <button
                    type="button"
                    className="link"
                    aria-label={'载入' + m}
                    onClick={() => action(stageIds[i])}
                  >
                    {m} <ArrowUpRight size={12} />
                  </button>
                ) : (
                  <span>{m}</span>
                )}
                {metric(data, i)}
                {other ? (
                  metric(other, i)
                ) : selected === 'output' ? (
                  <>
                    <span>{stat(data.modes[i].kills)}</span>
                    <span>{rate(data.modes[i].alive)}</span>
                  </>
                ) : (
                  <>
                    <span>{rate(t.flawless)}</span>
                    <span>{rate(t.wipe)}</span>
                  </>
                )}
              </div>
            )
          })}
        </section>
      )}
      <small>
        {selected === 'output'
          ? '卡芙卡评分靶，末波最后一敌锁血。只按前 300 AV 均伤计分。'
          : selected === 'sprint'
            ? '卡芙卡速通靶，300 AV 内正常清场。均耗只统计成功场次。'
            : '混沌「漆黑残响」12 层。0T 按关卡轮次统计，计入通关。均耗只计通关场次。'}{' '}
        各 {benchSamples} 场。
      </small>
      {other && (
        <small>
          {isLive ? '按第四位分行对照。' : '第四位按列名对照。'}
          {line?.id === 'phainon-song'
            ? '原预设的白厄定位也不同。带去复核时会统一为当前队伍的定位。'
            : ''}
        </small>
      )}
      {other && compare && (
        <section className="race-launch">
          <select aria-label="复核环境" value={rowIndex} onChange={(e) => choose(+e.target.value)}>
            {modes.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
          <button className="primary" onClick={() => compare(stageIds[rowIndex])}>
            只换第四位复核 <ArrowUpRight size={14} />
          </button>
        </section>
      )}
    </div>
  )
}
