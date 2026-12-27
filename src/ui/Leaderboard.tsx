import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Search,
  Trophy,
  CalendarDays,
  UsersRound,
  UserRound,
} from 'lucide-react'
import {
  buildLeaderboard,
  compareTeams,
  competitionRanks,
  rankHeroes,
  type BoardOptions,
  type BoardTeam,
  type BoardGroup,
  type HeroEntry,
} from '../engine/leaderboard'
import { character, type Config } from '../engine/model'
import { lockBench, lockedParty, type LockedBench } from './RankGear'
import { lineups, type Lineup } from '../engine/lineups'
import { benchNames, boardTiers, pressureNames, benchSamples } from '../engine/teamBench'
import { bestRace, styleNames, trialStage, type StyleFilter, type SortKind } from '../engine/rush'
import { GradePicker, RecommendationRow, TeamFaces, useScores } from './HeroIndex'
import { TeamStyle } from './RacePanel'
import { Avatar, Hint, Traits, paths, elements } from './Symbols'
import { fmt, stat, Modal } from './common'
import { RankToggle, matchesTeam, teamTerms, normalizeSearch, matchesMember } from './RankingFilters'
import './leaderboard.css'

type Filters = BoardOptions & {
  heroes: boolean
  absolute: boolean
  breadth: boolean
  keyword: string
  trait: string
  page: number
}
const defaults: Filters = {
  heroes: false,
  absolute: false,
  breadth: false,
  keyword: '',
  trait: '',
  page: 0,
  tier: 1,
  mode: -1,
  kind: 'output',
  style: 'all',
}
const sorts = { output: '输出分', sprint: '速通', pressure: '混沌实关' }
const traits = [...Object.keys(paths), ...Object.keys(elements)]
const pageSize = 10
const modes = (kind: SortKind) => (kind === 'pressure' ? pressureNames : benchNames)
function readFilters(): Filters {
  const q = new URLSearchParams(location.search)
  const kind = (Object.keys(sorts) as SortKind[]).find((k) => k === q.get('kind')) ?? defaults.kind
  const mode = Number(q.get('mode') ?? -1)
  const page = Number(q.get('page'))
  return {
    kind,
    absolute: q.get('absolute') === '1',
    heroes: q.get('list') === 'heroes',
    breadth: q.get('order') === 'breadth',
    keyword: q.get('q') ?? '',
    trait: traits.find((t) => t === q.get('trait')) ?? '',
    mode: Number.isInteger(mode) && modes(kind)[mode] ? mode : -1,
    style: (Object.keys(styleNames) as StyleFilter[]).find((k) => k === q.get('style')) ?? 'all',
    tier: boardTiers.find((t) => String(t) === q.get('tier')) ?? defaults.tier,
    page: Number.isSafeInteger(page) && page > 0 ? page - 1 : 0,
  }
}
function remember(f: Filters) {
  const url = new URL(location.href)
  url.search = '?view=rank'
  const q = url.searchParams
  if (f.absolute && !f.heroes) q.set('absolute', '1')
  if (f.heroes) q.set('list', 'heroes')
  if (f.breadth && f.heroes) q.set('order', 'breadth')
  if (f.keyword) q.set('q', f.keyword)
  if (f.trait && f.heroes) q.set('trait', f.trait)
  if (f.page) q.set('page', String(f.page + 1))
  for (const k of ['tier', 'kind', 'mode', 'style'] as const)
    if (f[k] !== defaults[k]) q.set(k, String(f[k]))
  history.replaceState(history.state, '', url)
}
function RankingHelp() {
  return (
    <Hint title="排行榜怎么算">
      <p>
        每套预设按所选档位独立推演。低配对应基础档，顶配使用极高档遗器。各环境最多 6
        场拟合自动，榜单只读预先算好的结果。
      </p>
      <p>
        <b>队伍榜</b>
        　按成绩从高到低处理。与已有代表队共享至少两名角色就归入派生，优先归给共同成员更多的队，再看代表排名。只和代表比，派生不再吸收其他队。不同形态分开计算。搜索时按队名和四名队员匹配，所有命中阵容逐队列出。用空格分隔多个条件。
      </p>
      <p>
        <b>角色榜</b>
        　取该角色参加的所有队伍，重新按同样规则分组。最佳成绩代表整队表现。独立搭配达到当前队伍榜前四分之一的门槛就算一支强队，名额向上取整，临界同分也算。最佳成绩榜只看最佳队成绩，成绩相同就并列。强队数榜先比独立强队数，数量相同再看最佳队。并列角色按实装时间从新到旧排列。
      </p>
      <p>
        输出分由评分靶前 300 AV
        均伤换算。综合分对四个玩法的分数等权平均，四靶均伤只供参考。派生队的箭头表示换出和换入的角色，分差与均伤变化都相对本组代表队。分数显示一位小数，按未取整值排。速通看
        300 AV 内最快通关记录。混沌实关看最低耗轮，同轮比较该场通关
        AV。各队各关独立选装，通关率仅供参考。均未通过时，混沌实关比较该节点最高 300 AV
        伤害，速通参考评分靶。
      </p>
      <p>
        默认在筛选结果内排名。勾选「绝对排名」后，按所选档位、环境和排行依据下的全部队伍排名，包含派生阵容。搜索或筛选队伍类型时保留全榜名次。角色搜索和属性、命途筛选保留原名次。综合输出载入混沌评分靶，最快单靶和最佳半场载入对应成绩的关卡。点队名可查看各玩法及选择关卡。
      </p>
    </Hint>
  )
}

