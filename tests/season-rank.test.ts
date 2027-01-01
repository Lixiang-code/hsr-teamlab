import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import before from './fixtures/pre-high-budget.json'
import energy from './fixtures/pre-tactics.json'
import { checkBoardReplay, checkWarehouseReplay } from './fixtures/checkBoardReplay'
import { battleSchema, isolatedShot } from '../scripts/boardRound'
import { outputStats, race, sprintTrial } from '../scripts/boardAggregate'
import { version, resolve, identity } from '../src/engine/model'
import { lineups } from '../src/engine/lineups'
import { rolePlans } from '../src/engine/relicPlans'
import { baseOutfits, sameOutfit, teamOutfits } from '../src/engine/benchKits'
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
  rankedWarehouse,
  validateOrderPlans,
  type SeasonIndex,
  kitIndex,
  fitStages,
  picks,
  readComparison,
} from '../src/engine/benchWinners'
import { bestRace, comparePriority, racePriority, trialStage } from '../src/engine/rush'
import { isRetired } from '../src/engine/seasonLife'
import { seasonTargets, seasonChoices } from '../src/engine/seasonTargets'
import { type SeasonSnapshot, seasonOrder } from '../src/engine/seasonRanking'
import { optimize, run } from '../src/engine/rotation'

const read = (file: string) =>
  JSON.parse(readFileSync(new URL('../public/' + file + '.json', import.meta.url), 'utf8'))
const season = JSON.parse(
  readFileSync(new URL('../src/engine/seasonPicks.json', import.meta.url), 'utf8'),
) as SeasonIndex
const scores: BenchData = read('team-scores')
const details: { stamp: string; scores: Record<string, ((number | null)[] | null)[][]> } =
  read('outfit-scores')

