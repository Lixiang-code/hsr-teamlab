import { displayTerms } from '../engine/displayTerms'
import { CalibrationCheck } from './CalibrationCheck'
import { SeasonGuide } from './SeasonGuide'
import { useId, useState } from 'react'
import { ArrowLeftRight, Check } from 'lucide-react'
import type { Stage } from '../engine/stageTypes'
import type { Config } from '../engine/model'
import { enemyCatalog } from '../engine/enemyCatalog'
import { mocDefaults, mocSeasons } from '../engine/moc'
import {
  ratingStages,
  sprintStages,
  allStages,
  modeNames,
  modes,
  getStage,
  neutralSources,
  healthBars,
  battleLimit,
} from '../engine/stages'
import { asEnemyName } from '../engine/challengeAS'
import { assistancePF, pfStage } from '../engine/challengePF'
import { fmt, stat, Modal } from './common'
import { ElementIcon } from './Symbols'
import type { Scenario } from '../engine/search'
import './stages.css'
import './stage-rules.css'

export function scoreUnit(s?: Stage) {
  if (!s || s.neutral || s.mode === 'moc') return ''
  if (s.mode === 'king')
    return s.peak?.role === 'knight' ? '骑士星数' : s.hard ? '绝境完成率' : '王棋星数'
  return s.mode === 'pf' ? '虚构积分' : '末日积分'
}
export function Points({ stage, value }: { stage?: Stage; value: number | null | undefined }) {
  if (value == null || !stage) return <>—</>
  return (
    <>
      {stage.hard && stage.mode === 'king'
        ? stat(100 * value) + '%'
        : fmt(value, 1) + (stage.mode === 'king' ? ' 星' : ' 分')}
    </>
  )
}
export function StageScore({
  stage,
  mean,
  samples,
  zeroClears,
  label,
}: {
  stage?: Stage
  mean: number
  samples: number
  zeroClears?: number
  label: string
}) {
  if (!stage) return null
  return (
    <div className="stage-score stage-assessment">
      <div>
        <span>
          {scoreUnit(stage)} · {label}
        </span>
        <b>
          <Points stage={stage} value={mean} />
        </b>
      </div>
      {stage.peak && zeroClears != null && (
        <div className="zero-clears">
          <span>0T 通关 · 300 行动值前</span>
          <b>
            {stat((100 * zeroClears) / samples)}%{' '}
            <small>
              （{zeroClears} / {samples}）
            </small>
          </b>
        </div>
      )}
    </div>
  )
}
export function stageTitle(s?: Stage) {
  if (!s) return '沿用当前环境'
  return s.neutral ? s.name : (s.mode === 'king' ? '异相仲裁' : modeNames[s.mode]) + ' · ' + s.name
}

// 从多队模式带到推演台的任意期数都能显示对应楼层的实际配置。保留用户关闭紊流和校准数值。
export function activeStage(cfg: Config): Stage | undefined {
  const f = cfg.encounter,
    m = f?.moc
  if (!m) return getStage(f?.challenge)
  const s = mocSeasons.find((x) => x.id === m.season)
  if (!s || !f?.waves) return
  const node = allStages.find(
    (x) => x.mode === 'moc' && x.season === m.season && x.floor === m.floor && x.side === m.side,
  )
  const defaults = mocDefaults(m.season, m.floor)
  const pct = m.pct ?? defaults.pct,
    fixed = m.fixed ?? defaults.fixed
  const applied =
    pct !== undefined
      ? pct
        ? '当前比例 ' + fmt(pct, 2) + '%。'
        : '本层比例伤害未计入。'
      : fixed !== undefined
        ? fixed
          ? '当前固定伤害 ' + fmt(fixed) + '。'
          : '本层固定伤害未计入。'
        : ''
  const note =
    m.enabled === false
      ? '本次已关闭记忆紊流。'
      : s.summary +
        applied +
        (m.effect === 'weakVolley' ? '精英使用 ' + fmt(m.elitePct ?? 2.5, 2) + '%。' : '')
  return {
    id: node?.id ?? 'current',
    mode: 'moc',
    season: m.season,
    side: m.side,
    floor: m.floor,
    name: s.name + ' · ' + m.floor + ' 层' + { upper: '上半', lower: '下半', third: '第三队' }[m.side],
    note,
    limit: battleLimit(cfg),
    level: cfg.enemyLevel,
    waves: f.waves,
    source: 'https://www.hsrarchive.cc/endgame/moc/' + m.season + '/',
    caveat:
      '单队按 ' +
      cfg.cycles +
      ' 轮起始预算结算。' +
      (m.separate ? '分别开怪时承接生命和能量并重置战技点。' : '换波按本期规则结算。') +
      '联合通关和星级请用多队混沌回忆。',
  }
}

