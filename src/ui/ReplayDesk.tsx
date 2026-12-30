import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import {
  Activity,
  ListOrdered,
  ChartColumn,
  ListTree,
  Shield,
  ScrollText,
  X,
  PanelsTopLeft,
  GripVertical,
  PanelLeft,
  PanelRight,
  PictureInPicture2,
  BookOpenText,
} from 'lucide-react'
import './replay-desk.css'

const panels = {
  order: ['行动顺序', ListOrdered],
  action: ['行动详情', Activity],
  hits: ['分段结算', ChartColumn],
  state: ['全场状态', Shield],
  phases: ['回合与时点', ListTree],
  summary: ['本场汇总', ScrollText],
} as const
type Id = keyof typeof panels
const ids = Object.keys(panels) as Id[]
type Dock = 'left' | 'right'
type Position = Dock | { x: number; y: number }
type Layout = Partial<Record<Id, Position>>
type Size = 'wide' | 'medium' | 'small'
const defaults = (size: Size): Layout =>
  size === 'wide' ? { action: 'left', order: 'right' } : { order: 'right' }

export function ReplayDesk({
  children,
  windows,
  selector,
  showLog,
}: {
  children: ReactNode
  windows: Record<Id, ReactNode>
  selector: ReactNode
  showLog?: () => void
}) {
  const desk = useRef<HTMLDivElement>(null)
  const [size, resize] = useState<Size>('wide')
  const [layouts, change] = useState<Partial<Record<Size, Layout>>>({})
  const [front, raise] = useState<Id>()
  const drag = useRef<
    | {
        id: Id
        dx: number
        dy: number
        pointer: number
        startX: number
        startY: number
        moving: boolean
      }
    | undefined
  >(undefined)
  const layout = layouts[size] ?? defaults(size)
  const small = size === 'small'
  const left = Object.values(layout).includes('left'),
    right = Object.values(layout).includes('right')
  useLayoutEffect(() => {
    const el = desk.current!
    const adjust = () =>
      resize(el.clientWidth >= 1100 ? 'wide' : el.clientWidth >= 870 ? 'medium' : 'small')
    adjust()
    const observer = new ResizeObserver(adjust)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  function set(next: Layout) {
    change((old) => ({ ...old, [size]: next }))
  }
  function place(id: Id, position?: Position) {
    const copy = { ...layout }
    if (!position) delete copy[id]
    else {
      if (typeof position === 'string') {
        const prior = ids.find((k) => layout[k] === position)
        if (prior) delete copy[prior]
      }
      copy[id] = position
    }
    raise(id)
    set(copy)
  }
  function float(id: Id) {
    const offset = ids.filter((k) => typeof layout[k] === 'object').length * 24
    const x = layout[id] === 'right' ? desk.current!.clientWidth - 445 - offset : 18 + offset
    place(id, { x, y: 15 + offset })
  }
  function toggle(id: Id) {
    if (layout[id]) return place(id)
    // 小屏、平板优先切换同一个面板，保留完整的战场。宽屏先用空位。
    if (size !== 'wide' || id === 'order') return place(id, 'right')
    if (!left) return place(id, 'left')
    if (!right) return place(id, 'right')
    if (layout.action === 'left') return place(id, 'left')
    float(id)
  }
  function grab(id: Id, ev: PointerEvent<HTMLDivElement>) {
    if (
      small ||
      !ev.isPrimary ||
      ev.button !== 0 ||
      (ev.target as HTMLElement).closest('button,select')
    )
      return
    const rect = ev.currentTarget.parentElement!.getBoundingClientRect()
    drag.current = {
      id,
      dx: ev.clientX - rect.left,
      dy: ev.clientY - rect.top,
      pointer: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      moving: false,
    }
    ev.currentTarget.setPointerCapture(ev.pointerId)
  }
  function slide(ev: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.pointer !== ev.pointerId) return
    if (!d.moving && Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) < 5) return
    d.moving = true
    const r = desk.current!.getBoundingClientRect()
    place(d.id, { x: ev.clientX - r.left - d.dx, y: ev.clientY - r.top - d.dy })
  }
  return (
    <div
      className="rd"
      ref={desk}
      data-size={size}
      data-left={left || undefined}
      data-right={right || undefined}
    >
      <div className="rp-deck">{children}</div>
      <div className="rd-tools" role="group" aria-label="战场分析窗">
        {ids.map((id) => {
          const [name, Icon] = panels[id]
          return (
            <button key={id} aria-pressed={!!layout[id]} onClick={() => toggle(id)}>
              <Icon size={15} />
              {name}
            </button>
          )
        })}
        {showLog && (
          <button onClick={showLog}>
            <BookOpenText size={15} />
            查看日志
          </button>
        )}
        <button
          className="rd-reset"
          title="重置布局"
          aria-label="重置布局"
          onClick={() => set(defaults(size))}
        >
          <PanelsTopLeft size={16} />
        </button>
        {selector}
      </div>
      {ids.map((id) => {
        const position = layout[id]
        if (!position) return null
        const floating = typeof position === 'object'
        const [name, Icon] = panels[id]
        return (
          <section
            role="region"
            key={id}
            className="rd-window"
            aria-label={name + '分析窗'}
            data-panel={id}
            data-place={floating ? 'float' : position}
            style={
              floating
                ? {
                    left: `clamp(0px,${position.x}px,100% - var(--win-w))`,
                    top: `clamp(0px,${position.y}px,100% - var(--win-h) - var(--safe-bottom))`,
                    zIndex: front === id ? 5 : 3,
                  }
                : undefined
            }
            onPointerDownCapture={() => raise(id)}
          >
            <div
              className="rd-handle"
              onPointerDown={(ev) => grab(id, ev)}
              onPointerMove={slide}
              onLostPointerCapture={() => (drag.current = undefined)}
            >
              {!small && <GripVertical size={15} />}
              <Icon size={15} />
              <strong>{name}</strong>
              {size === 'wide' && position !== 'left' && (
                <button
                  title="停靠左侧"
                  aria-label={name + '停靠左侧'}
                  onClick={() => place(id, 'left')}
                >
                  <PanelLeft size={15} />
                </button>
              )}
              {!small && position !== 'right' && (
                <button
                  title="停靠右侧"
                  aria-label={name + '停靠右侧'}
                  onClick={() => place(id, 'right')}
                >
                  <PanelRight size={15} />
                </button>
              )}
              {!small && !floating && (
                <button title="移为浮窗" aria-label={name + '移为浮窗'} onClick={() => float(id)}>
                  <PictureInPicture2 size={15} />
                </button>
              )}
              <button aria-label={'收起' + name} title="收起" onClick={() => place(id)}>
                <X size={16} />
              </button>
            </div>
            <div className="rd-body">{windows[id]}</div>
          </section>
        )
      })}
    </div>
  )
}
