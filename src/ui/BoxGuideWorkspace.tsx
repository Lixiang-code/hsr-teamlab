import { useEffect, useState, useMemo } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Shirt,
  CheckCheck,
  Cpu,
  Info,
  Play,
  Search,
  Square,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react'
import {
  bestRecord,
  cleared,
  compareLocal,
  compareSources,
  guideBuilds,
  scopes,
  type Depth,
  type GuideGrade,
  type TestRow,
  type Source,
} from '../engine/boxGuide'
import { character, identity, type Config } from '../engine/model'
import type { PersonalBox } from '../engine/personalBox'
import { type SeasonTrial, type StageRecord } from '../engine/seasonRanking'
import { seasonChoices, type SeasonTarget } from '../engine/seasonTargets'
import { getStage, modeNames } from '../engine/stages'
import { benchGrades, boardTiers } from '../engine/teamBench'
import { Avatar } from './Symbols'
import { Modal, fmt, stat } from './common'
import type { BoxTeamSnapshot } from './BoxTeamDetail'
import { deferred } from './Deferred'
import { memberCode } from './investment'
import { activeSeasons, activeList } from './seasonOrder'
import { useBoxGuide } from './useBoxGuide'
import { guideSettings, saveGuideSettings } from './boxGuideSettings'
import './box-guide-workspace.css'

