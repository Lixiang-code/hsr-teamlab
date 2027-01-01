import { Check, ChevronRight, SlidersHorizontal } from 'lucide-react'
import type { Mode, Stage } from '../engine/stageTypes'
import { mocSeasons, type MocSide, type MocSeasonId } from '../engine/moc'
import { allStages, ratingStages, sprintStages, modeNames, stageTag, getStage } from '../engine/stages'
import { enemyCatalog } from '../engine/enemyCatalog'
import { asEnemyName } from '../engine/challengeAS'
import { defaultEncounter } from '../engine/model'
import { activeSeasons } from './seasonOrder'
import { SeasonGuide } from './SeasonGuide'
import { SeasonTabs } from './SeasonTabs'
import { ElementIcon } from './Symbols'
import { KingHP } from './KingHealth'
import { StageInfo, activeStage } from './Stages'
import type { PartyActions } from './Party'
import { withoutWarehouse } from './warehouseDisplay'

const targets = [...ratingStages, ...sprintStages, ...allStages.filter((s) => s.neutral)]
const stages = allStages.filter((s) => !s.neutral)
const period = (s: Stage) => s.peak?.period.toString() ?? s.season ?? s.id.split('-')[1]
const level = (s: Stage) => s.floor ?? 0
const slot = (s: Stage) =>
  s.peak
    ? s.peak.knight
      ? '骑士' + ['', '一', '二', '三'][s.peak.knight]
      : s.peak.role === 'plight'
        ? '绝境'
        : '王棋'
    : s.side === 'third'
      ? '星启第三队'
      : s.mode === 'as'
        ? s.side === 'upper'
          ? '节点一'
          : '节点二'
        : s.side === 'upper'
          ? '上半'
          : '下半'
function name(s: Stage) {
  if (s.peak) return '第 ' + s.peak.period + ' 期 · ' + s.peak.title
  return s.name.split(' · ')[0].replace(/其四$/, '')
}
export function challengeLabel(a: Pick<PartyActions, 'cfg'>) {
  const s = activeStage(a.cfg)
  if (!s) return a.cfg.encounter ? '自定义实战' : '固定单靶'
  if (s.neutral) return s.name
  const buff = s.choices?.find((x) => x.key === a.cfg.encounter?.challengeChoice) ?? s.choices?.[0]
  return [name(s), s.floor && difficulty(s), slot(s), buff?.name].filter(Boolean).join(' · ')
}
const difficulty = (s: Stage) => (s.mode === 'as' ? '难度 ' + s.floor : '第 ' + s.floor + ' 层')
// 多队混沌已收录的其他楼层也可载入，沿用原来的分波、轮数与开场设置。
const hallExtras: Stage[] = mocSeasons.flatMap((s) =>
  s.floors.flatMap((f) =>
    (['upper', 'lower', 'third'] as const).flatMap((side) => {
      const waves = f[side]
      if (
        !waves ||
        stages.some(
          (t) => t.mode === 'moc' && t.season === s.id && t.floor === f.floor && t.side === side,
        )
      )
        return []
      return [
        {
          id: 'floor-' + s.id + '-' + f.floor + '-' + side,
          mode: 'moc' as const,
          season: s.id,
          floor: f.floor,
          side,
          level: f.level,
          name: s.name,
          limit: 50 + f.turns * 100,
          waves,
          source: '',
          note: s.summary,
          caveat: '',
        },
      ]
    }),
  ),
)
const available = [...stages, ...hallExtras]
function enemy(s: Stage) {
  const wave = s.waves.at(-1) ?? []
  const target = wave[s.bossSlot ?? -1] ?? wave.find((e) => e.rank === 'elite') ?? wave[0]
  const id = target?.enemyId
  const label =
    (id && (asEnemyName(s.id, id) ?? enemyCatalog[id]?.name)) ||
    '第 ' + s.waves.length + ' 波 · ' + wave.length + ' 名敌人'
  return { label, weak: target?.weaknesses ?? [] }
}
function same(a: Stage, b: Stage) {
  return a.mode === b.mode && period(a) === period(b) && level(a) === level(b) && slot(a) === slot(b)
}
function shortlist(mode: Mode, current: boolean) {
  const latest = getStage(activeSeasons().find((x) => x.mode === mode)!.first.id)!
  return available
    .filter((s) => s.mode === mode && (period(s) === period(latest)) === current)
    .sort(
      (a, b) =>
        Number(period(b)) - Number(period(a)) ||
        level(b) - level(a) ||
        (a.peak?.knight ?? (a.peak?.role === 'plight' ? 5 : 4)) -
          (b.peak?.knight ?? (b.peak?.role === 'plight' ? 5 : 4)),
    )
}

