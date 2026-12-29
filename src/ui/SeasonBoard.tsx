import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Sparkles,
  Trophy,
  LayoutGrid,
  ListOrdered,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Compass,
  Pin,
  X,
} from 'lucide-react'
import { RankGear, PreviewButton, benchOutfit, gearPage, presetParty } from './RankGear'
import { OrderTag, tunedSlot } from './BoardOrder'
import { TacticGuide, TacticReplay, TacticTag } from './BoardTactic'
import { WarehouseGuide } from './BoardWarehouse'
import { warehouseLabel } from './warehouseDisplay'
import { SeasonLife } from './SeasonLife'
import { isRetired, retention } from '../engine/seasonLife'
import { seasonStamp, seasonLife } from '../engine/benchWinners'
import { LiveBoard, prepareBoards, useBoardRevision } from './LiveBoard'
import { getRevision } from '../engine/liveBoard'
import { rememberQuery } from './sectionHistory'
import { competitionRanks, groupRanked, visiblePeers } from '../engine/leaderboard'
import { boardOutfits, originalId, seasonEntries } from '../engine/boardVariants'
import { RankMemberSearch, type FocusMember } from './RankMemberSearch'
import { matchesSelected, readSelected, writeSelected } from './RankingFilters'
import { RankToggle, matchesTeam, teamTerms } from './RankingFilters'
import { type Lineup, lineups, lineupById as teams } from '../engine/lineups'
import { character, identity, resolve, type Config } from '../engine/model'
import { BudgetTag, BudgetNote, BudgetRules, MemberMark, budgetChange } from './TeamBudget'
import { sameOutfit } from '../engine/benchKits'
import { teamCones, limitedCones } from '../engine/stock'
import { survivalLabel } from '../engine/survivalGear'
import { coneName } from './ConeFit'
import { roleFor } from '../engine/relicPlans'
import { cachedSeason, loadSeason, type SeasonRow, seasonOrder } from '../engine/seasonRanking'
import {
  outgoingTargets,
  seasonTargets as baseTargets,
  type SeasonTarget,
} from '../engine/seasonTargets'
import { getStage } from '../engine/stages'
import { activeList, activeSeasons } from './seasonOrder'
import { keepFilterPosition } from './RankingFilters'
import { SeasonTabs } from './SeasonTabs'
import { coneSuffix } from './investment'
import { benchGrades, benchSamples, boardTiers } from '../engine/teamBench'
import { GradePicker, TeamFaces } from './HeroIndex'
import { TeamStyle } from './RacePanel'
import { Avatar, ConeIcon, Hint } from './Symbols'
import { fmt, Modal, stat } from './common'
import './leaderboard.css'
import './season-board.css'
import './season-budget-pair.css'
import { NodeProgress, SeasonPlans } from './SeasonPlans'
import type { PlanBias, PlanEntry } from '../engine/seasonPlans'
import { discoveryAt, getDiscoveries } from '../engine/discoveries'
import {
  SeasonDiscoveries,
  OptimisticSwitch,
  optimisticRow,
  pairedResult as shortResult,
  result as stageResult,
  discoveryRows,
  readDiscovery,
  writeDiscovery,
  type DiscoveryFilters,
} from './SeasonDiscoveries'

type Props = {
  apply: (party: Config) => void
}
type Entry = { line: Lineup; row: SeasonRow; formal?: SeasonRow }
type Filter = 'all' | 'clear' | 'zero' | 'goal' | 'full'
type Selection = {
  optimistic?: boolean
  reviewOnly?: boolean
  plan?: PlanBias
  discovery?: DiscoveryFilters
  pair: boolean
  free: boolean
  target: SeasonTarget
  followLatest?: boolean
  tier: number
  members?: FocusMember[]
  query: string
  filter: Filter
  page: number
  picks: Record<string, string>
  kits: Record<string, string>
  includeUsed: boolean
  absolute: boolean
}
type Data = Awaited<ReturnType<typeof loadSeason>>
const pageSize = 10
const emptyPicks: Selection['picks'] = {}
const emptyRows: SeasonRow[] = []
const targets = new Map([...outgoingTargets, ...baseTargets].map((t) => [t.id, t]))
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

