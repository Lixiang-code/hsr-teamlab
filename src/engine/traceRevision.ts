import { getStage } from './stages'
import type { Config } from './model'

// 供个人 BOX 和中断的搜索识别旧规则。正式榜由 boardRuleScope 跟踪源文件。
export function revisedTraceRules(
  ids: readonly string[],
  stage?: string,
  cones: readonly string[] = [],
  encounter?: Config['encounter'],
) {
  if (ids.some((id) => ['1004', '1401', '1510', '8007'].includes(id)) || cones.includes('21015'))
    return true
  const waves = encounter?.waves ?? (encounter?.enemies ? [encounter.enemies] : getStage(stage)?.waves)
  return (
    stage === 'hall-1037-lower' ||
    !!waves?.some((wave) =>
      wave.some((enemy) => ['4012010', '4013010', '5023020', '5014010'].includes(enemy.enemyId ?? '')),
    )
  )
}
