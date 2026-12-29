import test from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import snapshot from '../src/engine/seasonPicks.json'
import { highBudgetRule } from '../src/engine/liveBoard'
import { version } from '../src/engine/model'
import { readOutlook, runOutlook } from '../scripts/board-outlook'
import assert from 'node:assert/strict'
import { budgetTiers, mergeBudgetResults, planBudget } from '../scripts/board-budget'
import { outlookRanking } from '../scripts/outlookRanking'
import { aggregateModes } from '../scripts/boardAggregate'
import { baseStages, pilotCount, real, type Shot, type Spec } from '../scripts/boardRound'
import { lineupById } from '../src/engine/lineups'
import {
  benchGrades,
  benchModes,
  benchSamples,
  sprintModes,
  type TierMark,
} from '../src/engine/teamBench'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonRow } from '../src/engine/seasonRanking'
import { baseOutfits, teamOutfits, type Outfit } from '../src/engine/benchKits'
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

test('十六金增量预检只选择高配，旧配装编号不动，不重测其他档', () => {
  assert.deepEqual(budgetTiers(), [0, 3, 1])
  assert.deepEqual(budgetTiers('1'), [1])
  assert.deepEqual(budgetTiers('3,0,3'), [0, 3])
  assert.throws(() => budgetTiers('2'), /顶配/)
  assert.throws(() => budgetTiers('4'), /档位/)
  const wolf = lineupById.get('wolf-aha')!
  const base = baseOutfits(wolf, '高')
  const kits = teamOutfits(wolf, '高')
  const high: Spec = { line: wolf, g: 1, options: kits, index: 1, paused: [real[0].id] }
  const list = [spec, high]
  const plan = planBudget(list, budgetTiers('1'))
  assert.equal(plan.completed, 0)
  assert.equal(plan.total, kits.length - base.length)
  assert.ok(plan.total > 0)
  assert.equal(plan.tasks[0].from, base.length)
  assert.equal(plan.tasks.at(-1)?.end, kits.length)
  assert.equal(plan.tasks[0].end, Math.min(base.length + 3, kits.length))
  assert.ok(plan.tasks.every((t) => t.index === high.index))
  const expected =
    plan.total * benchSamples * baseStages.length +
    real
      .slice(1)
      .reduce(
        (sum, t) =>
          sum +
          plan.total * pilotCount +
          plan.tasks.length *
            (pilotCount * (seasonChoices(t, wolf).length - 1) + benchSamples - pilotCount),
        0,
      )
  assert.equal(plan.estimatedRuns, expected)
  const changed = { ...high, options: kits.slice(1) }
  assert.throws(() => planBudget([spec, changed], [1]), /编号/)
  assert.throws(
    () =>
      planBudget(list, [1], (s) => {
        assert.equal(s.g, 1)
        return { id: s.line.id, tier: s.g, core: [], nodes: {}, ready: {} }
      }),
    /完整原始样本/,
  )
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

test('仅更新高配乐观榜时读取实际冠军编号，已完成的低配试算不能被回收', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'outlook-high-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'published')
  const revision = '1700000000001-aaaaaaaa'
  const folder = join(root, revision)
  mkdirSync(folder, { recursive: true })
  const write = (path: string, obj: unknown) => writeFileSync(path, JSON.stringify(obj))
  write(join(root, 'manifest.json'), {
    version,
    revision,
    budgetRule: highBudgetRule,
    stamp: revision,
    errors: 0,
  })
  const high = teamOutfits(line, '高')
  const k = high.findIndex((o) => o['#' + line.team[0]] === '6')
  assert.ok(k > 0)
  const selections = benchGrades.map((_, g) => Array(10).fill(g === 1 ? k : 0))
  write(join(folder, 'benchPicks.json'), { version, stamp: revision, picks: { [line.id]: selections } })
  write(join(folder, 'seasonPicks.json'), { ...snapshot, stamps: {} })
  const run = (tier: number) =>
    runOutlook({ root, dir, tiers: [tier] }, (_l, g, o, _stage, sample, _choice, optimistic) => {
      assert.equal(g, tier)
      assert.ok(optimistic)
      if (tier === 1) assert.deepEqual(o, high[k])
      return { ...shot(), sample }
    })
  assert.equal((await run(0)).written, 8)
  assert.equal((await run(1)).written, 8)
  assert.equal((await run(0)).written, 0)
  const results = readOutlook(dir)
  assert.equal(results.bench(line, 1, benchModes[0], high[0]), undefined)
  assert.equal(results.bench(line, 1, benchModes[0], high[k])?.length, 1)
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
