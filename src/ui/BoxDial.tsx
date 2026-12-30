import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { canHaveExRank } from '../engine/personalBox'
import { Avatar, ConeIcon } from './Symbols'
import './box-dial.css'

type Props = {
  kind: 'hero' | 'cone'
  id: string
  name: string
  origin: { x: number; y: number }
  initial?: number
  extraOnly?: boolean
  onSelect: (level: number, ex: boolean) => void
  onClose: () => void
}

// 需要二次确认时，给最外侧星魂选项留出两侧操作空间。
function place(dialog: HTMLDialogElement, x: number, y: number, askEx: boolean) {
  const { clientWidth: width, clientHeight: height, style } = dialog
  const gap = 6
  const bar = 56
  const room = Math.min(x, width - x, y, height - y) - gap
  const radius = Math.min(104, Math.max(80, room), (height - 2 * gap - bar) / 2)
  // 尽量让头像和名称在选盘上方，顶部放不下时才翻到下方。
  const below = y < radius + bar + gap && y < height / 2
  const reach = askEx
    ? Math.max(radius + gap, 68 + radius * 0.64 * Math.sin(Math.PI / 3))
    : radius + gap
  const cx = Math.max(reach, Math.min(x, width - reach))
  const cy = Math.max(
    radius + gap + (below ? 0 : bar),
    Math.min(y, height - radius - gap - (below ? bar : 0)),
  )
  style.setProperty('--dial-size', radius * 2 + 'px')
  style.setProperty('--dial-x', cx + 'px')
  style.setProperty('--dial-y', cy + 'px')
  style.setProperty('--dial-label-y', (below ? cy + radius : cy - radius - bar) + 'px')
  style.setProperty('--dial-label-height', bar + 'px')
}

type Pending = { level: number; x: number; y: number }

// 靠边时把问题移到选项旁边，两个答案始终等宽，分隔留白对准刚才的点击位置。
function placeConfirm(panel: HTMLDivElement, { x, y }: Pending) {
  const { clientWidth: width, clientHeight: height } = panel.parentElement!
  const row = panel.querySelector<HTMLElement>('.box-ex-actions')!
  const edge = Math.min(x, width - x)
  const compact = edge < 120
  panel.classList.toggle('box-ex-compact', compact)
  if (compact) {
    panel.style.flexDirection = x < width / 2 ? 'row-reverse' : 'row'
    // 两侧各留 6px 安全边距，卡片内边距 8px。
    const half = Math.max(32, Math.min(62, edge - 14))
    row.style.width = 2 * half + 'px'
    panel.style.width = Math.min(296, width - edge + half + 2) + 'px'
  } else {
    panel.style.width = Math.min(296, (edge - 6) * 2) + 'px'
    row.style.width = ''
    panel.style.flexDirection = y < 104 ? 'column-reverse' : 'column'
  }
  const left = x - row.offsetLeft - row.offsetWidth / 2
  panel.style.left = Math.max(6, Math.min(left, width - panel.offsetWidth - 6)) + 'px'
  const offset = row.offsetHeight / 2
  panel.style.top =
    Math.max(6, Math.min(y - row.offsetTop - offset, height - panel.offsetHeight - 6)) + 'px'
}

export function BoxDial({ kind, id, name, origin, initial, extraOnly, onSelect, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const confirm = useRef<HTMLDivElement>(null)
  const hero = kind === 'hero'
  const askEx = hero && canHaveExRank(id)
  const [pending, setPending] = useState<Pending | undefined>(() =>
    extraOnly && askEx && initial !== undefined ? { level: initial, ...origin } : undefined,
  )
  const title = hero ? '星魂' : '叠影'
  const levels = hero ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]
  const { x, y } = origin

  useLayoutEffect(() => {
    const d = dialog.current!
    d.showModal()
    const position = () => place(d, x, y, askEx)
    position()
    d.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
    const observer = new ResizeObserver(position)
    observer.observe(d)
    return () => {
      observer.disconnect()
      d.close()
    }
  }, [x, y, askEx])

  useLayoutEffect(() => {
    const panel = confirm.current
    if (!pending || !panel) return
    const position = () => placeConfirm(panel, pending)
    position()
    // 不默认聚焦任何答案，连续按键或点击不会代替玩家确认。
    panel.focus({ preventScroll: true })
    const observer = new ResizeObserver(position)
    observer.observe(dialog.current!)
    return () => observer.disconnect()
  }, [pending])

  function choose(level: number, point = origin) {
    if (askEx) setPending({ level, ...point })
    else onSelect(level, false)
  }

  function shortcut(e: KeyboardEvent<HTMLDialogElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
    if (pending) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('.box-ex-actions button')
        buttons[e.key === 'ArrowLeft' ? 0 : 1].focus()
      }
      return
    }
    if (/^[0-6]$/.test(e.key) && levels.includes(Number(e.key))) {
      e.preventDefault()
      if (!e.repeat) choose(Number(e.key))
    }
    if (e.key.startsWith('Arrow')) {
      const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-level]')
      const current = Array.from(buttons).findIndex((button) => button === e.target)
      if (current < 0) return
      e.preventDefault()
      const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1
      buttons[(current + step + buttons.length) % buttons.length].focus()
    }
  }

  return createPortal(
    <dialog
      className="box-dial"
      ref={dialog}
      aria-label={pending ? '是否拥有' + name + '的奇缘星魂？' : name + ' · 选择' + title}
      onKeyDown={shortcut}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {pending ? (
        <div ref={confirm} className="box-ex-confirm" tabIndex={-1}>
          <div className="box-ex-question">
            <Avatar id={id} size={112} />
            <div>
              <small>
                {name}
                <span>{pending.level} 魂</span>
              </small>
              <strong>有奇缘星魂吗？</strong>
            </div>
            <button type="button" aria-label="取消选择" onClick={onClose}>
              <X size={17} />
            </button>
          </div>
          <div className="box-ex-actions">
            <button type="button" onClick={() => onSelect(pending.level, true)}>
              有
            </button>
            <button type="button" onClick={() => onSelect(pending.level, false)}>
              没有
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="box-dial-wheel">
            {levels.map((level, i) => {
              const angle = ((i - 1) * 2 * Math.PI) / (levels.length - 1)
              return (
                <button
                  key={level}
                  type="button"
                  data-level={level}
                  aria-label={hero ? level + ' 魂' : '叠影 ' + level}
                  aria-pressed={initial === level}
                  aria-keyshortcuts={String(level)}
                  style={
                    i
                      ? {
                          left: 50 + 32 * Math.sin(angle) + '%',
                          top: 50 - 32 * Math.cos(angle) + '%',
                        }
                      : undefined
                  }
                  onClick={(e) => choose(level, e.detail ? { x: e.clientX, y: e.clientY } : origin)}
                >
                  {level}
                  {!i && <span>{title}</span>}
                </button>
              )
            })}
          </div>
          <div className="box-dial-label">
            {/* 与候选卡片复用同一张原画，点开时无需另取小头像。 */}
            {hero ? <Avatar id={id} size={112} /> : <ConeIcon id={id} size={44} />}
            <strong title={name}>{name}</strong>
            <button type="button" aria-label="取消选择" onClick={onClose}>
              <X size={17} />
            </button>
          </div>
        </>
      )}
    </dialog>,
    document.body,
  )
}
