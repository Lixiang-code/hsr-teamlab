import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Trophy,
  UserRound,
} from 'lucide-react'
import {
  boardView,
  sortBoard,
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
import { BudgetRules, BudgetTag } from './TeamBudget'
import { OrderTag } from './BoardOrder'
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
import { bestRace, sprintProgress, styleNames, trialStage, type StyleFilter } from '../engine/rush'
import { GradePicker, RecommendationRow, TeamFaces } from './HeroIndex'
import { TeamStyle } from './RacePanel'
import { sprintMetric } from './sprintDisplay'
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
import { useRankScores, teamRow } from './rankData'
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
  writeSelected(q, f.members)
  if (f.keyword) q.set('q', f.keyword)
  if (f.trait && f.heroes) q.set('trait', f.trait)
  if (f.page) q.set('page', String(f.page + 1))
  q.set('mode', String(f.mode))
  for (const k of ['tier', 'kind', 'style'] as const) if (f[k] !== defaults[k]) q.set(k, String(f[k]))
  rememberQuery(f.heroes ? 14 : 12, url)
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
      <details>
        <summary>星魂、光锥与用金</summary>
        <BudgetRules />
      </details>
      <p>
        每套预设按所选档位独立推演。低配对应基础档，顶配使用极高档遗器。各环境最多 6
        场拟合自动，榜单只读预先算好的结果。
      </p>
      <p>
        <b>输出分</b>　末波最后一敌锁血，按前 300 行动值
        均伤换算分数。综合分取四个玩法分数的等权平均，按未取整值排名。
      </p>
      <p>
        <b>速通</b>　使用同一套面板，所有敌人均可击杀。按各玩法完整时限内的最快通关记录排名，早于 300
        行动值清场的队伍另作标记。未通关时比较单场最高推进度，按已扣除的敌方生命占全部波次总生命的比例计算，含后备。仅测前
        300 行动值且未清场的旧记录标为待补测。
      </p>
      <p>
        各靶时限为 {neutralStages.map((s, i) => benchNames[i] + ' ' + s.limit).join('、')}{' '}
        行动值。最快单靶取各队最快的通关场次，没有通关记录则看推进度最高的靶。实关成绩见「攻略」。
      </p>
      <p>
        <b>乐观预估</b>　沿用各靶的正式上榜配装和评分基准，每靶只试算 1
        场。输出用首场，速通优先用正式最佳场的样本号，旧记录缺少编号时用首场。 对依赖暴击的配装增加 5
        个百分点的暴击率，部分随机效果按有利结果处理。保留实际装备与生命限制。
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
        <b>输出榜</b>
        　「输出分」按个人最高均伤排名，四靶综合取四靶均值。「速通」取角色达到输出门槛的最快搭配，按通关行动值从小到大排，原始用时相同则并列。速通用最快场前
        300 行动值的个人伤害判定资格。个人伤害须占四人可归属伤害至少
        25%，不低于最高一人的一半，且达到同靶前百队最高伤害成员中位数的 10%。
      </p>
      <p>
        <b>辅助榜与盾奶榜</b>
        　按入选前百队的次数排序，次数相同并列，新角色靠前。包含换人派生队，同一四人只取成绩最好的一套。队伍类型筛选先于取前百，角色搜索不会改变分母。选用率仅反映模拟阵容，未完成定位的队伍暂不计入分母。
      </p>
      <p>
        输出独立判定。同一角色在同一支队伍达到盾奶门槛时，优先计入盾奶榜，辅助榜不重复计数。辅助需有能服务队友的增益、减益或机制联动。专职或明确辅助配装需有队友造成伤害，其他兼任者需有至少一名队友贡献
        20% 的队内伤害。本人伤害高也可计入。
      </p>
      <p>
        盾奶按实际保护独立判定，可兼任输出。须有持续保护能力，对其他角色的有效治疗、净新增护盾和实际分摊合计至少占全队四分之一。门槛取同靶前百队中有保护量的队内最高值中位数的
        15%，最低 600，最高 1,800。自疗、溢出治疗、重复刷同量护盾不计。
      </p>
      <p>
        四靶综合逐靶判定，至少两个靶满足同一职责。速通用最快通关场，未补齐时输出榜等待补测，辅助榜与盾奶榜暂用已测样本均值。定位复核不改变原有队伍成绩。
      </p>
      <p>
        搜索队名或队员时，命中阵容逐队列出。默认在筛选结果内排名。勾选「绝对排名」后，按所选档位、环境和排行依据下的全部队伍排名，包含派生阵容。搜索或筛选队伍类型时保留全榜名次。角色搜索和属性、命途筛选保留原名次。综合输出载入混沌评分靶，最快单靶载入对应成绩的速通靶。点队名可查看分项和配装。
      </p>
    </Hint>
  )
}

