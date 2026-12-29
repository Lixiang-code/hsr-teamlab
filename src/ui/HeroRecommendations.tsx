import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ArrowRight, Shirt } from 'lucide-react'
import { heroPicks, type HeroPick, type HeroQuery } from '../engine/heroRecommendations'
import { type Config, character } from '../engine/model'
import { type Lineup } from '../engine/lineups'
import { loadSeason } from '../engine/seasonRanking'
import { type SeasonTarget } from '../engine/seasonTargets'
import { getStage } from '../engine/stages'
import { gradeStars } from '../engine/gradeStars'
import { chooseStars } from '../engine/gearChoices'
import { type BenchData, benchNames, groupTeams } from '../engine/teamBench'
import { styleNames, referenceFor, type StyleFilter } from '../engine/rush'
import { Avatar, Hint } from './Symbols'
import { Modal, fmt, stat } from './common'
import { useBoardRevision } from './LiveBoard'
import { activeList, activeSeasons } from './seasonOrder'
import { MemberMark, BudgetRules } from './TeamBudget'
import { RankGear, gearPage, lockBench, lockedParty, presetParty } from './RankGear'
import { recordMember } from './manualChanges'
import { RacePanel, TeamStyle } from './RacePanel'
import './hero-recommendations.css'

type Props = {
  id: string
  board: { scores?: BenchData; error: boolean; retry: () => void }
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
function initialStars(id: string) {
  try {
    const value = localStorage.getItem(storageKey(id))
    if (value && /^[0-6]$/.test(value)) return Number(value)
  } catch {
    /* 禁止本地存储时只在当前弹窗内登记。 */
  }
  return gradeStars(id, '高')
}

// 和攻略共用同一批发布数据。未加载完的其他期、其他节点不能混到新结果中。
function useRoutes(nodes: SeasonTarget[], revision: string, enabled: boolean) {
  const [result, put] = useState<{ nodes: SeasonTarget[]; revision: string; rows: Nodes }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let ignore = false
    Promise.allSettled(
      nodes.map(async (target) => ({ target, data: await loadSeason(target, revision) })),
    ).then((batch) => {
      if (!ignore)
        put({
          nodes,
          revision,
          rows: batch.flatMap((b) => (b.status === 'fulfilled' ? [b.value] : [])),
        })
    })
    return () => {
      ignore = true
    }
  }, [nodes, revision, enabled, attempt])
  const rows = result?.nodes === nodes && result.revision === revision ? result.rows : undefined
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
  if (kind === 'sprint')
    return {
      main: m.sprint.bestAV == null ? '未通关' : stat(m.sprint.bestAV) + ' 行动值',
      sub: benchNames[mode] + ' · 通关 ' + m.sprint.clear + '/' + samples,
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
  board: Props['board']
  children?: React.ReactNode
}) {
  const [details, show] = useState(false)
  const { line, tier, stage, roles, row, target, score } = pick
  const locked = useMemo(() => (score ? lockBench(line, tier) : undefined), [score, line, tier])
  const { main, sub } = metric(pick, kind)
  const proxy = stars >= 3 && stars <= 5
  const title = line.team.map((id) => character(id).name).join(' / ')
  function load(which = stage, cfg?: Config, compare = false) {
    const party =
      cfg ??
      (locked
        ? lockedParty(line, tier, which, locked)
        : presetParty({ ...line, roles }, tier, stage, row?.choice))
    const chosen = proxy
      ? {
          ...party,
          team: party.team.map((m) =>
            m.id === hero ? recordMember(m, chooseStars(m, stars), ['eidolon']) : m,
          ),
        }
      : party
    apply(line, tier, which, hero, compare, chosen)
  }
  const choice = row?.choice && getStage(stage)?.choices?.find((x) => x.key === row.choice)?.name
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
              {tierName[tier]}
              <TeamStyle line={line} />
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
            onClick={() => show(!details)}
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
                {proxy ? ' · 参考 2 魂，载入 ' + stars + ' 魂' : ''}
                <br />
                {title}
              </>,
              row.choice,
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
          <RacePanel
            targetsOnly
            row={score}
            tier={tier}
            kind={kind}
            initialMode={pick.mode}
            locked={locked}
            hero={hero}
            line={line}
            reference={referenceFor(line)}
            rival={line.vs ? board.scores?.rows.find((s) => s.id === line.vs) : undefined}
            action={load}
            compare={(s) => load(s, undefined, true)}
          />
        </div>
      )}
    </article>
  )
}

export function Recommendations({ id, board, apply, close }: Props) {
  const revision = useBoardRevision()
  const seasons = activeSeasons()
  const [stars, register] = useState(() => initialStars(id))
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
  const { rows, retry } = useRoutes(nodes, revision, kind === 'season')
  const selectedMode = mode ?? seasons[0].index
  const scores = board.scores
  const picks = useMemo(() => {
    if (kind === 'season') return rows && heroPicks(id, stars, style, { kind, nodes: rows })
    return scores && heroPicks(id, stars, style, { kind, data: scores, mode: selectedMode })
  }, [id, stars, style, kind, rows, scores, selectedMode])
  const byId = new Map(picks?.map((p) => [p.line.id, p]))
  const families = groupTeams(id, picks?.map((p) => p.line) ?? [])
  const ordered = flat ? (picks?.map(({ line }) => ({ options: [line] })) ?? []) : families
  const partial = kind === 'season' && rows && rows.length < nodes.length
  const failed = kind === 'season' ? partial : board.error
  const proxy = stars >= 3 && stars <= 5
  const selected = kind === 'season' ? scope : String(selectedMode)
  const key = [revision, kind, selected, stars, style, flat].join('/')
  return (
    <Modal title={character(id).name + ' · 推荐队伍'} wide className="hr-modal" close={close}>
      <div className="hr-controls">
        <div className="hr-levels" role="group" aria-label="登记星魂">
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
        <select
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
          {proxy
            ? '参考 2 魂 · 载入 ' + stars + ' 魂'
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
            登记的星魂保存在本机。3 至 5 魂按 2 魂搜索，展示 2
            魂实测，载入时换回登记星魂。其余星魂只展示本人星魂匹配的队伍。
          </p>
          <p>
            从最新发布的四档正式成绩中筛选，包含本期发现。同队只留成绩最好的一套。虚构、末日看最高分，混沌看最少耗轮和行动值，仲裁看最快通关。可按分路单独查看。
          </p>
          <p>
            输出比较前 300
            行动值均伤，综合模式以混沌靶星魂匹配并载入。速通按最快通关记录，未通关时参考输出。点击头像区载入阵容，展开派生可看相近搭配。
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
            该条件下暂无{proxy ? 2 : stars}魂实测阵容，可换星魂、玩法或队伍类型。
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
