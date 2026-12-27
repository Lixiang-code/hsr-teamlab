import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Search,
  Trophy,
  UsersRound,
  UserRound,
} from 'lucide-react'
import {
  buildLeaderboard,
  compareHeroes,
  type BoardOptions,
  type BoardTeam,
  type BoardGroup,
  type HeroEntry,
} from '../engine/leaderboard'
import { character } from '../engine/model'
import { lineups, type Lineup } from '../engine/lineups'
import { benchNames, boardTiers, pressureNames } from '../engine/teamBench'
import {
  sprintSummary,
  styleNames,
  summarize,
  trialStage,
  type StyleFilter,
  type SortKind,
} from '../engine/rush'
import { GradePicker, RecommendationRow, TeamFaces, useScores } from './HeroIndex'
import { TeamStyle } from './RacePanel'
import { Avatar, Hint, Traits, paths, elements } from './Symbols'
import { fmt, stat, Modal } from './common'
import './leaderboard.css'

type Filters = BoardOptions & {
  heroes: boolean
  breadth: boolean
  keyword: string
  trait: string
  page: number
}
const defaults: Filters = {
  heroes: false,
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
const normalize = (text: string) => text.toLowerCase().replace(/lv|[.\s·★&]/g, '')
function readFilters(): Filters {
  const q = new URLSearchParams(location.search)
  const kind = (Object.keys(sorts) as SortKind[]).find((k) => k === q.get('kind')) ?? defaults.kind
  const mode = Number(q.get('mode') ?? -1)
  const page = Number(q.get('page'))
  return {
    kind,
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
        每套预设按所选档位独立推演。低配对应基础档，顶配使用极高档遗器。各环境均为 6
        场拟合自动，榜单只读预先算好的结果。
      </p>
      <p>
        <b>队伍榜</b>
        　按成绩从高到低处理。与已有代表队共享至少两名角色就归入派生，优先归给共同成员更多的队，再看代表排名。只和代表比，派生不再吸收其他队。不同形态分开计算。
      </p>
      <p>
        <b>角色榜</b>
        　取该角色参加的所有队伍，重新按同样规则分组。最佳成绩代表整队表现。独立搭配达到当前队伍榜前四分之一的门槛就算一支强队，名额向上取整，临界同分也算。两种排序互为同分时的第二依据。两项都相同则并列。
      </p>
      <p>
        输出分由评分靶前 300 AV
        均伤换算。综合分对四个玩法的分数等权平均，四靶均伤只供参考。派生队的箭头表示换出和换入的角色，分差与均伤变化都相对本组代表队。分数显示一位小数，按未取整值排。速通先看
        300 AV 内的通关次数，再看成功场次平均用时。混沌实关先看「漆黑残响」12 层 0T
        次数，再看通关次数和用时。同成绩时按输出分排。
      </p>
      <p>
        队伍搜索在命中的预设里重新排名。角色搜索和属性、命途筛选保留原名次。综合榜载入默认选混沌，实关合计载入上半。点队名可查看各玩法及选择关卡。
      </p>
    </Hint>
  )
}

type Actions = {
  filter: Filters
  open: (team: BoardTeam, hero?: string) => void
  load: (team: BoardTeam, hero?: string) => void
}
function valueLabel({ kind, mode }: Filters) {
  return kind === 'pressure'
    ? '实关 0T'
    : kind === 'sprint'
      ? '速通场次'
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
      </div>
    )
  }
  const live = kind === 'pressure'
  const race = live ? summarize(mode < 0 ? t.pressure : [t.pressure[mode]]) : sprintSummary(t, mode)
  return (
    <div className="rk-value">
      <strong>
        <small className="rk-mobile">{live ? '0T ' : '通关 '}</small>
        {live ? race.zero : race.clear}
        <small> / {race.count}</small>
      </strong>
      <span>
        {live && '通关 ' + race.clear + ' · '}
        {race.meanAV === null ? '未通关' : stat(race.meanAV) + ' AV'}
      </span>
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
      <div className="rk-line">
        <span className="rk-position" data-pos={rank}>
          {rank ?? <CornerDownRight size={15} />}
        </span>
        <Identity team={lead} hero={hero} actions={actions} />
        <Measure team={lead} filter={actions.filter} />
        {variants.length > 0 ? (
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
            <div className="rk-line" key={team.line.id}>
              <span className="rk-position">
                <CornerDownRight size={14} />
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

type Apply = (l: Lineup, tier: number, stage: string, hero: string, compare?: boolean) => void
export function Leaderboard({ apply }: { apply: Apply }) {
  const { scores, error, retry } = useScores(true)
  const [filter, set] = useState(readFilters)
  const [detail, inspect] = useState<{ team: BoardTeam; hero?: string }>()
  const root = useRef<HTMLDivElement>(null)
  const { tier, mode, kind, style, heroes, breadth, keyword, trait } = filter
  const query = normalize(keyword)
  const teamQuery = heroes ? '' : query
  const board = useMemo(() => {
    if (!scores) return
    const candidates = teamQuery
      ? lineups.filter((l) =>
          normalize(l.name + ' ' + l.team.map((id) => character(id).name).join(' ')).includes(
            teamQuery,
          ),
        )
      : lineups
    return buildLeaderboard(scores, { tier, mode, style, kind }, candidates)
  }, [scores, tier, mode, style, kind, teamQuery])
  const heroesInOrder = [...(board?.heroes ?? [])]
  if (breadth) heroesInOrder.sort((a, b) => compareHeroes(a, b, true))
  let rank = 0
  const visibleHeroes = heroesInOrder
    .map((hero, i) => {
      if (!i || compareHeroes(hero, heroesInOrder[i - 1], breadth) !== 0) rank = i + 1
      return { hero, rank }
    })
    .filter(({ hero }) => {
      const c = character(hero.id)
      return (
        (!trait || c.path === trait || c.element === trait) &&
        normalize(c.name + hero.id).includes(query)
      )
    })
  const total = heroes ? visibleHeroes.length : (board?.teams.length ?? 0)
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
  const load = (team: BoardTeam, hero?: string, stage?: string, compare?: boolean) => {
    inspect(undefined)
    apply(team.line, tier, stage ?? trialStage(kind, mode), hero ?? team.line.team[0], compare)
  }
  const actions: Actions = { filter, load, open: (team, hero) => inspect({ team, hero }) }
  const secondary =
    kind === 'output'
      ? mode < 0
        ? '四靶均伤 · 300 AV'
        : '均伤 · 300 AV'
      : kind === 'pressure'
        ? '通关 · 均耗'
        : '通关均耗'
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
              : '共享两名及以上角色的阵容归为派生，展开即可对比。'}
          </p>
        </div>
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
          <option value={-1}>{kind === 'pressure' ? '上下半合计' : '四靶综合'}</option>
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
            placeholder={heroes ? '搜索角色' : '搜索阵容或队员'}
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
              ) : (
                <>
                  <b>{board.teams.length}</b> 支代表队 <span>·</span> {board.count - board.teams.length}{' '}
                  套派生 <span>·</span> {teamQuery ? '匹配' : '共'} {board.count} 套预设
                </>
              )}
            </div>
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
                {' · '}每项 {scores?.samples} 场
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
            <div className="rk-list" key={JSON.stringify(filter)}>
              <div className={'rk-line rk-head' + (heroes ? ' rk-hero' : '')}>
                <span>名次</span>
                {heroes && <span>角色</span>}
                <span>
                  {heroes ? '最佳队伍' : '代表队'} <small>· 点击队名看分项</small>
                </span>
                <div className="rk-value">
                  <b>{valueLabel(filter)}</b>
                  <span>{secondary}</span>
                </div>
                <span>{heroes ? '强队 / 搭配' : '派生队伍'}</span>
                <span>{heroes ? '详情' : '使用'}</span>
              </div>
              {heroes
                ? visibleHeroes
                    .slice(start, start + pageSize)
                    .map(({ hero, rank }) => (
                      <HeroRow key={hero.id} hero={hero} rank={rank} actions={actions} />
                    ))
                : board.teams
                    .slice(start, start + pageSize)
                    .map((group, i) => (
                      <TeamRow
                        key={group.lead.line.id}
                        group={group}
                        rank={start + i + 1}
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
            selected={detail.hero ?? ''}
            tier={tier}
            mode={mode}
            kind={kind}
            rival={scores?.rows.find((r) => r.id === detail.team.line.vs)}
            apply={(stage, compare) => load(detail.team, detail.hero, stage, compare)}
          />
        </Modal>
      )}
    </div>
  )
}
