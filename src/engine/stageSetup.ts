import type { MocSide, MocSeasonId } from './moc'
import { defaultEncounter, configSchema, type Config } from './model'
import { stageConfig } from './hall'
import { challengeCycles, getStage } from './stages'
import { pointLimit } from './capacity'

export function stageSetup(c: Config, id: string, choice?: string): Config {
  const stage = getStage(id)
  if (!stage) throw Error('关卡不存在 ' + id)
  const keep = c.encounter
  const base: Config = {
    ...c,
    encounter: {
      ...defaultEncounter(),
      initiator: keep?.initiator,
      techniques: keep?.techniques,
      priority: keep?.priority,
      rules: keep?.rules,
    },
    enemyLevel: stage.level,
    enemySpd: 100,
    resistance: 0,
    enemyRes: 0,
    shred: 0,
    vulnerability: 0,
    broken: false,
  }
  delete base.warehouse
  if (stage.mode === 'moc' && stage.season) {
    const s = stageConfig(base, stage.side as MocSide, {
      season: stage.season as MocSeasonId,
      floor: stage.floor!,
      enabled: true,
    })
    return configSchema.parse({ ...s, cycles: 5 })
  }
  return configSchema.parse({
    ...base,
    cycles: challengeCycles(stage.limit),
    sp: Math.min(c.sp, pointLimit(c.team)),
    encounter: {
      ...base.encounter!,
      waves: stage.waves,
      waveRule: 'continuous',
      challenge: stage.id,
      ...(choice ? { challengeChoice: choice } : {}),
    },
  })
}
