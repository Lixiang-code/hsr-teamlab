import { sprintMetric } from './sprintDisplay'
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ArrowRight, Shirt } from 'lucide-react'
import { heroPicks, type HeroPick, type HeroQuery } from '../engine/heroRecommendations'
import { type Config, character } from '../engine/model'
import { type Lineup } from '../engine/lineups'
import { getRevision } from '../engine/liveBoard'
import { cachedSeason, loadSeason } from '../engine/seasonRanking'
import { type SeasonTarget } from '../engine/seasonTargets'
import { getStage } from '../engine/stages'
import { gradeStars, starGroup } from '../engine/gradeStars'
import { outfitStars } from '../engine/teamBudget'
import { benchGrades, boardTiers, benchNames, groupTeams } from '../engine/teamBench'
import { styleNames, referenceFor, type StyleFilter } from '../engine/rush'
import { Avatar, Hint } from './Symbols'
import { Modal, fmt, stat } from './common'
import { prepareBoards, useBoardRevision, watchSeasonNodes } from './LiveBoard'
import { rankDetail, useRankScores } from './rankData'
import { activeList, activeSeasons } from './seasonOrder'
import { MemberMark, BudgetRules } from './TeamBudget'
import { RankGear, gearPage, lockBench, lockedParty, presetParty, registeredParty } from './RankGear'
import { OrderTag } from './BoardOrder'
import { TacticTag } from './BoardTactic'
import { RacePanel, TeamStyle } from './RacePanel'
import './hero-recommendations.css'

type Props = {
  id: string
  apply: (
    line: Lineup,
    tier: number,
    stage: string,
    hero: string,
    compare?: boolean,
    cfg?: Config,
  ) => void
  close: () => void
}
type Nodes = Extract<HeroQuery, { kind: 'season' }>['nodes']
const tierName = ['低配', '高配', '顶配', '中配']
const modeName = { moc: '混沌', pf: '虚构', as: '末日', king: '仲裁' }
const storageKey = (id: string) => 'hsr:recommend:stars:' + id
const tierKey = (id: string) => 'hsr:recommend:tier:' + id
function initialTier(id: string, stars: number) {
  try {
    const value = localStorage.getItem(tierKey(id))
    if (value && boardTiers.some((t) => String(t) === value)) return Number(value)
  } catch {}
  if (stars >= gradeStars(id, '高')) return 1
  return stars >= gradeStars(id, '中') ? 3 : 0
}
function initialStars(id: string) {
  if (starGroup(id) === '开拓者及四星') return 6
  try {
    const value = localStorage.getItem(storageKey(id))
    if (value && /^[0-6]$/.test(value)) return Number(value)
  } catch {
    /* 禁止本地存储时只在当前弹窗内登记。 */
  }
  return gradeStars(id, '高')
}

const defaultNodes = () => activeList().filter((t) => t.mode === activeSeasons()[0].mode)

// 角色尚未选定时仅预取默认高配。点击后由弹窗按该角色记忆的档位接管。
export function warmRecommendations() {
  const tier = benchGrades.indexOf('高')
  const unwatch = watchSeasonNodes(defaultNodes(), tier)
  let cancelled = false
  void prepareBoards().then(() => {
    unwatch()
    const revision = getRevision()
    if (!cancelled && revision && !document.hidden)
      void Promise.allSettled(defaultNodes().map((t) => loadSeason(t, revision, tier)))
  })
  return () => {
    cancelled = true
    unwatch()
  }
}

