import { useState, useMemo, useLayoutEffect, useRef } from 'react'
import {
  ArrowRight,
  AlertTriangle,
  Zap,
  ScanSearch,
  Gem,
  Check,
  ChevronDown,
  ChevronRight,
  Plus,
  Sparkles,
  Square,
  X,
  Search,
  Play,
} from 'lucide-react'
import { character, cones, identity, type Config } from '../engine/model'
import { benchGrades, boardTiers } from '../engine/teamBench'
import { goldSignatures } from '../engine/goldSignatures'
import { boxConeCount, type PersonalBox } from '../engine/personalBox'
import { featuredWarp, virtualBox, warpPool, type WarpPick } from '../engine/boxWarp'
import { isPlight, planAV, pairedResults, type FarmPlan } from '../engine/boxPlan'
import { scopes, type GuideGrade } from '../engine/boxGuide'
import type { WarpDepth } from '../engine/warpSearch'
import { Avatar, ConeIcon } from './Symbols'
import { fmt, stat, Modal } from './common'
import { deferred } from './Deferred'
import { guideSettings, modeSettings, hasModeSettings } from './boxGuideSettings'
import { farmNames, type FarmScope } from './useBoxFarm'
import { warpRule } from './boxWarpCache'
import { activeList, activeSeasons } from './seasonOrder'
import { useBoxWarp, type WarpGrade, type WarpReport } from './useBoxWarp'
import { planResult, planTeam, tierNames } from './boxPlanView'
import type { BoxTeamSnapshot } from './BoxTeamDetail'
import './box-warp.css'

