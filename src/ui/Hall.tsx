import { memberCode } from './investment'
import { useSwitchGuard } from './ProtectSwitch'
import { recoverConfig, recordSettings } from './manualChanges'
import { BudgetSelect, useBudget, budgetLabel } from './Budget'
import { OperationStatus } from './OperationStatus'
import { Avatar, StatIcon, PathIcon, ElementIcon } from './Symbols'
import './legacy-icons.css'
import { alignStars } from '../engine/gradeStars'
import { equipRecommended, defaultGrade } from '../engine/relics'
import { CalculationSwitch, EstimateResult, ErrorSelect, initialPrecision } from './Estimate'
import type { Estimate } from '../engine/estimate'
import { hallRequest, type PairMemo } from './hallRequest'
import { useState, useEffect, useRef, type SetStateAction } from 'react'
import { useManualTask, requestRun } from './manual'
import {
  Play,
  LoaderCircle,
  ChevronRight,
  Download,
  Upload,
  RotateCcw,
  Star,
  Swords,
  ArrowRight,
} from 'lucide-react'
import {
  character,
  draftQuerySchema,
  querySchema,
  defaultEncounter,
  type Config,
  type Member,
  type Query,
} from '../engine/model'
import { allocateCones, coneConflicts, fixedCone } from '../engine/coneAllocation'
import { enemyCatalog } from '../engine/enemyCatalog'
import { bossCatalog, sharedRoster } from '../engine/bossCatalog'
import { hallExample, hallSeed, identity, overlap, stageConfig, type HallOptions } from '../engine/hall'
import {
  mocSeasons,
  mocDefaults,
  mocEnemy,
  type MocSeasonId,
  type MocTurbulence,
  type MocSide,
} from '../engine/moc'
import { amphoreusExample, penaconyExample, planarcadiaExample } from '../engine/mocTeams'
import type { BrowserAnalysis as Analysis } from '../engine/analysis'
import { MemberEditor } from './Editors'
import { Results } from './Results'
import { AssumptionEditor } from './Waves'
import { Techniques } from './Techniques'
import { Num, stat, fmt, download } from './common'
import './hall.css'
import './damage300.css'
type Side = MocSide
type Plan = Query & { hall: HallOptions }
const copyKey = 'hsr:hall:1'
const pct = (x: number) => stat(x * 100) + '%'
const names = { upper: '上半', lower: '下半', third: '第三队' }
const fromURL = new URLSearchParams(location.search)
const calibration: Partial<Record<MocTurbulence, string>> = {
  pointSurge:
    '按每个笑点对应的生命百分比填写。首领实测约 0.35%，另有约 0.4% 的记录。跨波保留，下一轮再结算。',
  hitSurge: '按每点充能填写。一次完整攻击计一点，群攻、多段和弹射不重复。',
  ultimateRain: '逐段抽取目标，按每段扣除的生命上限比例填写。首领约 1.25%，其他目标暂同。',
  pursuitRain: '按每段扣除的生命上限比例填写。首领有 1.2% 和 1.25% 两种观察。',
  basicRain: '按每段扣除的生命上限比例填写。首领约 1.2%，其他目标暂同。',
  healthVolley: '输入首领每段生命百分比，精英按 5/3 倍估算，普通暂同精英。受击和耗血回复保留。',
  weaknessWave: '按单段真实伤害填写。缺少可靠数值时保留随机弱点和技能等级效果。',
  firstMark: '按首领每段生命百分比填写，其他敌人暂用同一比例。印记增伤另行计算。',
  burnMark: '按单个敌人每回合特殊灼烧的实际扣血量填写，战技命中的附加伤害另计。',
  memoVolley: '按目标当前阶段生命上限计算。精英和首领每段约 1.5%，普通目标暂用相同比例。',
  weakVolley: '精英有 2.5% 与 1.5% 两种记录，可分别试算。普通目标暂用精英比例。韧性保护时不积层。',
  spSurge: '按首领每段生命百分比填写，普通目标按十倍估算，精英暂同首领。回点只在波次开始。',
  guard: '按每层印记对单个目标的伤害填写。',
  trotterDamage: '按每次击杀扑满对单个目标的伤害填写。',
  dotTrotter:
    '按四种状态同时生效时对单个目标的每回合总伤害填写。四项暂按等额、各自 100% 基础概率判定，已有持续伤害的引爆另计。',
  doubleTrotter: '按每只扑满对单个精英或首领的伤害填写。',
  vulnerableMarks: '按精英或首领的比例填写。普通敌人按四倍估算，最高 100%。',
  powerMarks: '精英和普通敌人暂用相同比例，按当前阶段生命上限计算。',
  followVolley: '每段只打击一个存活目标。普通敌人暂按精英的比例估算。',
  exoVolley: '按单段伤害填写。虚韧性按原韧性的 25% 估算，两次击破分别计段。',
  lastingVolley: '按单段伤害填写。层数保留到下一轮，最多 15 段。',
}
// 首次进入和新建使用默认装备。历史导入、用户存档与各版本专用面板作为固定对照保留。
function Weaknesses({ values }: { values: readonly string[] }) {
  return values.length ? (
    <>
      {values.map((v, i) => (
        <span key={v}>
          {i ? '、' : ''}
          <ElementIcon name={v} size={14} />
          {v}
        </span>
      ))}
    </>
  ) : (
    <>无</>
  )
}
function equipInitial(c: Config): Config {
  return { ...c, team: c.team.map((m) => equipRecommended(alignStars(m, defaultGrade))) }
}
function withAvailableCones(plan: Plan): Plan {
  const teams = [plan.config, plan.hall.lower]
  if (plan.hall.third) teams.push(plan.hall.third)
  const members = teams.flatMap((c) => c.team)
  if (new Set(members.map((m) => identity(m.id))).size !== members.length) return plan
  const available = allocateCones(members)
  if (available === members) return plan
  const result = teams.map((c, index) => ({ ...c, team: available.slice(index * 4, index * 4 + 4) }))
  return { ...plan, config: result[0], hall: { ...plan.hall, lower: result[1], third: result[2] } }
}
function basePlan(): Plan {
  const { upper, lower } = hallExample()
  const s = mocSeasons.find((x) => x.id === fromURL.get('moc')) ?? mocSeasons[0]
  const floor = s.floors.find((x) => x.floor === Number(fromURL.get('floor')))?.floor ?? s.floors.length
  if (s.floors[floor - 1]?.third && fromURL.get('starward') === '1') {
    const teams = planarcadiaExample()
    return {
      config: equipInitial(teams.upper),
      hall: {
        season: s.id,
        floor,
        lower: equipInitial(teams.lower),
        third: equipInitial(teams.third),
        enabled: true,
      },
    }
  }
  return {
    config: equipInitial(upper),
    hall: { season: s.id, floor, lower: equipInitial(lower), enabled: true },
  }
}
let workingPlan: Plan | undefined
const preview = fromURL.has('moc') || fromURL.has('case') || fromURL.has('view')
function recoverPlan(p: Plan): Plan {
  return {
    ...p,
    config: recoverConfig(p.config),
    hall: {
      ...p.hall,
      lower: recoverConfig(p.hall.lower),
      third: p.hall.third && recoverConfig(p.hall.third),
    },
  }
}
function read(): Plan {
  if (workingPlan) return workingPlan
  if (!preview)
    try {
      const data = JSON.parse(localStorage.getItem(copyKey) ?? 'null')
      const parsed = draftQuerySchema.safeParse(data)
      if (parsed.success && parsed.data.hall) return recoverPlan(parsed.data as Plan)
    } catch {}
  return withAvailableCones(basePlan())
}
function squad(c: Config) {
  return {
    ...c,
    cycles: 3,
    encounter: {
      ...defaultEncounter(),
      rules: c.encounter?.rules,
      priority: c.encounter?.priority,
      techniques: c.encounter?.techniques?.filter((id) => c.team.some((m) => m.id === id)),
    },
  }
}
export function Hall({
  current,
  saved,
  copy,
}: {
  current: Config
  saved: { name: string; config: Config }[]
  copy: (c: Config) => void
}) {
  const [plan, savePlan] = useState(read),
    [selectedSide, select] = useState<Side>('upper')
  const lastThird = useRef<Config | undefined>(plan.hall.third)
  const [precision, choosePrecision] = useState(initialPrecision)
  const [single, setSingle] = useState(false)
  const budget = useBudget(single && !precision)
  const [forecast, reportEstimate] = useState<Estimate | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const previous = useRef<PairMemo | null>(null)
  const [reused, mark] = useState('')
  const [output, show] = useState<Analysis | null>(null)
  const [outdated, markOutdated] = useState(false)
  const { busy: waiting, error, fail: warn, cancel, start, progress } = useManualTask()
  function invalidate() {
    cancel()
    if (output || forecast) markOutdated(true)
    show(null)
    reportEstimate(null)
    mark('')
  }
  function revise(next: SetStateAction<Plan>) {
    invalidate()
    savePlan(next)
  }
  function setPrecision(n: number) {
    invalidate()
    if (n) setSingle(false)
    choosePrecision(n)
  }
  function selectBudget(nextSingle: boolean) {
    invalidate()
    previous.current = null
    setSingle(nextSingle)
  }
  const [edit, member] = useState<{ s: Side; i: number } | null>(null)
  const upload = useRef<HTMLInputElement>(null)
  const opt = plan.hall,
    upper = plan.config,
    lower = opt.lower,
    season = mocSeasons.find((s) => s.id === opt.season)!
  const floor = season.floors[opt.floor - 1],
    third = opt.third
  const sides: Side[] = third ? ['upper', 'lower', 'third'] : ['upper', 'lower']
  const view = selectedSide === 'third' && !third ? 'upper' : selectedSide
  const dups = Array.from(
    new Set([
      ...overlap(upper, lower),
      ...(third ? [...overlap(upper, third), ...overlap(lower, third)] : []),
    ]),
  )
  const side = (s: Side) => (s === 'upper' ? upper : s === 'lower' ? lower : third!)
  const members = sides.flatMap((s) => side(s).team)
  const conflicts = coneConflicts(members)
  const report = (s: Side) =>
    s === 'upper' ? output!.report : s === 'lower' ? output!.hall!.lower : output!.hall!.third!
  const title = third ? '三队' : '双队'
  function enableThird(a = upper, b = lower, previous = lastThird.current) {
    const teams = planarcadiaExample()
    const candidates = [
      previous,
      teams.third,
      teams.lower,
      amphoreusExample().lower,
      penaconyExample().upper,
      hallExample().lower,
    ]
    const selected =
      candidates.find((c) => !!c && !overlap(a, c).length && !overlap(b, c).length) ?? teams.third
    if (selected === previous) return selected
    const added = equipInitial(selected)
    if (overlap(a, added).length || overlap(b, added).length || overlap(a, b).length) return added
    const existing = [...a.team, ...b.team].map((m) => ({ ...m, conePinned: true }))
    return { ...added, team: allocateCones([...existing, ...added.team]).slice(existing.length) }
  }
  function rememberThird() {
    if (third) lastThird.current = third
  }
  const review = useSwitchGuard()
  function replacePlan(next: Plan, label: string) {
    const teams = (p: Plan) => [p.config, p.hall.lower, ...(p.hall.third ? [p.hall.third] : [])]
    review(label, teams(plan), teams(next), ([config, lower, third]) =>
      revise({ ...next, config, hall: { ...next.hall, lower, third } }),
    )
  }
  const modify = (c: Partial<Config>) =>
    revise((v) => ({
      ...v,
      config: recordSettings(v.config, { ...v.config, ...c }, ['seed', 'strategy']),
    }))
  const options = (c: Partial<HallOptions>) => revise((v) => ({ ...v, hall: { ...v.hall, ...c } }))
  const setParty = (s: Side, c: Config) =>
    s === 'upper'
      ? revise((v) => ({
          ...v,
          config: {
            ...v.config,
            team: c.team,
            encounter: squad(c).encounter,
            manualSettings: c.manualSettings,
            manualTechniques: c.manualTechniques,
          },
        }))
      : s === 'lower'
        ? options({ lower: squad(c) })
        : options({ third: squad(c) })
  function saveMember(m: Member) {
    if (!edit) return
    const c = side(edit.s)
    const next = squad({ ...c, team: c.team.map((u, i) => (i === edit.i ? m : u)) })
    setParty(edit.s, recordSettings(c, next, ['techniques']))
    member(null)
  }
  function setSeason(id: MocSeasonId) {
    const list = mocSeasons.find((s) => s.id === id)!.floors
    rememberThird()
    const nextFloor = Math.min(opt.floor, list.length)
    options({
      third: list[nextFloor - 1]?.third ? opt.third : undefined,
      season: id,
      floor: Math.min(opt.floor, list.length),
      fixed: undefined,
      pct: undefined,
      elitePct: undefined,
      enabled: true,
    })
  }
  // 草稿可随时编辑和持久化，推演只能由按钮发起。
  useEffect(() => {
    if (!draftQuerySchema.safeParse(plan).success) return
    workingPlan = plan
    if (!preview)
      try {
        localStorage.setItem(copyKey, JSON.stringify(plan))
      } catch {}
  }, [plan])
  function run(method: number) {
    const q = querySchema.safeParse(
      'samples' in budget ? { ...plan, config: { ...plan.config, samples: budget.samples } } : plan,
    )
    if (!q.success) {
      warn(q.error.issues[0].message)
      return
    }
    if (method !== precision) choosePrecision(method)
    // 各次限时的样本数可能不同，只在定长推演中复用未改动分队的配对标记。
    const cached = output || 'seconds' in budget ? null : previous.current
    reportEstimate(null)
    show(null)
    mark('')
    if (method) {
      void start(
        (signal, report) => requestRun<Estimate>(q.data, method, signal, report, budget),
        (value, ms) => {
          reportEstimate(value)
          setElapsed(ms)
          markOutdated(false)
        },
      )
    } else {
      void start(
        (signal, report) => hallRequest(q.data as Plan, cached, signal, undefined, report, budget),
        (latest, ms) => {
          previous.current = 'samples' in budget ? latest.memo : null
          mark(latest.reused)
          show(latest.result)
          setElapsed(ms)
          markOutdated(false)
        },
      )
    }
  }
  function exportPlan(): Plan {
    const n = output?.report.n ?? ('samples' in budget ? budget.samples : undefined)
    if (!n) return plan
    return {
      config: { ...upper, samples: n },
      hall: {
        ...opt,
        lower: { ...lower, samples: n },
        third: third ? { ...third, samples: n } : undefined,
      },
    }
  }
  const aggregate = output?.hall?.summary
  const selected = stageConfig(side(view), view, opt)
  const trial = {
    ...selected,
    strategy: upper.strategy,
    samples: output?.report.n ?? upper.samples,
    seed: hallSeed(upper.seed, view),
  }
  const defaults = mocDefaults(opt.season, opt.floor)
  const canTune = defaults.pct !== undefined
  const fixed = defaults.fixed !== undefined
  const dual = season.turbulence === 'weakVolley'
  const tuned = canTune ? opt.pct : opt.fixed
  const standard = defaults.pct ?? defaults.fixed ?? 0
  const tuneLabel =
    season.turbulence === 'burnMark'
      ? '每回合灼烧伤害'
      : ['weaknessWave', 'summonWave'].includes(season.turbulence)
        ? '每段真实伤害'
        : canTune && season.number >= 30
          ? '首领生命比例 %'
          : season.turbulence === 'dotTrotter'
            ? '四项合计伤害'
            : season.turbulence === 'vulnerableMarks'
              ? '精英生命比例 %'
              : season.turbulence === 'powerMarks'
                ? '满层生命比例 %'
                : canTune
                  ? '每段生命比例 %'
                  : ['exoVolley', 'lastingVolley'].includes(season.turbulence)
                    ? '每段固定伤害'
                    : '每次固定伤害'
  async function importPlan(file?: File) {
    if (!file) return
    try {
      const q = draftQuerySchema.parse(JSON.parse(await file.text()))
      if (!q.hall) throw Error()
      replacePlan(recoverPlan(q as Plan), '导入混沌分队')
    } catch {
      warn('请选择完整的双队或三队配置 JSON，检查角色是否重复。单队可从已保存方案载入。')
    }
  }
  return (
    <div className="hall-view stack">
      <section className="hall-season card">
        <div className="hall-top">
          <label>
            期数与规则
            <select
              aria-label="混沌期数"
              value={opt.season}
              onChange={(e) => setSeason(e.target.value as MocSeasonId)}
            >
              {['1.', '2.', '3.', '4.'].map((v) => (
                <optgroup key={v} label={v + 'x 混沌回忆'}>
                  {mocSeasons
                    .filter((s) => s.version.startsWith(v))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.version}　·　第 {s.number} 期　{s.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="hall-floors">
            <span>层数 · 敌方 Lv.{floor.level}</span>
            <div role="group" aria-label="层数">
              {season.floors.map((row) => (
                <button
                  key={row.floor}
                  aria-label={'第 ' + row.floor + ' 层'}
                  aria-pressed={opt.floor === row.floor}
                  onClick={() => {
                    rememberThird()
                    if (row.floor !== opt.floor)
                      options({
                        third: row.third ? opt.third : undefined,
                        floor: row.floor,
                        fixed: undefined,
                        pct: undefined,
                        elitePct: undefined,
                      })
                  }}
                >
                  {row.floor}
                </button>
              ))}
            </div>
          </div>
        </div>
        {floor.third && (
          <div className="row between wrap hall-starward">
            <div className="seg" role="group" aria-label="挑战模式">
              <button
                aria-pressed={!third}
                className={!third ? 'active' : ''}
                onClick={() => {
                  if (third) {
                    rememberThird()
                    options({ third: undefined })
                  }
                }}
              >
                常规双队
              </button>
              <button
                aria-pressed={!!third}
                className={third ? 'active' : ''}
                onClick={() => {
                  if (!third) options({ third: enableThird() })
                }}
              >
                星启三队
              </button>
            </div>
            <small>
              {third
                ? '第三队单独出战。三星且剩余至少 33 轮获得棱彩星。'
                : '开启星启模式可加入第三队，角色不能重复。'}
            </small>
          </div>
        )}
        <div className="row between wrap hall-period">
          <small>
            {season.start} 至 {season.end}　·　{third ? '三队' : '两队'}共用 {third ? 45 : floor.turns}{' '}
            轮
          </small>
          <a
            href={'https://www.hsrarchive.cc/endgame/moc/' + opt.season + '/'}
            target="_blank"
            rel="noreferrer"
          >
            关卡资料 ↗
          </a>
        </div>
        <div className="stage-goals" aria-label="本层目标">
          <b>通关后每项 1 星</b>
          {(third ? [15, 30] : floor.stars).map((n, i) => (
            <span key={i}>剩余 ≥ {n} 轮</span>
          ))}
          <span>全员存活</span>
          {third && <span>棱彩星 · 三星且剩余 ≥ 33 轮</span>}
        </div>
        <div className="hall-effect">
          <div>
            <strong>记忆紊流</strong>
            <button
              type="button"
              role="switch"
              aria-checked={opt.enabled !== false}
              onClick={() => options({ enabled: opt.enabled === false })}
            >
              {opt.enabled !== false ? '启用' : '关闭'}
            </button>
          </div>
          <p>
            {opt.enabled === false && <b>本次不计入紊流。 </b>}
            {season.summary}
          </p>
          {(canTune || fixed) && opt.enabled !== false && (
            <label>
              {tuneLabel}
              <Num
                key={opt.season + '-' + opt.floor}
                min={0}
                max={canTune ? 100 : 1e8}
                value={tuned ?? standard}
                onChange={(v) => options(canTune ? { pct: v } : { fixed: v })}
              />
            </label>
          )}
          {dual && opt.enabled !== false && (
            <label>
              精英生命比例 %
              <Num
                key={'elite-' + opt.floor}
                min={0}
                max={100}
                value={opt.elitePct ?? 2.5}
                onChange={(elitePct) => options({ elitePct })}
              />
            </label>
          )}
        </div>
        {(canTune || fixed) && opt.enabled !== false && (
          <small className="hall-limit">
            {dual
              ? '每段按精英 ' +
                fmt(opt.elitePct ?? 2.5, 2) +
                '%、首领 ' +
                fmt(opt.pct ?? standard, 2) +
                '% 计算。'
              : (tuned ?? standard) === 0
                ? canTune
                  ? '比例伤害未计入。'
                  : '固定伤害未计入。'
                : tuned !== undefined
                  ? '本层按输入值计算。'
                  : '本层暂按 ' + fmt(standard) + (canTune ? '%' : '') + ' 估算。'}
            {season.turbulence === 'summonWave'
              ? '按一次群攻对单个敌人的伤害填写。十二层暂取实战区间 ' +
                fmt(70000) +
                ' 至 ' +
                fmt(90000) +
                ' 的中间值。'
              : (calibration[season.turbulence] ?? '按当前阶段生命上限估算，每段实际比例待核。')}
            换层后恢复该层默认值。
            {(tuned !== undefined || (dual && opt.elitePct !== undefined)) && (
              <button
                className="link"
                onClick={() => options({ pct: undefined, fixed: undefined, elitePct: undefined })}
              >
                恢复默认
              </button>
            )}
          </small>
        )}
        {floor.groupStarts?.[0]?.length === 2 && (
          <label className="hall-groups">
            开怪方式
            <select
              aria-label="开怪方式"
              value={opt.separate ? 'separate' : 'joined'}
              onChange={(e) => options({ separate: e.target.value === 'separate' })}
            >
              <option value="joined">聚怪连战 · 两波</option>
              <option value="separate">分别开怪 · 两次战斗</option>
            </select>
            <small>
              {opt.separate
                ? '承接生命和能量，重新结算开战效果。默认只在第一组使用秘技。'
                : '共享护盾和战技点，第二波不重复入场。'}
            </small>
          </label>
        )}
        {floor.notes
          .filter((note) => !note.includes('固定伤害'))
          .map((note) => (
            <small key={note} className="hall-limit">
              {note}
            </small>
          ))}
      </section>
      <div className={'hall-teams' + (third ? ' starward' : '')}>
        {sides.map((s) => {
          const c = side(s),
            row = floor[s]!
          return (
            <section key={s} className="card hall-side">
              <div className="row between wrap">
                <h2>
                  <Swords size={16} />
                  {names[s]}　<small>{row.length} 波</small>
                </h2>
                <select
                  aria-label={names[s] + '载入阵容'}
                  value=""
                  onChange={(e) => {
                    const v = e.target.value
                    if (!v) return
                    const source = squad(v === 'current' ? current : saved[Number(v)].config)
                    const next =
                      s === 'upper'
                        ? {
                            ...upper,
                            team: source.team,
                            encounter: source.encounter,
                            manualTechniques: source.manualTechniques,
                            manualSettings: [
                              ...new Set([
                                ...(upper.manualSettings ?? []).filter(
                                  (k) => !['techniques', 'rules', 'priority', 'formation'].includes(k),
                                ),
                                ...(source.manualSettings ?? []).filter((k) =>
                                  ['techniques', 'rules', 'priority', 'formation'].includes(k),
                                ),
                              ]),
                            ],
                          }
                        : source
                    review('载入' + names[s] + '阵容', [side(s)], [next], ([selected]) =>
                      setParty(s, selected),
                    )
                  }}
                >
                  <option value="">载入阵容</option>
                  <option value="current">推演台当前队伍</option>
                  {saved.map((q, j) => (
                    <option key={j} value={j}>
                      {q.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="hall-roster">
                {row.map((wave, k) => (
                  <div key={k}>
                    <span>第 {k + 1} 波</span>
                    <div>
                      {wave.map((x, j) => {
                        const id = x.enemyId!,
                          e = enemyCatalog[id],
                          shared =
                            id === '4014030'
                              ? ['4012070', '4014030', '4012071']
                              : id === '4014020'
                                ? ['4014012']
                                : sharedRoster[id]
                        return (
                          <details key={j}>
                            <summary>
                              <b>{e.name}</b>
                              {x.pollution ? ' · 污染 ' + x.pollution : ''}
                              {(x.phases ?? 1) > 1 ? ' × ' + x.phases + ' 阶' : ''}
                            </summary>
                            <p>
                              <StatIcon name="hp" size={14} />
                              {x.phaseHP
                                ? x.phaseHP.map((v) => fmt(v)).join(' / ') + ' 分阶段生命'
                                : fmt(x.hp) + ((x.phases ?? 1) > 1 ? ' 每阶段生命' : ' 生命')}
                              {shared ? (
                                <>
                                  {' '}
                                  · {id === '4014020' ? '前台实体' : shared.length + ' 个目标共享'}
                                  {shared.map((member, index) => {
                                    const p = mocEnemy(member, floor.level, true, opt.season, s)
                                    return (
                                      <span key={index}>
                                        <br />
                                        {index + 1}. {enemyCatalog[member].name} · {p.toughness} 韧性 ·{' '}
                                        <StatIcon name="spd" size={14} />
                                        {stat(p.spd)} 速 · 弱点 <Weaknesses values={p.weaknesses} />
                                      </span>
                                    )
                                  })}
                                </>
                              ) : (
                                <>
                                  {' '}
                                  · {bossCatalog[id]?.noToughness
                                    ? '无韧性'
                                    : x.toughness + ' 韧性'} · <StatIcon name="spd" size={14} />
                                  {stat(x.spd)} 速 · 弱点 <Weaknesses values={x.weaknesses} />
                                </>
                              )}
                              {x.autoId && (
                                <>
                                  <br />
                                  关卡个体 {x.autoId}
                                </>
                              )}
                              <br />
                              {bossCatalog[id]?.phaseNotes.join(' ') ?? e.note}
                            </p>
                          </details>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hall-lineup">
                {c.team.map((u, i) => {
                  const ch = character(u.id)
                  return (
                    <button
                      key={i}
                      className={dups.some((id) => identity(id) === identity(u.id)) ? 'clash' : ''}
                      onClick={() => member({ s, i })}
                    >
                      <Avatar id={u.id} size={35} />
                      <span>
                        <b>
                          {ch.name}
                          <span className="legacy-hall-traits" aria-hidden>
                            <ElementIcon name={ch.element} size={14} />
                            <PathIcon name={ch.path} size={14} />
                          </span>
                        </b>
                        <small>
                          {memberCode(u)}
                          {u.exRank ? ' · 奇缘' : ''}　·　
                          <StatIcon name="spd" size={13} />
                          {stat(resolveSpeed(u))} 速
                        </small>
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  )
                })}
              </div>
              <Techniques
                config={c}
                onChange={(next) => setParty(s, recordSettings(c, next, ['techniques']))}
              />
              <AssumptionEditor
                config={c}
                patch={(changes) =>
                  setParty(
                    s,
                    recordSettings(c, { ...c, encounter: { ...c.encounter!, ...changes } }, [
                      'priority',
                      'rules',
                    ]),
                  )
                }
              />
              <div className="row between">
                <button
                  className="link"
                  onClick={() =>
                    copy({
                      ...stageConfig(c, s, opt),
                      samples: output?.report.n ?? upper.samples,
                      strategy: upper.strategy,
                      seed: hallSeed(upper.seed, s),
                    })
                  }
                >
                  在推演台分析此队 <ArrowRight size={13} />
                </button>
                <button
                  className="link"
                  disabled={!output && !forecast}
                  onClick={() => {
                    select(s)
                    document.getElementById('hall-replay')?.scrollIntoView({ block: 'start' })
                  }}
                >
                  {precision ? '查看预估' : '查看回放'}
                </button>
              </div>
            </section>
          )
        })}
      </div>
      <div className="hall-method manual-status">
        <CalculationSwitch precision={precision} set={setPrecision} />
        <OperationStatus budget={budget} active={waiting} progress={progress}>
          {outdated
            ? '配置已更改，上次结果已失效。'
            : output
              ? '已完成 ' +
                fmt(output.report.n) +
                ' 组 · ' +
                fmt(elapsed / 1000, 2) +
                ' 秒' +
                (reused ? ' · ' + reused : '')
              : forecast
                ? '已完成伤害预估'
                : 'seconds' in budget
                  ? title + '共用 ' + budgetLabel(budget) + '，同批配对，可提前结束'
                  : precision
                    ? '按设定场数抽样'
                    : '仅改一队时可复用其他队伍的结果'}
        </OperationStatus>
        {waiting && (
          <button type="button" className="cancel-run" onClick={cancel}>
            取消计算
          </button>
        )}
        <button
          type="button"
          className="primary hall-launch"
          disabled={waiting || !!dups.length || !!conflicts.length}
          onClick={() => run(precision)}
        >
          {waiting ? <LoaderCircle className="spin" size={15} /> : <Play size={15} />}
          {waiting
            ? '计算中…'
            : precision
              ? '开始' + title + '预估'
              : '开始' + title + '推演 · ' + budgetLabel(budget, '组')}
        </button>
      </div>
      <section className={'card hall-controls' + (precision ? ' hall-budget-fast' : '')}>
        <label>
          策略
          <select
            aria-label={third ? '三队策略' : '两队策略'}
            value={upper.strategy}
            onChange={(e) => modify({ strategy: e.target.value as Config['strategy'] })}
          >
            <option value="auto">官方自动拟合</option>
            <option value="smart">智能寻优</option>
          </select>
        </label>
        <BudgetSelect
          kind={precision ? 'estimate' : 'battle'}
          single={precision ? undefined : single}
          unit="组"
          onChange={selectBudget}
        />
        {!!precision && <ErrorSelect precision={precision} set={setPrecision} />}
        <label>
          随机种子
          <Num
            value={upper.seed}
            min={0}
            max={4294967295}
            step={1}
            onChange={(v) => modify({ seed: v })}
          />
        </label>
        <div className="row wrap">
          <button className="secondary" onClick={() => upload.current?.click()}>
            <Upload size={15} />
            导入
          </button>
          <button
            className="secondary"
            disabled={!!dups.length}
            onClick={() =>
              download(
                '混沌-' + season.number + '-' + opt.floor + '.json',
                JSON.stringify(exportPlan(), null, 2),
              )
            }
          >
            <Download size={15} />
            导出
          </button>
          <button
            className="link"
            onClick={() => {
              const teams = hallExample()
              replacePlan(
                {
                  config: teams.upper,
                  hall: {
                    ...opt,
                    lower: teams.lower,
                    third: third
                      ? enableThird(teams.upper, teams.lower, planarcadiaExample().third)
                      : undefined,
                  },
                },
                '切换混沌示例队伍',
              )
            }}
          >
            <RotateCcw size={13} />
            示例队伍
          </button>
          {[
            { label: '2.x 示例队伍', title: '上半流萤击破队，下半飞霄追击队', create: penaconyExample },
            {
              label: '3.x 示例队伍',
              title: '上半大黑塔智识队，下半遐蝶忆灵队',
              create: amphoreusExample,
            },
            {
              label: '4.x 示例队伍',
              title: '上半火花，下半艾莲，星启第三队银狼LV.999',
              create: planarcadiaExample,
            },
          ].map(({ label, title, create }) => (
            <button
              key={label}
              className="link"
              title={title}
              onClick={() => {
                const teams = create()
                replacePlan(
                  {
                    config: {
                      ...teams.upper,
                      strategy: upper.strategy,
                      samples: upper.samples,
                      seed: upper.seed,
                    },
                    hall: {
                      ...opt,
                      lower: teams.lower,
                      third: third
                        ? enableThird(teams.upper, teams.lower, planarcadiaExample().third)
                        : undefined,
                    },
                  },
                  '切换' + label,
                )
              }}
            >
              {label}
            </button>
          ))}
          <input
            type="file"
            ref={upload}
            accept=".json"
            hidden
            onChange={(e) => {
              void importPlan(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </div>
      </section>
      <small className="hall-hint">
        初次载入采用中配遗器。常规能量从 50% 开始，初始战技点 3。每队使用独立随机流。2.x
        示例为流萤和飞霄两队，3.x 示例为大黑塔和遐蝶两队。4.x
        示例为火花和艾莲，星启第三队为银狼LV.999。均采用零星魂自定义面板。历史期数决定敌人与紊流，不回退角色版本。
      </small>
      {dups.length > 0 ? (
        <div role="alert" className="warning">
          {third ? '三队' : '上下半'}角色重复，请替换 {dups.map((x) => character(x).name).join('、')}。
        </div>
      ) : conflicts.length ? (
        <div className="warning row wrap" role="alert">
          {conflicts.join('。')}。手动或固定的光锥须自行调整。
          {!coneConflicts(members.filter(fixedCone)).length && (
            <button className="link" onClick={() => revise(withAvailableCones(plan))}>
              自动分配可调整的光锥
            </button>
          )}
        </div>
      ) : error ? (
        <div className="warning" role="alert">
          {error}
        </div>
      ) : null}
      {precision > 0 && forecast && (
        <div id="hall-replay">
          <EstimateResult data={forecast} elapsed={elapsed} budget={budget} full={() => run(0)} />
        </div>
      )}
      {aggregate && output?.hall && (
        <>
          <section className="hall-score">
            <div>
              <small>同场达成三星</small>
              <strong>{pct(aggregate.threeRate)}</strong>
              <span>
                {aggregate.counts[3]} / {aggregate.n} 组
              </span>
            </div>
            <div>
              <small>{third ? '三队' : '两队'}通关率</small>
              <strong>{pct(aggregate.clearRate)}</strong>
              <span>{aggregate.clears} 组通过</span>
            </div>
            <div>
              <small>通关平均耗轮</small>
              <strong>{aggregate.mean == null ? '—' : fmt(aggregate.mean, 2)}</strong>
              <span>{third ? '按三队合计' : '按上下半合计'}</span>
            </div>
            <div className="hall-stars">
              {[3, 2, 1, 0].map((k) => (
                <div key={k}>
                  <span>
                    {k > 0
                      ? Array.from({ length: k }, (_, j) => (
                          <Star key={j} size={13} fill="currentColor" />
                        ))
                      : '零星或失败'}
                  </span>
                  <i>
                    <b style={{ width: pctBar(aggregate.counts[k], aggregate.n) }} />
                  </i>
                  <span>{aggregate.counts[k]} 组</span>
                </div>
              ))}
            </div>
          </section>
          {sides.every((s) => report(s).damage300) && (
            <section className="card damage300-hall">
              <h2>各队前 300 行动值平均总伤</h2>
              <div className="damage300-values">
                {sides.map((s) => (
                  <div key={s}>
                    <small>{names[s]}</small>
                    <b>{fmt(report(s).damage300.mean)}</b>
                  </div>
                ))}
              </div>
              <p className="hint">每队单独统计 0 ≤ 行动值 &lt; 300。短窗口或提前结束只计已推演部分。</p>
            </section>
          )}
          <div className="hall-evidence">
            {aggregate.prismatic != null && (
              <p>
                <b>棱彩星率 {pct(aggregate.prismaticRate!)}</b>　{aggregate.prismatic} / {aggregate.n}{' '}
                组
              </p>
            )}
            <p>
              上半未过 {aggregate.failedUpper} 组　·　下半未过 {aggregate.failedLower} 组
              {third ? '　·　第三队未过 ' + aggregate.failedThird + ' 组' : ''}　·　合计超时{' '}
              {aggregate.timeout} 组
            </p>
            <p>
              首组耗轮　上半 {aggregate.firstRun.upper}　+　下半 {aggregate.firstRun.lower}
              {third ? '　+　第三队 ' + aggregate.firstRun.third : ''}　·　
              {aggregate.firstRun.clear
                ? aggregate.firstRun.stars + ' 星' + (aggregate.firstRun.prismatic ? ' · 棱彩星' : '')
                : '未通关'}
            </p>
          </div>
          <div id="hall-replay" className="hall-replay row between wrap">
            <h2>分队报告</h2>
            <div className="seg">
              {sides.map((s) => (
                <button key={s} className={s === view ? 'active' : ''} onClick={() => select(s)}>
                  {names[s]} · {pct(report(s).combat!.winRate)}
                </button>
              ))}
            </div>
          </div>
          <div className="hall-limit">
            各队独立结算。查看同一组时，请在各队输入相同样本编号。分位样本按各队的伤害分别选取。
          </div>
          <Results
            key={view + JSON.stringify(plan)}
            cfg={trial}
            data={{ ...output, report: report(view) }}
          />
        </>
      )}
      {edit && (
        <MemberEditor
          key={edit.s + edit.i}
          cfg={side(edit.s)}
          i={edit.i}
          save={saveMember}
          close={() => member(null)}
        />
      )}
    </div>
  )
}
import { resolve } from '../engine/model'
function resolveSpeed(m: Member) {
  return resolve(m).spd
}
function pctBar(v: number, n: number) {
  return (v / n) * 100 + '%'
}
