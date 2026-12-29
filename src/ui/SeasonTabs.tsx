import type { ReactNode } from 'react'
import { modeNames } from '../engine/stages'
import type { SeasonTarget } from '../engine/seasonTargets'
import { activeSeasons } from './seasonOrder'

export function SeasonTabs({
  label,
  mode,
  choose,
  children,
}: {
  label: string
  mode?: SeasonTarget['mode']
  choose: (target: SeasonTarget, index: number) => void
  children?: ReactNode
}) {
  return (
    <div className="sb-tabs season-tabs" role="group" aria-label={label}>
      {activeSeasons().map(({ mode: id, first, date, index }, i) => (
        <button
          type="button"
          key={id}
          data-mode={id}
          title={first.season + (date ? ' · ' + date + ' 开放' : '')}
          aria-pressed={mode === id}
          onClick={() => choose(first, index)}
        >
          {id === 'king' ? '异相仲裁' : modeNames[id]}
          {i === 0 && date && (
            <span className="season-new" aria-hidden="true">
              新
            </span>
          )}
        </button>
      ))}
      {children}
    </div>
  )
}
