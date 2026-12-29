import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  ListTree,
  LocateFixed,
} from 'lucide-react'
import type { TurnRecord } from '../engine/turns'
import type { Event } from '../engine/rotation'
import { fmt } from './common'
import './phases.css'

type Props = {
  timeline: TurnRecord[]
  events: Event[]
  selected: number
  jump: (eventIndex: number) => void
}

const kinds: Record<TurnRecord['kind'], string> = {
  start: '开场',
  wave: '换波',
  cycle: '轮开始',
  turn: '角色回合',
  enemy: '敌方回合',
  summon: '召唤物回合',
  beforeEnd: '收尾前',
  end: '收尾',
}
const isBoundary = (kind: TurnRecord['kind']) =>
  kind === 'start' || kind === 'wave' || kind === 'beforeEnd' || kind === 'end'
function titleOf(turn: TurnRecord) {
  if (turn.kind === 'wave' || turn.kind === 'cycle') return turn.owner
  if (isBoundary(turn.kind)) return kinds[turn.kind]
  return turn.owner ? turn.owner + '回合' : kinds[turn.kind]
}

// 回合以事件区间划分，不能把同一个行动值上相继发生的两个回合合并。
function findCurrent(timeline: TurnRecord[], selected: number) {
  if (selected < 0) return -1
  const bound = timeline.findIndex((t) => t.stages.some((s) => s.event === selected))
  if (bound >= 0) return bound
  return timeline.findIndex((t) => selected >= t.start && selected < t.end)
}

export function Phases({ timeline, events, selected, jump }: Props) {
  const [open, toggle] = useState(() => new URLSearchParams(location.search).has('case'))
  const [preview, view] = useState<number | null>(null)
  const list = useRef<HTMLOListElement>(null)
  const current = findCurrent(timeline, selected)
  const focus = timeline[current]
  const index = preview !== null && timeline[preview] ? preview : Math.max(current, 0)
  const turn = timeline[index]
  const following = current === index
  useEffect(() => {
    view(null)
  }, [selected, timeline])
  useEffect(() => {
    const box = list.current
    if (!open || !box) return
    // 只调整时点列表自身的滚动条，避免回放时拖动整个页面。
    const row = box.querySelector<HTMLElement>('[aria-current="step"]')
    if (!row) {
      box.scrollTop = 0
      return
    }
    const y = row.offsetTop
    if (y < box.scrollTop || y + row.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = Math.max(y - box.clientHeight / 3, 0)
  }, [open, selected, index])
  if (!turn) return null

  function inspect(i: number) {
    view(i === current ? null : i)
  }
  function seek(i: number) {
    view(null)
    jump(i)
  }
  const sameTime = timeline.filter((t) => t.av === turn.av && !isBoundary(t.kind))
  const simultaneous = !isBoundary(turn.kind) && sameTime.length > 1
  const n = turn.end - turn.start
  return (
    <details className="phase-root" open={open} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>
        <ListTree aria-hidden size={16} />
        <strong>回合与时点</strong>
        <span className="phase-current">{focus ? '当前 · ' + titleOf(focus) : '查看阶段记录'}</span>
        <ChevronDown size={16} aria-hidden className="phase-arrow" />
      </summary>
      {open && (
        <>
          <div className="phase-nav">
            <button
              type="button"
              aria-label="上一条时点记录"
              disabled={index === 0}
              onClick={() => inspect(index - 1)}
            >
              <ChevronLeft size={16} />
            </button>
            <select
              aria-label="查看回合与边界"
              value={index}
              onChange={(e) => inspect(Number(e.target.value))}
            >
              {timeline.map((t, i) => (
                <option key={t.id} value={i}>
                  {t.id} · {titleOf(t)} · {fmt(t.av, 3)} 行动值{i === current ? '（当前）' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="下一条时点记录"
              disabled={index === timeline.length - 1}
              onClick={() => inspect(index + 1)}
            >
              <ChevronRight size={16} />
            </button>
            <div className="phase-shortcuts">
              {timeline.map(
                (t, i) =>
                  isBoundary(t.kind) && (
                    <button
                      type="button"
                      key={t.id}
                      aria-pressed={i === index}
                      onClick={() => inspect(i)}
                    >
                      {t.kind === 'wave' ? t.owner : kinds[t.kind]}
                    </button>
                  ),
              )}
              {!following && focus && (
                <button type="button" className="phase-return" onClick={() => view(null)}>
                  <LocateFixed size={13} aria-hidden />
                  回到当前
                </button>
              )}
            </div>
          </div>
          <div className="phase-caption">
            <span className="phase-av">{fmt(turn.av, 3)} 行动值</span>
            <span>
              {n > 0
                ? '事件 ' + (turn.start + 1) + (n === 1 ? '' : ' – ' + turn.end)
                : '仅时点，无回放事件'}
            </span>
            {simultaneous && (
              <span>
                相同行动值 · 第 {sameTime.indexOf(turn) + 1} / {sameTime.length} 个回合
              </span>
            )}
            {n > 0 && <span>点击事件可跳转</span>}
          </div>
          <ol className="phase-list" ref={list} aria-label={titleOf(turn) + '的阶段顺序'}>
            {turn.stages.map((stage, i) => {
              const at = stage.event
              const event = at === undefined ? undefined : events[at]
              const active = event && at === selected
              const detail = event ? event.name + ' · ' + event.action : ''
              const hasNote = !!stage.note && stage.note !== detail
              const body = (
                <>
                  <span className="phase-step">{stage.label}</span>
                  <span className="phase-text">
                    {event && (
                      <strong>
                        {detail}
                        {event.target && <span> → {event.target}</span>}
                      </strong>
                    )}
                    {hasNote && <span>{stage.note}</span>}
                  </span>
                  {event && at !== undefined && (
                    <span className="phase-id">
                      事件 {at + 1}
                      <CornerDownLeft size={12} aria-hidden />
                    </span>
                  )}
                </>
              )
              return (
                <li
                  key={i}
                  aria-current={active ? 'step' : undefined}
                  className={stage.label.includes('增益') ? 'phase-status' : undefined}
                >
                  {event && at !== undefined ? (
                    <button
                      className="phase-stage phase-jump"
                      type="button"
                      onClick={() => seek(at)}
                      aria-label={'跳转至事件 ' + (at + 1) + '，' + stage.label + '，' + detail}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className="phase-stage">{body}</div>
                  )}
                </li>
              )
            })}
          </ol>
          {!turn.stages.length && <p className="phase-caption">该时点没有阶段记录。</p>}
        </>
      )}
    </details>
  )
}
