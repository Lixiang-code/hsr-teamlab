import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Trophy,
  UsersRound,
  UserRound,
} from 'lucide-react'
import {
  buildLeaderboard,
  compareTeams,
  visiblePeers,
  type BoardOptions,
  type BoardTeam,
  type BoardGroup,
} from '../engine/leaderboard'
import { roleRankings, roleTitles, type Role, type RoleHero } from '../engine/roleRankings'
import { character, type Config } from '../engine/model'
import { benchOutfit, lockBench, lockedParty, type LockedBench } from './RankGear'
import { OptimisticFit } from './BenchFits'
import { BudgetRules, BudgetNote, BudgetTag } from './TeamBudget'
import { rankedEntries } from '../engine/boardVariants'
import { lineupById, type Lineup } from '../engine/lineups'
import { RankMemberSearch, type FocusMember } from './RankMemberSearch'
import {
  benchGrades,
  benchNames,
  benchModes,
  sprintModes,
  boardTiers,
  benchSamples,
  type BenchData,
  type TierMark,
} from '../engine/teamBench'
import { bestRace, styleNames, trialStage, type StyleFilter } from '../engine/rush'
import { GradePicker, RecommendationRow, TeamFaces, useScores } from './HeroIndex'
import { TeamStyle } from './RacePanel'
import { Avatar, Hint, Traits, paths, elements } from './Symbols'
import { fmt, stat, Modal } from './common'
import {
  RankToggle,
  matchesTeam,
  teamTerms,
  normalizeSearch,
  matchesMember,
  matchesSelected,
  readSelected,
  writeSelected,
} from './RankingFilters'
import { neutralSources, neutralStages, modeNames } from '../engine/stages'
import { CalibrationCheck } from './CalibrationCheck'
import { keepFilterPosition } from './RankingFilters'
import { SeasonTabs } from './SeasonTabs'
import { activeSeasons } from './seasonOrder'
import { LiveBoard } from './LiveBoard'
import { rememberQuery } from './sectionHistory'
import './leaderboard.css'
import './leaderboard-peers.css'
import './role-rankings.css'
import './optimistic-rank.css'

