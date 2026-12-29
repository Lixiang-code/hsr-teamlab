import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { version, resolve, identity } from '../src/engine/model'
import { lineups } from '../src/engine/lineups'
import { rolePlans } from '../src/engine/relicPlans'
import { sameOutfit, teamOutfits } from '../src/engine/benchKits'
import { limitedCones, teamCones } from '../src/engine/stock'
import {
  benchGrades,
  benchModes,
  pressureStages,
  benchSamples,
  type BenchData,
  type Trial,
} from '../src/engine/teamBench'
import {
  rankedParty,
  seasonLife,
  kitIndex,
  fitStages,
  picks,
  readComparison,
} from '../src/engine/benchWinners'
import { bestRace, comparePriority, racePriority, trialStage } from '../src/engine/rush'
import { seasonTargets, seasonChoices } from '../src/engine/seasonTargets'
import { type SeasonSnapshot, seasonOrder } from '../src/engine/seasonRanking'
import { optimize, run } from '../src/engine/rotation'

const read = (file: string) =>
  JSON.parse(readFileSync(new URL('../public/' + file + '.json', import.meta.url), 'utf8'))
const scores: BenchData = read('team-scores')
const details: { stamp: string; scores: Record<string, ((number | null)[] | null)[][]> } =
  read('outfit-scores')

