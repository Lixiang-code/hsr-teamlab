import { seasonStamp } from './benchWinners'
import { lineups } from './lineups'
import { version } from './model'
import type { Outfit } from './benchKits'
import { benchGrades } from './teamBench'
import { comparePriority } from './rush'
import type { SeasonTarget } from './seasonTargets'
import { boardUrl, getRevision } from './liveBoard'
import { getStage } from './stages'

export type StageRecord = {
  bestAV: number | null
  bestTurn: number | null
  score: number | null
  damage300: number
  sample: number
}
export type SeasonRow = StageRecord & {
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
}
export type SeasonSnapshot = {
  stamp?: string
  id: string
  version: string
  samples: number
  rows: SeasonRow[][]
  runs: number
}
function priority(target: SeasonTarget, r: StageRecord) {
  const cleared = r.bestAV !== null
  const points = target.mode === 'pf' || target.mode === 'as'
  return [
    points ? (r.score ?? 0) : 0,
    Number(cleared),
    target.mode === 'moc' && cleared ? -(r.bestTurn ?? Infinity) : 0,
    cleared ? -r.bestAV! : 0,
    cleared ? 0 : r.damage300,
  ]
}
// 只用最佳那一场的成绩。通关率不参与比较，混沌按实耗轮，王棋按实际通关时刻。
export function seasonOrder(target: SeasonTarget, a: StageRecord, b: StageRecord) {
  return comparePriority(priority(target, a), priority(target, b))
}

const known = new Set(lineups.map((l) => l.id))
// 每节点只缓存最新请求。旧请求失败时不能误删刚开始下载的新一批。
const pending = new Map<string, { stamp: string; revision: string; request: Promise<SeasonSnapshot> }>()
export function loadSeason(target: SeasonTarget, revision = getRevision()): Promise<SeasonSnapshot> {
  const stamp = seasonStamp(target.id)
  if (!stamp) return Promise.reject(Error('本节点等待首批成绩'))
  const old = pending.get(target.id)
  if (old?.stamp === stamp && old.revision === revision) return old.request
  const request: Promise<SeasonSnapshot> = fetch(boardUrl('/season/' + target.id + '.json', revision))
    .then(async (r) => {
      if (!r.ok) throw Error('赛期数据未载入')
      const d: SeasonSnapshot = await r.json()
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
        d.rows.some((rows) => {
          if (!Array.isArray(rows)) return true
          const seen = new Set<string>()
          return rows.some((v) => {
            if (!known.has(v.id) || seen.has(v.id) || !v.roles) return true
            seen.add(v.id)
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
              v.clear < 0 ||
              v.clear > n ||
              v.zero < 0 ||
              v.zero > v.clear ||
              v.flawless < 0 ||
              v.flawless > v.clear ||
              (v.choice !== undefined && !stage.choices?.some((c) => c.key === v.choice))
            )
          })
        })
      )
        throw Error('本期成绩与当前快照不匹配')
      return d
    })
    .catch((e) => {
      if (pending.get(target.id)?.request === request) pending.delete(target.id)
      throw e
    })
  pending.set(target.id, { stamp, revision, request })
  return request
}
