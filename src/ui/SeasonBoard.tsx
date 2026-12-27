import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  LayoutGrid,
  ListOrdered,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Pin,
  Search,
  Trophy,
  X,
} from 'lucide-react'
import { RankGear, PreviewButton, gearPage, presetParty } from './RankGear'
import { seasonStamp } from '../engine/benchWinners'
import { useBoardRevision } from './LiveBoard'
import { competitionRanks, groupRanked } from '../engine/leaderboard'
import { RankToggle, matchesTeam, teamTerms } from './RankingFilters'
import { type Lineup, lineups } from '../engine/lineups'
import { character, identity, type Config } from '../engine/model'
import { gradeStars } from '../engine/gradeStars'
import { recommendedCone } from '../engine/conePlans'
import { coneName } from './ConeFit'
import { roleFor } from '../engine/relicPlans'
import { loadSeason, type SeasonRow, seasonOrder } from '../engine/seasonRanking'
import {
  outgoingTargets,
  seasonTargets as baseTargets,
  type SeasonTarget,
} from '../engine/seasonTargets'
import { getStage, modes, modeNames } from '../engine/stages'
import { benchGrades, benchSamples, boardTiers } from '../engine/teamBench'
import { GradePicker, TeamFaces } from './HeroIndex'
import { TeamStyle } from './RacePanel'
import { Avatar, Hint } from './Symbols'
import { fmt, Modal, stat } from './common'
import './leaderboard.css'
import './season-board.css'
import { SeasonPlans } from './SeasonPlans'
import type { PlanBias, PlanEntry } from '../engine/seasonPlans'

type Props = {
  apply: (party: Config) => void
  ranking: () => void
}
type Entry = { line: Lineup; row: SeasonRow }
type Filter = 'all' | 'clear' | 'zero' | 'goal' | 'full'
type Selection = {
  plan?: PlanBias
  pair: boolean
  free: boolean
  target: SeasonTarget
  tier: number
  query: string
  filter: Filter
  page: number
  picks: Record<string, string>
  includeUsed: boolean
  absolute: boolean
}
type Data = Awaited<ReturnType<typeof loadSeason>>
const pageSize = 10
const teams = new Map(lineups.map((l) => [l.id, l]))
const targets = new Map([...outgoingTargets, ...baseTargets].map((t) => [t.id, t]))
const activeList = () => (seasonStamp('as-3022-4-1') ? outgoingTargets : baseTargets)
const points = (t: SeasonTarget) => t.mode === 'pf' || t.mode === 'as'
const shared = (t: SeasonTarget) => t.mode !== 'king' || getStage(t.id)?.peak?.role === 'knight'

function available(t: SeasonTarget): [Filter, string][] {
  const options: [Filter, string][] = [['all', '全部成绩']]
  if (points(t)) {
    options.push(['goal', '达标 · ' + fmt(t.goal ?? 0) + ' 分'], ['full', '只看满分'])
  } else {
    options.push(['zero', '只看 0T'])
    if (t.mode === 'king' && t.maxScore === 3) options.push(['full', '最快场三星'])
  }
  options.push(['clear', '只看通关'])
  return options
}

function matches(filter: Filter, target: SeasonTarget, r: SeasonRow) {
  switch (filter) {
    case 'clear':
      return r.clear > 0
    case 'zero':
      return r.zero > 0
    case 'goal':
      return r.score !== null && r.score >= (target.goal ?? Infinity)
    case 'full':
      return r.score !== null && r.score >= (target.maxScore ?? Infinity)
    default:
      return true
  }
}