const WarpRelics = deferred(() => import('./BoxFarm').then((m) => m.WarpRelics))
const Detail = deferred(() => import('./BoxTeamDetail').then((m) => m.BoxTeamDetail))
const names = new Map(cones.map((c) => [c.id, c.name]))
const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
function Card({
  id,
  box,
  picks,
  change,
  remove,
  disabled,
}: {
  id: string
  box: PersonalBox
  picks: WarpPick[]
  change: (id: string, pick?: WarpPick) => void
  remove?: () => void
  disabled: boolean
}) {
  const hero = box.heroes[id],
    current = hero?.eidolon ?? -1
  const cone = goldSignatures[id]
  const owned = range(1, 5).filter((n) => boxConeCount(box, cone, n))
  const h = picks.find((p) => p.id === id && p.kind === 'hero')
  const c = picks.find((p) => p.id === cone)
  const light = c?.kind === 'cone' ? c : undefined
  const limit = light?.from ? Math.min(12, boxConeCount(box, cone, light.from)) : 12
  return (
    <article className="warp-card" data-picked={!!h || !!light}>
      <div className="warp-item">
        <button
          className="warp-choice"
          disabled={disabled || current === 6}
          aria-pressed={!!h}
          aria-label={character(id).name}
          onClick={() => change(id, h ? undefined : { kind: 'hero', id, to: current + 1 })}
        >
          <Avatar id={id} size={44} />
          <span>
            <b>{character(id).name}</b>
            <small>{!hero ? '未持有' : current === 6 ? '已满魂' : '持有 ' + current + ' 魂'}</small>
          </span>
          {current !== 6 && <i>{h ? <Check size={16} /> : <Plus size={16} />}</i>}
        </button>
        {remove && (
          <button
            className="warp-remove"
            disabled={disabled}
            aria-label={'移除' + character(id).name}
            onClick={remove}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {h && (
        <label>
          角色目标
          <select
            disabled={disabled}
            aria-label={character(id).name + '目标星魂'}
            value={h.to}
            onChange={(e) => change(id, { ...h, to: +e.target.value })}
          >
            {range(current + 1, 6).map((n) => (
              <option key={n} value={n}>
                {n} 魂 · 新增 {n - current} 份
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="warp-item warp-light">
        <button
          className="warp-choice"
          disabled={disabled}
          aria-pressed={!!light}
          aria-label={names.get(cone)}
          onClick={() =>
            change(cone, light ? undefined : { kind: 'cone', id: cone, from: 0, to: 1, copies: 1 })
          }
        >
          <ConeIcon id={cone} size={44} />
          <span>
            <b>{names.get(cone)}</b>
            <small>
              {owned.length
                ? owned.map((n) => '叠 ' + n + ' × ' + boxConeCount(box, cone, n)).join(' · ')
                : '未持有'}
            </small>
          </span>
          <i>{light ? <Check size={16} /> : <Plus size={16} />}</i>
        </button>
      </div>
      {light && (
        <div className="warp-ranks">
          <select
            aria-label={names.get(cone) + '操作'}
            disabled={disabled}
            value={light.from}
            onChange={(e) =>
              change(cone, { ...light, from: +e.target.value, to: +e.target.value + 1, copies: 1 })
            }
          >
            <option value={0}>新增光锥</option>
            {owned
              .filter((n) => n < 5)
              .map((n) => (
                <option value={n} key={n}>
                  叠 {n} 升至
                </option>
              ))}
          </select>
          <select
            aria-label={names.get(cone) + '目标叠影'}
            disabled={disabled}
            value={light.to}
            onChange={(e) => change(cone, { ...light, to: +e.target.value })}
          >
            {range(light.from + 1, 5).map((n) => (
              <option key={n} value={n}>
                叠 {n}
              </option>
            ))}
          </select>
          <select
            aria-label={names.get(cone) + '份数'}
            disabled={disabled}
            value={light.copies}
            onChange={(e) => change(cone, { ...light, copies: +e.target.value })}
          >
            {range(1, limit).map((n) => (
              <option key={n} value={n}>
                {n} 份
              </option>
            ))}
          </select>
        </div>
      )}
    </article>
  )
}
function delta({ before: a, after: b, group }: WarpReport) {
  const t = group.nodes[0]
  if (!a || !b)
    return { text: !a && b ? '新凑齐' : a ? '抽后未凑齐' : '未凑齐', sign: !a && b ? 1 : a ? -1 : 0 }
  let d = b.score - a.score,
    unit = t.mode === 'king' ? ' 星' : ' 分'
  if (t.mode === 'moc' || t.maxScore === 1) {
    if (a.won !== b.won) return { text: b.won ? '新增通关' : '未通关', sign: b.won ? 1 : -1 }
    if (!a.won) return { text: '均未通关', sign: 0 }
    if (t.mode === 'moc' && a.turns !== b.turns)
      return {
        text: (a.turns > b.turns ? '少用 ' : '多用 ') + Math.abs(a.turns - b.turns) + ' 轮',
        sign: a.turns - b.turns,
      }
    d = 0
  }
  if (t.mode === 'moc' || t.maxScore === 1 || ((t.mode === 'pf' || t.mode === 'king') && !d)) {
    const x = planAV(a),
      y = planAV(b)
    d = x == null || y == null ? 0 : +(x - y).toFixed(1)
    if (d) return { text: (d > 0 ? '快 ' : '慢 ') + stat(Math.abs(d)) + ' 行动值', sign: d }
  }
  if (!d && a.hits !== b.hits)
    return {
      text: '达标 ' + (b.hits > a.hits ? '+' : '') + (b.hits - a.hits) + ' 场',
      sign: b.hits - a.hits,
    }
  return { text: d ? (d > 0 ? '+' : '') + fmt(d) + unit : '持平', sign: d }
}
function Result({
  report,
  grade,
  picks,
  inspect,
}: {
  report: WarpReport
  grade: GuideGrade
  picks: WarpPick[]
  inspect: (s: BoxTeamSnapshot) => void
}) {
  const { group, before, after } = report
  const change = report.afterOnly
    ? { text: after ? (after.won ? '已通关' : '未通关') : '未凑齐', sign: 0 }
    : delta(report)
  const pairs = before && after ? pairedResults(group.nodes, before, after) : undefined
  const used = after?.rows
    .flatMap((r) => r.config.team)
    .flatMap((m) => {
      const hero = picks.some((p) => p.kind === 'hero' && p.id === m.id)
      const cone = picks.some((p) => p.kind === 'cone' && p.id === m.cone && p.to === m.rank)
      if (!hero && !cone) return []
      const name = character(m.id).name + (hero ? ' ' + m.eidolon + ' 魂' : '')
      return [name + (cone ? ' · ' + names.get(m.cone) + ' 叠 ' + m.rank : '')]
    })
  const total = (p?: FarmPlan) =>
    p ? (
      <span>
        <b>{planResult(group, p)}</b>
        <small>
          {isPlight(group.nodes[0]) ? '通关 ' + p.wins : '达标 ' + p.hits}/{p.count}
        </small>
      </span>
    ) : (
      <small>未凑齐</small>
    )
  return (
    <details className="warp-result">
      <summary>
        <span>
          <b>{farmNames[group.nodes[0].mode]}</b>
          <small>
            {group.nodes[0].season} · {group.title} · {tierNames[benchGrades.indexOf(grade)]}
            {report.afterOnly ? ' · 仅抽后' : ''}
            {report.baselineDepth ? ' · 抽前沿用' + scopes[report.baselineDepth].name : ''}
            {report.recovered ? ' · 缓存整理' : ''}
          </small>
        </span>
        <span className="warp-pair">
          {report.afterOnly ? <small>未试算</small> : total(before)}
          <ArrowRight size={16} />
          {total(after)}
        </span>
        <span className="warp-diff" data-sign={Math.sign(change.sign)}>
          {change.text}
        </span>
        <ChevronDown size={16} />
      </summary>
      <div className="warp-details">
        <p>
          {report.afterOnly
            ? '仅试算抽后 BOX，未比较抽前成绩。'
            : report.baselineDepth
              ? '抽前沿用「我的攻略」' + scopes[report.baselineDepth].name + '，抽后快速试算'
              : report.depth === 'quick'
                ? '抽前与抽后分别快速试算'
                : report.fromGuide
                  ? '已纳入「我的攻略」同档整套成绩'
                  : '「我的攻略」暂无同档整套，已用原库存广搜'}
          {before && after
            ? ' · 抽前第 ' + (before.sample + 1) + ' 场 · 抽后第 ' + (after.sample + 1) + ' 场'
            : ''}
        </p>
        {before && report.fixed && (
          <p>
            <b>原阵容升魂</b> · {planResult(group, before)} → {planResult(group, report.fixed)} ·{' '}
            {delta({ ...report, after: report.fixed }).text}
          </p>
        )}
        {pairs && (
          <p>
            <b>整套同号对照</b> · 提升 {pairs.better} 场 · 持平 {pairs.same} 场 · 下降 {pairs.worse} 场
          </p>
        )}
        <p>
          {after
            ? used?.length
              ? '抽后阵容中符合目标的配置 · ' + used.join('，')
              : '这套推荐未用到所选角色或目标叠影。'
            : '可尝试减小分队范围，或补全 BOX。'}
        </p>
        <div className="warp-plans">
          {[before, after].map((plan, k) =>
            report.afterOnly && !k ? null : (
              <section className="warp-node" key={k}>
                <h4>
                  {k ? '抽取后' : '抽取前'} · {plan ? planResult(group, plan) : '未凑齐'}
                </h4>
                {plan &&
                  group.nodes.map((node, i) => {
                    const team = planTeam(group, plan, i, grade)
                    return (
                      <button key={node.id} onClick={() => inspect({ ...team, virtual: !!k })}>
                        <span className="warp-faces">
                          {team.config.team.map((m) => (
                            <Avatar key={m.id} id={m.id} size={28} />
                          ))}
                        </span>
                        <span>
                          <b>
                            {node.label} · {team.name}
                          </b>
                          <small>{team.metric}</small>
                        </span>
                        <ChevronRight size={15} />
                      </button>
                    )
                  })}
              </section>
            ),
          )}
        </div>
        <small>
          点击队伍查看配装与战斗回放 · 复用攻略 {fmt(report.stats.guide)} 场 · 复用抽卡试算{' '}
          {fmt(report.stats.cached)} 场 · 抽前新增 {fmt(report.stats.baseline)} 场 · 抽后新增{' '}
          {fmt(report.stats.changed)} 场
        </small>
      </div>
    </details>
  )
}
const depthNames = { quick: '快速模式', wide: '严格模式' } as const
const lastWarp = 'hsr.personal.warp.last'
type SavedWarp = {
  depth?: WarpDepth
  scope: FarmScope
  mode: string
  grade: WarpGrade
  picks: WarpPick[]
  extra: string[]
  includePlight?: boolean
  plightAfterOnly?: boolean
  reports: WarpReport[]
  stamp: string
}
function restore(box: PersonalBox, stamp: string): SavedWarp | undefined {
  try {
    const s = JSON.parse(localStorage.getItem(lastWarp) ?? 'null') as SavedWarp | null
    if (
      !s ||
      s.stamp !== stamp ||
      (s.depth != null && s.depth !== 'quick' && s.depth !== 'wide') ||
      (s.grade !== 'guide' && !benchGrades.includes(s.grade)) ||
      !['pair', 'solo', 'trio'].includes(s.scope) ||
      (s.mode !== 'all' && s.mode !== 'plight' && !activeList().some((t) => t.mode === s.mode)) ||
      !Array.isArray(s.picks) ||
      !Array.isArray(s.extra) ||
      !s.extra.every((id) => warpPool.some((h) => h.id === id)) ||
      !Array.isArray(s.reports) ||
      !s.reports.every((r) => benchGrades.includes(r.grade) && r.group?.nodes?.length)
    )
      return
    virtualBox(box, s.picks)
    s.reports = s.reports.filter((r) => (r.depth ?? 'wide') === (s.depth ?? 'wide'))
    // 升级前的报告可能自动包含绝境。保留其余分组与原有试算缓存。
    if (s.mode !== 'plight' && s.includePlight !== true)
      s.reports = s.reports.filter((r) => !isPlight(r.group.nodes[0]))
    return s
  } catch {
    return
  }
}
export function BoxWarp({
  box,
  visible,
  onRunning,
  apply,
}: {
  box: PersonalBox
  visible: boolean
  onRunning: (running: boolean) => void
  apply: (c: Config) => void
}) {
  const stamp = JSON.stringify([warpRule, box, activeList().map((t) => t.id)])
  const [saved] = useState(() => restore(box, stamp))
  const [depth, setDepth] = useState<WarpDepth>(saved?.depth ?? 'wide')
  const [includePlight, include] = useState(saved?.includePlight === true)
  const [plightAfterOnly, onlyAfter] = useState(saved?.plightAfterOnly === true)
  const [picks, setPicks] = useState<WarpPick[]>(saved?.picks ?? [])
  const [extra, setExtra] = useState<string[]>(saved?.extra ?? [])
  const [search, find] = useState('')
  const [more, open] = useState(false)
  const [mode, choose] = useState(saved?.mode ?? 'all')
  const [grade, setGrade] = useState<WarpGrade>(saved?.grade ?? 'guide')
  const [scope, setScope] = useState<FarmScope>(() => {
    if (saved) return saved.scope
    const n = new Set(Object.keys(box.heroes).map(identity)).size
    return n < 8 ? 'solo' : n < 12 || guideSettings().scope === 'pair' ? 'pair' : 'trio'
  })
  const [detail, inspect] = useState<BoxTeamSnapshot>()
  const { reports, status, notice, start, stop, clear, canRecover, recover } = useBoxWarp(
    box,
    onRunning,
    saved?.reports ?? [],
    { picks, grade, scope, mode, depth, includePlight, plightAfterOnly },
  )
  // 等严格模式的分组和缓存键生效后再开算。普通切换与恢复报告只读缓存。
  const rerunRequested = useRef(false)
  const runArea = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (depth !== 'wide' || !rerunRequested.current) return
    rerunRequested.current = false
    void start()
    runArea.current?.scrollIntoView({ block: 'nearest' })
  }, [depth, start])
  const [storageError, storageFailed] = useState(false)
  useLayoutEffect(() => {
    try {
      localStorage.setItem(
        lastWarp,
        JSON.stringify({
          stamp,
          depth,
          grade,
          mode,
          scope,
          picks,
          extra,
          reports,
          includePlight,
          plightAfterOnly,
        } satisfies SavedWarp),
      )
      storageFailed(false)
    } catch {
      storageFailed(true)
    }
  }, [stamp, grade, mode, depth, scope, picks, extra, reports, includePlight, plightAfterOnly])
  const pool = featuredWarp()
  const chosen = warpPool
    .filter((h) => picks.some((p) => p.id === h.id || p.id === goldSignatures[h.id]))
    .map((h) => h.id)
  const ids = [...new Set([...(pool?.ids ?? []), ...extra, ...chosen])]
  const available = warpPool.filter(
    (h) => !ids.includes(h.id) && (h.name + names.get(goldSignatures[h.id])).includes(search.trim()),
  )
  const running = !!status
  const mixed = reports.filter((r) => r.baselineDepth)
  const strictRetry = depth === 'quick' && (
    <button
      type="button"
      className="primary warp-strict-retry"
      disabled={running}
      onClick={() => {
        rerunRequested.current = true
        setDepth('wide')
      }}
    >
      <ScanSearch size={16} />
      严格模式重算
    </button>
  )
  const onlyPlight = mode === 'plight' && plightAfterOnly
  const relics = useRef<HTMLElement>(null)
  const heroIds = useMemo(() => picks.filter((p) => p.kind === 'hero').map((p) => p.id), [picks])
  const recommend = !!heroIds.length && !!reports.length && !running
  const amount = useMemo(() => virtualBox(box, picks).copies, [box, picks])
  const reused = reports.reduce((n, r) => n + r.stats.guide + r.stats.cached, 0)
  const added = reports.reduce((n, r) => n + r.stats.changed, 0)
  const synced = reports.reduce((n, r) => n + (r.synced ?? 0), 0)
  const base = reports.reduce((n, r) => n + r.stats.baseline, 0)
  const unchecked = useRef(new Map<string, WarpPick>())
  function change(id: string, pick?: WarpPick) {
    clear()
    const previous = picks.find((p) => p.id === id)
    if (previous && !pick) unchecked.current.set(id, previous)
    const next = pick && !previous ? (unchecked.current.get(id) ?? pick) : pick
    setPicks((prev) => [...prev.filter((p) => p.id !== id), ...(next ? [next] : [])])
  }
  if (!visible) return null
  return (
    <>
      <div className="warp">
        <section className="warp-panel">
          <div className="warp-head">
            <div>
              <h2>
                <Sparkles size={20} />
                虚空抽卡
              </h2>
              <p>计算抽卡的收益</p>
            </div>
            <div className="warp-filters">
              <select
                disabled={running}
                aria-label="比较玩法"
                value={mode}
                onChange={(e) => {
                  clear()
                  const selected = e.target.value
                  if (selected !== 'all' && selected !== 'plight') {
                    const linked = modeSettings(
                      selected as ReturnType<typeof guideSettings>['mode'],
                      guideSettings().grade,
                    )
                    if (
                      hasModeSettings(linked.mode) &&
                      (linked.scope === 'pair' || linked.scope === 'trio')
                    )
                      setScope(linked.scope)
                  }
                  if (selected !== 'plight' && !includePlight) onlyAfter(false)
                  choose(selected)
                }}
              >
                <option value="all">四大挑战</option>
                {activeSeasons().map(({ mode: m }) => (
                  <option key={m} value={m}>
                    {farmNames[m]}
                  </option>
                ))}
                {activeList().some(isPlight) && <option value="plight">仅绝境</option>}
              </select>
              <select
                disabled={running || mode === 'plight'}
                aria-label="比较范围"
                value={mode === 'plight' ? 'solo' : scope}
                onChange={(e) => {
                  clear()
                  setScope(e.target.value as FarmScope)
                }}
              >
                <option value="trio">星启三队</option>
                <option value="pair">常规双队</option>
                <option value="solo">单路比较</option>
              </select>
              <select
                disabled={running}
                aria-label="比较遗器档位"
                value={grade}
                onChange={(e) => {
                  clear()
                  setGrade(e.target.value as WarpGrade)
                }}
              >
                <option value="guide">跟随我的攻略</option>
                {boardTiers.map((i) => (
                  <option key={i} value={benchGrades[i]}>
                    {tierNames[i]}遗器
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="warp-depth">
            <div className="warp-depth-options" role="group" aria-label="试算模式">
              {(['quick', 'wide'] as const).map((d) => (
                <button
                  type="button"
                  key={d}
                  disabled={running}
                  aria-pressed={d === depth}
                  onClick={() => {
                    if (d !== depth) {
                      clear()
                      setDepth(d)
                    }
                  }}
                >
                  {d === 'quick' ? <Zap size={16} /> : <ScanSearch size={16} />}
                  {depthNames[d]}
                </button>
              ))}
            </div>
            <small>
              {depth === 'quick'
                ? '快速试算 · 每路最多初测 ' +
                  scopes.quick.teams +
                  ' 队，入围 ' +
                  scopes.quick.finalists +
                  ' 队补至 ' +
                  scopes.full.samples +
                  ' 场。' +
                  (onlyPlight ? '' : '抽前优先沿用已完成的智能广搜。')
                : '智能广搜 · 逐队预跑，筛选光锥与关卡增益，多队再复核跨路装备。'}
            </small>
          </div>
          <div className="warp-pool">
            <b>{pool ? '本期跃迁 · ' + pool.label : '自选角色与光锥'}</b>
            <button
              className="link"
              disabled={running}
              onClick={() => {
                find('')
                open(true)
              }}
            >
              <Plus size={15} />
              添加其他角色或光锥
            </button>
          </div>
          <div className="warp-grid">
            {ids.map((id) => (
              <Card
                key={id}
                {...{ id, box, picks, change, disabled: running }}
                remove={
                  extra.includes(id)
                    ? () => {
                        setExtra(extra.filter((k) => k !== id))
                        setPicks(picks.filter((p) => p.id !== id && p.id !== goldSignatures[id]))
                        clear()
                      }
                    : undefined
                }
              />
            ))}
          </div>
          {pool && (
            <small>
              国服 · {pool.label} 至 {pool.until}　角色和光锥可分开选，也可以一次比较多个目标。
            </small>
          )}
          <div className="warp-foot" ref={runArea}>
            <div>
              <b>
                {picks.length
                  ? '已选 ' + picks.length + ' 项 · 新增 ' + amount + ' 份'
                  : '选择想抽的角色或光锥'}
              </b>
              <small>
                {plightAfterOnly &&
                (mode === 'plight' || (includePlight && (mode === 'all' || mode === 'king')))
                  ? '绝境仅试算抽后阵容。'
                  : '按整套最佳成绩比较抽卡收益。'}
                匹配当前 BOX 的成绩自动同步至「我的攻略」，同方案再次勾选可恢复报告。
              </small>
            </div>
            <div className="warp-actions">
              {!!picks.length && !running && (
                <button
                  className="link"
                  onClick={() => {
                    setPicks([])
                    clear()
                  }}
                >
                  清空
                </button>
              )}
              {activeList().some(isPlight) && ['all', 'king', 'plight'].includes(mode) && (
                <div className="bx-plight">
                  {mode !== 'plight' && (
                    <label>
                      <input
                        type="checkbox"
                        checked={includePlight}
                        disabled={running}
                        onChange={(e) => {
                          include(e.target.checked)
                          if (!e.target.checked) onlyAfter(false)
                        }}
                      />
                      含绝境
                    </label>
                  )}
                  {(mode === 'plight' || includePlight) && (
                    <label>
                      <input
                        type="checkbox"
                        checked={plightAfterOnly}
                        disabled={running}
                        onChange={(e) => onlyAfter(e.target.checked)}
                      />
                      仅算抽后 BOX
                    </label>
                  )}
                </div>
              )}
              {running ? (
                <button className="secondary" onClick={stop}>
                  <Square size={15} />
                  停止计算
                </button>
              ) : (
                <button className="primary" disabled={!picks.length} onClick={start}>
                  <Play size={16} />
                  {reports.length ? '重新比较' : '计算收益'}
                </button>
              )}
            </div>
          </div>
          {status && (
            <div className="warp-progress" role="status">
              <div>
                <b>{status.group}</b>
                {status.total > 0 && (
                  <span>
                    第 {status.index} / {status.total} 组
                  </span>
                )}
              </div>
              {status.step && (
                <>
                  <small>
                    {status.step.phase} · {fmt(status.step.done)} / {fmt(status.step.total)} · 已复用{' '}
                    {fmt(status.step.guide + status.step.cached)} 场
                  </small>
                  <progress value={status.step.done} max={status.step.total || 1} />
                </>
              )}
            </div>
          )}
          {canRecover && !running && picks.length > 0 && (
            <p className="warp-recover">
              <button type="button" className="link" onClick={recover}>
                从已有样本恢复
              </button>
              只整理本机成绩，不补跑战斗。
            </p>
          )}
          {notice && <p role="status">{notice}</p>}
          {storageError && <p role="status">本机存储不可用，关闭页面后无法恢复这份报告。</p>}
        </section>
        {!!reports.length && (
          <section className="warp-panel">
            <div className="warp-report-head">
              <h3>
                {onlyPlight ? '绝境 · 抽后试算' : '抽取前后对比'} · {depthNames[depth]}
              </h3>
              {recommend && (
                <button
                  className="link"
                  onClick={() => relics.current?.scrollIntoView({ block: 'start' })}
                >
                  <Gem size={15} />
                  遗器推荐
                  <ChevronDown size={15} />
                </button>
              )}
            </div>
            <p>
              复用 {fmt(reused)} 场 · 抽前新增 {fmt(base)} 场 · 抽后新增 {fmt(added)} 场
            </p>
            {mixed.length ? (
              <div className="warp-depth-warning">
                <AlertTriangle size={17} />
                <span>
                  <b>
                    {mixed.length === reports.length ? '本次' : mixed.length + ' 组'}
                    抽前沿用「我的攻略」的
                    {[...new Set(mixed.map((r) => scopes[r.baselineDepth!].name))].join('或')}结果。
                  </b>
                  抽后仅做快速试算，可能遗漏更优阵容或配装。严格模式会对当前所选关卡重新广搜。
                </span>
                {strictRetry}
              </div>
            ) : (
              depth === 'quick' && (
                <div className="warp-depth-next">
                  <span>快速试算只检查部分候选。严格模式会扩大搜索范围，复用已算过的战斗。</span>
                  {strictRetry}
                </div>
              )
            )}
            {reports.some((r) => r.recovered) && (
              <p>「缓存整理」仅使用已有样本，可能与当时的候选范围不同。</p>
            )}
            {synced > 0 && (
              <p>本次已同步 {fmt(synced)} 场至「我的攻略」。虚拟配装需与实际库存匹配后才会计入。</p>
            )}
            <div className="warp-headings">
              <span>本期挑战</span>
              <span>抽取前</span>
              <span>抽取后</span>
              <span>变化</span>
            </div>
            {reports.map((report) => (
              <Result key={report.group.id} grade={report.grade} {...{ report, picks, inspect }} />
            ))}
            <small>
              {mode === 'plight' && plightAfterOnly
                ? '仅用抽后库存' + scopes[depth].name + '。未通关表示本次未找到通关方案。'
                : '虚构同分或仲裁同星且全部清场时，比较同一场各路行动值之和，越少越快。'}
            </small>
          </section>
        )}
        {detail && <Detail team={detail} close={() => inspect(undefined)} apply={apply} />}
        {more && (
          <Modal title="添加其他角色或光锥" close={() => open(false)} className="warp-more">
            <label>
              <Search size={16} />
              <input
                autoFocus
                placeholder="搜索角色或专属光锥"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            </label>
            <div>
              {available.map((h) => {
                const cone = goldSignatures[h.id]
                return (
                  <button
                    key={h.id}
                    onClick={() => {
                      setExtra([...extra, h.id])
                      open(false)
                    }}
                  >
                    <Avatar id={h.id} size={32} />
                    <span>{h.name}</span>
                    <ConeIcon id={cone} size={30} />
                    <span>{names.get(cone)}</span>
                    <Plus size={15} />
                  </button>
                )
              })}
              {!available.length && <p>没有可添加的匹配项</p>}
            </div>
          </Modal>
        )}
      </div>
      {recommend && (
        <section ref={relics} className="bx-farm warp-relics" aria-label="所选角色遗器推荐">
          <WarpRelics reports={reports} ids={heroIds} />
        </section>
      )}
    </>
  )
}
