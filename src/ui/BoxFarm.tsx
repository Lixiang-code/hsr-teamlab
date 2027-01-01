import { useId, useMemo, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  Gem,
  Info,
  Play,
  Search,
  Square,
  Users,
} from 'lucide-react'
import { character, identity, type Config } from '../engine/model'
import { itemName } from '../engine/gearChoices'
import { benchGrades, boardTiers } from '../engine/teamBench'
import type { WarpReport } from './useBoxWarp'
import type { PersonalBox } from '../engine/personalBox'
import { quickBudget, scopes, type GuideGrade } from '../engine/boxGuide'
import { slots, type SubKey } from '../engine/relicTypes'
import { Avatar, SetIcon, StatIcon } from './Symbols'
import { fmt, Modal } from './common'
import { effectText, relicBonuses } from './equipmentLabels'
import { guideSettings } from './boxGuideSettings'
import { type BoxTeamSnapshot } from './BoxTeamDetail'
import { deferred } from './Deferred'
import { type FarmPlan } from './boxFarmJob'
import { attrName, planDemand, wearerAdvice, type Demand, type Need } from './boxRelicDemand'
import { farmNames, useBoxFarm, type FarmGroup, type FarmScope } from './useBoxFarm'
import { matchesMember, normalizeSearch } from './RankingFilters'
import { planTeam, planResult as result, tierNames as tiers } from './boxPlanView'
import './box-farm.css'

const Detail = deferred(() => import('./BoxTeamDetail').then((m) => m.BoxTeamDetail))
const prefKey = 'hsr.box.farm.1'
const kinds = { all: '全部', cavern: '隧洞遗器', planar: '位面饰品' }
function preferences(size: number): { scope: FarmScope; grade: GuideGrade } {
  const fallback = size >= 12 ? 'trio' : size >= 8 ? 'pair' : 'solo'
  try {
    const prev = JSON.parse(localStorage.getItem(prefKey) ?? 'null')
    if (prev && ['trio', 'pair', 'solo'].includes(prev.scope) && benchGrades.includes(prev.grade))
      return prev
  } catch {}
  return { scope: fallback, grade: guideSettings().grade }
}
function SubList({ subs }: { subs: SubKey[] }) {
  return (
    <span className="bx-farm-subs">
      {subs.length
        ? subs.map((key, i) => (
            <span key={key} data-first={i === 0 || undefined}>
              <StatIcon name={key} size={14} />
              {attrName(key)}
            </span>
          ))
        : '按队伍配速取舍'}
    </span>
  )
}
function Sharing({ need }: { need: Need }) {
  const { pieces, minimum, independent, divergent } = need
  if (independent < 2) return null
  return (
    <div className="bx-farm-sharing">
      {pieces
        .filter((p) => p.ids.length > 1)
        .map((p) => (
          <div key={p.ids[0]}>
            <b>
              <ArrowLeftRight size={14} />
              {p.common.length === p.priorities.size ? '可共用' : '可共用 · 部分契合'}
            </b>
            <strong>{p.ids.map((id) => character(id).name).join(' ↔ ')}</strong>
            <span>共同优先 {p.common.map((k) => attrName(k)).join('、')}</span>
          </div>
        ))}
      {pieces.length > minimum && (
        <p>
          <b>建议分开留</b> 仅看主属性需 {minimum} 件。
          {divergent ? '副属性重点难以兼顾' : '角色交替同场，固定共用会冲突'}，建议留 {pieces.length}{' '}
          件。
        </p>
      )}
      {minimum === independent && <p>这些角色需要同时穿戴，每人留 1 件。</p>}
    </div>
  )
}

function Item({ need, groups }: { need: Need; groups?: Map<string, string> }) {
  const { slot, main, label, pieces, peak } = need
  const advice = groups ? wearerAdvice(need) : []
  return (
    <div className="bx-farm-item" data-main={main}>
      <div className="bx-farm-summary">
        <div className="bx-farm-spec">
          {groups ? <span className="bx-farm-label">汇总</span> : <span>{slots[slot]}</span>}
          <b>
            <StatIcon name={main === 'bonus' ? label.replace('属性增伤', '') : main} size={16} />
            {label}
          </b>
          {pieces.length ? (
            (groups || pieces.length > 1) && <small>× {pieces.length}</small>
          ) : (
            <small>可选</small>
          )}
          {need.minimum > peak && <small>含混搭</small>}
        </div>
        <SubList subs={need.subs.slice(0, 3)} />
      </div>
      {groups && (
        <>
          <div className="bx-farm-who">
            {advice.map(({ user, subs, groups: ids, picked }, i) => (
              <div key={i} data-optional={!picked || undefined}>
                <span>
                  <Avatar id={user.id} size={23} />
                  <span>
                    {character(user.id).name}
                    <small>
                      {advice.filter((a) => a.user.id === user.id).length > 1 && user.role + ' · '}
                      {[...groups]
                        .filter(([id]) => ids.has(id))
                        .map(([, label]) => label)
                        .join(' · ')}
                      {user.partner && (picked ? ' · 混搭选用' : ' · 混搭备选')}
                    </small>
                  </span>
                </span>
                <SubList subs={subs} />
              </div>
            ))}
          </div>
          <Sharing need={need} />
        </>
      )}
    </div>
  )
}

