import { useMemo, useState } from 'react'
import { ChevronDown, Gem, ListFilter, RotateCcw, LoaderCircle } from 'lucide-react'
import { character, type Member } from '../engine/model'
import { savedKit, type Mains } from '../engine/relics'
import { gradeLabel } from '../engine/gradeStars'
import { planFor } from '../engine/relicPlans'
import {
  grades,
  mainChances,
  mainStats,
  statNames,
  slots,
  subKeys,
  type MainKey,
  type SubKey,
} from '../engine/relicTypes'
import { stat } from './common'
import { Hint, StatIcon } from './Symbols'
import { GearValue } from './GearValue'
import { gearFocus } from './gearFocus'
import type { RelicEditor } from './useRelicEditor'
import './relic-board.css'

type Key = MainKey | SubKey | 'spdPct'
const attributes: Key[] = [...subKeys, 'bonus', 'err', 'heal', 'spdPct']
function name(k: Key, element: string) {
  if (k === 'bonus') return element + '属性增伤'
  if (k === 'err') return '充能效率'
  if (k === 'heal') return '治疗量'
  if (k === 'spdPct') return '速度百分比'
  return statNames[k]
}
function amount(k: Key, n: number) {
  return (n > 0 && n < 0.05 ? '＜0.1' : stat(n)) + (['atk', 'hp', 'def', 'spd'].includes(k) ? '' : '%')
}

