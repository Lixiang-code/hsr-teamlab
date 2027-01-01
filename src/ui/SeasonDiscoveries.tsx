import { useRef } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Compass } from 'lucide-react'
import type { DiscoveryFeed } from '../engine/discoveries'
import type { Alternative, ClassifiedDiscovery } from '../../scripts/discoveryAlternatives'
import { byAchievement, newestFirst } from './discoveryOrder'
import { gradeLabel } from '../engine/gradeStars'
import { MemberMark, BudgetTag, BudgetRules } from './TeamBudget'
import { lineupById } from '../engine/lineups'
import { character, identity } from '../engine/model'
import type { PlanEntry } from '../engine/seasonPlans'
import type { SeasonRow, StageRecord } from '../engine/seasonRanking'
import { TacticTag } from './BoardTactic'
import { sameWarehouse } from './warehouseDisplay'
import { sameOutfit } from '../engine/benchKits'
import type { SeasonTarget } from '../engine/seasonTargets'
import { SeasonTabs } from './SeasonTabs'
import { getStage, modeNames, modes } from '../engine/stages'
import { limitedCones } from '../engine/stock'
import { benchGrades, benchSamples, boardTiers } from '../engine/teamBench'
import { RankMemberSearch, type FocusMember } from './RankMemberSearch'
import { matchesSelected, readSelected, writeSelected } from './RankingFilters'
import { matchesTeam, teamTerms } from './RankingFilters'
import { coneName } from './ConeFit'
import { Avatar, Hint } from './Symbols'
import { fmt, stat } from './common'
import './season-discoveries.css'
import './season-optimistic.css'

export type DiscoveryFilters = {
  recent?: boolean
  reserves?: boolean
  optimistic?: boolean
  reviewOnly?: boolean
  mode?: SeasonTarget['mode']
  node?: string
  tier?: number
  members?: FocusMember[]
  query?: string
  page?: number
}
type Entry = ClassifiedDiscovery & PlanEntry & { formal?: SeasonRow }
type Props = {
  targets: SeasonTarget[]
  feed: DiscoveryFeed
  entries: Entry[]
  filters: DiscoveryFilters
  change: (f: DiscoveryFilters) => void
  preview: (p: PlanEntry & { formal?: SeasonRow }, tier: number, startAt?: number) => void
  use: (p: Entry) => void
  locate: (p: Entry) => void
}

const pageSize = 20
const formatTime = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const label = (mode: SeasonTarget['mode']) => (mode === 'king' ? '异相仲裁' : modeNames[mode])
const grade = (tier: number) => (tier === 0 ? '低配' : gradeLabel(benchGrades[tier]))

// 不自行构造乐观成绩，不让跨批次、跨配装的数据被当作配对试验。
export function optimisticRow(ids: string[], row: SeasonRow) {
  const trial = row.optimistic
  if (
    !trial ||
    !trial.roles ||
    row.pending ||
    trial.id !== row.id ||
    trial.choice !== row.choice ||
    trial.samples !== 1 ||
    trial.sample !== 0 ||
    trial.trials?.length !== 1 ||
    trial.optimisticSample !== row.sample ||
    !sameWarehouse(row.warehouse, trial.warehouse) ||
    !sameOutfit(ids, row.roles, trial.roles)
  )
    return
  return trial
}