// 和攻略共用同一批发布数据。未加载完的其他期、其他节点不能混到新结果中。
function useRoutes(nodes: SeasonTarget[], revision: string, tier: number, enabled: boolean) {
  const [result, put] = useState<{
    nodes: SeasonTarget[]
    revision: string
    tier: number
    rows: Nodes
  }>()
  const [attempt, retry] = useState(0)
  const cached = useMemo(() => {
    if (!enabled) return
    const warm: Nodes = []
    for (const target of nodes) {
      const data = cachedSeason(target, revision, tier)
      if (!data) return
      warm.push({ target, data })
    }
    return warm
  }, [nodes, revision, tier, enabled])
  useEffect(() => {
    if (!enabled) return
    const unwatch = watchSeasonNodes(nodes, tier)
    let ignore = false
    const load = async () => {
      await prepareBoards()
      if (ignore || cached || getRevision() !== revision) return
      const batch = await Promise.allSettled(
        nodes.map(async (target) => ({ target, data: await loadSeason(target, revision, tier) })),
      )
      if (!ignore && getRevision() === revision)
        put({
          nodes,
          revision,
          tier,
          rows: batch.flatMap((b) => (b.status === 'fulfilled' ? [b.value] : [])),
        })
    }
    void load()
    return () => {
      unwatch()
      ignore = true
    }
  }, [nodes, revision, tier, enabled, attempt, cached])
  const rows =
    cached ??
    (result?.nodes === nodes && result.revision === revision && result.tier === tier
      ? result.rows
      : undefined)
  return {
    rows,
    retry: () => {
      put(undefined)
      retry((n) => n + 1)
    },
  }
}

function metric(p: HeroPick, kind: HeroQuery['kind']) {
  const { mode, score, tier, row, target, samples } = p
  if (target && row) {
    const points = target.mode === 'pf' || target.mode === 'as'
    const time = row.bestAV === null ? '未通关' : stat(row.bestAV) + ' 行动值'
    const turn = row.bestTurn != null && target.mode === 'moc' ? row.bestTurn + 'T · ' : ''
    return {
      main: points ? (row.score == null ? '—' : fmt(row.score) + ' 分') : turn + time,
      sub: points
        ? time
        : row.bestAV === null
          ? '前 300 行动值伤害 ' + fmt(row.damage300)
          : '通关 ' + row.clear + '/' + samples,
    }
  }
  const data = score!.tiers[tier]
  if (mode < 0) return { main: data.score + ' 分', sub: '四靶综合' }
  const m = data.modes[mode]
  if (kind === 'sprint') {
    const result = sprintMetric(m.sprint, mode)
    return {
      main: result.label,
      sub: [
        benchNames[mode],
        result.note,
        result.state === 'clear' ? m.sprint.clear + '/' + samples : '',
      ]
        .filter(Boolean)
        .join(' · '),
    }
  }
  return { main: fmt(m.front), sub: benchNames[mode] + ' · 300 行动值均伤' }
}

