import { flushSync } from 'react-dom'
import React, { useEffect, useRef, useState } from 'react'
import { Wind, Snowflake, Flame, Zap, Orbit, Atom, Hexagon, X } from 'lucide-react'
// 四个队员站位和敌人在行动轴、贡献图、日志中共享配色，切换主题无需重新推演。
export const colors = ['#16856b', '#7761bd', '#cc7839', '#367dc3', '#b94c50'].map(
  (color, slot) => `var(--slot-${slot}, ${color})`,
)
export function Glyph({ element, slot }: { element: string; slot: number }) {
  const Icon =
    (
      { 风: Wind, 火: Flame, 冰: Snowflake, 雷: Zap, 虚数: Orbit, 量子: Atom, 物理: Hexagon } as Record<
        string,
        typeof Wind
      >
    )[element] || Hexagon
  return (
    <span
      className="glyph"
      style={{ color: colors[slot], background: 'color-mix(in srgb, currentColor 8%, transparent)' }}
    >
      <Icon size={21} strokeWidth={1.9} />
    </span>
  )
}
// 属性按一位小数显示，百分数以 10.3 代表 10.3%。时间、精细配速及误差字段独立控制精度。
export { fmt, stat } from './numbers'
import { numericField } from './numbers'
export const round = (v: number, d = 2) => Number(v.toFixed(d))
export function Num({
  value,
  onChange,
  min = 0,
  max = 10000,
  step = 'any',
  label,
  attribute = false,
}: {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number | string
  label?: string
  attribute?: boolean
}) {
  const [buf, set] = useState<string | null>(null)
  return (
    <input
      type="number"
      aria-label={label}
      inputMode="decimal"
      step={step}
      title={attribute ? String(value) : undefined}
      value={buf ?? (attribute ? numericField(value) : round(value, 6))}
      onFocus={(e) => {
        if (attribute) {
          // 在浏览器选区和粘贴事件之前切换到原值，防止替换输入时把旧小数拼接进去。
          flushSync(() => set(String(value)))
          e.currentTarget.select()
        }
      }}
      min={min}
      max={max}
      onChange={(e) => {
        const x = e.target.value
        set(x)
        if (x !== '' && +x >= min && +x <= max && (step !== 1 || Number.isInteger(+x))) onChange(+x)
      }}
      onBlur={() => {
        set(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
  className = '',
}: {
  title: string
  close: () => void
  children: React.ReactNode
  wide?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={[wide && 'wide', className].filter(Boolean).join(' ')}
      onCancel={(e) => {
        // 键盘一次只退出最上层，避免说明、明细和助手一起关闭。
        e.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modalInner">
        <div className="row between modalTop">
          <h2>{title}</h2>
          <button aria-label="关闭" className="subtle" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function download(name: string, value: string) {
  const url = URL.createObjectURL(
    new Blob([value], { type: name.endsWith('.json') ? 'application/json' : 'text/csv;charset=utf-8' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
