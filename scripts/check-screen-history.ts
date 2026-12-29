// 在独立进程内只读回放完整历史。筛选器只能看到前两场，六场胜出者只供最后计分。
// 不传 --probe 时按灰区全部暂缓计算最坏漏选数。传入后每个灰区按同号复核一次。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { optimalKits, type BenchIndex } from '../src/engine/benchWinners'
import { benchGrades, benchSamples, benchModes, sprintModes } from '../src/engine/teamBench'
import { splitKits } from './boardVariants'
import { baseStages, loadLog, pilotCount, shot, specs, type Log } from './boardRound'
import { coreResult } from './boardAggregate'
import { benchRecords, finishScreen } from './boardScreen'
import { sprintOverlay } from './board-sprint'

const { values } = parseArgs({
  options: {
    snapshot: { type: 'string' },
    probe: { type: 'boolean' },
  },
})
const cache = process.env.BOARD_CACHE
assert.ok(cache && values.snapshot, '指定 BOARD_CACHE 与 --snapshot 已发布批次目录')
const bench: BenchIndex = JSON.parse(readFileSync(join(values.snapshot, 'benchPicks.json'), 'utf8'))
const totals = () => ({
  rows: 0,
  kits: 0,
  blocked: 0,
  clearGap: 0,
  gray: 0,
  restored: 0,
  deferred: 0,
  skippedColumns: 0,
  winners: 0,
  missed: 0,
  splitWinners: 0,
  splitMissed: 0,
})
const tiers = benchGrades.map(totals)
const total = totals()
const misses: string[] = []
for (const s of specs()) {
  const log = loadLog(cache, s)
  const n = s.options.length
  assert.equal(log.core.length, n, s.line.id)
  assert.ok(
    !Object.keys(log.ready).length &&
      !log.screen?.bench &&
      log.core.every((set) => set.length === benchSamples),
    '需要未剪枝的六场原始样本',
  )
  const over = process.env.BOARD_SPRINT_CACHE
    ? sprintOverlay(process.env.BOARD_SPRINT_CACHE, s, log)
    : undefined
  const kits = s.options.map((_, k) => {
    const result = coreResult(s, log, k)!
    over?.apply(k, result.modes)
    return result
  })
  const picks = optimalKits(kits).picks
  assert.deepEqual(picks, bench.picks[s.line.id][s.g], s.line.id + ' 胜出下标与基准批次不同')
  const pair = splitKits(
    s,
    kits,
    kits.map((_, i) => i),
  )
  const trial: Log = { id: s.line.id, tier: s.g, core: [], ready: {}, nodes: {} }
  let blocked = false,
    gray = 0
  for (let r = 0; r < pilotCount; r++)
    for (let k = 0; k < n; k++) {
      const row = [...log.core[k][r]]
      for (let j = benchModes.length; j < benchModes.length + sprintModes.length; j++) {
        row[j] = over?.read(k, j, r) ?? row[j]
        if (!row[j].limit) blocked = true
      }
      benchRecords(s, trial, r, k)!.push(row)
    }
  // 旧速通前缀缺失最终推进度时不据此裁剪。
  if (!blocked)
    finishScreen(s, trial, baseStages, pilotCount, (stage, k, sample) => {
      gray++
      if (values.probe) return shot(s.line, s.g, s.options[k], stage, sample, undefined, true)
      const j = baseStages.indexOf(stage)
      return over?.read(k, j, sample) ?? log.core[k][sample][j]
    })
  const screen = trial.screen?.bench
  const deferred = new Set(screen?.deferred)
  const restored = screen?.forecasts.filter((f, k) => f && !deferred.has(k)).length ?? 0
  const lost = picks.filter((k) => deferred.has(k)).length
  const split = pair ? [...pair.base.picks, ...pair.gold.picks] : []
  const splitLost = split.filter((k) => deferred.has(k)).length
  if (lost || splitLost) misses.push(s.line.id + '/' + s.g + ' ' + lost + '/' + splitLost)
  for (const r of [total, tiers[s.g]]) {
    r.rows++
    r.kits += n
    r.blocked += Number(blocked)
    r.clearGap += deferred.size - gray + restored
    r.gray += gray
    r.restored += restored
    r.deferred += deferred.size
    r.skippedColumns +=
      deferred.size * (benchSamples - pilotCount) * baseStages.length - (values.probe ? gray : 0)
    r.winners += picks.length
    r.missed += lost
    r.splitWinners += split.length
    r.splitMissed += splitLost
  }
}
console.log(
  JSON.stringify(
    {
      probe: !!values.probe,
      total,
      tiers: Object.fromEntries(benchGrades.map((g, i) => [g, tiers[i]])),
      misses,
    },
    null,
    2,
  ),
)
