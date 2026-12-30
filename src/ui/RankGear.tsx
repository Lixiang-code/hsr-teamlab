import { sprintMetric } from './sprintDisplay'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Shirt, LockKeyhole } from 'lucide-react'
import { character, type Config } from '../engine/model'
import { type Lineup } from '../engine/lineups'
import type { Outfit } from '../engine/benchKits'
import { boardOutfits } from '../engine/boardVariants'
import { picks, fitStages, kitIndex, benchIndices, rankedWarehouse } from '../engine/benchWinners'
import { chooseStars } from '../engine/gearChoices'
import { recordMember } from './manualChanges'
import { memberCode, coneSuffix } from './investment'
import { BudgetTag, BudgetNote } from './TeamBudget'
import { OrderDetail } from './BoardOrder'
import { TacticGuide } from './BoardTactic'
import { WarehouseGuide } from './BoardWarehouse'
import type { Tactic } from '../engine/tactic'
import { getRevision } from '../engine/liveBoard'
import {
  benchGrades,
  benchNames,
  pressureNames,
  pressureStages,
  benchSamples,
  buildParty,
  type TierMark,
} from '../engine/teamBench'
import { stageSetup } from '../engine/stageSetup'
import { gradeLabel } from '../engine/gradeStars'
import { GearPreview } from './GearPanel'
import { Avatar } from './Symbols'
import { fmt, stat } from './common'
import './rank-gear.css'

// 一行成绩只对应一个发布批次。保存这一队的十个下标，翻看分项时不再查询实时胜出索引。
export function lockBench(line: Lineup, tier: number) {
  return {
    stamp: picks.stamp,
    revision: getRevision(),
    indices: [...(benchIndices(line, tier) ?? [])],
    warehouses: fitStages.map((stage) => rankedWarehouse(line.id, tier, stage)),
  }
}
export type LockedBench = ReturnType<typeof lockBench>
export function lockedKit(locked: LockedBench, stage: string) {
  const k = locked.indices[fitStages.indexOf(stage)]
  if (k == null) throw Error('缺少当前成绩对应的配装')
  return k
}
// 只读取已发布的候选下标。同一队不同关卡可能用不同的星魂和光锥。
export function benchOutfit(line: Lineup, tier: number, stage: string, locked?: LockedBench) {
  const k = locked ? lockedKit(locked, stage) : kitIndex(line.id, tier, stage)
  if (!k) return line.roles ?? {}
  const roles = boardOutfits(line, tier)[k]
  if (!roles) throw Error('该批次的配装已失效')
  return roles
}
export function lockedParty(line: Lineup, tier: number, stage: string, locked: LockedBench) {
  const roles = benchOutfit(line, tier, stage, locked)
  const party = buildParty({ ...line, roles }, stage, benchGrades[tier])
  const warehouse = locked.warehouses[fitStages.indexOf(stage)]
  return warehouse ? { ...party, warehouse } : party
}
type Page = { id: string; label: string; result: ReactNode; roles?: Outfit; build: () => Config }
export function benchPages(
  line: Lineup,
  tier: number,
  data: TierMark,
  locked: LockedBench,
  targetsOnly = false,
): Page[] {
  return fitStages.flatMap((id, i) => {
    if (targetsOnly && pressureStages.some((stage) => stage === id)) return []
    const mode = i % 4
    const label =
      i < 4
        ? '评分靶 · ' + benchNames[mode]
        : i < 8
          ? '速通靶 · ' + benchNames[mode]
          : '混沌实关 · ' + pressureNames[i - 8]
    const trial = i >= 8 ? data.pressure[i - 8] : data.modes[mode].sprint
    const time = i >= 8 ? (trial.turnAV ?? trial.bestAV) : trial.bestAV
    const sprint = i >= 4 && i < 8 ? sprintMetric(trial, mode) : undefined
    const metric =
      i < 4
        ? '前 300 行动值均伤 ' + fmt(data.modes[i].front)
        : sprint
          ? [sprint.label, sprint.note].filter(Boolean).join(' · ')
          : time == null
            ? '未通关'
            : (i >= 8 && trial.bestTurn != null ? trial.bestTurn + 'T · ' : '') + stat(time) + ' 行动值'
    const count = (i < 4 ? data.modes[i].samples : trial.samples) ?? benchSamples
    return {
      id,
      label,
      roles: benchOutfit(line, tier, id, locked),
      result: metric + ' · ' + count + ' 场',
      build: () => lockedParty(line, tier, id, locked),
    }
  })
}
export function presetParty(
  line: Lineup,
  tier: number,
  id: string,
  choice?: string,
  tactic?: Tactic,
  warehouse?: Config['warehouse'],
): Config {
  const base = buildParty(line, id, benchGrades[tier])
  const party = choice ? stageSetup(base, id, choice) : base
  if (tactic) party.tactic = tactic
  if (warehouse) party.warehouse = warehouse
  return party
}
export function gearPage(
  line: Lineup,
  tier: number,
  id: string,
  label: string,
  result: ReactNode,
  choice?: string,
  tactic?: Tactic,
  warehouse?: Config['warehouse'],
): Page {
  return {
    id,
    label,
    result,
    roles: line.roles,
    build: () => presetParty(line, tier, id, choice, tactic, warehouse),
  }
}

