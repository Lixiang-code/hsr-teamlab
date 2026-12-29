import type { Config, EnemySpec } from './model'
import calibration from './neutralCalibration.json'
import { makeTarget, type Profile } from './targetPanel'
import { officialStages } from './stageData'
import type { Stage, Mode } from './stageTypes'
import { mocSeasons } from './moc'
import { bossCatalog } from './bossCatalog'
import { windowAV } from './math'

export const modeNames: Record<Mode, string> = {
  moc: '混沌回忆',
  pf: '虚构叙事',
  as: '末日幻影',
  king: '异相仲裁 · 王棋',
}
export const modes: Mode[] = ['moc', 'pf', 'as', 'king']
export const challengeCycles = (limit: number) => Math.max(1, Math.ceil((limit - 50) / 100))
export const mocBenchmarks: Stage[] = mocSeasons
  .filter((s) => s.version.startsWith('4.') || ['1009', '1010'].includes(s.id))
  .flatMap((s) => {
    const f = s.floors.at(-1)!
    return (['upper', 'lower', 'third'] as const).flatMap((side, i) => {
      const waves = f[side]
      if (!waves) return []
      return [
        {
          id: 'hall-' + s.id + '-' + side,
          mode: 'moc' as const,
          level: f.level,
          limit: 550,
          waves,
          season: s.id,
          side,
          floor: f.floor,
          name: s.name + ' · ' + f.floor + ' 层' + ['上半', '下半', '第三队'][i],
          source: 'https://www.hsrarchive.cc/endgame/moc/' + s.id + '/',
          note: s.summary,
          caveat: '按单队 5 轮比较，保留本期紊流与换波规则。原挑战总轮数和组队计分请用混沌回忆页。',
        },
      ]
    })
  })
export const stageList = [...officialStages, ...mocBenchmarks]
export function healthBars(x: EnemySpec) {
  const b = bossCatalog[x.enemyId ?? '']
  return Array.from(
    { length: x.phases ?? x.phaseHP?.length ?? b?.phases ?? 1 },
    (_, i) => x.phaseHP?.[i] ?? Math.round(x.hp * (b?.phaseHP[i] ?? 1)),
  )
}
// 参考节点和参数作为同一批数据发布。新增实关后，先离线校准，不能在页面载入时重算或混用两期。
export function neutralSources(mode: Mode, hard = false) {
  const key = mode === 'king' && hard ? 'plight' : mode
  return calibration[key].sources.map((id) => {
    const stage = stageList.find((s) => s.id === id)
    if (!stage || stage.mode !== mode) throw Error('校准节点不存在 ' + id)
    return stage
  })
}
function calibratedStage(key: Profile) {
  const sources = neutralSources(key === 'plight' ? 'king' : key, key === 'plight')
  return makeTarget(key, calibration[key], sources[0].source)
}
export const neutralStages = modes.map(calibratedStage)
export const allStages = [...stageList, ...neutralStages, calibratedStage('plight')]
// 各类型共享面板。只在末波没有后备时锁住最后一名存活敌人。
export const ratingStages: Stage[] = neutralStages.map((source) => ({
  id: 'rating-' + source.mode,
  mode: source.mode,
  level: source.level,
  limit: 300,
  neutral: true,
  calibrated: true,
  ratingTarget: true,
  name: '评分靶 · ' + modeNames[source.mode],
  source: source.source,
  waves: source.waves,
  reserves: source.reserves,
  note: source.note + ' 末波后备清空后，最后存活的敌人最低保留 1 点生命。',
  caveat:
    '此前正常击杀与补位。锁血的敌人仍承受全额伤害，可击破，百分比效果按有限面板计算。只比前 300 AV 输出。',
}))
// 速通沿用该玩法完整时限。前 300 行动值用作快速通关标记，清场后不再承受攻击。
export const sprintStages: Stage[] = neutralStages.map((source) => ({
  ...source,
  id: 'sprint-' + source.mode,
  sprintTarget: true,
  name: '速通靶 · ' + modeNames[source.mode],
  note: source.note + ' 末敌可击杀，清场立即结束。',
  caveat: `按 ${source.limit} 行动值时限比较最快通关，另计前 300 行动值内的通关场次。未通关时比较全场推进。无正式赛期增益和星级奖励。`,
}))
// 计入后续波次、未出场的后备及各阶段血条，不能用当前在场敌人的血量作分母。
const sprintTotals = new Map(
  sprintStages.map((s) => [
    s.id,
    [...s.waves, ...(s.reserves ?? [])]
      .flat()
      .flatMap(healthBars)
      .reduce((a, b) => a + b, 0),
  ]),
)
export function sprintHealth(id: string): number {
  const total = sprintTotals.get(id)
  if (!total) throw Error('未知速通靶 ' + id)
  return total
}
const registry = new Map([...allStages, ...ratingStages, ...sprintStages].map((s) => [s.id, s]))
export const getStage = (id?: string) => (id ? registry.get(id) : undefined)
export const battleLimit = (c: Config) => getStage(c.encounter?.challenge)?.limit ?? windowAV(c.cycles)
export const stageTag = (c: Config) =>
  c.encounter?.challenge ? battleLimit(c) + ' 行动值' : c.cycles + ' 轮'
// 校验按数据结构而非属性顺序比较，防止自选敌方配置误挂正式关卡规则。
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>
  return (
    Object.keys(x).every((k) => same(x[k], y[k])) &&
    Object.keys(y).every((k) => x[k] !== undefined || y[k] === undefined)
  )
}
export function matchesStage(s: Stage, level: number, cycles: number, waves?: EnemySpec[][]) {
  return (
    (!s.season || s.mode !== 'moc') &&
    s.level === level &&
    cycles === challengeCycles(s.limit) &&
    same(s.waves, waves)
  )
}

// 只迁移与上一版逐项匹配的已保存通用配置。用户手填敌人与正式关卡不适用。
export function legacyNeutralWaves(stage: Stage, waves?: EnemySpec[][]) {
  if (!stage.neutral || stage.sprintTarget || !waves || waves[0]?.[0]?.enemyId) return false
  return same(
    waves,
    stage.waves.map((row) => row.map(({ enemyId, ...rest }) => rest)),
  )
}
