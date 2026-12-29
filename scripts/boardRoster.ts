import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  builtInLineups,
  installDiscoveries,
  type Lineup,
  type DefensePlan,
} from '../src/engine/lineups'
import { character, identity } from '../src/engine/model'
import { exRanks } from '../src/engine/exRank'
import { descendingTiers, lifeKey, isRetired, type LifeEntry } from '../src/engine/seasonLife'
import { seasonTargets } from '../src/engine/seasonTargets'
import { benchGrades, buildParty } from '../src/engine/teamBench'
import bundled from '../src/engine/seasonPicks.json'

export type Registry = {
  discoveries: Lineup[]
  defense?: DefensePlan[]
  history: LifeEntry[]
  cursor: number
  reviewCursor: number
  reviewBudget?: Record<string, number>
}
const name = z.string().trim().min(1)
const lifeRecord = z.strictObject({
  period: name,
  result: z.enum(['pass', 'needed', 'miss', 'unknown']),
  node: name.optional(),
  best: z.number().optional(),
})
const rosterSchema = z.strictObject({
  cursor: z.int().nonnegative(),
  reviewCursor: z.int().nonnegative(),
  reviewBudget: z.record(name, z.int().nonnegative()).optional(),
  defense: z
    .array(
      z.strictObject({
        id: name,
        grade: name,
        roles: z.record(name, name),
        afterBudget: z.boolean().optional(),
      }),
    )
    .optional(),
  discoveries: z.array(
    z.strictObject({
      id: name,
      name,
      why: name,
      team: z.tuple([name, name, name, name]),
      style: z.enum(['rush', 'duo']).optional(),
      ex: z.array(name).optional(),
      focus: z.array(name).optional(),
      vs: name.optional(),
    }),
  ),
  history: z.array(
    z.strictObject({
      id: name,
      tier: z
        .int()
        .min(0)
        .max(benchGrades.length - 1),
      mode: z.enum(['moc', 'as', 'pf', 'king']),
      review: z.boolean().optional(),
      history: z.array(lifeRecord),
      preview: lifeRecord.optional(),
      pause: z
        .strictObject({
          last: lifeRecord,
          inheritedFrom: z
            .int()
            .min(0)
            .max(benchGrades.length - 1)
            .optional(),
          comprehensive: z.boolean().optional(),
        })
        .optional(),
    }),
  ),
})

// 校验整个快照后才替换全局的阵容索引或已落盘的名册。往期节点允许来自旧版本。
function validate(raw: unknown): Registry {
  const parsed = rosterSchema.safeParse(raw)
  if (!parsed.success) throw Error('探索名册格式无效 ' + parsed.error.issues[0].path.join('.'))
  const registry = parsed.data
  const ids = new Set(builtInLineups.map((l) => l.id))
  const seen = new Set(builtInLineups.map((l) => [...l.team].sort().join('-')))
  for (const l of registry.discoveries) {
    const sig = [...l.team].sort().join('-')
    if (
      l.id !== 'scout-' + l.team.join('-') ||
      ids.has(l.id) ||
      l.team.some((id) => !character(id)) ||
      new Set(l.team.map(identity)).size !== 4 ||
      seen.has(sig) ||
      l.ex?.some((id) => !l.team.includes(id) || !Object.hasOwn(exRanks, id)) ||
      l.focus?.some((id) => !l.team.includes(id))
    )
      throw Error('探索名册存在重复或无效阵容 ' + l.id)
    seen.add(sig)
    ids.add(l.id)
  }
  for (const d of registry.defense ?? []) {
    if (!ids.has(d.id) || !benchGrades.some((g) => g === d.grade) || !d.roles.$survival)
      throw Error('未知队伍或档位的保命配装 ' + d.id)
    const line = [...builtInLineups, ...registry.discoveries].find((l) => l.id === d.id)
    if (!line || line.style !== 'rush') throw Error('保命阵容名册无效')
    buildParty(
      { ...line, roles: d.roles },
      undefined,
      benchGrades.find((g) => g === d.grade)!,
    )
  }
  const records = new Set<string>()
  for (const entry of registry.history) {
    const key = lifeKey(entry.id, entry.tier, entry.mode)
    if (
      !ids.has(entry.id) ||
      records.has(key) ||
      new Set(entry.history.map((e) => e.period)).size !== entry.history.length
    )
      throw Error('探索名册存在重复或无效赛期记录 ' + key)
    records.add(key)
  }
  return registry
}

export function readRegistry(dir?: string) {
  const path = dir && join(dir, 'roster.json')
  // 同一进程可能连续读取不同缓存。新目录只继承随包阵容，不能沿用上一个目录安装的探索名单。
  const registry = validate(
    path && existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : {
          discoveries: 'discoveries' in bundled ? bundled.discoveries : [],
          ...('defense' in bundled ? { defense: bundled.defense } : {}),
          history: [],
          cursor: 0,
          reviewCursor: 0,
        },
  )
  installDiscoveries(registry.discoveries, registry.defense)
  return registry
}
export function saveRegistry(dir: string, registry: Registry) {
  const file = join(dir, 'roster.json')
  const temp = file + '.' + process.pid + '.tmp'
  writeFileSync(temp, JSON.stringify(validate(registry)) + '\n')
  renameSync(temp, file)
}
export function inactive(entries: LifeEntry[]) {
  const paused = new Set(entries.filter(isRetired).map((e) => lifeKey(e.id, e.tier, e.mode)))
  return (id: string, tier: number) =>
    seasonTargets.filter((t) => paused.has(lifeKey(id, tier, t.mode))).map((t) => t.id)
}
// 每个玩法每期独立轮询。预算随名册迁移，换版本、重启和重复发布都不重置。
export function reviewPeriod(entry: LifeEntry) {
  return seasonTargets
    .filter((t) => t.mode === entry.mode)
    .map((t) => t.id)
    .join('|')
}
// 来源档未恢复时，下档不占复测名额。来源恢复后先补下档实测，再开放对应节点。
export function reviewable(reg: Registry) {
  const off = new Set(reg.history.filter(isRetired).map((e) => lifeKey(e.id, e.tier, e.mode)))
  return reg.history.filter(
    (e) =>
      isRetired(e) &&
      !descendingTiers
        .slice(0, descendingTiers.indexOf(e.tier))
        .some((g) => off.has(lifeKey(e.id, g, e.mode))),
  )
}
export function dueReviews(reg: Registry, limit = 2) {
  return reviewable(reg).filter((entry) => {
    const period = reviewPeriod(entry)
    return (
      (entry.pause?.inheritedFrom !== undefined || entry.pause?.last.period !== period) &&
      (reg.reviewBudget?.[period] ?? 0) < limit &&
      !entry.history.some((record) => record.period === period)
    )
  })
}