function Entry({
  pick,
  kind,
  hero,
  stars,
  apply,
  board,
  children,
}: {
  pick: HeroPick
  kind: HeroQuery['kind']
  hero: string
  stars: number
  apply: Props['apply']
  board: ReturnType<typeof useRankScores>
  children?: React.ReactNode
}) {
  const [details, show] = useState(false)
  const { line, tier, stage, roles, row, target, score } = pick
  const locked = useMemo(() => (score ? lockBench(line, tier) : undefined), [score, line, tier])
  const [extra, setExtra] = useState<Awaited<ReturnType<typeof rankDetail>> | null>()
  const complete = score && benchNames.every((_, i) => score.tiers[tier].modes[i])
  const result = complete ? score : extra?.row
  function readDetails() {
    if (!score || result) return
    setExtra(undefined)
    void rankDetail(line.id, tier, score.variant, line.vs).then(setExtra, () => setExtra(null))
  }
  const { main, sub } = metric(pick, kind)
  const title = line.team.map((id) => character(id).name).join(' / ')
  function load(which = stage, cfg?: Config, compare = false) {
    const party =
      cfg ??
      (locked
        ? lockedParty(line, tier, which, locked)
        : presetParty({ ...line, roles }, tier, stage, row?.choice, row?.tactic, row?.warehouse))
    apply(line, tier, which, hero, compare, registeredParty(party, hero, stars))
  }
  const choice =
    details && row?.choice && getStage(stage)?.choices?.find((x) => x.key === row.choice)?.name
  return (
    <article className="recommend-row hr-row" data-lineup={line.id} data-stage={stage} data-tier={tier}>
      <div className="hr-line">
        <button
          className="choose-line hr-pick"
          title={title}
          aria-label={'选择队伍 ' + line.name}
          onClick={() => load()}
        >
          <span className="hr-faces">
            {line.team.map((id, i) => (
              <span key={id} className={hero === id ? 'hr-selected' : ''} title={character(id).name}>
                <Avatar id={id} size={34} />
                <MemberMark line={line} roles={roles} tier={tier} i={i} />
              </span>
            ))}
          </span>
          <span className="hr-copy">
            <strong>{line.name}</strong>
            <span className="hr-tags">
              {(row?.variant ?? score?.variant) === 'gold' ? '金数分配变体' : tierName[tier]}
              <TeamStyle line={line} />
              <OrderTag roles={roles} />
              <TacticTag tactic={row?.tactic} />
              {line.ex?.length ? <em>奇缘</em> : null}
            </span>
          </span>
          <span className="hr-metric">
            <b>{main}</b>
            <small>
              {target && <span>{target.label}</span>}
              {sub}
            </small>
          </span>
          <ArrowRight className="hr-next" size={16} />
        </button>
        <div className="hr-tools">
          <button
            className="show-mark"
            aria-label={target ? '查看配装' : '分项'}
            title={target ? '查看配装' : '分项'}
            aria-expanded={details}
            onClick={() => {
              show(!details)
              if (!details) readDetails()
            }}
          >
            {target ? (
              <>
                <Shirt size={14} />
                配装
              </>
            ) : (
              <>
                分项 <ChevronDown size={13} />
              </>
            )}
          </button>
          {children}
        </div>
      </div>
      {details && target && row && (
        <RankGear
          line={line}
          tier={tier}
          start={line.team.indexOf(hero)}
          registeredStars={stars}
          initial={stage}
          pages={[
            gearPage(
              { ...line, roles },
              tier,
              stage,
              target.season + ' · ' + target.label,
              <>
                {main} · 通关 {row.clear}/{pick.samples}
                {choice ? ' · ' + choice : ''}
                <br />
                {title}
              </>,
              row.choice,
              row.tactic,
              row.warehouse,
            ),
          ]}
          close={() => show(false)}
          use={load}
        />
      )}
      {details && score && kind !== 'season' && (
        <div className="hr-detail">
          <p>
            {title} · {line.why}
          </p>
          {result ? (
            <RacePanel
              targetsOnly
              row={result}
              tier={tier}
              kind={kind}
              initialMode={pick.mode}
              locked={locked}
              hero={hero}
              registeredStars={stars}
              line={line}
              reference={referenceFor(line)}
              rival={complete ? board.scores?.rows.find((s) => s.id === line.vs) : extra?.rival}
              action={load}
              compare={(s) => load(s, undefined, true)}
            />
          ) : extra === null ? (
            <button type="button" className="link" onClick={readDetails}>
              分项加载失败，点击重试
            </button>
          ) : (
            <p role="status">正在读取本队分项…</p>
          )}
        </div>
      )}
    </article>
  )
}

