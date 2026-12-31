// 仅对晋升的探索队补充竞争力观察。内置参照队沿用原有的赛期规则。
import type { Lineup } from '../src/engine/lineups'
import { outfits, type LifeRecord } from '../src/engine/seasonLife'
import { recommendSeason } from '../src/engine/seasonPlans'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import type { SeasonTarget } from '../src/engine/seasonTargets'
import { benchSamples } from '../src/engine/teamBench'
import { admission } from './discoveryVerify'
import { compareField, official, percentile, threshold, type Policy } from './discoveryPolicy'

export type Retention = Policy & { discovered: Set<string> }

// 达到原关卡保留线的队伍可能仍是解开多队冲突所需的首选或替补。
// 仅在有队伍跌破竞争力保留线时求解一次，覆盖冲分、稳通及单份光锥换装。
function reserves(group: SeasonTarget[], snaps: SeasonSnapshot[], tier: number) {
  const ids = new Set<string>()
  const all = snaps.map((s) => ({
    ...s,
    rows: s.rows.map((rs, g) =>
      g !== tier
        ? []
        : rs.filter((r) => !r.pending).map((r) => ({ ...r, alternatives: outfits(r).slice(1) })),
    ),
  }))
  for (const n of group[0].mode === 'king' ? [3] : [2, 3]) {
    if (group.length < n) continue
    const targets = group.slice(0, n),
      data = all.slice(0, n)
    for (const bias of ['rush', 'steady'] as const) {
      const plan = recommendSeason(targets, data, tier, bias)
      if (!plan?.summary?.wins) continue
      for (const { line } of plan.picks) {
        ids.add(line.id)
        const rest = data.map((s) => ({
          ...s,
          rows: s.rows.map((rs) => rs.filter((r) => r.id !== line.id)),
        }))
        const sub = recommendSeason(targets, rest, tier, bias)
        if (sub?.summary?.wins) for (const p of sub.picks) ids.add(p.line.id)
      }
    }
  }
  return ids
}

export function retentionCheck(
  targets: SeasonTarget[],
  snapshots: SeasonSnapshot[],
  tier: number,
  policy: Retention | undefined,
) {
  let needed: Set<string> | undefined
  return (line: Lineup, rows: (SeasonRow | undefined)[], result: LifeRecord): LifeRecord => {
    if (!policy?.discovered.has(line.id) || result.result !== 'pass') return result
    let missing = false
    for (const [i, t] of targets.entries()) {
      const r = rows[i],
        history = snapshots[i],
        field = policy.benchmark?.[t.id]?.[tier]
      if (
        !r ||
        !field?.length ||
        !official(r, history.samples) ||
        r.budgetPending ||
        r.trials?.length !== benchSamples
      ) {
        missing = true
        continue
      }
      if (percentile(compareField(line, t, r, field)) + 1e-12 >= threshold(policy.size) - 0.1)
        return result
      // 仍具备冲分、稳定性、让位等独立入选理由的队伍继续保留。
      if (admission({ line, tier, target: t, history }, r).qualified) return result
    }
    if (missing) return { ...result, result: 'unknown' }
    needed ??= reserves(targets, snapshots, tier)
    return { ...result, result: needed.has(line.id) ? 'needed' : 'miss' }
  }
}
