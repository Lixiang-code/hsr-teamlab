import { useState } from 'react'
import { ChevronRight, Gem, SlidersHorizontal } from 'lucide-react'
import { character, type Member } from '../engine/model'
import { savedKit } from '../engine/relics'
import { gradeLabel } from '../engine/gradeStars'
import { planFor } from '../engine/relicPlans'
import { statNames, slots, subKeys, type MainKey, type SubKey } from '../engine/relicTypes'
import { stat } from './common'
import { Hint, StatIcon } from './Symbols'
import './relic-board.css'

type Key = MainKey | SubKey | 'spdPct'
const attributes: Key[] = [...subKeys, 'bonus', 'err', 'heal', 'spdPct']
function name(k: Key, element: string) {
  switch (k) {
    case 'bonus':
      return element + '属性增伤'
    case 'err':
      return '充能效率'
    case 'heal':
      return '治疗量'
    case 'spdPct':
      return '速度百分比'
    default:
      return statNames[k]
  }
}
function amount(k: Key, n: number) {
  const suffix = ['atk', 'hp', 'def', 'spd'].includes(k) ? '' : '%'
  return (n > 0 && n < 0.05 ? '＜0.1' : stat(n)) + suffix
}

export function RelicBoard({ member: m, open }: { member: Member; open: () => void }) {
  const [slot, select] = useState<number | null>(null)
  const [all, toggle] = useState(false)
  const kit = savedKit(m)
  const piece = slot == null ? undefined : kit?.pieces[slot]
  const perfect = m.relicFit?.grade === '作弊'
  const weights = planFor(m.id, m.relicRole, m.relicFit?.profileGrade ?? m.relicFit?.grade).weights
  const element = character(m.id).element
  // 以实际存档为准。只有能还原到原六件的方案才展示分部位明细，不把手填总量强拆成假想副词条。
  const totals = !kit || all
  const rows = totals
    ? attributes.map((key) => ({ key, value: m[key] ?? 0 }))
    : subKeys.map((key) => ({
        key,
        value: piece ? (piece.subs[key] ?? 0) : kit.pieces.reduce((a, p) => a + (p.subs[key] ?? 0), 0),
      }))
  const priority = (key: Key) => (key in weights ? (weights[key as keyof typeof weights] ?? 0) : 0)
  const visible = rows
    .filter(({ value }) => value !== 0)
    .sort((a, b) => priority(b.key) - priority(a.key))
  const origin = kit
    ? perfect
      ? '满档词条'
      : (m.relicFit?.manualMains ? '自选主属性 · ' : '') +
        gradeLabel(m.relicFit!.grade) +
        '期望' +
        (m.relicFit?.profileGrade ? ' · ' + gradeLabel(m.relicFit.profileGrade) + '词条取向' : '')
    : '手填合计'
  const heading = totals
    ? '主副属性合计'
    : piece && slot != null
      ? slots[slot] + '副属性'
      : '六件副属性'
  return (
    <section className="gp-card relic-board" aria-label="遗器属性">
      <div className="gp-between rb-title">
        <div className="gp-inline">
          <Gem size={16} aria-hidden />
          <strong>遗器属性</strong>
          <Hint title="遗器属性">
            <p>
              只统计遗器词条。角色与光锥基础值、行迹、套装效果和战斗中的增益另算。面板上的充能效率已含基础
              100%。
            </p>
            {kit && !perfect && (
              <p>
                普通档的副属性是按刷取预算计算的期望值，可能列出超过四种属性。实际单件最多有四种。各项先按完整精度加总，再保留一位小数。
              </p>
            )}
            {perfect && kit && (
              <p>每件选择四条满档副属性，再分配五次满档强化。根据角色形态为暴击留出余量。</p>
            )}
          </Hint>
        </div>
        <button type="button" className="gp-link" onClick={open}>
          <SlidersHorizontal size={14} aria-hidden />
          调整主属性
        </button>
      </div>
      {kit ? (
        <>
          <div className="gp-between rb-caption">
            <b>六件主属性</b>
            <small>{origin}</small>
          </div>
          <div className="rb-slots" role="group" aria-label="查看各部位副属性">
            {kit.pieces.map(({ main, value }, j) => (
              <button
                key={j}
                className="rb-slot"
                aria-pressed={!all && slot === j}
                aria-label={
                  slots[j] + ' · ' + name(main, element) + ' ' + amount(main, value) + ' · 查看副属性'
                }
                onClick={() => {
                  select(!all && j === slot ? null : j)
                  toggle(false)
                }}
                type="button"
              >
                <span>{slots[j]}</span>
                <span>
                  <StatIcon name={main === 'bonus' ? element : main} size={15} />
                  {name(main, element)}
                </span>
                <b>{amount(main, value)}</b>
                <ChevronRight size={14} aria-hidden />
              </button>
            ))}
          </div>
          <div className="rb-view gp-between">
            <strong>{piece ? heading : '六件统计'}</strong>
            <div className="rb-switch" role="group" aria-label="遗器统计范围">
              <button
                type="button"
                aria-pressed={!all && slot === null}
                onClick={() => {
                  select(null)
                  toggle(false)
                }}
              >
                六件副属性
              </button>
              <button
                type="button"
                aria-pressed={all}
                onClick={() => {
                  select(null)
                  toggle(true)
                }}
              >
                主副合计
              </button>
            </div>
          </div>
        </>
      ) : (
        <p className="rb-help">手填合计 · 未保存逐件数据，无法拆分主副属性。</p>
      )}
      <dl className="rb-values" aria-label={heading} aria-live="polite">
        {visible.map(({ key, value }) => (
          <div key={key} data-stat={key}>
            <dt>
              <StatIcon name={key === 'bonus' ? element : key} size={15} />
              {name(key, element)}
            </dt>
            <dd title={String(value)}>{amount(key, value)}</dd>
          </div>
        ))}
      </dl>
      {m.elation && totals ? (
        <p className="rb-help">另有手填欢愉度 {stat(m.elation)}%，未计入遗器。</p>
      ) : null}
      {!visible.length && <p className="rb-help">暂无非零词条。</p>}
      {kit && (
        <p className="rb-help">
          {!totals && piece && kit.budget
            ? '主属性概率 ' +
              stat(piece.chance * 100) +
              '%' +
              ' · 自然合格约 ' +
              stat(piece.expected) +
              ' 件'
            : totals
              ? '六件原始词条相加，不含套装效果。'
              : '点选部位可查看单件副属性。' + (perfect ? '' : '期望值可包含四种以上词条。')}
        </p>
      )}
    </section>
  )
}