// 各玩法的互斥范围独立。王棋和绝境不占用三骑士的角色。
function taken(picks: Selection['picks'], target: SeasonTarget) {
  const occupied = new Set<string>()
  if (shared(target))
    for (const t of activeList()) {
      if (t.mode !== target.mode || t.id === target.id || !shared(t)) continue
      for (const id of teams.get(picks[t.id])?.team ?? []) occupied.add(identity(id))
    }
  return occupied
}
function initial(): Selection {
  const params = new URLSearchParams(location.search)
  const target = targets.get(params.get('stage') ?? '') ?? activeList()[0]
  const picks: Selection['picks'] = {}
  for (const item of params.getAll('pick')) {
    const [stage, id] = item.split('~')
    const t = targets.get(stage),
      line = teams.get(id)
    if (!t || !line || !shared(t) || picks[stage]) continue
    const occupied = taken(picks, t)
    if (!line.team.some((m) => occupied.has(identity(m)))) picks[stage] = id
  }
  const page = Number(params.get('page'))
  return {
    target,
    picks,
    plan:
      params.get('plan') === 'steady' ? 'steady' : params.get('plan') === 'rush' ? 'rush' : undefined,
    pair: params.get('scope') === 'pair',
    free: params.get('lock') === '0',
    tier: boardTiers.find((t) => String(t) === params.get('tier')) ?? 1,
    query: (params.get('q') ?? '').slice(0, 60),
    filter: available(target).find(([k]) => params.get('filter') === k)?.[0] ?? 'all',
    page: Number.isSafeInteger(page) && page > 0 ? page - 1 : 0,
    includeUsed: params.get('used') === 'show',
    absolute: params.get('absolute') === '1',
  }
}
function remember(state: Selection) {
  const url = new URL(location.href)
  url.search = '?view=season'
  const p = url.searchParams
  p.set('stage', state.target.id)
  p.set('tier', String(state.tier))
  if (state.plan) {
    p.set('plan', state.plan)
    if (state.pair && state.target.mode !== 'king') p.set('scope', 'pair')
    if (state.free) p.set('lock', '0')
  }
  if (state.query) p.set('q', state.query)
  if (state.filter !== 'all') p.set('filter', state.filter)
  if (state.page) p.set('page', String(state.page + 1))
  if (state.includeUsed) p.set('used', 'show')
  if (state.absolute) p.set('absolute', '1')
  for (const [key, id] of Object.entries(state.picks)) p.append('pick', key + '~' + id)
  history.replaceState(history.state, '', url)
}

function choiceOf(target: SeasonTarget, row: SeasonRow) {
  return getStage(target.id)?.choices?.find((x) => x.key === row.choice)
}
function changed({ line, row }: Entry) {
  return line.team.filter((id) => (line.roles?.[id] ?? 'main') !== (row.roles[id] ?? 'main'))
}

function Result({ entry, target, samples }: { entry: Entry; target: SeasonTarget; samples: number }) {
  const { row: r } = entry
  if (r.bestAV === null && !points(target))
    return (
      <div className="sb-score sb-missed">
        <strong>{fmt(r.damage300)}</strong>
        <small>未通关 · 前 300 AV 伤害</small>
      </div>
    )
  const av = r.bestAV == null ? '' : stat(r.bestAV) + ' AV'
  const primary = points(target)
    ? r.score == null
      ? '—'
      : fmt(r.score, 1) + ' 分'
    : target.mode === 'moc' && r.bestTurn !== null
      ? r.bestTurn + 'T · ' + av
      : av
  const extra = [
    target.mode === 'king' && target.maxScore === 3 && r.score ? r.score + ' 星' : '',
    points(target) ? av : r.zero ? '0T ' + r.zero + '/' + samples : '',
    r.clear ? '通关 ' + stat((100 * r.clear) / samples) + '%' : '',
  ].filter(Boolean)
  return (
    <div className="sb-score">
      <strong>{primary}</strong>
      {extra.length > 0 && <small>{extra.join(' · ')}</small>}
      <small>300 AV · {fmt(r.damage300)}</small>
    </div>
  )
}

