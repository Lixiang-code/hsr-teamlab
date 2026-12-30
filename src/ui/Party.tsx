import { memberCode } from './investment'
import { useSwitchGuard, useGearSwitch } from './ProtectSwitch'
import { winningLine } from '../engine/benchWinners'
import { BudgetTag } from './TeamBudget'
import { OrderTag } from './BoardOrder'
import { TacticTag } from './BoardTactic'
import { withoutWarehouse } from './warehouseDisplay'
import { RacePanel, TeamStyle } from './RacePanel'
import { referenceFor } from '../engine/rush'
import type { Grade } from '../engine/relicTypes'
import type { Lineup } from '../engine/lineups'
import { gradeLabel, buildGrade } from '../engine/gradeStars'
import { useState, useMemo } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Save,
  GitCompareArrows,
  Users,
  Layers,
  ChartNoAxesCombined,
  Coins,
} from 'lucide-react'
import { type Config, type Member, character, resolve } from '../engine/model'
import { allocateCones, updateMemberCones } from '../engine/coneAllocation'
import { newMember } from '../engine/relics'
import { lineups } from '../engine/lineups'
import { benchModes, benchGrades, buildParty } from '../engine/teamBench'
import { pointLimit } from '../engine/capacity'
import { GearPanel } from './GearPanel'
import { activeStage } from './Stages'
import { Modal } from './common'
import { MemberCard } from './MemberCard'
import { Avatar } from './Symbols'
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
  hall: (
    season: import('../engine/moc').MocSeasonId,
    floor: number,
    side: import('../engine/moc').MocSide,
  ) => void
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
          const name = character(m.id).name
          const gear = () => {
            select(i)
            go(9)
          }
          return (
            <MemberCard
              member={m}
              index={i}
              key={m.id}
              swap={swap}
              mark={<Tier m={m} />}
              open={() => (swap >= 0 ? exchange(i) : gear())}
            >
              <div className="squad-foot">
                <button onClick={() => choose(i)} aria-label={'更换' + name}>
                  <Users size={14} />
                  换人
                </button>
                <button onClick={() => exchange(i)} aria-label={'交换' + name + '站位'}>
                  <ArrowLeftRight size={14} />
                  {swap === i ? '取消' : swap >= 0 ? '换至此处' : '换位'}
                </button>
                <button onClick={gear} aria-label={'调整' + name + '配装'}>
                  配装
                  <ChevronRight size={13} />
                </button>
              </div>
            </MemberCard>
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
