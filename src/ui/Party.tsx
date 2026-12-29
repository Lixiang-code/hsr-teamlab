import { memberCode, coneSuffix } from './investment'
import { BudgetSelect, useBudget } from './Budget'
import { OperationStatus } from './OperationStatus'
import type { BattleProgress } from './manual'
import { useSwitchGuard, useGearSwitch } from './ProtectSwitch'
import { OutfitStudy } from './OutfitStudy'
import { winningLine } from '../engine/benchWinners'
import { BudgetTag } from './TeamBudget'
import { OrderTag } from './BoardOrder'
import { TacticTag, TacticGuide } from './BoardTactic'
import { WarehouseGuide } from './BoardWarehouse'
import { withoutWarehouse } from './warehouseDisplay'
import { RacePanel, TeamStyle } from './RacePanel'
import { referenceFor } from '../engine/rush'
import type { Grade } from '../engine/relicTypes'
import type { Lineup } from '../engine/lineups'
import { KingHP } from './KingHealth'
import { gradeLabel, buildGrade } from '../engine/gradeStars'
import { useState, useMemo } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Settings2,
  Swords,
  SlidersHorizontal,
  Save,
  GitCompareArrows,
  Users,
  Layers,
  LoaderCircle,
  Shield,
  BookOpen,
  ChartNoAxesCombined,
  Landmark,
  Flame,
  Boxes,
  Coins,
  Target,
  SquarePen,
} from 'lucide-react'
import { type Config, type Member, defaultEncounter, character, resolve } from '../engine/model'
import { allocateCones, updateMemberCones } from '../engine/coneAllocation'
import { singleCopy } from '../engine/coneTypes'
import { newMember } from '../engine/relics'
import { lineups } from '../engine/lineups'
import { benchModes, benchGrades, startingSkills, buildParty } from '../engine/teamBench'
import { modes, allStages, ratingStages, sprintStages, stageTag } from '../engine/stages'
import { pointLimit } from '../engine/capacity'
import { GearPanel, panelAttributes } from './GearPanel'
import { CalculationSwitch, ErrorSelect } from './Estimate'
import { StageInfo, StageSelect, initialStage, activeStage } from './Stages'
import { Modal, fmt, stat } from './common'
import { coneName } from './ConeFit'
import { Avatar, Traits, StatIcon, ConeIcon, SetIcon, Hint } from './Symbols'
import {
  GradePicker,
  Scores,
  Specialties,
  TeamFaces,
  ScoreHelp,
  useScores,
  HeroIndex,
} from './HeroIndex'
import './party.css'
export type PartyActions = {
  cfg: Config
  replaceConfig: (c: Config) => void
  go: (page: number) => void
  toKnights: () => void
  toGold: () => void
  toPool: () => void
  open: (name: string) => void
  autoEquip: (c: Config) => void
  ranked: (l: Lineup, tier: number, key: string, preview?: Config) => void
  stage: (name: string, choice?: string) => void
  edit: number
  select: (i: number) => void
  compare: () => void
  baseline?: string
  raceCompare: (stage: string, line: Lineup, grade: Grade) => void
}
function stageName(cfg: Config) {
  const m = cfg.encounter?.moc
  return (
    activeStage(cfg)?.name ??
    (m ? '混沌回忆 · ' + m.floor + ' 层' : cfg.encounter ? '自定义实战' : '固定单靶')
  )
}
function Tier({ m }: { m: Member }) {
  return (
    <small className="tier-label">
      {memberCode(m)}
      {m.exRank ? ' · 奇缘' : ''}
      {' · '}
      {m.mode === 'panel'
        ? '手填'
        : buildGrade(m)
          ? gradeLabel(buildGrade(m)!)
          : m.relicFit?.grade === '自定义'
            ? '自定义'
            : '自选'}
      {m.relicFit && buildGrade(m) && m.relicFit.grade !== buildGrade(m) && (
        <span className="tb-relic">遗器{gradeLabel(m.relicFit.grade)}</span>
      )}
    </small>
  )
}
function PartyToolbar({ a, equipment }: { a: PartyActions; equipment?: boolean }) {
  return (
    <div className="party-buttons">
      {equipment && (
        <button className="secondary gold-entry" aria-haspopup="dialog" onClick={a.toGold}>
          <Coins size={16} /> 加金助手
        </button>
      )}
      <button className="secondary" onClick={() => a.open('equip')}>
        <Layers size={15} />
        全队配装
      </button>
      <button className="secondary" onClick={a.compare}>
        <GitCompareArrows size={15} />
        {a.baseline ? '取消对照' : '设为基准'}
      </button>
      <button className="secondary" onClick={() => a.open('save')}>
        <Save size={15} />
        保存方案
      </button>
    </div>
  )
}
export function Party({ a }: { a: PartyActions }) {
  const { cfg, select, go, replaceConfig } = a
  const [swap, move] = useState(-1)
  const [pick, choose] = useState(-1)
  const [details, inspect] = useState(false)
  const ids = cfg.team.map((m) => m.id)
  const lineup = lineups.find((l) => ids.every((id, i) => id === l.team[i]))
  const { scores } = useScores(!!lineup)
  const data = scores?.rows.find((r) => r.id === lineup?.id)
  const tier = benchGrades.findIndex((g) => cfg.team.every((m) => buildGrade(m) === g))
  const [peek, showTier] = useState(1)
  const preset = useMemo(() => {
    if (!lineup || tier < 0) return
    const stage = activeStage(cfg)?.id ?? benchModes[0]
    const winner = winningLine(lineup, tier, stage)
    const original = buildParty(winner, stage, benchGrades[tier])
    if (
      cfg.team.every((m, i) => JSON.stringify(resolve(m)) === JSON.stringify(resolve(original.team[i])))
    )
      return winner
  }, [cfg, lineup, tier, scores])
  const pristine = !!preset
  const panels = useMemo(() => cfg.team.map(panelAttributes), [cfg.team])
  const review = useSwitchGuard()
  function exchange(i: number) {
    if (swap === i || swap === -1) {
      move(i === swap ? -1 : i)
      return
    }
    const team = [...cfg.team]
    ;[team[swap], team[i]] = [team[i], team[swap]]
    move(-1)
    replaceConfig({ ...withoutWarehouse(cfg), team })
  }
  function substitute(id: string) {
    const team = cfg.team.map((m, i) =>
      i !== pick || m.id === id ? m : newMember(id, buildGrade(m) ?? '高'),
    )
    const old = cfg.team[pick].id
    const techniques = cfg.encounter?.techniques?.filter((k) => k !== old)
    const updated = {
      ...withoutWarehouse(cfg),
      team,
      sp: Math.min(cfg.sp, pointLimit(team)),
      encounter: cfg.encounter ? { ...cfg.encounter, techniques } : undefined,
    }
    if (id !== old)
      review('更换队员', [cfg], [updated], ([c]) => {
        replaceConfig({ ...c, team: allocateCones(c.team) })
        choose(-1)
        move(-1)
      })
    else {
      choose(-1)
      move(-1)
    }
  }
  return (
    <div className="party-area">
      <div className="party-heading">
        <div>
          <div className="row wrap">
            <h1>{lineup?.name ?? '我的队伍'}</h1>
            {lineup && <TeamStyle line={lineup} />}
            <TacticTag tactic={cfg.tactic} />
            {lineup && preset && (
              <>
                <BudgetTag line={lineup} tier={tier} roles={preset.roles} compact />
                <OrderTag roles={preset.roles} />
              </>
            )}
            {data && (
              <>
                <button
                  className="team-rating"
                  onClick={() => {
                    showTier(tier < 0 ? 1 : tier)
                    inspect(true)
                  }}
                >
                  <ChartNoAxesCombined size={16} />
                  {!pristine && '原预设'}
                  <Scores row={data} tier={pristine ? tier : -1} />
                  <ChevronRight size={13} />
                </button>
                <Specialties row={data} />
                <ScoreHelp />
              </>
            )}
          </div>
          {lineup && <p>{lineup.why}</p>}
        </div>
        <PartyToolbar a={a} />
      </div>
      {swap !== -1 && (
        <div className="swap-note">
          选择另一名队员，与{character(ids[swap]).name}交换站位。
          <button className="link" onClick={() => move(-1)}>
            取消
          </button>
        </div>
      )}
      <div className="four-cards">
        {cfg.team.map((m, i) => {
          const { u, plan, focus, rows } = panels[i]
          const name = u.c.name
          const priority = focus.partyRows(rows)
          const gear = () => {
            select(i)
            go(9)
          }
          return (
            <section
              key={m.id}
              data-member={m.id}
              data-grade={buildGrade(m)}
              data-relic-grade={m.relicFit?.grade}
              className={'squad-member' + (swap === i ? ' moving' : '')}
            >
              <button
                type="button"
                className="squad-top"
                aria-label={swap >= 0 ? '与' + name + '交换' : name + '的配装'}
                onClick={() => (swap >= 0 ? exchange(i) : gear())}
              >
                <span className="slot-no">0{i + 1}</span>
                <Avatar id={m.id} size={91} />
                <strong>{name}</strong>
                <Traits id={m.id} />
                <Tier m={m} />
              </button>
              <div className="squad-body">
                <span className="squad-role">{m.mode === 'panel' ? '最终面板' : plan.title}</span>
                <dl className="stat-pairs" aria-label={name + '的重点属性'}>
                  {priority.map(({ key, label, icon, value, unit, emphasis }) => (
                    <div key={key} data-stat={key} {...emphasis}>
                      <dt>
                        <StatIcon name={icon} size={16} />
                        {label}
                      </dt>
                      <dd title={String(value)}>
                        {stat(value)}
                        {unit}
                      </dd>
                    </div>
                  ))}
                </dl>
                <button className="squad-cone" onClick={gear}>
                  <ConeIcon id={m.cone} size={31} />
                  <span>{m.cone ? coneName(m.cone) : '未装备光锥'}</span>
                  {m.cone && (
                    <small>
                      叠 {m.rank}
                      {coneSuffix(m.cone, m.rank)}
                      {singleCopy(m.cone) ? ' · 限一' : ''}
                    </small>
                  )}
                </button>
                <div className="squad-sets">
                  {[...new Set([m.set1, m.set2, m.planar].filter(Boolean))].map((id) => (
                    <SetIcon key={id} size={27} id={id} />
                  ))}
                  <button className="link" onClick={gear}>
                    调整配装
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>
              <div className="squad-foot">
                <button onClick={() => choose(i)} aria-label={'更换' + name}>
                  <Users size={14} />
                  换人
                </button>
                <button onClick={() => exchange(i)} aria-label={'交换' + name + '站位'}>
                  <ArrowLeftRight size={14} />
                  {swap === i ? '取消' : swap >= 0 ? '换至此处' : '换位'}
                </button>
              </div>
            </section>
          )
        })}
      </div>
      <div className="next-battle">
        <div>
          <small>挑战环境</small>
          <strong>{stageName(cfg)}</strong>
        </div>
        <span className="grow" />
        <button className="secondary pool-entry" onClick={a.toPool}>
          <Users size={16} /> 队伍对比
        </button>
        <button className="secondary gold-entry" aria-haspopup="dialog" onClick={a.toGold}>
          <Coins size={16} /> 加金助手
        </button>
        <button className="secondary" onClick={() => go(1)}>
          配速助手
        </button>
        <button className="primary" onClick={() => go(10)}>
          选择挑战
          <ArrowRight size={17} />
        </button>
      </div>
      {pick !== -1 && (
        <Modal title={'更换队员 · 0' + (pick + 1)} wide close={() => choose(-1)}>
          <HeroIndex cfg={cfg} replace={substitute} slot={pick} />
        </Modal>
      )}
      {details && data && lineup && (
        <Modal
          title={'预设强度 · ' + gradeLabel(benchGrades[peek]) + ' ' + data.tiers[peek].score + ' 分'}
          close={() => inspect(false)}
          wide
        >
          <p>
            {lineup.name}　<ScoreHelp />
          </p>
          {!pristine && <p className="warning">当前配装已变动，分数仅对应原始预设。</p>}
          <GradePicker four tier={peek} change={showTier} />
          <RacePanel
            key={peek}
            line={lineup}
            reference={referenceFor(lineup)}
            rival={scores?.rows.find((s) => s.id === lineup.vs)}
            compare={(stage) => {
              inspect(false)
              a.raceCompare(stage, lineup, benchGrades[peek])
            }}
            tier={peek}
            row={data}
            action={(i, preview) => {
              inspect(false)
              a.ranked(lineup, peek, i, preview)
            }}
          />
          <p className="hint">
            选择环境名称会载入该档位在对应关卡的上榜配装。复核时保留前三人实际配装，第四位生存角色取所选档位。
          </p>
        </Modal>
      )}
    </div>
  )
}
export function Equipment({ a }: { a: PartyActions }) {
  const { cfg, edit: i, open, go } = a
  const review = useGearSwitch(cfg, i)
  return (
    <div className="equipment-area">
      <div className="party-heading">
        <h1>角色配装</h1>
        <PartyToolbar a={a} equipment />
      </div>
      <div className="party-tabs" role="group" aria-label="切换队员">
        {cfg.team.map((m, j) => (
          <button key={m.id} aria-pressed={i === j} onClick={() => a.select(j)}>
            <Avatar id={m.id} size={42} />
            <span>
              <b>{character(m.id).name}</b>
              <Tier m={m} />
            </span>
          </button>
        ))}
      </div>
      <GearPanel
        review={review}
        member={cfg.team[i]}
        change={(v) => a.replaceConfig({ ...cfg, team: updateMemberCones(cfg.team, i, v) })}
        openAdvanced={() => open('edit')}
      />
      <div className="squad-nav">
        <button className="link" onClick={() => go(8)}>
          <ArrowLeft size={15} />
          查看队伍
        </button>
        <button className="primary" onClick={() => go(10)}>
          选择挑战 <ArrowRight size={16} />
        </button>
      </div>
    </div>
  )
}
type RunActions = {
  single: boolean
  selectBudget: (v: boolean) => void
  precision: number
  set: (n: number) => void
  run: () => void
  busy: boolean
  progress: BattleProgress | null
  cancel: () => void
}
const challengeStages = [...ratingStages, ...sprintStages, ...allStages]
const sceneOptions = new Map(
  ['avg', ...modes].map((key) => [
    key,
    challengeStages.filter((x) => (key === 'avg' ? x.neutral : x.mode === key && !x.neutral)),
  ]),
)
export function Challenge({ a, control }: { a: PartyActions; control: RunActions }) {
  const { cfg, go, replaceConfig, stage, open } = a,
    { precision, set, run, busy, cancel, progress, single, selectBudget } = control
  const budget = useBudget(single && !precision)
  const env = activeStage(cfg)
  const mode = env?.neutral ? 'avg' : (env?.mode ?? 'custom')
  const scenes = (key: string) => sceneOptions.get(key) ?? []
  const skills = cfg.encounter?.techniques ?? []
  function custom(fixed: boolean) {
    replaceConfig({
      ...withoutWarehouse(cfg),
      enemyLevel: 95,
      cycles: 3,
      encounter: fixed ? undefined : { ...defaultEncounter(), techniques: skills },
    })
  }
  const icon = [Boxes, Landmark, BookOpen, Flame, Shield, SlidersHorizontal]
  return (
    <div className="battle-area">
      <div className="party-heading">
        <h1>选择挑战</h1>
        <button className="return-team" onClick={() => go(8)}>
          <TeamFaces ids={cfg.team.map((m) => m.id)} size={31} /> 编辑队伍
          <ChevronRight size={14} />
        </button>
      </div>
      <div className="battle-layout">
        <section className="battle-card">
          <h2>
            <Target size={18} />
            挑战环境
            <Hint title="关卡和通用假想敌">
              <p>
                通用靶用固定参考队按当期关卡校准，移除赛期增益。普通王棋参与评分，绝境可单独试跑。正式节点保留原关卡规则。
              </p>
              <p>在取舍求解中可比较多个环境，或为虚构叙事、末日幻影和仲裁骑士分配队伍。</p>
            </Hint>
          </h2>
          <div className="mode-tiles">
            {['avg', ...modes, 'custom'].map((k, i) => {
              const Icon = icon[i]
              return (
                <button
                  key={k}
                  aria-pressed={k === mode}
                  onClick={() => {
                    if (mode !== k) k === 'custom' ? custom(false) : stage(initialStage(scenes(k)).id)
                  }}
                >
                  <Icon size={18} />
                  {['通用假想敌', '混沌回忆', '虚构叙事', '末日幻影', '异相仲裁', '自定义'][i]}
                </button>
              )
            })}
          </div>
          {env ? (
            <>
              <StageSelect
                stage={env}
                options={scenes(mode)}
                label="挑战关卡"
                change={(id) => stage(id)}
              />
              <KingHP id={env.id} />
              <StageInfo
                stage={env}
                choice={cfg.encounter?.challengeChoice}
                select={(key) => stage(env.id, key)}
              />
            </>
          ) : (
            <>
              <div className="seg">
                <button className={cfg.encounter ? 'active' : ''} onClick={() => custom(false)}>
                  自定义实战
                </button>
                <button className={!cfg.encounter ? 'active' : ''} onClick={() => custom(true)}>
                  固定单靶
                </button>
              </div>
              <div className="battle-preview">
                <b>{stageName(cfg)}</b>
                <span>Lv.{cfg.enemyLevel}</span>
                <span>{stageTag(cfg)}</span>
              </div>
              {!cfg.encounter && <p className="hint">单靶只估算直伤，不触发神君和奇缘追击。</p>}
            </>
          )}
          {cfg.encounter && (
            <div className="tactic-bar">
              <b>战前秘技</b>
              <div>
                {cfg.team.map((m) => (
                  <span
                    key={m.id}
                    title={
                      character(m.id).name + (skills.includes(m.id) ? ' · 秘技已启用' : ' · 秘技未启用')
                    }
                    role="img"
                    aria-label={
                      character(m.id).name + (skills.includes(m.id) ? '秘技已启用' : '秘技未启用')
                    }
                    className={skills.includes(m.id) ? '' : 'rest'}
                  >
                    <Avatar id={m.id} size={28} />
                  </span>
                ))}
              </div>
              <button
                className="link"
                onClick={() =>
                  replaceConfig({
                    ...cfg,
                    encounter: {
                      ...cfg.encounter!,
                      techniques: skills.length ? [] : startingSkills(cfg.team.map((m) => m.id)),
                    },
                  })
                }
              >
                {skills.length ? '全部关闭' : '推荐开启'}
              </button>
            </div>
          )}
          <div className="row between wrap">
            <button className="link" onClick={() => open('settings')}>
              <SlidersHorizontal size={15} />
              敌人、秘技与起始资源
            </button>
            {env?.peak ? (
              <button className="link" onClick={a.toKnights}>
                三骑士分队 <ChevronRight size={14} />
              </button>
            ) : (
              <button className="link" onClick={() => go(4)}>
                多队混沌回忆 <ChevronRight size={14} />
              </button>
            )}
          </div>
        </section>
        <section className="battle-card">
          <h2>
            <Settings2 size={18} />
            战斗设置
            <Hint title="推演与策略">
              <p>拟合自动按已录入的自动决策规则选择行动。智能寻优会先比较多组操作策略，耗时更长。</p>
              <p>单次直接显示回放，批量可按编号重放。快速预估不提供回放，解析期望只需一条序列。</p>
            </Hint>
          </h2>
          <div className="seg">
            {(['auto', 'smart'] as const).map((x) => (
              <button
                key={x}
                className={cfg.strategy === x ? 'active' : ''}
                onClick={() => replaceConfig({ ...cfg, strategy: x })}
              >
                {x === 'auto' ? '官方自动拟合' : '智能寻优'}
              </button>
            ))}
          </div>
          <WarehouseGuide
            choice={cfg.warehouse}
            fielded={cfg.team.some((m) => m.id === '1511')}
            remove={() => replaceConfig(withoutWarehouse(cfg))}
          />
          {cfg.tactic && (
            <TacticGuide
              tactic={cfg.tactic}
              remove={() => replaceConfig({ ...cfg, tactic: undefined })}
            >
              <small>仅对当前队伍、站位、关卡和增益生效。其余操作沿用上方策略。</small>
            </TacticGuide>
          )}
          <CalculationSwitch precision={precision} set={set} />
          <div className="battle-options">
            <BudgetSelect
              kind={precision ? 'estimate' : 'battle'}
              single={precision ? undefined : single}
              onChange={selectBudget}
            />
            {!!precision && <ErrorSelect precision={precision} set={set} />}
            <label>
              轮数
              <select
                disabled={!!env}
                value={cfg.cycles}
                onChange={(e) => replaceConfig({ ...cfg, cycles: +e.target.value })}
              >
                {env ? (
                  <option value={cfg.cycles}>{env.limit} 行动值</option>
                ) : (
                  Array.from({ length: Math.max(cfg.cycles, 10) }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} 轮
                    </option>
                  ))
                )}
              </select>
            </label>
          </div>
          <div className="battle-resources">
            <span>种子 {cfg.seed}</span>
            <span>
              战技点 {cfg.sp} / {pointLimit(cfg.team)}
            </span>
            <button className="link" onClick={() => open('settings')}>
              <SquarePen size={15} />
              编辑
            </button>
          </div>
          {a.baseline && (
            <div className="row between">
              <small>对照 · {a.baseline}</small>
              <button className="link" onClick={a.compare}>
                取消对照
              </button>
            </div>
          )}
          <OutfitStudy cfg={cfg} disabled={busy} apply={a.autoEquip} />
          <div className="battle-start">
            <OperationStatus budget={budget} active={busy} progress={progress}>
              {'seconds' in budget
                ? a.baseline
                  ? '两套方案共用时间预算'
                  : precision
                    ? '误差足够小时可提前结束'
                    : '可提前结束，样本不足时可补时'
                : budget.samples === 1
                  ? '保留完整回放'
                  : a.baseline
                    ? '每套方案各 1,000 场'
                    : '请保持页面打开'}
            </OperationStatus>
            <button className="primary" disabled={busy} onClick={run}>
              {busy ? (
                <>
                  <LoaderCircle size={17} className="spin" />
                  正在推演…
                </>
              ) : (
                <>
                  <Swords size={17} />
                  {precision ? '开始预估' : single ? '开始单次推演' : '开始批量推演'}
                </>
              )}
            </button>
            {busy && (
              <button className="link" onClick={cancel}>
                取消计算
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
