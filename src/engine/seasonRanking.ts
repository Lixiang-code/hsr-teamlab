import {
  topWarehouseSchema,
  extraWarehouseSchema,
  type WarehouseChoice,
  type WarehouseResult,
} from './warehouse'
import { tacticSchema, type Tactic } from './tactic'
import { appendFindings, getDiscoveries } from './discoveries'
import { seasonStamp } from './benchWinners'
import { lineupById } from './lineups'
import { version } from './model'
import { assertPublishedOrder, type Outfit } from './benchKits'
import { benchGrades } from './teamBench'
import { comparePriority } from './rush'
import type { SeasonTarget } from './seasonTargets'
import { getRevision, getBoardStatus, type BoardManifest } from './liveBoard'
import { boardData } from './boardDelivery'
import { getStage } from './stages'

export type StageRecord = {
  bestAV: number | null
  bestTurn: number | null
  score: number | null
  damage300: number
  sample: number
}
// 数组下标为从零开始的样本号。按行保留积分、耗轮、通关 AV、是否无减员。
export type SeasonTrial = [number | null, number | null, number | null, 0 | 1]
export type SeasonRow = StageRecord & {
  warehouse?: WarehouseChoice
  warehouseExtras?: WarehouseResult[]
  tactic?: Tactic
  beforeTactic?: StageRecord
  variant?: 'base' | 'gold'
  paired?: SeasonRow
  trials?: SeasonTrial[]
  id: string
  roles: Outfit
  choice?: string
  clear: number
  zero: number
  flawless: number
  candidates: number
  samples?: number
  tested?: number
  pending?: boolean
  budgetPending?: boolean
  optimistic?: SeasonRow
  optimisticSample?: number
  optimisticBelow?: boolean
  alternatives?: SeasonRow[]
  screened?: number
}
export type SeasonSnapshot = {
  replay?: { engine: string; done: number; total: number; complete: boolean }
  stamp?: string
  id: string
  version: string
  samples: number
  rows: SeasonRow[][]
  runs: number
}
function priority(target: SeasonTarget, r: StageRecord) {
  const cleared = r.bestAV !== null
  const points =
    target.mode === 'pf' || target.mode === 'as' || (target.mode === 'king' && target.maxScore === 3)
  return [
    points ? (r.score ?? 0) : 0,
    Number(cleared),
    target.mode === 'moc' && cleared ? -(r.bestTurn ?? Infinity) : 0,
    cleared ? -r.bestAV! : 0,
    cleared ? 0 : r.damage300,
  ]
}
// 只用最佳那一场的成绩。通关率不参与比较，混沌按实耗轮，骑士与王棋同星按实际通关时刻。
export function seasonOrder(target: SeasonTarget, a: StageRecord, b: StageRecord) {
  return comparePriority(priority(target, a), priority(target, b))
}

// 每节点只缓存最新请求。旧请求失败时不能误删刚开始下载的新一批。
const pending = new Map<
  string,
  {
    stamp: string
    revision: string
    request: Promise<SeasonSnapshot>
    ready?: SeasonSnapshot
  }
