import type { EnemySpec } from './model'
import type { Mode, Stage } from './stageTypes'
import { challengeCycles, legacyNeutralWaves, matchesStage } from './stages'
import snapshot from './legacyNeutral.json'

// 0.28.0 的三类靶共用开场面板。后备始终按关卡取，未写入玩家方案。
const oldPanels = snapshot as Record<Mode, Pick<Stage, 'level' | 'limit' | 'waves'>>

export function matchesOldTarget(
  stage: Stage,
  level: number,
  cycles: number,
  waves?: EnemySpec[][],
): boolean {
  if (!stage.neutral || !waves) return false
  // 更早版本的通用靶与评分靶未写入 enemyId。仍要求等级、时限和其余字段完全匹配。
  if (
    stage.level === level &&
    challengeCycles(stage.limit) === cycles &&
    legacyNeutralWaves(stage, waves)
  )
    return true

  const { id, mode } = stage
  // 0.30 同面板的旧速通存档只设了 300 行动值。仅自动迁移完整匹配的预设。
  if (stage.sprintTarget && matchesStage({ ...stage, limit: 300 }, level, cycles, waves)) return true
  const previous = oldPanels[mode]
  if (!previous || level !== previous.level) return false
  const average = id === 'avg-' + mode
  if (!average && id !== 'rating-' + mode && id !== 'sprint-' + mode) return false
  const limit = average ? previous.limit : 300
  if (challengeCycles(limit) !== cycles || waves[0]?.[0]?.hp !== previous.waves[0][0].hp) return false
  const oldStage = { ...stage, ...previous, limit }
  return matchesStage(oldStage, level, cycles, waves) || legacyNeutralWaves(oldStage, waves)
}
