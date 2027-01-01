import { useLayoutEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import {
  eidolonData,
  enhancedVersions,
  traceNames,
  traceKeys,
  traceLevel,
  traceBoost,
  trainableMax,
  type Training,
  type Trace,
} from '../engine/eidolonData'
import type { Member } from '../engine/model'
import { starNotes } from '../engine/starNotes'
import { exRanks } from '../engine/exRank'
import { stat, Modal } from './common'
import { recordMember } from './manualChanges'
import './eidolons.css'

// 说明中的精确小倍率保留原文，避免舍入改变技能含义。技能等级、版本号及层数不作转换。
export function formatInlinePercent(value?: string) {
  return value?.replace(/(\d+(?:\.\d+)?)%/g, (token, number: string) =>
    number.includes('.') ? token : stat(Number(number)) + '%',
  )
}

export function SkillEditor({ member: m, change }: { member: Member; change: (m: Member) => void }) {
  const rank = m.eidolon ?? 0
  function save(training: Training) {
    change(
      recordMember(m, { ...m, training: Object.keys(training).length ? training : undefined }, [
        'training',
      ]),
    )
  }
  function update(key: Trace, base: number) {
    const next = { ...m.training }
    if (base === trainableMax(key)) delete next[key]
    else next[key] = base
    save(next)
  }
  return (
    <details className="trace-picker">
      <summary>技能等级 · {m.training ? '自定义' : '默认满级'}</summary>
      <p>按游戏面板选择等级。已计入星魂加成，切换星魂时保留基础等级。小行迹按全部解锁计算。</p>
      <div>
        {traceKeys(m.id).map((key) => {
          const boost = traceBoost(m.id, rank, key)
          return (
            <label key={key}>
              {traceNames[key]}
              <select
                aria-label={traceNames[key] + '等级'}
                value={traceLevel(m.id, rank, key, m.training)}
                onChange={(e) => update(key, Number(e.target.value) - boost)}
              >
                {Array.from({ length: trainableMax(key) }, (_, i) => (
                  <option value={i + 1 + boost} key={i}>
                    {i + 1 + boost}
                    {boost ? '（含星魂 +' + boost + '）' : ''}
                  </option>
                ))}
              </select>
            </label>
          )
        })}
      </div>
      <button type="button" disabled={!m.training} onClick={() => save({})}>
        恢复满级
      </button>
    </details>
  )
}
const levels = [0, 1, 2, 3, 4, 5, 6]

function Levels({
  value,
  select,
  preview = false,
}: {
  value: number
  select: (e: number) => void
  preview?: boolean
}) {
  return (
    <div role="group" aria-label={preview ? '预览星魂等级' : '星魂等级'} className="eid-levels">
      {levels.map((e) => (
        <button
          type="button"
          key={e}
          aria-pressed={value === e}
          className={value > e && e > 0 ? 'eid-included' : ''}
          onClick={() => select(e)}
        >
          E{e}
        </button>
      ))}
    </div>
  )
}

export function EidolonPicker({
  member,
  onChange,
}: {
  member: Member
  onChange: (eidolon: number) => void
}) {
  if (!eidolonData[member.id]) return null
  const level = member.eidolon ?? 0
  return (
    <section className="eid-root" aria-label="星魂配置">
      <div className="eid-header">
        <strong>星魂等级</strong>
        <span>逐阶累加</span>
      </div>
      <Levels value={level} select={onChange} />
      <EidolonNotes id={member.id} level={level} training={member.training} />
    </section>
  )
}

export function EidolonNotes({
  id,
  level,
  training,
}: {
  id: string
  level?: number
  training?: Training
}) {
  const [peek, setPeek] = useState(0)
  const rows = eidolonData[id]
  if (!rows) return null
  const active = level ?? peek
  const preview = level === undefined
  return (
    <div className={preview ? 'eid-root eid-preview' : 'eid-body'}>
      {preview && (
        <>
          <div className="eid-header">
            <strong>星魂预览</strong>
            <span>仅查阅，不调整队伍</span>
          </div>
          <Levels value={peek} select={setPeek} preview />
        </>
      )}
      <div className="eid-skills" aria-live="polite">
        {traceKeys(id).map((key) => {
          const n = traceLevel(id, active, key, training)
          return (
            <span key={key}>
              {traceNames[key]} <b className={traceBoost(id, active, key) ? 'eid-up' : ''}>{n}</b>
            </span>
          )
        })}
      </div>
      <EidolonEffects id={id} level={active} preview={preview} />
    </div>
  )
}

// 切换等级时只滚动星魂列表，避免把整页或所在弹窗带离当前操作位置。
export function EidolonEffects({
  id,
  level,
  preview = false,
  compact = false,
}: {
  id: string
  level: number
  preview?: boolean
  compact?: boolean
}) {
  const [all, show] = useState(false)
  const list = useRef<HTMLOListElement>(null)
  const rows = eidolonData[id]
  const version = enhancedVersions[id]
  useLayoutEffect(() => {
    const box = list.current
    if (!box) return
    const row = box.children[Math.max(0, level - 1)] as HTMLElement | undefined
    if (row)
      box.scrollTop = compact
        ? Math.max(0, row.offsetTop + row.offsetHeight - box.clientHeight)
        : row.offsetTop
  }, [level, id, compact])
  if (!rows) return null
  const visible = compact ? rows.slice(0, level) : rows
  return (
    <section
      className={compact ? 'eid-details eid-card' : 'eid-details'}
      aria-label={compact ? '当前星魂效果' : '六阶星魂说明'}
    >
      <div className="eid-overview">
        <span>
          {level
            ? (preview ? '预览 ' : '已启用 ') + (level === 1 ? 'E1' : 'E1 至 E' + level)
            : 'E0 · 未启用普通星魂'}
        </span>
        {version && <span>{version} 强化版</span>}
        {compact && (
          <button type="button" className="gp-link" onClick={() => show(true)}>
            六阶对照
          </button>
        )}
      </div>
      {compact && !level ? (
        <p className="eid-empty">选择 E1 至 E6 查看累加效果，也可以先打开六阶对照。</p>
      ) : (
        <ol className="eid-list" ref={list} tabIndex={0} aria-label="星魂效果" aria-live="polite">
          {visible.map((row, i) => {
            const on = i < level,
              selected = i === level - 1
            const status = !compact && starNotes[id]?.[i]
            return (
              <li
                key={i}
                className={on ? 'eid-enabled' : ''}
                aria-current={selected ? 'true' : undefined}
              >
                <div className="eid-heading">
                  <span className="eid-number">E{i + 1}</span>
                  <strong>{row.name}</strong>
                  {!compact && (
                    <span className="eid-state">
                      {on && <Check size={12} aria-hidden />}
                      {on ? (preview ? '已选择' : '已启用') : '未启用'}
                    </span>
                  )}
                </div>
                <p className="eid-effect">{formatInlinePercent(row.summary)}</p>
                {status && (
                  <p
                    className={
                      'eid-coverage' +
                      (/待核|部分|未接入|尚未|暂按|待实测/.test(status) ? ' eid-caveat' : '')
                    }
                  >
                    <b>推演</b>
                    {formatInlinePercent(status)}
                  </p>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {compact && all && (
        <Modal title="六阶星魂对照" wide close={() => show(false)}>
          <EidolonEffects id={id} level={level} />
        </Modal>
      )}
    </section>
  )
}

export function ExRank({
  id,
  active,
  change,
}: {
  id: string
  active?: boolean
  change?: (on: boolean) => void
}) {
  const rank = exRanks[id]
  if (!rank) return null
  return (
    <section className="extra-rank" aria-label="奇缘星魂">
      {change ? (
        <label>
          <input
            type="checkbox"
            aria-label="启用奇缘星魂"
            checked={!!active}
            onChange={(e) => change(e.target.checked)}
          />
          <b>奇缘星魂</b>
          <small>{active ? '已启用' : '未启用'} · 独立于 E0–E6</small>
        </label>
      ) : (
        <b>奇缘星魂 · 独立于 E0–E6</b>
      )}
      <div>
        <strong>{rank.title}</strong>　
        <a href={rank.source} target="_blank" rel="noreferrer">
          资料 ↗
        </a>
      </div>
      <p>{formatInlinePercent(rank.effect)}</p>
    </section>
  )
}