>()
function viewFile(id: string, tier: number) {
  return 'views/node-' + tier + '-' + id + '.json'
}
export async function preloadNode(info: BoardManifest, id: string, tier: number, cacheOnly: boolean) {
  const name = viewFile(id, tier)
  if (info.transfer?.files[name]) await boardData(name, info.revision, { manifest: info, cacheOnly })
}
function viewKey(target: SeasonTarget, revision: string, tier?: number) {
  if (
    tier === undefined ||
    revision !== getRevision() ||
    !getBoardStatus()?.transfer?.files[viewFile(target.id, tier)]
  )
    return target.id
  const all = pending.get(target.id)
  return all && all.revision === revision && all.stamp === seasonStamp(target.id)
    ? target.id
    : viewFile(target.id, tier)
}
export function cachedSeason(target: SeasonTarget, revision = getRevision(), tier?: number) {
  const entry = pending.get(viewKey(target, revision, tier))
  if (entry?.revision === revision && entry.stamp === seasonStamp(target.id)) return entry.ready
}
export function loadSeason(
  target: SeasonTarget,
  revision = getRevision(),
  tier?: number,
): Promise<SeasonSnapshot> {
  const stamp = seasonStamp(target.id)
  if (!stamp) return Promise.reject(Error('本节点等待首批成绩'))
  const key = viewKey(target, revision, tier)
  const old = pending.get(key)
  if (old?.stamp === stamp && old.revision === revision) return old.request
  const feed = getDiscoveries()
  const roster = new Map(lineupById)
  const source =
    key === target.id
      ? boardData<SeasonSnapshot>('season/' + target.id + '.json', revision)
      : boardData<Omit<SeasonSnapshot, 'rows'> & { tier: number; rows: SeasonRow[] }>(
          key,
          revision,
        ).then((part) => {
          if (part.tier !== tier || !Array.isArray(part.rows)) throw Error('攻略档位不匹配')
          return { ...part, rows: benchGrades.map((_, i) => (i === tier ? part.rows : [])) }
        })
  const request: Promise<SeasonSnapshot> = source
    .then((raw) => {
      const d = appendFindings(raw, feed)
      const stage = getStage(target.id)
      if (
        !stage ||
        d.stamp !== stamp ||
        d.id !== target.id ||
        d.version !== version ||
        !Number.isInteger(d.samples) ||
        d.samples < 1 ||
        !Array.isArray(d.rows) ||
        d.rows.length !== benchGrades.length ||
        d.rows.some((rows, tier) => {
          if (!Array.isArray(rows)) return true
          const seen = new Set<string>()
          function invalid(v: SeasonRow) {
            if (!v || !v.roles || typeof v.roles !== 'object') return true
            if (
              v.warehouse !== undefined &&
              (benchGrades[tier] !== '极高' || !topWarehouseSchema.safeParse(v.warehouse).success)
            )
              return true
            if (
              v.warehouseExtras !== undefined &&
              (benchGrades[tier] === '极高' ||
                !extraWarehouseSchema.safeParse(v.warehouseExtras).success ||
                (benchGrades[tier] === '低' && v.warehouseExtras.some((r) => r.choice.aha === 1)))
            )
              return true
            if (v.tactic !== undefined) {
              const plan = tacticSchema.safeParse(v.tactic)
              if (
                !plan.success ||
                plan.data.stage !== target.id ||
                plan.data.choice !== v.choice ||
                plan.data.team.some((id, i) => id !== roster.get(v.id)?.team[i])
              )
                return true
            }
            if (v.roles.$order !== undefined) {
              const line = roster.get(v.id)
              if (!line) return true
              assertPublishedOrder(line, benchGrades[tier], v.roles)
            }
            const n = v.samples ?? d.samples
            const tested = v.tested ?? v.candidates
            return (
              !Number.isInteger(n) ||
              n < 1 ||
              !Number.isInteger(v.sample) ||
              v.sample < 0 ||
              v.sample >= n ||
              !Number.isInteger(v.candidates) ||
              !Number.isInteger(tested) ||
              tested < 1 ||
              tested > v.candidates ||
              (v.trials !== undefined &&
                (!Array.isArray(v.trials) ||
                  v.trials.length !== n ||
                  v.trials.some(
                    (t) =>
                      !Array.isArray(t) ||
                      t.length !== 4 ||
                      !t.slice(0, 3).every((x) => x === null || (Number.isFinite(x) && x >= 0)) ||
                      (t[3] !== 0 && t[3] !== 1) ||
                      (target.mode === 'moc' ? t[2] !== null && t[1] === null : t[0] === null),
                  ) ||
                  v.trials.filter((t) => t[2] !== null).length !== v.clear)) ||
              v.clear < 0 ||
              v.clear > n ||
              v.zero < 0 ||
              v.zero > v.clear ||
              v.flawless < 0 ||
              v.flawless > v.clear ||
              (v.choice !== undefined && !stage?.choices?.some((c) => c.key === v.choice))
            )
          }
          return rows.some((row) => {
            if (!row || !roster.has(row.id) || seen.has(row.id) || invalid(row)) return true
            if (
              row.paired &&
              (row.paired.id !== row.id ||
                row.paired.paired ||
                invalid(row.paired) ||
                row.paired.alternatives?.some(
                  (v) => !v || v.id !== row.id || !!v.alternatives || invalid(v),
                ))
            )
              return true
            seen.add(row.id)
            return (
              row.alternatives !== undefined &&
              (!Array.isArray(row.alternatives) ||
                row.alternatives.some((v) => !v || v.id !== row.id || !!v.alternatives || invalid(v)))
            )
          })
        })
      )
        throw Error('本期成绩与当前快照不匹配')
      const entry = pending.get(key)
      if (entry?.request === request) entry.ready = d
      return d
    })
    .catch((e) => {
      if (pending.get(key)?.request === request) pending.delete(key)
      throw e
    })
  pending.set(key, { stamp, revision, request })
  return request
}
