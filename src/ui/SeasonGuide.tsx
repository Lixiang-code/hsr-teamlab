import { useState } from 'react'
import { BookOpen, ExternalLink } from 'lucide-react'
import { modeNames } from '../engine/stages'
import type { Stage } from '../engine/stageTypes'
import { Modal } from './common'

type Mode = 'as' | 'pf' | 'moc'
type Season = {
  id: string
  title: string
  dates: string
  coverage: string
  source: string
  effect: string
}
const season = (s: Stage) => s.season ?? s.id.split('-')[1]

/** 资料索引与推演选项分开。用户明确选择可用关卡时才带回当前队伍。 */
export function SeasonGuide({
  stage,
  options,
  change,
  disabled,
}: {
  stage: Stage
  options: Stage[]
  change: (id: string) => void
  disabled?: boolean
}) {
  const [open, show] = useState(false)
  const [rows, put] = useState<Season[]>()
  const [failure, fail] = useState(false)
  const [selected, pick] = useState(season(stage))
  const mode = stage.mode as Mode
  async function load() {
    pick(season(stage))
    show(true)
    fail(false)
    try {
      put((await import('./seasonGuide.json')).default[mode])
    } catch {
      fail(true)
    }
  }
  const current = rows?.find((r) => r.id === selected) ?? rows?.[0]
  const usable = current ? options.filter((x) => x.mode === mode && season(x) === current.id) : []
  const mechanism = { as: '末法余烬', pf: '怪诞逸闻', moc: '记忆紊流' }[mode]
  const index = current && rows ? rows.indexOf(current) : 0
  return (
    <>
      <button type="button" disabled={disabled} className="link season-link" onClick={load}>
        <BookOpen size={14} />
        历期资料
      </button>
      {open && (
        <Modal title={modeNames[mode] + ' · 历期资料'} close={() => show(false)}>
          {failure ? (
            <div role="alert">
              暂时未能读取资料。
              <button type="button" className="link" onClick={load}>
                重新读取
              </button>
            </div>
          ) : !rows || !current ? (
            <p role="status">正在读取赛期资料…</p>
          ) : (
            <div className="season-guide">
              <label>
                选择赛期 · 共 {rows.length} 期
                <select aria-label="资料赛期" value={current.id} onChange={(e) => pick(e.target.value)}>
                  {rows.map((r, i) => (
                    <option key={r.id} value={r.id}>
                      第 {rows.length - i} 期 · {r.title}
                    </option>
                  ))}
                </select>
              </label>
              <div className="season-move">
                <button
                  type="button"
                  className="link"
                  disabled={index === rows.length - 1}
                  onClick={() => pick(rows[index + 1].id)}
                >
                  上一期
                </button>
                <span>{current.dates}</span>
                <button
                  type="button"
                  className="link"
                  disabled={index === 0}
                  onClick={() => pick(rows[index - 1].id)}
                >
                  下一期
                </button>
              </div>
              <div aria-live="polite" className="season-info">
                <strong>{mechanism}</strong>
                <div>{current.effect}</div>
                <p>{current.coverage}</p>
              </div>
              {usable.length > 0 && (
                <div className="season-options">
                  <b>本页可选关卡</b>
                  {usable.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      aria-pressed={s.id === stage.id}
                      onClick={() => {
                        show(false)
                        if (s.id !== stage.id) change(s.id)
                      }}
                    >
                      {s.name.replace(current.title + ' · ', '')}
                    </button>
                  ))}
                </div>
              )}
              <div className="season-nav">
                <a href={current.source} target="_blank" rel="noreferrer">
                  查阅来源 <ExternalLink size={13} />
                </a>
                {mode === 'moc' && (
                  <a
                    target="_blank"
                    href={'?view=hall&moc=' + encodeURIComponent(current.id)}
                    rel="noreferrer"
                  >
                    多队混沌回忆 <ExternalLink size={13} />
                  </a>
                )}
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