export function PreviewButton({ open }: { open: () => void }) {
  return (
    <button type="button" className="rank-preview-button" onClick={open}>
      <Shirt size={16} />
      查看配装
    </button>
  )
}

// 榜单保留实测成绩。个人预览和载入只改登记角色，不重算其他三人的预算或配装。
export function registeredParty(party: Config, hero: string, stars: number) {
  if (!party.team.some((m) => m.id === hero && (m.eidolon ?? 0) !== stars)) return party
  return {
    ...party,
    team: party.team.map((m) =>
      m.id === hero ? recordMember(m, chooseStars(m, stars), ['eidolon']) : m,
    ),
  }
}
type GearSource =
  { line: Lineup; personal?: never } | { line?: never; personal: { name: string; direct: boolean } }

export function RankGear({
  line,
  personal,
  tier,
  initial,
  pages,
  start = 0,
  registeredStars,
  close,
  use,
}: GearSource & {
  tier: number
  initial: string
  pages: Page[]
  start?: number
  registeredStars?: number
  close: () => void
  use?: (stage: string, cfg: Config) => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  // 选中的关卡与成绩在打开瞬间固定。副属性明细、星魂六阶对照仍可查看。
  const [frozen] = useState(pages)
  const [stage, selectStage] = useState(initial)
  const [index, select] = useState(start)
  const current = frozen.find((x) => x.id === stage) ?? frozen[0]
  const original = useMemo(() => current.build(), [current])
  const hero = original.team[start]
  const party = useMemo(
    () => (registeredStars == null ? original : registeredParty(original, hero.id, registeredStars)),
    [original, hero.id, registeredStars],
  )
  const grade = benchGrades[tier]
  const member = party.team[index]
  useEffect(() => {
    const d = box.current!
    d.showModal()
    return () => d.close()
  }, [])
  return createPortal(
    <dialog
      ref={box}
      className="rank-gear-view"
      aria-label={personal ? '我的 BOX 配装' : '上榜配装'}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === box.current) close()
      }}
    >
      <div className="rank-gear equipment-area">
        <div className="rg-heading">
          <button type="button" className="rg-back" onClick={close}>
            <ArrowLeft size={16} />
            {personal?.direct ? '返回列表' : '返回成绩'}
          </button>
          <h2>{personal ? personal.name : line.name}</h2>
          <span className="rg-grade">
            {personal && '遗器 · '}
            {grade === '低' ? '低配' : gradeLabel(grade)}
          </span>
          <small>
            <LockKeyhole size={12} />
            只读
          </small>
          {use && (
            <button
              type="button"
              className="primary rg-use"
              onClick={() => {
                close()
                use(current.id, party)
              }}
            >
              使用这套配装
              <ArrowRight size={15} />
            </button>
          )}
        </div>
        <div className="rg-context">
          {frozen.length > 1 ? (
            <select
              aria-label="查看配装环境"
              value={current.id}
              onChange={(e) => selectStage(e.target.value)}
            >
              {frozen.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          ) : (
            <b>{current.label}</b>
          )}
          <span>{current.result}</span>
          {party !== original && (
            <b>
              {character(hero.id).name} · 实测 {hero.eidolon ?? 0} 魂 · 当前配装 {registeredStars} 魂
            </b>
          )}
          {frozen.length > 1 && <small>各环境分别选装</small>}
        </div>
        <WarehouseGuide choice={party.warehouse} fielded={party.team.some((m) => m.id === '1511')} />
        {party.tactic && (
          <TacticGuide tactic={party.tactic}>
            {party !== original && <small>已按登记星魂调整配装，实际出手时机可能改变。</small>}
          </TacticGuide>
        )}
        {line && current.roles?.$order && (
          <OrderDetail line={line} tier={tier} party={original} roles={current.roles} select={select} />
        )}
        {line && party === original && grade && (
          <div className="tb-strip">
            <BudgetTag line={line} tier={tier} roles={current.roles} details />
            <BudgetNote tier={tier} />
          </div>
        )}
        <div className="party-tabs" role="group" aria-label="切换查看队员">
          {party.team.map((m, i) => (
            <button key={m.id} type="button" aria-pressed={i === index} onClick={() => select(i)}>
              <Avatar id={m.id} size={42} />
              <span>
                <b>{character(m.id).name}</b>
                <small>
                  {memberCode(m)}
                  {m.exRank ? ' · 奇缘' : ''}
                  {personal ? ' · 叠影 ' + m.rank : coneSuffix(m.cone, m.rank)}
                  {m.relicFit && m.relicFit.grade !== grade && ' · 遗器' + gradeLabel(m.relicFit.grade)}
                </small>
              </span>
            </button>
          ))}
        </div>
        <GearPreview key={current.id + '-' + member.id} member={member} personal={!!personal} />
      </div>
    </dialog>,
    document.body,
  )
}
