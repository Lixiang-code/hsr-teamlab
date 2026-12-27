import { useLayoutEffect, useRef, type ReactNode } from 'react'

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
