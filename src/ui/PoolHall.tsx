import { useState } from 'react'
import { stageConfig } from '../engine/hall'
import { mocSeasons, type MocSide } from '../engine/moc'
import type { Config, EnemySpec } from '../engine/model'
import { enemyCatalog } from '../engine/enemyCatalog'
import { activeStage, StageInfo } from './Stages'
import { ElementIcon } from './Symbols'
import { Modal } from './common'
import './pool-hall.css'

const seasons = [...mocSeasons].sort((a, b) => b.number - a.number)
const sides: [MocSide, string][] = [
  ['upper', '上半'],
  ['lower', '下半'],
  ['third', '星启第三队'],
]

function WavePreview({ wave }: { wave: EnemySpec[] }) {
  const elite = wave.filter((m) => m.rank === 'elite')
  const enemies = elite.length ? elite : wave
  const groups = new Map<string, { enemy: EnemySpec; count: number }>()
  for (const enemy of enemies) {
    const key = enemy.autoId ?? enemy.enemyId ?? ''
    const entry = groups.get(key)
    if (entry) entry.count++
    else groups.set(key, { enemy, count: 1 })
  }
  return (
    <div>
      {[...groups].map(([key, { enemy, count }]) => (
        <span className="pool-hall-enemy" key={key}>
          <b>
            {enemyCatalog[enemy.enemyId ?? '']?.name ?? '敌方目标'}
            {count > 1 && ' × ' + count}
          </b>
          {enemy.weaknesses.length > 0 && (
            <span role="img" aria-label={'弱点 · ' + enemy.weaknesses.join('、')}>
              {enemy.weaknesses.map((name) => (
                <ElementIcon key={name} name={name} size={16} />
              ))}
            </span>
          )}
        </span>
      ))}
    </div>
  )
}

export function PoolHall({
  input,
  choose,
  close,
}: {
  input: Config
  choose: (cfg: Config) => void
  close: () => void
}) {
  const current = input.encounter?.moc
  const [season, selectSeason] = useState(
    () => seasons.find((s) => s.id === current?.season) ?? seasons[0],
  )
  const [floor, selectFloor] = useState(
    () => season.floors.find((f) => f.floor === current?.floor) ?? season.floors.at(-1)!,
  )
  const [side, selectSide] = useState<MocSide>(current?.side ?? 'upper')
  const slot = side === 'third' && !floor.third ? 'upper' : side
  // 只构造单节点及其预览，不生成战斗策略。单队比较与 stageSetup 采用同一时限。
  const config: Config = {
    ...stageConfig(input, slot, { season: season.id, floor: floor.floor, enabled: true }),
    cycles: 5,
  }
  const stage = activeStage(config)!
  return (
    <Modal title="混沌回忆 · 选择单队关卡" close={close} wide>
      <div className="pool-hall">
        <div className="pool-hall-picks">
          <label>
            赛期
            <select
              aria-label="混沌期数"
              value={season.id}
              onChange={(event) => {
                const next = seasons.find((s) => s.id === event.target.value)!
                const keep = floor !== season.floors.at(-1)
                selectSeason(next)
                selectFloor(
                  (keep && next.floors.find((f) => f.floor === floor.floor)) || next.floors.at(-1)!,
                )
              }}
            >
              {seasons.map((s) => (
                <option key={s.id} value={s.id}>
                  第 {s.number} 期 · {s.name}（{s.version}）
                </option>
              ))}
            </select>
          </label>
          <label>
            层数
            <select
              aria-label="混沌层数"
              value={floor.floor}
              onChange={(e) =>
                selectFloor(season.floors.find((f) => f.floor === Number(e.target.value))!)
              }
            >
              {season.floors.map((f) => (
                <option key={f.floor} value={f.floor}>
                  第 {f.floor} 层
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="seg" role="group" aria-label="混沌分队">
          {sides.map(([key, name]) =>
            key === 'third' && !floor.third ? null : (
              <button
                type="button"
                key={key}
                className={slot === key ? 'active' : ''}
                aria-pressed={slot === key}
                onClick={() => selectSide(key)}
              >
                {name}
              </button>
            ),
          )}
        </div>
        <div className="pool-hall-start">
          <b>单队 5 轮</b>
          <span>初始能量 50%</span>
          <span>战技点 3</span>
        </div>
        <div className="pool-hall-waves" aria-label="各波主要敌人" aria-live="polite">
          {stage.waves.map((wave, i) => (
            <div key={i}>
              <small>第 {i + 1} 波</small>
              <WavePreview wave={wave} />
            </div>
          ))}
        </div>
        <StageInfo key={season.id + '-' + floor.floor + '-' + slot} stage={stage} />
      </div>
      <div className="modalBottom pool-hall-actions">
        <button type="button" className="secondary" onClick={close}>
          取消
        </button>
        <button type="button" className="primary" onClick={() => choose(config)}>
          选用本关
        </button>
      </div>
    </Modal>
  )
}
