import { version } from '../src/engine/model'
import { benchSamples } from '../src/engine/teamBench'
import { meets } from '../src/engine/seasonLife'
import {
  seasonOrder,
  type SeasonSnapshot,
  type StageRecord,
  type SeasonRow,
} from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { sameOutfit } from '../src/engine/benchKits'
import type { Lineup } from '../src/engine/lineups'

// 只对同节点同档的已完成原始样本配对。乐观行的 sample 是单场序号，
// optimisticSample 才是它复用的正式场编号。未发表、筛选中或换装后的成绩不能配对。
export function pairedMisses(
  target: SeasonTarget,
  tier: number,
  history: SeasonSnapshot | undefined,
  visible: Lineup[],
) {
  if (
    !history ||
    history.version !== version ||
    history.id !== target.id ||
    history.samples !== benchSamples ||
    (history.replay && !history.replay.complete)
  )
    return []
  const known = new Map(visible.map((l) => [l.id, l]))
  const used = new Set<string>()
  return (history.rows[tier] ?? []).flatMap((row) => {
    const other = row.optimistic,
      line = known.get(row.id)
    if (
      !line ||
      !other ||
      used.has(row.id) ||
      row.pending ||
      row.budgetPending ||
      row.screened ||
      (row.samples ?? history.samples) !== benchSamples ||
      (row.tested ?? row.candidates) < row.candidates ||
      !Number.isInteger(row.sample) ||
      row.sample < 0 ||
      row.sample >= benchSamples ||
      other.optimisticSample !== row.sample ||
      other.id !== row.id ||
      other.choice !== row.choice ||
      !sameOutfit(line.team, row.roles, other.roles) ||
      meets(target, other)
    )
      return []
    used.add(row.id)
    return [row]
  })
}

// 乐观落线后，只决定已预留的一次复核给谁。按乐观分路排序，在相邻的 20 支队中
// 查找同号正式达标的反例。不够样本、反例不足或每第四组都按原定轮转。
export function reviewPriority(target: SeasonTarget, misses: SeasonRow[]) {
  const width = 20
  if (misses.length < 2 * width) return
  const sorted = misses.slice().sort((a, b) => seasonOrder(target, a.optimistic!, b.optimistic!))
  const prefix = [0]
  for (const r of sorted) prefix.push(prefix.at(-1)! + Number(meets(target, r)))
  const recovered = prefix.at(-1)!
  if (recovered < 3) return
  const cutoff = Math.max(2, Math.ceil(((width * recovered) / sorted.length) * 1.5))
  function risk(r: StageRecord) {
    let lo = 0,
      hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (seasonOrder(target, sorted[mid].optimistic!, r) < 0) lo = mid + 1
      else hi = mid
    }
    const start = Math.max(0, Math.min(lo - width / 2, sorted.length - width))
    const count = prefix[start + width] - prefix[start]
    return count >= cutoff ? count : 0
  }
  return <T extends { best: StageRecord }>(choices: T[], offset: number) => {
    if (choices.length < 2 || offset % 4 === 0) return
    let best: T | undefined,
      score = 0
    for (let j = 0; j < choices.length; j++) {
      const candidate = choices[(offset + j) % choices.length]
      const weight = risk(candidate.best)
      if (weight > score) {
        best = candidate
        score = weight
      }
    }
    return best
  }
}