const sorts = { output: '输出分', sprint: '速通' }
type RankKind = keyof typeof sorts
type Filters = Omit<BoardOptions, 'kind'> & {
  kind: RankKind
  followLatest?: boolean
  heroes: boolean
  role: Role
  absolute: boolean
  breadth: boolean
  optimistic: boolean
  review: boolean
  members?: FocusMember[]
  keyword: string
  trait: string
  page: number
}
const defaults: Filters = {
  heroes: false,
  role: 'damage',
  absolute: false,
  breadth: false,
  optimistic: false,
  review: false,
  keyword: '',
  trait: '',
  page: 0,
  tier: 1,
  mode: -1,
  kind: 'output',
  style: 'all',
}
const traits = [...Object.keys(paths), ...Object.keys(elements)]
const pageSize = 10
function readFilters(): Filters {
  const q = new URLSearchParams(location.search)
  const kind = (Object.keys(sorts) as RankKind[]).find((k) => k === q.get('kind')) ?? defaults.kind
  // 旧实关链接的 0/1 指上下半，不能当成混沌靶或虚构靶。
  const mode = q.get('kind') === 'pressure' ? -1 : Number(q.get('mode') || NaN)
  const explicit = mode === -1 || (Number.isInteger(mode) && !!benchNames[mode])
  const page = Number(q.get('page'))
  return {
    kind,
    optimistic: q.get('optimistic') === '1',
    review: q.get('optimistic') === '1' && q.get('review') === '1',
    absolute: q.get('absolute') === '1',
    heroes: q.get('list') === 'heroes',
    role: (Object.keys(roleTitles) as Role[]).find((k) => k === q.get('role')) ?? 'damage',
    breadth: q.get('order') === 'breadth',
    keyword: q.get('q') ?? '',
    members: readSelected(q, 'member', q.get('list') === 'heroes' ? 1 : 4),
    trait: traits.find((t) => t === q.get('trait')) ?? '',
    mode: explicit ? mode : activeSeasons()[0].index,
    followLatest: !explicit,
    style: (Object.keys(styleNames) as StyleFilter[]).find((k) => k === q.get('style')) ?? 'all',
    tier: boardTiers.find((t) => String(t) === q.get('tier')) ?? defaults.tier,
    page: Number.isSafeInteger(page) && page > 0 ? page - 1 : 0,
  }
}
function remember(f: Filters) {
  const url = new URL(location.href)
  url.search = '?view=rank'
  const q = url.searchParams
  if (f.absolute && !f.heroes) q.set('absolute', '1')
  if (f.optimistic) q.set('optimistic', '1')
  if (f.optimistic && f.review) q.set('review', '1')
  if (f.heroes) q.set('list', 'heroes')
  if (f.heroes && f.role !== 'damage') q.set('role', f.role)
  if (f.breadth && f.heroes) q.set('order', 'breadth')
  writeSelected(q, f.members)
  if (f.keyword) q.set('q', f.keyword)
  if (f.trait && f.heroes) q.set('trait', f.trait)
  if (f.page) q.set('page', String(f.page + 1))
  q.set('mode', String(f.mode))
  for (const k of ['tier', 'kind', 'style'] as const) if (f[k] !== defaults[k]) q.set(k, String(f[k]))
  rememberQuery(12, url)
}
function TargetNotes() {
  return (
    <details className="rk-targets">
      <summary>查看假想敌的样本与面板</summary>
      <p>
        各玩法用固定参考队对照当期高难节点，校准通用靶。输出与速通共用同一套等效面板，总生命含后备。
      </p>
      {neutralStages.map((s) => {
        const sources = neutralSources(s.mode)
        const season = sources[0]?.peak?.title ?? sources[0]?.name.split(' · ')[0]
        const hp = [...s.waves.flat(), ...(s.reserves?.flat() ?? [])].reduce((sum, x) => sum + x.hp, 0)
        return (
          <div key={s.id}>
            <p>
              <b>
                {modeNames[s.mode]} · {season}
              </b>{' '}
              · 总生命 {fmt(hp)}
              <br />
              {sources.length} 个校准节点 · Lv.{s.level} · {s.waves.length} 波
            </p>
            <CalibrationCheck stage={s} />
          </div>
        )
      })}
      <p>
        每波由卡芙卡领队，保留触电、扩散和群攻，言灵改为单攻，移除专属冻结抵抗。全弱点、零基础抗性，不带赛期增益。末日另有通用击破窗口。
      </p>
      <p>
        游戏换期后需重新校准并发布榜单。王棋只按普通难度校准，绝境可在「挑战 → 通用假想敌」单独试跑。
      </p>
    </details>
  )
}
function RankingHelp() {
  return (
    <Hint title="排行榜怎么算">
      <BudgetRules />
      <p>
        每套预设按所选档位独立推演。低配对应基础档，顶配使用极高档遗器。各环境最多 6
        场拟合自动，榜单只读预先算好的结果。
      </p>
      <p>
        <b>输出分</b>　末波最后一敌锁血，按前 300 行动值
        均伤换算分数。综合分取四个玩法分数的等权平均，按未取整值排名。
      </p>
      <p>
        <b>速通</b>　相同面板，所有敌人都可击杀。按 300 行动值
        内最快通关记录排名，未通过时参考输出分。实际关卡请看「本期攻略」。
      </p>
      <p>
        <b>乐观预估</b>　沿用各靶的正式上榜配装和评分基准，固定用首场样本号，每靶只试算 1 场。
        对依赖暴击的配装增加 5 个百分点的暴击率，部分随机效果按有利结果处理。保留实际装备与生命限制。
        只收录四个环境的输出和速通都已试算的队伍。
      </p>
      <p>
        <b>待复查</b>　乐观输出低于常规均伤，或乐观速通表现落后于常规最佳。
        综合时标出所选榜单任一环境落后的队伍。单场仍受随机性和行动顺序影响，乐观结果无法保证达到，也未必是上限。
        载入队伍按常规规则重新推演。
      </p>
      <TargetNotes />
      <p>
        <b>分金方案</b>
        　分金变体严格胜出时，代表队显示最优变体，点「查看原配」可对照或载入原分配。默认只给代表队排名。搜索时两套实装分别匹配、排序。绝对排名计入收起的原配和派生队。角色榜按同一组搭配计数。
      </p>
      <p>
        <b>队伍榜</b>
        　按成绩从高到低处理。与已有代表队共享至少两名角色就归入派生，优先归给共同成员更多的队，再看代表排名。只和代表比，派生不再吸收其他队。不同形态分开计算。派生队的分差和均伤变化都相对本组代表队。
      </p>
      <p>
        <b>输出榜</b>　按整队成绩排名。个人伤害占四人可归属伤害至少
        25%，不低于最高一人的一半，且达到同靶前百队最高伤害成员中位数的
        10%。同一角色可以在不同队伍、不同定位上榜。强队线仍取代表队前四分之一。
      </p>
      <p>
        <b>辅助榜与盾奶榜</b>
        　按入选前百队的次数排序，次数相同并列，新角色靠前。包含换人派生队，同一四人只取成绩最好的一套。队伍类型筛选先于取前百，角色搜索不会改变分母。选用率仅反映模拟阵容，未完成定位的队伍暂不计入分母。
      </p>
      <p>
        三榜独立判定，同队成员可兼任多种职责。辅助需有能服务队友的增益、减益或机制联动。专职或明确辅助配装需有队友造成伤害，其他兼任者需有至少一名队友贡献
        20% 的队内伤害。本人伤害高也可计入。
      </p>
      <p>
        盾奶按实际保护独立判定，可兼任输出。须有持续保护能力，对其他角色的有效治疗、净新增护盾和实际分摊合计至少占全队四分之一。门槛取同靶前百队中有保护量的队内最高值中位数的
        15%，最低 600，最高 1,800。自疗、溢出治疗、重复刷同量护盾不计。
      </p>
      <p>
        四靶综合逐靶判定，至少两个靶满足同一职责。速通用最快通关场，未补齐时暂用已测样本均值。定位复核不改变原有队伍成绩。
      </p>
      <p>
        搜索队名或队员时，命中阵容逐队列出。默认在筛选结果内排名。勾选「绝对排名」后，按所选档位、环境和排行依据下的全部队伍排名，包含派生阵容。搜索或筛选队伍类型时保留全榜名次。角色搜索和属性、命途筛选保留原名次。综合输出载入混沌评分靶，最快单靶载入对应成绩的速通靶。点队名可查看分项和配装。
      </p>
    </Hint>
  )
}

