import { useState, type ReactNode } from 'react'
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
import { styleNames, bestRace, type SortKind } from '../engine/rush'
import { RankGear, PreviewButton, benchPages, lockBench, type LockedBench } from './RankGear'
import { BenchFits, RankLineup } from './BenchFits'
import type { Lineup } from '../engine/lineups'
import { character, type Config } from '../engine/model'
import { fmt, stat } from './common'
import './race.css'

export function TeamStyle({ line }: { line: Lineup }) {
  return (
    <span className={'race-tag ' + (line.style ?? 'safe')}>
      {line.id.startsWith('scout-') ? '探索 · ' : ''}
      {line.style ? styleNames[line.style] : '带生存'}
    </span>
  )
}
export function RaceSummary({ data, mode, kind }: { data: TierMark; mode: number; kind: SortKind }) {
  const live = kind === 'pressure'
  const { index, trial } = bestRace(data, mode, kind)
  const env = live ? (index ? '混沌下半' : '混沌上半') : benchNames[index] + '速通'
  const fastest = live ? trial.turnAV : trial.bestAV
  return (
    <div className="race-strip">
      <span>
        <Timer size={13} />
        {kind === 'output' ? '单独选装 · ' : ''}
        {env}{' '}
        {fastest == null ? (
          '未通过'
        ) : (
          <b>
            {live && trial.bestTurn + 'T · '}
            {stat(fastest)} 行动值
          </b>
        )}
      </span>
      {trial.clear > 0 && (
        <span>
          通关 {trial.clear}/{trial.samples ?? benchSamples}
        </span>
      )}
      {live && trial.zero > 0 && (
        <span>
          0T {trial.zero}/{trial.samples ?? benchSamples}
        </span>
      )}
      {live && !trial.clear && <span>最高 300 行动值伤害 {fmt(trial.bestDamage ?? 0)}</span>}
    </div>
  )
}
export function RacePanel({
  row,
  targetsOnly = false,
  rankScores,
  tier,
  action,
  locked,
  hero,
  registeredStars,
  kind = 'output',
  initialMode = -1,
  rival,
  reference,
  line,
  compare,
}: {
  row: BenchRow
  targetsOnly?: boolean
  rankScores?: ReactNode
  tier: number
  kind?: SortKind
  initialMode?: number
  action?: (id: string, cfg?: Config) => void
  locked?: LockedBench
  hero?: string
  registeredStars?: number
  rival?: BenchRow
  reference?: Lineup
  line?: Lineup
  compare?: (id: string) => void
}) {
  // 角色推荐的分项也会隐藏实关，只有常规榜传入整队评分与独立左栏。
  const rankDetails = !!(targetsOnly && rankScores && line)
  const [selected, view] = useState(kind)
  const [preview, showPreview] = useState<{ pages: ReturnType<typeof benchPages>; slot: number }>()
  const inspect = (slot: number) => {
    if (line)
      showPreview({
        pages: benchPages(line, tier, data, locked ?? lockBench(line, tier), targetsOnly),
        slot,
      })
  }
  const data = row.tiers[tier],
    isLive = selected === 'pressure'
  const [vs, on] = useState(false)
  const other = vs && rival ? rival.tiers[tier] : undefined
  const modes = isLive ? pressureNames : benchNames,
    stageIds = isLive ? pressureStages : selected === 'sprint' ? sprintModes : benchModes
  const startMode = (type: SortKind) =>
    initialMode >= 0 && (type === 'pressure') === (kind === 'pressure')
      ? initialMode
      : type === 'output'
        ? 0
        : bestRace(data, -1, type).index
  const [target, choose] = useState(() => startMode(kind))
  const rowIndex = target >= modes.length ? 0 : target
  const trial = (t: TierMark, i: number) => (isLive ? t.pressure[i] : t.modes[i].sprint)
  const time = (v: number | null) => (v == null ? '—' : stat(v))
  const rate = (v: number, samples = benchSamples) => v + ' / ' + samples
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
        <span>{rate(tt.clear, tt.samples)}</span>
        <span>{time(tt.bestAV)}</span>
      </>
    )
  }
  const ours = line && character(line.team[3]).name,
    theirs = reference && character(reference.team[3]).name
  const rules = (
    <small>
      {selected === 'output'
        ? '当期校准评分靶，末波最后一敌锁血。只按前 300 行动值均伤计分。'
        : selected === 'sprint'
          ? '当期校准速通靶，300 行动值内正常清场。显示最快通关单场。'
          : '混沌「漆黑残响」12 层。先看最低耗轮、再看该轮数里的最快通关。'}{' '}
      各项最多 {benchSamples} 场。
    </small>
  )
  const panel = (
    <div className={rankDetails ? 'race-panel rd-results' : 'race-panel bench-details'}>
      {rankDetails && rankScores}
      <section className="race-tabs" role="group" aria-label="分项内容">
        {(['output', 'sprint', 'pressure'] as const)
          .filter((type) => !targetsOnly || type !== 'pressure')
          .map((type, i) => (
            <button
              key={type}
              aria-pressed={selected === type}
              onClick={() => {
                view(type)
                choose(startMode(type))
              }}
            >
              {['输出分', '速通靶', '混沌实关'][i]}
            </button>
          ))}
      </section>
      {line && (!rankDetails || (rival && reference)) && (
        <div className="rank-fit-actions">
          {!rankDetails && (
            <PreviewButton open={() => inspect(Math.max(0, line.team.indexOf(hero ?? '')))} />
          )}
          {rival && reference && (
            <section className="race-choice">
              <button className="race-compare" aria-pressed={vs} onClick={() => on(!vs)}>
                <ArrowLeftRight size={14} />
                {vs ? '关闭对照' : '对比生存位'} · {ours} / {theirs}
              </button>
            </section>
          )}
        </div>
      )}
      {line && preview && (
        <RankGear
          line={line}
          tier={tier}
          pages={preview.pages}
          initial={stageIds[rowIndex]}
          registeredStars={registeredStars}
          start={preview.slot}
          close={() => showPreview(undefined)}
          use={action}
        />
      )}
      {isLive ? (
        <section className="race-table race-live">
          <div className="race-head">
            <b>漆黑残响</b>
            <b>最佳轮次</b>
            <b>通关</b>
            <b>最快行动值</b>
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
                  <span>
                    {t.bestTurn == null ? '—' : t.bestTurn + 'T'}
                    {t.zero > 0 && <small>0T {rate(t.zero, t.samples)}</small>}
                  </span>
                  <span>
                    {rate(t.clear, t.samples)}
                    {t.clear !== t.flawless && <small>无减员 {t.flawless}</small>}
                  </span>
                  <span>{time(t.turnAV ?? null)}</span>
                  <span>{rate(t.wipe, t.samples)}</span>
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
                <b>{selected === 'output' ? '前 300 行动值' : '最快行动值'}</b>
                <b>
                  {theirs}
                  <small>{selected === 'output' ? '评分' : '通关'}</small>
                </b>
                <b>{selected === 'output' ? '前 300 行动值' : '最快行动值'}</b>
              </>
            ) : selected === 'output' ? (
              <>
                <b>输出分</b>
                <b>前 300 行动值</b>
                <b>场均击杀</b>
                <b>全员存活</b>
              </>
            ) : (
              <>
                <b>通关</b>
                <b>最快行动值</b>
                <b>无减员通关</b>
                <b>团灭</b>
              </>
            )}
          </div>
          {modes.map((m, i) => {
            const t = trial(data, i)
            return (
              <div
                key={m}
                className={other ? 'race-dual' : ''}
                data-selected={(rankDetails && rowIndex === i) || undefined}
              >
                {rankDetails ? (
                  <button
                    type="button"
                    className="rd-stage"
                    aria-pressed={rowIndex === i}
                    aria-label={'选择' + m + (selected === 'output' ? '评分靶' : '速通靶')}
                    onClick={() => choose(i)}
                  >
                    {m}
                  </button>
                ) : action ? (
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
                    <span>{rate(data.modes[i].alive, data.modes[i].samples)}</span>
                  </>
                ) : (
                  <>
                    <span>{rate(t.flawless, t.samples)}</span>
                    <span>{rate(t.wipe, t.samples)}</span>
                  </>
                )}
              </div>
            )
          })}
        </section>
      )}
      {!rankDetails && rules}
      {line && !other && (
        <BenchFits
          rankDetails={rankDetails}
          key={selected + line.id + tier}
          line={line}
          tier={tier}
          kind={selected}
          index={rowIndex}
          choose={choose}
          locked={locked}
          hero={hero}
          registeredStars={registeredStars}
          apply={action}
        />
      )}
      {other && !rankDetails && (
        <small>
          {isLive ? '按第四位分行对照。' : '第四位按列名对照。'}
          上榜方案分别选装。只换第四位复核时，前三人保留当前实际配装。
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
      {rankDetails && (
        <details className="rd-info">
          <summary>{other ? '成绩与复核规则' : '成绩说明'}</summary>
          {rules}
          {!other && <RaceSummary data={data} mode={rowIndex} kind={selected} />}
          {other && (
            <p>第四位按列名对照。上榜方案分别选装。只换第四位复核时，前三人保留当前实际配装。</p>
          )}
        </details>
      )}
    </div>
  )
  if (!rankDetails || !line) return panel
  return (
    <>
      <RankLineup
        line={line}
        tier={tier}
        locked={locked}
        stage={stageIds[rowIndex]}
        hero={hero}
        badges={<TeamStyle line={line} />}
        open={inspect}
        load={action ? () => action(stageIds[rowIndex]) : undefined}
      />
      {panel}
    </>
  )
}