export function OptimisticSwitch({
  active,
  review,
  ready,
  total,
  below,
  change,
}: {
  active?: boolean
  review?: boolean
  ready: number
  total: number
  below: number
  change: (active: boolean, review: boolean) => void
}) {
  return (
    <div className="so-bar" data-active={active || undefined}>
      <div className="so-trigger">
        <label>
          <input type="checkbox" checked={!!active} onChange={(e) => change(e.target.checked, false)} />
          乐观预估
        </label>
        <Hint title="乐观试算">
          <p>
            每队沿用正式最佳场的配装、操作、增益和随机样本编号，另试算一场。依赖暴击的配装获得 5
            个百分点暴击率，部分随机判定按有利结果处理。不会额外补血，也不替换遗器主属性。
          </p>
          <p>
            只展示已完成的试算。单场结果不能估算通关率，正式挑战也无法复现这些有利判定。若试算低于正式成绩，会标为「待复查」。
          </p>
          <p>选队、跨关分配和整套推荐使用正式成绩。切换视图不会启动推演。</p>
          <p>顶配沿用正式场的仓库技。其他档位的仓库技补测另列在详情里，采用正常概率，不参与排名。</p>
        </Hint>
      </div>
      {active && (
        <div className="so-details">
          <label>
            <input
              type="checkbox"
              aria-label="仅看待复查"
              checked={!!review}
              onChange={(e) => change(true, e.target.checked)}
            />
            仅看待复查 {below}
          </label>
          <span className="so-count" role="status" data-ready={ready} data-total={total}>
            已试算 {ready}/{total}
          </span>
          <span>同配装、同增益、同号试算 1 场 · 选队和挑战以正式成绩为准</span>
        </div>
      )}
    </div>
  )
}

// 独立保存发现筛选，切回单关时不清掉原来挑选的阵容和条件。
export function readDiscovery(
  p: URLSearchParams,
  targets: SeasonTarget[],
): DiscoveryFilters | undefined {
  if (!p.has('discover') && p.get('doptimistic') !== '1') return
  const mode = modes.find((m) => p.get('discover') === m)
  const page = Number(p.get('dpage'))
  return {
    recent: p.get('dsort') === 'recent',
    reserves: p.get('dreserve') === '1',
    optimistic: p.get('doptimistic') === '1',
    reviewOnly: p.get('doptimistic') === '1' && p.get('dreview') === '1',
    mode,
    node: targets.find((t) => t.mode === mode && t.id === p.get('node'))?.id,
    tier: boardTiers.find((n) => p.get('grade') === String(n)),
    members: readSelected(p, 'dmember'),
    query: p.get('find')?.slice(0, 60),
    page: Number.isSafeInteger(page) && page > 0 ? page - 1 : 0,
  }
}

export function writeDiscovery(p: URLSearchParams, f: DiscoveryFilters) {
  p.set('discover', f.mode ?? 'all')
  if (f.recent) p.set('dsort', 'recent')
  if (f.reserves) p.set('dreserve', '1')
  if (f.optimistic) p.set('doptimistic', '1')
  if (f.optimistic && f.reviewOnly) p.set('dreview', '1')
  if (f.node) p.set('node', f.node)
  if (f.tier != null) p.set('grade', String(f.tier))
  writeSelected(p, f.members, 'dmember')
  if (f.query) p.set('find', f.query)
  if (f.page) p.set('dpage', String(f.page + 1))
}

export function discoveryRows(
  feed: DiscoveryFeed,
  targets: SeasonTarget[],
  includeReserves = false,
): Entry[] {
  const indexed = new Map(targets.map((t) => [t.id, t]))
  return feed.items
    .flatMap((d: ClassifiedDiscovery) => {
      const target = indexed.get(d.node)
      return target && (includeReserves || !d.alternative)
        ? [{ ...d, target, samples: d.row.samples ?? benchSamples }]
        : []
    })
    .sort(newestFirst)
}

export function result(t: SeasonTarget, r: Pick<StageRecord, 'score' | 'bestTurn' | 'bestAV'>) {
  if (t.mode === 'pf' || t.mode === 'as') return r.score == null ? '暂无得分' : fmt(r.score, 1) + ' 分'
  if (r.bestAV == null) return '未通关'
  const tag =
    t.mode === 'moc' && r.bestTurn != null
      ? r.bestTurn + 'T'
      : t.maxScore === 3 && r.score != null
        ? r.score + ' 星'
        : r.bestAV < 300
          ? '0T'
          : ''
  return (tag ? tag + ' · ' : '') + stat(r.bestAV) + ' 行动值'
}

export function pairedResult(t: SeasonTarget, r: StageRecord) {
  const score = result(t, r)
  if (t.mode === 'pf' || t.mode === 'as')
    return r.bestAV == null ? score : score + ' · ' + stat(r.bestAV) + ' 行动值'
  return r.bestAV == null ? score + ' · ' + fmt(r.damage300) : score
}