type Props = {
  box: PersonalBox
  active: boolean
  hero?: string
  closeHero: () => void
  onRunning: (running: boolean) => void
  apply: (config: Config) => void
}
const tiers = ['低配', '高配', '顶配', '中配']
const labels = { ...modeNames, king: '异相仲裁' }
const BoxTeamDetail = deferred(() => import('./BoxTeamDetail').then((m) => m.BoxTeamDetail))
type Inspect = (team: BoxTeamSnapshot) => void
const scopeNotes: Record<Depth, { brief: string; detail: string }> = {
  quick: {
    brief: '每路 8 队 · 各 2 场',
    detail: '每路最多 8 队，用首选光锥和增益。多路优先安排无冲突组合，再试不同主力。',
  },
  deep: {
    brief: '每路 24 队 · 按需补测',
    detail: '每路最多 24 队，每队最多 3 套光锥。用首选增益各试 1 场，再择优补到 2 场或 6 场。',
  },
  wide: {
    brief: '全部队伍 · 按需补测',
    detail: '与全量硬算使用同一候选池。先试各队首选，再按需换光锥、换增益，重点方案补到 6 场。',
  },
  full: {
    brief: '全部方案 · 各 6 场',
    detail: '所有能组出的预设与本期发现队，每队最多 6 套光锥，遍历各正式增益。耗时较长。',
  },
}
const verified = (row: TestRow) => row.trials.length >= scopes.full.samples
function points(t: SeasonTarget, record: StageRecord | SeasonTrial) {
  const [score, turns, av] = Array.isArray(record)
    ? record
    : [record.score, record.bestTurn, record.bestAV]
  if (t.mode === 'pf' || t.mode === 'as') return fmt(score ?? 0) + ' 分'
  if (t.mode === 'king' && t.maxScore === 3) return (score ?? 0) + ' 星'
  if (av === null) return '未通关'
  return (t.mode === 'moc' ? turns + 'T · ' : '') + stat(av) + ' 行动值'
}
function match(ids: string[], q: string) {
  const text = ids
    .map((id) => character(id).name)
    .join(' ')
    .toLowerCase()
    .replaceAll('·', '')
  return q
    .toLowerCase()
    .replaceAll('·', '')
    .trim()
    .split(/\s+/)
    .every((k) => text.includes(k))
}
function TeamCard({
  config,
  name,
  node,
  row,
  source,
  hero,
  joint,
  grade,
  inspect,
  test,
  apply,
}: {
  config: Config
  name: string
  node: SeasonTarget
  row?: TestRow
  source?: Source
  hero?: string
  joint?: { sample: number; count: number }
  grade: GuideGrade
  inspect: Inspect
  test?: () => void
  apply: Props['apply']
}) {
  const ref = source?.reference
  const best = row && !joint ? bestRecord(row, node) : undefined
  const sample = joint?.sample ?? best?.sample
  const record = row && sample != null ? row.trials[sample] : ref
  const metric = record ? points(node, record) : '待试算'
  const origin = ref ? tiers[ref.tier] + '榜参考' : '本地预设'
  const choice = getStage(node.id)?.choices?.find((c) => c.key === config.encounter?.challengeChoice)
  function show(direct: boolean) {
    const tier = benchGrades.indexOf(grade)
    inspect({
      config,
      name,
      node,
      choice,
      tier,
      grade: tiers[tier],
      metric,
      origin,
      direct,
      start: Math.max(
        0,
        config.team.findIndex((m) => m.id === hero),
      ),
      local:
        row && sample != null
          ? {
              sample,
              trials: row.trials.slice(0, joint?.count),
              damage: row.damage[sample],
              joint: !!joint,
            }
          : undefined,
    })
  }
  return (
    <article className="bpg-team" data-source={row ? 'local' : ref ? 'rank' : 'preset'}>
      <div className="bpg-row">
        <div className="bpg-faces">
          {config.team.map((m) => (
            <span key={m.id} title={character(m.id).name} data-picked={hero === m.id || undefined}>
              <Avatar id={m.id} size={36} />
              <b>{memberCode(m)}</b>
            </span>
          ))}
        </div>
        <button
          type="button"
          className="bpg-info"
          aria-haspopup="dialog"
          aria-label={'查看' + name + '的队伍详情'}
          onClick={() => show(false)}
        >
          <strong>
            {name}
            <ChevronRight size={14} />
          </strong>
          <small>
            {node.label}
            {choice ? ' · ' + choice.name : ''}
          </small>
        </button>
        <div className="bpg-score">
          <strong>{metric}</strong>
          <small>
            {joint
              ? '整套同场'
              : row
                ? (verified(row) ? '实测' : '初测') +
                  ' · 通关 ' +
                  cleared(row) +
                  '/' +
                  row.trials.length
                : origin}
          </small>
        </div>
        <div className="bpg-ops">
          <button type="button" aria-haspopup="dialog" onClick={() => show(true)}>
            <Shirt size={14} />
            配装
          </button>
          {source && (
            <button disabled={!test} onClick={test} title="用我的配装试算这支队伍 6 场">
              试 6 场
            </button>
          )}
          {row && !joint && !verified(row) && (
            <button disabled={!test} onClick={test} title="沿用这套配装和增益，只补剩余场次">
              补满 6 场
            </button>
          )}
          <button aria-label="载入队伍" className="bpg-load" onClick={() => apply(config)}>
            载入<span>队伍</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </article>
  )
}
function visibleRows(
  results: Map<string, TestRow>,
  nodes: SeasonTarget[],
  lists: Source[][],
  hero?: string,
) {
  const byId = new Map(nodes.map((t) => [t.id, t]))
  const key = (ids: string[]) => ids.slice().sort().join('/')
  const used = new Set<string>()
  const best = new Map<string, TestRow>()
  for (const r of results.values()) {
    if (r.trials.length < scopes.quick.samples) continue
    const target = byId.get(r.stage)
    if (!target || (hero && !r.config.team.some((m) => m.id === hero))) continue
    const k = key(r.config.team.map((m) => m.id))
    const old = best.get(k)
    if (!old || (verified(r) !== verified(old) ? verified(r) : compareLocal(target, r, old) < 0))
      best.set(k, r)
    used.add(k)
  }
  const local = [...best.values()].sort((a, b) => compareLocal(byId.get(a.stage)!, a, b))
  const fitted = lists
    .flat()
    .filter((s) => byId.has(s.target.id) && (!hero || s.line.team.includes(hero)))
    .sort(compareSources)
    .filter((s) => {
      const k = key(s.line.team)
      if (used.has(k)) return false
      used.add(k)
      return true
    })
  return { local, fitted }
}

