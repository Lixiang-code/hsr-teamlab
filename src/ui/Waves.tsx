import { totalHealth } from '../engine/encounter'
import { bossCatalog } from '../engine/bossCatalog'
import { useState } from 'react'
import { Plus, Copy, Trash2, ChevronRight, RotateCcw } from 'lucide-react'
import { allEnemyIds, enemyCatalog, enemyPreset } from '../engine/enemyCatalog'
import type { Config, EnemySpec, Encounter } from '../engine/model'
import { fmt } from './common'
import './waves.css'

export function templateWave(c: Config): EnemySpec[] {
  const t = c.encounter!
  return (
    t.enemies ?? [
      {
        hp: t.hp,
        toughness: t.toughness,
        rawDamage: t.rawDamage,
        weaknesses: t.weaknesses,
        spd: c.enemySpd,
        rank: 'elite',
      },
    ]
  )
}
export function levelChange(c: Config, level: number) {
  const fix = (x: EnemySpec) =>
    x.enemyId
      ? {
          ...enemyPreset(x.enemyId, level),
          variant: x.variant,
          cocoliaVariant: x.cocoliaVariant,
          phases: x.phases,
          engineRecoveryWeaknesses: x.engineRecoveryWeaknesses,
        }
      : x
  const t = c.encounter
  return {
    ...c,
    enemyLevel: level,
    ...(t
      ? { encounter: { ...t, waves: t.waves?.map((w) => w.map(fix)), enemies: t.enemies?.map(fix) } }
      : {}),
  }
}
export type WaveEditor = {
  config: Config
  patch: (p: Partial<Encounter>) => void
  wave: number
  switchTo: (index: number) => void
}
export function WavePlan({ config, patch, wave, switchTo }: WaveEditor) {
  const t = config.encounter!
  const waves = t.waves
  function add(copy: boolean) {
    const next = waves ?? [templateWave(config)]
    const extra = copy
      ? next[wave].map((x) => ({ ...x }))
      : templateWave({ ...config, encounter: { ...t, enemies: undefined } })
    switchTo(next.length)
    patch({ waves: [...next, extra], enemies: undefined, targets: 1 })
  }
  return (
    <section className="wave-plan" aria-label="波次编排">
      <div className="row between wrap">
        <strong>波次编排</strong>
        <button
          type="button"
          disabled={waves?.length === 5}
          className="link"
          onClick={() => add(false)}
        >
          <Plus size={14} />
          添加一波
        </button>
      </div>
      {waves ? (
        <>
          <div className="wave-tabs">
            {waves.map((w, j) => (
              <button type="button" key={j} aria-pressed={j === wave} onClick={() => switchTo(j)}>
                <strong>第 {j + 1} 波</strong>
                <small>
                  {w.length} 名 · {fmt(w.reduce((s, e) => s + totalHealth(e), 0))}
                </small>
              </button>
            ))}
          </div>
          <div className="row between wrap wave-links">
            <label>
              换波规则
              <select
                value={t.waveRule ?? 'memory'}
                onChange={(e) => patch({ waveRule: e.target.value as Encounter['waveRule'] })}
              >
                <option value="memory">混沌回忆 · 重排行动条</option>
                <option value="continuous">连续计时 · 保留剩余路程</option>
              </select>
            </label>
            <div>
              <button
                className="link"
                type="button"
                disabled={waves.length === 5}
                onClick={() => add(true)}
              >
                <Copy size={13} />
                复制本波
              </button>
              <button
                className="link"
                type="button"
                onClick={() => {
                  if (waves.length === 1) {
                    switchTo(0)
                    patch({ waves: undefined, waveRule: undefined, moc: undefined })
                    return
                  }
                  const rows = waves.filter((_, j) => j !== wave)
                  switchTo(Math.max(0, wave - 1))
                  patch({ waves: rows })
                }}
              >
                <Trash2 size={13} />
                {waves.length === 1 ? '返回实验靶' : '删除本波'}
              </button>
            </div>
          </div>
          <p className="hint">
            {t.waveRule === 'continuous'
              ? '换波不重排行动条，共用一段计时窗口。'
              : '每波首轮 150 行动值。上一波未走完的轮不扣预算。'}{' '}
            队员生命、战技点和能量保留，秘技只在战斗开始时使用。
          </p>
        </>
      ) : (
        <p className="hint">当前单波。选择一名图鉴敌人，或添加下一波。最多 5 波，每波 1 至 5 名。</p>
      )}
    </section>
  )
}

