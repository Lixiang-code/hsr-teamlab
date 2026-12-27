// 0.28.0 旧快照没有逐场分项，只重放默认推荐中缺少明细的队伍。后续批次直接发布 trials。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonSnapshot, SeasonTrial } from '../src/engine/seasonRanking'
import { recommendSeason, trialKey } from '../src/engine/seasonPlans'
import { boardTiers } from '../src/engine/teamBench'
import { version } from '../src/engine/model'
import { shot } from './boardRound'
import { trialSeries } from './boardAggregate'

const records: Record<string, SeasonTrial[]> = {}
for (const folder of ['public', ...process.argv.slice(2)]) {
  for (const mode of ['moc', 'as', 'pf', 'king']) {
    const nodes = seasonTargets.filter((t) => t.mode === mode)
    const scopes =
      mode === 'king'
        ? [nodes.slice(0, 3), ...nodes.slice(3).map((t) => [t])]
        : [nodes, nodes.slice(0, 2)]
    for (const group of scopes) {
      const data: SeasonSnapshot[] = group.map((t) =>
        JSON.parse(readFileSync(folder + '/season/' + t.id + '.json', 'utf8')),
      )
      for (const tier of boardTiers)
        for (const bias of ['rush', 'steady'] as const) {
          const plan = recommendSeason(group, data, tier, bias)
          for (const entry of plan?.picks ?? []) {
            const { row: r, samples, line, target } = entry
            const key = trialKey(tier, entry)
            if (r.trials || samples < 2 || records[key]) continue
            const runs = Array.from({ length: samples }, (_, s) =>
              shot(line, tier, r.roles, target.id, s, r.choice),
            )
            const best = runs[r.sample]
            assert.equal(best.score, r.score, key)
            assert.equal(best.bestAV, r.bestAV, key)
            assert.equal(best.bestTurn, r.bestTurn, key)
            assert.equal(runs.filter((t) => t.bestAV !== null).length, r.clear, key)
            assert.equal(runs.filter((t) => t.bestAV !== null && t.intact).length, r.flawless, key)
            records[key] = trialSeries(runs).trials!
          }
        }
    }
  }
}
writeFileSync('src/engine/legacyTrials.json', JSON.stringify({ version, records }) + '\n')
console.log(Object.keys(records).length, '套旧配置已核对')
