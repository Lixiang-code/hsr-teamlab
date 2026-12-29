import {
  recommendFor,
  styleNames,
  referenceFor,
  trialStage,
  type StyleFilter,
  type SortKind,
} from '../engine/rush'
import { RacePanel, TeamStyle, RaceSummary } from './RacePanel'
import { currentScores, requestScores, useBoardRevision } from './LiveBoard'
import { benchOutfit, lockedKit, type LockedBench } from './RankGear'
import {
  BudgetRules,
  BudgetNote,
  BudgetTag,
  MemberMark,
  type BudgetProps,
  budgetChange,
} from './TeamBudget'
import { kitIndex } from '../engine/benchWinners'
import { gradeLabel } from '../engine/gradeStars'
import { replacementRanking } from '../engine/replacementOrder'
import { getDiscoveries } from '../engine/discoveries'
import { useEffect, useMemo, useRef, useState, type RefObject, type CSSProperties } from 'react'
import {
  Search,
  RotateCcw,
  ChevronRight,
  ChevronLeft,
  Heart,
  ChevronDown,
  ArrowRight,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react'
import { type Config, character, chars, version, identity } from '../engine/model'
import { lineups, type Lineup } from '../engine/lineups'
import {
  type BenchData,
  type BenchRow,
  benchNames,
  benchGrades,
  benchModes,
  benchSamples,
  boardTiers,
  groupTeams,
} from '../engine/teamBench'
import { Avatar, ElementIcon, PathIcon, Hint, Traits, paths, elements, elementTone } from './Symbols'
import { Modal } from './common'
import { matchesMember, normalizeSearch } from './RankingFilters'
import './hero.css'

export function useScores(need: boolean) {
  const revision = useBoardRevision()
  const [scores, set] = useState<BenchData | undefined>(currentScores)
  const [error, fail] = useState(false)
  const [again, retry] = useState(0)
  useEffect(() => {
    if (!need) return
    let alive = true
    fail(false)
    requestScores().then(
      (data) => {
        if (alive) set(data)
      },
      () => {
        if (alive) fail(true)
      },
    )
    return () => {
      alive = false
    }
  }, [need, revision, again])
  return { scores: currentScores() ?? scores, error, retry: () => retry((n) => n + 1) }
}
export function TeamFaces({
  ids,
  size = 34,
  muted = [],
  outfit,
}: {
  ids: string[]
  size?: number
  muted?: string[]
  outfit?: BudgetProps
}) {
  return (
    <span className={'team-faces' + (outfit ? ' tb-slots' : '')}>
      {ids.map((id, i) => (
        <span title={character(id)?.name} key={id} className={muted.includes(id) ? 'optional' : ''}>
          <Avatar id={id} size={size} />
          {outfit && <MemberMark {...outfit} i={i} />}
        </span>
      ))}
    </span>
  )
}
export function ScoreHelp() {
  return (
    <Hint title="预设强度分">
      <BudgetRules />
      <p>
        无专职生存队分为三拐一和多核。角色自疗、自保或推迟敌人行动都保留。预设分数始终表示输出，速通和实关有独立排序。
      </p>
      <p>
        速通按六场中最快的成功记录排序，混沌实关先看最低耗轮、再看该轮数内最快的通关。通关率仅供参考。选择最佳半场或最快单靶时，展示并载入成绩最好的那个节点。
      </p>
      <p>
        通用靶按当期关卡校准。卡芙卡保留触电、扩散和群攻，言灵改为单攻，移除专属冻结抵抗。速通靶可以清场，评分靶的存活率不能代表实关风险。
      </p>
      <p>
        每个分数都由该档位的队伍独立推演。低配（基础）、中配、高配、顶配分别使用低、中、高、极高档遗器。光锥和普通星魂随档位变化，奇缘单独标示。按拟合自动行动，先手和领域按站位各取第一位，其他可用秘技各一次。
      </p>
      <p>
        混沌、虚构、末日和普通王棋各用一组评分靶，每档最多跑 6 场。只计开战至 300 AV
        之前的全队平均伤害。保留正常击杀、换波和补位，最后一波后备清空后，最后一个敌人锁在最低 1
        点生命并继续全额记伤。
      </p>
      <p>
        各档均以固定的 164 套参照队伍高配第 90
        百分位为基准，按对数曲线压缩极端差距。该玩法达到这个水平时为 85
        分。四项等权取平均，最后四舍五入。
      </p>
      <p>
        专精要求一档至少 75 分，且高出其余三项均分至少 8 分，另一档也要领先至少 4
        分。输出优先时每类保留该类最高分七成以上的队伍。
      </p>
      <p>
        这是预先计算的相对分，不能当成通关概率。手动换人、改装及正式关卡的机制都会改变表现。小分差建议在目标关卡复核。
      </p>
    </Hint>
  )
}
const originalTiers = [0, 1, 2]
export function GradePicker({
  tier,
  change,
  four = false,
}: {
  tier: number
  change: (n: number) => void
  four?: boolean
}) {
  return (
    <div className="rs-tier" role="group" aria-label="预设档位">
      {boardTiers.map((i) => (
        <button type="button" key={i} aria-pressed={tier === i} onClick={() => change(i)}>
          {four && i === 0 ? '低配' : gradeLabel(benchGrades[i])}
        </button>
      ))}
    </div>
  )
}
export function Specialties({ row }: { row: BenchRow }) {
  return (
    <>
      {row.specialties.map((i) => (
        <em className="specialization" key={i}>
          {benchNames[i]}专精
        </em>
      ))}
    </>
  )
}
export function Scores({
  row,
  tier,
  four = tier === 3,
}: {
  row: BenchRow
  tier: number
  four?: boolean
}) {
  return (
    <span className="rs-triplet">
      {(four ? boardTiers : originalTiers).map((i) => (
        <span key={i} className={tier === i ? 'match' : ''}>
          <small>{four && i === 0 ? '低配' : gradeLabel(benchGrades[i])}</small>
          <b>{row.tiers[i].score}</b>
        </span>
      ))}
    </span>
  )
}
export function RecommendationRow({
  details = false,
  targetsOnly,
  locked,
  line,
  score,
  selected,
  tier,
  mode,
  kind,
  rival,
  apply,
}: {
  details?: boolean
  targetsOnly?: boolean
  locked?: LockedBench
  line: Lineup
  score?: BenchRow
  selected: string
  tier: number
  mode: number
  kind: SortKind
  rival?: BenchRow
  apply: (stage?: string, versus?: boolean, cfg?: Config) => void
}) {
  const [more, expand] = useState(details)
  const target = trialStage(kind, mode, score?.tiers[tier])
  const roles = score ? benchOutfit(line, tier, target, locked) : line.roles
  const changed = budgetChange({ line, tier, roles })
  return (
    <article className="recommend-row">
      <div className="recommend-heading">
        <div>
          <strong>{line.name}</strong>
          <TeamStyle line={line} />
          {line.ex?.length ? <em>奇缘</em> : null}
        </div>
        <button
          className="show-mark"
          disabled={!score}
          aria-expanded={more}
          onClick={() => expand(!more)}
          aria-label={line.name + '评分明细'}
        >
          分项
          <ChevronDown size={14} />
        </button>
      </div>
      {score && (
        <div className="row wrap rs-info">
          <Scores row={score} tier={tier} four={details || tier === 3} />
          <Specialties row={score} />
          {score.tiers[tier].pending && <small className="pending-kit">待更新</small>}
          {kind !== 'pressure' && mode >= 0 && (
            <small>
              {benchNames[mode]} {score.tiers[tier].marks[mode]} 分
            </small>
          )}
        </div>
      )}
      {(tier === 0 || tier === 3) && (
        <div className="tb-strip">
          <BudgetTag line={line} tier={tier} roles={roles} compact={!details} details={details} />
          {details && <BudgetNote tier={tier} />}
          {kind === 'output' && mode < 0 && <small>载入混沌评分靶配装</small>}
        </div>
      )}
      <button className="choose-line" aria-label={'选择队伍 ' + line.name} onClick={() => apply()}>
        {line.team.map((id, i) => (
          <span key={id} className={id === selected ? 'hero-anchor' : ''}>
            <Avatar id={id} size={48} />
            <span>{character(id).name}</span>
            <small>
              <MemberMark line={line} tier={tier} roles={roles} i={i} />
              {line.ex?.includes(id) ? ' · 奇缘' : ''}
            </small>
          </span>
        ))}
        <span className="pick-arrow">
          <ArrowRight size={18} />
        </span>
      </button>
      {changed && <small className="tb-diff">{changed}</small>}
      {!score && <small className="pending-kit">待更新 · 仅载入原配</small>}
      {score && <RaceSummary data={score.tiers[tier]} mode={mode} kind={kind} />}
      <p>
        {score && (locked ? lockedKit(locked, target) : kitIndex(line.id, tier, target)) !== 0
          ? '原始配队思路 · '
          : ''}
        {line.why}
      </p>
      {more && score && (
        <RacePanel
          key={kind}
          targetsOnly={targetsOnly}
          row={score}
          tier={tier}
          kind={kind}
          initialMode={mode}
          locked={locked}
          hero={selected}
          rival={rival}
          line={line}
          reference={referenceFor(line)}
          action={(stage, cfg) => apply(stage, false, cfg)}
          compare={(stage) => apply(stage, true)}
        />
      )}
    </article>
  )
}
function Recommendations({
  id,
  apply,
  close,
}: {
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
}) {
  const { scores, error, retry } = useScores(true)
  const [expanded, expand] = useState<string[]>([])
  const [tier, setTier] = useState(1)
  const [showAll, reveal] = useState(false)
  const [mode, sort] = useState(-1)
  const hero = character(id)
  const byId = new Map(scores?.rows.map((s) => [s.id, s]))
  const [kind, priority] = useState<SortKind>('output')
  const [filter, style] = useState<StyleFilter>(() => {
    const key = new URLSearchParams(location.search).get('style')
    return (key === 'rush' || key === 'duo') &&
      lineups.some((l) => l.style === key && (l.focus ?? l.team).includes(id))
      ? key
      : 'all'
  })
  const { all, shortlist, available } = recommendFor(id, byId, tier, mode, kind, filter)
  const options = showAll ? all : shortlist
  const families = groupTeams(id, options)
  return (
    <Modal title={hero.name + ' · 推荐队伍'} wide close={close}>
      <div className="recommend-intro">
        <Avatar id={id} size={44} />
        <div>
          <Traits id={id} />
          <small>
            {options.length} 套阵容 · {families.length} 组
          </small>
        </div>
        <span className="grow" />
        <select
          aria-label="推荐队伍排序"
          value={mode}
          onChange={(e) => {
            sort(+e.target.value)
            expand([])
          }}
        >
          <option value="-1">
            {kind === 'pressure' ? '最佳半场' : kind === 'sprint' ? '最快单靶' : '综合强度'}
          </option>
          {kind === 'pressure' ? (
            <>
              <option value="0">上半优先</option>
              <option value="1">下半优先</option>
            </>
          ) : (
            benchNames.map((t, i) => (
              <option key={t} value={i}>
                {t}优先
              </option>
            ))
          )}
        </select>
        <ScoreHelp />
      </div>
      <div className="row between tier-control">
        <GradePicker
          tier={tier}
          change={(i) => {
            setTier(i)
            expand([])
          }}
        />
        <select
          aria-label="队伍类型"
          value={filter}
          onChange={(e) => {
            style(e.target.value as StyleFilter)
            expand([])
            reveal(false)
          }}
        >
          {available.map((f) => (
            <option key={f} value={f}>
              {f === 'all' ? '全部队伍' : styleNames[f]}
            </option>
          ))}
        </select>
      </div>
      <div className="race-tabs rec-sort" role="group" aria-label="排序依据">
        {(['output', 'sprint', 'pressure'] as const).map((v, j) => (
          <button
            type="button"
            key={v}
            aria-pressed={kind === v}
            onClick={() => {
              if (v !== kind) {
                priority(v)
                sort(-1)
                expand([])
                reveal(false)
              }
            }}
          >
            {['输出优先', '速通优先', '混沌实关'][j]}
          </button>
        ))}
      </div>
      <BudgetNote tier={tier} />
      {error && (
        <div role="alert" className="warning">
          预设评分未载入。{' '}
          <button className="link" onClick={retry}>
            重试
          </button>
        </div>
      )}
      <div className="recommend-list" key={[mode, tier, kind, filter].join('/')}>
        {!scores && !error && <p role="status">读取预设评分…</p>}
        {(scores || error) &&
          families.map(({ fixed, options: variants }, idx) => {
            const best = variants[0],
              show = expanded.includes(best.id),
              label = fixed.length === 3 ? '3 + X' : '2 + X + Y'
            const render = (v: Lineup) => (
              <RecommendationRow
                key={v.id}
                line={v}
                score={byId.get(v.id)}
                selected={id}
                tier={tier}
                mode={mode}
                kind={kind}
                rival={v.vs ? byId.get(v.vs) : undefined}
                apply={(stage, compare, cfg) =>
                  apply(
                    v,
                    tier,
                    stage ?? trialStage(kind, mode, byId.get(v.id)?.tiers[tier]),
                    id,
                    compare,
                    cfg,
                  )
                }
              />
            )
            return (
              <section key={best.id} className="recommend-family">
                {variants.length > 1 && (
                  <div className="common-core">
                    <span className="team-notation">{label}</span>
                    <span>{fixed.map((c) => character(c).name).join(' · ')}</span>
                    <small>{variants.length} 套</small>
                  </div>
                )}
                {idx === 0 && !!scores && (
                  <div className="best-tag">
                    <Star size={12} fill="currentColor" />{' '}
                    {kind === 'pressure'
                      ? '混沌 0T'
                      : kind === 'sprint'
                        ? '速通'
                        : (mode < 0 ? '综合' : benchNames[mode]) + '输出'}
                    优先
                  </div>
                )}
                {render(best)}
                {variants.length > 1 && (
                  <>
                    <button
                      className="expand-variants"
                      aria-expanded={show}
                      onClick={() =>
                        expand(show ? expanded.filter((x) => x !== best.id) : [...expanded, best.id])
                      }
                    >
                      {show ? '收起变体' : '其他 ' + (variants.length - 1) + ' 套搭配'}{' '}
                      <ChevronDown size={15} />
                    </button>
                    {show && variants.slice(1).map(render)}
                  </>
                )}
              </section>
            )
          })}
        {all.length > shortlist.length && (
          <button type="button" className="link more-candidates" onClick={() => reveal(!showAll)}>
            {showAll ? '仅看优先推荐' : '查看其余 ' + (all.length - shortlist.length) + ' 套备选'}
          </button>
        )}
      </div>
    </Modal>
  )
}
const sorted = [...chars].reverse().sort((a, b) => Number(b.release) - Number(a.release))
const favorites = 'hsr:favorites:1'
function initialFav(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(favorites) ?? '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}
export type HeroFilters = {
  keyword: string
  only: boolean
  path: string
  element: string
  order: string
  page: number
}
export function HeroIndex({
  cfg,
  apply,
  resume,
  filters: memory,
  replace,
  slot,
  disabled = false,
}: {
  cfg: Config
  apply?: (
    v: Lineup,
    tier: number,
    stage: string,
    hero: string,
    compare?: boolean,
    cfg?: Config,
  ) => void
  resume?: () => void
  filters?: RefObject<HeroFilters | undefined>
  replace?: (id: string) => void
  slot?: number
  disabled?: boolean
}) {
  const [target, select] = useState(() => {
    const id = new URLSearchParams(location.search).get('hero')
    return id && character(id) && !replace ? id : ''
  })
  const [fav, star] = useState(initialFav),
    [only, limit] = useState(() => memory?.current?.only ?? false)
  const [keyword, search] = useState(() => memory?.current?.keyword ?? ''),
    [path, choosePath] = useState(() => memory?.current?.path ?? ''),
    [element, chooseEl] = useState(() => memory?.current?.element ?? ''),
    [order, sort] = useState(() => (replace ? 'relevance' : (memory?.current?.order ?? 'recent')))
  const revision = useBoardRevision()
  // 队员、换人位置或已发布阵容改变时才需要计算顺序。搜索和翻页只筛选已有结果。
  const suggestions = useMemo(() => {
    if (order !== 'relevance' || slot === undefined) return
    const ranking = replacementRanking(cfg.team, slot, [
      ...lineups,
      ...getDiscoveries().items.map((item) => item.line),
    ])
    return { ...ranking, roster: [...sorted].sort(ranking.compare) }
  }, [cfg.team, slot, order, revision])
  const [page, setPage] = useState(() => memory?.current?.page ?? 0)
  useEffect(() => {
    if (memory) memory.current = { only, keyword, path, element, order, page }
  }, [memory, only, keyword, path, element, order, page])
  const [phone, small] = useState(() => window.innerWidth < 700)
  const anchor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const resize = () => small(window.innerWidth < 700)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const term = normalizeSearch(keyword)
  const list = (suggestions?.roster ?? sorted).filter(
    (x) =>
      (!only || fav.includes(x.id)) &&
      (!path || x.path === path) &&
      (!element || x.element === element) &&
      (matchesMember(x.id, term) ||
        normalizeSearch(x.name + x.element + x.path + x.id + x.release).includes(term)),
  )
  if (order === 'rarity') list.sort((a, b) => b.rarity - a.rarity)
  if (order === 'speed') list.sort((a, b) => b.spd - a.spd)
  if (order === 'old') list.reverse()
  const count = replace ? (phone ? 8 : 12) : phone ? 12 : 24
  const pages = Math.ceil(list.length / count)
  const n = Math.max(0, Math.min(page, pages - 1))
  const shown = phone ? Math.min(pages, 5) : pages
  const first = Math.max(0, Math.min(n - 2, pages - shown))
  const filters = (
    type: string,
    options: string[],
    value: string,
    change: (x: string) => void,
    Icon: typeof PathIcon,
  ) => (
    <div className="hero-filter" role="group" aria-label={type + '筛选'}>
      <b>{type}</b>
      {['', ...options].map((o) => (
        <button
          type="button"
          key={o}
          aria-label={o || '全部' + type}
          aria-pressed={value === o}
          onClick={() => {
            change(value === o ? '' : o)
            setPage(0)
          }}
          title={o || '全部'}
        >
          {o && <Icon name={o} size={20} />}
          <span>{o || '全部'}</span>
        </button>
      ))}
    </div>
  )
  const reset = () => {
    search('')
    choosePath('')
    chooseEl('')
    limit(false)
    setPage(0)
  }
  function go(x: number) {
    setPage(x)
    if ((anchor.current?.getBoundingClientRect().top ?? 0) < 0)
      anchor.current?.scrollIntoView({ block: 'start' })
  }
  const directory = (
    <div className="directory-ui">
      <div className="hero-search">
        <Search size={17} />
        <input
          aria-label="搜索角色"
          placeholder={phone && replace ? '搜索' : '搜索角色或别名'}
          value={keyword}
          onChange={(e) => {
            search(e.target.value)
            setPage(0)
          }}
        />
        {keyword && (
          <button
            aria-label="清空搜索"
            onClick={() => {
              search('')
              setPage(0)
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      <button
        aria-label="仅看收藏"
        aria-pressed={only}
        className="show-favs"
        onClick={() => {
          limit(!only)
          setPage(0)
        }}
      >
        <Heart size={16} fill={only ? 'currentColor' : 'none'} />
        <span>收藏</span>
      </button>
      <label className="pick-order">
        <SlidersHorizontal size={15} />
        <select
          value={order}
          aria-label="角色排序"
          title={suggestions ? '优先补成已有阵容，其次参考与其他三位队员的搭配记录' : undefined}
          onChange={(e) => {
            sort(e.target.value)
            setPage(0)
          }}
        >
          {replace && <option value="relevance">可能你想选</option>}
          <option value="recent">最新上线</option>
          <option value="old">最早上线</option>
          <option value="rarity">星级优先</option>
          <option value="speed">基础速度</option>
        </select>
      </label>
    </div>
  )
  return (
    <div className={'hero-index' + (replace ? ' hero-compact' : '')} ref={anchor}>
      {!replace && (
        <div className="hero-title">
          <div>
            <h1>
              选择角色{' '}
              <small>
                {list.length} / {chars.length}
              </small>
            </h1>
            <p>查看推荐阵容、配装与强度评分</p>
          </div>
          {(element || path || keyword || only) && (
            <button
              type="button"
              className="hero-reset"
              aria-label="重置角色筛选"
              title="重置角色筛选"
              onClick={reset}
            >
              <RotateCcw size={14} />
              <span>重置筛选</span>
            </button>
          )}
          {directory}
          <button className="return-team" aria-label="当前队伍" onClick={resume}>
            <TeamFaces ids={cfg.team.map((m) => m.id)} size={32} />
            <span>当前队伍</span>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
      <section className="roster-tools" aria-label="筛选角色">
        <div className="roster-filters">
          {filters('属性', Object.keys(elements), element, chooseEl, ElementIcon)}
          {filters('命途', Object.keys(paths), path, choosePath, PathIcon)}
        </div>
        {replace && directory}
      </section>
      {suggestions && (
        <div className="replacement-guide">
          <TeamFaces ids={cfg.team.filter((_, i) => i !== slot).map((m) => m.id)} size={25} />
          <span>按与其余三人的搭配推荐</span>
          <Hint title="换人推荐依据">
            <p>
              优先显示能与留下的三人组成预设队或本期发现的角色，标记为「成队」。其次看同一套阵容中搭配过两人或一人的记录。
            </p>
            <p>
              同档优先考虑与更多队员有搭配记录的角色，再按共同出场的相对频率排序。相同四人只统计一次。换出者和已在队的角色放在最后。
            </p>
            <p>这里只衡量阵容相关性。要比较实际收益，可以在队伍页使用「队伍对比」。</p>
          </Hint>
        </div>
      )}
      <div className="roster-grid">
        {list.slice(n * count, (n + 1) * count).map((c) => {
          const active = cfg.team.findIndex((m) => identity(m.id) === identity(c.id))
          const locked = replace && active >= 0 && active !== slot
          const on = fav.includes(c.id)
          const complete = suggestions?.matching(c.id) === 3
          return (
            <div
              key={c.id}
              className={'portrait-tile tier-' + c.rarity}
              data-path={c.path}
              style={{ '--element': elementTone[c.element] } as CSSProperties}
            >
              <button
                type="button"
                className="hero-pick"
                disabled={locked || disabled}
                aria-label={c.name}
                title={complete ? '与其他三位队员能组成已有阵容' : c.name}
                data-complete={complete || undefined}
                onClick={() => (replace ? replace(c.id) : select(c.id))}
              >
                <div className="hero-art">
                  <span className="art-orbit" />
                  <span className="art-flare" aria-hidden>
                    ✦
                  </span>
                  <Avatar id={c.id} size={128} />
                  <span className="art-type">
                    <ElementIcon name={c.element} size={22} />
                  </span>
                  {complete && <span className="art-complete">成队</span>}
                  {locked ? (
                    <em>在队</em>
                  ) : (
                    <span className="art-stars">
                      {Array.from({ length: c.rarity }, (_, j) => (
                        <Star key={j} size={9} fill="currentColor" />
                      ))}
                    </span>
                  )}
                </div>
                <div className="art-name">
                  <PathIcon name={c.path} size={17} />
                  <span>{c.name}</span>
                </div>
              </button>
              {!replace && (
                <button
                  className="hero-fav"
                  type="button"
                  title={on ? '取消收藏' : '收藏'}
                  aria-label={(on ? '取消收藏' : '收藏') + c.name}
                  aria-pressed={on}
                  onClick={() => {
                    const next = on ? fav.filter((id) => id !== c.id) : [...fav, c.id]
                    star(next)
                    try {
                      localStorage.setItem(favorites, JSON.stringify(next))
                    } catch {}
                  }}
                >
                  <Heart size={15} fill={on ? 'currentColor' : 'none'} />
                </button>
              )}
            </div>
          )
        })}
      </div>
      {!list.length ? (
        <div className="hero-empty">
          <p>{only ? '没有符合条件的收藏角色' : '没有找到匹配的角色'}</p>
          <button className="secondary" onClick={reset}>
            清空筛选
          </button>
        </div>
      ) : (
        pages > 1 && (
          <div className="hero-pager" aria-label="角色分页" role="group">
            <span className="visually-hidden" aria-live="polite">
              第 {n + 1} 页，共 {pages} 页
            </span>
            <button aria-label="上一页" disabled={n === 0} onClick={() => go(n - 1)}>
              <ChevronLeft size={16} />
            </button>
            {Array.from({ length: shown }, (_, offset) => {
              const i = first + offset
              return (
                <button key={i} aria-current={n === i ? 'page' : undefined} onClick={() => go(i)}>
                  {i + 1}
                </button>
              )
            })}
            <button aria-label="下一页" disabled={n >= pages - 1} onClick={() => go(n + 1)}>
              <ChevronRight size={16} />
            </button>
          </div>
        )
      )}
      {target && apply && <Recommendations id={target} apply={apply} close={() => select('')} />}
    </div>
  )
}
