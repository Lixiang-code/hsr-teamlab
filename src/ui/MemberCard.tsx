import { useMemo, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { type Member } from '../engine/model'
import { buildGrade } from '../engine/gradeStars'
import { itemName } from '../engine/gearChoices'
import { singleCopy } from '../engine/coneTypes'
import { panelAttributes } from './GearPanel'
import { coneSuffix } from './investment'
import { stat } from './common'
import { Avatar, ElementIcon, PathIcon, StatIcon, ConeIcon, SetIcon } from './Symbols'
import './member-card.css'

// 属性、套装和光锥都从同一个队员快照读取，包含分金、调速、保命换装和个人光锥的影响。
export function MemberCard({
  member: m,
  index,
  mark,
  open,
  note,
  children,
  swap,
}: {
  member: Member
  index: number
  mark: ReactNode
  open: () => void
  note?: string
  children?: ReactNode
  swap?: number
}) {
  const { u, plan, rows, focus } = useMemo(() => panelAttributes(m), [m])
  const priority = focus.partyRows(rows)
  const name = u.c.name
  const sets = [...new Set([m.set1, m.set2, m.planar].filter(Boolean))]
  const role = m.mode === 'panel' ? '最终面板' : plan.title
  const cone = m.cone ? itemName(m.cone) : '未装备光锥'
  const detail = swap == null
  const switching = swap != null && swap >= 0
  return (
    <section
      className={
        'member-card ' + (detail ? 'sb-inspect' : 'squad-member') + (swap === index ? ' moving' : '')
      }
      data-member={m.id}
      data-grade={buildGrade(m)}
      data-relic-grade={m.relicFit?.grade}
    >
      <button
        type="button"
        className="squad-top"
        aria-label={switching ? '与' + name + '交换' : (detail ? '查看' : '') + name + '的配装'}
        aria-description={u.c.element + ' · ' + u.c.path + '，' + role}
        aria-haspopup={detail ? 'dialog' : undefined}
        onClick={open}
      >
        <span className="mc-identity">
          <span className="mc-portrait">
            <Avatar id={m.id} size={54} />
            <span className="mc-slot">0{index + 1}</span>
            <span className="mc-traits" title={u.c.element + ' · ' + u.c.path}>
              <span>
                <ElementIcon name={u.c.element} size={18} />
              </span>
              <span>
                <PathIcon name={u.c.path} size={18} />
              </span>
            </span>
          </span>
          <span className="mc-person">
            <span className="mc-name">
              <strong>{name}</strong>
              {mark}
              {detail && m.exRank && <em>奇缘</em>}
            </span>
            <span className="mc-role">{role}</span>
          </span>
          <ChevronRight className="mc-arrow" size={16} aria-hidden />
        </span>
        <span className="mc-gear" data-mixed={sets.length > 2 || undefined}>
          <span className="mc-cover" data-cone={m.cone} data-rank={m.rank} title={cone}>
            <ConeIcon id={m.cone} size={50} />
          </span>
          <span className="mc-cone" title={cone}>
            <b>{cone}</b>
            {m.cone && (
              <small>
                叠影 {m.rank}
                {note ?? coneSuffix(m.cone, m.rank) + (singleCopy(m.cone) ? ' · 限一' : '')}
              </small>
            )}
          </span>
          <span className="mc-sets">
            {sets.map((id) => {
              const pieces = id === m.set1 && id === m.set2 ? 4 : 2
              const label = itemName(id) + ' · ' + pieces + ' 件'
              return (
                <span
                  className="mc-set"
                  key={id}
                  data-set={id}
                  title={label}
                  role="img"
                  aria-label={label}
                >
                  <SetIcon id={id} size={41} />
                  <small>{pieces}</small>
                </span>
              )
            })}
          </span>
        </span>
      </button>
      <dl className="stat-pairs" aria-label={name + '的重点属性'}>
        {priority.map(({ key, label, icon, value, unit, emphasis }) => (
          <div key={key} data-stat={key} {...emphasis}>
            <dt>
              <StatIcon name={icon} size={16} />
              {label}
            </dt>
            <dd title={String(value)}>
              {stat(value)}
              {unit}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  )
}