function SetEffects({ set }: { set: Demand }) {
  const { pair, four } = relicBonuses(set.id, set.kind)
  return (
    <div className="bx-farm-effects" role="group" aria-label="套装效果">
      {[pair, four].map((effects, i) => {
        if (!effects.length) return null
        const inactive = i === 1 && set.uses.every((u) => u.partner)
        return (
          <p key={i} data-inactive={inactive || undefined}>
            <b>{i ? '4 件' : '2 件'}</b>
            <span>
              {inactive && '混搭不生效 · '}
              {effects.map(effectText).join('，')}
            </span>
          </p>
        )
      })}
    </div>
  )
}

function PairHint({ set }: { set: Demand }) {
  const pairs = [...new Set(set.uses.flatMap((u) => (u.partner ? [itemName(u.partner)] : [])))]
  if (!pairs.length) return null
  return <p className="bx-farm-pairs">与{pairs.join('、')}混搭。每套选两件，备选部位不计入总数。</p>
}

function SetNeeds({ set }: { set: Demand }) {
  return (
    <>
      <SetEffects set={set} />
      <PairHint set={set} />
      <div className="bx-farm-items">
        <div className="bx-farm-cols">
          <span>部位与主属性</span>
          <span>优先副属性</span>
        </div>
        {set.needs
          .filter((n) => n.slot >= 2)
          .map((n) => (
            <Item key={n.slot + n.label} need={n} />
          ))}
      </div>
    </>
  )
}

function partsFor(set: Demand) {
  return [...new Set(set.needs.map((n) => n.slot))].map((slot) => {
    const needs = set.needs.filter((n) => n.slot === slot)
    return { slot, needs, count: needs.reduce((n, item) => n + item.pieces.length, 0) }
  })
}

function SetCard({ set, compact, open }: { set: Demand; compact: boolean; open: () => void }) {
  return (
    <article className="bx-farm-set" data-set={set.id}>
      <button className="bx-farm-title" type="button" aria-haspopup="dialog" onClick={open}>
        <SetIcon id={set.id} size={52} />
        <span className="bx-farm-set-title">
          <strong>{itemName(set.id)}</strong>
          <span className="bx-farm-totals">
            <b>建议留 {set.recommended} 件</b>
            <span>同场最多 {set.peak} 件</span>
            {set.minimum < set.recommended && <span>仅看主属性 {set.minimum} 件</span>}
          </span>
          <span className="bx-farm-breakdown">
            {partsFor(set)
              .filter((p) => p.count)
              .map((p) => (
                <span key={p.slot}>
                  {slots[p.slot]} {p.count}
                </span>
              ))}
          </span>
        </span>
        <span className="bx-farm-count">{set.modes.size} 种玩法</span>
        <ChevronRight size={16} />
      </button>
      <div className="bx-farm-heroes">
        {set.heroes.map((id) => (
          <span key={id}>
            <Avatar id={id} size={24} />
            {character(id).name}
          </span>
        ))}
      </div>
      {!compact && (
        <>
          <SetNeeds set={set} />
          <button className="bx-farm-expand" type="button" aria-haspopup="dialog" onClick={open}>
            {set.kind === 'cavern' ? '查看头部、手部与角色明细' : '查看角色明细'}
            <ChevronRight size={14} />
          </button>
        </>
      )}
    </article>
  )
}

