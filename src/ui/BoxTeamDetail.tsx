import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight } from 'lucide-react'
import { baseOnlyCone, drakePanel } from '../engine/boxOutfits'
import { character, type Config } from '../engine/model'
import { BoxReplay } from './BoxReplay'
import { MemberCard } from './MemberCard'
import type { SeasonTrial } from '../engine/seasonRanking'
import type { SeasonTarget } from '../engine/seasonTargets'
import { fmt, Modal, stat } from './common'
import { memberCode } from './investment'
import { PreviewButton, RankGear } from './RankGear'
import { StageAttempts, StageSummary } from './SeasonDetailParts'
import './season-board.css'

export type BoxTeamSnapshot = {
  virtual?: boolean
  config: Config
  name: string
  why?: string
  node: SeasonTarget
  choice?: { name: string; note?: string }
  tier: number
  grade: string
  metric: string
  origin: string
  local?: { sample: number; trials: SeasonTrial[]; damage: number; joint: boolean }
  start: number
  direct: boolean
}

export function BoxTeamDetail({
  team,
  close,
  apply,
}: {
  team: BoxTeamSnapshot
  close: () => void
  apply: (config: Config) => void
}) {
  const { config, name, node, choice, tier, grade, metric, origin, local, start, direct } = team
  const [index, preview] = useState(direct ? start : undefined)
  const stage = node.season + ' · ' + node.label
  const equipment =
    (team.virtual ? '虚空抽卡模拟，未改动我的 BOX。遗器按' : '星魂和光锥来自我的 BOX，遗器按') +
    grade +
    '期望生成。'
  const sample = local
    ? '第 ' + (local.sample + 1) + ' 场 · ' + (local.joint ? '整套同场' : '单路最佳')
    : origin
  const av = local?.trials[local.sample][2]
  const wins = local?.trials.filter((t) => t[2] !== null)
  const load = () => {
    close()
    apply(config)
  }
  // 同一阵容在整套和单路可能用不同的光锥。预览和载入共用当前行的配置，不按榜单档位重建。
  const gear = index != null && (
    <RankGear
      personal={{ name, direct }}
      tier={tier}
      start={index}
      initial={node.id}
      pages={[
        {
          id: node.id,
          label: stage,
          result: [metric, sample, choice?.name].filter(Boolean).join(' · '),
          build: () => config,
        },
      ]}
      close={direct ? close : () => preview(undefined)}
      use={direct ? () => apply(config) : load}
    />
  )
  if (direct) return gear
  return createPortal(
    <Modal
      title={name + (team.virtual ? ' · 虚空抽卡' : ' · 我的攻略')}
      close={close}
      wide
      className="sb-detail"
    >
      <div className="sb-modal">
        <div className="sb-panels">
          <StageSummary
            target={node}
            choice={choice}
            why={team.why || equipment}
            heading={team.why ? '配队思路' : '配装说明'}
          >
            <div className="sb-score">
              <strong>{metric}</strong>
              {local && wins && (
                <>
                  <small>
                    {node.mode !== 'moc' &&
                      node.maxScore !== 1 &&
                      (av == null ? '未通关 · ' : stat(av) + ' 行动值 · ')}
                    本路通关 {wins.length}/{local.trials.length}
                  </small>
                  <small>前 300 行动值伤害 · {fmt(local.damage)}</small>
                </>
              )}
            </div>
            <small>
              {sample}
              {local && wins
                ? ' · 无减员通关 ' + wins.filter((t) => t[3]).length + '/' + local.trials.length
                : ' · 我的配装待试算'}
            </small>
          </StageSummary>
          <section className="sb-build">
            <div className="sb-build-title">
              <b>我的配装</b>
              <span className="tb-tag">
                <strong>遗器 · {grade}期望</strong>
              </span>
            </div>
            <div className="sb-gear">
              {config.team.map((m, i) => {
                const shield = m.id === '1414' ? drakePanel(m).shield : undefined
                return (
                  <MemberCard
                    key={m.id}
                    index={i}
                    member={m}
                    mark={<span className="tb-member">{memberCode(m)}</span>}
                    note={
                      (baseOnlyCone(m.id, m.cone) ? ' · 仅基础属性' : '') +
                      (shield != null ? ' · 单人盾 ' + fmt(shield) : '')
                    }
                    open={() => preview(i)}
                  />
                )
              })}
            </div>
            <div className="sb-allocation">
              {config.encounter?.initiator && (
                <p>
                  <b>{character(config.encounter.initiator).name}开怪</b> · 不开
                  {config.team
                    .filter((m) => !config.encounter?.techniques?.includes(m.id))
                    .map((m) => character(m.id).name)
                    .join('、')}
                  的秘技
                  {config.encounter.techniques?.includes('1503') &&
                    ' · 真珠将美学底本给' + character(config.encounter.initiator).name}
                </p>
              )}
              {team.why && <p>{equipment}</p>}
              <p>点队员查看面板、六件主属性和副词条。</p>
            </div>
          </section>
          <section className="sb-record">
            {local && (
              <div className="sb-samples">
                <details>
                  <summary>逐场成绩</summary>
                  <StageAttempts target={node} trials={local.trials} sample={local.sample} />
                </details>
              </div>
            )}
          </section>
        </div>
        <div className="sb-preview-actions sb-official-actions">
          <button type="button" className="link sb-enter" onClick={load}>
            载入队伍 <ArrowRight size={14} />
          </button>
          <PreviewButton open={() => preview(start)} />
          {local && <BoxReplay team={team} />}
        </div>
        {gear}
      </div>
    </Modal>,
    document.body,
  )
}