type Actions = {
  evidence?: RoleHero['evidence']
  absoluteRanks?: Map<string, number>
  searching: boolean
  filter: Filters
  open: (team: BoardTeam, hero?: string) => void
  load: (team: BoardTeam, hero?: string) => void
}
// 局部替换活动档位，沿用正式标尺。未完成的行不参与分类、派生、角色强队线和绝对名次。
function optimisticScores(data: BenchData, tier: number): BenchData {
  const rows = data.rows.flatMap((row) => {
    const estimate = row.tiers[tier]?.optimistic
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
function Measure({
  team,
  filter,
  base,
  primary,
}: {
  team: BoardTeam
  filter: Filters
  base?: BoardTeam
  primary?: boolean
}) {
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
  const result = sprintMetric(trial, index)
  const count = trial.clear + '/' + (trial.samples ?? benchSamples)
  const status =
    result.state === 'clear'
      ? filter.optimistic
        ? '单场通关'
        : '通关 ' + count
      : result.state === 'pending' || result.note === '未通关'
        ? result.note
        : '未过 · ' + result.note
  return (
    <div
      className={primary ? 'rk-usage rk-time' : 'rk-value rk-time'}
      data-result={result.state}
      data-av={trial.bestAV ?? undefined}
    >
      <strong>
        {result.state === 'progress' && <small>推进 </small>}
        {result.value}
        {result.state === 'clear' && <small> 行动值</small>}
      </strong>
      <span>
        {mode < 0 && <span>{benchNames[index]} · </span>}
        {result.fast && <b className="rk-fast">300 内</b>}
        {result.fast && mode < 0 ? (filter.optimistic ? '通关' : count) : status}
      </span>
      {t.pending && result.state !== 'pending' && <small className="pending-kit">待更新</small>}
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
  proof,
  actions,
}: {
  team: BoardTeam
  hero?: string
  base?: BoardTeam
  proof?: string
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
      aria-description={proof}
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
          <BudgetTag line={line} tier={tier} roles={roles} compact />
          <OrderTag roles={roles} />
          {team.row.variant && (
            <span className="rk-allocation" data-kind={team.row.variant}>
              {variantLabel(team)}
            </span>
          )}
          {line.ex?.length ? <em>奇缘</em> : null}
        </span>
        {proof ? (
          <small className="rk-proof">{proof}</small>
        ) : (
          <small title={names(line.team)}>{changes ?? names(line.team)}</small>
        )}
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
  const measure = (team: BoardTeam, base?: BoardTeam) => {
    const proof = actions.evidence?.get(team.line.id)
    if (proof && actions.filter.role === 'damage' && actions.filter.kind === 'output')
      return (
        <div className="rk-value">
          <strong>{fmt(proof.amount)}</strong>
          <span>个人占比 {stat(proof.share * 100)}%</span>
        </div>
      )
    return <Measure team={team} base={base} filter={actions.filter} />
  }
  const [expanded, show] = useState(false)
  const [originalOpen, showOriginal] = useState(false)
  const peerRank = peer && actions.absoluteRanks?.get(peer.line.id)
  const title = lead.line.name
  const peerLabel = peer?.row.variant === 'gold' ? '变体' : '原配'
  return (
    <div className="rk-group">
      <div className="rk-line" data-lineup={lead.line.id} data-variant={lead.row.variant}>
        <span className="rk-position" data-pos={rank}>
          {rank ?? <CornerDownRight size={15} />}
        </span>
        <Identity team={lead} hero={hero} actions={actions} />
        {measure(lead)}
        {!actions.searching && (
          <div className="rk-options">
            {peer && (
              <button
                type="button"
                className="rk-original"
                aria-expanded={originalOpen}
                aria-label={(originalOpen ? '收起' : '查看') + peerLabel + ' ' + title}
                onClick={() => showOriginal((v) => !v)}
              >
                {originalOpen ? '收起' : '查看'}
                {peerLabel}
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
          {measure(peer)}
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
              {measure(team, lead)}
              <small className="rk-overlap">
                相同 {team.line.team.filter((id) => lead.line.team.includes(id)).length} 人
                {actions.filter.kind === 'output' && !actions.evidence && (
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
  const sprintDamage = !usage && actions.filter.kind === 'sprint'
  const metric = role === 'sustain' ? '保护量 ' + fmt(proof.protection) : proof.reason
  return (
    <div className="rk-group" data-role={role} data-hero={id}>
      <div className="rk-line rk-hero">
        <span className="rk-position" data-pos={rank}>
          {rank}
        </span>
        <button className="rk-person" aria-expanded={expanded} onClick={() => show(!expanded)}>
          <Avatar id={id} size={43} defer />
          <span>
            <b>{name}</b>
            <Traits id={id} />
          </span>
        </button>
        {usage ? (
          <span className="rk-usage" data-uses={uses} data-pool={pool}>
            <b>{stat((100 * uses) / pool)}%</b>
            <small>
              {uses} / {pool} 队
            </small>
          </span>
        ) : sprintDamage ? (
          <Measure team={best} filter={actions.filter} primary />
        ) : (
          <span className="rk-usage rk-individual" data-amount={proof.amount}>
            <b>{fmt(proof.amount)}</b>
            <small className="rk-proof">个人占比 {stat(proof.share * 100)}%</small>
          </span>
        )}
        <div className="rk-role-team">
          <Identity team={best} hero={id} actions={actions} proof={usage ? metric : undefined} />
        </div>
        {sprintDamage ? (
          <div className="rk-value rk-individual" data-amount={proof.amount}>
            <strong>{fmt(proof.amount)}</strong>
            <span className="rk-proof">个人占比 {stat(proof.share * 100)}%</span>
          </div>
        ) : (
          <Measure team={best} filter={actions.filter} />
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
            {' · 个人样本 ' + proof.samples + ' 场'}
            {proof.targets > 1 && ' · ' + proof.matches + '/4 靶达标'}
            {usage
              ? ' · ' + proof.reason
              : (sprintDamage ? ' · 最快场前 300 行动值个人伤害 ' : ' · 个人伤害 ') + fmt(proof.amount)}
            {proof.partial && ' · 样本补测中'}
          </small>
          {visiblePeers(groups, compareTeams).groups.map((group) => (
            <TeamRow
              key={group.lead.line.id}
              group={group}
              hero={id}
              actions={{ ...actions, evidence: hero.evidence }}
            />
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
    waiting?: boolean
    failed?: boolean
    official?: TierMark
  }>()
  const root = useRef<HTMLDivElement>(null)
  const { tier, mode, kind, style, heroes, role, keyword, trait, optimistic, review } = filter
  const { scores, error, retry } = useRankScores(filter)
  const usage = heroes && role !== 'damage'
  const sprintDamage = heroes && !usage && kind === 'sprint'
  const query = normalizeSearch(keyword)
  const terms = useMemo(() => teamTerms(heroes ? '' : keyword), [heroes, keyword])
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
    return sortBoard(ranked, { tier, mode, kind }, candidates)
  }, [ranked, tier, mode, kind])
  const board = useMemo(() => {
    if (!full) return
    return boardView(
      full,
      style,
      review ? (t) => reviewCount(t.row.tiers[tier], kind, mode) > 0 : undefined,
    )
  }, [full, review, tier, mode, style, kind])
  const hits = useMemo(() => {
    if (!searching || !board) return
    // 不限星魂时只查队员。不要为翻页前看不到的几十支队生成全部配装。
    const filterStars = members?.some((m) => m.star != null)
    return board.ordered.filter((team) => {
      if (members && !members.every((m) => team.line.team.includes(m.id))) return false
      if (!matchesTeam(team.line, terms)) return false
      if (!filterStars) return true
      const roles = benchOutfit(team.line, tier, trialStage(kind, mode, team.row.tiers[tier]))
      return matchesSelected(team.line, members, benchGrades[tier], roles)
    })
  }, [searching, board, members, terms, tier, mode, kind])
  const member = members?.[0]?.star == null ? undefined : members[0]
  const roles = useMemo(
    () =>
      heroes && board
        ? roleRankings(board.ordered, { tier, mode, kind, role, member }, board.cutoff)
        : undefined,
    [heroes, board, tier, mode, kind, role, member],
  )
  const { groups, ranks, peerCount } = useMemo(
    () =>
      visiblePeers(
        heroes ? [] : (hits?.map((lead) => ({ lead, variants: [] })) ?? board?.teams ?? []),
        compareTeams,
      ),
    [heroes, hits, board],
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
    open: (team, hero) => {
      const locked = lockBench(team.line, tier)
      const pending = { team, hero, locked, waiting: true }
      inspect(pending)
      const rivalId = !optimistic && team.line.vs
      Promise.all([teamRow(team.line.id), rivalId ? teamRow(rivalId) : undefined])
        .then(([full, rival]) => {
          const mark = full?.tiers[tier]
          const side = team.row.variant
          const result = optimistic ? mark?.optimistic : side ? mark?.variants?.[side].mark : mark
          if (!full || !result) throw Error('上榜分项不存在')
          const tiers = full.tiers.slice()
          tiers[tier] = side ? { ...result, variant: side } : result
          const row = { ...full, id: team.line.id, tiers, variant: side }
          inspect((current) =>
            current === pending
              ? { team: { ...team, row }, hero, locked, rival, official: optimistic ? mark : undefined }
              : current,
          )
        })
        .catch(() =>
          inspect((current) =>
            current === pending ? { ...pending, waiting: false, failed: true } : current,
          ),
        )
    },
  }
  const sprintStats = useMemo(() => {
    if (kind !== 'sprint' || !board || heroes) return
    const entries = hits ?? board.ordered
    let cleared = 0,
      pending = 0
    for (const team of entries) {
      const { trial, index } = bestRace(team.row.tiers[tier], mode, kind)
      if (trial.bestAV != null) cleared++
      else if (sprintProgress(trial, index) == null) pending++
    }
    return { cleared, pending }
  }, [kind, board, heroes, hits, tier, mode])
  const secondary =
    kind === 'output'
      ? mode < 0
        ? '四靶均伤 · 300 行动值'
        : optimistic
          ? '单场 · 300 行动值'
          : '均伤 · 300 行动值'
      : '未过看最高推进'
  return (
    <div
      className="rk rank-board"
      data-list={heroes ? role : 'teams'}
      ref={root}
      onChangeCapture={keepFilterPosition}
    >
      <div className="rk-title">
        <div>
          <h1>
            {heroes ? <UserRound size={24} /> : <Trophy size={24} />}
            {heroes ? '角色榜' : '队伍榜'} <RankingHelp />
          </h1>
        </div>
        {heroes && (
          <div className="rk-role-tabs" role="group" aria-label="角色定位">
            {(Object.keys(roleTitles) as Role[]).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={role === k}
                onClick={() => change({ role: k })}
              >
                {roleTitles[k]}
              </button>
            ))}
          </div>
        )}
        <LiveBoard />
      </div>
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
        <div className="rk-filter-line">
          <div className="race-tabs" role="group" aria-label="排行依据">
            {(Object.keys(sorts) as RankKind[]).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={kind === k}
                onClick={() => change({ kind: k })}
              >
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
          <div className="rk-opt-strip">
            <div className="rk-opt-controls">
              <label className="rk-opt-switch">
                <input
                  type="checkbox"
                  checked={optimistic}
                  onChange={(e) => change({ optimistic: e.target.checked, review: false })}
                />
                乐观预估
              </label>
            </div>
          </div>
        </div>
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
            <div aria-live="polite">
              {heroes ? (
                <>
                  <b>{total}</b> 名角色 ·{' '}
                  {usage
                    ? '前百选用率'
                    : kind === 'sprint'
                      ? '最快通关 · 行动值升序'
                      : mode < 0
                        ? '四靶个人均伤'
                        : '个人最高均伤'}
                  <span className="rk-sample-info">
                    {' '}
                    · 已判定 {roles?.ready}/{roles?.expected}
                    {usage ? ' 队' : ' 套'}
                    {roles?.partial ? ' · ' + roles.partial + ' 项初测' : ''}
                  </span>
                </>
              ) : searching ? (
                <>
                  匹配 <b>{total}</b> 套 · 含派生
                </>
              ) : (
                <>
                  <b>{board.teams.length}</b> 支代表队 · {board.count - board.teams.length - peerCount}{' '}
                  套派生 · 共 {board.count} 套
                </>
              )}
            </div>
            {sprintStats && (
              <small className="rk-sprint-summary">
                {mode < 0 ? '各靶完整时限' : '时限 ' + neutralStages[mode].limit + ' 行动值'}
                {' · '}
                {sprintStats.cleared} 套通关
                {sprintStats.pending > 0 && ' · ' + sprintStats.pending + ' 套待补测'}
              </small>
            )}
            {optimistic && ranked && scores && (
              <small className="rk-opt-coverage" role="status">
                已试算 {ranked.rows.length}/{scores.rows.length} 队 · 每靶 1 场
              </small>
            )}
            {!heroes && (
              <RankToggle checked={absolute} onChange={(absolute) => change({ absolute, page })} />
            )}
            {heroes ? (
              <div className="rk-extra">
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
            ) : null}
          </div>
          {optimistic && !ranked?.rows.length ? (
            <div className="rk-empty">
              本档暂时没有完成全部 8 项试算的队伍
              <button className="link" onClick={() => change({ optimistic: false, review: false })}>
                查看正式榜
              </button>
            </div>
          ) : heroes && !usage && kind === 'sprint' && roles?.expected === 0 ? (
            <div className="rk-empty">
              当前条件下暂无通关记录。
              <button className="link" onClick={() => change({ kind: 'output' })}>
                改看个人均伤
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
                {heroes && (
                  <>
                    <span>角色</span>
                    <span className="rk-metric-title">
                      {usage ? '模拟选用率' : kind === 'sprint' ? '最快通关 ↑' : '个人最高均伤'}
                    </span>
                  </>
                )}
                <span>
                  {heroes
                    ? usage
                      ? '代表搭配'
                      : sprintDamage
                        ? '最快搭配'
                        : '个人最佳搭配'
                    : searching
                      ? '匹配队伍'
                      : '代表队'}
                </span>
                <div className="rk-value">
                  <b>
                    {optimistic ? '乐观 · ' : ''}
                    {heroes && !sprintDamage ? '队伍 · ' : ''}
                    {sprintDamage ? '个人伤害' : valueLabel(filter)}
                  </b>
                  <span>{sprintDamage ? '最快场前 300 行动值' : secondary}</span>
                </div>
                {!heroes && !searching && <span>其他搭配</span>}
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
          className="rank-details"
          wide
          title={
            detail.official
              ? '正式与乐观对照'
              : ['队伍分项', variantLabel(detail.team)].filter(Boolean).join(' · ')
          }
          close={() => inspect(undefined)}
        >
          {detail.waiting ? (
            <p role="status">正在读取队伍分项…</p>
          ) : detail.failed ? (
            <p role="alert">无法读取这一批的成绩，请关闭后重新打开。</p>
          ) : detail.official ? (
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
