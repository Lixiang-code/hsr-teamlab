import { useRef } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Search, Compass } from 'lucide-react'
import type { Discovery, DiscoveryFeed } from '../engine/discoveries'
import { gradeLabel, gradeStars } from '../engine/gradeStars'
import { lineupById } from '../engine/lineups'
import { character, identity } from '../engine/model'
import type { PlanEntry } from '../engine/seasonPlans'
import type { SeasonRow } from '../engine/seasonRanking'
import type { SeasonTarget } from '../engine/seasonTargets'
import { getStage, modeNames, modes } from '../engine/stages'
import { limitedCones } from '../engine/stock'
import { benchGrades, benchSamples, boardTiers } from '../engine/teamBench'
import { matchesTeam, teamTerms } from './RankingFilters'
import { coneName } from './ConeFit'
import { Avatar, Hint } from './Symbols'
import { fmt, stat } from './common'
import './season-discoveries.css'

export type DiscoveryFilters = {
  mode?: SeasonTarget['mode']
  node?: string
  tier?: number
  query?: string
  page?: number
}
type Entry = Discovery & PlanEntry
type Props = {
  targets: SeasonTarget[]
  feed: DiscoveryFeed
  entries: Entry[]
  filters: DiscoveryFilters
  change: (f: DiscoveryFilters) => void
  preview: (p: PlanEntry, tier: number, startAt?: number) => void
  use: (p: Entry) => void
  locate: (p: Entry) => void
}

const pageSize = 6
const formatTime = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const label = (mode: SeasonTarget['mode']) => (mode === 'king' ? '异相仲裁' : modeNames[mode])
const grade = (tier: number) => (tier === 0 ? '低配' : gradeLabel(benchGrades[tier]))

// 独立保存发现筛选，切回单关时不清掉原来挑选的阵容和条件。
export function readDiscovery(
  p: URLSearchParams,
  targets: SeasonTarget[],
): DiscoveryFilters | undefined {
  if (!p.has('discover')) return
  const mode = modes.find((m) => p.get('discover') === m)
  const page = Number(p.get('dpage'))
  return {
    mode,
    node: targets.find((t) => t.mode === mode && t.id === p.get('node'))?.id,
    tier: boardTiers.find((n) => p.get('grade') === String(n)),
    query: p.get('find')?.slice(0, 60),
    page: Number.isSafeInteger(page) && page > 0 ? page - 1 : 0,
  }
}

export function writeDiscovery(p: URLSearchParams, f: DiscoveryFilters) {
  p.set('discover', f.mode ?? 'all')
  if (f.node) p.set('node', f.node)
  if (f.tier != null) p.set('grade', String(f.tier))
  if (f.query) p.set('find', f.query)
  if (f.page) p.set('dpage', String(f.page + 1))
}

export function discoveryRows(feed: DiscoveryFeed, targets: SeasonTarget[]): Entry[] {
  const indexed = new Map(targets.map((t) => [t.id, t]))
  return feed.items
    .flatMap((d) => {
      const target = indexed.get(d.node)
      return target ? [{ ...d, target, samples: d.row.samples ?? benchSamples }] : []
    })
    .sort((a, b) => b.at - a.at)
}

function result(t: SeasonTarget, r: SeasonRow) {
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
  return (tag ? tag + ' · ' : '') + stat(r.bestAV) + ' AV'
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
  return Math.abs(gain) < 0.05 ? '用时相近' : (gain > 0 ? '快 ' : '慢 ') + stat(Math.abs(gain)) + ' AV'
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
          最接近的预设 · <b>{other.name}</b> <ChevronRight size={12} />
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

function Card({
  entry,
  preview,
  use,
  locate,
}: Pick<Props, 'preview' | 'use' | 'locate'> & { entry: Entry }) {
  const { line, target, tier, row, samples } = entry
  const choice = getStage(target.id)?.choices?.find((c) => c.key === row.choice)
  const points = target.mode === 'pf' || target.mode === 'as'
  return (
    <article className="sd-card" data-lineup={line.id} data-node={target.id} data-tier={tier}>
      <div className="sd-top">
        <span>
          <b>{label(target.mode)}</b> {target.label} · {grade(tier)}
        </span>
        <time dateTime={new Date(entry.at).toISOString()}>{formatTime.format(entry.at)}</time>
      </div>
      <div className="sd-result">
        <div className="sd-reason">
          <b>{entry.reason || line.name}</b>
          {entry.why && entry.why !== entry.reason && (
            <Hint title="发现依据">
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
              E{gradeStars(id, benchGrades[tier])}
              {line.ex?.includes(id) ? ' · 奇缘' : ''}
            </small>
          </button>
        ))}
      </div>
      <div className="sd-stat">
        <span>{choice?.name ?? (target.mode === 'moc' ? '记忆紊流' : '本关规则')}</span>
        <span>
          {points && row.bestAV != null ? stat(row.bestAV) + ' AV' : '300 AV · ' + fmt(row.damage300)}
        </span>
        <span>{record(target, row, samples)}</span>
      </div>
      <Comparison entry={entry} preview={preview} />
      <div className="sd-actions">
        <button type="button" onClick={() => locate(entry)}>
          去单关选队
        </button>
        <button type="button" onClick={() => preview(entry, tier)}>
          成绩与配装
        </button>
        <button type="button" onClick={() => use(entry)}>
          载入挑战 <ArrowRight size={13} />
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
  const visible = entries.filter(
    (p) =>
      (!mode || p.target.mode === mode) &&
      (!node || p.target.id === node) &&
      (tier == null || p.tier === tier) &&
      matchesTeam(p.line, terms),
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
  const filtered = !!(mode || tier != null || terms.length)
  return (
    <div className="sd-board">
      <div className="sb-bar">
        <div className="sb-pick">
          <div className="sb-tabs" role="group" aria-label="发现玩法">
            <button
              type="button"
              aria-pressed={!mode}
              onClick={() => update({ mode: undefined, node: undefined })}
            >
              全部
            </button>
            {modes.map((m) => (
              <button
                type="button"
                aria-pressed={mode === m}
                key={m}
                onClick={() => update({ mode: m, node: undefined })}
              >
                {label(m)}
              </button>
            ))}
          </div>
          <div className="sb-tabs" role="group" aria-label="发现档位">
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
        <div className="sb-pick">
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
          <div className="rk-search">
            <Search size={15} aria-hidden />
            <input
              type="search"
              aria-label="筛选发现队员"
              placeholder="搜索队名或队员，空格分隔"
              maxLength={60}
              value={query ?? ''}
              onChange={(e) => update({ query: e.target.value })}
            />
          </div>
        </div>
      </div>
      <div className="rk-summary" ref={list}>
        <div aria-live="polite">
          <b>{visible.length}</b> 条发现 · {count} 种四人组合
          {filtered && (
            <button className="link" type="button" onClick={() => change({})}>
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
          <span>
            本期已筛 {fmt(feed.checked)} 组 · 复核 {fmt(feed.verified)} 组 · 推演 {fmt(feed.runs)} 场
          </span>
          {feed.updatedAt && <span>{formatTime.format(feed.updatedAt)} 更新</span>}
          <Hint title="本期发现">
            <p>
              后台按节点和档位寻找新阵容，经过正式规则复核后发布。这里按时间列出全部发现，相近队伍也可直接查看。
            </p>
            <p>
              每条对应一个节点、一个档位和一支队伍。四人组合按成员去重，调换站位仍算同一队。筛选只改变显示范围，本期累计次数包含所有玩法。与最接近的预设比较时，采用同关同档的最佳场成绩。
            </p>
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
          {terms.length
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
