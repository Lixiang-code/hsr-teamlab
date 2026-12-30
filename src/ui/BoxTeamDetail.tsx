import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Trophy } from 'lucide-react'
import { baseOnlyCone, drakePanel } from '../engine/boxOutfits'
import { resolve, type Config } from '../engine/model'
import { planFor } from '../engine/relicPlans'
import type { SeasonTrial } from '../engine/seasonRanking'
import type { SeasonTarget } from '../engine/seasonTargets'
import { fmt, Modal, stat } from './common'
import { memberCode } from './investment'
import { PreviewButton, RankGear } from './RankGear'
import { InspectMember, StageAttempts, StageEffect } from './SeasonDetailParts'
import './season-board.css'

export type BoxTeamSnapshot = {
  config: Config
  name: string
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
    <Modal title={name + ' · 我的攻略'} close={close} wide className="sb-detail">
      <div className="sb-modal">
        <div className="sb-panels">
          <section className="sb-record">
            <div className="sb-overview">
              <b>
                <Trophy size={16} />
                {stage}
              </b>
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
            </div>
            <StageEffect target={node} choice={choice} />
            {local && (
              <div className="sb-samples">
                <details>
                  <summary>逐场成绩与回放方法</summary>
                  <StageAttempts target={node} trials={local.trials} sample={local.sample} />
                  <p>
                    载入队伍后，批量推演至少 {local.sample + 1} 场，在战报中回放第 {local.sample + 1}{' '}
                    场。
                  </p>
                </details>
              </div>
            )}
          </section>
          <section className="sb-build">
            <div className="sb-build-title">
              <b>我的配装</b>
              <span className="tb-tag">
                <strong>遗器 · {grade}期望</strong>
              </span>
            </div>
            <div className="sb-gear">
              {config.team.map((m, i) => {
                const plan = planFor(m.id, m.relicRole, m.relicFit?.profileGrade ?? m.relicFit?.grade)
                const shield = m.id === '1414' ? drakePanel(m).shield : undefined
                return (
                  <InspectMember
                    key={m.id}
                    id={m.id}
                    mark={<span className="tb-member">{memberCode(m)}</span>}
                    extra={!!m.exRank}
                    role={plan.title + ' · 速度 ' + stat(resolve(m).spd)}
                    cone={m.cone}
                    rank={m.rank}
                    note={
                      (baseOnlyCone(m.id, m.cone) ? ' · 仅基础属性' : '') +
                      (shield != null ? ' · 单人盾 ' + fmt(shield) : '')
                    }
                    open={() => preview(i)}
                  />
                )
              })}
            </div>
            <p>星魂和光锥来自我的 BOX，遗器按{grade}期望生成。点队员查看面板、六件主属性和副词条。</p>
          </section>
        </div>
        <div className="sb-preview-actions">
          <PreviewButton open={() => preview(start)} />
          <button type="button" className="primary" onClick={load}>
            载入队伍 <ArrowRight size={16} />
          </button>
        </div>
        {gear}
      </div>
    </Modal>,
    document.body,
  )
}