type Actions = {
  absoluteRanks?: Map<string, number>
  searching: boolean
  filter: Filters
  open: (team: BoardTeam, hero?: string) => void
  load: (team: BoardTeam, hero?: string) => void
}
function valueLabel({ kind, mode }: Filters) {
  return kind === 'pressure'
    ? '最佳通关'
    : kind === 'sprint'
      ? '最快通关'
      : (mode < 0 ? '综合' : benchNames[mode]) + '分'
}
function meanDamage(team: BoardTeam, { tier, mode }: Filters) {
  const { modes } = team.row.tiers[tier]
  return mode < 0 ? modes.reduce((s, m) => s + m.front, 0) / modes.length : modes[mode].front
}
function DamageChange({ team, lead, filter }: { team: BoardTeam; lead: BoardTeam; filter: Filters }) {
  const original = meanDamage(lead, filter)
  if (!original) return null
  const ratio = (meanDamage(team, filter) / original - 1) * 100
  return <span>均伤 {Math.abs(ratio) < 0.05 ? '≈ 0' : (ratio > 0 ? '+' : '') + stat(ratio)}%</span>
}
function Measure({ team, filter, base }: { team: BoardTeam; filter: Filters; base?: BoardTeam }) {
  const { kind, mode, tier } = filter
  const t = team.row.tiers[tier]
  if (kind === 'output') {
    const ns = (mode < 0 ? t.modes : [t.modes[mode]]).map((m) => m.samples ?? benchSamples)
    const n =
      Math.min(...ns) === Math.max(...ns) ? String(ns[0]) : Math.min(...ns) + '–' + Math.max(...ns)
    const damage = meanDamage(team, filter)
    const delta = base ? team.score - base.score : 0
    return (
      <div className="rk-value">
        <strong>
          {stat(team.score)}
          {base && <small>{Math.abs(delta) < 0.05 ? '≈ 0' : stat(delta)}</small>}
        </strong>
        <span>
          <span className="rk-mobile">300 AV </span>
          {fmt(damage)}
        </span>
        {t.pending && <small className="pending-kit">待更新 · {n} 场</small>}
      </div>
    )
  }
  const live = kind === 'pressure'
  const { index, trial } = bestRace(t, mode, kind)
  const time = live ? trial.turnAV : trial.bestAV
  const target = live ? (index ? '下半' : '上半') : benchNames[index]
  const done = time != null
  return (
    <div className="rk-value rk-time">
      <strong>
        {done ? (
          <>
            {live && <b>{trial.bestTurn}T</b>} {stat(time)} <small>AV</small>
          </>
        ) : live ? (
          fmt(trial.bestDamage ?? 0)
        ) : (
          stat(team.score) + ' 分'
        )}
      </strong>
      <span>
        {mode < 0 && target + ' · '}
        {done
          ? '通关 ' + trial.clear + '/' + (trial.samples ?? benchSamples)
          : live
            ? '未过 · 300 AV'
            : '未过 · 输出分'}
      </span>
      {t.pending && <small className="pending-kit">待更新</small>}
    </div>
  )
}
function Identity({
  team,
  hero,
  base,
  actions,
}: {
  team: BoardTeam
  hero?: string
  base?: BoardTeam
  actions: Actions
}) {
  const { line } = team
  const names = (ids: string[]) => ids.map((id) => character(id).name).join(' / ')
  const changes =
    base &&
    [
      names(base.line.team.filter((id) => !line.team.includes(id))),
      names(line.team.filter((id) => !base.line.team.includes(id))),
    ].join(' → ')
  return (
    <button
      type="button"
      className="rk-identity"
      onClick={() => actions.open(team, hero)}
      aria-label={'查看分项 ' + line.name}
    >
      <TeamFaces
        ids={line.team}
        size={38}
        muted={base ? line.team.filter((id) => base.line.team.includes(id)) : []}
      />
      <span className="rk-names">
        <span>
          <b>{line.name}</b>
          <TeamStyle line={line} />
          {line.ex?.length ? <em>奇缘</em> : null}
        </span>
        <small>{changes ?? names(line.team)}</small>
      </span>
    </button>
  )
}
function LoadButton({ team, hero, actions }: { team: BoardTeam; hero?: string; actions: Actions }) {
  return (
    <button
      type="button"
      className="rk-load"
      aria-label={'载入队伍 ' + team.line.name}
      onClick={() => actions.load(team, hero)}
    >
      载入
      <ArrowRight size={14} />
    </button>
  )
}

