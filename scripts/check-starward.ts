// 三队并行分块及快速预估的可重复对账。标准测试中另有小样本缓存、条件计分和清空第三队的检查。
import assert from 'node:assert/strict'
import { SimulationPool } from '../src/api/runner'
import { analyze } from '../src/engine/analysis'
import { estimate as serialEstimate } from '../src/engine/estimate'
import { planarcadiaExample } from '../src/engine/mocTeams'
import { querySchema } from '../src/engine/model'

const { upper, lower, third } = planarcadiaExample()
const query = querySchema.parse({
  config: { ...upper, samples: 97 },
  hall: { season: '1037', floor: 12, lower, third },
})
const pool = new SimulationPool(new URL('../src/api/worker-dev.mjs', import.meta.url), 2)
try {
  const report = await pool.analyze(query, undefined, true)
  assert.deepEqual(report, analyze(query, undefined, true))
  assert.equal(report.rounds!.third!.length, query.config.samples)
  const estimate = await pool.estimate(query, 5)
  assert.equal(estimate.sides.length, 3)
  const n = estimate.hall!.n
  const expected = (
    n === query.config.samples
      ? report
      : await pool.analyze({ ...query, config: { ...upper, samples: n } })
  ).hall!.summary
  assert.equal(estimate.hall!.rainbow!.k, expected.prismatic)
  assert.deepEqual(estimate.hall!.counts, expected.counts)
  assert.equal(estimate.hall!.clears, expected.clears)
  // 用固定高面板验证三星与棱彩星等非零分支，缩短额外的完整串行对账。
  const synthetic = structuredClone(query)
  synthetic.hall!.season = '1033'
  for (const x of [synthetic.config, synthetic.hall!.lower, synthetic.hall!.third!])
    for (const u of x.team)
      Object.assign(u, {
        hp: 30000,
        crit: 100,
        cd: 480,
        bonus: 450,
        elation: 990,
        atk: 24000,
        def: 12000,
        err: 150,
      })
  const speed = await pool.estimate(synthetic, 5)
  assert.deepEqual(speed, serialEstimate(synthetic, 5))
  assert.ok(speed.hall!.three.k > 0)
  console.log(
    JSON.stringify({
      season: query.hall!.season,
      floor: query.hall!.floor,
      parallel: query.config.samples,
      serialEstimate: speed.hall!.n,
      estimate: n,
      counts: expected.counts,
      prismatic: expected.prismatic,
    }),
  )
} finally {
  await pool.close()
}
