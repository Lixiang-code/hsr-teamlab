// 定位统计只补充展示数据，不参与选装、排序或正式进度。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Lineup } from '../src/engine/lineups'
import { validRoleSample, type RoleSample } from '../src/engine/roleMeter'
import { outfitStars } from '../src/engine/teamBudget'
import type { Outfit } from '../src/engine/benchKits'
import {
  benchGrades,
  benchModes,
  benchSamples,
  sprintModes,
  type RoleStat,
  type TierMark,
} from '../src/engine/teamBench'
import { outlookKey } from './board-outlook'
import { rollSchema, type Log } from './boardRound'

export const roleFile = 'role-samples.json'
export const roleSchema = 'roles-1/' + rollSchema
export type { RoleSample }
const stages = [...benchModes, ...sprintModes]

// 正式贡献按样本号保存在同一数组中。乐观单场以原始编号区分，只有第 0 场能复用旧键。
export function roleKey(
  line: Lineup,
  g: number,
  stage: string,
  roles: Outfit,
  optimistic: boolean,
  sample = 0,
) {
  return (
    (optimistic ? 'o:' : 'n:') +
    outlookKey({ line, g, stage, roles, sample: optimistic ? sample : 0 }, true)
  )
}

// 只取各靶冠军和两种投入方案的贡献元组。不能持有整份队伍日志，实关和预筛也不在此发布。
export type WinningRoles = Map<number, RoleSample[]>
const slot = (k: number, j: number) => k * stages.length + j
export function collectRoles(
  log: Log,
  picks: number[],
  variants?: Record<'base' | 'gold', { picks: number[] }>,
  extended?: (k: number, column: number, sample: number) => import('./boardRound').Shot | undefined,
) {
  const result: WinningRoles = new Map()
  function collect(keys: number[]) {
    for (let j = 0; j < stages.length; j++) {
      const k = keys[j]
      const rows = log.core[k]
      if (!rows?.length || log.ready[k]) continue
      const id = slot(k, j)
      if (result.has(id)) continue
      let samples: RoleSample[] | undefined
      for (const row of rows) {
        const r = extended?.(k, j, row?.[j]?.sample) ?? row?.[j]
        if (
          !r ||
          !validRoleSample(r.role) ||
          r.role[8] !== Math.round(r.damage300) ||
          r.role[9] !== r.bestAV ||
          !Number.isInteger(r.sample) ||
          r.sample < 0 ||
          r.sample >= benchSamples
        )
          continue
        samples ??= []
        samples[r.sample] = r.role
      }
      if (samples) result.set(id, samples)
    }
  }
  collect(picks)
  if (variants) {
    collect(variants.base.picks)
    collect(variants.gold.picks)
  }
  return result.size ? result : undefined
}

// 原数组下标为样本号。缺号不前移，超过当次发布进度的样本不能提前使用。
function summarize(
  rows: unknown,
  count: number,
  bestAV?: number | null,
  bestSample?: number,
): RoleStat | null {
  if (!Array.isArray(rows)) return null
  const available = rows.slice(0, Math.min(count, benchSamples))
  const samples = available.filter(validRoleSample)
  if (!samples.length) return null
  // 可能有多个同样耗时的样本。编号已知时只认该场，缺号只能给出部分均值。
  const candidate = bestSample == null ? samples.find((r) => r[9] === bestAV) : available[bestSample]
  const best =
    bestAV != null && validRoleSample(candidate) && candidate[9] === bestAV ? candidate : undefined
  const pool = best ? [best] : samples
  const mean = (i: number) => pool.reduce((sum, r) => sum + r[i]!, 0) / pool.length
  return {
    damage: [0, 1, 2, 3].map(mean),
    protect: [4, 5, 6, 7].map(mean),
    samples: pool.length,
    total: mean(8),
    ...(best ? { best: true } : {}),
  }
}

function load(dir: string): Record<string, unknown> | undefined {
  const file = join(dir, roleFile)
  if (!existsSync(file)) return
  try {
    const { schema, records } = JSON.parse(readFileSync(file, 'utf8'))
    if (
      schema === roleSchema &&
      records &&
      typeof records === 'object' &&
      !Array.isArray(records) &&
      Object.keys(records).length
    )
      return records
  } catch (error) {
    console.warn('忽略无法读取的定位采样', (error as Error).message)
  }
}

export function readRoleFeed(dir: string) {
  const records = load(dir)
  return function attach(
    line: Lineup,
    g: number,
    mark: TierMark,
    options: Outfit[],
    picks: number[],
    measured?: WinningRoles,
    projected?: (RoleSample | undefined)[],
  ) {
    // 原配或分金必有一方与本靶总冠军相同。仅在当前队伍、档位内共享首次查找。
    const memo = new Map<string, unknown>()
    const kits = new Map<number, string[]>()
    function fill(target: TierMark, keys: number[], optimistic = false) {
      delete target.roles
      if (mark.tested === 0 || target.tested === 0) return
      if (!records && !(optimistic ? projected : measured)) return
      const stats = stages.map((stage, j) => {
        const k = keys[j]
        const mode = target.modes[j % benchModes.length]
        if (!mode || !options[k]) return null
        const sprint = j >= benchModes.length ? mode.sprint : undefined
        const count = optimistic ? 1 : ((sprint ?? mode).samples ?? benchSamples)
        const id = slot(k, j)
        // 新旧样本可能出现在同一条增量日志里。按原样本号补缺，正式与乐观严格分开。
        const direct = optimistic ? [projected?.[j]] : measured?.get(id)
        let rows = direct
        if (records) {
          for (let i = 0; i < count; i++) {
            if (direct?.[i]) continue
            const token = (optimistic ? 'o' : 'n') + id
            if (!memo.has(token))
              memo.set(token, records[roleKey(line, g, stage, options[k], optimistic, sprint?.sample)])
            const fallback = memo.get(token)
            if (Array.isArray(fallback)) {
              rows = Array.from({ length: count }, (_, sample) => direct?.[sample] ?? fallback[sample])
            }
            break
          }
        }
        const stat = summarize(rows, count, sprint?.bestAV, optimistic ? 0 : sprint?.sample)
        // 同一套装配即便编号未变，也可能是待更新的旧成绩。抽样均伤不能越过实测
        // 极值，齐样后须还原榜上均伤。缓存按场取整，保留半点取整误差。
        if (!stat) return null
        if (!sprint) {
          const min = stat.samples === count ? mode.front : mode.low
          const max = stat.samples === count ? mode.front : mode.high
          if (stat.total < min - 0.50001 || stat.total > max + 0.50001) return null
        }
        let kit = kits.get(k)
        if (!kit) {
          const roles = options[k]
          kit = line.team.map(
            (id) => outfitStars(id, benchGrades[g], roles) + '/' + (roles[id] ?? 'main'),
          )
          kits.set(k, kit)
        }
        stat.kit = kit
        return stat
      })
      if (stats.some(Boolean)) target.roles = stats
    }
    fill(mark, picks)
    if (mark.variants) {
      for (const v of Object.values(mark.variants)) fill(v.mark, v.picks)
    }
    if (mark.optimistic) fill(mark.optimistic, picks, true)
  }
}