type Context = {
  target: SeasonTarget
  samples: number
  absoluteRanks?: ReadonlyMap<string, number>
  active?: string
  occupied: Set<string>
  pin: (id: string) => void
  detail: (e: Entry) => void
  enter: (e: Entry, preview?: Config) => void
}
function SeasonLine({
  entry,
  ctx,
  rank: relativeRank,
  base,
  variants,
  expanded,
  toggle,
}: {
  entry: Entry
  ctx: Context
  rank?: number
  base?: Lineup
  variants?: number
  expanded?: boolean
  toggle?: () => void
}) {
  const { line, row } = entry
  const { target, active, occupied } = ctx
  const rank = ctx.absoluteRanks?.get(line.id) ?? relativeRank
  const samples = row.samples ?? ctx.samples
  const unavailable = line.team.filter((id) => occupied.has(identity(id)))
  const selected = active === line.id
  const changes = changed(entry)
  const names = (ids: string[]) => ids.map((id) => character(id).name).join(' / ')
  const change = base
    ? names(base.team.filter((id) => !line.team.includes(id))) +
      ' → ' +
      names(line.team.filter((id) => !base.team.includes(id)))
    : names(line.team)
  return (
    <div className={'sb-row' + (selected ? ' is-picked' : '')} data-lineup={line.id}>
      <span className="rk-position" data-pos={rank}>
        {rank ?? <CornerDownRight size={15} />}
      </span>
      <button
        type="button"
        className="sb-team"
        aria-label={'查看本关配装 ' + line.name}
        onClick={() => ctx.detail(entry)}
      >
        <TeamFaces ids={line.team} size={36} muted={unavailable} />
        <span>
          <span className="sb-name">
            <b>{line.name}</b>
            <TeamStyle line={line} />
            {!!line.ex?.length && <em>奇缘</em>}
          </span>
          <small>{change}</small>
        </span>
      </button>
      <button type="button" className="sb-fit" onClick={() => ctx.detail(entry)}>
        <b>{choiceOf(target, row)?.name ?? (target.mode === 'moc' ? '记忆紊流' : '本关规则')}</b>
        <small>
          {!changes.length
            ? '沿用原配'
            : changes.length === 1
              ? character(changes[0]).name + ' · ' + roleFor(changes[0], row.roles[changes[0]]).title
              : changes.length + ' 人换装'}
        </small>
        <small className="sb-tested">
          {row.pending ? (
            '旧成绩 · 待更新'
          ) : (
            <>
              已测 {row.tested ?? row.candidates}/{row.candidates} 套 · 当前 {samples} 场
              {row.tested != null && <em className="pending-kit"> · 待更新</em>}
            </>
          )}
        </small>
      </button>
      <Result entry={entry} target={target} samples={samples} />
      <div className="sb-actions">
        {!!variants && (
          <button
            type="button"
            className="sb-expand"
            aria-expanded={expanded}
            aria-label={line.name + ' 派生 ' + variants}
            onClick={toggle}
          >
            派生 {variants}
            <ChevronDown size={13} />
          </button>
        )}
        {shared(target) && (
          <button
            type="button"
            className="sb-pin"
            aria-pressed={selected}
            aria-label={(selected ? '取消选定 ' : '选定 ') + line.name}
            disabled={!!unavailable.length}
            title={
              unavailable.length
                ? names(unavailable) + ' 已被其他节点选用'
                : '在其他节点排除这支队伍的成员'
            }
            onClick={() => ctx.pin(line.id)}
          >
            {selected ? <Check size={14} /> : <Pin size={13} />}
            {selected ? '已选' : unavailable.length ? '占用' : '选定'}
          </button>
        )}
        <button
          type="button"
          className="sb-go"
          onClick={() => ctx.enter(entry)}
          aria-label={'挑战 ' + line.name}
        >
          挑战
          <ArrowRight size={13} />
        </button>
      </div>
    </div>
  )
}
function Group({
  lead,
  variants,
  rank,
  ctx,
  expanded,
  toggle,
}: {
  lead: Entry
  variants: Entry[]
  rank: number
  ctx: Context
  expanded: boolean
  toggle: () => void
}) {
  return (
    <section className="sb-group">
      <SeasonLine
        entry={lead}
        rank={rank}
        ctx={ctx}
        variants={variants.length}
        expanded={expanded}
        toggle={toggle}
      />
      {expanded && variants.length > 0 && (
        <div
          className="sb-derived"
          role="region"
          tabIndex={0}
          aria-label={lead.line.name + ' 的派生队伍'}
        >
          {variants.map((v) => (
            <SeasonLine entry={v} key={v.line.id} ctx={ctx} base={lead.line} />
          ))}
        </div>
      )}
    </section>
  )
}
function ChosenCone({ id, tier, role }: { id: string; tier: number; role?: string }) {
  const gear = recommendedCone(id, benchGrades[tier], role)
  return (
    <small>
      {coneName(gear.cone)} · S{gear.rank}
    </small>
  )
}
function Explanation({
  entry,
  ctx,
  tier,
  close,
}: {
  entry: Entry
  ctx: Context
  tier: number
  close: () => void
}) {
  const { line, row } = entry
  const { target } = ctx
  const samples = row.samples ?? ctx.samples
  const choice = choiceOf(target, row)
  const changes = changed(entry)
  const [start, preview] = useState<number>()
  const label = target.season + ' · ' + target.label
  const metric =
    (points(target) ? fmt(row.score ?? 0) + ' 分 · ' : '') +
    (row.bestAV == null
      ? '未通关'
      : (row.bestTurn == null ? '' : row.bestTurn + 'T · ') + stat(row.bestAV) + ' AV')
  const page = gearPage(
    { ...line, roles: row.roles },
    tier,
    target.id,
    label,
    <>
      {metric}　·　第 {row.sample + 1} 场{choice ? '　·　' + choice.name : ''}
    </>,
    row.choice,
  )
  return (
    <Modal title={line.name} close={close}>
      <div className="sb-modal">
        <div className="sb-overview">
          <span>
            <b>
              {target.season} · {target.label}
            </b>
            <small>
              第 {row.sample + 1} 场最佳 · 无减员通关 {row.flawless}/{samples}
            </small>
          </span>
          <Result entry={entry} target={target} samples={samples} />
        </div>
        {choice && (
          <div>
            <b>{choice.name}</b>
            {choice.note && <p>{choice.note}</p>}
          </div>
        )}
        <small>
          {row.pending ? '旧成绩待更新' : '打开详情时的成绩'} · 已测 {row.tested ?? row.candidates}/
          {row.candidates} 套 · 当前配装 {samples} 场 ·{' '}
          {changes.length ? changes.length + ' 人换装' : '沿用原配'}
        </small>
        <div className="sb-gear">
          {line.team.map((id, index) => (
            <button
              type="button"
              className="sb-inspect"
              key={id}
              aria-label={'查看' + character(id).name + '的配装'}
              onClick={() => preview(index)}
            >
              <Avatar id={id} size={34} />
              <span>
                <b>
                  {character(id).name} · E{gradeStars(id, benchGrades[tier])}
                  {line.ex?.includes(id) ? ' · 奇缘' : ''}
                </b>
                <span>
                  {changes.includes(id) && <small>{roleFor(id, line.roles?.[id]).title} → </small>}
                  {roleFor(id, row.roles[id]).title}
                </span>
                <ChosenCone id={id} tier={tier} role={row.roles[id]} />
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
        <small>
          {changes.length > 0 ? '原始配队思路 · ' : ''}
          {line.why}
        </small>
        <small>
          载入后按当前预算重跑。若要重看最佳场，在至少 {row.sample + 1} 场的批量战报中回放第{' '}
          {row.sample + 1} 场。
        </small>
        <div className="sb-preview-actions">
          <PreviewButton open={() => preview(0)} />
          <button type="button" className="primary" onClick={() => ctx.enter(entry)}>
            带入本关挑战 <ArrowRight size={16} />
          </button>
        </div>
        {start != null && (
          <RankGear
            line={line}
            tier={tier}
            start={start}
            pages={[page]}
            initial={page.id}
            close={() => preview(undefined)}
            use={(_, cfg) => ctx.enter(entry, cfg)}
          />
        )}
      </div>
    </Modal>
  )
}

function SeasonRules({ target }: { target: SeasonTarget }) {
  return (
    <Hint title="本期榜如何排名">
      <p>
        先让各档队伍用原配跑一场，再分批补测配装、增益和样本。每行标明已测套数和当前配装的场数。进度不同时，排名和通关率可能变化。按单场最佳成绩排序，通关率和
        0T 次数仅供参考。最佳场序号与批量战报相同，从 1 开始。
      </p>
      <p>
        {target.mode === 'moc'
          ? '混沌按单队 5 轮比较，先看最少耗轮，同轮再看行动值。'
          : points(target)
            ? '虚构和末日看最高分。达标线取三星总分平摊，实际奖励由多队合计决定。'
            : '看最快通关行动值，300 AV 前通关计为 0T。'}
        前 300 AV
        伤害取自这一场。榜单光锥按档位和角色定位选取。挑战页的「按本关选装」保留当前光锥，只比较遗器。
      </p>
      <p>
        默认按筛选结果排名。与更高名次代表队有至少两名相同角色的阵容收进派生。搜索队名或队员时，所有匹配队伍按成绩单独列出，多个关键词用空格分隔。
      </p>
      <p>
        勾选「绝对排名」后，名次按本关、本档已有成绩的全部队伍计算，包括派生队。筛选和其他节点占用的角色只影响显示范围，同成绩并列。
      </p>
      <p>
        点「选定」可在其他节点排除这些角色，包括开拓者等同一身份的不同形态。各玩法独立分队，仲裁只对三骑士检查冲突。光锥与遗器库存不计入。
      </p>
    </Hint>
  )
}

export function SeasonBoard({ apply, ranking }: Props) {
  const [state, set] = useState(initial)
  const revision = useBoardRevision()
  const [loaded, save] = useState<Record<string, { data?: Data; failed?: boolean; revision: string }>>(
    {},
  )
  const [detail, inspect] = useState<{ entry: Entry; ctx: Context; tier: number }>()
  const [expanded, expand] = useState<Set<string>>(() => new Set())
  const [attempt, retry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const seasonTargets = activeList()
  const { filter, query, tier, picks, includeUsed, plan } = state
  const target =
    seasonTargets.find((t) => t.mode === state.target.mode && t.label === state.target.label) ??
    state.target
  const change = (patch: Partial<Selection>) => set((s) => ({ ...s, page: 0, ...patch }))
  const choose = (t: SeasonTarget) => {
    if (t !== target)
      change({ target: t, filter: available(t).some(([k]) => k === filter) ? filter : 'all' })
  }
  const pin = (stage: string, id?: string) => {
    const next = { ...picks }
    if (!id || next[stage] === id) delete next[stage]
    else next[stage] = id
    change({ picks: next, page: stage === target.id ? state.page : 0 })
  }

  const stamp = seasonStamp(target.id)
  useEffect(() => {
    if (!stamp || plan) return
    let active = true
    loadSeason(target, revision)
      .then((data) => {
        if (active) save((old) => ({ ...old, [target.id]: { revision, data } }))
      })
      .catch(() => {
        if (active)
          save((old) => ({
            ...old,
            [target.id]: { revision, data: old[target.id]?.data, failed: true },
          }))
      })
    return () => {
      active = false
    }
  }, [target, stamp, revision, attempt, plan])

  // 已读节点刷新时保留上一批内容，任何时候都不借用其他档位或节点的行。
  const source = loaded[target.id]
  const failed = source?.revision === revision && source.failed
  const data = source?.data
  const samples = data?.samples ?? benchSamples
  const rows = data?.rows[tier] ?? []
  const retryButton = (
    <button className="link" type="button" onClick={() => retry((x) => x + 1)}>
      重试
    </button>
  )
  const nodes = seasonTargets.filter((t) => t.mode === target.mode)
  const selections = nodes.filter((t) => picks[t.id])
  const occupied = taken(picks, target)
  // 只按本关当前档的实测行计算全榜，队伍编号仅稳定同分顺序。不要原地改动动态快照。
  const { ordered, absoluteRanks } = useMemo(() => {
    const entries: Entry[] = []
    for (const row of rows) {
      const line = teams.get(row.id)
      if (line) entries.push({ line, row })
    }
    const compare = (a: Entry, b: Entry) => seasonOrder(target, a.row, b.row)
    entries.sort(
      (a, b) => compare(a, b) || (a.line.id < b.line.id ? -1 : a.line.id > b.line.id ? 1 : 0),
    )
    const ranks = competitionRanks(entries, compare)
    return {
      ordered: entries,
      absoluteRanks: new Map(entries.map(({ line }, i) => [line.id, ranks[i]] as const)),
    }
  }, [target, rows])
  const terms = teamTerms(query)
  const visible = ordered.filter(
    ({ line, row }) =>
      matches(filter, target, row) &&
      (includeUsed || !line.team.some((id) => occupied.has(identity(id)))) &&
      (!terms.length || matchesTeam(line, terms)),
  )
  const groups = terms.length
    ? visible.map((lead) => ({ lead, variants: [] as Entry[] }))
    : groupRanked(visible)
  const ranks = competitionRanks(groups, (a, b) => seasonOrder(target, a.lead.row, b.lead.row))
  const ranked = groups.map((group, i) => ({ ...group, rank: ranks[i] }))
  const pages = Math.max(1, Math.ceil(groups.length / pageSize))
  const page = rows.length ? Math.min(state.page, pages - 1) : state.page
  useEffect(() => {
    remember({ ...state, target, page })
  }, [state, target, page])
  const go = (page: number) => {
    change({ page })
    root.current?.scrollIntoView({ block: 'start' })
  }
  const ctx: Context = {
    target,
    samples,
    absoluteRanks: state.absolute ? absoluteRanks : undefined,
    active: picks[target.id],
    occupied,
    // 详情与配装使用同一批次，保留跨赛期切换前的节点和增益。
    detail: ({ line, row }) =>
      inspect({ entry: { line, row: { ...row, samples: row.samples ?? samples } }, ctx, tier }),
    pin: (id) => pin(target.id, id),
    enter: ({ line, row }, preview) => {
      inspect(undefined)
      apply(preview ?? presetParty({ ...line, roles: row.roles }, tier, target.id, row.choice))
    },
  }
  function openPlan(p: PlanEntry, grade: number) {
    const entry = { line: p.line, row: p.row }
    inspect({
      entry,
      tier: grade,
      ctx: {
        ...ctx,
        target: p.target,
        samples: p.samples,
        enter: (_, preview) => {
          inspect(undefined)
          apply(
            preview ?? presetParty({ ...p.line, roles: p.row.roles }, grade, p.target.id, p.row.choice),
          )
        },
      },
    })
  }
  const pinned = ordered.find((e) => e.line.id === picks[target.id])
  function acceptPlan(entries: PlanEntry[], grade: number) {
    if (entries.length === 1) {
      const { line, row, target } = entries[0]
      apply(presetParty({ ...line, roles: row.roles }, grade, target.id, row.choice))
      return
    }
    const next = { ...picks }
    for (const t of nodes) delete next[t.id]
    for (const p of entries) next[p.target.id] = p.line.id
    change({
      plan: undefined,
      picks: next,
      tier: grade,
      target: entries[0].target,
      query: '',
      filter: 'all',
      includeUsed: false,
      free: false,
    })
  }
  return (
    <div className="rk season-board" ref={root}>
      <div className="rk-title">
        <div>
          <h1>
            <CalendarDays size={23} />
            本期攻略 <SeasonRules target={target} />
          </h1>
          <p>
            {plan ? '横向看分队，点队伍查看配装或挑战。' : '按单场最佳成绩排名。点队名查看增益和配装。'}
          </p>
        </div>
        <div className="sp-navigation">
          <div role="group" aria-label="攻略视图">
            <button type="button" aria-pressed={!plan} onClick={() => change({ plan: undefined })}>
              <ListOrdered size={16} />
              单关选队
            </button>
            <button
              type="button"
              aria-pressed={!!plan}
              onClick={() => change({ plan: plan ?? 'rush' })}
            >
              <LayoutGrid size={16} />
              整套推荐
            </button>
          </div>
          <button type="button" className="sb-rank" onClick={ranking}>
            <Trophy size={16} />
            常规排行榜 <ChevronRight size={15} />
          </button>
        </div>
      </div>
      <div className="sb-bar">
        <div className="sb-pick">
          <div className="sb-tabs" role="group" aria-label="本期玩法">
            {modes.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={mode === target.mode}
                onClick={() => choose(seasonTargets.find((t) => t.mode === mode)!)}
              >
                {mode === 'king' ? '异相仲裁' : modeNames[mode]}
              </button>
            ))}
          </div>
          {plan ? (
            <div className="sp-choice" role="group" aria-label="推荐倾向">
              <button
                type="button"
                aria-pressed={plan === 'rush'}
                onClick={() => change({ plan: 'rush' })}
              >
                冲分
              </button>
              <button
                type="button"
                aria-pressed={plan === 'steady'}
                onClick={() => change({ plan: 'steady' })}
              >
                稳定通关
              </button>
            </div>
          ) : (
            <GradePicker four tier={tier} change={(tier) => change({ tier })} />
          )}
        </div>
        {!plan && (
          <>
            <div className="sb-pick">
              <div className="sb-nodes" role="group" aria-label="本期节点">
                <b>{target.season}</b>
                {nodes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={t === target}
                    onClick={() => choose(t)}
                  >
                    {t.label}
                    {picks[t.id] && <Check size={13} aria-hidden />}
                  </button>
                ))}
              </div>
              <div className="sb-search">
                <select
                  aria-label="本期成绩筛选"
                  value={filter}
                  onChange={(e) => change({ filter: e.target.value as Filter })}
                >
                  {available(target).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="rk-search">
                  <Search size={15} aria-hidden />
                  <input
                    type="search"
                    aria-label="筛选本期队员"
                    placeholder="搜索队名或队员，空格分隔"
                    maxLength={60}
                    value={query}
                    onChange={(e) => change({ query: e.target.value })}
                  />
                </div>
              </div>
            </div>
            {shared(target) && !!selections.length && (
              <div className="sb-pins" aria-label="已选定阵容">
                {selections.map((t) => {
                  const line = teams.get(picks[t.id])!
                  return (
                    <span key={t.id}>
                      <button
                        type="button"
                        title={line.name}
                        aria-label={'查看已选' + t.label + ' ' + line.name}
                        onClick={() => choose(t)}
                      >
                        {t.label}
                        <TeamFaces ids={line.team} size={24} />
                      </button>
                      <button
                        type="button"
                        aria-label={'取消' + t.label + '选队'}
                        onClick={() => pin(t.id)}
                      >
                        <X size={14} />
                      </button>
                    </span>
                  )
                })}
                {occupied.size > 0 && (
                  <button
                    type="button"
                    className="sb-toggle"
                    aria-pressed={!includeUsed}
                    onClick={() => change({ includeUsed: !includeUsed })}
                  >
                    {includeUsed
                      ? '排除其他节点已选队员'
                      : '已排除 ' + occupied.size + ' 人 · 显示占用队伍'}
                  </button>
                )}
              </div>
            )}
            {pinned && shared(target) && (
              <div className="sp-locked">
                <b>
                  {target.label}已选 · {pinned.line.name}
                </b>
                <button type="button" onClick={() => ctx.detail(pinned)}>
                  查看已选配装
                </button>
                <button type="button" onClick={() => ctx.enter(pinned)}>
                  用已选队挑战
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {plan ? (
        <SeasonPlans
          key={nodes.map((n) => n.id).join()}
          nodes={nodes}
          target={target}
          revision={revision}
          tier={tier}
          bias={plan}
          pair={state.pair}
          free={state.free}
          locks={picks}
          change={change}
          preview={openPlan}
          use={acceptPlan}
        />
      ) : (
        <>
          {failed && (
            <div className="sb-error" role="alert">
              {data ? '最新成绩未载入，暂时保留上一批。' : '暂时无法读取本节点的成绩。'}
              {retryButton}
            </div>
          )}
          {!data && !failed && !!stamp && (
            <div role="status" className="sb-error">
              正在读取{target.label}成绩…
            </div>
          )}
          {((!stamp && !data) || (data && !rows.length)) && (
            <div role="status" className="sb-waiting">
              {!stamp ? '本节点等待首批成绩' : '本档尚无成绩'}，稍后自动更新。
            </div>
          )}
          {!!data && rows.length > 0 && (
            <>
              <div className="rk-summary">
                <div aria-live="polite">
                  {terms.length ? (
                    <>
                      匹配 <b>{visible.length}</b> 支队伍
                    </>
                  ) : (
                    <>
                      <b>{groups.length}</b> 支代表队 <span>·</span> {visible.length - groups.length}{' '}
                      套派生
                    </>
                  )}
                </div>
                <RankToggle
                  checked={state.absolute}
                  onChange={(absolute) => change({ absolute, page: state.page })}
                />
                <small className="sb-coverage" data-stamp={data.stamp}>
                  本档已测 {rows.length}/{lineups.length} 队
                </small>
                <small>
                  {points(target)
                    ? '最高分优先'
                    : target.mode === 'moc'
                      ? '耗轮优先 · 同轮比用时'
                      : '最快通关优先'}{' '}
                  · {shared(target) ? '选定后其他节点自动排除同角色' : '独立选队'}
                </small>
              </div>
              {!groups.length ? (
                <div className="rk-empty">
                  没有符合条件的队伍
                  <button
                    className="link"
                    type="button"
                    onClick={() => change({ filter: 'all', query: '', includeUsed: !!occupied.size })}
                  >
                    {occupied.size ? '清除筛选并显示占用队伍' : '清除筛选'}
                  </button>
                </div>
              ) : (
                <div
                  className="rk-list"
                  key={[
                    target.id,
                    tier,
                    query,
                    filter,
                    page,
                    includeUsed,
                    [...occupied].join(','),
                  ].join('|')}
                >
                  <div className="sb-row sb-head">
                    <span>{state.absolute ? '全榜名次' : '名次'}</span>
                    <span>{terms.length ? '匹配队伍' : '代表队'} · 点队名看详情</span>
                    <span>增益与配装</span>
                    <span>最佳成绩</span>
                    <span>{terms.length ? '选队与挑战' : '派生与选队'}</span>
                  </div>
                  {ranked.slice(page * pageSize, (page + 1) * pageSize).map((g) => {
                    // 原代表可能在下一批成为派生。按该组成员找回手动展开状态。
                    const keys = [g.lead, ...g.variants].map((item) =>
                      [target.id, tier, item.line.id].join('/'),
                    )
                    const opened = keys.some((k) => expanded.has(k))
                    const toggle = () =>
                      expand((old) => {
                        const next = new Set(old)
                        if (opened) keys.forEach((k) => next.delete(k))
                        else next.add(keys[0])
                        return next
                      })
                    return (
                      <Group key={g.lead.line.id} {...g} ctx={ctx} expanded={opened} toggle={toggle} />
                    )
                  })}
                </div>
              )}
              {pages > 1 && (
                <div className="rk-pages">
                  <button
                    type="button"
                    aria-label="上一页"
                    disabled={!page}
                    onClick={() => go(page - 1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  {Array.from({ length: pages }, (_, i) => i)
                    .filter((i) => !i || i === pages - 1 || Math.abs(page - i) < 2)
                    .map((i) => (
                      <button
                        type="button"
                        key={i}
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
        </>
      )}
      {detail && <Explanation {...detail} close={() => inspect(undefined)} />}
    </div>
  )
}
