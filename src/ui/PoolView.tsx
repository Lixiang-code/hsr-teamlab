import { type RefObject, useEffect, useState } from 'react'
import { ArrowLeftRight, Check, ChevronRight, Lock, Play, Plus, Square, Undo2, X } from 'lucide-react'
import { character, identity, type Config, type Member } from '../engine/model'
import { buildGrade, gradeLabel } from '../engine/gradeStars'
import { roleFor } from '../engine/relicPlans'
import { type Grade } from '../engine/relicTypes'
import { battleLimit } from '../engine/stages'
import {
  availableGoals,
  openingMode,
  poolConfig,
  poolGroups,
  type OpeningMode,
} from '../engine/poolTeams'
import type { TeamGoal } from '../engine/teamStudy'
import { memberCode } from './investment'
import { Avatar, Hint } from './Symbols'
import { coneName } from './ConeFit'
import { activeStage, StageInfo, StageModal, stageTitle } from './Stages'
import { stageSetup } from '../engine/stageSetup'
import { MemberEditor } from './Editors'
import { coneConflicts, fixedCone, singleCopy } from '../engine/coneAllocation'
import { BudgetSelect, useBudget } from './Budget'
import { useStudyWorker } from './useStudyWorker'
import { useGearSwitch } from './ProtectSwitch'
import { PoolPicker } from './PoolPicker'
import {
  adaptInvestment,
  defaultPoolInvestment,
  jointCount,
  type PoolInvestment,
} from '../engine/poolInvestment'
import { PoolInvest } from './PoolInvest'
import { JointResults, JointProgress } from './JointResults'
import { PoolHall } from './PoolHall'
import { PoolReport, PoolGoal, type PoolLoad } from './PoolReport'
import './pool.css'

type Props = {
  input: Config
  saved: { name: string; config: Config }[]
  load: PoolLoad
  cache: RefObject<PoolCache | null>
}
export type PoolCache = {
  input: Config
  draft: Draft
  env: Config
  goal: TeamGoal
  opening: OpeningMode
  strategy: Config['strategy']
  investment?: PoolInvestment
}
type Draft = { members: Member[]; required: string[] }

function usualGrade(members: Member[]): Grade {
  const levels: Grade[] = []
  for (const m of members) {
    const g = buildGrade(m)
    if (g) levels.push(g)
  }
  const count = (g: Grade) => levels.filter((x) => x === g).length
  return [...levels].sort((a, b) => count(b) - count(a))[0] ?? '中'
}

// 在有候补或同人不同形态的情况下，编辑器只预览包含该角色的第一支合法队伍。
function preview(input: Config, draft: Draft, slot: number, opening: OpeningMode) {
  const { members, required } = draft
  const group = poolGroups(members, required).find((ids) => ids.includes(slot))
  const focus = members[slot]
  const team = group
    ? group.map((i) => members[i])
    : [focus, ...input.team.filter((m) => identity(m.id) !== identity(focus.id)).slice(0, 3)]
  // 混沌的 50% 初始值在试跑时应用。编辑时保留玩家在其他关卡的能量设置。
  return { cfg: { ...poolConfig(input, team, opening), team }, i: group ? group.indexOf(slot) : 0 }
}