// 预览只读已穿戴的六件，仍可查看单件或切换副属性合计。编辑器只由配装页创建。
export function RelicBoard({ member: m, editor }: { member: Member; editor?: RelicEditor }) {
  const [slot, select] = useState<number | null>(null)
  const [subsOnly, toggle] = useState(false)
  const kit = useMemo(() => savedKit(m), [m])
  const fit = m.relicFit
  const plan = planFor(m.id, m.relicRole, fit?.profileGrade ?? fit?.grade)
  const focus = gearFocus(plan, !!kit && subsOnly)
  const subFocus = gearFocus(plan, true)
  const element = character(m.id).element
  const draft = editor?.draft
  const error = editor?.error
  const piece = slot == null ? undefined : kit?.pieces[slot]
  const mains = draft?.intent === 'main' ? draft.mains : fit?.mains
  const values = (kit && subsOnly ? subKeys : attributes)
    .map((key) => ({
      key,
      value:
        kit && subsOnly
          ? kit.pieces.reduce((n, p) => n + (p.subs[key as SubKey] ?? 0), 0)
          : (m[key] ?? 0),
      weight: focus.order(key),
    }))
    .filter((v) => v.value !== 0)
    .sort((a, b) => b.weight - a.weight)
  const label = !kit ? '手填合计' : subsOnly ? '六件副属性' : '主副属性合计'
  const origin = fit?.grade === '作弊' ? '满档词条' : fit ? gradeLabel(fit.grade) + '期望' : ''
  const pick = (i: number, v: MainKey) => {
    if (!editor || !mains) return
    const next: Mains = [...mains]
    next[i] = v
    select(null)
    editor.edit(next)
  }
  return (
    <section className="gp-card relic-board" aria-label="遗器属性" aria-busy={!!draft}>
      <div className="gp-between rb-title">
        <div className="gp-inline">
          <Gem size={16} />
          <strong>遗器属性</strong>
          <Hint title="遗器属性">
            {editor && (
              <p>这里的档位只换遗器词条，保留当前套装、星魂和光锥。切换整体档位时遗器会重新跟随。</p>
            )}
            <p>
              主副属性合计只含六件原始词条。装备面板还会计入基础值、行迹、光锥与常驻效果。期望值允许出现四种以上的副属性，单件实际最多四种。
            </p>
            <p>
              青色词条按本方案的相对评分和推荐主属性选出，最高分带色条。点每行右侧的列表图标可查看单件分布。
            </p>
          </Hint>
        </div>
        {kit && editor && (
          <button
            type="button"
            className="gp-link"
            onClick={() => {
              select(null)
              editor.reset()
            }}
            disabled={!draft && !fit?.manualMains && !fit?.profileGrade}
          >
            <RotateCcw size={13} />
            恢复推荐主属性
          </button>
        )}
      </div>
      {editor && (
        <div className="rb-grade">
          <span>遗器档位</span>
          <div className="gp-choices" role="group" aria-label="仅调整遗器档位">
            {grades.map((g) => (
              <button
                type="button"
                key={g}
                aria-label={'遗器档位 · ' + g}
                aria-pressed={fit?.grade === g}
                onClick={() => {
                  select(null)
                  editor.setGrade(g, true)
                }}
              >
                {gradeLabel(g)}
              </button>
            ))}
          </div>
        </div>
      )}
      {kit && fit && mains ? (
        <>
          <div className="gp-between rb-caption">
            <b>六件主属性</b>
            {draft && editor ? (
              <span role="status" className="rb-busy">
                <LoaderCircle size={13} className="spin" />
                计算副属性…{' '}
                <button type="button" className="gp-link" onClick={editor.cancel}>
                  取消
                </button>
              </span>
            ) : (
              <small>
                {fit.manualMains ? '自选 · ' : ''}
                {origin}
                {fit.profileGrade ? ' · ' + gradeLabel(fit.profileGrade) + '取向' : ''}
              </small>
            )}
          </div>
          <div className="rb-slots" role="group" aria-label="遗器主属性">
            {kit.pieces.map(({ main }, j) => {
              const shown = j < 2 ? main : mains[j - 2]
              const pending = shown !== main
              return (
                <div key={j}>
                  <div
                    className="rb-slot"
                    data-index={j}
                    data-main={main}
                    data-pending={pending || undefined}
                  >
                    <span>{slots[j]}</span>
                    <div className={'rb-main' + (editor && j >= 2 ? ' editable' : '')}>
                      <StatIcon name={shown === 'bonus' ? element : shown} size={15} />
                      <span>
                        {name(shown, element)}
                        {shown.endsWith('Pct') ? '%' : ''}
                      </span>
                      <b>{amount(shown, mainStats[shown])}</b>
                      {editor && j >= 2 && (
                        <>
                          <ChevronDown size={14} />
                          <select
                            value={shown}
                            aria-label={'主属性 · ' + slots[j]}
                            onChange={(e) => pick(j - 2, e.target.value as MainKey)}
                          >
                            {(Object.keys(mainChances[j]) as MainKey[]).map((k) => (
                              <option key={k} value={k}>
                                {name(k, element)}
                                {k.endsWith('Pct') ? '%' : ''}　{amount(k, mainStats[k])}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                    </div>
                    <button
                      className="rb-peek"
                      type="button"
                      aria-expanded={slot === j}
                      aria-label={'查看' + slots[j] + '副属性'}
                      title={'查看' + slots[j] + '副属性'}
                      onClick={() => select(j === slot ? null : j)}
                    >
                      <ListFilter size={15} />
                    </button>
                  </div>
                  {slot === j && piece && (
                    <section className="rb-piece" aria-label={slots[j] + '副属性'}>
                      <dl>
                        {subKeys
                          .filter((k) => piece.subs[k])
                          .map((k) => (
                            <div key={k} {...subFocus.attrs(k)}>
                              <dt>{name(k, element)}</dt>
                              <dd title={String(piece.subs[k])}>{amount(k, piece.subs[k]!)}</dd>
                            </div>
                          ))}
                      </dl>
                      {kit.budget && (
                        <small>
                          主属性概率 {stat(piece.chance * 100)}% · 自然合格约 {stat(piece.expected)} 件
                        </small>
                      )}
                    </section>
                  )}
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <p className="rb-help">
          手填合计 · 未保存逐件数据，无法拆分主副属性。{editor && '选遗器档位后可逐件调整。'}
        </p>
      )}
      {error && (
        <div className="warning" role="alert">
          {error}
        </div>
      )}
      <div className="rb-view gp-between">
        <strong>{label}</strong>
        {kit && (
          <label>
            <input type="checkbox" checked={subsOnly} onChange={(e) => toggle(e.target.checked)} />
            仅显示副属性合计
          </label>
        )}
      </div>
      <dl key={label} className="rb-values" aria-label={label} aria-live="polite">
        {values.map(({ key, value }) => (
          <div key={key} data-stat={key} {...focus.attrs(key)}>
            <dt>
              <StatIcon name={key === 'bonus' ? element : key} size={14} />
              {name(key, element)}
            </dt>
            <GearValue value={value} title={String(value)}>
              {amount(key, value)}
            </GearValue>
          </div>
        ))}
      </dl>
      {!!m.elation && !subsOnly && (
        <p className="rb-help">另有手填欢愉度 {stat(m.elation)}%，未计入遗器。</p>
      )}
      {!values.length && <p className="rb-help">暂无非零词条。</p>}
    </section>
  )
}