function difference(t: SeasonTarget, a: SeasonRow, b: SeasonRow) {
  if (t.mode === 'pf' || t.mode === 'as') {
    if (a.score == null || b.score == null) return ''
    const gain = a.score - b.score
    if (gain) return (gain > 0 ? '多 ' : '少 ') + fmt(Math.abs(gain), 1) + ' 分'
    if (a.bestAV == null || b.bestAV == null) return '同分'
  }
  if (a.bestAV == null || b.bestAV == null)
    return a.bestAV === b.bestAV ? '均未通关' : a.bestAV == null ? '仅预设通关' : '新队通关'
  if (t.mode === 'moc' && a.bestTurn != null && b.bestTurn != null && a.bestTurn !== b.bestTurn) {
    const turns = a.bestTurn - b.bestTurn
    return (turns < 0 ? '少用 ' : '多用 ') + Math.abs(turns) + ' 轮'
  }
  const gain = b.bestAV - a.bestAV
  return Math.abs(gain) < 0.05
    ? '用时相近'
    : (gain > 0 ? '快 ' : '慢 ') + stat(Math.abs(gain)) + ' 行动值'
}

function record(t: SeasonTarget, r: SeasonRow, samples: number) {
  if (t.mode === 'pf' && r.trials)
    return (
      '达标 ' +
      r.trials.filter(([score]) => (score ?? 0) >= (t.goal ?? Infinity)).length +
      '/' +
      samples
    )
  return '通关 ' + r.clear + '/' + samples
}

function Comparison({ entry, preview }: { entry: Entry; preview: Props['preview'] }) {
  const { line, target, tier, row, reference } = entry
  const other = reference && lineupById.get(reference.id)
  if (!other || !reference) return null
  // 开拓者等角色的不同形态会占用同一人，不能把切换形态标成腾出人选。
  const excluded = (a: string[], b: string[]) =>
    a
      .filter((id) => !b.some((other) => identity(id) === identity(other)))
      .map((id) => character(id).name)
      .join('、')
  const free = excluded(other.team, line.team)
  const add = excluded(line.team, other.team)
  const delta = difference(target, row, reference)
  const cost = /^(少 [\d,.]+ 分|慢 |多 [\d,.]+ 轮|仅预设)/.test(delta)
  const held = limitedCones(line, tier, row.roles)
  const freedCones = limitedCones(other, tier, reference.roles).filter((id) => !held.includes(id))
  return (
    <div className="sd-compare">
      <button
        type="button"
        aria-label={'查看对照预设 ' + other.name}
        onClick={() =>
          preview(
            { line: other, target, row: reference, samples: reference.samples ?? benchSamples },
            tier,
          )
        }
      >
        <span>
          对照 · <b>{other.name}</b> <ChevronRight size={12} />
        </span>
        <span>{result(target, reference)}</span>
      </button>
      <div>
        <span>
          {free ? (
            <>
              让出 <b>{free}</b>，换入 {add}
            </>
          ) : (
            '同角色，不同形态或站位'
          )}
        </span>
        <strong className={cost ? 'sd-cost' : undefined}>{delta}</strong>
      </div>
      {freedCones.length > 0 && <div>空出光锥 {freedCones.map((id) => coneName(id)).join('、')}</div>}
      {entry.reason.includes('稳定') && (
        <div>
          预设{record(target, reference, reference.samples ?? benchSamples)}，新队
          {record(target, row, entry.samples)}
        </div>
      )}
    </div>
  )
}

function reserveReason(a: Alternative) {
  switch (a.reason) {
    case 'overlap':
      return '已有共享三人的队伍达到或超过该成绩'
    case 'rank':
      return '同档有 ' + a.ahead + ' 支达标队领先'
    case 'peer':
      return '未超过共享三人的最佳阵容'
  }
}