function SetDetail({ set, groups, close }: { set: Demand; groups: FarmGroup[]; close: () => void }) {
  const parts = partsFor(set)
  const [active, select] = useState(parts[0].slot)
  const scroll = useRef<HTMLDivElement>(null)
  const target = useRef<number | null>(null)
  const prefix = useId()
  const labels = new Map(
    groups.map((group) => {
      const mode = group.nodes[0].mode
      const name = { as: '末日', pf: '虚构', king: '仲裁', moc: '混沌' }[mode]
      return [
        group.id,
        mode === 'king' ? group.title : group.nodes.length === 1 ? name + group.title : name,
      ]
    }),
  )

  function jump(slot: number) {
    const pane = scroll.current!
    const section = pane.querySelector<HTMLElement>('[data-slot="' + slot + '"]')!
    target.current = slot
    select(slot)
    pane.scrollTo({ top: section.offsetTop })
  }
  function follow() {
    const pane = scroll.current!
    const bottom = pane.scrollHeight - pane.clientHeight
    if (bottom <= 1) return
    const sections = Array.from(pane.querySelectorAll<HTMLElement>('[data-slot]'))
    // 短章节可能同时落在最后一屏。点击时保留所选章节，手动滚到底时选中最后一节。
    const wanted = sections.find((e) => Number(e.dataset.slot) === target.current)
    if (wanted && Math.abs(Math.min(wanted.offsetTop, bottom) - pane.scrollTop) < 1) return
    target.current = null
    const current =
      pane.scrollTop >= bottom - 1
        ? sections.at(-1)
        : sections.filter((e) => e.offsetTop <= pane.scrollTop + 16).at(-1)
    select(current ? Number(current.dataset.slot) : parts[0].slot)
  }
  return (
    <Modal title={itemName(set.id) + ' · 留件明细'} close={close} className="bx-farm-dialog">
      <div className="bx-farm-overview">
        <SetIcon id={set.id} size={46} />
        <div>
          <b>建议留 {set.recommended} 件</b>
          <p>
            {[...set.modes].map((mode) => farmNames[mode]).join(' · ')} · {set.heroes.length} 名角色
          </p>
        </div>
        <div className="bx-farm-metrics">
          <span>
            同场最多<b>{set.peak} 件</b>
          </span>
          <span>
            按主属性<b>{set.minimum} 件</b>
          </span>
          <span>
            各自配装<b>{set.independent} 件</b>
          </span>
        </div>
      </div>
      <div role="navigation" className="bx-farm-jump" aria-label="按部位跳转">
        {parts.map(({ slot, count }) => (
          <button
            key={slot}
            type="button"
            aria-controls={prefix + slot}
            aria-current={slot === active ? 'location' : undefined}
            onClick={() => jump(slot)}
          >
            {slots[slot]} <span>{count || '可选'}</span>
          </button>
        ))}
      </div>
      <div
        ref={scroll}
        onScroll={follow}
        className="bx-farm-scroll"
        tabIndex={0}
        role="region"
        aria-label="各部位及角色需求"
      >
        {parts.map(({ slot, needs, count }, index) => (
          <section
            id={prefix + slot}
            key={slot}
            data-slot={slot}
            aria-label={slots[slot]}
            data-current={slot === active || undefined}
          >
            {index === 0 && (
              <>
                <SetEffects set={set} />
                <PairHint set={set} />
              </>
            )}
            <div className="bx-farm-items">
              <div className="bx-farm-cols">
                <h3>
                  {slots[slot]} <span>{count ? '留 ' + count + ' 件' : '混搭备选'}</span>
                </h3>
                <span>优先副属性</span>
              </div>
              {needs.map((n) => (
                <Item key={n.label} need={n} groups={labels} />
              ))}
            </div>
          </section>
        ))}
        <p className="bx-farm-note">
          同场角色不能共用。跨组优先共用副属性相近的遗器，具体配速仍需核对。各自配装按角色分别留件，均未扣除已有遗器。
        </p>
      </div>
    </Modal>
  )
}