const peakName = (s: Stage) =>
  s.peak?.role === 'knight' ? '骑士 ' + s.peak.knight : s.hard ? '绝境' : '将杀王棋'
const lastElites = (stage: Stage) => (stage.waves.at(-1) ?? []).filter((x) => x.rank === 'elite')
function peakLabel(stage: Stage) {
  const qualifier = peakName(stage)
  const names = [
    ...new Set(
      lastElites(stage)
        .map((x) => enemyCatalog[x.enemyId ?? '']?.name)
        .filter(Boolean),
    ),
  ]
  return qualifier + (names.length ? ' · ' + names.join('、') : '')
}

export function initialStage(choices: Stage[]) {
  const order = choices.filter((s) => s.peak).sort((a, b) => b.peak!.period - a.peak!.period)
  return order.find((s) => s.peak?.role === 'king') ?? choices[0]
}

export function StageSelect({
  stage,
  options,
  label,
  change,
  disabled = false,
}: {
  stage: Stage
  options: Stage[]
  label: string
  change: (id: string) => void
  disabled?: boolean
}) {
  const peak = stage.peak
  const periods = [...new Set(options.flatMap((x) => (x.peak ? [x.peak.period] : [])))].sort(
    (a, b) => b - a,
  )
  const rows = peak
    ? options.filter((s) => s.peak?.period === peak.period)
    : stage.id === 'current'
      ? [stage, ...options]
      : options
  return (
    <div className={'stage-select' + (peak ? ' stage-select-peak' : '')}>
      {peak && (
        <label>
          仲裁期数
          <select
            aria-label={label === '挑战关卡' ? '仲裁期数' : label.replace('关卡', '仲裁期数')}
            value={peak.period}
            disabled={disabled}
            onChange={(e) => {
              const next = options.filter((x) => x.peak?.period === Number(e.target.value))
              const match = next.find(
                (s) => s.peak?.role === peak.role && s.peak.knight === peak.knight,
              )
              change((match ?? initialStage(next)).id)
            }}
          >
            {periods.map((period) => (
              <option key={period} value={period}>
                第 {String(period).padStart(3, '0')} 期 ·{' '}
                {options.find((s) => s.peak?.period === period)?.peak?.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {!stage.neutral && stage.mode !== 'king' && (
        <SeasonGuide
          key={stage.mode}
          stage={stage}
          options={options}
          change={change}
          disabled={disabled}
        />
      )}
      <label>
        {peak ? '仲裁关卡' : '关卡'}
        <select
          aria-label={label}
          value={stage.id}
          disabled={disabled}
          onChange={(e) => change(e.target.value)}
        >
          {rows.map((s) => (
            <option key={s.id} value={s.id}>
              {s.peak ? peakLabel(s) : s.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
function objective(stage: Stage) {
  if (stage.ratingTarget)
    return '只比前 300 行动值伤害。末波无后备时，最后一敌最低保留 1 点生命，继续全额记伤。'
  if (stage.sprintTarget)
    return '在 ' + stage.limit + ' 行动值内清场。前 300 行动值通关另作标记，未通关时比较最高推进度。'
  if (stage.neutral) return '在时限内清场。可比较前 300 行动值伤害和通关用时，不计赛期积分。'
  if (stage.mode === 'moc')
    return '在轮次预算内清完当前分队的全部波次。每波首轮 150 行动值，后续每轮 100 行动值。'
  if (stage.mode === 'pf') {
    const pf = pfStage(stage.id)
    return (
      '本节点最高 ' +
      fmt(pf?.scoreCap ?? 40000) +
      ' 分。' +
      (pf?.rules === 'grit'
        ? '首波每次击杀得 400 分。之后按主敌损失生命计分，每消灭一名杂兵扣除主敌 3% 生命上限。'
        : '压低敌方生命并击杀目标得分，扑满逃脱不计击杀。')
    )
  }
  if (stage.mode === 'as')
    return '通关得 ' + fmt(2000) + ' 分，每剩余 1 行动值加 1 分。未通关按首领生命削减进度计分。'
  return displayTerms(stage.note)
}
function mechanism(stage: Stage) {
  if (stage.calibrated)
    return (
      '七属性全弱，基础抗性为零。卡芙卡保留触电、扩散与群攻，言灵改为单攻，移除专属冻结抵抗。' +
      (stage.mode === 'as' ? '未击破时承伤减半，击破后翻倍，复韧后重新减半。' : '') +
      (stage.mode === 'king' && stage.hard ? '绝境单独校准，不计入常规榜。' : '')
    )
  if (stage.neutral) return displayTerms(stage.note)
  if (stage.mode === 'as') return '坚防首破前首领受伤减半，击破期间翻倍。' + displayTerms(stage.note)
  const pf = pfStage(stage.id)
  if (pf) {
    if (pf.rules === 'burst')
      return '终结技给命中目标附加爆裂，最多 6 层。敌人回合开始时炸伤自身和邻位，退场时炸伤邻位。'
    if (pf.rules === 'rumor')
      return '持续伤害易伤提高 35%。处于持续伤害状态的敌人造成伤害降低 35%，受到攻击后行动提前 35%。'
    return (
      '消灭杂兵获得 5 战意，每个笑点额外提供 2 战意。满 100 触发战意汹涌，额外发动一次 20 笑点的阿哈时刻。接下来 100 行动值敌方易伤提高 50%，阿哈速度提高 40。' +
      (assistancePF(stage.id)
        ? '三级助阵使全队攻击、防御、生命、速度和暴伤分别提高 300、240、600、12 和 30%。'
        : '')
    )
  }
  return displayTerms(stage.note)
}
const ruleTitle = (stage: Stage) =>
  stage.neutral
    ? '通用规则'
    : { moc: '记忆紊流', pf: '怪诞逸闻', as: '关卡规则', king: '仲裁规则' }[stage.mode]
type Choice = NonNullable<Stage['choices']>[number]
function benefit(choice: Choice) {
  if (choice.key === 'none') return '只使用本期基础机制，不额外选择终焉公理。'
  return displayTerms(choice.note ?? '该项暂缺效果说明。')
}

function StageBenefit({
  stage,
  choice,
  select,
  label = '关卡增益',
  disabled,
  tiles,
}: {
  stage: Stage
  choice?: string
  select?: (key: string) => void
  label?: string
  disabled?: boolean
  tiles?: boolean
}) {
  const [open, show] = useState(false)
  const noteId = useId()
  const choices = stage.choices
  const pick = choices?.find((v) => v.key === choice) ?? choices?.[0]
  if (!pick || !choices) return null
  const caption = stage.mode === 'as' ? '终焉公理' : stage.mode === 'king' ? '裁决象限' : '关卡增益'
  return (
    <div className="stage-benefit">
      {select ? (
        <div className="stage-benefit-head">
          {tiles ? (
            <div className="ch-buffs" role="group" aria-label={label}>
              <span>{caption}</span>
              {choices.map((o) => (
                <button
                  key={o.key}
                  data-choice={o.key}
                  aria-pressed={o.key === pick.key}
                  onClick={() => select(o.key)}
                >
                  {o.name}
                </button>
              ))}
            </div>
          ) : (
            <label>
              <span>{caption}</span>
              <select
                value={pick.key}
                aria-label={label}
                aria-describedby={noteId}
                disabled={disabled}
                onChange={(e) => select(e.target.value)}
              >
                {choices.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {choices.length > 1 && (
            <button
              type="button"
              className="link stage-compare"
              disabled={disabled}
              onClick={() => show(true)}
            >
              <ArrowLeftRight size={13} aria-hidden /> 对照效果
            </button>
          )}
        </div>
      ) : (
        <strong>
          {caption} · {pick.name}
        </strong>
      )}
      <div className="stage-effect-text" id={noteId} aria-live="polite">
        {benefit(pick)}
      </div>
      {select && open && (
        <Modal title={caption + ' · 效果对照'} close={() => show(false)}>
          <div className="stage-compare-cards">
            {choices.map((x) => (
              <button
                type="button"
                key={x.key}
                onClick={() => {
                  show(false)
                  select(x.key)
                }}
                aria-pressed={x.key === pick.key}
              >
                <strong>
                  {x.name}
                  {x.key === pick.key && <Check size={16} aria-hidden />}
                </strong>
                <span>{benefit(x)}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
export function CurrentRules({ cfg }: { cfg: Config }) {
  const stage = activeStage(cfg)
  if (!stage) return null
  return (
    <div className="current-rules">
      <RuleText stage={stage} />
      <StageBenefit stage={stage} choice={cfg.encounter?.challengeChoice} />
    </div>
  )
}
function ruleRows(stage: Stage) {
  if (!stage.peak)
    return [
      ['目标', objective(stage)],
      [ruleTitle(stage), mechanism(stage)],
    ]
  // 仲裁关卡的 note 自带星级与计时。保留原规则文本，只将具名词条分列便于比较。
  const [goal, ...modifiers] = displayTerms(stage.note).split(/(?=【)/)
  if (!modifiers.length) {
    // 第 012 期王棋的专属规则没有词条标记，开场效果与时限分开显示。
    const [time, ...effects] = goal.split(/(?=入场)/)
    return effects.length
      ? [
          ['目标', time],
          ['仲裁规则', effects.join('')],
        ]
      : [['仲裁规则', goal]]
  }
  return [
    ['目标', goal],
    ...modifiers.map((text) => {
      const name = text.match(/^【([^】]+)】/)
      return name ? [name[1], text.slice(name[0].length)] : ['仲裁规则', text]
    }),
  ]
}

export function sharedKnightGoal(stages: Stage[]) {
  if (!stages.every((s) => s.peak?.role === 'knight')) return
  const goals = stages.map((s) => ruleRows(s).find(([label]) => label === '目标')?.[1])
  return goals.every((text) => text === goals[0]) ? goals[0] : undefined
}

function RuleText({ stage, sharedGoal = false }: { stage: Stage; sharedGoal?: boolean }) {
  const elites = stage.peak?.role === 'knight' ? lastElites(stage) : []
  const rows = ruleRows(stage).filter(([title]) => !sharedGoal || title !== '目标')
  return (
    <dl className={'stage-rules' + (stage.neutral ? ' race-info' : '')}>
      {elites.length > 0 && (
        <div>
          <dt>末波精英</dt>
          <dd>
            {elites.map((enemy, i) => (
              <span key={i} className="stage-elite">
                {enemyCatalog[enemy.enemyId ?? '']?.name ?? '精英'}
                <span
                  title={'弱点 · ' + enemy.weaknesses.join('、')}
                  role="img"
                  aria-label={'弱点 · ' + enemy.weaknesses.join('、')}
                >
                  {enemy.weaknesses.map((name) => (
                    <ElementIcon key={name} name={name} size={17} />
                  ))}
                </span>
              </span>
            ))}
          </dd>
        </div>
      )}
      {rows.map(([title, text], i) => (
        <div key={i}>
          <dt>{title}</dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  )
}

export function StageInfo({
  stage,
  choice,
  compact = false,
  sharedGoal = false,
  select,
  label,
  disabled,
  challenge,
}: {
  stage: Stage
  choice?: string
  compact?: boolean
  sharedGoal?: boolean
  select?: (key: string) => void
  label?: string
  disabled?: boolean
  challenge?: boolean
}) {
  const counts = stage.waves.map((w, i) => w.length + (stage.reserves?.[i]?.length ?? 0))
  return (
    <section className="stage-profile">
      {compact && <b>{stageTitle(stage)}</b>}
      <div className="stage-top">
        <span className="stage-kind">
          {stage.calibrated
            ? '当期校准'
            : stage.neutral
              ? '去环境化'
              : stage.peak
                ? peakName(stage)
                : '赛期数据'}
        </span>
        <span>
          等级 {stage.level} · {stage.limit} 行动值
          {stage.mode === 'moc' && !stage.neutral ? ' 起始预算' : ''} · {stage.waves.length} 波
        </span>
      </div>
      {challenge ? (
        <details className="ch-rules">
          <summary>目标与关卡机制</summary>
          <RuleText stage={stage} sharedGoal={sharedGoal} />
        </details>
      ) : (
        <RuleText stage={stage} sharedGoal={sharedGoal} />
      )}
      <StageBenefit
        tiles={challenge}
        stage={stage}
        choice={choice}
        select={select}
        label={label}
        disabled={disabled}
      />
      <details>
        <summary>敌人面板 · {counts.join(' / ')} 名 · 适用范围</summary>
        {stage.neutral && (
          <p>
            {stage.calibrated ? '校准节点' : '取样节点'}　
            {neutralSources(stage.mode, stage.hard)
              .map((s) => s.name)
              .join('，')}
          </p>
        )}
        {(stage.calibrated || (stage.mode === 'pf' && !stage.neutral)) && (
          <p>{displayTerms(stage.note)}</p>
        )}
        {stage.caveat && <p className="stage-limit">{displayTerms(stage.caveat)}</p>}
        {stage.calibrated && <CalibrationCheck stage={stage} />}
        {stage.waves.map((wave, j) => {
          const reserve = stage.reserves?.[j] ?? []
          return (
            <div className="stage-pack" key={j}>
              <b>
                第 {j + 1} 波{reserve.length ? ' · 后备 ' + reserve.length + ' 名' : ''}
              </b>
              {wave.map((m, i) => {
                const monster = m.enemyId
                  ? (asEnemyName(stage.id, m.enemyId) ?? enemyCatalog[m.enemyId]?.name)
                  : '通用' + (m.rank === 'elite' ? '精英' : '杂兵')
                return (
                  <div key={i}>
                    <strong>{monster}</strong>　
                    {healthBars(m)
                      .map((v) => fmt(v))
                      .join(' / ')}{' '}
                    生命
                    <br />
                    {stat(m.spd)} 速 · {stat(m.toughness)} 韧 · {stat(m.rawDamage)} 攻 ·{' '}
                    {m.weaknesses.length === 7 ? '七属性弱点' : m.weaknesses.join('、') + '弱点'}
                  </div>
                )
              })}
              {reserve.length > 0 && (
                <details>
                  <summary>按出现顺序查看增援</summary>
                  {reserve.map((m, i) => (
                    <div key={i}>
                      {i + 1} · {m.enemyId ? enemyCatalog[m.enemyId]?.name : '通用敌人'} · {fmt(m.hp)}{' '}
                      生命 · {stat(m.spd)} 速
                    </div>
                  ))}
                </details>
              )}
            </div>
          )
        })}
        <a href={stage.source} target="_blank" rel="noreferrer">
          查阅{stage.neutral ? '采样参考' : '关卡来源'} ↗
        </a>
      </details>
    </section>
  )
}
export function Environment({
  scene,
  index,
  change,
  remove,
  input,
  disabled = false,
}: {
  scene: Scenario
  index: number
  change: (s: Scenario) => void
  remove?: () => void
  input: Config
  disabled?: boolean
}) {
  const stage = getStage(scene.stage),
    current = activeStage(input)
  const group = stage?.neutral ? 'avg' : (stage?.mode ?? 'current')
  const choices = (mode: string) =>
    [...allStages, ...ratingStages, ...sprintStages].filter((x) =>
      mode === 'avg' ? x.neutral : !x.neutral && x.mode === mode,
    )
  return (
    <section className="stage-picker">
      <div className="row between">
        <b>环境 {index + 1}</b>
        {remove && (
          <button type="button" disabled={disabled} className="link" onClick={remove}>
            移除
          </button>
        )}
      </div>
      <select
        disabled={disabled}
        aria-label={'玩法 ' + (index + 1)}
        value={group}
        onChange={(e) => change({ stage: initialStage(choices(e.target.value))?.id ?? 'current' })}
      >
        <option value="current">沿用当前环境</option>
        <option value="avg">通用假想敌</option>
        {modes.map((m) => (
          <option key={m} value={m}>
            {m === 'king' ? '异相仲裁' : modeNames[m]}
          </option>
        ))}
      </select>
      {stage ? (
        <>
          <StageSelect
            stage={stage}
            options={choices(group)}
            label={'关卡 ' + (index + 1)}
            disabled={disabled}
            change={(id) => change({ stage: id })}
          />
          <StageInfo
            stage={stage}
            choice={scene.choice}
            select={(key) => change({ ...scene, choice: key })}
            label={'关卡增益 ' + (index + 1)}
            disabled={disabled}
          />
        </>
      ) : current ? (
        <StageInfo stage={current} choice={input.encounter?.challengeChoice} compact />
      ) : (
        <p className="hint">
          {getStage(input.encounter?.challenge)?.name ??
            (input.encounter?.moc
              ? '混沌回忆 ' + input.encounter.moc.season
              : input.encounter
                ? '当前战斗'
                : '固定单靶')}{' '}
          · 沿用敌人和时间预算。
        </p>
      )}
    </section>
  )
}

export function StageModal({
  input,
  close,
  load,
  hasBase,
}: {
  input: Config
  close: () => void
  load: (s: Scenario, both: boolean) => void
  hasBase: boolean
}) {
  const [scene, choose] = useState<Scenario>({
    stage: activeStage(input)?.id ?? 'pf-2028-4-upper',
    choice: input.encounter?.challengeChoice,
  })
  const [both, together] = useState(true)
  return (
    <Modal title="选择挑战关卡" close={close}>
      <Environment input={input} scene={scene} index={0} change={choose} />
      <p className="hint">
        保留队员、装备和推演预算。按关卡设置等级、敌人和时间，清除额外减防与易伤。独立挑战队伍以设定的起始能量开战。
      </p>
      {hasBase && (
        <label className="stage-both">
          <input type="checkbox" checked={both} onChange={(e) => together(e.target.checked)} />
          同时将基准放入相同环境
        </label>
      )}
      <div className="row end modalBottom">
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button
          className="primary"
          onClick={() => load(scene, both)}
          disabled={scene.stage === 'current'}
        >
          载入关卡
        </button>
      </div>
    </Modal>
  )
}
