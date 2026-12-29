// TEAM_CACHE 是单次重建的工作目录。更换模拟器代码必须改用空目录。
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { version } from '../src/engine/model'
import { lineups } from '../src/engine/lineups'
import { scoreTeams, benchSeed, benchSamples, benchGrades } from '../src/engine/teamBench'
import { compactResults, optimalKits, fitStages } from '../src/engine/benchWinners'
import { evaluate, tasks } from './benchRuns'

const part = Number(process.env.PART ?? 0),
  total = Number(process.env.PARTS ?? 1)
assert.ok(Number.isInteger(total) && Number.isInteger(part) && part >= 0 && part < total)
const picks: Record<string, number[][]> = {}
const scores: Record<string, (number | null)[][][]> = {}
let builds = 0
const rows = lineups.flatMap((line, i) => {
  const work = tasks(line)
  const raw = work.filter((_, j) => (builds + j) % total === part).map(evaluate)
  builds += work.length
  if (total > 1) return []
  const tiers = benchGrades.map((_, g) => raw.filter((_, j) => work[j].g === g))
  const best = tiers.map(optimalKits)
  picks[line.id] = best.map((t) => t.picks)
  scores[line.id] = tiers.map((group) => group.map(compactResults))
  console.log('完成', i + 1, line.id, builds)
  return [{ id: line.id, results: best.map((t) => t.modes), pressure: best.map((t) => t.pressure) }]
})
function publish(file: string, obj: unknown) {
  const url = new URL('../' + file, import.meta.url)
  if (process.argv.includes('--check')) {
    const saved = JSON.parse(readFileSync(url, 'utf8'))
    if (file === 'public/team-scores.json') {
      for (const row of saved.rows) for (const tier of row.tiers) delete tier.roles
    }
    assert.deepEqual(obj, saved)
  } else writeFileSync(url, JSON.stringify(obj) + '\n')
}
if (total === 1) {
  const stamp = createHash('sha256')
    .update(JSON.stringify([version, scores, picks]))
    .digest('hex')
    .slice(0, 12)
  const data = { version, stamp, seed: benchSeed, samples: benchSamples, ...scoreTeams(rows) }
  publish('public/team-scores.json', data)
  publish('public/outfit-scores.json', { version, stamp, scores })
  publish('src/engine/benchPicks.json', { version, stamp, builds, picks })
  console.log(
    '通过',
    rows.length,
    '队',
    builds,
    '套分档配装',
    builds * fitStages.length * benchSamples,
    '场',
  )
}