export function BoxFarm({
  box,
  visible,
  onRunning,
  apply,
}: {
  box: PersonalBox
  visible: boolean
  onRunning: (v: boolean) => void
  apply: (c: Config) => void
}) {
  const size = new Set(Object.keys(box.heroes).map(identity)).size
  const [{ scope, grade }, setPrefs] = useState(() => preferences(size))
  const { groups, records, loading, progress, notice, volatile, fill, stop, refresh } = useBoxFarm(
    box,
    grade,
    scope,
    onRunning,
  )
  const [exclude, skip] = useState<string[]>([])
  const [detail, inspect] = useState<BoxTeamSnapshot>()
  const modes = [...new Set(groups.map((g) => g.nodes[0].mode))]
  const active = useMemo(
    () => groups.filter((g) => !exclude.includes(g.nodes[0].mode)),
    [groups, exclude],
  )
  const missing = active.filter((g) => !records[g.id]?.plan)
  const known = active.length - missing.length
  // 每组都要有能同时上场的方案。只缺一路时也不能把部分需求当成完整清单。
  const ready = !loading && !progress && active.length > 0 && missing.length === 0
  const sets = useMemo(() => {
    if (!ready) return []
    return planDemand(active.map((group) => ({ group, plan: records[group.id].plan! })))
  }, [ready, active, records])
  if (!visible) return null
  const selectedModes = modes.filter((mode) => !exclude.includes(mode))
  const pending = selectedModes.flatMap((mode) => {
    const parts = missing.filter((g) => g.nodes[0].mode === mode)
    if (!parts.length) return []
    const labels = parts.map((g) => g.title).join('、')
    return [farmNames[mode] + (mode === 'king' || scope === 'solo' ? '（' + labels + '）' : '')]
  })
  const available = missing.filter((g) => g.nodes.length * 4 <= size)
  const upper = available.reduce((sum, g) => sum + g.nodes.length * quickBudget(scopes.quick.teams), 0)
  function change(scope: FarmScope, grade: GuideGrade) {
    setPrefs({ scope, grade })
    skip([])
    try {
      localStorage.setItem(prefKey, JSON.stringify({ scope, grade }))
    } catch {}
  }
  function show(group: FarmGroup, p: FarmPlan, i: number) {
    inspect(planTeam(group, p, i, grade))
  }
  return (
    <div className="bx-farm">
      <section className="bx-farm-top">
        <div className="bx-farm-header">
          <h2>
            <Gem size={20} />
            遗器刷取推荐
          </h2>
          <div className="bx-farm-controls">
            <select
              aria-label="刷取推荐挑战范围"
              value={scope}
              onChange={(e) => change(e.target.value as FarmScope, grade)}
              disabled={!!progress}
            >
              <option value="trio">星启三队</option>
              <option value="pair">常规双队</option>
              <option value="solo">各节点单队</option>
            </select>
            <select
              aria-label="刷取推荐遗器档"
              value={grade}
              onChange={(e) => change(scope, e.target.value as GuideGrade)}
              disabled={!!progress}
            >
              {boardTiers.map((i) => (
                <option key={i} value={benchGrades[i]}>
                  {tiers[i]}遗器
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="bx-farm-modes" role="group" aria-label="纳入清单的挑战">
          {modes.map((mode) => {
            const parts = groups.filter((g) => g.nodes[0].mode === mode)
            const g = parts[0],
              plan = records[g.id]?.plan
            const n = parts.filter((p) => records[p.id]?.plan).length
            const include = !exclude.includes(mode)
            const status = plan
              ? parts.length > 1
                ? n + ' / ' + parts.length + ' 组已有成绩'
                : (plan.count === 6 ? '实测' : '初测') + ' · 达标 ' + plan.hits + '/' + plan.count
              : n
                ? n + ' / ' + parts.length + ' 组已有成绩'
                : loading
                  ? '读取中'
                  : records[g.id]?.attempted
                    ? '未凑齐队伍'
                    : '待试算'
            return (
              <button
                type="button"
                key={mode}
                aria-pressed={include}
                disabled={!!progress || (include && exclude.length === modes.length - 1)}
                onClick={() => skip(include ? [...exclude, mode] : exclude.filter((x) => x !== mode))}
              >
                <span>
                  <b>{farmNames[mode]}</b>
                  <i>{include && <Check size={13} />}</i>
                </span>
                <small className="bx-farm-season">{g.nodes[0].season}</small>
                <strong>
                  {plan && scope !== 'solo'
                    ? result(g, plan) + (mode === 'king' ? ' · 三骑士' : '')
                    : scope === 'solo' && n
                      ? n + ' 个节点'
                      : status}
                </strong>
                {((!!plan && scope !== 'solo') || (scope === 'solo' && n > 0)) && (
                  <small>{scope === 'solo' ? '单路成绩 · 可独立换装' : status}</small>
                )}
              </button>
            )
          })}
        </div>
        <div className="bx-farm-run" data-pending={(!loading && missing.length > 0) || undefined}>
          <div>
            <b>
              {loading
                ? '读取本期攻略成绩…'
                : progress
                  ? progress.label + ' · ' + progress.phase
                  : known + ' / ' + active.length + ' 组已有成绩'}
            </b>
            {progress && progress.total > 0 && (
              <span>
                {' '}
                {progress.done} / {progress.total} 场 ·{' '}
                {Math.floor((progress.done * 100) / progress.total)}%
              </span>
            )}
            {progress && (
              <progress
                aria-label="补算进度"
                value={progress.total ? progress.done : undefined}
                max={progress.total || 1}
              />
            )}
            {!loading && missing.length > 0 && (
              <p className="bx-farm-missing">
                还缺 {missing.length} 组 · {pending.join('、')}
              </p>
            )}
            {progress ? (
              <p>站内切页可继续补算，所选挑战全部有成绩后自动显示刷取清单。</p>
            ) : !loading && missing.length > 0 ? (
              <p>
                补齐所选挑战后显示刷取清单。
                {upper > 0 && '已有成绩会复用，最多补算 ' + upper + ' 场。'}
              </p>
            ) : (
              ready && (
                <p>
                  {scope === 'solo'
                    ? '各节点独立选队，不代表可同时上场。'
                    : !exclude.includes('king') && '仲裁分三骑士、王棋、绝境三组。'}
                </p>
              )
            )}
          </div>
          {progress ? (
            <button className="secondary" onClick={stop}>
              <Square size={15} />
              停止补算
            </button>
          ) : !loading && available.length > 0 ? (
            <button className="primary" onClick={() => fill(available)}>
              <Play size={16} />
              补算缺失挑战
            </button>
          ) : (
            !loading && (
              <button className="link bx-farm-refresh" onClick={refresh}>
                重新读取成绩
              </button>
            )
          )}
        </div>
        {size < 4 ? (
          <p className="bx-farm-warning">至少需要 4 名不同角色，请先编辑 BOX。</p>
        ) : (
          missing.length > available.length && (
            <p className="bx-farm-warning">
              部分挑战人数不足，当前有 {size} 名角色。可切换至「各节点单队」分别试算。
            </p>
          )
        )}
        {notice && <p role="status">{notice}</p>}
        {volatile && <p className="bx-farm-warning">本机存储不可用，新成绩可能只在当前页面保留。</p>}
        {ready && (
          <details className="bx-farm-sources">
            <summary>
              <Users size={16} />
              查看队伍与成绩 <ChevronRight size={14} />
            </summary>
            {active.map((g) => {
              const { plan, added } = records[g.id] ?? {}
              return (
                <div key={g.id} className="bx-farm-source">
                  <div>
                    <b>
                      {farmNames[g.nodes[0].mode]} · {g.title}
                    </b>
                    {plan ? (
                      <small>
                        {result(g, plan)} · {plan.count === 6 ? '实测' : '初测'} · 达标 {plan.hits}/
                        {plan.count} · {added ? '新增 ' + added + ' 场' : '本机记录'}
                      </small>
                    ) : (
                      <small>暂无可用成绩</small>
                    )}
                  </div>
                  {plan?.rows.map((r, i) => (
                    <button key={r.key} onClick={() => show(g, plan, i)} aria-haspopup="dialog">
                      <span>
                        {r.config.team.map((m) => (
                          <Avatar key={m.id} id={m.id} size={25} />
                        ))}
                      </span>
                      <span>
                        <b>{r.name}</b>
                        <small>
                          {g.nodes[i].label} · 第 {plan.sample + 1} 场
                        </small>
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </div>
              )
            })}
          </details>
        )}
      </section>
      {ready && <RelicList key={scope + grade} active={active} sets={sets} />}
      {ready && detail && <Detail team={detail} close={() => inspect(undefined)} apply={apply} />}
    </div>
  )
}

// 两个入口共用套装统计、主副属性筛选、同场占用和共用明细。
function RelicList({
  active,
  sets,
  title = '刷取清单',
  caption = '按套装和部位列出建议留件数，点开明细看哪些角色能共用。',
}: {
  active: FarmGroup[]
  sets: Demand[]
  title?: string
  caption?: string
}) {
  const [kind, choose] = useState<keyof typeof kinds>('all')
  const [compact, collapse] = useState(false)
  const [query, search] = useState('')
  const [selectedSet, showSet] = useState<Demand>()
  const term = normalizeSearch(query)
  const shown = sets.filter(
    (s) =>
      (kind === 'all' || kind === s.kind) &&
      (!term ||
        normalizeSearch(itemName(s.id)).includes(term) ||
        s.heroes.some((id) => matchesMember(id, term)) ||
        s.needs.some((n) => normalizeSearch(slots[n.slot] + n.label).includes(term))),
  )
  const people = new Set(shown.flatMap((s) => s.heroes)).size

  const selectedModes = [...new Set(active.map((g) => g.nodes[0].mode))]
  return (
    <>
      {sets.length > 0 ? (
        <section className="bx-farm-results">
          <div className="bx-farm-header">
            <h2>
              {title}{' '}
              <small>
                {selectedModes.length === 1
                  ? farmNames[selectedModes[0]]
                  : selectedModes.length + ' 种玩法'}
                {' · '}
                {shown.length} 套 · {people} 个角色形态
              </small>
            </h2>
            <div className="bx-farm-tools">
              <div className="bx-farm-tabs">
                {(Object.keys(kinds) as (keyof typeof kinds)[]).map((k) => (
                  <button key={k} aria-pressed={k === kind} onClick={() => choose(k)}>
                    {kinds[k]}
                  </button>
                ))}
              </div>
              <label>
                <Search size={15} />
                <input
                  type="search"
                  aria-label="筛选遗器需求"
                  placeholder="套装、角色或主属性"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
            </div>
          </div>
          <div className="bx-farm-caption">
            <p>{caption}</p>
            <label>
              <input type="checkbox" checked={compact} onChange={(e) => collapse(e.target.checked)} />
              只看套装
            </label>
          </div>
          <details className="bx-farm-help">
            <summary>
              <Info size={15} />
              怎么看留件数与主副属性
            </summary>
            <p>
              清单取自各组选中的配装，未达标时也保留当组最佳尝试供参考。按套装、部位与主属性合并，属性球分开算。同场最多指同一组同时穿戴的件数。按主属性留件时，取每种部位和主属性的同场峰值再相加。各自配装按每名角色需要的不同部位和主属性分别计数。
            </p>
            <p>
              × 数量是建议留件数，未标数量时留 1 件。错开出场的角色有共同重点、合计不超过 4
              种优先副属性时可共用。建议按固定角色组合换装，可能比只看主属性多留几件。2+2
              混搭按一组互补部位统计，备选不重复计入。
            </p>
            <p>
              副属性按角色方案排除与主属性相同的词条，再按需要它的角色数和权重列出前三项。点击套装名称或明细按钮可查看每个角色的侧重，不要求一件同时拥有所有词条。清单未扣除你已有的遗器。
            </p>
          </details>
          <div className="bx-farm-grid" data-compact={compact || undefined}>
            {shown.map((set) => (
              <SetCard key={set.id} set={set} compact={compact} open={() => showSet(set)} />
            ))}
          </div>
          {!shown.length && (
            <p className="bx-farm-empty">
              没有符合筛选条件的套装。{' '}
              <button
                className="link"
                onClick={() => {
                  choose('all')
                  search('')
                }}
              >
                清除筛选
              </button>
            </p>
          )}
        </section>
      ) : (
        <div className="bx-farm-empty">所选队伍没有可汇总的遗器配装。</div>
      )}
      {selectedSet && <SetDetail set={selectedSet} groups={active} close={() => showSet(undefined)} />}
    </>
  )
}

export function WarpRelics({ reports, ids }: { reports: WarpReport[]; ids: string[] }) {
  const { sets, groups, absent } = useMemo(() => {
    const selected = new Set(ids)
    const sources = reports.flatMap(({ group, after }) => (after ? [{ group, plan: after }] : []))
    const sets = planDemand(sources, selected)
    const used = new Set(sets.flatMap((s) => s.heroes))
    const represented = new Set(sets.flatMap((s) => s.uses.flatMap((u) => [...u.groups])))
    const groups = sources.map((s) => s.group).filter((g) => represented.has(g.id))
    const absent = ids.filter((id) => !used.has(id)).map((id) => character(id).name)
    return { sets, groups, absent }
  }, [reports, ids])
  return (
    <>
      {sets.length > 0 ? (
        <RelicList
          active={groups}
          sets={sets}
          title="遗器推荐"
          caption="只统计本次选中角色在抽后推荐队伍中的配装。点开套装查看各部位和共用建议。"
        />
      ) : (
        <div className="bx-farm-top">
          <h2>
            <Gem size={20} />
            遗器推荐
          </h2>
          <p>本次选中的角色未进入抽后推荐队伍，暂无可汇总的配装。</p>
        </div>
      )}
      {!!sets.length && !!absent.length && (
        <p className="bx-farm-note">{absent.join('、')} 未进入抽后推荐队伍，未计入清单。</p>
      )}
    </>
  )
}
