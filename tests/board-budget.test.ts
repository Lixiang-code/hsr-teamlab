import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeBudgetResults } from '../scripts/board-budget'
import { outlookRanking } from '../scripts/outlookRanking'
import { aggregateModes } from '../scripts/boardAggregate'
import type { Shot, Spec } from '../scripts/boardRound'
import { lineupById } from '../src/engine/lineups'
import { benchModes, sprintModes, type TierMark } from '../src/engine/teamBench'
import { seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonRow } from '../src/engine/seasonRanking'
import { teamOutfits, type Outfit } from '../src/engine/benchKits'
import { limitedCones } from '../src/engine/stock'

const line = lineupById.get('ellen-concert')!
const options = teamOutfits(line, '中')
const spec: Spec = { line, options, g: 3, index: 0 }
const target = seasonTargets.find((t) => t.mode === 'as')!
const row = (roles: Outfit, score: number): SeasonRow => ({
  id: line.id,
  roles,
  score,
  candidates: 1,
  clear: 1,
  zero: 0,
  flawless: 1,
  sample: 0,
  bestAV: 4000 - score,
  bestTurn: null,
  damage300: 500,
  trials: [[score, null, 4000 - score, 1]],
  samples: 1,
})

test('分批合并时按实关成绩选优，保留可以让出单份光锥的最快备选，同分留原案', () => {
  const sets = new Map<string, Outfit>()
  for (const outfit of options) sets.set(limitedCones(line, 3, outfit).join('/'), outfit)
  const [a, b] = [...sets.values()]
  assert.ok(a && b)
  const left = { ...row(a, 3500), alternatives: [row(b, 3450)] }
  const right = { ...row(b, 3600), alternatives: [row(a, 3550)] }
  const result = mergeBudgetResults(target, spec, left, right)
  assert.equal(result.score, 3600)
  assert.equal(result.candidates, options.length)
  assert.equal(result.alternatives?.length, 1)
  assert.equal(result.alternatives?.[0].score, 3550)
  assert.equal(result.alternatives?.[0].candidates, options.length)
  assert.deepEqual(result.alternatives?.[0].trials, right.alternatives[0].trials)
  assert.ok(!result.alternatives?.[0].alternatives)
  assert.equal(mergeBudgetResults(target, spec, left, row(b, 3500)).roles, a)
  assert.equal(left.candidates, 1)
})

const shot = (damage300 = 100, bestAV: number | null = 45): Shot => ({
  damage300,
  bestAV,
  bestTurn: null,
  score: null,
  sample: 0,
  intact: true,
  wipe: false,
  kills: 1,
})

test('乐观榜只登记严格落后项，输出按均伤、速通按最快，实关按对应节点规则', () => {
  const stages = [...benchModes, ...sprintModes]
  const official: TierMark = {
    score: 55,
    marks: [],
    pressure: [],
    modes: aggregateModes(stages.map(() => [shot()])),
  }
  const projected = new Map<string, Shot>([
    [benchModes[1], shot(99)],
    [benchModes[2], shot(101)],
    [sprintModes[2], shot(101, null)],
    [sprintModes[3], shot(99, 46)],
  ])
  const audit = outlookRanking({
    bench: (_, __, stage) => [projected.get(stage) ?? shot()],
    season: (_, __, ___, base) => row(base.roles, 3410),
  })
  const estimate = audit.bench(line, 3, official, options, [100, 100, 100, 100])
  assert.deepEqual(estimate?.optimisticBelow, [benchModes[1], sprintModes[2], sprintModes[3]])
  assert.equal(audit.season(line, 3, target, row(options[0], 3410))?.optimisticBelow, false)
  assert.equal(audit.season(line, 3, target, row(options[0], 3411))?.optimisticBelow, true)
  assert.deepEqual(
    audit.review.map((r) => r.stage),
    [...estimate!.optimisticBelow, target.id],
  )
  assert.ok(audit.review.every((r) => r.tier === 3 && r.sample === 0))
  assert.equal(official.optimistic, undefined)
  const partial = outlookRanking({ bench: () => undefined, season: () => undefined })
  assert.equal(partial.bench(line, 3, official, options, [100, 100, 100, 100]), undefined)
  assert.equal(partial.review.length, 0)
})
