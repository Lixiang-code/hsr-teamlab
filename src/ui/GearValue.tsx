import { useLayoutEffect, useRef, type ReactNode } from 'react'
import type { RelicPlan, SubKey } from '../engine/relicTypes'

// 面板把百分比和小词条归到同一个最终属性。只靠主属性取得的关键数值保留次级强调。
export function emphasis(plan: RelicPlan, key: string, combined = false) {
  const weight = (k: string) => plan.weights[k as SubKey] ?? 0
  const score = Math.max(weight(key), combined ? weight(key + 'Pct') : 0)
  if (score >= 9) return 'high'
  if (
    score >= 6 ||
    (key === 'err' && plan.mains[3] === 'err') ||
    (key === 'heal' && plan.mains[0] === 'heal')
  )
    return 'medium'
  return undefined
}

export function GearValue({
  value,
  title,
  children,
}: {
  value: number
  title: string
  children: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const shown = Math.round(value * 10)
  const last = useRef(shown)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node || last.current === shown) return
    node.dataset.change = shown > last.current ? 'up' : 'down'
    last.current = shown
    const timer = setTimeout(() => {
      delete node.dataset.change
    }, 2500)
    return () => {
      clearTimeout(timer)
      delete node.dataset.change
    }
  }, [shown])
  return (
    <dd title={title} ref={ref}>
      {children}
    </dd>
  )
}