function TeamRow({
  group,
  rank,
  hero,
  actions,
}: {
  group: BoardGroup
  rank?: number
  hero?: string
  actions: Actions
}) {
  const { lead, variants } = group
  const [expanded, show] = useState(false)
  const title = lead.line.name
  return (
    <div className="rk-group">
      <div className="rk-line" data-lineup={lead.line.id}>
        <span className="rk-position" data-pos={rank}>
          {rank ?? <CornerDownRight size={15} />}
        </span>
        <Identity team={lead} hero={hero} actions={actions} />
        <Measure team={lead} filter={actions.filter} />
        {actions.searching ? null : variants.length > 0 ? (
          <button
            type="button"
            className="rk-expand"
            aria-expanded={expanded}
            aria-label={title + ' 派生 ' + variants.length}
            onClick={() => show(!expanded)}
          >
            派生 {variants.length}
            <ChevronDown size={14} />
          </button>
        ) : (
          <span className="rk-none">—</span>
        )}
        <LoadButton team={lead} hero={hero} actions={actions} />
      </div>
      {expanded && (
        <div className="rk-derived" role="region" aria-label={title + ' 的派生队伍'} tabIndex={0}>
          {variants.map((team) => (
            <div className="rk-line" key={team.line.id} data-lineup={team.line.id}>
              <span className="rk-position" data-pos={actions.absoluteRanks?.get(team.line.id)}>
                {actions.absoluteRanks?.get(team.line.id) ?? <CornerDownRight size={14} />}
              </span>
              <Identity team={team} hero={hero} base={lead} actions={actions} />
              <Measure team={team} base={lead} filter={actions.filter} />
              <small className="rk-overlap">
                相同 {team.line.team.filter((id) => lead.line.team.includes(id)).length} 人
                {actions.filter.kind === 'output' && (
                  <DamageChange team={team} lead={lead} filter={actions.filter} />
                )}
              </small>
              <LoadButton team={team} hero={hero} actions={actions} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
function HeroRow({ hero, rank, actions }: { hero: HeroEntry; rank: number; actions: Actions }) {
  const [expanded, show] = useState(false)
  const { id, groups, strong } = hero
  const name = character(id).name
  const best = groups[0].lead
  return (
    <div className="rk-group">
      <div className="rk-line rk-hero">
        <span className="rk-position" data-pos={rank}>
          {rank}
        </span>
        <button className="rk-person" aria-expanded={expanded} onClick={() => show(!expanded)}>
          <Avatar id={id} size={43} />
          <span>
            <b>{name}</b>
            <Traits id={id} />
          </span>
        </button>
        <Identity team={best} hero={id} actions={actions} />
        <Measure team={best} filter={actions.filter} />
        <span className="rk-strong">
          <b>{strong}</b>
          <small> / {groups.length}</small>
        </span>
        <button
          type="button"
          className="rk-expand"
          aria-expanded={expanded}
          aria-label={name + ' 的搭配'}
          onClick={() => show(!expanded)}
        >
          搭配
          <ChevronDown size={14} />
        </button>
      </div>
      {expanded && (
        <section className="rk-combos" aria-label={name + ' 的搭配'}>
          <small>
            {name} · {groups.length} 组独立搭配，其中 {strong} 组达到强队线
          </small>
          {groups.map((group) => (
            <TeamRow key={group.lead.line.id} group={group} hero={id} actions={actions} />
          ))}
        </section>
      )}
    </div>
  )
}

type Apply = (
  l: Lineup,
  tier: number,
  stage: string,
  hero: string,
  compare?: boolean,
  cfg?: Config,
) => void
export function Leaderboard({ apply, season }: { apply: Apply; season: () => void }) {
  const { scores, error, retry } = useScores(true)
  const [filter, set] = useState(readFilters)
  const [detail, inspect] = useState<{
    team: BoardTeam
    hero?: string
    locked: LockedBench
    rival?: BoardTeam['row']
  }>()
  const root = useRef<HTMLDivElement>(null)
  const { tier, mode, kind, style, heroes, breadth, keyword, trait } = filter
  const query = normalizeSearch(keyword)
  const terms = teamTerms(heroes ? '' : keyword)
  const searching = terms.length > 0
  const absolute = !heroes && filter.absolute
  const board = useMemo(() => {
    if (!scores) return
    const available = new Set(scores.rows.map((r) => r.id))
    return buildLeaderboard(
      scores,
      { tier, mode, style, kind },
      lineups.filter((l) => available.has(l.id)),
    )
  }, [scores, tier, mode, style, kind])
  const hits = searching ? board?.ordered.filter((team) => matchesTeam(team.line, terms)) : undefined
  const groups = hits?.map((lead) => ({ lead, variants: [] })) ?? board?.teams ?? []
  const ranks = hits ? competitionRanks(hits, compareTeams) : (board?.ranks ?? [])
  const visibleHeroes = rankHeroes(board?.heroes ?? [], breadth).filter(({ hero }) => {
    const c = character(hero.id)
    return (!trait || c.path === trait || c.element === trait) && matchesMember(hero.id, query)
  })
  const total = heroes ? visibleHeroes.length : groups.length
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(filter.page, pages - 1)
  const start = page * pageSize
  const change = (patch: Partial<Filters>) => set((old) => ({ ...old, page: 0, ...patch }))
  useEffect(() => {
    remember(filter)
  }, [filter])
  function go(to: number) {
    change({ page: to })
    root.current?.scrollIntoView({ block: 'start' })
  }
  const load = (team: BoardTeam, hero?: string, stage?: string, compare?: boolean, frozen?: Config) => {
    const stageId = stage ?? trialStage(kind, mode, team.row.tiers[tier])
    const exact =
      frozen ??
      (detail?.team === team ? lockedParty(team.line, tier, stageId, detail.locked) : undefined)
    inspect(undefined)
    apply(team.line, tier, stageId, hero ?? team.line.team[0], compare, exact)
  }
  const actions: Actions = {
    filter,
    load,
    searching,
    absoluteRanks: absolute ? board?.absoluteRanks : undefined,
    open: (team, hero) =>
      inspect({
        team,
        hero,
        locked: lockBench(team.line, tier),
        rival: scores?.rows.find((r) => r.id === team.line.vs),
      }),
  }
  const secondary =
    kind === 'output' ? (mode < 0 ? '四靶均伤 · 300 AV' : '均伤 · 300 AV') : '所在节点 · 通关场次'
  return (
    <div className="rk" ref={root}>
      <div className="rk-title">
        <div>
          <h1>
            <Trophy size={24} />
            排行榜 <RankingHelp />
          </h1>
          <p>
            {heroes
              ? '看角色能组出的最佳队伍，以及有几种强势搭配。'
              : absolute
                ? '全榜计入派生队。搜索或筛选队伍类型时保留全榜名次。'
                : '按当前筛选结果排名。搜索时逐队列出所有匹配的阵容。'}
          </p>
        </div>
        <div className="rk-actions">
          <button className="rk-season" type="button" onClick={season}>
            <CalendarDays size={17} />
            本期攻略
          </button>
          <div className="rk-switch" role="group" aria-label="榜单类型">
            <button
              type="button"
              aria-pressed={!heroes}
              onClick={() => heroes && change({ heroes: false, keyword: '' })}
            >
              <UsersRound size={17} />
              队伍榜
            </button>
            <button
              type="button"
              aria-pressed={heroes}
              onClick={() => !heroes && change({ heroes: true, keyword: '' })}
            >
              <UserRound size={17} />
              角色榜
            </button>
          </div>
        </div>
      </div>
      <div className="rk-filters">
        <GradePicker four tier={tier} change={(tier) => change({ tier })} />
        <div className="race-tabs" role="group" aria-label="排行依据">
          {(Object.keys(sorts) as SortKind[]).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={kind === k}
              onClick={() =>
                change({ kind: k, mode: (k === 'pressure') === (kind === 'pressure') ? mode : -1 })
              }
            >
              {sorts[k]}
            </button>
          ))}
        </div>
        <select
          aria-label="排行环境"
          value={mode}
          onChange={(e) => change({ mode: Number(e.target.value) })}
        >
          <option value={-1}>
            {kind === 'pressure' ? '最佳半场' : kind === 'sprint' ? '最快单靶' : '四靶综合'}
          </option>
          {modes(kind).map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="队伍类型"
          value={style}
          onChange={(e) => change({ style: e.target.value as StyleFilter })}
        >
          {(Object.keys(styleNames) as StyleFilter[]).map((k) => (
            <option value={k} key={k}>
              {k === 'all' ? '全部队伍' : styleNames[k]}
            </option>
          ))}
        </select>
        <div className="rk-search">
          <Search size={16} />
          <input
            type="search"
            value={keyword}
            onChange={(e) => change({ keyword: e.target.value })}
            aria-label={heroes ? '搜索榜单角色' : '搜索阵容或队员'}
            placeholder={heroes ? '搜索角色' : '搜队名或队员，空格组合'}
          />
        </div>
      </div>
      {error ? (
        <div className="warning" role="alert">
          未能读取预设评分。
          <button className="link" onClick={retry}>
            重试
          </button>
        </div>
      ) : !board ? (
        <p role="status">正在读取评分…</p>
      ) : (
        <>
          <div className="rk-summary">
            <div aria-live="polite">
              {heroes ? (
                <>
                  <b>{total}</b> 名角色 <span>·</span> 强队线{' '}
                  {kind === 'output' && board.cutoff
                    ? stat(board.cutoff.score) + ' 分'
                    : '代表队前 25%'}
                  <span>·</span> 按整队成绩统计
                </>
              ) : searching ? (
                <>
                  匹配 <b>{total}</b> 支队伍 <span>·</span> 已含派生队
                </>
              ) : (
                <>
                  <b>{board.teams.length}</b> 支代表队 <span>·</span> {board.count - board.teams.length}{' '}
                  套派生 <span>·</span> 共 {board.count} 套预设
                </>
              )}
            </div>
            {!heroes && (
              <RankToggle checked={absolute} onChange={(absolute) => change({ absolute, page })} />
            )}
            {heroes ? (
              <div className="rk-extra">
                <select
                  aria-label="角色排序"
                  value={breadth ? 'breadth' : 'best'}
                  onChange={(e) => change({ breadth: e.target.value === 'breadth' })}
                >
                  <option value="best">最佳成绩优先</option>
                  <option value="breadth">强队数优先</option>
                </select>
                <select
                  aria-label="命途或属性"
                  value={trait}
                  onChange={(e) => change({ trait: e.target.value })}
                >
                  <option value="">全部角色</option>
                  <optgroup label="命途">
                    {Object.keys(paths).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </optgroup>
                  <optgroup label="属性">
                    {Object.keys(elements).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </optgroup>
                </select>
              </div>
            ) : (
              <small>
                {kind === 'pressure'
                  ? '漆黑残响 · 第 12 层'
                  : kind === 'sprint'
                    ? '速通靶 · 300 AV 内清场'
                    : '评分靶 · 前 300 AV'}
                {' · '}每项最多 {scores?.samples} 场
              </small>
            )}
          </div>
          {!total ? (
            <div className="rk-empty">
              没有符合条件的{heroes ? '角色' : '队伍'}
              <button className="link" onClick={() => change({ keyword: '', trait: '', style: 'all' })}>
                清除筛选
              </button>
            </div>
          ) : (
            <div
              className={searching ? 'rk-list rk-results' : 'rk-list'}
              key={JSON.stringify({ ...filter, absolute: undefined })}
            >
              <div className={'rk-line rk-head' + (heroes ? ' rk-hero' : '')}>
                <span>{absolute ? '全榜名次' : '名次'}</span>
                {heroes && <span>角色</span>}
                <span>
                  {heroes ? '最佳队伍' : searching ? '匹配队伍' : '代表队'}{' '}
                  <small>· 点击队名看分项</small>
                </span>
                <div className="rk-value">
                  <b>{valueLabel(filter)}</b>
                  <span>{secondary}</span>
                </div>
                {!searching && <span>{heroes ? '强队 / 搭配' : '派生队伍'}</span>}
                <span>{heroes ? '详情' : '使用'}</span>
              </div>
              {heroes
                ? visibleHeroes
                    .slice(start, start + pageSize)
                    .map(({ hero, rank }) => (
                      <HeroRow key={hero.id} hero={hero} rank={rank} actions={actions} />
                    ))
                : groups
                    .slice(start, start + pageSize)
                    .map((group, i) => (
                      <TeamRow
                        key={group.lead.line.id}
                        group={group}
                        rank={actions.absoluteRanks?.get(group.lead.line.id) ?? ranks[start + i]}
                        actions={actions}
                      />
                    ))}
            </div>
          )}
          {pages > 1 && (
            <div className="rk-pages">
              <button type="button" aria-label="上一页" disabled={!page} onClick={() => go(page - 1)}>
                <ChevronLeft size={16} />
              </button>
              {Array.from({ length: pages }, (_, i) => i)
                .filter((i) => !i || i === pages - 1 || Math.abs(i - page) <= 1)
                .map((i) => (
                  <button
                    key={i}
                    type="button"
                    aria-current={i === page ? 'page' : undefined}
                    onClick={() => go(i)}
                  >
                    {i + 1}
                  </button>
                ))}
              <button
                type="button"
                aria-label="下一页"
                disabled={page === pages - 1}
                onClick={() => go(page + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}
      {detail && (
        <Modal wide title="队伍分项" close={() => inspect(undefined)}>
          <RecommendationRow
            details
            line={detail.team.line}
            score={detail.team.row}
            locked={detail.locked}
            selected={detail.hero ?? ''}
            tier={tier}
            mode={mode}
            kind={kind}
            rival={detail.rival}
            apply={(stage, compare, cfg) => load(detail.team, detail.hero, stage, compare, cfg)}
          />
        </Modal>
      )}
    </div>
  )
}
