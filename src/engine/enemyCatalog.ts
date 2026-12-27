export { enemy4Ids, fourthIds } from './enemy4'
// 公开图鉴的普通难度组 1，精英倍率组 1。来源与适用范围见 docs/enemies.md。
import data from './enemyNumbers.json'
import { enemyCoverage } from './enemyCoverage'
import { bossCatalog, bossIds, bossAddIds } from './bossCatalog'
export { enemy3Ids, thirdIds } from './enemy3'
export { enemy2Ids, secondIds } from './enemy2'
import type { EnemySpec } from './model'
export type EnemyProfile = {
  id: string
  name: string
  area: string
  rank: 'elite' | 'normal'
  release: string
  weaknesses: EnemySpec['weaknesses']
  elemental: Record<string, number>
  baseHP: number
  baseATK: number
  baseSpeed: number
  toughness: number
  effectRes: number
  skills: string[]
  statusRes?: Record<string, number>
  note: string
}
export const enemyIds: string[] = Object.keys(data.roster)
export const enemyCatalog: Record<string, EnemyProfile> = Object.fromEntries(
  enemyIds.map((id) => {
    const key = id as keyof typeof data.roster
    return [id, { ...data.roster[key], note: enemyCoverage[key] }]
  }),
) as Record<string, EnemyProfile>
Object.assign(enemyCatalog, bossCatalog)
export const legacyEnemyIds = [
  ...enemyIds,
  ...Object.keys(bossCatalog).filter((id) => bossIds.includes(id) || bossAddIds.includes(id)),
]
export const allEnemyIds = [...enemyIds, ...Object.keys(bossCatalog)]
export function enemyAccuracy(id: string, level: number): number {
  if (!Object.hasOwn(enemyCatalog, id)) return 0
  return Math.max(0, Math.min(100, level) - 50) * 0.8
}
export function enemyStatusRes(id: string, kind: string): number {
  if (!Object.hasOwn(enemyCatalog, id)) return 0
  const alias: Record<string, string> = {
    控制: 'control',
    冻结: 'freeze',
    禁锢: 'imprison',
    纠缠: 'entangle',
    风化: 'wind',
    触电: 'shock',
    灼烧: 'burn',
    裂伤: 'bleed',
  }
  const rates = enemyCatalog[id].statusRes
  const key = alias[kind] ?? kind
  return rates && Object.hasOwn(rates, key) ? rates[key] : 0
}
export function enemyPreset(id: string, level: number): EnemySpec {
  if (!Object.hasOwn(enemyCatalog, id)) throw new RangeError('没有对应的敌方模板 ' + id)
  if (!Number.isInteger(level) || level < 1 || level > 100)
    throw new RangeError('敌方模板支持 1 至 100 级')
  const p = enemyCatalog[id],
    [hp, atk, spd] = data.levels[level - 1]
  return {
    enemyId: id,
    hp: Math.round(p.baseHP * hp),
    toughness: p.toughness,
    spd: bossCatalog[id]?.idle ? 1 : Number((p.baseSpeed * spd).toFixed(6)),
    rawDamage: Number((p.baseATK * atk).toFixed(6)),
    rank: p.rank,
    weaknesses: [...p.weaknesses],
    effectRes: Math.min(
      100,
      Number((p.effectRes + Math.min(10, Math.max(0, level - 50) * 0.4)).toFixed(4)),
    ),
  }
}
