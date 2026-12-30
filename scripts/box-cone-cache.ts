// 只缓存公开评分靶上每个实装的 24 个全队伤害值。分母、筛选与名次每次从样本重建。
import { createHash } from 'node:crypto'
import { autoVersion } from '../src/engine/auto'
import { coneScoreKey } from '../src/engine/boxConeScores'
import { equipmentEffects } from '../src/engine/equipment'
import { catalog, chars, cones, resolve, version, type Member } from '../src/engine/model'
import { rolePlans } from '../src/engine/relicPlans'
import { getStage, ratingStages } from '../src/engine/stages'
import {
  baseOnlyCone,
  conePool,
  describe,
  drakePanel,
  panelKey,
  probe,
  referenceTeam,
  type Batch,
  type Probe,
} from './box-cone-trials'

// 不用产品版本或整张图鉴作为缓存键。仅在战斗逻辑变更且输入和面板无法体现时维护这些修订号。
const battleRevision = 1
const effectRevisions: Record<string, number> = {}
export const samples = 24
export type Location = { id: string; role: string; stage: string }
export type PatchJob = Location & { only: string[]; stamp: string }
export type RawGroup = Record<string, [stamp: string, damage: number[]]>
export type RowCache = Record<string, RawGroup>
export type Patch = PatchJob & { data: RawGroup }
export type Group = ReturnType<typeof scoringGroup>
const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32)

export function* locations() {
  const missing = catalog.cones.filter((c) => c.rarity >= 4 && !cones.some((o) => o.id === c.id))
  if (missing.length) throw Error('图鉴光锥未进入引擎的版本范围 ' + missing.map((c) => c.id).join('、'))
  for (const c of cones)
    if (c.rarity >= 4 && !chars.some((m) => m.path === c.path))
      throw Error('尚无同命途评分角色 ' + c.id)
  for (const { id } of chars)
    for (const { key: role } of rolePlans[id])
      for (const { id: stage } of ratingStages) yield { id, role, stage }
}

function equipment(m: Member) {
  const u = resolve(m)
  return [m, u, effectRevisions[u.passive] ?? 0]
}

export function scoringGroup(loc: Location, pool = conePool(loc.id)) {
  const { id, role, stage } = loc
  const ref = referenceTeam(id, stage, role)
  const { focus, lineup, config } = ref
  const { team, ...settings } = config
  const subject = team[focus]
  if ((subject.relicRole ?? 'main') !== role) throw Error('定位不存在 ' + role)
  const key = coneScoreKey(id, role, stage)
  const common = digest([
    battleRevision,
    autoVersion,
    samples,
    key,
    focus,
    settings,
    getStage(stage),
    team.map((m, i) => equipment(i === focus ? { ...m, cone: '', rank: 1 } : m)),
  ])
  const stamps = new Map<string, string>()
  for (const t of pool) {
    if (!baseOnlyCone(id, t.cone) && !equipmentEffects(t.cone, t.rank, 0).length)
      throw Error('请先实现同命途光锥的效果 ' + t.cone)
    const k = panelKey(id, t)
    if (stamps.has(k)) continue
    const candidate = { ...subject, cone: t.cone, rank: t.rank }
    // 异命途无被动，只有三围参与模拟。同三围不同 ID 共用伤害序列。
    stamps.set(k, digest([common, k, baseOnlyCone(id, t.cone) ? null : equipment(candidate)]))
  }
  return {
    loc,
    key,
    pool,
    ref,
    stamps,
    summary: { version, stage, lineup, focus, team: team.map(describe), seed: config.seed },
  }
}

export function validSeries(damage: unknown): damage is number[] {
  return (
    Array.isArray(damage) &&
    damage.length === samples &&
    damage.every((x) => Number.isFinite(x) && x >= 0)
  )
}
export function currentRows(group: Group, ...sources: (RawGroup | undefined)[]) {
  const data: RawGroup = {}
  for (const [k, stamp] of group.stamps) {
    for (const source of sources) {
      const row = source?.[k]
      if (row?.[0] === stamp && validSeries(row[1])) {
        data[k] = row
        break
      }
    }
  }
  return data
}

function ticket(group: Group, only: string[]) {
  if (!only.length || new Set(only).size !== only.length || only.some((k) => !group.stamps.has(k)))
    throw Error('任务包含空的、重复的或未知的候选')
  return digest([group.key, only.map((k) => [k, group.stamps.get(k)])])
}
export function missingJob(group: Group, data: RawGroup): PatchJob | undefined {
  const only = [...group.stamps]
    .filter(([k, stamp]) => data[k]?.[0] !== stamp || !validSeries(data[k]?.[1]))
    .map(([k]) => k)
  if (only.length) return { ...group.loc, only, stamp: ticket(group, only) }
}
export function computePatch(job: PatchJob): Patch {
  const { id, stage, role, only, stamp } = job
  const group = scoringGroup({ id, role, stage })
  if (ticket(group, only) !== stamp) throw Error('任务与当前评分规则不匹配 ' + group.key)
  const run = probe({ ...group.ref, n: samples / 2, only: new Set(only) })
  if (run.blocked.length) throw Error('参考队装备冲突 ' + group.key)
  const data: RawGroup = {}
  for (const t of run.tests) {
    const k = panelKey(id, t)
    data[k] = [group.stamps.get(k)!, t.rows.map((r) => r.damage)]
  }
  const patch = { ...job, data }
  verifyPatch(group, patch)
  return patch
}
export function verifyPatch(group: Group, patch: Patch) {
  if (
    group.key !== coneScoreKey(patch.id, patch.role, patch.stage) ||
    ticket(group, patch.only) !== patch.stamp ||
    Object.keys(patch.data).length !== patch.only.length ||
    patch.only.some(
      (k) => patch.data[k]?.[0] !== group.stamps.get(k) || !validSeries(patch.data[k]?.[1]),
    )
  )
    throw Error('补跑结果过期或样本不完整 ' + group.key)
}

// 只为评分靶重建排序输入。实际击杀、用时和生存率均不可从这份缓存推断。
export function scoreBatch(group: Group, data: RawGroup): Batch {
  if (missingJob(group, data)) throw Error('评分组未完成 ' + group.key)
  const {
    focus,
    config: { team },
  } = group.ref
  return {
    ...group.summary,
    rule: 'damage',
    start: 0,
    n: samples / 2,
    blocked: [],
    tests: group.pool.map((t: Probe) => {
      const k = panelKey(group.loc.id, t)
      const member = { ...team[focus], cone: t.cone, rank: t.rank }
      return {
        ...t,
        ...drakePanel(member),
        rows: data[k][1].map((damage) => ({ damage, score: null, clear: null })),
      }
    }),
  }
}
