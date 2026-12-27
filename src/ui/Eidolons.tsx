import { useLayoutEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { eidolonData, enhancedVersions, skillLevel, type Skill } from '../engine/eidolonData'
import type { Member } from '../engine/model'
import { starNotes } from '../engine/starNotes'
import { exRanks } from '../engine/exRank'
import { stat, Modal } from './common'
import './eidolons.css'

// 说明中的精确小倍率保留原文，避免舍入改变技能含义。技能等级、版本号及层数不作转换。
export function formatInlinePercent(value?: string) {
  return value?.replace(/(\d+(?:\.\d+)?)%/g, (token, number: string) =>
    number.includes('.') ? token : stat(Number(number)) + '%',
  )
}

const skills: Record<Skill, string> = {
  basic: '普攻',
  skill: '战技',
  ult: '终结技',
  talent: '天赋',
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
      <EidolonNotes id={member.id} level={level} />
    </section>
  )
}

export function EidolonNotes({ id, level }: { id: string; level?: number }) {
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
        {(Object.keys(skills) as Skill[]).map((key) => {
          const n = skillLevel(id, active, key)
          return (
            <span key={key}>
              {skills[key]} <b className={n > skillLevel(id, 0, key) ? 'eid-up' : ''}>{n}</b>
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