function Card({
  entry,
  preview,
  use,
  locate,
}: Pick<Props, 'preview' | 'use' | 'locate'> & { entry: Entry }) {
  const { line, target, tier, row, samples } = entry
  const reserve = entry.alternative
  const other = reserve?.comparison
  const peer = other && lineupById.get(other.id)
  const choice = getStage(target.id)?.choices?.find((c) => c.key === row.choice)
  const points = target.mode === 'pf' || target.mode === 'as'
  return (
    <article
      className="sd-card"
      data-lineup={line.id}
      data-node={target.id}
      data-tier={tier}
      data-optimistic={!!entry.formal || undefined}
      data-below={row.optimisticBelow || undefined}
    >
      <div className="sd-top">
        <span>
          <b>{label(target.mode)}</b> {target.label} · {grade(tier)}
        </span>
        <BudgetTag line={line} tier={tier} roles={row.roles} compact />
        <time dateTime={new Date(entry.at).toISOString()}>{formatTime.format(entry.at)}</time>
      </div>
      <div className="sd-result">
        <div className="sd-reason">
          <b>
            {entry.formal
              ? '乐观试算'
              : reserve
                ? '备选 · ' + reserveReason(reserve)
                : entry.reason || line.name}
          </b>
          {entry.formal && row.optimisticBelow && <span className="so-review">待复查</span>}
          {!entry.formal && entry.why && entry.why !== entry.reason && (
            <Hint title="发现依据">
              {reserve && <p>与原预设比较所得的入围理由为「{entry.reason}」。</p>}
              <p>{entry.why}</p>
            </Hint>
          )}
        </div>
        <strong>{result(target, row)}</strong>
      </div>
      <div className="sd-members">
        {line.team.map((id, i) => (
          <button
            type="button"
            key={id}
            aria-label={'查看' + character(id).name + '的配装'}
            onClick={() => preview(entry, tier, i)}
          >
            <Avatar id={id} size={40} />
            <span>{character(id).name}</span>
            <small>
              <MemberMark line={line} tier={tier} roles={row.roles} i={i} />
              {line.ex?.includes(id) ? ' · 奇缘' : ''}
            </small>
          </button>
        ))}
      </div>
      <div className="sd-stat">
        <span>{choice?.name ?? (target.mode === 'moc' ? '记忆紊流' : '本关规则')}</span>
        {points && row.bestAV != null && <span>{stat(row.bestAV)} 行动值</span>}
        <TacticTag tactic={(entry.formal ?? row).tactic} />
        <span>{entry.formal ? '试算 1 场' : record(target, row, samples)}</span>
      </div>
      {other && peer && !entry.formal && (
        <div className="sd-peer">
          <span>
            同档参照 · {peer.name}（共享 {other.shared} 人）
          </span>
          <strong>
            {result(target, other)} ·{' '}
            {target.mode === 'pf' ? '达标 ' + other.hits : '通关 ' + other.clear}/{benchSamples}
          </strong>
        </div>
      )}
      {entry.formal ? (
        <div className="sd-compare">
          <div>
            <span>同配装正式最佳</span>
            <b>{pairedResult(target, entry.formal)}</b>
          </div>
          <div>
            <span>正式入选理由 · {entry.reason}</span>
          </div>
        </div>
      ) : (
        <Comparison entry={entry} preview={preview} />
      )}
      <div className="sd-actions">
        <button type="button" onClick={() => locate(entry)}>
          {entry.formal ? '查看单关试算' : '去单关选队'}
        </button>
        <button type="button" onClick={() => preview(entry, tier)}>
          成绩与配装
        </button>
        <button type="button" onClick={() => use(entry)}>
          {entry.formal ? '正式挑战' : '载入挑战'} <ArrowRight size={13} />
        </button>
      </div>
    </article>
  )
}