type Actions = {
  absoluteRanks?: Map<string, number>
  searching: boolean
  filter: Filters
  open: (team: BoardTeam, hero?: string) => void
  load: (team: BoardTeam, hero?: string) => void
}
// 局部替换活动档位，沿用正式标尺。未完成的行不参与分类、派生、角色强队线和绝对名次。
function optimisticScores(data: BenchData, tier: number): BenchData {
  const rows = data.rows.flatMap((row) => {
    const estimate = row.tiers[tier].optimistic
    if (
      !estimate ||
      estimate.modes?.length !== benchModes.length ||
      !benchModes.every((_, i) => {
        const m = estimate.modes[i]
        return Number.isFinite(m?.front) && Number.isFinite(m?.sprint?.clear)
      })
    )
      return []
    const tiers = row.tiers.slice()
    tiers[tier] = estimate
    return [{ ...row, tiers }]
  })
  return { ...data, rows }
}
function reviewCount(mark: TierMark, kind: RankKind, mode: number) {
  const stages = kind === 'sprint' ? sprintModes : benchModes
  return stages.filter((stage, i) => (mode < 0 || mode === i) && mark.optimisticBelow?.includes(stage))
    .length
}
function valueLabel({ kind, mode }: Filters) {
  return kind === 'sprint' ? '最快通关' : (mode < 0 ? '综合' : benchNames[mode]) + '分'
}
function meanDamage(team: BoardTeam, { tier, mode }: Filters) {
  const { modes } = team.row.tiers[tier]
  return mode < 0 ? modes.reduce((s, m) => s + m.front, 0) / modes.length : modes[mode].front
}
function DamageChange({ team, lead, filter }: { team: BoardTeam; lead: BoardTeam; filter: Filters }) {
  const original = meanDamage(lead, filter)
  if (!original) return null
  const ratio = (meanDamage(team, filter) / original - 1) * 100
  return <span>均伤 {Math.abs(ratio) < 0.05 ? '≈ 0' : (ratio > 0 ? '+' : '') + stat(ratio)}%</span>
}
function Measure({ team, filter, base }: { team: BoardTeam; filter: Filters; base?: BoardTeam }) {
  const { kind, mode, tier } = filter
  const t = team.row.tiers[tier]
  const below = filter.optimistic ? reviewCount(t, kind, mode) : 0
  const note = filter.optimistic && (
    <small className="rk-opt-note" data-below={below > 0}>
      乐观{below > 0 && ' · 待复查' + (mode < 0 ? ' ' + below + ' 项' : '')}
    </small>
  )
  if (kind === 'output') {
    const ns = (mode < 0 ? t.modes : [t.modes[mode]]).map((m) => m.samples ?? benchSamples)
    const n =
      Math.min(...ns) === Math.max(...ns) ? String(ns[0]) : Math.min(...ns) + '–' + Math.max(...ns)
    const damage = meanDamage(team, filter)
    const delta = base ? team.score - base.score : 0
    return (
      <div className="rk-value">
        <strong>
          {stat(team.score)}
          {base && <small>{Math.abs(delta) < 0.05 ? '≈ 0' : stat(delta)}</small>}
        </strong>
        <span>
          <span className="rk-mobile">300 行动值 </span>
          {fmt(damage)}
        </span>
        {t.pending && <small className="pending-kit">待更新 · {n} 场</small>}
        {note}
      </div>
    )
  }
  const { index, trial } = bestRace(t, mode, kind)
  const time = trial.bestAV
  const done = time != null
  return (
    <div className="rk-value rk-time">
      <strong>
        {done ? (
          <>
            {stat(time)} <small>行动值</small>
          </>
        ) : (
          stat(team.score) + ' 分'
        )}
      </strong>
      <span>
        {mode < 0 && benchNames[index] + ' · '}
        {done
          ? filter.optimistic
            ? '单场通关'
            : '通关 ' + trial.clear + '/' + (trial.samples ?? benchSamples)
          : '未过 · 输出分'}
      </span>
      {t.pending && <small className="pending-kit">待更新</small>}
      {note}
    </div>
  )
}
function variantLabel(team: BoardTeam) {
  return team.row.variant === 'gold' ? '金数分配变体' : team.row.variant === 'base' ? '原分配' : ''
}
function Identity({
  team,
  hero,
  base,
  actions,
}: {
  team: BoardTeam
  hero?: string
  base?: BoardTeam
  actions: Actions
}) {
  const { line } = team
  const { tier, kind, mode } = actions.filter
  const stage = trialStage(kind, mode, team.row.tiers[tier])
  const roles = benchOutfit(line, tier, stage)
  const names = (ids: string[]) => ids.map((id) => character(id).name).join(' / ')
  const changes =
    base &&
    [
      names(base.line.team.filter((id) => !line.team.includes(id))),
      names(line.team.filter((id) => !base.line.team.includes(id))),
    ].join(' → ')
  return (
    <button
      type="button"
      className="rk-identity"
      onClick={() => actions.open(team, hero)}
      aria-label={['查看分项', line.name, variantLabel(team)].filter(Boolean).join(' ')}
    >
      <TeamFaces
        ids={line.team}
        size={38}
        outfit={{ line, tier, roles }}
        muted={base ? line.team.filter((id) => base.line.team.includes(id)) : []}
      />
      <span className="rk-names">
        <span>
          <b>{line.name}</b>
          <TeamStyle line={line} />
          {team.row.variant && (
            <span className="rk-allocation" data-kind={team.row.variant}>
              {variantLabel(team)}
            </span>
          )}
          {line.ex?.length ? <em>奇缘</em> : null}
        </span>
        <small>{changes ?? names(line.team)}</small>
        <BudgetTag line={line} tier={tier} roles={roles} compact />
      </span>
    </button>
  )
}
function LoadButton({ team, hero, actions }: { team: BoardTeam; hero?: string; actions: Actions }) {
  return (
    <button
      type="button"
      className="rk-load"
      aria-label={['载入队伍', team.line.name, variantLabel(team)].filter(Boolean).join(' ')}
      onClick={() => actions.load(team, hero)}
    >
      载入
      <ArrowRight size={14} />
    </button>
  )
}

