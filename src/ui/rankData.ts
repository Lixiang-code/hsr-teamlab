import { useEffect, useState } from 'react'
import { boardData } from '../engine/boardDelivery'
import { originalId } from '../engine/boardVariants'
import { picks } from '../engine/benchWinners'
import { bucket, mergeRanks, type RankPage, type RolePage } from '../engine/boardViews'
import { getBoardStatus, getRevision, type BoardManifest } from '../engine/liveBoard'
import { benchSamples, type BenchData, type BenchRow, type TierMark } from '../engine/teamBench'
import { lineups } from '../engine/lineups'
import { version } from '../engine/model'
import {
  currentScores,
  prepareBoards,
  requestScores,
  waitingForFirstBoard,
  useBoardRevision,
  watchBoardView,
} from './LiveBoard'

type Query = { tier: number; mode: number; heroes: boolean; optimistic: boolean }
type Estimates = Omit<BenchData, 'rows'> & { rows: { id: string; estimate?: TierMark }[] }
function names({ tier, mode, heroes, optimistic }: Query) {
  if (optimistic) return ['views/estimate-' + tier + '.json']
  const targets = mode < 0 ? [0, 1, 2, 3] : [mode]
  return (heroes ? ['rank', 'roles'] : ['rank']).flatMap((kind) =>
    targets.map((i) => 'views/' + kind + '-' + tier + '-' + i + '.json'),
  )
}
function readFiles(info: BoardManifest | undefined, q: Query, cacheOnly = false) {
  const paths = names(q)
  if (info && !paths.every((name) => info.transfer?.files[name])) return
  if (!info && !waitingForFirstBoard()) return
  return Promise.all(
    paths.map((name) =>
      boardData<RankPage | RolePage | Estimates>(
        info ? name : 'fallback/' + picks.stamp + '/' + name,
        info?.revision ?? '',
        {
          manifest: info,
          cacheOnly,
          signal: AbortSignal.timeout(30000),
        },
      ),
    ),
  )
}

async function rankScores(q: Query) {
  if (currentScores()) return currentScores()!
  const info = getBoardStatus()
  const request = readFiles(info, q)
  if (!request) return requestScores()
  const pages = await request.catch((error) => {
    if (!info && !getRevision()) return undefined
    throw error
  })
  if (!pages) return requestScores()
  if (info !== getBoardStatus() && info?.revision !== getRevision()) throw Error('榜单已更新')
  const known = new Set(lineups.map((l) => l.id))
  const ids = pages[0].rows.map((r) => r.id)
  if (!ids.length || ids.some((id) => !known.delete(id))) throw Error('排行队伍与名册不符')
  let next: BenchData
  if (q.optimistic) {
    const { rows, ...meta } = pages[0] as Estimates

    next = {
      ...meta,
      rows: rows.map(({ id, estimate }) => {
        const tiers: TierMark[] = []
        if (estimate) tiers[q.tier] = estimate
        return { id, tiers, specialties: [] }
      }),
    }
  } else {
    const n = q.mode < 0 ? 4 : 1
    next = mergeRanks(
      pages.slice(0, n) as RankPage[],
      pages.slice(n) as RolePage[],
      ids,
      q.tier,
      q.mode,
    )
  }
  if (next.version !== version || next.samples !== benchSamples) throw Error('本批成绩版本不匹配')
  return { ...next, stamp: info?.stamp ?? picks.stamp }
}

// 源表只在旧发布、离线安装包或确实需要整表的功能中读取。
export async function teamRow(id: string, info = getBoardStatus()) {
  const key = originalId(id)
  const full = currentScores()
  if (full) return full.rows.find((row) => row.id === key)
  const name = 'views/team-' + bucket(key) + '.json'
  const rows = info?.transfer?.files[name]
    ? await boardData<BenchRow[]>(name, info.revision, { manifest: info })
    : (await requestScores()).rows
  return rows.find((row) => row.id === key)
}
// 单靶列表只有该靶成绩。打开分项时补同批的本队与对照队，并保留列表选中的分金分支。
export async function rankDetail(
  id: string,
  tier: number,
  side: BenchRow['variant'],
  vs?: string,
  optimistic = false,
) {
  const [full, rival] = await Promise.all([teamRow(id), vs && !optimistic ? teamRow(vs) : undefined])
  const mark = full?.tiers[tier]
  const result = optimistic ? mark?.optimistic : side ? mark?.variants?.[side].mark : mark
  if (!full || !result) throw Error('上榜分项不存在')
  const tiers = full.tiers.slice()
  tiers[tier] = side ? { ...result, variant: side } : result
  return { row: { ...full, id, tiers, variant: side }, rival, official: optimistic ? mark : undefined }
}

export function usePartyRow(id?: string) {
  const rev = useBoardRevision()
  const [row, show] = useState<{ rev: string; row?: BenchRow }>()
  useEffect(() => {
    if (!id) return
    let valid = true
    void prepareBoards()
      .then(async () => {
        if (!valid || getRevision() !== rev) return
        const row = await teamRow(id)
        if (valid) show({ rev, row })
      })
      .catch(() => {
        if (valid) show(undefined)
      })
    return () => {
      valid = false
    }
  }, [id, rev])
  return row?.rev === rev && row.row?.id === id ? row.row : undefined
}

export function useRankScores({ tier, mode, heroes, optimistic }: Query, enabled = true) {
  const revision = useBoardRevision()
  const key = JSON.stringify([revision, tier, mode, heroes, optimistic])
  const [state, show] = useState<{ key: string; data?: BenchData }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!enabled) return
    const q = { tier, mode, heroes, optimistic }
    let active = true
    const leave = watchBoardView(async (info, cacheOnly) => {
      const pages = readFiles(info, q, cacheOnly)
      if (pages) await pages
      else if (info.transfer) {
        // 早期增量清单只有整表。先校验当前入口要读的文件，再切换批次。
        await boardData('team-scores.json', info.revision, {
          manifest: info,
          cacheOnly,
          signal: AbortSignal.timeout(30000),
        })
      }
    })
    const valid = () => active && revision === getRevision()
    async function read() {
      await prepareBoards()
      if (!valid()) return
      const data = await rankScores(q)
      if (valid()) show({ key, data })
    }
    read().catch(() => {
      if (valid()) show({ key })
    })
    return () => {
      active = false
      leave()
    }
  }, [enabled, revision, tier, mode, heroes, optimistic, key, attempt])
  // 旧批次和离线回退可能已经拿到了完整成绩，切档时直接显示，不闪一次加载态。
  const scores = currentScores() ?? (state?.key === key ? state.data : undefined)
  return {
    scores,
    error: !scores && state?.key === key,
    retry: () => {
      show(undefined)
      retry((n) => n + 1)
    },
  }
}
