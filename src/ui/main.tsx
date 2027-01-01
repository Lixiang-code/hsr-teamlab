import { memberCode, coneSuffix } from './investment'
import { BudgetSelect, useBudget, budgetLabel } from './Budget'
import { OperationStatus } from './OperationStatus'
import { withSustain } from '../engine/rush'
import './theme'
import { alignStars, gradeLabel, buildGrade } from '../engine/gradeStars'
import { ClientHeader, clientViews, clientPage, boxPage } from './Navigation'
import { Party, Equipment, type PartyActions } from './Party'
import { validEntry } from '../engine/opening'
import { Challenge, ChallengeSummary, useChallengeSession, type ChallengeRun } from './Challenge'
import { activeSeasons } from './seasonOrder'
import { stageConfig } from '../engine/hall'
import { HeroIndex, type HeroFilters } from './HeroIndex'
import { SeasonBoard } from './SeasonBoard'
import { prepareBoards } from './LiveBoard'
import { TacticTag } from './BoardTactic'
import { withoutWarehouse } from './warehouseDisplay'
import { tacticMatches } from '../engine/tactic'
import { rankedParty, knownStage, followsPreset } from '../engine/benchWinners'
import { sectionSearch } from './sectionHistory'
import { BudgetNote, BudgetTag, budgetPreset, budgetChange, keepPinned } from './TeamBudget'
import { Leaderboard } from './Leaderboard'
import { Avatar, Traits, StatIcon, Hint } from './Symbols'
import { benchGrades, benchModes, buildParty } from '../engine/teamBench'
import { lineups, type Lineup } from '../engine/lineups'
import { useEffect, useMemo, useRef } from 'react'
import { adaptInvestment, investmentFromGold } from '../engine/poolInvestment'
import { availableGoals, openingMode } from '../engine/poolTeams'
import type { PoolCache } from './PoolView'
import { StageModal, StageInfo, CurrentRules, activeStage } from './Stages'
import { getStage, stageTag } from '../engine/stages'
import { stageSetup } from '../engine/stageSetup'
import { roleFor } from '../engine/relicPlans'
import { allocateCones, coneConflicts, fixedCone, suggestedMidCones } from '../engine/coneAllocation'
import { coneName } from './ConeFit'
import { equipRecommended, newLineup, newMember, defaultGrade } from '../engine/relics'
import { grades, budgets, subKeys, type Grade } from '../engine/relicTypes'
import { pointLimit } from '../engine/capacity'
import { CalculationSwitch, EstimateResult, ErrorSelect, initialPrecision } from './Estimate'
import type { Estimate } from '../engine/estimate'
import { assumptions, alternateRule, primaryRule, ruleApplies } from '../engine/assumptions'
import { EidolonNotes } from './Eidolons'
import { deferred } from './Deferred'
import { kitNotes } from '../engine/coverage'
import { loadoutNotes } from '../engine/loadout'
import { SwitchProvider, useSwitchModal } from './ProtectSwitch'
import { recoverConfig, recordSettings, recordMember, recordChoice } from './manualChanges'
import { createRoot } from 'react-dom/client'
import { useState, useSyncExternalStore } from 'react'
import { numberSnapshot, subscribeNumbers, setNumberMode, type NumberMode } from './numbers'
import { useManualTask, requestRun } from './manual'
import { RunPreview } from './RunPreview'
import {
  ArrowRight,
  BookOpen,
  ChartNoAxesCombined,
  Swords,
  ChevronRight,
  CircleCheck,
  FlaskConical,
  FolderOpen,
  GitCompareArrows,
  Layers,
  LoaderCircle,
  PanelTop,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Users,
  Download,
  Upload,
  X,
} from 'lucide-react'
import {
  character,
  configSchema,
  defaultEncounter,
  version,
  draftQuerySchema,
  querySchema,
  resolve,
  type Config,
} from '../engine/model'
import type { BrowserAnalysis as Analysis } from '../engine/analysis'
import { download, fmt, stat, Glyph, Modal } from './common'
import './style.css'
import './night.css'
import './client.css'
const AssignView = deferred(() => import('./AssignView').then((m) => m.AssignView))
const PoolView = deferred(() => import('./PoolView').then((m) => m.PoolView))
const GoldView = deferred(() => import('./GoldView').then((m) => m.GoldView))
const Laboratory = deferred(() => import('./Laboratory').then((m) => m.Laboratory))
const Hall = deferred(() => import('./Hall').then((m) => m.Hall))
const SpeedDesk = deferred(() => import('./Sweep').then((m) => m.SpeedDesk))
const Results = deferred(() => import('./Results').then((m) => m.Results))
const EvidenceView = deferred(() => import('./Evidence').then((m) => m.EvidenceView))
const Verify = deferred(() => import('./Verify').then((m) => m.Verify))
const MemberEditor = deferred(() => import('./Editors').then((m) => m.MemberEditor))
const Settings = deferred(() => import('./Editors').then((m) => m.Settings))
const Library = deferred(() => import('./Library').then((m) => m.default))
const ScenarioList = deferred(() => import('./ScenarioList').then((m) => m.ScenarioList))
const PersonalBox = deferred(() => import('./PersonalBox').then((m) => m.PersonalBox))

