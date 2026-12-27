// 离线生成，运行时只读快照。允许分片并行，汇总按原始队列顺序执行。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { lineups } from '../src/engine/lineups'
import {
  benchSamples,
  benchSeed,
  sprintModes,
  pressureStages,
  type Trial,
  benchGrades,
  benchModes,
  buildParty,
  scoreTeams,
  type RecordMode,
} from '../src/engine/teamBench'
import { run, optimize } from '../src/engine/rotation'
import { version, resolve, type Config } from '../src/engine/model'
import assert from 'node:assert/strict'
const path = new URL('../public/team-scores.json', import.meta.url)
const cache = process.env.TEAM_CACHE
if (cache) mkdirSync(cache, { recursive: true })
const part = Number(process.env.PART ?? 0),
  total = Number(process.env.PARTS ?? 1)
function race(c: Config, official = false): Trial {
  const t = c.team.map(resolve),
    p = optimize(c, t)
  const times: number[] = []
  let flawless = 0,
    wipe = 0,
    zero = 0
  for (let j = 0; j < benchSamples; j++) {
    const r = run(c, t, p, j, false),
      fight = r.combat!
    if (fight.clearAV !== null) {
      if (!official) assert.ok(fight.clearAV < 300)
      times.push(fight.clearAV)
      if (official && fight.spentCycles === 0) zero++
      if (fight.alive) flawless++
    } else if (fight.defeat) wipe++
  }
  return {
    clear: times.length,
    flawless,
    wipe,
    zero,
    meanAV: times.length ? times.reduce((s, x) => s + x, 0) / times.length : null,
    bestAV: times.length ? Math.min(...times) : null,
  }
}
const input = lineups.flatMap((l, i) => {
  if (i % total !== part) return []
  const file = cache + '/' + l.id + '.json'
  const configs = benchGrades.map((grade) => benchModes.map((mode) => buildParty(l, mode, grade)))
  const fingerprint = JSON.stringify(['dual-300-v1', version, configs, pressureStages, benchSamples])
  if (cache && existsSync(file)) {
    const prev = JSON.parse(readFileSync(file, 'utf8'))
    if (prev.fingerprint === fingerprint)
      return [prev.row as { id: string; results: RecordMode[][]; pressure: Trial[][] }]
  }
  const results = configs.map((group, g) =>
    group.map((c, i) => {
      const t = c.team.map(resolve),
        p = optimize(c, t)
      const damage: number[] = []
      let alive = 0,
        kills = 0
      for (let j = 0; j < benchSamples; j++) {
        const r = run(c, t, p, j, false)
        assert.ok(Number.isFinite(r.damage300))
        assert.equal(r.total, r.damage300)
        assert.equal(r.combat?.clearAV, null)
        kills += r.combat!.kills
        damage.push(r.damage300)
        alive += Number(r.combat?.alive)
      }
      return {
        front: damage.reduce((a, b) => a + b, 0) / benchSamples,
        low: Math.min(...damage),
        high: Math.max(...damage),
        kills: kills / benchSamples,
        alive,
        sprint: race(buildParty(l, sprintModes[i], benchGrades[g])),
      }
    }),
  )
  const pressure = benchGrades.map((grade) =>
    pressureStages.map((k) => race(buildParty(l, k, grade), true)),
  )
  const row = { id: l.id, results, pressure }
  if (cache) writeFileSync(file, JSON.stringify({ fingerprint, row }))
  console.log('复算', i + 1, l.id)
  return [row]
})
if (total === 1) {
  const data = { version, seed: benchSeed, samples: benchSamples, ...scoreTeams(input) }
  if (process.argv.includes('--check')) assert.deepEqual(data, JSON.parse(readFileSync(path, 'utf8')))
  else writeFileSync(path, JSON.stringify(data) + '\n')
  console.log(
    '通过',
    data.rows.length,
    '套队伍',
    data.rows.length *
      benchGrades.length *
      (benchModes.length * 2 + pressureStages.length) *
      benchSamples,
    '场',
  )
}