// 临时发现只占用有复核记录的关卡和档位。切回原档仍可继续使用原先选中的队。
function tierPicks(picks: Selection['picks']) {
  const registered = new Set(lineups.map((l) => l.id))
  return benchGrades.map((_, tier) => {
    const selected: Selection['picks'] = {}
    for (const [id, team] of Object.entries(picks)) {
      const target = targets.get(id)
      const line = teams.get(team)
      if (!target || !line || !shared(target)) continue
      const active =
        registered.has(team) &&
        !seasonLife()?.some(
          (e) => e.id === team && e.mode === target.mode && e.tier === tier && isRetired(e),
        )
      if (!active && !discoveryAt(team, tier, id)) continue
      const occupied = taken(selected, target)
      if (!line.team.some((m) => occupied.has(identity(m)))) selected[id] = team
    }
    return selected
  })
}
// 只保存经榜单核验过的索引和增益。载入 URL 时重新匹配，不把参数作为装备配置执行。
function kitToken(line: Lineup, tier: number, row: SeasonRow) {
  // 调速附加项会随批次重排，固定基础配装下标与调速标识。光锥占用只依赖基础配装。
  const { $order, ...base } = row.roles
  const index = boardOutfits(line, tier).findIndex((o) => sameOutfit(line.team, o, base))
  return [tier, index, row.choice ?? '', ...($order ? [$order.replaceAll('/', '_')] : [])].join('.')
}
function initial(): Selection {
  const params = new URLSearchParams(location.search)
  const requested = targets.get(params.get('stage') ?? '')
  const target = requested ?? activeSeasons()[0].first
  const picks: Selection['picks'] = {}
  const kits: Selection['kits'] = {}
  for (const item of params.getAll('pick')) {
    const [stage, id, kit] = item.split('~')
    const t = targets.get(stage)
    if (!t || !shared(t) || picks[stage]) continue
    // 动态榜单可能还未就绪。只保留编号，核对榜单后才允许占位。
    if (!teams.has(id) && !/^scout-(?:\d{4}-){3}\d{4}$/.test(id)) continue
    picks[stage] = id
    if (kit && /^[0-3]\.\d{1,3}\.[\w-]*(?:\.v1_\d{4}_-?[1-9]\d?)?$/.test(kit)) kits[stage] = kit
  }
  const page = Number(params.get('page'))
  const discovery = readDiscovery(params, activeList())
  const optimistic = !discovery && !params.has('plan') && params.get('optimistic') === '1'
  return {
    optimistic,
    reviewOnly: optimistic && params.get('review') === '1',
    target,
    followLatest: !requested,
    picks,
    kits,
    discovery,
    plan: discovery
      ? undefined
      : params.get('plan') === 'steady'
        ? 'steady'
        : params.get('plan') === 'rush'
          ? 'rush'
          : undefined,
    pair: params.get('scope') === 'pair',
    free: params.get('lock') === '0',
    tier: boardTiers.find((t) => String(t) === params.get('tier')) ?? 1,
    members: readSelected(params),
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
  if (state.discovery) writeDiscovery(p, state.discovery)
  if (state.optimistic && !state.discovery && !state.plan) {
    p.set('optimistic', '1')
    if (state.reviewOnly) p.set('review', '1')
  }
  if (state.plan) {
    p.set('plan', state.plan)
    if (state.pair && state.target.mode !== 'king') p.set('scope', 'pair')
    if (state.free) p.set('lock', '0')
  }
  writeSelected(p, state.members)
  if (state.query) p.set('q', state.query)
  if (state.filter !== 'all') p.set('filter', state.filter)
  if (state.page) p.set('page', String(state.page + 1))
  if (state.includeUsed) p.set('used', 'show')
  if (state.absolute) p.set('absolute', '1')
  for (const [key, id] of Object.entries(state.picks))
    p.append('pick', key + '~' + id + (state.kits[key] ? '~' + state.kits[key] : ''))
  rememberQuery(13, url)
}

function choiceOf(target: SeasonTarget, row: SeasonRow) {
  return getStage(target.id)?.choices?.find((x) => x.key === row.choice)
}
function changed({ line, row }: Entry) {
  return line.team.filter((id) => (line.roles?.[id] ?? 'main') !== (row.roles[id] ?? 'main'))
}

function Result({
  entry,
  target,
  samples,
  detail = false,
}: {
  entry: Entry
  target: SeasonTarget
  samples: number
  detail?: boolean
}) {
  const { row: r } = entry
  if (entry.formal)
    return (
      <div className="sb-score so-score">
        <strong>{shortResult(target, r)}</strong>
        <small>正式 · {shortResult(target, entry.formal)}</small>
        {detail && (r.bestAV != null || points(target)) && (
          <small>前 300 行动值伤害 · {fmt(r.damage300)}</small>
        )}
      </div>
    )
  if (r.bestAV === null && !points(target))
    return (
      <div className="sb-score sb-missed">
        <strong>{fmt(r.damage300)}</strong>
        <small>未通关 · 前 300 行动值伤害</small>
      </div>
    )
  const av = r.bestAV == null ? '' : stat(r.bestAV) + ' 行动值'
  const primary = points(target)
    ? r.score == null
      ? '—'
      : fmt(r.score, 1) + ' 分'
    : target.mode === 'moc' && r.bestTurn !== null
      ? r.bestTurn + 'T · ' + av
      : av
  const extra = [
    target.mode === 'king' && target.maxScore === 3 && r.score ? r.score + ' 星' : '',
    points(target) ? av || '未通关' : r.zero ? '0T ' + r.zero + '/' + samples : '',
    r.clear ? '通关 ' + stat((100 * r.clear) / samples) + '%' : '',
  ].filter(Boolean)
  return (
    <div className="sb-score">
      <strong>{primary}</strong>
      {extra.length > 0 && <small>{extra.join(' · ')}</small>}
      {(detail || (r.tested != null && !r.budgetPending)) && (
        <small>前 300 行动值伤害 · {fmt(r.damage300)}</small>
      )}
    </div>
  )
}

type Context = {
  target: SeasonTarget
  tier: number
  samples: number
  discoveries: Set<string>
  absoluteRanks?: ReadonlyMap<string, number>
  active?: string
  occupied: Set<string>
  pin: (id: string) => void
  detail: (e: Entry) => void
  enter: (e: Entry, preview?: Config) => void
}
function variantLabel(row: SeasonRow) {
  return row.variant === 'gold' ? '金数分配变体' : row.variant === 'base' ? '原分配' : ''
}
function SeasonLine({
  entry,
  ctx,
  rank: relativeRank,
  base,
  variants,
  newVariants,
  expanded,
  toggle,
  original,
}: {
  entry: Entry
  ctx: Context
  rank?: number
  base?: Lineup
  variants?: number
  newVariants?: number
  expanded?: boolean
  toggle?: () => void
  original?: { open: boolean; toggle: () => void }
}) {
  const { line, row } = entry
  const { target, active, occupied, tier } = ctx
  const choice = choiceOf(target, row)
  const rank = ctx.absoluteRanks?.get(line.id) ?? relativeRank
  const samples = row.samples ?? ctx.samples
  const unavailable = line.team.filter((id) => occupied.has(identity(id)))
  const selected = active === line.id
  const found = ctx.discoveries.has(originalId(line.id))
  const badge = variantLabel(row)
  const description = badge ? line.name + ' · ' + badge : line.name
  const names = (ids: string[]) => ids.map((id) => character(id).name).join(' / ')
  const change = base
    ? names(base.team.filter((id) => !line.team.includes(id))) +
      ' → ' +
      names(line.team.filter((id) => !base.team.includes(id)))
    : ''
  return (
    <div
      className={'sb-row' + (selected ? ' is-picked' : '')}
      data-lineup={line.id}
      data-variant={row.variant}
      data-discovery={found || undefined}
      data-optimistic={!!entry.formal || undefined}
      data-below={row.optimisticBelow || undefined}
    >
      <span className="rk-position" data-pos={rank}>
        {rank ?? <CornerDownRight size={15} />}
      </span>
      <button
        type="button"
        className="sb-team"
        aria-label={'查看本关配装 ' + description}
        title={names(line.team)}
        onClick={() => ctx.detail(entry)}
      >
        <TeamFaces
          ids={line.team}
          size={38}
          muted={unavailable}
          outfit={{ line, tier, roles: row.roles }}
        />
        <span>
          <span className="sb-name">
            <b>{line.name}</b>
            {badge && (
              <span className="sb-budget-kind" data-kind={row.variant}>
                {badge}
              </span>
            )}
            {found && (
              <em className="sd-badge">
                <Compass size={12} />
                本期发现
              </em>
            )}
          </span>
          <span className="sb-tags">
            <BudgetTag line={line} tier={tier} roles={row.roles} compact />
            <OrderTag roles={row.roles} />
            <TacticTag tactic={(entry.formal ?? row).tactic} />
            <TeamStyle line={line} />
            {!!line.ex?.length && <em>奇缘</em>}
          </span>
          {base && <small>{change}</small>}
        </span>
      </button>
      <button
        type="button"
        className="sb-fit"
        onClick={() => ctx.detail(entry)}
        aria-label={'查看成绩和增益 ' + description}
        title={choice?.note || '查看成绩和配装'}
      >
        <b>
          {choice && <Sparkles size={14} />}
          {choice?.name ?? '成绩详情'}
          <ChevronRight size={13} />
        </b>
        <small className="sb-tested">
          {entry.formal ? (
            <span className="so-label">
              乐观试算 · 1 场 {row.optimisticBelow && <span className="so-review">待复查</span>}
            </span>
          ) : row.pending ? (
            '旧成绩 · 待更新'
          ) : (
            <>
              已测 {row.tested ?? row.candidates - (row.screened ?? 0)}/{row.candidates} 套 · {samples}{' '}
              场
              {row.tested != null && (
                <em className="pending-kit">{row.budgetPending ? ' · 用金待测' : ' · 待更新'}</em>
              )}
            </>
          )}
        </small>
      </button>
      <Result entry={entry} target={target} samples={samples} />
      <div className="sb-actions">
        {(original || !!variants) && (
          <div className="sb-compare">
            {original && (
              <button
                type="button"
                className="sb-original"
                aria-expanded={original.open}
                aria-label={(original.open ? '收起原配 ' : '查看原配 ') + line.name}
                title={original.open ? '收起原配' : '查看原配'}
                onClick={original.toggle}
              >
                原配
                <ChevronDown size={13} />
              </button>
            )}
            {!!variants && (
              <button
                type="button"
                className="sb-expand"
                data-discoveries={newVariants || undefined}
                aria-expanded={expanded}
                aria-label={
                  line.name +
                  ' 派生 ' +
                  variants +
                  (newVariants ? '，含 ' + newVariants + ' 支本期发现' : '')
                }
                title={newVariants ? '含 ' + newVariants + ' 支本期发现' : undefined}
                onClick={toggle}
              >
                派生 {variants}
                <ChevronDown size={13} />
              </button>
            )}
          </div>
        )}
        <div className="sb-play">
          {shared(target) && !entry.formal && (
            <button
              type="button"
              className="sb-pin"
              aria-pressed={selected}
              aria-label={(selected ? '取消选定 ' : '选定 ') + description}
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
            aria-label={(entry.formal ? '正式挑战 ' : '挑战 ') + description}
          >
            {entry.formal ? '正式挑战' : '挑战'}
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}
function Group({
  lead,
  variants,
  peer,
  rank,
  ctx,
  expanded,
  toggle,
}: {
  lead: Entry
  variants: Entry[]
  peer?: Entry
  rank?: number
  ctx: Context
  expanded: boolean
  toggle: () => void
}) {
  // 列表按节点、档位与视图重新挂载，原分配的开关与派生列表各自独立。
  const [open, showOriginal] = useState(false)
  return (
    <section className="sb-group">
      <SeasonLine
        entry={lead}
        rank={rank}
        ctx={ctx}
        variants={variants.length}
        newVariants={
          new Set(
            variants.map(({ line }) => originalId(line.id)).filter((id) => ctx.discoveries.has(id)),
          ).size
        }
        expanded={expanded}
        toggle={toggle}
        original={peer ? { open, toggle: () => showOriginal((v) => !v) } : undefined}
      />
      {peer && open && <SeasonLine entry={peer} ctx={ctx} />}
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
function WarehouseExtras({ target, row }: { target: SeasonTarget; row: SeasonRow }) {
  if (!row.warehouseExtras?.length) return null
  const goal =
    target.mode === 'moc'
      ? `${retention.moc}T 内通关`
      : target.mode === 'king'
        ? target.maxScore === 1
          ? '通关'
          : `通关并获得至少 ${retention.king} 星`
        : (target.mode === 'as' ? '通关且' : '') + '至少 ' + fmt(retention[target.mode]) + ' 分'
  return (
    <details className="sb-warehouse-extras">
      <summary>仓库技补测 · {row.warehouseExtras.length} 组</summary>
      <div className="sb-warehouse-list">
        <small>正式最佳 · {shortResult(target, row)}</small>
        {row.warehouseExtras.map((extra) => (
          <div key={warehouseLabel(extra.choice)}>
            <span>{warehouseLabel(extra.choice)}</span>
            <b>{stageResult(target, extra)}</b>
            <small>
              第 {extra.sample + 1} 场最佳 · 过线 {extra.passed}/{benchSamples}
            </small>
          </div>
        ))}
        <small>过线需{goal}。按正常概率复核，仅作参考，载入挑战不附带补测条件。</small>
      </div>
    </details>
  )
}

function Explanation({
  entry,
  ctx,
  tier,
  startAt,
  close,
}: {
  entry: Entry
  ctx: Context
  tier: number
  startAt?: number
  close: () => void
}) {
  const { line, row } = entry
  const { target } = ctx
  const samples = row.samples ?? ctx.samples
  const choice = choiceOf(target, row)
  const changes = changed(entry)
  const [start, preview] = useState(startAt)
  const official = entry.formal ?? row
  const before = official.beforeTactic
  const badge = variantLabel(row)
  const label = [target.season, target.label, badge].filter(Boolean).join(' · ')
  const selectedGear = teamCones(line, tier, row.roles)
  const delta = budgetChange({ line, tier, roles: row.roles })
  const token = row.roles.$survival
  const comparison = useMemo(() => {
    if (!token) return
    const { $survival, $order, ...before } = row.roles
    const units = [before, row.roles].map((roles) =>
      resolve(presetParty({ ...line, roles }, tier, target.id, row.choice).team[0]),
    )
    return ['atk', 'def', 'hp']
      .map((key, i) => {
        const statKey = key as 'atk' | 'def' | 'hp'
        return (
          ['攻击', '防御', '生命'][i] + ' ' + stat(units[0][statKey]) + ' → ' + stat(units[1][statKey])
        )
      })
      .join('　')
  }, [token, row, line, tier, target])
  const metric =
    (points(target) ? fmt(row.score ?? 0) + ' 分 · ' : '') +
    (row.bestAV == null
      ? '未通关'
      : (row.bestTurn == null ? '' : row.bestTurn + 'T · ') + stat(row.bestAV) + ' 行动值')
  const page = gearPage(
    { ...line, roles: row.roles },
    tier,
    target.id,
    label,
    <>
      {entry.formal
        ? '乐观试算 · ' + shortResult(target, row) + ' · 载入后按正式规则挑战'
        : metric + '　·　第 ' + (row.sample + 1) + ' 场'}
      {choice ? '　·　' + choice.name : ''}
    </>,
    row.choice,
    official.tactic,
    official.warehouse,
  )
  const gear = start != null && (
    <RankGear
      line={line}
      tier={tier}
      start={start}
      pages={[page]}
      initial={page.id}
      close={startAt == null ? () => preview(undefined) : close}
      use={(_, cfg) => ctx.enter(entry, cfg)}
    />
  )
  if (startAt != null) return gear
  return (
    <Modal
      title={badge ? line.name + ' · ' + badge : line.name}
      close={close}
      wide
      className="sb-detail"
    >
      <div className="sb-modal">
        <div className="sb-panels" data-tactic={!!official.tactic || undefined}>
          <section className="sb-record">
            <div className="sb-overview">
              <b>
                <Trophy size={16} />
                {target.season} · {target.label}
              </b>
              <Result entry={entry} target={target} samples={samples} detail />
              {entry.formal ? (
                <div className="so-label">
                  乐观试算 · 1 场
                  {row.optimisticBelow && <span className="so-review">低于正式成绩 · 待复查</span>}
                </div>
              ) : (
                <small>
                  第 {row.sample + 1} 场最佳 · 无减员通关 {row.flawless}/{samples}
                </small>
              )}
              <WarehouseGuide choice={official.warehouse} fielded={line.team.includes('1511')}>
                {!official.tactic && <TacticReplay build={page.build} best={official} />}
              </WarehouseGuide>
              {entry.formal && !official.warehouse && (
                <WarehouseExtras target={target} row={official} />
              )}
            </div>
            {official.tactic && (
              <TacticGuide tactic={official.tactic}>
                {before && (
                  <small>
                    原方案最佳 · 第 {before.sample + 1} 场 · {shortResult(target, before)}
                  </small>
                )}
                {entry.formal && <small>正式最佳 · {shortResult(target, official)}</small>}
                <TacticReplay build={page.build} best={official} />
              </TacticGuide>
            )}
            <div className="sb-effect">
              <b>
                <Sparkles size={15} />
                {choice?.name ?? (target.mode === 'moc' ? '记忆紊流' : '本关规则')}
              </b>
              <p>{choice?.note || getStage(target.id)?.note}</p>
            </div>
            {entry.formal ? (
              <small>
                沿用正式成绩的配装、增益和样本编号。载入后按正式规则挑战，无法回放乐观结果。
              </small>
            ) : (
              <div className="sb-samples">
                <small>
                  {row.pending ? '旧成绩待更新' : '打开详情时的成绩'}
                  {row.budgetPending ? ' · 用金方案待补测' : ''}
                  <br />
                  已测 {row.tested ?? row.candidates - (row.screened ?? 0)}/{row.candidates} 套 ·
                  当前配装 {samples} 场{!!row.screened && ' · 暂缓 ' + row.screened + ' 套'}
                </small>
                <details>
                  <summary>{row.trials?.length ? '逐场成绩与回放方法' : '如何回放最佳场'}</summary>
                  {!!row.trials?.length && (
                    <div className="sb-attempts">
                      {row.trials.map(([score, turn, av, intact], index) => (
                        <div key={index} data-best={index === row.sample || undefined}>
                          <span>第 {index + 1} 场</span>
                          <b>
                            {points(target) && score != null
                              ? fmt(score, 1) + ' 分'
                              : av == null
                                ? '未通关'
                                : target.mode === 'moc' && turn != null
                                  ? turn + 'T'
                                  : score != null && target.maxScore === 3
                                    ? score + ' 星'
                                    : '通关'}
                          </b>
                          <span>
                            {av != null
                              ? stat(av) + ' 行动值'
                              : points(target)
                                ? '未通关'
                                : intact
                                  ? '无减员'
                                  : '有减员'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <p>
                    载入后按当前预算重跑。批量推演至少 {row.sample + 1} 场，再到战报回放第{' '}
                    {row.sample + 1} 场。
                  </p>
                </details>
              </div>
            )}
          </section>
          <section className="sb-build">
            <div className="sb-build-title">
              <b>上榜配装</b>
              <TeamStyle line={line} />
              <OrderTag roles={row.roles} />
              <BudgetTag line={line} tier={tier} roles={row.roles} compact />
            </div>
            <div className="sb-gear">
              {line.team.map((id, index) => {
                const { cone, rank } = selectedGear[index]
                return (
                  <button
                    type="button"
                    className="sb-inspect"
                    key={id}
                    aria-label={'查看' + character(id).name + '的配装'}
                    onClick={() => preview(index)}
                  >
                    <Avatar id={id} size={40} />
                    <span className="sb-character">
                      <b>
                        {character(id).name}
                        <MemberMark line={line} tier={tier} roles={row.roles} i={index} />
                        {line.ex?.includes(id) && <em>奇缘</em>}
                      </b>
                      <span>{roleFor(id, row.roles[id]).title}</span>
                    </span>
                    <span className="sb-cone">
                      <ConeIcon id={cone} size={30} />
                      <span>
                        {coneName(cone)}
                        <small>
                          叠影 {rank}
                          {coneSuffix(cone, rank)}
                        </small>
                      </span>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                )
              })}
            </div>
            {token && (
              <div className="sb-defense">
                <b>
                  {character(line.team[0]).name} · {survivalLabel(token)}
                </b>
                <p>{comparison}</p>
              </div>
            )}
            <details className="sb-rationale">
              <summary>配队思路与分金详情</summary>
              <p>
                {changes.length > 0 ? '原始配队思路 · ' : ''}
                {line.why}
              </p>
              {delta && <p className="tb-diff">相对原配 · {delta}</p>}
              {changes.map((id) => (
                <p key={id}>
                  {character(id).name} · {roleFor(id, line.roles?.[id]).title} →{' '}
                  {roleFor(id, row.roles[id]).title}
                </p>
              ))}
              {token && (
                <p>
                  {entry.formal
                    ? '沿用正式换装方案，试算不另加生命或替换主属性。'
                    : '同档同定位改主属性，重新计算副属性期望。成绩来自真实换装复测。'}
                </p>
              )}
              <div className="tb-strip">
                <BudgetTag line={line} tier={tier} roles={row.roles} details />
                <BudgetNote tier={tier} />
              </div>
            </details>
          </section>
        </div>
        <div className="sb-preview-actions">
          <PreviewButton open={() => preview(tunedSlot(line, row.roles))} />
          <button type="button" className="primary" onClick={() => ctx.enter(entry)}>
            {entry.formal ? '带入正式挑战' : '带入本关挑战'} <ArrowRight size={16} />
          </button>
        </div>
        {gear}
      </div>
    </Modal>
  )
}

function SeasonRules({ target }: { target: SeasonTarget }) {
  return (
    <Hint title="本期榜如何排名">
      <BudgetRules />
      <p>
        先让各档队伍用原配跑一场，再分批补测配装、增益和样本。每行标明已测套数和当前配装的场数。进度不同时，排名和通关率可能变化。按单场最佳成绩排序，通关率和
        0T 次数仅供参考。最佳场序号与批量战报相同，从 1 开始。
      </p>
      <p>
        {target.mode === 'moc'
          ? '混沌按单队 5 轮比较，先看最少耗轮，同轮再看行动值。'
          : points(target)
            ? '虚构和末日看最高分。达标线取三星总分平摊，实际奖励由多队合计决定。'
            : '看最快通关行动值，300 行动值前通关计为 0T。'}
        前 300 行动值
        伤害取自这一场。榜单光锥按档位和角色定位选取。挑战页的「按本关选装」保留当前光锥，只比较遗器。
      </p>
      <p>
        默认按筛选结果排名。与更高名次代表队有至少两名相同角色的阵容收进派生。搜索队名或队员时，所有匹配队伍按成绩单独列出，多个关键词用空格分隔。
      </p>
      <p>
        低、中、高配均保留原分配。重新分金后成绩更好时，代表队显示「金数分配变体」。点「原配」可对照或载入原分配。默认只给代表队排名。搜索时按两套实装分别匹配、排序。
      </p>
      <p>
        勾选「绝对排名」后，名次按本关、本档已有成绩的全部队伍计算，包括收起的原分配和派生队。筛选和其他节点占用的角色只影响显示范围，同成绩并列。
      </p>
      <p>
        点「选定」可在其他节点排除这些角色，包括开拓者等同一身份的不同形态。各玩法独立分队，仲裁只对三骑士检查冲突。整套推荐还会分配单份光锥，点开可查看实际装备。
      </p>
    </Hint>
  )
}

export function SeasonBoard({ apply }: Props) {
  const [state, set] = useState(initial)
  const revision = useBoardRevision()
  const [loaded, save] = useState<Record<string, { data?: Data; failed?: boolean; revision: string }>>(
    {},
  )
  const [detail, inspect] = useState<{ entry: Entry; ctx: Context; tier: number; startAt?: number }>()
  const [expanded, expand] = useState<Set<string>>(() => new Set())
  const [attempt, retry] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const seasonTargets = activeList()
  const { filter, query, tier, includeUsed, plan, discovery } = state
  const optimistic = !!state.optimistic && !plan && !discovery
  const reviewOnly = optimistic && !!state.reviewOnly
  const byTier = useMemo(() => tierPicks(state.picks), [state.picks, revision])
  // 乐观视图不读取正式锁队，也不允许反向写入。返回正式视图后恢复先前的选择。
  const single = !plan && !discovery
  const picks = optimistic ? emptyPicks : byTier[tier]
  const target = state.followLatest
    ? activeSeasons()[0].first
    : (seasonTargets.find((t) => t.mode === state.target.mode && t.label === state.target.label) ??
      state.target)
  const change = (patch: Partial<Selection>) =>
    set((s) => ({ ...s, page: 0, ...patch, followLatest: !patch.target && s.followLatest }))
  const choose = (t: SeasonTarget) => {
    if (t !== target)
      change({ target: t, filter: available(t).some(([k]) => k === filter) ? filter : 'all' })
  }
  const [conflict, warn] = useState('')
  const pin = (stage: string, id?: string) => {
    if (optimistic) return
    warn('')
    const kits = { ...state.kits }
    delete kits[stage]
    const next = { ...picks }
    if (!id || pinned?.line.id === id) delete next[stage]
    else {
      const entry = ordered.find((e) => e.line.id === id)
      if (!entry) return
      const available = [entry.row, ...(entry.row.alternatives ?? [])].find(
        (row) => !limitedCones(entry.line, tier, row.roles).some((c) => claimed.has(c)),
      )
      if (!available) {
        const conflicts = limitedCones(entry.line, tier, entry.row.roles).filter((c) => claimed.has(c))
        warn(
          conflicts.map((c) => coneName(c) + '已由' + claimed.get(c) + '使用').join('、') +
            '。可在整套推荐中重新分配。',
        )
        return
      }
      // 虚拟显示编号不写入链接和跨关锁队。固定配装编号与增益，下一批换位也不会切成另一套。
      if (entry.row.variant || available !== entry.row || available.roles.$order)
        kits[stage] = kitToken(entry.line, tier, available)
      next[stage] = originalId(id)
    }
    change({ picks: next, kits, page: stage === target.id ? state.page : 0 })
  }

  useEffect(() => warn(''), [target, tier, optimistic])
  const stamp = seasonStamp(target.id)
  const source = loaded[target.id]
  const current = source?.revision === revision && source.data?.stamp === stamp && !source.failed
  useEffect(() => {
    if (!stamp || !single || current) return
    let active = true
    const valid = () => active && getRevision() === revision
    const load = async () => {
      await prepareBoards()
      if (!valid()) return
      try {
        const data = await loadSeason(target, revision)
        if (valid()) save((old) => ({ ...old, [target.id]: { revision, data } }))
      } catch {
        if (valid())
          save((old) => ({
            ...old,
            [target.id]: { revision, data: old[target.id]?.data, failed: true },
          }))
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [target, stamp, revision, attempt, single, current])

  // 已读节点刷新时保留上一批内容，任何时候都不借用其他档位或节点的行。
  // 从英雄推荐或整套规划返回单关时，直接复用同批节点，避免先展示空表再重排。
  const data = single ? (cachedSeason(target, revision) ?? source?.data) : undefined
  const failed = source?.revision === revision && source.failed && data === source.data
  const samples = data?.samples ?? benchSamples
  const rows = data?.rows[tier] ?? emptyRows
  const feed = getDiscoveries()
  const discoveries = useMemo(() => discoveryRows(feed, seasonTargets), [feed, seasonTargets, revision])
  const { localIds, expected } = useMemo(() => {
    const localIds = new Set<string>()
    const expected = new Set<string>()
    if (single) {
      for (const d of discoveries)
        if (
          d.target.id === target.id &&
          d.tier === tier &&
          (!optimistic || optimisticRow(d.line.team, d.row))
        )
          localIds.add(d.line.id)
      // 仅参加这一关这一档的新队不计入其他关的分母，晋升为常规阵容后也只计一次。
      const retired = new Set(
        (seasonLife() ?? [])
          .filter((e) => e.mode === target.mode && e.tier === tier && isRetired(e))
          .map((e) => e.id),
      )
      for (const line of lineups) if (!retired.has(line.id)) expected.add(line.id)
      for (const row of rows) expected.add(row.id)
    }
    return { localIds, expected }
  }, [single, discoveries, target, tier, optimistic, rows, revision])
  const retryButton = (
    <button className="link" type="button" onClick={() => retry((x) => x + 1)}>
      重试
    </button>
  )
  const nodes = seasonTargets.filter((t) => t.mode === target.mode)
  const occupied = useMemo(() => taken(picks, target), [picks, target, revision])
  // 只按本关当前档的实测行计算全榜，队伍编号仅稳定同分顺序。不要原地改动动态快照。
  const { ordered, absoluteRanks } = useMemo(() => {
    const entries: Entry[] = []
    for (const formal of optimistic ? rows : seasonEntries(rows, tier, target.mode)) {
      const source = teams.get(originalId(formal.id))
      if (!source) continue
      const line = source.id === formal.id ? source : { ...source, id: formal.id }
      if (!optimistic) entries.push({ line, row: formal })
      else {
        const row = optimisticRow(line.team, formal)
        if (row) entries.push({ line, row, formal })
      }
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
  }, [target, rows, tier, revision, optimistic])
  // 打开详情、翻页、切换名次口径时，筛选条件与派生组不变。
  const { groups, ranks, peerCount, visible, flagged, searching } = useMemo(() => {
    const terms = teamTerms(query)
    const searching = !!(terms.length || state.members?.length || reviewOnly)
    const matched = ordered.filter(
      ({ line, row }) =>
        matches(filter, target, row) &&
        (includeUsed || !occupied.size || !line.team.some((id) => occupied.has(identity(id)))) &&
        matchesSelected(line, state.members, benchGrades[tier], row.roles) &&
        matchesTeam(line, terms),
    )
    const flagged = matched.filter(({ row }) => row.optimisticBelow)
    const visible = reviewOnly ? flagged : matched
    const grouped = visiblePeers(
      searching ? visible.map((lead) => ({ lead, variants: [] as Entry[] })) : groupRanked(visible),
      (a, b) => seasonOrder(target, a.row, b.row),
    )
    return { ...grouped, visible, flagged, searching }
  }, [ordered, filter, target, tier, includeUsed, occupied, state.members, query, reviewOnly])
  const pages = Math.max(1, Math.ceil(groups.length / pageSize))
  const page = rows.length ? Math.min(state.page, pages - 1) : state.page
  useEffect(() => {
    remember({ ...state, target, page })
  }, [state, target, page])
  const go = (page: number) => {
    change({ page })
    root.current?.scrollIntoView({ block: 'start' })
  }
  const { selections, picked, pinned, claimed, conflicts } = useMemo(() => {
    const selections = single
      ? seasonTargets.filter((t) => t.mode === target.mode && teams.has(picks[t.id]))
      : []
    const token = state.kits[target.id]
    const choices = picks[target.id]
      ? ordered.filter((e) => originalId(e.line.id) === picks[target.id])
      : []
    // 同队的两种分配也可能互为单份光锥替补，先查对应行，再查同一行的备选。
    const picked =
      token && token.startsWith(tier + '.')
        ? (choices.find((e) => kitToken(e.line, tier, e.row) === token) ??
          choices.find((e) => e.row.alternatives?.some((r) => kitToken(e.line, tier, r) === token)))
        : choices[0]
    const claimed = new Map<string, string>()
    const conflicts = new Set<string>()
    for (const t of selections) {
      const line = teams.get(picks[t.id])
      if (!line) continue
      const token = state.kits[t.id]
      const kit =
        token && token.startsWith(tier + '.')
          ? boardOutfits(line, tier)[Number(token.split('.')[1])]
          : undefined
      const roles = kit ?? benchOutfit(line, tier, t.id)
      for (const cone of limitedCones(line, tier, roles)) {
        if (claimed.has(cone)) conflicts.add(cone)
        if (t.id !== target.id) claimed.set(cone, t.label)
      }
    }
    const chosen =
      picked && token && token.startsWith(tier + '.')
        ? [picked.row, ...(picked.row.alternatives ?? [])].find(
            (r) => kitToken(picked.line, tier, r) === token,
          )
        : picked?.row
    const pinned = picked && chosen ? { ...picked, row: chosen } : undefined
    if (pinned)
      for (const c of limitedCones(pinned.line, tier, pinned.row.roles))
        if (claimed.has(c)) conflicts.add(c)
    return { selections, picked, pinned, claimed, conflicts }
  }, [single, ordered, target, tier, picks, state.kits, seasonTargets, revision])
  const ctx: Context = {
    target,
    tier,
    samples,
    discoveries: localIds,
    absoluteRanks: state.absolute ? absoluteRanks : undefined,
    active: picked?.line.id,
    occupied,
    // 详情与配装使用同一批次，保留跨赛期切换前的节点和增益。
    detail: ({ line, row, formal }) =>
      inspect({ entry: { line, formal, row: { ...row, samples: row.samples ?? samples } }, ctx, tier }),
    pin: (id) => pin(target.id, id),
    enter: ({ line, row, formal }, preview) => {
      inspect(undefined)
      apply(
        preview ??
          presetParty(
            { ...line, roles: row.roles },
            tier,
            target.id,
            row.choice,
            (formal ?? row).tactic,
            (formal ?? row).warehouse,
          ),
      )
    },
  }
  function openPlan(p: PlanEntry & { formal?: SeasonRow }, grade: number, startAt?: number) {
    const entry = { line: p.line, row: p.row, formal: p.formal }
    inspect({
      entry,
      tier: grade,
      startAt,
      ctx: {
        ...ctx,
        target: p.target,
        samples: p.samples,
        enter: (_, preview) => {
          inspect(undefined)
          apply(
            preview ??
              presetParty(
                { ...p.line, roles: p.row.roles },
                grade,
                p.target.id,
                p.row.choice,
                (p.formal ?? p.row).tactic,
                (p.formal ?? p.row).warehouse,
              ),
          )
        },
      },
    })
  }
  function acceptPlan(entries: (PlanEntry & { formal?: SeasonRow })[], grade: number) {
    if (entries.length === 1) {
      const { line, row, target, formal } = entries[0]
      apply(
        presetParty(
          { ...line, roles: row.roles },
          grade,
          target.id,
          row.choice,
          (formal ?? row).tactic,
          (formal ?? row).warehouse,
        ),
      )
      return
    }
    const next = { ...picks }
    const kits = { ...state.kits }
    warn('')
    for (const t of nodes) {
      delete next[t.id]
      delete kits[t.id]
    }
    for (const p of entries) {
      next[p.target.id] = p.line.id
      if (p.alternate || p.row.roles.$order) kits[p.target.id] = kitToken(p.line, grade, p.row)
    }
    change({
      plan: undefined,
      picks: next,
      kits,
      tier: grade,
      target: entries[0].target,
      query: '',
      members: [],
      filter: 'all',
      includeUsed: false,
      free: false,
    })
  }
  const showDiscovery = (filters: DiscoveryFilters) =>
    change({
      plan: undefined,
      optimistic: false,
      reviewOnly: false,
      discovery: filters,
      page: state.page,
    })
  return (
    <div
      className="rk season-board"
      data-optimistic={optimistic || undefined}
      ref={root}
      onChangeCapture={keepFilterPosition}
    >
      <div className="rk-title">
        <div>
          <h1>
            <CalendarDays size={23} />
            本期攻略 <SeasonRules target={target} />
          </h1>
        </div>
        <div className="sp-navigation">
          <div role="group" aria-label="攻略视图">
            <button
              type="button"
              aria-pressed={!plan && !discovery}
              onClick={() => change({ plan: undefined, discovery: undefined, page: state.page })}
            >
              <ListOrdered size={16} />
              单关选队
            </button>
            <button
              type="button"
              aria-pressed={!!plan}
              onClick={() =>
                change({
                  plan: plan ?? 'rush',
                  discovery: undefined,
                  optimistic: false,
                  reviewOnly: false,
                })
              }
            >
              <LayoutGrid size={16} />
              整套推荐
            </button>
            <button
              type="button"
              className="sd-toggle"
              aria-pressed={!!discovery}
              onClick={() => showDiscovery(discovery ?? {})}
            >
              <Compass size={16} />
              本期发现
              {!!discoveries.length && <span aria-hidden>{discoveries.length}</span>}
            </button>
          </div>
          {!discovery && (
            <SeasonLife
              targets={nodes}
              tier={tier}
              onReplay={(line) => apply(presetParty(line, tier, target.id))}
            />
          )}
        </div>
      </div>
      <LiveBoard />
      {!discovery && (
        <div className={'sb-bar' + (!plan ? ' sb-condensed' : '')}>
          <div className="sb-pick">
            <SeasonTabs label="本期玩法" mode={target.mode} choose={choose} />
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
                      {byTier[tier][t.id] && <Check size={13} aria-hidden />}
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
                  <RankMemberSearch
                    keyword={query}
                    selected={state.members ?? []}
                    label="筛选本期队员"
                    placeholder="搜队名或选角色"
                    onChange={(query, members) => change({ query, members })}
                  />
                </div>
              </div>
              <OptimisticSwitch
                active={optimistic}
                review={reviewOnly}
                ready={ordered.length}
                total={expected.size}
                below={flagged.length}
                change={(optimistic, reviewOnly) => change({ optimistic, reviewOnly })}
              />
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
              {shared(target) && conflict && (
                <div className="sp-locked" role="alert">
                  {conflict}
                  <button
                    type="button"
                    onClick={() => {
                      warn('')
                      change({ plan: 'rush' })
                    }}
                  >
                    整套推荐
                  </button>
                </div>
              )}
              {shared(target) && !!conflicts.size && (
                <div className="sp-locked" role="alert">
                  {[...conflicts].map((c) => coneName(c)).join('、')}有重复占用，请重新分配。
                  <button type="button" onClick={() => change({ plan: 'rush' })}>
                    整套推荐
                  </button>
                </div>
              )}
              {shared(target) && picks[target.id] && data && !pinned && (
                <div role="status" className="sp-locked">
                  原配装已更新或退役，请重新选队。
                  <button type="button" onClick={() => pin(target.id)}>
                    取消选定
                  </button>
                </div>
              )}
              {pinned && shared(target) && (
                <div className="sp-locked">
                  <b>
                    {target.label}已选 · {pinned.line.name}
                    {variantLabel(pinned.row) && ' · ' + variantLabel(pinned.row)}
                    {pinned.row !== picked?.row ? ' · 光锥备选' : ''}
                  </b>
                  <button type="button" onClick={() => ctx.detail(pinned)}>
                    查看已选配装
                  </button>
                  <button type="button" disabled={!!conflicts.size} onClick={() => ctx.enter(pinned)}>
                    用已选队挑战
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {discovery ? (
        <SeasonDiscoveries
          feed={feed}
          entries={discoveries}
          targets={seasonTargets}
          filters={discovery}
          change={showDiscovery}
          preview={openPlan}
          use={(p) => acceptPlan([p], p.tier)}
          locate={(p) =>
            change({
              discovery: undefined,
              optimistic: !!discovery.optimistic,
              reviewOnly: false,
              target: p.target,
              tier: p.tier,
              members: [],
              query: p.line.team.map((id) => character(id).name).join(' '),
              filter: 'all',
              includeUsed: true,
              absolute: true,
            })
          }
        />
      ) : plan ? (
        <SeasonPlans
          key={nodes.map((n) => n.id).join()}
          nodes={nodes}
          target={target}
          revision={revision}
          tier={tier}
          bias={plan}
          pair={state.pair}
          free={state.free}
          locks={byTier}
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
          {((!stamp && !data) || (data && !ordered.length)) && (
            <div role="status" className="sb-waiting">
              <NodeProgress snapshot={data} />
              {optimistic ? '本档尚待乐观试算' : !stamp ? '本节点等待首批成绩' : '本档尚无成绩'}
              ，稍后自动更新。
            </div>
          )}
          {!!data && ordered.length > 0 && (
            <>
              <div className="rk-summary">
                <div aria-live="polite">
                  {searching ? (
                    <>
                      匹配 <b>{visible.length}</b>{' '}
                      {visible.some((entry) => entry.row.variant) ? '套方案' : '支队伍'}
                    </>
                  ) : (
                    <>
                      <b>{groups.length}</b> 支代表队 <span>·</span>{' '}
                      {peerCount > 0 && (
                        <>
                          {peerCount} 组双方案 <span>·</span>{' '}
                        </>
                      )}
                      {visible.length - groups.length - peerCount} 套派生
                    </>
                  )}
                </div>
                <RankToggle
                  checked={state.absolute}
                  onChange={(absolute) => change({ absolute, page: state.page })}
                />
                <small className="sb-coverage" data-stamp={data.stamp}>
                  {optimistic ? '本档正式已测' : '本档已测'} {rows.length}/{expected.size} 队
                </small>
                <NodeProgress snapshot={data} />
                {!!localIds.size && (
                  <button
                    type="button"
                    className="sd-jump"
                    onClick={() =>
                      showDiscovery({ mode: target.mode, node: target.id, tier, optimistic })
                    }
                  >
                    <Compass size={14} /> 本关发现 {localIds.size} 支新队 <ChevronRight size={14} />
                  </button>
                )}
              </div>
              {!groups.length ? (
                <div className="rk-empty">
                  {reviewOnly ? '当前筛选范围内没有待复查的队伍' : '没有符合条件的队伍'}
                  <button
                    className="link"
                    type="button"
                    onClick={() =>
                      change({
                        filter: 'all',
                        query: '',
                        members: [],
                        reviewOnly: false,
                        includeUsed: !!occupied.size,
                      })
                    }
                  >
                    {occupied.size ? '清除筛选并显示占用队伍' : '清除筛选'}
                  </button>
                </div>
              ) : (
                <div
                  className="rk-list"
                  key={[
                    target.id,
                    optimistic,
                    reviewOnly,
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
                    <span>{searching ? '匹配队伍' : '代表队'} · 星魂与光锥</span>
                    <span>
                      {getStage(target.id)?.choices?.length ? '关卡增益与详情' : '成绩与配装'}
                    </span>
                    <span>{optimistic ? '乐观试算' : points(target) ? '最高得分' : '最快通关'}</span>
                    <span className="sb-action-head">
                      <span>方案对比</span>
                      <span>{shared(target) && !optimistic ? '选队与挑战' : '挑战'}</span>
                    </span>
                  </div>
                  {groups.slice(page * pageSize, (page + 1) * pageSize).map((g) => {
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
                      <Group
                        key={g.lead.line.id}
                        {...g}
                        rank={ranks.get(g.lead.line.id)}
                        ctx={ctx}
                        expanded={opened}
                        toggle={toggle}
                      />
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