function GuideRows({
  guide,
  nodes,
  hero,
  apply,
  inspect,
}: {
  inspect: Inspect
  guide: ReturnType<typeof useBoxGuide>
  nodes: SeasonTarget[]
  hero?: string
  apply: Props['apply']
}) {
  const { ready, results } = guide
  const [tab, select] = useState(''),
    [query, search] = useState(''),
    [take, more] = useState(8)
  const target = nodes.find((t) => t.id === tab) ?? (hero ? undefined : nodes[0])
  const { local, fitted } = useMemo(
    () => visibleRows(results, target ? [target] : nodes, ready?.lists ?? [], hero),
    [results, nodes, target, ready, hero],
  )
  const preview = useMemo(() => new Map<Source, Config>(), [ready])
  if (!ready) return null
  const owned = local.filter(
    (r) =>
      !query ||
      match(
        r.config.team.map((m) => m.id),
        query,
      ) ||
      r.name.includes(query),
  )
  const candidates = fitted.filter(
    (s) => !query || s.line.name.includes(query) || match(s.line.team, query),
  )
  const limit = take - owned.length
  const total = owned.length + candidates.length
  const config = (s: Source) => {
    if (!preview.has(s)) preview.set(s, guideBuilds(s, ready.box, ready.grade, ready.scores, 1)[0])
    return preview.get(s)
  }
  return (
    <div className="bpg-results">
      <div className="bpg-head">
        <div className="bpg-tabs">
          {hero && nodes.length > 1 && (
            <button
              aria-pressed={!target}
              onClick={() => {
                select('')
                more(8)
              }}
            >
              最佳分路
            </button>
          )}
          {nodes.map((t) => (
            <button
              key={t.id}
              aria-pressed={target === t}
              onClick={() => {
                select(t.id)
                more(8)
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        {!hero && (
          <div className="bpg-search">
            <Search size={16} />
            <input
              type="search"
              placeholder="队名或角色，空格分隔"
              aria-label="搜索我的阵容"
              value={query}
              onChange={(e) => {
                search(e.target.value)
                more(8)
              }}
            />
          </div>
        )}
      </div>
      {total === 0 ? (
        <p className="bpg-note">
          {query
            ? '没有符合搜索条件的队伍。'
            : '当前 BOX 凑不齐这里的四人阵容。可换个节点，或在编辑 BOX 里补充角色。'}
        </p>
      ) : (
        <>
          {!!owned.length && (
            <div className="bpg-label">
              <CheckCheck size={16} />
              本机成绩 · {owned.length} 队 <small>同阵容优先展示 6 场实测</small>
            </div>
          )}
          {owned.slice(0, take).map((r) => (
            <TeamCard
              key={r.key}
              inspect={inspect}
              grade={ready.grade}
              row={r}
              name={r.name}
              config={r.config}
              node={nodes.find((n) => n.id === r.stage)!}
              hero={hero}
              test={guide.running ? undefined : () => guide.verify(r)}
              apply={apply}
            />
          ))}
          {limit > 0 && candidates.length > 0 && (
            <>
              <div className="bpg-label">
                {candidates.some((s) => s.reference) ? '榜单拟合' : '预设匹配'} · {candidates.length} 队{' '}
                <small>已换为你的星魂和光锥，榜分仅供参考</small>
              </div>
              {candidates.slice(0, limit).map((s) => {
                const c = config(s)
                return (
                  c && (
                    <TeamCard
                      key={s.target.id + s.line.id}
                      inspect={inspect}
                      grade={ready.grade}
                      name={s.line.name}
                      node={s.target}
                      config={c}
                      source={s}
                      test={guide.running ? undefined : () => guide.run('deep', s)}
                      hero={hero}
                      apply={apply}
                    />
                  )
                )
              })}
            </>
          )}
          {total > take && (
            <button className="bpg-more" onClick={() => more(take + 8)}>
              更多阵容 · 剩余 {total - take} 队 <ChevronDown size={14} />
            </button>
          )}
        </>
      )}
    </div>
  )
}

function Research({ guide, nodes }: { guide: ReturnType<typeof useBoxGuide>; nodes: SeasonTarget[] }) {
  const [depth, set] = useState<Depth>('quick')
  const { ready, run, stop, running, progress, message, results } = guide
  const spec = scopes[depth]
  const adaptive = depth === 'deep' || depth === 'wide'
  const teams = ready?.lists.reduce((sum, l) => sum + Math.min(l.length, spec.teams), 0) ?? 0
  const total = useMemo(
    () => ready?.lists.flat().reduce((n, s) => n + seasonChoices(s.target, s.line).length, 0) ?? 0,
    [ready],
  )
  const max = (depth === 'full' || depth === 'wide' ? total : teams) * spec.builds * spec.samples
  const extra =
    nodes.length > 1 && depth !== 'quick' ? nodes.length * scopes.full.samples * scopes.full.builds : 0
  const pct = progress?.total ? Math.floor((100 * progress.done) / progress.total) : 0
  const skipped = progress?.skipped ?? 0
  const optimistic = progress?.optimistic ?? 0
  return (
    <div className="bpg-research">
      <div className="bpg-choices">
        {(Object.keys(scopes) as Depth[]).map((k) => (
          <button key={k} disabled={running} aria-pressed={depth === k} onClick={() => set(k)}>
            <strong>{scopes[k].name}</strong>
            <small>{scopeNotes[k].brief}</small>
          </button>
        ))}
      </div>
      <div className="bpg-run">
        <div>
          <b>
            {running
              ? '本机试算中'
              : ready
                ? fmt(teams) +
                  ' 个分路候选 · ' +
                  (adaptive ? '筛选前最多 ' : '最多 ') +
                  fmt(max + extra) +
                  ' 场'
                : '正在核对候选'}
          </b>
          <small>
            {scopeNotes[depth].detail}
            {adaptive && '乐观成绩仅用于筛选。'}
            {!!extra && '整套光锥复核最多另试 ' + extra + ' 场，已计入上限。'}
          </small>
        </div>
        {running ? (
          <button className="bpg-stop" onClick={stop}>
            <Square size={15} />
            停止计算
          </button>
        ) : (
          <button className="primary" disabled={!ready || !teams} onClick={() => run(depth)}>
            <Play size={16} />
            {depth === 'full' ? '开始全量硬算' : '开始试算'}
          </button>
        )}
      </div>
      {(running || progress || message) && (
        <div className="bpg-track" role="status">
          <div>
            <span>{running ? (progress?.phase ?? '准备试算') : message}</span>
            {progress && (
              <span>
                {fmt(progress.done)} / {fmt(progress.total)} {progress.planning ? '队' : '场'}
                {!progress.planning && <b>{pct}%</b>}
              </span>
            )}
          </div>
          {progress && (
            <progress
              aria-label={progress.phase}
              value={progress.planning ? undefined : progress.done}
              max={progress.total}
            />
          )}
          {progress && !progress.planning && !!(progress.reused || optimistic || skipped) && (
            <div className="bpg-savings">
              {!!progress.reused && <span>复用 {fmt(progress.reused)} 场</span>}
              {!!optimistic && <span>乐观筛选 {fmt(optimistic)} 场</span>}
              {!!skipped && <span>暂缓正式试算 {fmt(skipped)} 场</span>}
              {skipped > optimistic && <strong>净省 {fmt(skipped - optimistic)} 场</strong>}
            </div>
          )}
        </div>
      )}
      <details>
        <summary>
          <Info size={15} />
          试算范围与口径
        </summary>
        <p>
          按当前 BOX
          的星魂、奇缘、光锥份数与叠影配队。遗器按所选档位的期望属性生成，不假设仓库技。先用榜单中接近你星魂的搭配和增益，按四靶光锥评分选装，再用本机自动战斗。全量覆盖上述候选池，未穷举任意四人和光锥组合。
        </p>
        <p>
          深入探索和智能广搜会根据预跑成绩调整后续试算，总场次随筛选更新，包含复用场次和乐观筛选。净省场次已扣除乐观筛选的开销。想逐一验证暂缓的方案，可选全量硬算。
        </p>
        <p>
          单场预筛不参与推荐。初测展示 2 场结果，实测展示 6 场结果，各路取该方案的最佳场次。
          {nodes.length > 1
            ? '整套方案同时核对角色和光锥占用，按相同编号比较，优先达标率、通关率和最高成绩。'
            : ''}
          {nodes.length > 1 &&
            '除快速试算外，获得六场整套后会再复核光锥。逐路固定其余队伍的装备，用剩余库存重配当前队，每路最多试六套，沿用已完成的场次。'}
          离开 BOX 会中止当前计算，换回同一份 BOX 和遗器档可继续。已记录 {fmt(results.size)}{' '}
          套配置，含预筛。
        </p>
      </details>
    </div>
  )
}

function Combined({
  guide,
  nodes,
  apply,
  inspect,
}: {
  inspect: Inspect
  guide: ReturnType<typeof useBoxGuide>
  nodes: SeasonTarget[]
  apply: Props['apply']
}) {
  const { matching, results, plan, running, ready } = guide
  if (!ready || nodes.length < 2 || !results.size || running) return null
  if (!plan)
    return (
      <p className="bpg-note">
        {matching
          ? '正在核对跨队占用…'
          : '当前实测结果还凑不出整套方案。可尝试深入探索，增加可用队伍和替代光锥。'}
      </p>
    )
  const { best, wins, hits, count } = plan.summary
  const value =
    nodes[0].mode === 'moc'
      ? best.won
        ? best.turns + 'T'
        : '未通关'
      : fmt(best.score) + (nodes[0].mode === 'king' ? ' 星' : ' 分')
  return (
    <section className="bpg-combined">
      <div className="bpg-head">
        <h3>
          <ShieldCheck size={18} />
          整套推荐 <b>{value}</b>
        </h3>
        <span>
          {count >= scopes.full.samples ? '实测' : '初测'} · 同号通关 {wins}/{count} · 达标 {hits}/
          {count}
        </span>
        {count === scopes.full.samples && (
          <button
            className="secondary"
            onClick={() => guide.run('review')}
            title="固定这组队伍和增益，用各路剩余光锥补测未完成的场次"
          >
            <RefreshCw size={14} />
            复核光锥
          </button>
        )}
      </div>
      {plan.keys.map((k, i) => {
        const row = results.get(k)
        return (
          row && (
            <TeamCard
              key={k}
              name={row.name}
              node={nodes[i]}
              config={row.config}
              row={row}
              joint={{ sample: best.sample, count }}
              grade={ready.grade}
              inspect={inspect}
              apply={apply}
            />
          )
        )
      })}
    </section>
  )
}

export function BoxGuideWorkspace({ box, active, hero, closeHero, apply, onRunning }: Props) {
  const [detail, inspect] = useState<BoxTeamSnapshot>()
  const [prefs, change] = useState(guideSettings)
  const { mode, scope, grade } = prefs
  const [asked, open] = useState(false)
  const visible = active || !!hero
  useEffect(() => {
    if (visible) open(true)
  }, [visible])
  const source = activeList()
  const nodes = useMemo(() => {
    const all = source.filter((t) => t.mode === mode)
    const single = all.find((t) => t.id === scope)
    return single ? [single] : all.slice(0, scope === 'pair' ? 2 : 3)
  }, [source, mode, scope])
  const guide = useBoxGuide(box, nodes, grade, asked || visible, active)
  const { ready, running, warning, message } = guide
  useEffect(() => {
    onRunning(running)
    return () => onRunning(false)
  }, [running, onRunning])
  const available = new Set(Object.keys(box.heroes).map(identity)).size
  const required = nodes.length * 4
  const short = nodes.length > 1 && available < required
  function set(next: typeof prefs) {
    change(next)
    saveGuideSettings(next)
  }
  if (!visible) return null
  function load(c: Config) {
    if (hero) closeHero()
    apply(c)
  }
  const options = (
    <div className="bpg-options">
      <div className="bpg-tabs">
        {activeSeasons().map(({ mode: m }) => (
          <button
            disabled={running}
            key={m}
            aria-pressed={mode === m}
            onClick={() => set({ ...prefs, mode: m, scope: 'trio' })}
          >
            {labels[m]}
          </button>
        ))}
      </div>
      <div className="bpg-select">
        <select
          disabled={running}
          value={
            nodes.length === 1
              ? nodes[0].id
              : mode === 'king'
                ? 'trio'
                : scope === 'pair'
                  ? 'pair'
                  : 'trio'
          }
          aria-label="挑战范围"
          onChange={(e) => set({ ...prefs, scope: e.target.value })}
        >
          {mode !== 'king' && <option value="pair">常规双队</option>}
          <option value="trio">{mode === 'king' ? '三骑士' : '星启三队'}</option>
          {source
            .filter((t) => t.mode === mode)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
        </select>
        <select
          disabled={running}
          aria-label="遗器期望"
          value={grade}
          onChange={(e) => set({ ...prefs, grade: e.target.value as GuideGrade })}
        >
          {boardTiers.map((i) => (
            <option key={i} value={benchGrades[i]}>
              遗器 · {tiers[i]}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
  const body = (
    <>
      {warning && <p className="bpg-note">{warning}</p>}
      {((!ready && message) || (ready && (ready.offline || !ready.scores))) && (
        <div className="bpg-note">
          {!ready
            ? message
            : (ready.offline ? '部分榜单暂不可用，改用本地预设。' : '') +
              (!ready.scores ? '光锥评分不可用，按推荐装备分配。' : '')}{' '}
          <button disabled={running} onClick={guide.retry}>
            重试
          </button>
        </div>
      )}
      {!ready && !message && (
        <p role="status" className="bpg-note">
          正在匹配你的 BOX…
        </p>
      )}
      <GuideRows
        key={nodes.map((n) => n.id).join('/') + grade + hero}
        guide={guide}
        nodes={nodes}
        hero={hero}
        apply={load}
        inspect={inspect}
      />
      {detail && <BoxTeamDetail team={detail} close={() => inspect(undefined)} apply={load} />}
    </>
  )
  if (hero)
    return (
      <Modal title={character(hero).name + ' · 推荐队伍'} close={closeHero} className="bpg-modal" wide>
        <div className="bpg">
          {options}
          {ready && (running || message) && (
            <div className="bpg-track" role="status">
              <div>
                <span>{running ? '本机试算中…' : message}</span>
                {running && (
                  <button onClick={guide.stop}>
                    <Square size={13} />
                    停止计算
                  </button>
                )}
              </div>
            </div>
          )}
          {body}
        </div>
      </Modal>
    )
  return (
    <div className="bpg">
      <section className="bpg-panel">
        <div className="bpg-head">
          <h3>
            <Cpu size={19} />
            {nodes[0].season}
          </h3>
          <small>本机计算 · 仅使用我的 BOX</small>
        </div>
        {options}
        {short && (
          <p className="bpg-note" role="status">
            {nodes.length} 队需要 {required} 名不同角色，当前可用 {available} 名，还差{' '}
            {required - available} 名。 同一角色的不同形态只算一人。可继续试算各路，或切换到单个节点。
          </p>
        )}
        <Research guide={guide} nodes={nodes} />
      </section>
      {ready && !short && <Combined guide={guide} nodes={nodes} apply={load} inspect={inspect} />}
      {body}
    </div>
  )
}