export function SeasonDiscoveries({ targets, feed, entries, filters, change, ...actions }: Props) {
  const list = useRef<HTMLDivElement>(null)
  const { mode, tier, query } = filters
  const nodes = targets.filter((t) => t.mode === mode)
  const node = nodes.find((t) => t.id === filters.node)?.id
  const update = (patch: DiscoveryFilters) => change({ ...filters, page: 0, ...patch })
  const terms = teamTerms(query ?? '')
  const candidates = entries.filter(
    (p) =>
      (!mode || p.target.mode === mode) &&
      (!node || p.target.id === node) &&
      (tier == null || p.tier === tier) &&
      matchesSelected(p.line, filters.members, benchGrades[p.tier], p.row.roles) &&
      matchesTeam(p.line, terms),
  )
  const matched = candidates.filter((p) => !!p.alternative === !!filters.reserves)
  const reserveCount = candidates.filter((p) => p.alternative).length
  const trials = filters.optimistic
    ? matched.flatMap((p) => {
        const row = optimisticRow(p.line.team, p.row)
        return row ? [{ ...p, formal: p.row, row, samples: 1 }] : []
      })
    : []
  const below = trials.filter((p) => p.row.optimisticBelow)
  const visible = (filters.optimistic ? (filters.reviewOnly ? below : trials) : matched).sort(
    filters.recent ? newestFirst : byAchievement,
  )
  const count = new Set(visible.map((d) => [...d.line.team].sort().join('/'))).size
  const pages = Math.max(1, Math.ceil(visible.length / pageSize))
  const page = Math.min(pages - 1, filters.page ?? 0)
  const go = (page: number) => {
    update({ page })
    list.current?.scrollIntoView({ block: 'start' })
  }
  const slots = targets
    .filter((t) => (!mode || t.mode === mode) && (!node || t.id === node))
    .flatMap((t) => boardTiers.filter((i) => tier == null || tier === i).map((i) => t.id + '/' + i))
  const explored = slots.filter((key) => (feed.visits?.[key] ?? 0) > 0).length
  const filtered = !!(mode || tier != null || terms.length || filters.members?.length)
  return (
    <div className="sd-board">
      <div className="sb-bar">
        <div className="sb-pick">
          <SeasonTabs
            label="发现玩法"
            mode={mode}
            choose={(t) => update({ mode: t.mode, node: undefined })}
          >
            <button
              type="button"
              aria-pressed={!mode}
              onClick={() => update({ mode: undefined, node: undefined })}
            >
              全部
            </button>
          </SeasonTabs>
          <div className="sb-tabs sd-tiers" role="group" aria-label="发现档位">
            <button
              type="button"
              aria-pressed={tier == null}
              onClick={() => update({ tier: undefined })}
            >
              全部档位
            </button>
            {boardTiers.map((i) => (
              <button
                type="button"
                aria-pressed={tier === i}
                key={i}
                onClick={() => update({ tier: i })}
              >
                {grade(i)}
              </button>
            ))}
          </div>
        </div>
        <div className="sb-pick sd-select">
          {mode ? (
            <div className="sb-nodes" role="group" aria-label="发现节点">
              <b>{nodes[0]?.season}</b>
              <button type="button" aria-pressed={!node} onClick={() => update({ node: undefined })}>
                全部节点
              </button>
              {nodes.map((t) => (
                <button
                  type="button"
                  aria-pressed={node === t.id}
                  key={t.id}
                  onClick={() => update({ node: t.id })}
                >
                  {t.label}
                </button>
              ))}
            </div>
          ) : (
            <span className="sd-period">
              {modes.length} 种玩法 · {targets.length} 个节点
            </span>
          )}
          <RankMemberSearch
            keyword={query ?? ''}
            selected={filters.members ?? []}
            label="筛选发现队员"
            placeholder="搜队名或选角色，按星魂筛选"
            onChange={(query, members) => update({ query, members })}
          />
        </div>
        <OptimisticSwitch
          active={filters.optimistic}
          review={filters.reviewOnly}
          ready={trials.length}
          total={matched.length}
          below={below.length}
          change={(optimistic, reviewOnly) => update({ optimistic, reviewOnly })}
        />
      </div>
      <div className="sd-display">
        <div className="sb-tabs" role="group" aria-label="发现范围">
          <button
            type="button"
            aria-pressed={!filters.reserves}
            onClick={() => update({ reserves: false })}
          >
            精选 {candidates.length - reserveCount}
          </button>
          <button
            type="button"
            aria-pressed={!!filters.reserves}
            onClick={() => update({ reserves: true })}
          >
            备选 {reserveCount}
          </button>
        </div>
        <div className="sb-tabs" role="group" aria-label="发现排序">
          <button
            type="button"
            aria-pressed={!filters.recent}
            onClick={() => update({ recent: false })}
          >
            按绝对成绩
          </button>
          <button
            type="button"
            aria-pressed={!!filters.recent}
            onClick={() => update({ recent: true })}
          >
            按发现顺序
          </button>
        </div>
      </div>
      <div className="rk-summary" ref={list}>
        <div aria-live="polite">
          <b>{visible.length}</b> 条发现 · {count} 种四人组合
          {filtered && (
            <button
              className="link"
              type="button"
              onClick={() =>
                change({
                  optimistic: filters.optimistic,
                  recent: filters.recent,
                  reserves: filters.reserves,
                })
              }
            >
              清除筛选
            </button>
          )}
        </div>
        <div className="sd-progress">
          {feed.visits && (
            <span>
              已探索 {explored}/{slots.length} 个节点档位
            </span>
          )}
          {feed.updatedAt && <span>{formatTime.format(feed.updatedAt)} 更新</span>}
          <Hint title="本期发现">
            <p>
              本期已筛 {fmt(feed.checked)} 组，复核 {fmt(feed.verified)} 组，推演 {fmt(feed.runs)} 场。
            </p>
            <p>
              精选看六场最佳实绩，打出一次也算。新队须排进同关同档达标代表队的前四分之一。如果已有共享三人的队伍持平或领先，新队还须进入前
              10%，并能省金、减少限定角色、腾出单件光锥或让出热门队员。备选也能用于选队和挑战。
            </p>
            <p>
              按绝对成绩时，满分、满星和混沌 0T
              优先。同档行动值越低越靠前。跨玩法按得分占满分的比例比较，混沌 0T 到 5T 分别按 6/6 到 1/6
              排序。按发现顺序时，最新的排在前面。
            </p>
            <p>
              每条对应一个节点、一个档位和一支队伍。四人组合按成员去重，调换站位仍算同一队。筛选只改变显示范围，本期累计次数包含所有玩法。与最接近的预设比较时，采用同关同档的最佳场成绩。
            </p>
            <p>
              综合百分位按同主输出或至少两人相同的队伍比较，再用同关同档全榜表现平滑。超过的队伍计一分，平局计半分。
            </p>
            <p>
              不同四人组合达到 500 支前，准入线为 60%。600 支时为 70%，700 支及以上为
              80%，中间逐步提高。冲分、让位等理由仍可单独入选。
            </p>
            <BudgetRules />
          </Hint>
        </div>
      </div>
      {visible.length > 0 ? (
        <div className="sd-list">
          {visible.slice(page * pageSize, (page + 1) * pageSize).map((entry) => (
            <Card key={[entry.node, entry.tier, entry.line.id].join('/')} entry={entry} {...actions} />
          ))}
        </div>
      ) : (
        <div role="status" className="sb-waiting sd-empty">
          <Compass size={24} />
          {filters.optimistic && matched.length
            ? trials.length
              ? '已试算的发现中暂无待复查记录。'
              : '当前发现尚待乐观试算，完成后自动更新。'
            : !matched.length && candidates.length
              ? filters.reserves
                ? '当前没有备选阵容。'
                : '当前条件下只有备选阵容，切换到「备选」即可查看。'
              : terms.length || filters.members?.length
                ? '没有匹配的发现，试试减少搜索条件。'
                : !feed.checked || (feed.visits && !explored)
                  ? '待探索，首批复核结果将在这里自动显示。'
                  : '已开始探索，暂时没有符合条件的新队。通过复核后会自动显示。'}
        </div>
      )}
      {pages > 1 && (
        <div className="rk-pages">
          <button type="button" aria-label="上一页" disabled={page === 0} onClick={() => go(page - 1)}>
            <ChevronLeft size={16} />
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button
            type="button"
            aria-label="下一页"
            disabled={page + 1 === pages}
            onClick={() => go(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  )
}
