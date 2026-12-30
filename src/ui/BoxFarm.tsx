import { useMemo, useState } from 'react'
import { Check, ChevronRight, Gem, Info, Play, Search, Square, Users } from 'lucide-react'
import { character, identity, type Config } from '../engine/model'
import { itemName } from '../engine/gearChoices'
import { benchGrades, boardTiers } from '../engine/teamBench'
import type { PersonalBox } from '../engine/personalBox'
import { quickBudget, scopes, type GuideGrade } from '../engine/boxGuide'
import { slots, type SubKey } from '../engine/relicTypes'
import { getStage } from '../engine/stages'
import { Avatar, SetIcon, StatIcon } from './Symbols'
import { fmt, stat, Modal } from './common'
import { guideSettings } from './boxGuideSettings'
import { type BoxTeamSnapshot } from './BoxTeamDetail'
import { deferred } from './Deferred'
import { type FarmPlan } from './boxFarmJob'
import { attrName, relicDemand, wearerAdvice, type Demand, type Need } from './boxRelicDemand'
import { farmNames, useBoxFarm, type FarmGroup, type FarmScope } from './useBoxFarm'
import { matchesMember, normalizeSearch } from './RankingFilters'
import './box-farm.css'

const Detail = deferred(() => import('./BoxTeamDetail').then((m) => m.BoxTeamDetail))
const tiers = ['低配', '高配', '顶配', '中配']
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
function result(group: FarmGroup, p: FarmPlan) {
  const node = group.nodes[0]
  if (node.mode === 'moc') return p.won ? p.turns + 'T' : '未通关'
  if (node.mode !== 'king') return fmt(p.score) + ' 分'
  if (node.maxScore === 1) return p.won ? stat(p.rows[0].trials[p.sample][2]!) + ' 行动值' : '未通关'
  return p.score + ' 星'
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
function Item({ need, detailed }: { need: Need; detailed: boolean }) {
  const { slot, main, label, peak } = need
  const advice = detailed ? wearerAdvice(need) : []
  return (
    <div className="bx-farm-item" data-main={main}>
      <div className="bx-farm-spec">
        <span>{slots[slot]}</span>
        <b>
          <StatIcon name={main === 'bonus' ? label.replace('属性增伤', '') : main} size={16} />
          {label}
        </b>
        {peak > 1 ? <small>× {peak}</small> : !peak ? <small>可选</small> : null}
      </div>
      <SubList subs={need.subs.slice(0, 3)} />
      {detailed && (
        <div className="bx-farm-who">
          {advice.map(({ user, subs, modes }, i) => (
            <div key={i}>
              <span>
                <Avatar id={user.id} size={23} />
                <span>
                  {character(user.id).name}
                  <small>
                    {advice.filter((a) => a.user.id === user.id).length > 1
                      ? user.role
                      : [...modes]
                          .map((m) => ({ as: '末日', pf: '虚构', king: '仲裁', moc: '混沌' })[m])
                          .join(' · ')}
                    {user.partner && ' · 混搭可选'}
                  </small>
                </span>
              </span>
              <SubList subs={subs} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SetNeeds({ set, detailed = false }: { set: Demand; detailed?: boolean }) {
  const pairs = [...new Set(set.uses.flatMap((u) => (u.partner ? [itemName(u.partner)] : [])))]
  return (
    <>
      {pairs.length > 0 && (
        <p className="bx-farm-pairs">可与{pairs.join('、')}组 2+2，混搭角色任选两个部位。</p>
      )}
      <div className="bx-farm-items">
        <div className="bx-farm-cols">
          <span>部位与主属性</span>
          <span>优先副属性</span>
        </div>
        {set.needs
          .filter((n) => detailed || n.slot >= 2)
          .map((n) => (
            <Item key={n.slot + n.label} need={n} detailed={detailed} />
          ))}
      </div>
    </>
  )
}

function SetCard({ set, compact, open }: { set: Demand; compact: boolean; open: () => void }) {
  return (
    <article className="bx-farm-set" data-set={set.id}>
      <button className="bx-farm-title" type="button" aria-haspopup="dialog" onClick={open}>
        <SetIcon id={set.id} size={52} />
        <span className="bx-farm-set-title">
          <strong>{itemName(set.id)}</strong>
          <span>
            {kinds[set.kind]} · 同场最多 {set.peak} 件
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

function SetDetail({ set, close }: { set: Demand; close: () => void }) {
  return (
    <Modal title={itemName(set.id) + ' · 留件明细'} close={close} className="bx-farm-dialog">
      <div className="bx-farm-scroll" tabIndex={0} role="region" aria-label="各部位及角色需求">
        <div className="bx-farm-overview">
          <SetIcon id={set.id} size={46} />
          <div>
            <b>
              {kinds[set.kind]} · 同场最多 {set.peak} 件
            </b>
            <p>{[...set.modes].map((mode) => farmNames[mode]).join(' · ')}</p>
          </div>
          <span className="bx-farm-count">{set.heroes.length} 名角色</span>
        </div>
        <SetNeeds set={set} detailed />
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
  const [kind, choose] = useState<keyof typeof kinds>('all')
  const [compact, collapse] = useState(false)
  const [query, search] = useState('')
  const [exclude, skip] = useState<string[]>([])
  const [detail, inspect] = useState<BoxTeamSnapshot>()
  const [selectedSet, showSet] = useState<Demand>()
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
    return relicDemand(
      active.flatMap(({ id, nodes }) =>
        records[id].plan!.rows.flatMap((row) =>
          row.config.team.map((member) => ({ member, group: id, mode: nodes[0].mode })),
        ),
      ),
    )
  }, [ready, active, records])
  if (!visible) return null
  const term = normalizeSearch(query)
  const shown = sets.filter(
    (s) =>
      (kind === 'all' || kind === s.kind) &&
      (!term ||
        normalizeSearch(itemName(s.id)).includes(term) ||
        s.heroes.some((id) => matchesMember(id, term)) ||
        s.needs.some((n) => normalizeSearch(slots[n.slot] + n.label).includes(term))),
  )
  const selectedModes = modes.filter((mode) => !exclude.includes(mode))
  const pending = selectedModes.flatMap((mode) => {
    const parts = missing.filter((g) => g.nodes[0].mode === mode)
    if (!parts.length) return []
    const labels = parts.map((g) => g.title).join('、')
    return [farmNames[mode] + (mode === 'king' || scope === 'solo' ? '（' + labels + '）' : '')]
  })
  const available = missing.filter((g) => g.nodes.length * 4 <= size)
  const people = new Set(shown.flatMap((s) => s.heroes)).size
  const upper = available.reduce((sum, g) => sum + g.nodes.length * quickBudget(scopes.quick.teams), 0)
  function change(scope: FarmScope, grade: GuideGrade) {
    setPrefs({ scope, grade })
    skip([])
    choose('all')
    search('')
    try {
      localStorage.setItem(prefKey, JSON.stringify({ scope, grade }))
    } catch {}
  }
  function show(group: FarmGroup, p: FarmPlan, i: number) {
    const row = p.rows[i],
      config = row.config,
      node = group.nodes[i],
      tier = benchGrades.indexOf(grade)
    const [score, turn, av] = row.trials[p.sample]
    inspect({
      config,
      name: row.name,
      node,
      tier,
      grade: tiers[tier],
      direct: false,
      start: 0,
      origin: '我的攻略',
      choice: getStage(node.id)?.choices?.find((c) => c.key === config.encounter?.challengeChoice),
      metric:
        node.mode === 'moc' || node.maxScore === 1
          ? av == null
            ? '未通关'
            : (turn != null && node.mode === 'moc' ? turn + 'T · ' : '') + stat(av) + ' 行动值'
          : fmt(score ?? 0) + (node.mode === 'king' ? ' 星' : ' 分'),
      local: {
        sample: p.sample,
        trials: row.trials.slice(0, p.count),
        damage: row.damage[p.sample],
        joint: p.rows.length > 1,
      },
    })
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
      {sets.length > 0 ? (
        <section className="bx-farm-results">
          <div className="bx-farm-header">
            <h2>
              刷取清单{' '}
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
            <p>按覆盖玩法数、角色数排序。跨玩法可换装，同场按实际件数准备。</p>
            <label>
              <input type="checkbox" checked={compact} onChange={(e) => collapse(e.target.checked)} />
              只看套装
            </label>
          </div>
          <details className="bx-farm-help">
            <summary>
              <Info size={15} />
              怎么看主副属性
            </summary>
            <p>
              清单取自各组选中的配装，未达标时也保留当组最佳尝试供参考。按套装、部位与主属性合并，属性球分开算。×
              数量表示同一组需要同时穿戴的件数，不同主属性的上限不用相加。混搭只计两件，标记「可选」的部位可以互换。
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
      ) : ready ? (
        <div className="bx-farm-empty">所选队伍没有可汇总的遗器配装。</div>
      ) : null}
      {ready && selectedSet && <SetDetail set={selectedSet} close={() => showSet(undefined)} />}
      {ready && detail && <Detail team={detail} close={() => inspect(undefined)} apply={apply} />}
    </div>
  )
}
