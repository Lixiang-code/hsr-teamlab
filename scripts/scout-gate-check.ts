// 用真实独立榜单反查宽松预筛漏掉的达标队，避免把高分当作理论上界。
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { teamOutfits } from '../src/engine/benchKits'
import { meets } from '../src/engine/seasonLife'
import { builtInLineups } from '../src/engine/lineups'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'
import { shot } from './boardRound'
import { gateTeam } from './scoutGate'
import { initialVariants } from './scoutSearch'

const { values } = parseArgs({
  options: {
    folder: { type: 'string' },
    tier: { type: 'string' },
    size: { type: 'string' },
    seed: { type: 'string' },
  },
})
const size = Number(values.size ?? 20)
const seed = Number(values.seed ?? 0)
if (!Number.isSafeInteger(size) || size < 1 || !Number.isSafeInteger(seed) || seed < 0)
  throw Error('参数错误')
const sample = []
for (const target of seasonTargets.filter((t) =>
  ['hall-1037-upper', 'as-3023-4-2', 'king-48-normal', 'pf-2028-4-upper'].includes(t.id),
)) {
  const data: SeasonSnapshot = JSON.parse(
    readFileSync(join(values.folder ?? 'public/season', target.id + '.json'), 'utf8'),
  )
  for (const tier of [0, 3, 1, 2]) {
    if (values.tier != null && values.tier !== String(tier)) continue
    const rows = new Map(data.rows[tier].map((r) => [r.id, r]))
    let n = 0
    const result = {
      node: target.id,
      tier,
      reference: data.stamp,
      eligible: 0,
      trials: 0,
      normal: 0,
      qualified: 0,
      deferred: 0,
      audits: 0,
      saved: 0,
      misses: [] as string[],
    }
    for (let i = 0; i < builtInLineups.length && n < size; i++) {
      const line = builtInLineups[(seed + 17 * i + 37 * tier) % builtInLineups.length]
      const row = rows.get(line.id)
      if (!row || row.pending || row.tested != null || (row.samples ?? data.samples) < benchSamples)
        continue
      const kits = initialVariants(line, tier, teamOutfits(line, benchGrades[tier]))
      if (kits.length <= 1) continue
      n++
      const cost = kits.length + seasonChoices(target, line).length - 1
      const gate = gateTeam({ line, tier, target, seed, simulate: shot, remaining: cost })
      result.eligible += Number(gate.runs > 0)
      result.normal += cost
      result.trials += gate.runs
      result.qualified += Number(meets(target, row))
      result.deferred += Number(gate.defer)
      result.audits += Number(gate.audited)
      result.saved += (gate.defer ? cost : 0) - gate.runs
      if (gate.defer && meets(target, row)) result.misses.push(line.id)
    }
    sample.push({ ...result, n })
  }
}
console.log(JSON.stringify({ size, seed, sample }, null, 2))