export function PoolView({ input, saved, load, cache }: Props) {
  // 同一工作队伍下切到其他工具再回来，保留名单和关卡，不保留任何计算线程。
  const [prior] = useState(() => (cache.current?.input === input ? cache.current : null))
  const [draft, setDraft] = useState<Draft>(() => prior?.draft ?? { members: input.team, required: [] })
  const { members, required } = draft
  const [undo, remember] = useState<Draft>()
  const [env, stage] = useState(prior?.env ?? input)
  const [goal, setGoal] = useState<TeamGoal>(() => prior?.goal ?? availableGoals(input)[0])
  const [strategy, strategyMode] = useState(prior?.strategy ?? input.strategy)
  const [opening, setOpening] = useState<OpeningMode>(() => prior?.opening ?? openingMode(input))
  const [investment, plan] = useState<PoolInvestment | undefined>(prior?.investment)
  useEffect(() => {
    cache.current = { input, draft, env, goal, opening, strategy, investment }
  }, [cache, input, draft, env, goal, opening, strategy, investment])
  const [swapping, swap] = useState<number>()
  const [dialog, show] = useState<'pick' | 'edit' | 'stage' | 'hall' | 'invest'>()
  const [slot, select] = useState(0)
  const { busy, clear, error, progress, pool, joint, latest, submit, stop } = useStudyWorker()
  const budget = useBudget()
  const groups = poolGroups(members, required)
  const conflicts = coneConflicts(members.filter(fixedCone))
  const current = activeStage(env)
  const benefit =
    current?.choices?.find((x) => x.key === env.encounter?.challengeChoice) ?? current?.choices?.[0]
  const context = members[slot] ? preview(env, draft, slot, opening) : { cfg: env, i: 0 }
  const review = useGearSwitch(context.cfg, context.i)
  function close() {
    show(undefined)
  }
  function change(next: Draft) {
    clear()
    remember(draft)
    if (investment) plan(adaptInvestment(investment, members, next.members))
    setDraft(next)
    swap(undefined)
    close()
  }
  function ask(i: number, kind: 'pick' | 'edit') {
    select(i)
    swap(undefined)
    show(kind)
  }
  function update(m: Member) {
    const old = members[slot]
    const next = members.slice()
    next[slot] = m
    change({
      members: next,
      required: old?.id === m.id ? required : required.filter((id) => id !== old?.id),
    })
  }
  function picked(m: Member) {
    const old = members[slot]
    if (old?.id === m.id) return review('调整候选配装', old, m, update)
    update(m)
  }
  function reorder(i: number) {
    if (swapping === i || swapping == null) return swap(swapping == null ? i : undefined)
    const list = members.slice()
    ;[list[i], list[swapping]] = [list[swapping], list[i]]
    change({ members: list, required })
  }
  function setEnv(c: Config) {
    clear()
    stage(c)
    setGoal(availableGoals(c)[0])
    close()
  }
  function start() {
    if (busy || !groups.length) return
    clear()
    const pool = { input: { ...env, strategy }, members, required, goal, opening }
    submit(investment ? { joint: { ...pool, investment } } : { pool }, budget)
  }

  if (joint) return <JointResults data={joint} back={clear} load={load} />
  if (investment && busy)
    return <JointProgress goal={goal} env={env} coins={investment.coins} latest={latest} stop={stop} />
  const estimates = investment ? jointCount(members, groups, investment) : undefined
  if (pool) return <PoolReport data={pool} load={load} back={clear} />
  const visibleName = current ? stageTitle(current) : env.encounter ? '自定义实战' : '固定单靶'
  const preferred = usualGrade(input.team)
  return (
    <section className="pool-view" aria-label="队伍对比设置">
      <div className="pool-layout">
        <section className="pool-box">
          <div className="pool-line">
            <h2>
              候选角色 <span>{members.length} / 6</span>
            </h2>
            <Hint title="四人阵容与站位">
              <p>
                选 4 至 6 人，从中取四人。6 人最多 15
                队。必选角色会保留在每一队，同一身份的不同形态不会一起入场。
              </p>
              <p>
                每队按候选编号从小到大站位。要让主输出吃到首位增益，可将其移到最前并设为必选。这里不额外枚举站位。
              </p>
              <p>
                单份光锥优先留给手动或固定的队员。其余成员重合时自动换用同档备选，按实际试跑配置出具结果。
              </p>
              <p>候选编辑只用于当前比较，带回队伍时再确认需要覆盖的手动修改。</p>
            </Hint>
            <span className="grow" />
            {undo && (
              <button
                disabled={busy}
                className="link"
                onClick={() => {
                  if (investment) plan(adaptInvestment(investment, members, undo.members))
                  setDraft(undo)
                  remember(undefined)
                  swap(undefined)
                  clear()
                }}
              >
                <Undo2 size={14} />
                撤销
              </button>
            )}
            <button
              disabled={busy}
              className="link"
              onClick={() => change({ members: input.team, required: [] })}
            >
              恢复当前队
            </button>
          </div>
          <p className="pool-help">
            {swapping == null
              ? '按编号排列站位，点击头像可换人或选用已保存的配装。'
              : '请选择与' + character(members[swapping].id).name + '交换位置的角色。'}
          </p>
          <div className="pool-members">
            {members.map((m, i) => {
              const name = character(m.id).name
              const fixed = required.includes(m.id)
              const conflict = required.some((id) => id !== m.id && identity(id) === identity(m.id))
              return (
                <article className="pool-unit" data-fixed={fixed} key={m.id}>
                  <div className="pool-line">
                    <span className="pool-number">0{i + 1}</span>
                    <button
                      disabled={busy || (!fixed && (required.length >= 4 || conflict))}
                      aria-label={name + '必选'}
                      aria-pressed={fixed}
                      className="pool-lock"
                      onClick={() =>
                        change({
                          members,
                          required: fixed ? required.filter((id) => id !== m.id) : [...required, m.id],
                        })
                      }
                    >
                      {fixed ? <Check size={13} /> : <Lock size={12} />}必选
                    </button>
                    <span className="grow" />
                    <button
                      className="pool-remove"
                      aria-label={'移除' + name}
                      disabled={busy}
                      onClick={() =>
                        change({
                          members: members.filter((_, j) => j !== i),
                          required: required.filter((id) => id !== m.id),
                        })
                      }
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <button
                    type="button"
                    className="pool-hero"
                    disabled={busy}
                    aria-label={'更换候选' + name}
                    onClick={() => ask(i, 'pick')}
                  >
                    <Avatar id={m.id} size={44} />
                    <span>
                      <b>{name}</b>
                      <small>
                        {memberCode(m)}
                        {m.exRank ? ' · 奇缘' : ''} ·{' '}
                        {m.mode === 'panel'
                          ? '手填面板'
                          : m.relicFit
                            ? gradeLabel(buildGrade(m) ?? m.relicFit.grade)
                            : '自选'}
                      </small>
                    </span>
                  </button>
                  <span className="pool-gear">
                    {m.mode === 'panel'
                      ? '沿用手填属性'
                      : m.relicFit
                        ? roleFor(m.id, m.relicRole).title
                        : '手填遗器合计'}
                  </span>
                  <small>
                    {m.mode === 'gear' && m.cone
                      ? coneName(m.cone) + ' · 叠影 ' + m.rank + (singleCopy(m.cone) ? ' · 限一' : '')
                      : m.mode === 'panel'
                        ? '不叠加装备效果'
                        : '未装备光锥'}
                  </small>
                  <div className="pool-actions">
                    <button
                      className="link"
                      aria-label={'编辑候选' + name}
                      disabled={busy}
                      onClick={() => ask(i, 'edit')}
                    >
                      配装
                      <ChevronRight size={13} />
                    </button>
                    <button
                      className="link"
                      aria-label={'调整' + name + '站位'}
                      disabled={busy || members.length < 2}
                      onClick={() => reorder(i)}
                    >
                      <ArrowLeftRight size={14} />
                      {swapping === i ? '取消' : swapping == null ? '换位' : '换至此处'}
                    </button>
                  </div>
                </article>
              )
            })}
            {members.length < 6 && (
              <button className="pool-add" disabled={busy} onClick={() => ask(members.length, 'pick')}>
                <Plus size={26} />
                添加候选
                <small>
                  {members.length < 4
                    ? '至少还需 ' + (4 - members.length) + ' 人'
                    : '还可添加 ' + (6 - members.length) + ' 人'}
                </small>
              </button>
            )}
          </div>
          {conflicts.map((message) => (
            <p key={message} className="warning">
              {message}，本轮将避开这类组合。
            </p>
          ))}
          {groups.length ? (
            <div className="pool-preview">
              <b>{groups.length > 1 ? '参照队' : '当前组合'}</b>
              <div>{groups[0].map((i) => character(members[i].id).name).join(' / ')}</div>
              <small>
                {groups.length === 1
                  ? '目前只有一支合法队伍。可继续添加候选或减少必选。'
                  : '取编号最靠前的合法组合做参照，全部组合使用同一批样本。'}
              </small>
            </div>
          ) : (
            <p className="warning">
              {conflicts.length
                ? '请调整固定光锥、手动装备或必选角色。'
                : '请选择至少四名可以同队的角色。不同命途的同一人不能同时上场。'}
            </p>
          )}
        </section>
        <section className="pool-box pool-settings">
          <div className="pool-line">
            <h2>挑战关卡</h2>
            {current && (
              <Hint title="关卡效果与敌人">
                <StageInfo stage={current} choice={env.encounter?.challengeChoice} compact />
              </Hint>
            )}
            {env !== input && (
              <button className="link" disabled={busy} onClick={() => setEnv(input)}>
                沿用当前
              </button>
            )}
          </div>
          <div className="pool-scene">
            <strong>{visibleName}</strong>
            <small>
              等级 {env.enemyLevel} · {battleLimit(env)} 行动值{env.encounter?.moc ? ' 起始预算' : ''}
            </small>
            {benefit && (
              <p>
                <b>{benefit.name}</b>　{benefit.note}
              </p>
            )}
            {env.encounter?.moc && <small>按混沌开场，队员初始能量 50%。</small>}
          </div>
          <div className="pool-stage-buttons">
            <button className="secondary" disabled={busy} onClick={() => show('stage')}>
              选择关卡
            </button>
            <button className="secondary" disabled={busy} onClick={() => show('hall')}>
              混沌全层
            </button>
          </div>
          <div className="joint-setup">
            <div className="pool-line">
              <b>额外投入</b>
              <Hint title="选人和加金一起比较">
                <p>
                  对每支合法四人队分别枚举上场成员能拿到的星魂与光锥。两金会同时比较集中给一人、同一人一魂一锥和分给两人，也会保留只加一金与不加金的结果。
                </p>
                <p>
                  标准档位可以按原遗器预算测试关键金换装。上场角色发生变化时重新检查队友条件，不会先按零金成绩淘汰队伍。
                </p>
              </Hint>
              <span className="grow" />
              {investment && (
                <button className="link" onClick={() => show('invest')}>
                  可投入项目
                  <ChevronRight size={14} />
                </button>
              )}
            </div>
            <div className="seg" role="group" aria-label="队伍对比额外投入">
              {([0, 1, 2] as const).map((coins) => (
                <button
                  key={coins}
                  disabled={busy}
                  className={(investment?.coins ?? 0) === coins ? 'active' : ''}
                  aria-pressed={(investment?.coins ?? 0) === coins}
                  onClick={() => {
                    clear()
                    plan(
                      coins === 0
                        ? undefined
                        : { ...(investment ?? defaultPoolInvestment(members)), coins },
                    )
                  }}
                >
                  {coins ? '+' + coins + ' 金' : '不加金'}
                </button>
              ))}
            </div>
            {estimates && (
              <>
                <small className="joint-scope" aria-label="已纳入的投入项目">
                  星魂 {estimates.scope.stars} 项 · 新光锥 {estimates.scope.newCones} 项 · 已有光锥升叠{' '}
                  {estimates.scope.ranks} 项
                </small>
                {!!estimates.one && !estimates.scope.stars && (
                  <small className="warning">当前只比较光锥。可在「可投入项目」核对星魂范围。</small>
                )}
                <small>
                  {groups.length} 队 · 一金 {estimates.one} 种
                  {investment?.coins === 2 ? ' · 两金 ' + estimates.two + ' 种' : ''}，另测原队与换装。
                  {!estimates.one
                    ? '请勾选可投入项目。'
                    : investment?.coins === 2 && !estimates.two
                      ? '当前最多能投入一金。'
                      : ''}
                </small>
              </>
            )}
          </div>
          <PoolGoal input={env} goal={goal} change={setGoal} disabled={busy} />
          <label>
            操作策略
            <select
              aria-label="组队操作策略"
              value={strategy}
              disabled={busy}
              onChange={(e) => strategyMode(e.target.value as Config['strategy'])}
            >
              <option value="auto">官方自动拟合</option>
              <option value="smart">智能寻优</option>
            </select>
          </label>
          {env.encounter && (
            <label>
              开场秘技
              <select
                aria-label="组队开场秘技"
                value={opening}
                disabled={busy}
                onChange={(e) => setOpening(e.target.value as OpeningMode)}
              >
                <option value="auto">每队按站位自动选</option>
                <option value="keep">保留原队在场成员的秘技</option>
                <option value="none">全部关闭</option>
              </select>
            </label>
          )}
          <BudgetSelect kind={investment ? 'joint' : 'study'} onChange={clear} />
          {error && (
            <p className="warning" role="alert">
              {error}
            </p>
          )}
          {busy ? (
            <button className="secondary" onClick={stop}>
              <Square size={14} />
              停止对比
            </button>
          ) : (
            <button
              className="primary"
              disabled={!groups.length || estimates?.one === 0}
              onClick={start}
            >
              <Play size={15} />
              {investment ? '开始联合求解' : '开始对比'} · {groups.length} 队
            </button>
          )}
          {investment ? (
            <small role="status">
              {'seconds' in budget
                ? '点一次自动完成全部配置的首两场，必要时会超出时间预算。可随时停止。'
                : '每个配置各跑 1,000 场，含不同加金与换装组合，可能耗时较长。'}
            </small>
          ) : (
            <small role="status">
              {busy
                ? progress
                : 'seconds' in budget
                  ? '所有队伍共用本机预算，点击后才开始试跑。'
                  : '每队固定 1,000 场，共 ' + (groups.length * 1000).toLocaleString('zh-CN') + ' 场。'}
            </small>
          )}
        </section>
      </div>
      {dialog === 'invest' && investment && (
        <PoolInvest
          members={members}
          value={investment}
          save={(x) => {
            plan(x)
            clear()
            close()
          }}
          close={close}
        />
      )}
      {dialog === 'pick' && (
        <PoolPicker
          current={members[slot]}
          excluded={members.filter((_, i) => i !== slot).map((m) => m.id)}
          saved={saved}
          grade={preferred}
          pick={picked}
          close={close}
        />
      )}
      {dialog === 'edit' && (
        <MemberEditor fixedMember cfg={context.cfg} i={context.i} close={close} save={update} />
      )}
      {dialog === 'stage' && (
        <StageModal
          input={env}
          hasBase={false}
          close={close}
          load={(s) => setEnv(stageSetup(input, s.stage, s.choice))}
        />
      )}
      {dialog === 'hall' && <PoolHall input={input} choose={setEnv} close={close} />}
    </section>
  )
}