export function Recommendations({ id, apply, close }: Props) {
  const revision = useBoardRevision()
  const seasons = activeSeasons()
  const [stars, register] = useState(() => initialStars(id))
  const fixed = starGroup(id) === '开拓者及四星'
  const [tier, setTier] = useState(() => initialTier(id, stars))
  const [kind, priority] = useState<HeroQuery['kind']>('season')
  const [route, selectRoute] = useState('')
  const [mode, selectMode] = useState<number>()
  const [style, filter] = useState<StyleFilter>(() => {
    const key = new URLSearchParams(location.search).get('style')
    return key === 'rush' || key === 'duo' || key === 'safe' ? key : 'all'
  })
  const [flat, flatten] = useState(false)
  const [expanded, expand] = useState<string[]>([])
  const stage = activeList().find((t) => t.id === route)
  const current = seasons.find((s) => s.mode === (stage?.mode ?? route)) ?? seasons[0]
  const scope = stage?.id ?? current.mode
  const nodes = useMemo(
    () => activeList().filter((t) => t.mode === scope || t.id === scope),
    [scope, seasons],
  )
  const { rows, retry } = useRoutes(nodes, revision, tier, kind === 'season')
  const selectedMode = mode ?? seasons[0].index
  const board = useRankScores(
    { tier, mode: selectedMode, heroes: false, optimistic: false },
    kind !== 'season',
  )
  const scores = board.scores
  const picks = useMemo(() => {
    if (kind === 'season') return rows && heroPicks(id, stars, style, { kind, nodes: rows }, tier)
    return scores && heroPicks(id, stars, style, { kind, data: scores, mode: selectedMode }, tier)
  }, [id, stars, tier, style, kind, rows, scores, selectedMode])
  const { byId, families, single, minStars, maxStars } = useMemo(() => {
    const list = picks ?? []
    const measured = list.map((p) => outfitStars(id, benchGrades[tier], p.roles))
    return {
      byId: new Map(list.map((p) => [p.line.id, p])),
      families: groupTeams(
        id,
        list.map((p) => p.line),
      ),
      single: list.map(({ line }) => ({ options: [line] })),
      minStars: Math.min(...measured),
      maxStars: Math.max(...measured),
    }
  }, [picks, id, tier])
  const ordered = flat ? single : families
  const partial = kind === 'season' && rows && rows.length < nodes.length
  const failed = kind === 'season' ? partial : board.error
  const adjusted = !fixed && minStars < stars
  const selected = kind === 'season' ? scope : String(selectedMode)
  const key = [revision, kind, selected, tier, stars, style, flat].join('/')
  return (
    <Modal title={character(id).name + ' · 推荐队伍'} wide className="hr-modal" close={close}>
      <div className="hr-controls">
        <div className="hr-filters">
          <div className="hr-tiers" role="group" aria-label="队伍档位">
            {boardTiers.map((g) => (
              <button
                type="button"
                key={g}
                aria-pressed={tier === g}
                onClick={() => {
                  setTier(g)
                  expand([])
                  try {
                    localStorage.setItem(tierKey(id), String(g))
                  } catch {}
                }}
              >
                {tierName[g]}
              </button>
            ))}
          </div>
          {!fixed && (
            <div
              className="hr-levels"
              role="group"
              aria-label="登记星魂"
              title="仅匹配该角色星魂不高于所选值的队伍"
            >
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-pressed={stars === n}
                  aria-label={n + '魂'}
                  onClick={() => {
                    register(n)
                    expand([])
                    try {
                      localStorage.setItem(storageKey(id), String(n))
                    } catch {}
                  }}
                >
                  {n}
                  <small>魂</small>
                </button>
              ))}
            </div>
          )}
        </div>
        <select
          className="hr-style"
          aria-label="队伍类型"
          value={style}
          onChange={(e) => {
            filter(e.target.value as StyleFilter)
            expand([])
          }}
        >
          {Object.entries(styleNames).map(([k, name]) => (
            <option key={k} value={k}>
              {k === 'all' ? '全部队伍' : name}
            </option>
          ))}
        </select>
        <div className="race-tabs rec-sort" role="group" aria-label="排序依据">
          {(['season', 'output', 'sprint'] as const).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={k === kind}
              onClick={() => {
                priority(k)
                expand([])
              }}
            >
              {k === 'season'
                ? '本期' + modeName[current.mode]
                : k === 'output'
                  ? '输出优先'
                  : '速通优先'}
            </button>
          ))}
        </div>
        <select
          aria-label="推荐队伍排序"
          value={selected}
          onChange={(e) => {
            if (kind === 'season') selectRoute(e.target.value)
            else selectMode(Number(e.target.value))
            expand([])
          }}
        >
          {kind === 'season' ? (
            seasons.map((s) => (
              <optgroup key={s.mode} label={s.first.season}>
                <option value={s.mode}>{modeName[s.mode]}最佳分路</option>
                {activeList()
                  .filter((t) => t.mode === s.mode)
                  .map((t) => (
                    <option value={t.id} key={t.id}>
                      {modeName[s.mode]}
                      {t.label === '星启第三队' ? '星启' : t.label}
                    </option>
                  ))}
              </optgroup>
            ))
          ) : (
            <>
              {seasons.map((s) => (
                <option value={s.index} key={s.mode}>
                  {modeName[s.mode]}
                  {kind === 'output' ? '评分靶' : '速通靶'}
                </option>
              ))}
              <option value={-1}>{kind === 'output' ? '四靶综合' : '最快单靶'}</option>
            </>
          )}
        </select>
      </div>
      <div className="hr-summary">
        <span aria-live="polite">
          {picks
            ? families.length + ' 组 · ' + picks.length + ' 队'
            : failed
              ? '暂无成绩'
              : '读取榜单中…'}
        </span>
        <span>
          {adjusted
            ? '实测 ' +
              (minStars === maxStars ? minStars : minStars + '–' + maxStars) +
              ' 魂 · 载入 ' +
              stars +
              ' 魂'
            : kind === 'season'
              ? current.first.season
              : kind === 'output'
                ? '按输出排序'
                : '最快通关优先'}
        </span>
        <button type="button" className="hr-flat" aria-pressed={flat} onClick={() => flatten(!flat)}>
          {flat ? '合并同类' : '逐队排名'}
        </button>
        <Hint title="推荐依据">
          <p>
            {fixed
              ? '开拓者和四星固定按 6 魂，只需选队伍档位。'
              : '选择队伍档位和持有星魂。只看该档中本人星魂不高于所选值的队伍，选择按角色保存在本机。头像和成绩来自实测，查看配装和载入时只把本人换成登记星魂，队友照搬榜单。更换星魂后的成绩需重新推演。'}
          </p>
          <p>
            从所选档位最新发布的正式成绩中筛选，包含本期发现。同队只留成绩最好的一套。虚构、末日看最高分，混沌看最少耗轮和行动值，仲裁看最快通关。可按分路单独查看。
          </p>
          <p>
            输出比较前 300
            行动值均伤，综合模式以混沌靶星魂匹配并载入。速通按各靶完整时限内最快通关记录排名，未通关时比较单场最高推进度。点击头像区载入阵容，展开派生可看相近搭配。
          </p>
          <BudgetRules />
        </Hint>
      </div>
      {failed && (
        <div className="hr-warning" role="alert">
          {rows?.length && kind === 'season' ? '部分分路未载入' : '暂未取得成绩'}{' '}
          <button className="link" onClick={kind === 'season' ? retry : board.retry}>
            重试
          </button>
        </div>
      )}
      <div className="recommend-list hr-list" key={key}>
        {picks?.length === 0 && !failed && (
          <p className="hr-empty">
            {tierName[tier]}暂无{!fixed && (stars === 0 ? '0 魂' : stars + ' 魂及以下')}
            实测阵容，可换档位、玩法或队伍类型。
          </p>
        )}
        {ordered.map(({ options }) => {
          const lead = options[0],
            open = expanded.includes(lead.id)
          const entry = (line: Lineup, leadRow = false) => (
            <Entry
              key={line.id}
              hero={id}
              stars={stars}
              pick={byId.get(line.id)!}
              board={board}
              apply={apply}
              kind={kind}
            >
              {leadRow && options.length > 1 && (
                <button
                  type="button"
                  className="expand-variants"
                  aria-expanded={open}
                  aria-label={lead.name + ' 派生 ' + (options.length - 1)}
                  onClick={() =>
                    expand(open ? expanded.filter((v) => v !== lead.id) : [...expanded, lead.id])
                  }
                >
                  +{options.length - 1}
                  <ChevronDown size={14} />
                </button>
              )}
            </Entry>
          )
          return (
            <section className="recommend-family" key={lead.id}>
              {entry(lead, true)}
              {open && options.slice(1).map((line) => entry(line))}
            </section>
          )
        })}
      </div>
    </Modal>
  )
}