const nav = [
  ['推演台', PanelTop],
  ['配速助手', ChartNoAxesCombined],
  ['资料库', BookOpen],
  ['实战校验', FlaskConical],
  ['混沌回忆', Swords],
] as const
type Preset = { name: string; config: Config; reference?: { name: string; config: Config } }
function loadSaved(): Preset[] {
  try {
    const list = JSON.parse(localStorage.getItem('hsr:presets:1') || '[]')
    return list.flatMap((x: Preset) => {
      const parsed = configSchema.safeParse(x?.config)
      const ref = configSchema.safeParse(x?.reference?.config)
      const reference =
        ref.success && typeof x?.reference?.name === 'string'
          ? { name: x.reference.name, config: recoverConfig(ref.data) }
          : undefined
      return typeof x?.name === 'string' && parsed.success
        ? [{ name: x.name, config: recoverConfig(parsed.data), reference }]
        : []
    })
  } catch {
    return []
  }
}
const storage = 'hsr:last:1'
const query = new URLSearchParams(window.location.search)
// BOX 独立于推演台。外部链接残留的配队、关卡和示例参数不应触发载入。
if (clientPage(query) === boxPage) {
  for (const key of [...query.keys()]) if (key !== 'view') query.delete(key)
}
let demo: (typeof import('../engine/presets').scenarios)[number] | undefined
const evidenceMode = query.get('view') === 'evidence'
const studyMode = query.get('view') === 'lab'
const openPair = query.get('view') === 'pair'
const linkedId = query.get('lineup')
const linkedLineup = () => lineups.find((l) => l.id === linkedId)
const directTier = benchGrades.findIndex((_, i) => String(i) === (query.get('tier') ?? '1'))
function initialPage() {
  if (studyMode) return 6
  if (evidenceMode) return 5
  if (query.has('moc')) return 4
  if (query.get('audit') === 'auto') return 3
  if (openPair) return 1
  if (demo || query.has('calc')) return 0
  const known = clientPage(query)
  return known >= 0 ? known : linkedLineup() ? 8 : 7
}
function currentTactic(c: Config) {
  return c.tactic && !tacticMatches(c.tactic, c) ? { ...c, tactic: undefined } : c
}
function initial(): Config {
  const directLineup = linkedLineup()
  if (directLineup) {
    const stage = getStage(query.get('target') ?? undefined)
    const choice = stage?.choices?.find((o) => o.key === query.get('choice'))?.key
    const party = rankedParty(directLineup, directTier < 0 ? 1 : directTier, stage?.id ?? benchModes[0])
    if (!stage && initialPage() === 10 && query.get('compare') !== 'sustain')
      return stageSetup(party, activeSeasons()[0].first.id)
    return stage && choice && choice !== party.encounter?.challengeChoice
      ? currentTactic(stageSetup(party, stage.id, choice))
      : party
  }

  if (demo) return demo.config
  if (openPair) return { ...newLineup(), encounter: defaultEncounter() }
  try {
    const restored = currentTactic(
      recoverConfig(configSchema.parse(JSON.parse(localStorage.getItem(storage) || 'null'))),
    )
    if (
      initialPage() === 10 &&
      !query.has('target') &&
      restored.encounter?.challenge === benchModes[0] &&
      !restored.manualSettings?.length &&
      !restored.tactic
    )
      return stageSetup(restored, activeSeasons()[0].first.id)
    return restored
  } catch {
    return initialPage() >= 7 || initialPage() === 1
      ? buildParty(lineups[0], initialPage() === 10 ? activeSeasons()[0].first.id : benchModes[0])
      : { ...newLineup(), encounter: defaultEncounter() }
  }
}
function App() {
  const [directLineup] = useState(linkedLineup)
  const compareSustain = !!directLineup?.vs && query.get('compare') === 'sustain'
  const roster = useRef<HeroFilters | undefined>(undefined)
  const poolCache = useRef<PoolCache | null>(null)
  const [poolRevision, refreshPool] = useState(0)
  const ephemeral = useRef(
    !!(studyMode || demo || openPair || evidenceMode || query.has('moc') || directLineup),
  )
  const numberMode = useSyncExternalStore(subscribeNumbers, numberSnapshot)
  const [guideBusy, setGuideBusy] = useState(false)
  const [page, tab] = useState(initialPage),
    [cfg, configure] = useState(initial),
    [modal, open] = useState(studyMode && query.get('tab') === 'gold' ? 'gold' : ''),
    [keepAllCones, keepCones] = useState(false),
    [allGrade, chooseGrade] = useState<Grade>(defaultGrade),
    [edit, editor] = useState(0)
  const [labTab, setLabTab] = useState<'compare' | 'assign' | 'pool'>(() => {
    const tab = query.get('tab')
    return tab === 'assign' || tab === 'pool' ? tab : 'compare'
  })
  const [saved, setSaved] = useState(loadSaved),
    [name, rename] = useState(''),
    [baseline, pin] = useState<Preset | null>(() =>
      compareSustain && directLineup
        ? (withSustain(
            withoutWarehouse(cfg),
            directLineup,
            benchGrades[directTier] ?? benchGrades[1],
          ) ?? null)
        : null,
    )
  const [precision, setPrecision] = useState(() =>
    query.get('audit') === 'auto' || compareSustain ? 0 : initialPrecision(),
  )
  const [single, setSingle] = useState(false)
  const budget = useBudget(single && !precision)
  const sharedBudget = useBudget()
  const previousBudget = useRef(sharedBudget)
  const [challengeRun, finishChallenge] = useState<ChallengeRun>()
  const firstVisit = useRef(page !== 10 && !query.has('target'))
  const [reportBudget, setReportBudget] = useState('')
  // 单次只属于普通推演。切换到取舍或其他工具时恢复最近一次批量偏好。
  useEffect(() => {
    if (![0, 10, 11].includes(page)) setSingle(false)
  }, [page])
  const [forecast, reportEstimate] = useState<Estimate | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [result, set] = useState<Analysis | null>(null)
  const [verification, saveTrace] = useState<Analysis | null>(null)
  const [outdated, markOutdated] = useState(false)
  const { busy, error, fail, cancel, start, progress } = useManualTask()
  const session = useChallengeSession(cfg, page === 10, (value, openReport) => {
    finishChallenge(value)
    set(null)
    reportEstimate(null)
    markOutdated(false)
    increment((n) => n + 1)
    if (openReport) navigate(11)
  })
  useEffect(() => {
    if (previousBudget.current !== sharedBudget) {
      previousBudget.current = sharedBudget
      // 在配速或求解页修改了全局偏好，回到推演台时不得把旧结果当作新预算的报告。
      if (result || forecast) invalidateReport()
    }
  }, [sharedBudget])
  const [note, tell] = useState('')
  const [pick, choose] = useState(''),
    [pickRole, setPickRole] = useState('main'),
    [serial, increment] = useState(0)
  const team = useMemo(() => cfg.team.map(resolve), [cfg.team])
  // 多队、加金等工具会生成新阵容，不能沿用某条榜单成绩选出的账号条件。
  const toolInput = useMemo(() => withoutWarehouse(cfg), [cfg])
  const conflicts = useMemo(() => coneConflicts(cfg.team), [cfg.team])
  const preset = modal === 'equip' ? budgetPreset(cfg.team, allGrade, activeStage(cfg)) : undefined
  const previewTeam =
    modal === 'equip'
      ? cfg.team.map((m, i) =>
          preset
            ? keepPinned(preset.team[i], m, allGrade, keepAllCones)
            : equipRecommended(alignStars(m, allGrade), allGrade, keepAllCones),
        )
      : []
  // 临时移除旧手改标签，切换确认仍根据原始记录列出会受影响的项目。
  const autoTeam = previewTeam.map((m) => ({ ...m, manualFields: undefined }))
  const suggested =
    !previewTeam.length || keepAllCones || preset ? undefined : suggestedMidCones(autoTeam)
  const equipTeam =
    !previewTeam.length || keepAllCones
      ? previewTeam
      : allocateCones(autoTeam, suggested).map((m, i) => ({
          ...m,
          manualFields: previewTeam[i].manualFields ?? m.manualFields,
        }))
  const equipConflicts = coneConflicts(equipTeam)
  const stage = getStage(cfg.encounter?.challenge)
  const [lastTarget, remember] = useState(() => cfg.encounter ?? defaultEncounter())
  function switchTarget(active: boolean) {
    if (active === !!cfg.encounter) return
    review(
      '切换战斗模式',
      [cfg],
      [{ ...withoutWarehouse(cfg), encounter: active ? lastTarget : undefined }],
      ([next]) => {
        if (cfg.encounter) remember(cfg.encounter)
        update(next, null)
      },
    )
  }
  const close = () => {
    open('')
    choose('')
    if (modal === 'gold' || modal === 'gold-stage') {
      // 旧分享链接仍直接打开助手。关掉弹窗后刷新，应回到当前工具。
      const url = new URL(location.href)
      if (url.searchParams.get('tab') === 'gold') {
        url.searchParams.delete('tab')
        history.replaceState(history.state, '', url)
      }
    }
  }
  function toast(s: string) {
    tell(s)
    setTimeout(() => tell(''), 2500)
  }
  function store(values: Preset[]) {
    try {
      localStorage.setItem('hsr:presets:1', JSON.stringify(values))
      setSaved(values)
      return true
    } catch {
      toast('本地存储已满，请导出配置')
      return false
    }
  }
  const { review, dialog } = useSwitchModal((configs) => {
    if (configs.some((c) => !configSchema.safeParse(c).success))
      throw Error('原队伍有重复成员或设置不完整，无法备份。请先取消并检查队伍。')
    const now = new Date().toLocaleString('zh-CN')
    const copies = configs.map((config) => ({
      name: '切换前 · ' + config.team.map((m) => character(m.id).name).join(' / ') + ' · ' + now,
      config,
    }))
    const ok = store([...copies, ...saved])
    if (ok) toast('原队伍已备份到「我的方案」')
    return ok
  })
  function applyLineup(
    l: Lineup,
    tier: number,
    stage: string,
    hero: string,
    compare?: boolean,
    preview?: Config,
  ) {
    const party = preview ?? rankedParty(l, tier, stage)
    review('切换推荐阵容', [cfg], [party], ([active]) => {
      ephemeral.current = false
      editor(
        Math.max(
          0,
          active.team.findIndex((m) => m.id === hero),
        ),
      )
      setPrecision(0)
      const allocated = { ...active, team: allocateCones(active.team) }
      const reference = compare ? withSustain(withoutWarehouse(allocated), l, benchGrades[tier]) : null
      update(allocated, reference ?? null, reference ? 10 : 8)
    })
  }
  function applySeason(party: Config) {
    review('载入本期挑战阵容', [cfg], [party], ([active]) => {
      ephemeral.current = false
      editor(0)
      setPrecision(0)
      update({ ...active, team: allocateCones(active.team) }, null, 10)
    })
  }
  function loadPlan(title: string, c: Config, b: Preset | null = null, to = 0) {
    review(title, [cfg], [activeParty(c)], ([selected]) => {
      setPrecision(0)
      update(selected, b, to)
      window.scrollTo(0, 0)
    })
  }
  // 关卡构造器会克隆配置。显式恢复手改来源，使直接换关时能清除被关卡锁定的标记。
  function changeChallenge(c: Config, b: Preset | null, to = page) {
    review(
      '切换挑战环境',
      [cfg],
      [{ ...c, manualSettings: cfg.manualSettings, manualTechniques: cfg.manualTechniques }],
      ([next]) => {
        update(next, b, to)
        if (modal === 'gold-stage') open('gold')
      },
    )
  }
  // 导航、载入、模式切换和配置编辑只更新草稿。推演只从明确的操作按钮进入。
  function runStudy(kind: 'report' | 'estimate' | 'verify') {
    const selected = kind === 'verify' ? { samples: 1 as const } : budget
    const q = querySchema.safeParse({
      config: 'samples' in selected ? { ...cfg, samples: selected.samples } : cfg,
      ...(baseline && kind !== 'verify' ? { baseline: baseline.config } : {}),
    })
    if (!q.success) {
      const other = baseline && kind !== 'verify' ? coneConflicts(baseline.config.team) : []
      fail(
        conflicts.join('。') ||
          (other.length ? '基准方案中' + other.join('。') : '请检查队伍和战斗参数。'),
      )
      return
    }
    if (session.job.busy) {
      fail('挑战推演正在运行，请先返回挑战页结算或取消。')
      return
    }
    finishChallenge(undefined)
    if (kind === 'estimate') {
      void start(
        (signal, report) => requestRun<Estimate>(q.data, precision, signal, report, selected),
        (value, ms) => {
          setElapsed(ms)
          markOutdated(false)
          set(null)
          reportEstimate(value)
          if (page === 10) navigate(11)
        },
      )
      return
    }
    void start(
      (signal, report) => requestRun<Analysis>(q.data, 0, signal, report, selected),
      (value, ms) => {
        if (kind === 'verify') {
          saveTrace(value)
        } else {
          setElapsed(ms)
          markOutdated(false)
          set(value)
          setReportBudget(budgetLabel(selected))
          reportEstimate(null)
          increment((i) => i + 1)
          if (page === 10) navigate(11)
        }
      },
    )
  }
  function run() {
    runStudy(page === 3 ? 'verify' : precision ? 'estimate' : 'report')
  }
  function runFull() {
    setPrecision(0)
    reportEstimate(null)
    runStudy('report')
  }
  function activeParty(c: Config): Config {
    c = currentTactic(c)
    const maxSP = pointLimit(c.team)
    if (c.sp > maxSP) c = { ...c, sp: maxSP }
    if (c.encounter?.moc && !c.encounter.waves?.length)
      c = { ...c, encounter: { ...c.encounter, moc: undefined } }
    if (!c.encounter?.moc && !c.encounter?.challenge && c.cycles > 10) c = { ...c, cycles: 10 }
    if (c.encounter?.rules) {
      const flags = assumptions.filter((x) => ruleApplies(x, c.team, c.encounter?.challenge))
      const active = Object.fromEntries(
        flags
          .filter((x) => alternateRule(x.key, c.encounter?.rules, c.team))
          .map((x) => [x.key, !primaryRule(x.key, c.team)]),
      )
      c = {
        ...c,
        encounter: { ...c.encounter, rules: Object.keys(active).length ? active : undefined },
      }
    }
    if (!c.encounter) return c
    const techniques = c.encounter.techniques?.filter((id) => c.team.some((m) => m.id === id))
    const id = c.encounter.initiator
    const initiator =
      id &&
      validEntry(
        c.team.map((m) => m.id),
        { initiator: id, techniques: techniques ?? [] },
      )
        ? id
        : undefined
    if (initiator === id && techniques?.length === c.encounter.techniques?.length) return c
    return { ...c, encounter: { ...c.encounter, techniques, initiator } }
  }
  function update(c: Config, b = baseline, to = page) {
    c = activeParty(c)
    if (b && !!b.config.encounter !== !!c.encounter) {
      b = null
      toast('目标类型不同，已结束跨模式对照')
    }
    session.job.cancel()
    configure(c)
    pin(b)
    close()
    invalidateReport()
    saveTrace(null)
    if (to !== page) navigate(page >= 7 && to === 0 ? 8 : to)
    try {
      if (!ephemeral.current) localStorage.setItem(storage, JSON.stringify(c))
    } catch {}
  }
  function invalidateReport() {
    cancel()
    finishChallenge(undefined)
    if (result || forecast || challengeRun) markOutdated(true)
    set(null)
    reportEstimate(null)
  }
  function selectBudget(nextSingle: boolean) {
    invalidateReport()
    setSingle(nextSingle)
  }
  function calculationMode(v: number) {
    invalidateReport()
    if (v) setSingle(false)
    setPrecision(v)
  }
  // 显式导航才入历史记录。装备和筛选留在当前页，返回不会重新发起旧的计算。
  function navigate(next: number) {
    if (next === 10) firstVisit.current = false
    const url = new URL(location.href)
    if ([5, 6, 12, 13, 14].includes(page)) sectionSearch.set(page, url.search)
    const saved = sectionSearch.get(next)
    const crossing = (page === 12 && next === 14) || (page === 14 && next === 12)
    if (!saved && crossing) {
      // 第一次打开另一个榜时沿用当前的比较条件。之后两个入口各自保留筛选和分页。
      for (const k of [...url.searchParams.keys()])
        if (!['tier', 'mode', 'style', 'kind', 'review', 'optimistic'].includes(k))
          url.searchParams.delete(k)
    } else url.search = saved ?? ''
    if (next === 14) url.searchParams.set('list', 'heroes')
    if (next !== 7) url.searchParams.set('view', clientViews[next])
    if (next === 6) {
      if (labTab === 'compare') url.searchParams.delete('tab')
      else url.searchParams.set('tab', labTab)
    }
    history.pushState({ section: next }, '', url)
    tab(next)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const back = () => {
      cancel()
      close()
      const view = clientPage(new URL(location.href).searchParams)
      const current =
        view === 12 || view === 14 || view === boxPage
          ? view
          : (history.state?.section ?? (view >= 0 ? view : initialPage()))
      if (current === 6) {
        const key = new URL(location.href).searchParams.get('tab')
        setLabTab(key === 'assign' || key === 'pool' ? key : 'compare')
        if (key === 'gold') open('gold')
      }
      tab(current)
      window.scrollTo(0, 0)
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  function route(p: number) {
    if (page === p) return
    cancel()
    close()
    if (
      p === 10 &&
      firstVisit.current &&
      cfg.encounter?.challenge === benchModes[0] &&
      !baseline &&
      !cfg.manualSettings?.length &&
      !challengeRun
    ) {
      firstVisit.current = false
      changeChallenge(stageSetup(cfg, activeSeasons()[0].first.id), null, 10)
      return
    }
    navigate(p)
  }
  function replace(i: number, id: string) {
    const team = cfg.team.map((x, j) => (i === j ? newMember(id, defaultGrade, pickRole) : x))
    if (!configSchema.safeParse(activeParty({ ...cfg, team })).success) {
      close()
      toast('该角色已在队伍中')
      return
    }
    loadPlan('从资料库换人', { ...withoutWarehouse(cfg), team: allocateCones(team) }, baseline)
  }
  // 导出沿用旧版输入格式。已完成的批量用实际场数，便于命令行按同一批样本复算。
  function exportConfig(c: Config) {
    const count = result?.report.n ?? ('samples' in budget ? budget.samples : undefined)
    return count ? { ...c, samples: count } : c
  }
  function saveNew() {
    const n = name.trim() || team.map((u) => u.c.name).join(' · ')
    const list = [
      {
        name: n,
        config: cfg,
        reference: baseline ? { name: baseline.name, config: baseline.config } : undefined,
      },
      ...saved,
    ]
    if (store(list)) {
      rename('')
      close()
      toast('已保存到本机浏览器')
    }
  }
  const importFile = async (f?: File) => {
    if (!f) return
    try {
      if (f.size > 131072) throw Error()
      const raw = JSON.parse(await f.text())
      if (raw.baseline) {
        const q = draftQuerySchema.parse({ config: raw.config, baseline: raw.baseline })
        loadPlan('导入方案', recoverConfig(q.config), {
          name: '导入基准',
          config: recoverConfig(q.baseline!),
        })
      } else loadPlan('导入方案', recoverConfig(configSchema.parse(raw.config ?? raw)), baseline)
    } catch {
      toast('配置文件格式或版本不匹配')
    }
  }
  function openLab(mode: 'compare' | 'assign' | 'pool') {
    if (page !== 6) route(6)
    setLabTab(mode)
    const url = new URL(location.href)
    if (mode === 'compare') url.searchParams.delete('tab')
    else url.searchParams.set('tab', mode)
    history.replaceState(history.state, '', url)
  }
  const actions: PartyActions = {
    cfg,
    go: route,
    toGold: () => open('gold'),
    toPool: () => openLab('pool'),
    toKnights: () => openLab('assign'),
    open: (key) => {
      if (key === 'equip') keepCones(false)
      open(key)
    },
    edit,
    select: editor,
    compare: () => (baseline ? update(cfg, null) : update(cfg, { name: '基准方案', config: cfg })),
    baseline: baseline?.name,
    replaceConfig: (c) => {
      if (!cfg.team.every((old) => c.team.some((m) => old.id === m.id))) return update(c)
      if (
        !!cfg.encounter !== !!c.encounter ||
        cfg.encounter?.challenge !== c.encounter?.challenge ||
        cfg.encounter?.moc !== c.encounter?.moc
      )
        return review('切换挑战环境', [cfg], [c], ([next]) => update(next))
      update(recordSettings(cfg, c, ['strategy', 'cycles', 'techniques', 'formation']))
    },
    raceCompare: (stage, team, g) => {
      const next = stageSetup(cfg, stage)
      const reference = withSustain(next, team, g)
      if (!reference) return
      setPrecision(0)
      update(next, reference, 10)
    },
    autoEquip: (next) =>
      loadPlan(
        '应用本关配装',
        { ...next, team: next.team.map((m, i) => recordChoice(cfg.team[i], m, 'role')) },
        baseline,
        10,
      ),
    ranked: (l, tier, key, preview) =>
      loadPlan('载入本关上榜配装', preview ?? rankedParty(l, tier, key), null, 10),
    hall: (season, floor, side) => {
      const change = (c: Config) =>
        stageConfig({ ...withoutWarehouse(c), tactic: undefined }, side, {
          season,
          floor,
          enabled: true,
        })
      changeChallenge(
        change(cfg),
        baseline ? { name: baseline.name, config: change(baseline.config) } : null,
      )
    },
    stage: (key, choice) => {
      const changeStage = (c: Config) => ({
        ...stageSetup(c, key, choice),
        seed: cfg.seed,
      })
      const next = changeStage(cfg)
      if (!baseline && knownStage(key) && key !== activeStage(cfg)?.id) {
        const l = lineups.find((l) => l.team.every((id, i) => cfg.team[i].id === id))
        const tier = benchGrades.findIndex((g) => cfg.team.every((m) => buildGrade(m) === g))
        if (l && followsPreset(cfg, l, tier)) {
          const winner = rankedParty(l, tier, key)
          next.team = winner.team
          next.tactic = winner.tactic
          if (winner.warehouse && (!choice || choice === winner.encounter?.challengeChoice))
            next.warehouse = winner.warehouse
          if (!choice && next.encounter && winner.encounter?.challengeChoice)
            next.encounter.challengeChoice = winner.encounter.challengeChoice
        }
      }
      changeChallenge(
        next,
        baseline ? { name: baseline.name, config: changeStage(baseline.config) } : null,
      )
    },
  }
  return (
    <SwitchProvider value={review}>
      <ClientHeader
        challengeBusy={session.job.busy}
        guideBusy={guideBusy}
        page={page}
        go={route}
        team={cfg.team.map((m) => m.id)}
        count={saved.length}
        saved={() => open('saved')}
        gold={actions.toGold}
        numberSelect={
          <select
            aria-label="数值显示"
            className="number-mode"
            value={numberMode}
            title="详情使用千位分隔符。达到下个单位的 10 倍才进位，最多一位小数。"
            onChange={(e) => setNumberMode(e.target.value as NumberMode)}
          >
            <option value="detail">详情</option>
            <option value="latin">K/M/G</option>
            <option value="han">万/亿</option>
          </select>
        }
      />
      <main className={'shell ' + (page >= 7 || page === 1 ? 'client-shell' : 'legacy-shell')}>
        {!!conflicts.length && [0, 1, 3, 8, 9, 10].includes(page) && (
          <div className="warning row between wrap" role="alert">
            <span>{conflicts.join('。')}。手选与固定光锥需手动调整。</span>
            {!coneConflicts(cfg.team.filter(fixedCone)).length && (
              <button
                className="link"
                onClick={() => update({ ...cfg, team: allocateCones(cfg.team) })}
              >
                自动分配可调整的光锥
              </button>
            )}
          </div>
        )}
        {/* 保留正在计算的 BOX 与其 Worker。跳转到任一页面都不会打断任务。 */}
        {(page === boxPage || guideBusy) && (
          <div className="client-content" style={{ display: page === boxPage ? undefined : 'none' }}>
            <PersonalBox
              visible={page === boxPage}
              onRunning={setGuideBusy}
              apply={(party) => {
                review('载入我的 BOX 推荐队伍', [cfg], [party], ([selected]) => {
                  ephemeral.current = false
                  editor(0)
                  setPrecision(0)
                  update(selected, null, 8)
                  window.scrollTo(0, 0)
                })
              }}
            />
          </div>
        )}
        {page === boxPage ? null : page === 1 ? (
          <SpeedDesk
            key={JSON.stringify(cfg)}
            cfg={cfg}
            startPair={openPair}
            back={() => route(8)}
            edit={() => open('settings')}
            challenge={() => open('challenge')}
            setStrategy={(strategy) => update(recordSettings(cfg, { ...cfg, strategy }, ['strategy']))}
            apply={(team, caption) => {
              setPrecision(0)
              update(
                {
                  ...cfg,
                  team: team.map((m, i) =>
                    m.spd === cfg.team[i].spd ? m : recordMember(cfg.team[i], m, subKeys),
                  ),
                },
                { name: caption, config: cfg },
                10,
              )
            }}
          />
        ) : page >= 7 ? (
          <div className="client-content">
            {error && (
              <div className="warning" role="alert">
                {error}
              </div>
            )}
            {page === 13 ? (
              <SeasonBoard apply={applySeason} />
            ) : page === 12 || page === 14 ? (
              <Leaderboard key={page} apply={applyLineup} />
            ) : page === 7 ? (
              <HeroIndex cfg={cfg} apply={applyLineup} filters={roster} resume={() => route(8)} />
            ) : page === 8 ? (
              <Party a={actions} />
            ) : page === 9 ? (
              <Equipment a={actions} />
            ) : page === 10 ? (
              <Challenge
                a={actions}
                latest={challengeRun}
                session={session}
                openReport={() => navigate(11)}
                control={{
                  precision,
                  set: calculationMode,
                  run,
                  busy,
                  cancel,
                  progress,
                  single,
                  selectBudget,
                }}
              />
            ) : (
              <div className="player-report stack">
                <div className="party-heading">
                  <div className="row wrap">
                    <h1>战斗报告</h1>
                    <TacticTag tactic={challengeRun ? challengeRun.config.tactic : cfg.tactic} />
                    {challengeRun && (
                      <small className="calc-elapsed">
                        {challengeRun.batch
                          ? '批量推演 · 复测 ' + fmt(challengeRun.analysis.report.n) + ' 场'
                          : '立即挑战 · 1 场'}{' '}
                        · {fmt(challengeRun.ms / 1000, 2)} 秒
                      </small>
                    )}
                    {result && !busy && !forecast && (
                      <small className="calc-elapsed">
                        本机推演 {fmt(result.report.n)} 次 · {reportBudget} · {fmt(elapsed / 1000, 2)}{' '}
                        秒
                      </small>
                    )}
                  </div>
                  <div className="row">
                    <button className="secondary" onClick={() => route(10)}>
                      调整挑战
                    </button>
                    <button className="secondary" onClick={() => route(8)}>
                      返回队伍
                    </button>
                  </div>
                </div>
                {session.job.busy ? (
                  <div className="card placeholder manual-busy">
                    <LoaderCircle className="spin" />
                    <button className="link" onClick={() => route(10)}>
                      推演中 · 查看进度
                    </button>
                  </div>
                ) : busy ? (
                  <div className="card placeholder manual-busy">
                    <LoaderCircle className="spin" />
                    <OperationStatus budget={budget} active progress={progress} />
                    <button className="link" onClick={cancel}>
                      取消计算
                    </button>
                  </div>
                ) : challengeRun ? (
                  <>
                    {challengeRun.batch && (
                      <details className="ch-advanced">
                        <summary>
                          推演结果与配装 · 第 {challengeRun.batch.winner.sample + 1} 场最佳
                        </summary>
                        <div className="ch-tools">
                          <ChallengeSummary cfg={cfg} batch={challengeRun.batch} />
                        </div>
                      </details>
                    )}
                    <Results
                      key={serial}
                      data={challengeRun.analysis}
                      cfg={challengeRun.config}
                      compact
                      best={challengeRun.batch?.winner.sample}
                    />
                  </>
                ) : forecast ? (
                  <EstimateResult data={forecast} elapsed={elapsed} budget={budget} full={runFull} />
                ) : result ? (
                  <Results
                    key={serial}
                    data={result}
                    cfg={{ ...cfg, samples: result.report.n }}
                    compact
                  />
                ) : (
                  <div className="report-empty">
                    <ChartNoAxesCombined size={34} />
                    <h2>{outdated ? '配置已更新' : '暂无战报'}</h2>
                    <p>选好挑战后点击开始，战斗结果会显示在这里。</p>
                    <button className="primary" onClick={() => route(10)}>
                      前往挑战 <ArrowRight size={15} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            <nav className="classic-nav">
              {nav.map(([title, Icon], i) => (
                <button key={title} className={page === i ? 'active' : ''} onClick={() => route(i)}>
                  <Icon size={16} />
                  {title}
                </button>
              ))}
            </nav>
            <div className="row between heading">
              <div>
                <h1>
                  {
                    [
                      '阵容推演',
                      '配速助手',
                      '角色与装备',
                      '实战校验',
                      '混沌回忆',
                      '配装对照',
                      '取舍求解',
                    ][page]
                  }
                </h1>
                <Hint title="使用说明">
                  {' '}
                  <p>
                    {
                      [
                        (cfg.encounter?.waves
                          ? '敌人技能 · ' + cfg.encounter.waves.length + ' 波'
                          : cfg.encounter
                            ? '战斗推演'
                            : '固定靶直伤模型') + ' · 满级 · E0 – E6 · 1.0 – 4.8 首发角色',
                        '寻找多一次行动的速度临界点，或比较两名角色的出手顺序。',
                        '收录 96 个角色形态、174 张光锥和 64 套遗器及位面饰品。',
                        '从行动顺序和战技点开始，定位第一处偏差。',
                        '1.x 至 4.x 历史关卡 · 46 期 518 层。常规双队，部分十二层可选星启第三队。',
                        '查看固定阵容和假想敌的对照记录。载入后可修改，点击推演才会重新计算。',
                        '从常见配队和装备中选择候选，在赛期关卡或通用假想敌上比较。',
                      ][page]
                    }
                  </p>
                </Hint>
              </div>
              {page < 2 && (
                <div className="row titleActions">
                  <button type="button" className="secondary" onClick={() => route(6)}>
                    取舍求解
                  </button>
                  <a
                    className="secondary ev-entry"
                    href="/?view=evidence"
                    target="_blank"
                    rel="noreferrer"
                  >
                    配装对照
                  </a>
                  <button className="secondary" onClick={() => open('save')}>
                    <Save size={15} />
                    保存方案
                  </button>
                  <button
                    className="secondary"
                    onClick={() =>
                      baseline ? update(cfg, null) : update(cfg, { name: '基准方案', config: cfg })
                    }
                  >
                    <GitCompareArrows size={16} />
                    {baseline ? '取消对照' : '设为基准'}
                  </button>
                </div>
              )}
            </div>
            {page !== 4 && (demo || openPair) && (
              <div className="tip exampleLink row between wrap">
                <span>
                  示例 · {demo?.name ?? '双人配速'}　{demo?.info ?? '丹恒与布洛妮娅各扫描七档。'}{' '}
                  调整不会覆盖上次配置。
                </span>
                <a href="/">返回我的配置</a>
              </div>
            )}
            {error && (
              <div role="alert" className="warning row between">
                {error}
                <button className="link" onClick={run}>
                  {page === 3 ? '重新生成轨迹' : precision ? '重新预估' : '重新推演'}
                </button>
              </div>
            )}
            {(evidenceMode || sectionSearch.has(5)) && page === 0 && (
              <div className="tip exampleLink row between wrap">
                <button className="link" onClick={() => route(5)}>
                  返回配装对照
                </button>
                <span>这里的调整不会覆盖上次配置。</span>
                <a href="/">返回我的配置</a>
              </div>
            )}
            {(studyMode || sectionSearch.has(6)) && page === 0 && (
              <div className="tip exampleLink row between wrap">
                <button className="link" onClick={() => route(6)}>
                  返回取舍求解
                </button>
                <a href="/">返回我的配置</a>
              </div>
            )}
            {page === 6 ? (
              <>
                <div role="group" aria-label="求解范围" className="seg lab-tabs">
                  <button
                    className={labTab === 'compare' ? 'active' : ''}
                    aria-pressed={labTab === 'compare'}
                    onClick={() => openLab('compare')}
                  >
                    单队多环境
                  </button>
                  <button
                    className={labTab === 'assign' ? 'active' : ''}
                    aria-pressed={labTab === 'assign'}
                    onClick={() => openLab('assign')}
                  >
                    多队分配
                  </button>
                  <button type="button" aria-haspopup="dialog" onClick={actions.toGold}>
                    加金助手
                  </button>
                  <button
                    className={labTab === 'pool' ? 'active' : ''}
                    aria-pressed={labTab === 'pool'}
                    onClick={() => openLab('pool')}
                  >
                    队伍对比
                  </button>
                </div>
                {labTab === 'pool' ? (
                  <PoolView
                    cache={poolCache}
                    key={poolRevision + JSON.stringify(cfg)}
                    input={toolInput}
                    saved={saved}
                    load={(c, b) => loadPlan('套用队伍对比方案', c, b ?? null, 10)}
                  />
                ) : labTab === 'assign' ? (
                  <AssignView
                    input={toolInput}
                    saved={saved}
                    load={(c) => {
                      loadPlan('套用分队方案', c)
                    }}
                  />
                ) : (
                  <Laboratory
                    input={toolInput}
                    load={(c, b) => {
                      loadPlan('套用求解方案', c, b ?? null)
                    }}
                  />
                )}
              </>
            ) : page === 5 ? (
              <EvidenceView
                load={(r) => {
                  loadPlan('套用配装对照', r.config, { name: r.b.label, config: r.baseline })
                }}
              />
            ) : page === 4 ? (
              <Hall current={toolInput} saved={saved} copy={(c) => loadPlan('带回混沌阵容', c)} />
            ) : page === 2 ? (
              <Library
                pick={(id, role) => {
                  choose(id)
                  setPickRole(role)
                }}
              />
            ) : page === 3 ? (
              <Verify
                data={result ?? verification}
                cfg={cfg}
                busy={busy}
                run={run}
                cancel={cancel}
                progress={progress}
              />
            ) : (
              <div className="layout">
                <aside className="stack">
                  {!cfg.encounter && team.some((m) => m.exRank) && (
                    <div className="tip">固定靶只计算直伤。切换至战斗模式后启用奇缘星魂。</div>
                  )}
                  {cfg.encounter?.moc && (
                    <div className="tip">
                      混沌回忆 · 第 {cfg.encounter.moc.floor} 层
                      {cfg.encounter.moc.side === 'upper' ? '上半' : '下半'}。此处可单独改动场景。
                      <button className="link" onClick={() => route(4)}>
                        返回上下半
                      </button>
                    </div>
                  )}
                  <section className="card lineup">
                    <div className="row between">
                      <h2>
                        <Users size={18} />
                        出战队伍
                      </h2>
                      <div className="row relic-actions">
                        <button
                          className="link"
                          type="button"
                          onClick={() => {
                            keepCones(false)
                            open('equip')
                          }}
                        >
                          全队配装
                        </button>
                        <button className="link" onClick={() => open('reset')} title="恢复默认配置">
                          <RefreshCw size={14} />
                          重置
                        </button>
                      </div>
                    </div>
                    <div className="members">
                      {team.map((u, i) => (
                        <button
                          key={i}
                          className="member"
                          onClick={() => {
                            editor(i)
                            open('edit')
                          }}
                        >
                          <Avatar id={u.id} size={40} />
                          <div className="memberName">
                            <b>
                              {u.c.name}
                              {!!u.eidolon && <small> E{u.eidolon}</small>}
                              {u.exRank && <small className="extra-caption"> 奇缘</small>}
                            </b>
                            <small>
                              <Traits id={u.id} />　
                              {u.mode === 'gear'
                                ? u.relicFit
                                  ? '遗器 · ' + u.relicFit.grade
                                  : '装备'
                                : '面板'}
                            </small>
                          </div>
                          <div className="memberSpd">
                            <b title={String(u.spd)}>{stat(u.spd)}</b>
                            <small>
                              <StatIcon name="spd" size={14} />
                              速度
                            </small>
                          </div>
                          <ChevronRight size={16} />
                        </button>
                      ))}
                    </div>
                    <div className="seg targetSwitch">
                      <button
                        aria-pressed={!cfg.encounter}
                        className={!cfg.encounter ? 'active' : ''}
                        onClick={() => switchTarget(false)}
                      >
                        固定单靶
                      </button>
                      <button
                        aria-pressed={!!cfg.encounter}
                        className={cfg.encounter ? 'active' : ''}
                        onClick={() => switchTarget(true)}
                      >
                        {cfg.encounter?.waves ? '分波实战' : '单波实战'}
                      </button>
                    </div>
                    {stage ? (
                      <div className="stage-panel">
                        <StageInfo stage={stage} choice={cfg.encounter?.challengeChoice} compact />
                      </div>
                    ) : cfg.encounter?.moc ? (
                      <CurrentRules cfg={cfg} />
                    ) : null}
                    <button className="env" onClick={() => open('settings')}>
                      <SlidersHorizontal size={17} />
                      <span>
                        {cfg.encounter ? '敌方设置' : '单体靶'} · Lv.{cfg.enemyLevel}
                      </span>
                      <small>
                        {cfg.encounter
                          ? cfg.encounter.waves
                            ? cfg.encounter.waves.length +
                              ' 波 · ' +
                              cfg.encounter.waves.flat().length +
                              ' 敌'
                            : cfg.encounter.enemies
                              ? cfg.encounter.enemies.length +
                                ' 名同场 · ' +
                                fmt(cfg.encounter.enemies.reduce((v, x) => v + x.hp, 0))
                              : fmt(cfg.encounter.hp) +
                                ((cfg.encounter.targets ?? 1) > 1 ? ' ×' + cfg.encounter.targets : '') +
                                ' · ' +
                                cfg.encounter.toughness +
                                ' 韧'
                          : cfg.broken
                            ? '已击破'
                            : '未击破'}
                      </small>
                      <Settings2 size={16} />
                    </button>
                    {cfg.encounter && (
                      <button className="link" onClick={() => open('settings')}>
                        {stage ? '挑战参数与起始资源' : '敌人图鉴与波次编排'} <ChevronRight size={13} />
                      </button>
                    )}
                    <div className="stage-load-buttons">
                      <button type="button" className="link" onClick={() => open('challenge')}>
                        选择挑战关卡 <ChevronRight size={13} />
                      </button>
                      {stage && (
                        <button
                          type="button"
                          className="link"
                          onClick={() =>
                            changeChallenge(
                              {
                                ...withoutWarehouse(cfg),
                                cycles: 3,
                                enemyLevel: 95,
                                encounter: defaultEncounter(),
                              },
                              null,
                            )
                          }
                        >
                          回到自定义
                        </button>
                      )}
                    </div>
                    {cfg.encounter?.rules &&
                      assumptions.some((x) => alternateRule(x.key, cfg.encounter?.rules, cfg.team)) && (
                        <button className="link" onClick={() => open('settings')}>
                          已启用星魂边界对照 · 检查设定
                        </button>
                      )}
                    {!!cfg.encounter?.techniques?.length && (
                      <button className="link" onClick={() => open('settings')}>
                        秘技　
                        {[...new Set(cfg.encounter.techniques)]
                          .map((k) => {
                            const n = cfg.encounter!.techniques!.filter((x) => x === k).length
                            return character(k).name + (n > 1 ? ' ×' + n : '')
                          })
                          .join(' / ')}
                      </button>
                    )}
                  </section>
                  <section className="card config">
                    <h2>
                      <Layers size={18} />
                      推演设置 <OperationStatus />
                    </h2>
                    {page === 0 && <CalculationSwitch precision={precision} set={calculationMode} />}
                    <div className="seg">
                      {(['auto', 'smart'] as const).map((s) => (
                        <button
                          key={s}
                          className={cfg.strategy === s ? 'active' : ''}
                          onClick={() => {
                            if (s !== cfg.strategy)
                              update(recordSettings(cfg, { ...cfg, strategy: s }, ['strategy']))
                          }}
                        >
                          {s === 'smart' ? '智能寻优' : '官方自动拟合'}
                        </button>
                      ))}
                    </div>
                    <div className="grid2">
                      <label>
                        {stage ? '关卡时限' : '轮数'}
                        <select
                          disabled={!!stage}
                          value={cfg.cycles}
                          onChange={(e) =>
                            update(recordSettings(cfg, { ...cfg, cycles: +e.target.value }, ['cycles']))
                          }
                        >
                          {stage ? (
                            <option value={cfg.cycles}>{stage.limit} 行动值</option>
                          ) : (
                            Array.from({ length: Math.max(10, cfg.cycles) }, (_, i) => (
                              <option value={i + 1} key={i}>
                                {i + 1} 轮 · {i * 100 + 150} 行动值
                              </option>
                            ))
                          )}
                        </select>
                      </label>
                      <BudgetSelect
                        kind={precision ? 'estimate' : 'battle'}
                        single={precision ? undefined : single}
                        onChange={selectBudget}
                      />
                      {!!precision && <ErrorSelect precision={precision} set={calculationMode} />}
                    </div>
                    <button className="primary launch" disabled={busy} onClick={run}>
                      {busy ? (
                        <>
                          <LoaderCircle className="spin" size={17} />
                          计算中…
                        </>
                      ) : (
                        <>
                          {precision ? '开始预估' : single ? '开始单次推演' : '开始批量推演'}
                          <ArrowRight size={18} />
                        </>
                      )}
                    </button>
                    <button className="seed" onClick={() => open('settings')}>
                      随机种子 {cfg.seed}　·　初始战技点 {cfg.sp} / {pointLimit(cfg.team)}
                    </button>
                  </section>
                  <button className="caution" onClick={() => route(3)}>
                    <FlaskConical size={18} />
                    <span>
                      已核对部分公开录像，仍有版本和随机差异。
                      <br />
                      查看缺失机制与验证方法
                    </span>
                    <ChevronRight size={16} />
                  </button>
                </aside>
                <div className="rightSide">
                  {!cfg.encounter && (
                    <div className="warning">
                      固定靶仅用于对照基础直伤和配速。需要削韧、受击、治疗、追击、召唤物或敌方状态时，请切换至单波实战。
                    </div>
                  )}
                  {cfg.encounter && (
                    <details className="roster-note">
                      <summary>
                        本队机制与待核项{' '}
                        <small>
                          {team.some((u) => u.training) ? '自定义技能' : '满行迹'} ·{' '}
                          {cfg.encounter.waves
                            ? cfg.encounter.waves.length + ' 波'
                            : '同场 ' + (cfg.encounter.enemies?.length ?? 1) + ' 个目标'}
                        </small>
                      </summary>
                      {team.map((u, i) => (
                        <article key={i}>
                          <strong>
                            {u.c.name} · {memberCode(cfg.team[i])}
                            {u.exRank ? ' · 奇缘' : ''}
                          </strong>
                          <span>{u.mode === 'gear' ? '装备计算' : '最终面板'}</span>
                          <p>{kitNotes[u.id]?.active}</p>
                          <p className="risk">{kitNotes[u.id]?.limits}</p>
                          {(!!u.eidolon || u.training) && (
                            <EidolonNotes id={u.id} level={u.eidolon ?? 0} training={u.training} />
                          )}
                          {u.mode === 'gear'
                            ? [...new Set([u.cone, u.set1, u.set2, u.planar])]
                                .filter(Boolean)
                                .map((id) => (
                                  <p key={id} className="smallprint">
                                    {loadoutNotes[id]}
                                    {id === u.cone && !u.passive && ' 命途不符，仅白值生效。'}
                                  </p>
                                ))
                            : null}
                        </article>
                      ))}
                      {team.some((u) => u.mode === 'panel') && (
                        <p className="hint">
                          最终面板模式不会重复计算装备被动，光锥仅补基础属性白值。检验特效时请用「由装备计算」。
                        </p>
                      )}
                    </details>
                  )}
                  {baseline && (
                    <div className="row between pinned">
                      <span>
                        对照中　{baseline.name} ·{' '}
                        {baseline.config.team.map((x) => character(x.id).name).join(' / ')}
                      </span>
                      {page === 0 && (
                        <button
                          className="link"
                          aria-label="交换方案和基准"
                          onClick={() =>
                            loadPlan(
                              '交换方案和基准',
                              {
                                ...baseline.config,
                                seed: cfg.seed,
                                samples: cfg.samples,
                                threshold: cfg.threshold,
                              },
                              { name: '交换前方案', config: cfg },
                              page,
                            )
                          }
                        >
                          交换
                        </button>
                      )}
                      <button className="link" aria-label="移除对照" onClick={() => update(cfg, null)}>
                        <X size={15} />
                      </button>
                    </div>
                  )}
                  {busy ? (
                    <div className="card placeholder manual-busy">
                      <LoaderCircle className="spin" />
                      <OperationStatus budget={budget} active progress={progress} />
                      <button type="button" onClick={cancel} className="cancel-run">
                        取消计算
                      </button>
                    </div>
                  ) : precision && forecast ? (
                    <EstimateResult data={forecast} elapsed={elapsed} budget={budget} full={runFull} />
                  ) : result ? (
                    <div className="stack">
                      <Results key={serial} data={result} cfg={{ ...cfg, samples: result.report.n }} />
                      <small className="calc-elapsed">
                        本机推演 {fmt(result.report.n)} 次 · {reportBudget}　·　耗时{' '}
                        {fmt(elapsed / 1000, 2)} 秒
                      </small>
                    </div>
                  ) : (
                    <RunPreview
                      budget={budget}
                      cfg={cfg}
                      team={team}
                      precision={precision}
                      stale={outdated}
                      comparison={!!baseline}
                      run={run}
                    />
                  )}
                </div>
              </div>
            )}
          </>
        )}
        <footer>
          <span>星轨推演室　·　非官方数值分析工具</span>
          <span>v{version}　/　实验版</span>
        </footer>
      </main>
      {modal === 'edit' && (
        <MemberEditor
          cfg={cfg}
          i={edit}
          close={close}
          save={(m) => update({ ...cfg, team: cfg.team.map((x, i) => (i === edit ? m : x)) })}
        />
      )}
      {(modal === 'gold' || modal === 'gold-stage') && (
        <Modal title="加金助手" className="gold-assistant" wide close={close}>
          <GoldView
            comparePool={(request) => {
              const old = poolCache.current?.input === toolInput ? poolCache.current : undefined
              const draft = old?.draft ?? { members: cfg.team, required: [] }
              const env = old?.env ?? toolInput
              const base = investmentFromGold(request)
              const investment = adaptInvestment(base, cfg.team, draft.members)
              // 保留候选池中既有替补的勾选，不将原队第几位当成另一名角色。
              if (old?.investment) {
                const original = new Set(cfg.team.map((m) => m.id))
                const extra = (key: string) => !original.has(key.split('/')[0])
                investment.enabled = [
                  ...investment.enabled.filter((key) => !extra(key)),
                  ...old.investment.enabled.filter(extra),
                ]
              }
              poolCache.current = {
                input: toolInput,
                draft,
                env,
                investment,
                strategy: old?.strategy ?? cfg.strategy,
                opening: old?.opening ?? openingMode(cfg),
                goal: availableGoals(env).includes(request.goal)
                  ? request.goal
                  : availableGoals(env)[0],
              }
              // 从已打开的队伍对比进入助手时，重新读取刚更新的候选池。
              if (page === 6 && labTab === 'pool') refreshPool((n) => n + 1)
              close()
              openLab('pool')
            }}
            input={toolInput}
            edit={() => (page === 9 ? close() : route(9))}
            challenge={() => open('gold-stage')}
            load={(c, b) => loadPlan('套用加金对照', c, b, 10)}
          />
        </Modal>
      )}
      {(modal === 'challenge' || modal === 'gold-stage') && (
        <StageModal
          input={cfg}
          close={modal === 'gold-stage' ? () => open('gold') : close}
          hasBase={!!baseline}
          load={(s, both) => {
            const forStage = (c: Config) => stageSetup(c, s.stage, s.choice)
            const selected = forStage(cfg)
            changeChallenge(
              selected,
              both && baseline
                ? {
                    name: baseline.name,
                    config: { ...forStage(baseline.config), seed: cfg.seed, samples: selected.samples },
                  }
                : baseline,
              page === 1 || modal === 'gold-stage' ? page : 0,
            )
          }}
        />
      )}
      {modal === 'settings' && (
        <Settings cfg={cfg} close={close} save={(c) => update(recordSettings(cfg, c))} />
      )}
      {modal === 'save' && (
        <Modal close={close} title="保存方案">
          <label>
            方案名称
            <input
              autoFocus
              value={name}
              maxLength={52}
              onChange={(e) => rename(e.target.value)}
              placeholder={team.map((x) => x.c.name).join(' · ')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) saveNew()
              }}
            />
          </label>
          <p className="hint">
            保存队伍、面板、装备、环境与策略，仅保存在这个浏览器。{baseline && '将一并保存对照基准。'}
          </p>
          <div className="row end">
            <button className="primary" onClick={saveNew}>
              <Save size={16} />
              保存
            </button>
          </div>
        </Modal>
      )}
      {modal === 'equip' && (
        <Modal title="全队配装" close={close}>
          <p className="hint">
            按档位配置遗器、光锥和普通星魂，替换手填面板。保留奇缘、起始能量与手动固定项。
          </p>
          <div className="relic-grades" role="group" aria-label="全队遗器档位">
            {grades.map((g, j) => (
              <button
                type="button"
                key={g}
                aria-pressed={g === allGrade}
                onClick={() => chooseGrade(g)}
              >
                {gradeLabel(g)}
                <small>{budgets[j] ? fmt(budgets[j]) : '满档'}</small>
              </button>
            ))}
          </div>
          <p className="hint">
            {allGrade === '作弊'
              ? '每件四条初始副属性和五次满档强化。'
              : preset
                ? allGrade === '高'
                  ? '仅分金升至 6 魂的队员使用顶配遗器。原本 6 魂的队员仍用高配遗器，光锥不升档。'
                  : '每人独立计算遗器预算。分金方案中升星魂或获得付费光锥的队员，遗器升一档。'
                : '每名角色独立使用上述整套预算，六个部位自动分配。'}
          </p>
          {preset ? (
            <>
              <div className="tb-strip">
                <b>{preset.label}</b>
                <BudgetTag {...preset} details />
                <BudgetNote tier={preset.tier} />
              </div>
              {budgetChange(preset) && <p className="tb-diff">相对原配 · {budgetChange(preset)}</p>}
              {(keepAllCones || cfg.team.some((m) => m.conePinned || m.eidolonPinned)) && (
                <p className="hint">
                  上方用金按原预设计。保留星魂或光锥会改变实际投入，请以下方预览为准。
                </p>
              )}
            </>
          ) : (
            (allGrade === '低' || allGrade === '中') && (
              <p className="hint">当前站位或档位暂无整队实测配装，沿用每人的档位推荐。</p>
            )
          )}
          <label className="relic-keep">
            <input
              type="checkbox"
              checked={keepAllCones}
              onChange={(e) => keepCones(e.target.checked)}
            />
            本次更换遗器与星魂，保留全队光锥和叠影
          </label>
          {suggested && (
            <p className="hint">
              本队中配优先给欢愉辅助装备「菇菇嘎嘎历险记」，不同装备者的易伤可叠加。
            </p>
          )}
          {equipConflicts.map((line) => (
            <p className="warning" key={line}>
              {line}。请先调整固定的光锥。
            </p>
          ))}
          {cfg.team.map((m, i) => {
            const next = resolve(equipTeam[i])
            const relicGrade = equipTeam[i].relicFit?.grade
            return (
              <div className="relic-preview" key={m.id} data-relic-grade={relicGrade}>
                <b>
                  <Avatar id={m.id} size={25} /> {next.c.name}　{memberCode(m)} →{' '}
                  {memberCode(equipTeam[i])}
                  {m.eidolonPinned ? ' · 已固定' : ''}
                </b>
                {relicGrade && (
                  <span className={relicGrade !== allGrade ? 'tb-relic' : ''}>
                    遗器 · {gradeLabel(relicGrade)}
                  </span>
                )}
                <span>
                  <StatIcon name="spd" />
                  速度 {stat(team[i].spd)} → {stat(next.spd)}
                </span>
                <span>
                  <StatIcon name="crit" />
                  双暴 {stat(next.crit)}% / {stat(next.cd)}%
                </span>
                <span className="party-cone">
                  {coneName(next.cone)}
                  {next.cone ? ' · 叠影 ' + next.rank : ''}
                  {coneSuffix(next.cone, next.rank)}
                  {next.conePinned || keepAllCones ? ' · 保留' : ''}
                </span>
              </div>
            )
          })}
          <div className="row modalBottom between">
            <button className="secondary" onClick={close}>
              取消
            </button>
            <button
              className="primary"
              disabled={!!equipConflicts.length}
              onClick={() =>
                review(
                  '应用全队配装',
                  [cfg],
                  [
                    {
                      ...withoutWarehouse(cfg),
                      team: equipTeam,
                      sp: Math.min(cfg.sp, pointLimit(equipTeam)),
                    },
                  ],
                  ([next]) => update({ ...next, team: allocateCones(next.team) }),
                )
              }
            >
              应用全队配装
            </button>
          </div>
        </Modal>
      )}
      {modal === 'reset' && (
        <Modal title="恢复示例配置" close={close}>
          <p className="hint">将替换当前未保存的队伍与推演参数。已保存的方案不受影响。</p>
          <div className="row end">
            <button className="secondary" onClick={close}>
              取消
            </button>
            <button
              className="primary"
              onClick={() =>
                loadPlan('恢复示例配置', { ...newLineup(), encounter: defaultEncounter() }, null, page)
              }
            >
              恢复示例
            </button>
          </div>
        </Modal>
      )}
      {modal === 'saved' && (
        <Modal title="我的方案" close={close}>
          <div className="row wrap">
            <button
              className="secondary"
              onClick={() =>
                download(
                  '星轨推演方案.json',
                  JSON.stringify(
                    {
                      config: exportConfig(cfg),
                      baseline: baseline ? exportConfig(baseline.config) : undefined,
                    },
                    null,
                    2,
                  ),
                )
              }
            >
              <Download size={15} />
              导出当前
            </button>
            <label className="file secondary">
              <Upload size={15} />
              导入配置
              <input
                type="file"
                accept=".json"
                onChange={(e) => {
                  void importFile(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            <button className="primary" onClick={() => open('save')}>
              <Plus size={15} />
              新建
            </button>
          </div>
          {!saved.length && <p className="hint">暂无本地方案。可保存当前方案或导入 JSON。</p>}
          <ScenarioList />
          {saved.map((x, i) => (
            <div className="savedItem" key={i}>
              <b>{x.name}</b>
              <div className="row">
                {x.config.team.map((m) => (
                  <Avatar id={m.id} key={m.id} size={32} />
                ))}
              </div>
              <p className="hint">
                {x.config.team.map((m) => character(m.id).name).join(' / ')} · {stageTag(x.config)}
                {x.reference ? ' · 含对照基准' : ''}
              </p>
              <div className="row">
                <button
                  className="secondary"
                  onClick={() => loadPlan('载入「' + x.name + '」', x.config, x.reference ?? null)}
                >
                  载入
                </button>
                <button className="secondary" onClick={() => update(cfg, x, 0)}>
                  作为对照
                </button>
                <button
                  className="subtle"
                  aria-label="删除方案"
                  onClick={() => {
                    if (confirm('删除本地方案「' + x.name + '」？'))
                      store(saved.filter((_, j) => i !== j))
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </Modal>
      )}
      {pick && (
        <Modal title={'将' + character(pick).name + '加入队伍'} close={close}>
          <p className="hint">
            选择被替换的位置。新队员使用中档配装 · {roleFor(pick, pickRole).title}。
          </p>
          {team.map((x, i) => (
            <button key={i} className="member" onClick={() => replace(i, pick)}>
              <Avatar id={x.id} size={40} />
              {x.c.name}
              <ArrowRight size={15} />
              {character(pick).name}
            </button>
          ))}
        </Modal>
      )}
      {note && (
        <div className="toast" role="status">
          <CircleCheck size={16} />
          {note}
        </div>
      )}
      {dialog}
    </SwitchProvider>
  )
}
const root = createRoot(document.getElementById('root')!)
const demoKey = query.get('case')
if (demoKey) {
  import('../engine/presets').then(
    ({ scenarios }) => {
      demo = scenarios.find((s) => s.key === demoKey)
      root.render(<App />)
    },
    () => root.render(<p role="alert">示例未加载，请刷新重试。</p>),
  )
} else if (linkedId && query.has('target')) {
  // 初始化前确定一份可用快照，迟到的更新不能覆盖用户已经开始编辑的队伍。
  root.render(<p role="status">正在载入上榜配装…</p>)
  void prepareBoards().then(() => root.render(<App />))
} else root.render(<App />)
