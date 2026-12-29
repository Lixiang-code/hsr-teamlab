// 独立只读抽查，默认实测完整方案与初筛方案。历史记录仅在整队面板、候选顺序完全相同时复用。
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { benchGrades, benchSamples, buildParty } from '../src/engine/teamBench'
import { optimalKits } from '../src/engine/benchWinners'
import { coreResult } from './boardAggregate'
import {
  baseStages,
  chooseNode,
  loadLog,
  real,
  rollSchema,
  specs,
  type Log,
  type Spec,
} from './boardRound'
import { boardTask, parseSelector, selectSpecs, waves, type Control } from './boardPlan'

const { values } = parseArgs({
  options: {
    limit: { type: 'string' },
    teams: { type: 'string' },
    tiers: { type: 'string' },
    cache: { type: 'string' },
    fingerprints: { type: 'string' },
  },
})
const limit = Number(values.limit ?? 4)
assert.ok(Number.isSafeInteger(limit) && limit > 0, '--limit 需要正整数')
assert.equal(!!values.cache, !!values.fingerprints, '--cache 与 --fingerprints 需同时提供')
const hashes: Record<string, string[]> | undefined = values.fingerprints
  ? JSON.parse(readFileSync(values.fingerprints, 'utf8'))
  : undefined
const selector = parseSelector({ teams: values.teams, tiers: values.tiers })
const control: Control = { kind: 'full', schema: rollSchema, jobId: 'check', selector, startedAt: 0 }

function baseline(s: Spec) {
  if (!hashes || !values.cache) return simulate(s, false)
  const previous = hashes[s.line.id + '-' + s.g]
  if (
    previous?.length !== s.options.length ||
    !s.options.every((roles, i) => {
      const party = buildParty({ ...s.line, roles }, undefined, benchGrades[s.g])
      return previous[i] === createHash('sha256').update(JSON.stringify(party.team)).digest('hex')
    })
  )
    return
  const log = loadLog(values.cache, s)
  if (log.screen || !s.options.every((_, k) => log.core[k]?.length === benchSamples)) return
  let runs = s.options.length * benchSamples * baseStages.length
  for (const { id } of real) {
    const node = log.nodes[id]
    if (!node || node.complete || !s.options.every((_, k) => node.sets[k]?.length >= 2)) return
    runs += [...node.sets, ...node.extras].reduce((n, r) => n + r.length, 0)
  }
  return { log, runs, probes: 0 }
}

function simulate(s: Spec, screen: boolean) {
  const log: Log = { id: s.line.id, tier: s.g, ready: {}, core: [], nodes: {} }
  const evaluate = boardTask({ ...control, screen })
  let runs = 0,
    probes = 0
  for (const { round, kit } of waves([s])) {
    const r = evaluate(s, log, round, kit)
    runs += r.runs
    probes += r.probes ?? 0
  }
  return { log, runs, probes }
}

const details: {
  id: string
  tier: number
  kits: number
  full: number
  screened: number
  probes: number
  missed: string[]
}[] = []
const recall: Record<string, { targets: number; retained: number; screened: number; missed: number }> =
  {}
for (const s of selectSpecs(specs(), control)) {
  if (s.paused?.length || (!values.teams && s.options.length < 8)) continue
  const full = baseline(s)
  if (!full) continue
  const trial = simulate(s, true)
  const missed: string[] = []
  function check(stage: string, group: string, k: number) {
    const row = (recall[stage] ??= { targets: 0, retained: 0, screened: 0, missed: 0 })
    const screen = trial.log.screen?.[group]
    row.targets++
    if (screen) row.screened++
    if (screen?.deferred?.includes(k)) {
      missed.push(stage + '#' + k)
      row.missed++
    } else row.retained++
  }
  const picks = optimalKits(s.options.map((_, k) => coreResult(s, full.log, k)!)).picks
  const active = s.options.flatMap((_, k) => (trial.log.core[k]?.length ? [k] : []))
  const retained = optimalKits(active.map((k) => coreResult(s, trial.log, k)!)).picks.map(
    (k) => active[k],
  )
  picks.forEach((k, i) => {
    check(baseStages[i], 'bench', k)
    assert.equal(retained[i] !== k, trial.log.screen?.bench?.deferred?.includes(k) ?? false)
  })
  for (const t of real) {
    const first = chooseNode(t, full.log.nodes[t.id])
    check(t.id, t.id, first.k)
    assert.deepEqual(trial.log.nodes[t.id], full.log.nodes[t.id], t.id + ' 实关记录发生变化')
  }
  for (const [k, rows] of trial.log.core.entries())
    if (rows?.length) assert.deepEqual(rows, full.log.core[k], '常规榜入围的实测记录发生变化')
  details.push({
    id: s.line.id,
    tier: s.g,
    kits: s.options.length,
    full: full.runs,
    screened: trial.runs,
    probes: trial.probes,
    missed,
  })
  if (details.length >= limit) break
}
assert.ok(details.length, '没有找到足够且可比的原始记录')
const fullRuns = details.reduce((n, row) => n + row.full, 0)
const screenedRuns = details.reduce((n, row) => n + row.screened, 0)
const probes = details.reduce((n, row) => n + row.probes, 0)
const missed = details.reduce((n, row) => n + row.missed.length, 0)
const total = details.length * (real.length + baseStages.length)
const benchFull = details.reduce((n, row) => n + row.kits * baseStages.length * benchSamples, 0)
const benchTrials = details.length * baseStages.length
console.log(
  JSON.stringify(
    {
      count: details.length,
      total,
      retained: total - missed,
      missed,
      fullRuns,
      screenedRuns,
      probes,
      saved: fullRuns - screenedRuns,
      bench: {
        targets: benchTrials,
        retained: benchTrials - missed,
        full: benchFull,
        screened: benchFull - fullRuns + screenedRuns,
        savings: (fullRuns - screenedRuns) / benchFull,
      },
      unchangedNodes: details.length * real.length,
      recall,
      details,
    },
    null,
    2,
  ),
)