// 随包成绩可能来自高配分金前。仅接受完整旧前缀或整套新快照，不能混用新旧下标。
function publishedFits(l: (typeof lineups)[number], g: number, count: number) {
  const options = teamOutfits(l, benchGrades[g])
  if (g !== 1 || options.length === count) return options
  const base = baseOutfits(l, '高')
  assert.equal(count, base.length)
  assert.deepEqual(options.slice(0, count), base)
  return base
}
test('随包正式分支覆盖。十个环境各自优选，并能回载同一配装', () => {
  assert.equal(scores.stamp, picks.stamp)
  assert.equal(details.stamp, picks.stamp)
  validateOrderPlans(lineups, season)
  const seen = new Set<string>()
  let count = 0
  for (const [i, l] of lineups.entries()) {
    const row = scores.rows[i]
    assert.equal(row.id, l.id)
    assert.equal(new Set(l.team.map(identity)).size, 4)
    for (const [g, grade] of benchGrades.entries()) {
      const slots = details.scores[l.id][g]
      const options = publishedFits(l, g, slots.length)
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
          (roles.$survival ?? '') +
          (roles.$order ?? ''),
      )
      assert.equal(keys.length, new Set(keys).size)
      assert.equal(keys[0], l.team.map((id) => l.roles?.[id] ?? 'main').join('/'))
      const tier = row.tiers[g]
      for (const [j, stage] of fitStages.entries()) {
        // 常规榜明细保留自动战斗列，实关手法的获胜索引单独核对。
        const tactic = season.tactics?.[stage]?.[l.id + '/' + g]
        const warehouse = rankedWarehouse(l.id, g, stage)
        if (warehouse) assert.equal(grade, '极高')
        const k = picks.picks[l.id][g][j]
        if (!tactic) assert.equal(kitIndex(l.id, g, stage), k)
        assert.ok(k >= 0 && k < options.length)
        const best = slots[k]
        assert.ok(best)
        const value = readComparison(best, stage)
        // 顶配只复测已选方案的仓库技。若结果偏离原列最优值，独立回放开关两种条件。
        const replay = (enabled: boolean) =>
          Array.from({ length: benchSamples }, (_, sample) =>
            isolatedShot(
              l,
              g,
              options[k],
              stage,
              sample,
              undefined,
              false,
              undefined,
              undefined,
              undefined,
              warehouse && enabled ? { choice: warehouse, seen: new Set() } : undefined,
            ),
          )
        const keyForReplay = `${l.id}/${g}/${stage}`
        if (j < 4) {
          const bestFront = Math.max(...raw.map((x) => x[j]!))
          const base = tier.modes[j].baseFront
          assert.equal(value.value, tier.modes[j].front)
          if (warehouse && (value.value < bestFront || (k === 0 && value.value !== base))) {
            const prior: number = checkWarehouseReplay(
              scores.stamp,
              keyForReplay,
              value.value,
              outputStats(replay(false)).front,
              outputStats(replay(true)).front,
            )
            assert.ok(prior >= Math.max(...slots.map((x, i) => (i === k ? 0 : (x?.[j] ?? 0)))))
            if (k === 0) assert.equal(base, prior)
          } else assert.equal(value.value, bestFront)
          if (!warehouse || k !== 0) assert.equal(raw[0][j], base)
        } else if (j < 8) {
          const fastest = tier.modes[j - 4].sprint.bestAV ?? Infinity
          const first = Math.min(...raw.map((x) => x[j] ?? Infinity))
          if (warehouse && fastest > first) {
            const prior = checkWarehouseReplay(
              scores.stamp,
              keyForReplay,
              tier.modes[j - 4].sprint,
              sprintTrial(replay(false)),
              sprintTrial(replay(true)),
            )
            assert.ok((prior.bestAV ?? Infinity) <= first)
          } else assert.equal(fastest, first)
          assert.equal(value.passed ? value.value : Infinity, fastest)
        } else {
          const trial = tier.pressure[j - 8]
          // 顶配手法和仓库技同时生效时，摘要来自下方实关，基础明细仍保留原成绩。
          if (!warehouse || !tactic) {
            assert.equal(value.turn, trial.bestTurn)
            assert.equal(value.value, trial.turnAV ?? trial.bestDamage)
          }
          const key = (record: ReturnType<typeof readComparison>) =>
            record.passed ? [1, -record.turn!, -record.value, 0] : [0, 0, 0, record.value]
          const ahead = raw.filter(
            (r) => comparePriority(key(value), key(readComparison(r, stage))) > 0,
          )
          if (warehouse && !tactic && ahead.length) {
            const prior = checkWarehouseReplay(
              scores.stamp,
              keyForReplay,
              trial,
              race(replay(false), true),
              race(replay(true), true),
            )
            for (const r of ahead)
              assert.ok(comparePriority(racePriority(prior, true), key(readComparison(r, stage))) <= 0)
          } else assert.equal(ahead.length, 0)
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
    checkBoardReplay(
      scores.stamp,
      `candidates/${id}/2/${benchModes[0]}/${n}`,
      mode.front,
      actual.reduce((s, x) => s + x, 0) / n,
    )
  }
})
test('逐节点核对上榜配装、最佳场与分支数，分金不得改变相同战斗规则的既有回放', () => {
  assert.deepEqual(
    ['moc', 'pf', 'as', 'king'].map((m) => seasonTargets.filter((t) => t.mode === m).length),
    [3, 3, 3, 5],
  )
  for (const [j, target] of seasonTargets.entries()) {
    const d: SeasonSnapshot = read('season/' + target.id)
    assert.equal(d.version, version)
    assert.equal(d.id, target.id)
    assert.equal(d.stamp, season.stamps?.[target.id])
    assert.equal(d.samples, benchSamples)
    assert.equal(d.rows.length, 4)
    for (const [g, rows] of d.rows.entries()) {
      const paused = new Set(
        (seasonLife() ?? [])
          .filter((e) => e.mode === target.mode && e.tier === g && isRetired(e))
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
        // 调速是在基础候选中胜出后追加的局部复测。实关的候选数不含调速。
        const base = publishedFits({ ...line, orders: undefined }, g, row.candidates)
        const opts = line.orders ? teamOutfits(line, benchGrades[g]) : base
        assert.equal(row.candidates, base.length)
        assert.deepEqual(row.tactic, season.tactics?.[target.id]?.[row.id + '/' + g])
        assert.deepEqual(row.warehouse, rankedWarehouse(line.id, g, target.id))
        const k = kitIndex(line.id, g, target.id)
        assert.ok(opts[k] && sameOutfit(line.team, opts[k], row.roles))
        assert.deepEqual(season.targets[target.id][g][season.ids.indexOf(row.id)], [
          k,
          row.choice ?? null,
        ])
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
          // 操作优化可能把原配对照同时保留为光锥备选，此时只计原配的候选数。
          if (variant.candidates !== base.length) {
            assert.ok(
              variant !== row && row.paired && sameOutfit(line.team, variant.roles, row.paired.roles),
            )
            assert.equal(variant.candidates, row.paired.candidates)
            assert.equal(variant.candidates, baseOutfits(line, benchGrades[g]).length)
          }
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
        if (j < 2 && (!row.tactic || row.warehouse)) {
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
    const recorded = [best.bestAV, best.score, best.damage300]
    const replay = [trace.combat!.clearAV, trace.combat!.stageScore ?? null, trace.damage300]
    const replayKey = `node/${best.id}/${g}/${target.id}/${best.sample}`
    // 旧榜是 board-1 规则。仅在该固定快照与 board-2 的组合下，分别验证旧成绩和
    // 分金变更之前 0541efe 的逐关回放，不修改榜单或把新引擎结果冒充原始记录。
    // 在 84a9600 的隔离副本回放。旧榜仅以下三个含晴歌的样本受首战技回能变更影响。
    const changed = energy.nodes.find((x) => x.stage === target.id)
    if (changed && scores.stamp === energy.stamp && battleSchema === energy.engine) {
      assert.equal(d.replay?.engine ?? null, changed.engine)
      assert.deepEqual(
        {
          stage: target.id,
          id: best.id,
          tier: g,
          sample: best.sample,
          record: recorded,
          replay,
          engine: d.replay?.engine ?? null,
        },
        changed,
      )
    } else if (d.replay) {
      assert.equal(d.replay.engine, battleSchema)
      checkBoardReplay(scores.stamp, replayKey, recorded, replay)
    } else if (scores.stamp === before.stamp && battleSchema === before.engine) {
      const previous = before.nodes.find((x) => x.stage === target.id)
      assert.ok(previous, target.id)
      assert.deepEqual(
        { stage: target.id, id: best.id, tier: g, sample: best.sample, record: recorded, replay },
        previous,
      )
    } else checkBoardReplay(scores.stamp, replayKey, recorded, replay)
  }
})