function TeamRow({
  group,
  rank,
  hero,
  actions,
}: {
  group: BoardGroup & { peer?: BoardTeam }
  rank?: number
  hero?: string
  actions: Actions
}) {
  const { lead, peer, variants } = group
  const [expanded, show] = useState(false)
  const [originalOpen, showOriginal] = useState(false)
  const peerRank = peer && actions.absoluteRanks?.get(peer.line.id)
  const title = lead.line.name
  return (
    <div className="rk-group">
      <div className="rk-line" data-lineup={lead.line.id} data-variant={lead.row.variant}>
        <span className="rk-position" data-pos={rank}>
          {rank ?? <CornerDownRight size={15} />}
        </span>
        <Identity team={lead} hero={hero} actions={actions} />
        <Measure team={lead} filter={actions.filter} />
        {!actions.searching && (
          <div className="rk-options">
            {peer && (
              <button
                type="button"
                className="rk-original"
                aria-expanded={originalOpen}
                aria-label={(originalOpen ? '收起原配 ' : '查看原配 ') + title}
                onClick={() => showOriginal((v) => !v)}
              >
                {originalOpen ? '收起原配' : '查看原配'}
                <ChevronDown size={13} />
              </button>
            )}
            {variants.length > 0 ? (
              <button
                type="button"
                className="rk-expand"
                aria-expanded={expanded}
                aria-label={title + ' 派生 ' + variants.length}
                onClick={() => show(!expanded)}
              >
                派生 {variants.length}
                <ChevronDown size={14} />
              </button>
            ) : (
              !peer && <span className="rk-none">—</span>
            )}
          </div>
        )}
        <LoadButton team={lead} hero={hero} actions={actions} />
      </div>
      {peer && originalOpen && (
        <div className="rk-line rk-peer" data-lineup={peer.line.id} data-variant={peer.row.variant}>
          <span className="rk-position" data-pos={peerRank}>
            {peerRank ?? <CornerDownRight size={15} />}
          </span>
          <Identity team={peer} hero={hero} actions={actions} />
          <Measure team={peer} filter={actions.filter} />
          <small className="rk-overlap">同一阵容</small>
          <LoadButton team={peer} hero={hero} actions={actions} />
        </div>
      )}
      {expanded && (
        <div className="rk-derived" role="region" aria-label={title + ' 的派生队伍'} tabIndex={0}>
          {variants.map((team) => (
            <div
              className="rk-line"
              key={team.line.id}
              data-lineup={team.line.id}
              data-variant={team.row.variant}
            >
              <span className="rk-position" data-pos={actions.absoluteRanks?.get(team.line.id)}>
                {actions.absoluteRanks?.get(team.line.id) ?? <CornerDownRight size={14} />}
              </span>
              <Identity team={team} hero={hero} base={lead} actions={actions} />
              <Measure team={team} base={lead} filter={actions.filter} />
              <small className="rk-overlap">
                相同 {team.line.team.filter((id) => lead.line.team.includes(id)).length} 人
                {actions.filter.kind === 'output' && (
                  <DamageChange team={team} lead={lead} filter={actions.filter} />
                )}
              </small>
              <LoadButton team={team} hero={hero} actions={actions} />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
function HeroRow({
  hero,
  rank,
  actions,
  pool,
}: {
  hero: RoleHero
  rank: number
  actions: Actions
  pool: number
}) {
  const [expanded, show] = useState(false)
  const { id, groups, strong } = hero
  const name = character(id).name
  const best = groups[0].lead
  const role = actions.filter.role
  const { proof, uses } = hero
  const usage = role !== 'damage'
  const metric =
    role === 'damage'
      ? '个人占比 ' + stat(proof.share * 100) + '%'
      : role === 'sustain'
        ? '对队友保护 ' + fmt(proof.protection)
        : proof.reason
  return (
    <div className="rk-group" data-role={role} data-hero={id}>
      <div className="rk-line rk-hero">
        <span className="rk-position" data-pos={rank}>
          {rank}
        </span>
        <button className="rk-person" aria-expanded={expanded} onClick={() => show(!expanded)}>
          <Avatar id={id} size={43} />
          <span>
            <b>{name}</b>
            <Traits id={id} />
          </span>
        </button>
        <div className="rk-role-team">
          <Identity team={best} hero={id} actions={actions} />
          <small className="rk-proof">
            {metric}
            {proof.targets > 1 && ' · ' + proof.matches + '/4 靶'}
            {proof.partial && ' · 初测'}
          </small>
        </div>
        <Measure team={best} filter={actions.filter} />
        {usage ? (
          <span className="rk-usage" data-uses={uses} data-pool={pool}>
            <b>{stat((100 * uses) / pool)}%</b>
            <small>
              {uses} / {pool} 队
            </small>
          </span>
        ) : (
          <span className="rk-strong">
            <b>{strong}</b>
            <small> / {groups.length}</small>
          </span>
        )}
        <button
          type="button"
          className="rk-expand"
          aria-expanded={expanded}
          aria-label={name + ' 的搭配'}
          onClick={() => show(!expanded)}
        >
          搭配
          <ChevronDown size={14} />
        </button>
      </div>
      {expanded && (
        <section className="rk-combos" aria-label={name + ' 的搭配'}>
          <small>
            {name} ·{' '}
            {usage
              ? '入选 ' + uses + ' 队，归为 ' + groups.length + ' 组搭配'
              : groups.length + ' 组搭配，其中 ' + strong + ' 组达到强队线'}
            {' · 最佳队伍实测 ' + proof.samples + ' 场'}
            {role === 'damage' ? ' · 个人伤害 ' + fmt(proof.amount) : ' · ' + proof.reason}
            {proof.partial && ' · 样本补测中'}
          </small>
          {visiblePeers(groups, compareTeams).groups.map((group) => (
            <TeamRow key={group.lead.line.id} group={group} hero={id} actions={actions} />
          ))}
        </section>
      )}
    </div>
  )
}

type Apply = (
  l: Lineup,
  tier: number,
  stage: string,
  hero: string,
  compare?: boolean,
  cfg?: Config,
) => void
export function Leaderboard({ apply }: { apply: Apply }) {
  const { scores, error, retry } = useScores(true)
  const [selection, set] = useState(readFilters)
  const latest = activeSeasons()[0].index
  const filter = useMemo(
    () => (selection.followLatest ? { ...selection, mode: latest } : selection),
    [selection, latest],
  )
  const [detail, inspect] = useState<{
    team: BoardTeam
    hero?: string
    locked: LockedBench
    rival?: BoardTeam['row']
    official?: TierMark
  }>()
  const root = useRef<HTMLDivElement>(null)
  const { tier, mode, kind, style, heroes, role, breadth, keyword, trait, optimistic, review } = filter
  const usage = heroes && role !== 'damage'
  const query = normalizeSearch(keyword)
  const terms = teamTerms(heroes ? '' : keyword)
  const members = filter.members
  const searching = !heroes && (terms.length > 0 || !!members?.length)
  const absolute = !heroes && filter.absolute
  const ranked = useMemo(() => {
    if (!scores) return
    if (optimistic) return optimisticScores(scores, tier)
    return { ...scores, rows: rankedEntries(scores, tier, kind, mode) }
  }, [scores, optimistic, tier, kind, mode])
  const full = useMemo(() => {
    if (!ranked) return
    const candidates = ranked.rows.flatMap(({ id }) => {
      const line = lineupById.get(id)
      return line ? [line] : []
    })
    return buildLeaderboard(ranked, { tier, mode, style, kind }, candidates)
  }, [ranked, tier, mode, style, kind])
  const board = useMemo(() => {
    if (!ranked || !full || !review) return full
    const lines = full.ordered
      .filter((t) => reviewCount(t.row.tiers[tier], kind, mode))
      .map((t) => t.line)
    return buildLeaderboard(ranked, { tier, mode, style, kind }, lines)
  }, [ranked, full, review, tier, mode, style, kind])
  const eligible = (team: BoardTeam) => {
    if (!members?.length) return true
    if (!members.every((m) => team.line.team.includes(m.id))) return false
    const roles = benchOutfit(team.line, tier, trialStage(kind, mode, team.row.tiers[tier]))
    return matchesSelected(team.line, members, benchGrades[tier], roles)
  }
  const hits = searching
    ? board?.ordered.filter((team) => matchesTeam(team.line, terms) && eligible(team))
    : undefined
  const member = members?.[0]
  const roles = useMemo(
    () =>
      heroes && board
        ? roleRankings(board.ordered, { tier, mode, kind, role, breadth, member }, board.cutoff)
        : undefined,
    [heroes, board, tier, mode, kind, role, breadth, member],
  )
  const { groups, ranks, peerCount } = visiblePeers(
    hits?.map((lead) => ({ lead, variants: [] })) ?? board?.teams ?? [],
    compareTeams,
  )
  const visibleHeroes = (roles?.rows ?? []).filter(({ hero }) => {
    const c = character(hero.id)
    return (
      (!members?.length || members[0].id === hero.id) &&
      (!trait || c.path === trait || c.element === trait) &&
      matchesMember(hero.id, query)
    )
  })
  const total = heroes ? visibleHeroes.length : groups.length
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(filter.page, pages - 1)
  const start = page * pageSize
  const change = (patch: Partial<Filters>) =>
    set((old) => ({ ...old, page: 0, ...patch, followLatest: patch.mode == null && old.followLatest }))
  useLayoutEffect(() => {
    remember(filter)
  }, [filter])
  function go(to: number) {
    change({ page: to })
    root.current?.scrollIntoView({ block: 'start' })
  }
  const load = (team: BoardTeam, hero?: string, stage?: string, compare?: boolean, frozen?: Config) => {
    const stageId = stage ?? trialStage(kind, mode, team.row.tiers[tier])
    const exact =
      frozen ??
      (detail?.team === team ? lockedParty(team.line, tier, stageId, detail.locked) : undefined)
    inspect(undefined)
    apply(team.line, tier, stageId, hero ?? team.line.team[0], compare, exact)
  }
  const actions: Actions = {
    filter,
    load,
    searching,
    absoluteRanks: absolute ? full?.absoluteRanks : undefined,
    open: (team, hero) =>
      inspect({
        team,
        hero,
        locked: lockBench(team.line, tier),
        rival: optimistic ? undefined : scores?.rows.find((r) => r.id === team.line.vs),
        official: optimistic ? scores?.rows.find((r) => r.id === team.line.id)?.tiers[tier] : undefined,
      }),
  }
  const secondary =
    kind === 'output'
      ? mode < 0
        ? '四靶均伤 · 300 行动值'
        : optimistic
          ? '单场 · 300 行动值'
          : '均伤 · 300 行动值'
      : optimistic
        ? '速通靶 · 单场'
        : '所在节点 · 通关场次'
  return (
    <div className="rk" ref={root} onChangeCapture={keepFilterPosition}>
      <div className="rk-title">
        <div>
          <h1>
            <Trophy size={24} />
            排行榜 <RankingHelp />
          </h1>
          <p>
            {heroes
              ? usage
                ? '统计前 100 支不同队伍中的入选次数，包含换人派生队，同队分金只计一次。'
                : '按角色实际承担的输出筛选，按所在队伍的最佳成绩排名。'
              : absolute
                ? '全榜计入派生队。搜索或筛选队伍类型时保留全榜名次。'
                : '按当前筛选结果排名。搜索时逐队列出所有匹配的阵容。'}
          </p>
        </div>
        <div className="rk-actions">
          <div className="rk-switch" role="group" aria-label="榜单类型">
            <button
              type="button"
              aria-pressed={!heroes}
              onClick={() => heroes && change({ heroes: false, keyword: '', members: [] })}
            >
              <UsersRound size={17} />
              队伍榜
            </button>
            <button
              type="button"
              aria-pressed={heroes}
              onClick={() => !heroes && change({ heroes: true, keyword: '', members: [] })}
            >
              <UserRound size={17} />
              角色榜
            </button>
          </div>
        </div>
      </div>
      {heroes && (
        <div className="rk-role-tabs" role="group" aria-label="角色定位">
          {(Object.keys(roleTitles) as Role[]).map((k) => (
            <button type="button" key={k} aria-pressed={role === k} onClick={() => change({ role: k })}>
              {roleTitles[k]}
            </button>
          ))}
        </div>
      )}
      <LiveBoard />
      <div className="rk-filters">
        <SeasonTabs
          label="排行环境"
          mode={neutralStages[mode]?.mode}
          choose={(_, mode) => change({ mode })}
        >
          <button
            type="button"
            data-mode="all"
            aria-pressed={mode === -1}
            onClick={() => change({ mode: -1 })}
          >
            {kind === 'sprint' ? '最快单靶' : '四靶综合'}
          </button>
        </SeasonTabs>
        <GradePicker four tier={tier} change={(tier) => change({ tier })} />
        <div className="race-tabs" role="group" aria-label="排行依据">
          {(Object.keys(sorts) as RankKind[]).map((k) => (
            <button type="button" key={k} aria-pressed={kind === k} onClick={() => change({ kind: k })}>
              {sorts[k]}
            </button>
          ))}
        </div>
        <select
          aria-label="队伍类型"
          value={style}
          onChange={(e) => change({ style: e.target.value as StyleFilter })}
        >
          {(Object.keys(styleNames) as StyleFilter[]).map((k) => (
            <option value={k} key={k}>
              {k === 'all' ? '全部队伍' : styleNames[k]}
            </option>
          ))}
        </select>
        <RankMemberSearch
          keyword={keyword}
          selected={members ?? []}
          single={heroes}
          label={heroes ? '搜索榜单角色' : '搜索阵容或队员'}
          placeholder={heroes ? '搜索并选定角色' : '搜队名或选角色，按星魂筛选'}
          onChange={(keyword, members) => change({ keyword, members })}
        />
      </div>
      <div className="tb-strip rk-opt-strip">
        <div className="rk-opt-controls">
          <label className="rk-opt-switch">
            <input
              type="checkbox"
              checked={optimistic}
              onChange={(e) => change({ optimistic: e.target.checked, review: false })}
            />
            乐观预估
          </label>
          {optimistic && (
            <label className="rk-opt-switch">
              <input
                type="checkbox"
                checked={review}
                onChange={(e) => change({ review: e.target.checked })}
              />
              仅看待复查
            </label>
          )}
        </div>
        {optimistic && ranked && scores && (
          <small className="rk-opt-coverage" role="status">
            本档已试算 {ranked.rows.length}/{scores.rows.length} 队 · 正式配装 · 每靶 1 场
          </small>
        )}
        <BudgetNote tier={tier} />
        {mode < 0 && kind === 'output' && <small>四靶分别选装，下方显示载入时的混沌靶方案。</small>}
      </div>
      {error ? (
        <div className="warning" role="alert">
          未能读取预设评分。
          <button className="link" onClick={retry}>
            重试
          </button>
        </div>
      ) : !board ? (
        <p role="status">正在读取评分…</p>
      ) : (
        <>
          <div className="rk-summary">
            <div aria-live="polite">
              {heroes ? (
                <>
                  <b>{total}</b> 名角色 <span>·</span> {usage ? '模拟选用率' : '整队成绩'}{' '}
                  <span>·</span>
                  {usage ? '已判定 ' : '定位覆盖 '}
                  {roles?.ready} / {roles?.expected} {usage ? '队' : '套'}
                  {!!roles?.partial && (
                    <>
                      {' '}
                      <span>·</span> {roles.partial} {usage ? '队' : '套'}初测
                    </>
                  )}
                  {!usage && board.cutoff && (
                    <>
                      {' '}
                      <span>·</span> 强队线{' '}
                      {kind === 'output' ? stat(board.cutoff.score) + ' 分' : '前 25%'}
                    </>
                  )}
                </>
              ) : searching ? (
                <>
                  匹配 <b>{total}</b> {hits?.some((team) => team.row.variant) ? '套方案' : '支队伍'}{' '}
                  <span>·</span> 已含派生队
                </>
              ) : (
                <>
                  <b>{board.teams.length}</b> 支代表队 <span>·</span>{' '}
                  {peerCount > 0 && (
                    <>
                      {peerCount} 组双方案 <span>·</span>{' '}
                    </>
                  )}
                  {board.count - board.teams.length - peerCount} 套派生 <span>·</span> 共 {board.count}{' '}
                  套{peerCount ? '方案' : '预设'}
                </>
              )}
            </div>
            {!heroes && (
              <RankToggle checked={absolute} onChange={(absolute) => change({ absolute, page })} />
            )}
            {heroes ? (
              <div className="rk-extra">
                {!usage && (
                  <select
                    aria-label="角色排序"
                    value={breadth ? 'breadth' : 'best'}
                    onChange={(e) => change({ breadth: e.target.value === 'breadth' })}
                  >
                    <option value="best">最佳成绩优先</option>
                    <option value="breadth">强队数优先</option>
                  </select>
                )}
                <select
                  aria-label="命途或属性"
                  value={trait}
                  onChange={(e) => change({ trait: e.target.value })}
                >
                  <option value="">全部角色</option>
                  <optgroup label="命途">
                    {Object.keys(paths).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </optgroup>
                  <optgroup label="属性">
                    {Object.keys(elements).map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </optgroup>
                </select>
              </div>
            ) : (
              <small>
                {kind === 'sprint' ? '速通靶 · 300 行动值内清场' : '评分靶 · 前 300 行动值'}
                {' · '}
                {optimistic ? '乐观试算' : '每项最多 ' + scores?.samples + ' 场'}
              </small>
            )}
          </div>
          {optimistic && !ranked?.rows.length ? (
            <div className="rk-empty">
              本档暂时没有完成全部 8 项试算的队伍
              <button className="link" onClick={() => change({ optimistic: false, review: false })}>
                查看正式榜
              </button>
            </div>
          ) : heroes && roles && !roles.ready && roles.expected ? (
            <div className="rk-empty">当前靶尚无个人贡献数据，暂不排位。可切换其他靶子或档位。</div>
          ) : !total ? (
            <div className="rk-empty">
              没有符合条件的{review ? '待复查' : ''}
              {heroes ? '角色' : '队伍'}
              <button
                className="link"
                onClick={() =>
                  change({ keyword: '', members: [], trait: '', style: 'all', review: false })
                }
              >
                清除筛选
              </button>
            </div>
          ) : (
            <div
              className={searching ? 'rk-list rk-results' : 'rk-list'}
              data-usage={usage || undefined}
              key={JSON.stringify({ ...filter, absolute: undefined })}
            >
              <div className={'rk-line rk-head' + (heroes ? ' rk-hero' : '')}>
                <span>{absolute ? '全榜名次' : '名次'}</span>
                {heroes && <span>角色</span>}
                <span>
                  {heroes ? '最佳队伍' : searching ? '匹配队伍' : '代表队'}{' '}
                  <small>· 点击队名看分项</small>
                </span>
                <div className="rk-value">
                  <b>
                    {optimistic ? '乐观 · ' : ''}
                    {valueLabel(filter)}
                  </b>
                  <span>{secondary}</span>
                </div>
                {!searching && (
                  <span>
                    {usage
                      ? '选用率 / 队数'
                      : heroes
                        ? '强队 / 搭配'
                        : peerCount
                          ? '原配与派生'
                          : '派生队伍'}
                  </span>
                )}
                <span>{heroes ? '详情' : '使用'}</span>
              </div>
              {heroes
                ? visibleHeroes
                    .slice(start, start + pageSize)
                    .map(({ hero, rank }) => (
                      <HeroRow
                        key={hero.id}
                        hero={hero}
                        rank={rank}
                        actions={actions}
                        pool={roles!.ready}
                      />
                    ))
                : groups
                    .slice(start, start + pageSize)
                    .map((group) => (
                      <TeamRow
                        key={group.lead.line.id}
                        group={group}
                        rank={(actions.absoluteRanks ?? ranks).get(group.lead.line.id)}
                        actions={actions}
                      />
                    ))}
            </div>
          )}
          {pages > 1 && (
            <div className="rk-pages">
              <button type="button" aria-label="上一页" disabled={!page} onClick={() => go(page - 1)}>
                <ChevronLeft size={16} />
              </button>
              {Array.from({ length: pages }, (_, i) => i)
                .filter((i) => !i || i === pages - 1 || Math.abs(i - page) <= 1)
                .map((i) => (
                  <button
                    key={i}
                    type="button"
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
      {detail && (
        <Modal
          wide
          title={
            detail.official
              ? '正式与乐观对照'
              : ['队伍分项', variantLabel(detail.team)].filter(Boolean).join(' · ')
          }
          close={() => inspect(undefined)}
        >
          {detail.official ? (
            <OptimisticFit
              line={detail.team.line}
              tier={tier}
              official={detail.official}
              estimate={detail.team.row.tiers[tier]}
              locked={detail.locked}
              hero={detail.hero}
              mode={mode}
              kind={kind}
              apply={(stage, cfg) => load(detail.team, detail.hero, stage, false, cfg)}
            />
          ) : (
            <RecommendationRow
              details
              targetsOnly
              line={detail.team.line}
              score={detail.team.row}
              locked={detail.locked}
              selected={detail.hero ?? ''}
              tier={tier}
              mode={mode}
              kind={kind}
              rival={detail.rival}
              apply={(stage, compare, cfg) => load(detail.team, detail.hero, stage, compare, cfg)}
            />
          )}
        </Modal>
      )}
    </div>
  )
}
