// 仅对输出格式化。等级、编号、种子、可编辑数字与导出数据始终保留原值。
export const numberModes = ['detail', 'latin', 'han'] as const
export type NumberMode = (typeof numberModes)[number]
const units = {
  detail: [],
  latin: [
    [1e9, 'G'],
    [1e6, 'M'],
    [1e3, 'K'],
  ],
  han: [
    [1e8, '亿'],
    [1e4, '万'],
  ],
} as const
const decimal = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const compact = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1, useGrouping: false })
const details = new Map<number, Intl.NumberFormat>()
export function numberText(value: number, mode: NumberMode, digits = 0, attribute = false) {
  // 先按原始值判断门槛，显示时再舍入。负值使用相同的绝对值门槛。
  for (const [divisor, suffix] of units[mode])
    if (Math.abs(value) >= 10 * divisor) return compact.format(value / divisor) + suffix
  if (attribute) return decimal.format(value)
  if (!details.has(digits))
    details.set(digits, new Intl.NumberFormat('zh-CN', { maximumFractionDigits: digits }))
  return details.get(digits)!.format(value)
}
export const numericField = (value: number) => decimal.format(value).replaceAll(',', '')
const key = 'hsr:number-mode'
function readMode(): NumberMode {
  try {
    const raw = localStorage.getItem(key)
    if (raw === 'latin' || raw === 'han') return raw
  } catch {}
  return 'detail'
}
let active = readMode()
const listeners = new Set<() => void>()
function applyMode(m: NumberMode) {
  if (m === active) return
  active = m
  for (const update of listeners) update()
}
export const numberSnapshot = () => active
export function subscribeNumbers(listener: () => void) {
  listeners.add(listener)
  const sync = (e: StorageEvent) => {
    if (e.key === key || e.key === null) applyMode(readMode())
  }
  window.addEventListener('storage', sync)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', sync)
  }
}
export function setNumberMode(m: NumberMode) {
  if (!numberModes.includes(m)) return
  try {
    localStorage.setItem(key, m)
  } catch {}
  applyMode(m)
}
export const fmt = (value: number, digits = 0) => numberText(value, active, digits)
export const stat = (value: number) => numberText(value, active, 1, true)