export function ChallengePicker({ a }: { a: PartyActions }) {
  const { cfg, stage, replaceConfig } = a
  const env = activeStage(cfg)
  const mode = env?.mode ?? activeSeasons()[0].mode
  const current = !!env && shortlist(mode, true).some((s) => period(s) === period(env))
  const tab = !env || env.neutral ? 'custom' : current ? 'current' : 'past'
  const pool = shortlist(mode, current)
  const periodList = pool.filter((s, i) => pool.findIndex((t) => period(t) === period(s)) === i)
  const group = env ? pool.filter((s) => period(s) === period(env)) : []
  const floors = group.filter((s, i) => group.findIndex((t) => level(t) === level(s)) === i)
  const nodes = group.filter((s) => env && level(s) === level(env))
  function select(s: Stage) {
    if (s.id.startsWith('floor-')) a.hall(s.season as MocSeasonId, s.floor!, s.side as MocSide)
    else stage(s.id)
  }
  function chooseMode(m: Mode, recent: boolean) {
    const list = shortlist(m, recent)
    if (!list.length) return
    const newest = recent ? getStage(activeSeasons().find((t) => t.mode === m)!.first.id)! : list[0]
    const top = list.filter((s) => period(s) === period(newest) && level(s) === level(newest))
    select(
      (env && !env.neutral && m === mode && top.find((s) => slot(s) === slot(env))) ||
        top.find((s) => s.peak?.role === 'plight') ||
        newest,
    )
  }
  function custom(fixed: boolean) {
    replaceConfig({
      ...withoutWarehouse(cfg),
      tactic: undefined,
      enemyLevel: 95,
      cycles: 3,
      encounter: fixed
        ? undefined
        : {
            ...defaultEncounter(),
            initiator: cfg.encounter?.initiator,
            techniques: cfg.encounter?.techniques,
          },
    })
  }
  return (
    <>
      <div className="ch-toolbar">
        <div className="ch-tabs" role="group" aria-label="挑战分类">
          {(
            [
              ['current', '本期挑战'],
              ['past', '历史挑战'],
              ['custom', '自定义'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => {
                if (tab === key) return
                if (key === 'custom') stage(targets[0].id)
                else chooseMode(mode, key === 'current')
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {tab !== 'custom' && env && (
          <div className="ch-period">
            {tab === 'past' ? (
              <select
                aria-label="历史赛期"
                value={period(env)}
                onChange={(e) => {
                  const options = pool.filter((s) => period(s) === e.target.value)
                  select(
                    options.find((s) => level(s) === level(options[0]) && slot(s) === slot(env)) ??
                      options[0],
                  )
                }}
              >
                {periodList.map((s) => (
                  <option key={s.id} value={period(s)}>
                    {name(s)}
                  </option>
                ))}
              </select>
            ) : (
              <b>{name(env)}</b>
            )}
            {floors.length > 1 ? (
              <select
                aria-label="挑战难度"
                value={level(env)}
                onChange={(e) => {
                  const rows = group.filter((s) => s.floor === Number(e.target.value))
                  select(rows.find((s) => s.side === env.side) ?? rows[0])
                }}
              >
                {floors.map((s) => (
                  <option key={s.id} value={level(s)}>
                    {difficulty(s)}
                  </option>
                ))}
              </select>
            ) : env.floor ? (
              <span>{difficulty(env)}</span>
            ) : null}
            {mode !== 'king' && (
              <SeasonGuide stage={env} options={stages.filter((s) => s.mode === mode)} change={stage} />
            )}
          </div>
        )}
      </div>
      {tab !== 'custom' && env ? (
        <div className="ch-stage">
          {current ? (
            <SeasonTabs
              label="本期玩法"
              mode={mode}
              choose={(t) => {
                if (t.mode !== mode) chooseMode(t.mode, true)
              }}
            />
          ) : (
            <div className="sb-tabs season-tabs" role="group" aria-label="历史玩法">
              {activeSeasons().map((t) => (
                <button
                  key={t.mode}
                  aria-pressed={mode === t.mode}
                  disabled={!shortlist(t.mode, false).length}
                  onClick={() => {
                    if (mode !== t.mode) chooseMode(t.mode, false)
                  }}
                >
                  {t.mode === 'king' ? '异相仲裁' : modeNames[t.mode]}
                </button>
              ))}
            </div>
          )}
          <div className="ch-nodes" data-count={nodes.length} role="group" aria-label="挑战节点">
            {nodes.map((s) => {
              const selected = same(s, env),
                { label, weak } = enemy(s)
              return (
                <button
                  key={s.id}
                  data-stage={s.id}
                  aria-pressed={selected}
                  onClick={() => {
                    if (!selected) select(s)
                  }}
                >
                  <span className="ch-slot">
                    {slot(s)}
                    {selected ? <Check size={16} /> : <ChevronRight size={14} />}
                  </span>
                  <strong>{label}</strong>
                  <span className="ch-weak" aria-label={'弱点 ' + weak.join('、')}>
                    {weak.map((w) => (
                      <ElementIcon name={w} key={w} size={18} />
                    ))}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <>
          <div className="ch-custom" role="group" aria-label="自定义挑战">
            <button aria-pressed={!!env?.neutral} onClick={() => !env?.neutral && stage(targets[0].id)}>
              通用假想敌
            </button>
            <button
              aria-pressed={!!cfg.encounter && !env}
              onClick={() => {
                if (env || !cfg.encounter) custom(false)
              }}
            >
              自定义实战
            </button>
            <button aria-pressed={!cfg.encounter} onClick={() => cfg.encounter && custom(true)}>
              固定单靶
            </button>
          </div>
          {env?.neutral ? (
            <select aria-label="通用假想敌" value={env.id} onChange={(e) => stage(e.target.value)}>
              {targets.map((t) => (
                <option value={t.id} key={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="battle-preview">
              <b>
                等级 {cfg.enemyLevel} · {stageTag(cfg)}
              </b>
              <button className="link" onClick={() => a.open('settings')}>
                <SlidersHorizontal size={15} />
                配置目标
              </button>
            </div>
          )}
          {!cfg.encounter && <p className="hint">固定单靶只估算直伤，不触发神君和奇缘追击。</p>}
        </>
      )}
      {env && (
        <>
          <KingHP id={env.id} />
          <StageInfo
            key={env.id}
            stage={env}
            choice={cfg.encounter?.challengeChoice}
            select={(key) => stage(env.id, key)}
            challenge={!env.neutral}
          />
        </>
      )}
    </>
  )
}
