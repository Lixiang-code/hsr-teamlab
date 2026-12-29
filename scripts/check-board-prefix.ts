// 只读差分。每支队四个目标各抽一档，按队号轮换档位、配装与样本。
// 独立组逐目标重新配装，合跑组复用 300 行动值快照。逐字段比较，包括角色贡献与存活。
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { lineups } from '../src/engine/lineups'
import { teamOutfits } from '../src/engine/benchKits'
import { boardTiers, benchModes, benchSamples, benchGrades, sprintModes } from '../src/engine/teamBench'
import { benchPair, isolatedShot } from './boardRound'
import { readRegistry } from './boardRoster'

const { values } = parseArgs({
  options: {
    cache: { type: 'string' },
    limit: { type: 'string' },
  },
})
if (values.cache) readRegistry(values.cache)
const limit = Number(values.limit ?? lineups.length)
assert.ok(Number.isSafeInteger(limit) && limit > 0)
const teams = lineups.slice(0, limit)
const counts = () => ({ pairs: 0, reused: 0, fallback: 0, earlyWipes: 0 })
const totals = counts()
const modes = benchModes.map(counts)
const tiers = benchGrades.map(counts)
const samples = Array<number>(benchSamples).fill(0)
let independentMs = 0,
  pairedMs = 0
for (const [i, line] of teams.entries()) {
  for (const [mode, stage] of benchModes.entries()) {
    const tier = boardTiers[(i + mode) % boardTiers.length]
    const sample = (Math.floor(i / boardTiers.length) + mode) % benchSamples
    const options = teamOutfits(line, benchGrades[tier])
    const kit = (i + mode + Math.floor(i / boardTiers.length)) % options.length
    const roles = options[kit]
    const single = () => {
      const start = performance.now()
      const rating = isolatedShot(line, tier, roles, stage, sample)
      const sprint = isolatedShot(line, tier, roles, sprintModes[mode], sample)
      independentMs += performance.now() - start
      return { rating, sprint }
    }
    const joint = () => {
      const start = performance.now()
      const pair = benchPair(line, tier, roles, mode, sample)
      pairedMs += performance.now() - start
      return pair
    }
    // 交替执行，避免只让一种路径受益于上一组的预热。
    const first = (i + Math.floor(i / 4) + mode) % 2 ? joint() : undefined
    const expected = single()
    const actual = first ?? joint()
    const label = [line.id, stage, tier, kit, sample].join('/')
    assert.deepStrictEqual(actual.rating, expected.rating, label + ' 评分记录不一致')
    assert.deepStrictEqual(actual.sprint, expected.sprint, label + ' 速通记录不一致')
    for (const row of [totals, modes[mode], tiers[tier]]) {
      row.pairs++
      row[actual.reused ? 'reused' : 'fallback']++
      if (expected.rating.wipe) row.earlyWipes++
    }
    samples[sample]++
  }
}
console.log(
  JSON.stringify({
    teams: teams.length,
    ...totals,
    samples,
    independentRuns: totals.pairs * 2,
    pairedRuns: totals.pairs * 2 - totals.reused,
    independentMs: Math.round(independentMs),
    pairedMs: Math.round(pairedMs),
    modes: Object.fromEntries(benchModes.map((stage, i) => [stage, modes[i]])),
    tiers: Object.fromEntries(benchGrades.map((grade, i) => [grade, tiers[i]])),
  }),
)