test('登记的所有分支均覆盖。十个环境各自优选，并能回载同一配装', () => {
  assert.equal(scores.stamp, picks.stamp)
  assert.equal(details.stamp, picks.stamp)
  const seen = new Set<string>()
  let count = 0
  for (const [i, l] of lineups.entries()) {
    const row = scores.rows[i]
    assert.equal(row.id, l.id)
    assert.equal(new Set(l.team.map(identity)).size, 4)
    for (const [g, grade] of benchGrades.entries()) {
      const options = teamOutfits(l, grade)
      const slots = details.scores[l.id][g]
      assert.equal(options.length, slots.length)
      const raw = slots.filter((x) => x !== null)
      assert.ok(slots[0])
      assert.equal(raw.length, row.tiers[g].tested ?? options.length - (row.tiers[g].screened ?? 0))
      assert.equal(row.tiers[g].candidates ?? options.length, options.length)
      count += options.length
      const keys = options.map(
        (roles) =>
          l.team
            .map((id) => {
              const key = roles[id] ?? 'main'
              assert.ok(rolePlans[id].some((p) => p.key === key))
              seen.add(id + '/' + key)
              return key
            })
            .join('/') +
          l.team.map((id) => (roles['@' + id] ? '@' + id + '=' + roles['@' + id] : '')).join('') +
          l.team
            .map((id) =>
              ['#', '!']
                .map((prefix) =>
                  roles[prefix + id] === undefined ? '' : prefix + id + '=' + roles[prefix + id],
                )
                .join(''),
            )
            .join('') +
          (roles.$survival ?? ''),
      )
      assert.equal(keys.length, new Set(keys).size)
      assert.equal(keys[0], l.team.map((id) => l.roles?.[id] ?? 'main').join('/'))
      const tier = row.tiers[g]
      for (const [j, stage] of fitStages.entries()) {
        const k = kitIndex(l.id, g, stage)
        assert.ok(k >= 0 && k < options.length)
        const best = slots[k]
        assert.ok(best)
        const value = readComparison(best, stage)
        if (j < 4) {
          assert.equal(value.value, Math.max(...raw.map((x) => x[j]!)))
          assert.equal(value.value, tier.modes[j].front)
          assert.equal(raw[0][j], tier.modes[j].baseFront)
        } else if (j < 8) {
          const fastest = Math.min(...raw.map((x) => x[j] ?? Infinity))
          assert.equal(tier.modes[j - 4].sprint.bestAV ?? Infinity, fastest)
          assert.equal(value.passed ? value.value : Infinity, fastest)
        } else {
          const trial = tier.pressure[j - 8]
          assert.equal(value.turn, trial.bestTurn)
          assert.equal(value.value, trial.turnAV ?? trial.bestDamage)
          const key = (record: ReturnType<typeof readComparison>) =>
            record.passed ? [1, -record.turn!, -record.value] : [0, 0, record.value]
          for (const r of raw)
            assert.ok(comparePriority(key(value), key(readComparison(r, stage))) <= 0)
        }
      }
    }
  }
  assert.equal(count, picks.builds)
  assert.equal(seen.size, Object.values(rolePlans).flat().length)
})
test('1 场打出最佳就优先，不用平均通关 AV 或通关率改名次，也不混用上下半', () => {
  const trial = (bestTurn: number, turnAV: number, clear: number): Trial => ({
    bestTurn,
    turnAV,
    clear,
    zero: bestTurn === 0 ? 1 : 0,
    flawless: 0,
    wipe: 0,
    meanAV: turnAV + 100,
    bestAV: turnAV,
  })
  const rare = trial(1, 367, 1),
    steady = trial(1, 412, 6),
    zero = trial(0, 373, 1)
  assert.ok(comparePriority(racePriority(rare, true), racePriority(steady, true)) < 0)
  assert.ok(comparePriority(racePriority(rare, false), racePriority(steady, false)) < 0)
  assert.ok(comparePriority(racePriority(zero, true), racePriority(rare, true)) < 0)
  assert.deepEqual(racePriority(rare, true), racePriority({ ...rare, clear: 6, meanAV: 10 }, true))
  const mark = { ...scores.rows[0].tiers[0], pressure: [steady, rare] }
  assert.equal(bestRace(mark, -1, 'pressure').trial, rare)
  assert.equal(trialStage('pressure', -1, mark), pressureStages[1])
  const [moc, pf] = ['moc', 'pf'].map((mode) => seasonTargets.find((t) => t.mode === mode)!)
  const one = { score: 29000, bestTurn: 0, bestAV: 140, damage300: 1, sample: 1 }
  const two = { ...one, score: 39000, bestTurn: 1, bestAV: 201 }
  assert.ok(seasonOrder(moc, one, two) < 0)
  assert.ok(seasonOrder(pf, one, two) > 0)
})
test('水砂双欢愉、白厄三拐一和配装联动都进入候选', () => {
  for (const anchor of ['1409', '1414', '1217', '1507', '1512']) {
    const l = lineups.find((l) => l.team.join('/') === '1513/1504/1511/' + anchor)!
    assert.ok(l)
    const opts = teamOutfits(l, '极高')
    assert.ok(opts.some((p) => p['1504'] === 'support'))
    assert.ok(opts.some((p) => p['1513'] === 'diviner' && p['1504'] === 'support'))
  }
  assert.ok(lineups.some((l) => l.team[0] === '1408' && l.style === 'rush'))
  for (const id of ['tide-aeon-breeze', 'rush-phainon-sunday']) {
    const l = lineups.find((l) => l.id === id)!
    const c = rankedParty(l, 2, benchModes[0])
    const t = c.team.map(resolve),
      p = optimize(c, t)
    const mode = scores.rows.find((r) => r.id === id)!.tiers[2].modes[0]
    const n = mode.samples ?? benchSamples
    assert.ok(n > 0 && n <= benchSamples)
    const actual = Array.from({ length: n }, (_, i) => run(c, t, p, i, false).damage300)
    assert.equal(
      actual.reduce((s, x) => s + x, 0) / n,
      scores.rows.find((r) => r.id === id)!.tiers[2].modes[0].front,
    )
  }
})
test('四种最新赛期每个终局节点可复算最佳样本，实际增益、配装、最佳场和分支数都吻合', () => {
  assert.deepEqual(
    ['moc', 'pf', 'as', 'king'].map((m) => seasonTargets.filter((t) => t.mode === m).length),
    [3, 3, 3, 5],
  )
  for (const [j, target] of seasonTargets.entries()) {
    const d: SeasonSnapshot = read('season/' + target.id)
    assert.equal(d.version, version)
    assert.equal(d.id, target.id)
    assert.equal(d.samples, benchSamples)
    assert.equal(d.rows.length, 4)
    for (const [g, rows] of d.rows.entries()) {
      const paused = new Set(
        (seasonLife() ?? [])
          .filter((e) => e.mode === target.mode && e.tier === g && e.misses >= 3 && !e.review)
          .map((e) => e.id),
      )
      const active = lineups.filter((l) => !paused.has(l.id))
      assert.deepEqual(
        rows.map((r) => r.id),
        active.map((l) => l.id),
      )
      for (const [i, row] of rows.entries()) {
        const line = active[i]
        const choices = seasonChoices(target, line)
        const opts = teamOutfits(line, benchGrades[g])
        const occupations = new Set<string>()
        for (const variant of [row, ...(row.alternatives ?? [])]) {
          assert.equal(variant.id, row.id)
          assert.ok(choices.includes(variant.choice))
          const n: number = variant.samples ?? d.samples
          assert.ok(n > 0 && n <= d.samples)
          assert.ok(variant.sample >= 0 && variant.sample < n)
          assert.equal(variant.bestAV === null, variant.clear === 0)
          assert.ok(
            variant.clear <= n && variant.flawless <= variant.clear && variant.zero <= variant.clear,
          )
          assert.equal(variant.candidates, opts.length)
          assert.ok(
            opts.some((o) => sameOutfit(line.team, o, variant.roles)),
            line.id + '/' + target.id,
          )
          const ids = limitedCones(line, g, variant.roles)
          assert.equal(new Set(ids).size, ids.length)
          const key = ids.join('/')
          assert.ok(!occupations.has(key))
          occupations.add(key)
          if (variant !== row) assert.ok(variant.trials?.length)
          if (variant.trials) {
            assert.equal(variant.trials.length, n)
            assert.equal(variant.trials.filter((t) => t[2] !== null).length, variant.clear)
            assert.deepEqual(variant.trials[variant.sample].slice(0, 3), [
              variant.score,
              variant.bestTurn,
              variant.bestAV,
            ])
          }
        }
        if (j < 2) {
          const pressure = scores.rows.find((r) => r.id === line.id)!.tiers[g].pressure[j]
          assert.equal(pressure.bestTurn, row.bestTurn)
          assert.equal(pressure.turnAV, row.bestAV)
          assert.equal(pressure.clear, row.clear)
        }
      }
    }
    const g = j % 4
    if (!d.rows[g].length) continue
    const best = [...d.rows[g]].sort((a, b) => seasonOrder(target, a, b))[0]
    const l = lineups.find((v) => v.id === best.id)!
    const c = rankedParty(l, g, target.id)
    assert.deepEqual(
      c.team.map((m) => m.relicRole ?? 'main'),
      l.team.map((id) => best.roles[id] ?? 'main'),
    )
    assert.deepEqual(
      c.team.map(({ id, cone, rank }) => ({ id, cone, rank })),
      teamCones(l, g, best.roles),
    )
    assert.equal(c.encounter?.challengeChoice, best.choice)
    const t = c.team.map(resolve)
    const trace = run(c, t, optimize(c, t), best.sample, true)
    assert.equal(trace.combat!.clearAV, best.bestAV, target.id)
    assert.equal(trace.combat!.stageScore ?? null, best.score, target.id)
    assert.equal(trace.damage300, best.damage300, target.id)
  }
})
