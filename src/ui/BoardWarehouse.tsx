import type { ReactNode } from 'react'
import { Boxes } from 'lucide-react'
import type { WarehouseChoice } from '../engine/warehouse'
import { warehouseLabel } from './warehouseDisplay'
import './board-warehouse.css'

export function WarehouseGuide({
  choice,
  fielded,
  remove,
  children,
}: {
  choice?: WarehouseChoice
  fielded: boolean
  remove?: () => void
  children?: ReactNode
}) {
  if (!choice) return null
  const full = choice.moon && choice.wall && (fielded || choice.aha != null)
  return (
    <section className="board-warehouse" aria-label="仓库技">
      <div>
        <b>
          <Boxes size={15} aria-hidden />
          {full ? '仓库技齐全' : '仓库技'}
        </b>
        {remove && (
          <button type="button" className="link" onClick={remove}>
            移除仓库技
          </button>
        )}
      </div>
      <span>{warehouseLabel(choice, fielded)}</span>
      {children}
    </section>
  )
}