export function EnemyPicker({
  current,
  level,
  pick,
}: {
  current?: EnemySpec
  level: number
  pick: (v: EnemySpec) => void
}) {
  const [area, setArea] = useState('')
  const [query, setQuery] = useState('')
  const p = current?.enemyId ? enemyCatalog[current.enemyId] : undefined
  const entries = allEnemyIds
    .map((id) => enemyCatalog[id])
    .sort((a, b) => Number(!!bossCatalog[b.id]?.boss) - Number(!!bossCatalog[a.id]?.boss))
  const results = entries.filter(
    (x) =>
      (area === '' || x.area === area) && (x.name + x.skills.join('') + x.id).includes(query.trim()),
  )
  const sample = p && level <= 100 ? enemyPreset(p.id, level) : null
  return (
    <div className="enemy-picker">
      <details>
        <summary>
          <span>
            <ChevronRight size={15} />
            {p ? '更换敌人 · ' + p.name : '从敌人图鉴选择'}
          </span>
          <small>{entries.length} 个模板</small>
        </summary>
        {level > 100 ? (
          <p className="hint">敌人模板覆盖 1 至 100 级，请先在下方调整敌人等级。</p>
        ) : (
          <>
            <div className="pick-filter">
              <input
                aria-label="搜索敌人或技能"
                type="search"
                value={query}
                placeholder="搜索敌人或技能"
                onChange={(e) => setQuery(e.target.value)}
              />
              <select aria-label="敌人地区" value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">全部地区</option>
                {[...new Set(entries.map((v) => v.area))].map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </div>
            <div className="enemy-choices">
              {!results.length && <p className="hint">没有匹配的敌人</p>}
              {results.map((x) => (
                <button
                  type="button"
                  key={x.id}
                  aria-pressed={p?.id === x.id}
                  onClick={(e) => {
                    pick(enemyPreset(x.id, level))
                    e.currentTarget.closest('details')?.removeAttribute('open')
                  }}
                >
                  <span>{x.name}</span>
                  <small>
                    {bossCatalog[x.id]?.boss ? '首领' : x.rank === 'elite' ? '精英' : '普通'} ·{' '}
                    {x.weaknesses.join(' / ')}
                  </small>
                </button>
              ))}
            </div>
          </>
        )}
      </details>
      {p && (
        <div className="enemy-info">
          <div className="row between wrap">
            <b>
              {p.name}　Lv.{level}
            </b>
            {sample && (
              <button type="button" className="link" onClick={() => pick(sample)}>
                <RotateCcw size={12} />
                恢复模板
              </button>
            )}
          </div>
          <div>
            {p.area} · 图鉴技能　{p.skills.join(' / ')}
          </div>
          {bossCatalog[p.id]?.boss && (
            <small>
              首领 · {bossCatalog[p.id].phases} 阶段　{bossCatalog[p.id].phaseNotes.join(' ')}
            </small>
          )}
          <small>计算范围　{p.note}</small>
          <small>
            属性抗性　
            {Object.entries(p.elemental)
              .map(([s, v]) => s + ' ' + v + '%')
              .join('　')}
          </small>
          <small>改变等级会重载模板生命、韧性和速度，清除分阶段生命与速度校准。</small>
        </div>
      )}
    </div>
  )
}

import { assumptions, alternateRule, primaryRule } from '../engine/assumptions'
export function AssumptionEditor({ config, patch }: Pick<WaveEditor, 'config' | 'patch'>) {
  const rules = config.encounter?.rules ?? {}
  const relevant = assumptions.filter((x) => {
    const used = ([id, n]: [string, number]) =>
      config.team.some((u) => u.id === id && (u.eidolon ?? 0) >= n)
    return x.key === 'huohuoFirst' ? x.requires.every(used) : x.requires.some(used)
  })
  if (!relevant.length) return null
  return (
    <details className="fold assumption-editor">
      <summary>星魂边界对照 · 本队 {relevant.length} 项</summary>
      <p className="hint">
        可用其他判定做对照。保留默认值可使用当前口径。设为基准后更换一项，可用相同随机种子比较结果。
      </p>
      {relevant.map((x) => (
        <label key={x.key}>
          {x.title}
          <select
            value={alternateRule(x.key, rules, config.team) ? '1' : '0'}
            onChange={(e) => {
              const next = { ...rules }
              if (e.target.value === '1') next[x.key] = !primaryRule(x.key, config.team)
              else delete next[x.key]
              patch({ rules: Object.keys(next).length ? next : undefined })
            }}
          >
            <option value="0">默认 · {x.base}</option>
            <option value="1">对照 · {x.alternate}</option>
          </select>
        </label>
      ))}
      <button type="button" className="link" onClick={() => patch({ rules: undefined })}>
        全部恢复默认
      </button>
    </details>
  )
}
