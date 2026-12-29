import assert from 'node:assert/strict'
import test from 'node:test'
import { type Shot, type shot, pilotCount } from '../scripts/boardRound'
import { admission, discoveryRunLimit, verifyDiscovery } from '../scripts/discoveryVerify'
import { lineupById } from '../src/engine/lineups'
import { propose } from '../scripts/scoutGroups'
import { sameOutfit, teamOutfits } from '../src/engine/benchKits'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { limitedCones } from '../src/engine/stock'
import { version } from '../src/engine/model'

const target = seasonTargets.find((t) => t.mode === 'as')!
const half = seasonTargets.find((t) => t.mode === 'moc')!
const line = propose(['1506', '1502', '1511', '1104'])
const grade = 1
const as = (sample: number, score: number): Shot => ({
  sample,
  score,
  bestAV: score < 2000 ? null : 4000 - score,
  bestTurn: null,
  intact: true,
  wipe: false,
  kills: 1,
  damage300: score * 100,
})
function prior(id: string, score: number): SeasonRow {
  return {
    id,
    roles: {},
    sample: 0,
    score,
    bestAV: 4000 - score,
    bestTurn: null,
    damage300: 100,
    clear: 6,
    zero: 0,
    flawless: 6,
    candidates: 1,
    trials: Array.from({ length: 6 }, () => [score, null, 4000 - score, 1]),
  }
}
function history(rows: SeasonRow[], tier = grade, id = target.id): SeasonSnapshot {
  return {
    id,
    version,
    runs: 0,
    samples: benchSamples,
    rows: benchGrades.map((_, g) => (g === tier ? rows : [])),
  }
}
const stable =
  (score: number): typeof shot =>
  (_l, _g, _o, _stage, sample) =>
    as(sample, score)
const closest = prior('wolf-aha', 3650)
const other = prior('cast-tribbie', 3800)
const request = { line, target, tier: grade, history: history([other, closest]) }

test('发布复核跳过队伍自己，虚构同为满分时明确比较清场 AV', () => {
  const pf = seasonTargets.find((t) => t.mode === 'pf')!
  const known = lineupById.get('wolf-aha')!
  const perfect = (id: string, av: number): SeasonRow => ({
    ...prior(id, 40000),
    bestAV: av,
    trials: Array.from({ length: benchSamples }, () => [40000, null, av, 1]),
  })
  const own = perfect(known.id, 147)
  const input = {
    line: known,
    target: pf,
    tier: grade,
    history: history([own, perfect('wolf-duo', 182)], grade, pf.id),
  }
  const review = admission(input, own)
  assert.ok(review.qualified)
  assert.equal(review.reference?.id, 'wolf-duo')
  assert.equal(review.reason, '同分提速 · 明显快于近似打法')
  const duplicate = admission({ ...input, line: propose(['1502', '1511', '1503', '1506']) }, own)
  assert.ok(!duplicate.qualified)
})

test('单节点复测只用正式 0 至 5 号样本，先选配装再比增益，记录与实测对应', () => {
  const kits = teamOutfits(line, benchGrades[grade])
  const choices = seasonChoices(target, line)
  assert.ok(kits.length > 1 && choices.length > 1)
  const runs = new Set<string>()
  const simulate: typeof shot = (l, g, o, node, sample, choice, optimistic, rescue, boost) => {
    assert.equal(l, line)
    assert.equal(g, grade)
    assert.equal(node, target.id)
    assert.equal(optimistic, false)
    assert.equal(rescue, undefined)
    assert.equal(boost, undefined)
    const k = kits.findIndex((other) => sameOutfit(line.team, other, o))
    const b = choices.indexOf(choice)
    assert.ok(k >= 0 && b >= 0 && sample >= 0 && sample < benchSamples)
    const key = [k, b, sample].join('/')
    assert.ok(!runs.has(key))
    runs.add(key)
    return as(sample, k === 1 ? (b === 1 ? (sample === 4 ? 3890 : 3800) : 3700) : 3500)
  }
  const result = verifyDiscovery(request, simulate)
  assert.equal(result.runs, pilotCount * (kits.length + choices.length - 1) + benchSamples - pilotCount)
  assert.equal(result.runs, runs.size)
  assert.ok(result.qualified)
  assert.equal(result.reference?.id, closest.id)
  assert.deepEqual(result.row.roles, kits[1])
  assert.equal(result.row.choice, choices[1])
  assert.equal(result.row.sample, 4)
  assert.equal(result.row.score, 3890)
  assert.deepEqual(result.row.trials?.[4], [3890, null, 110, 1])
  assert.equal(result.row.clear, 6)
})

test('定向建议按真实样本重新竞争，未覆盖组合增加六场，已有初测只补四场', () => {
  const kits = teamOutfits(line, benchGrades[grade])
  const choices = seasonChoices(target, line)
  const suggestion = { roles: kits[1], choice: choices[1] }
  const simulate: typeof shot = (_l, _g, o, _node, sample, choice) =>
    as(
      sample,
      sameOutfit(line.team, o, suggestion.roles) && choice === suggestion.choice && sample === 5
        ? 3950
        : 3550,
    )
  const base = verifyDiscovery(request, simulate)
  const result = verifyDiscovery({ ...request, suggestion }, simulate)
  assert.equal(result.runs, base.runs + 6)
  assert.equal(discoveryRunLimit(line, grade, target), result.runs)
  assert.equal(result.row.score, 3950)
  assert.equal(result.row.sample, 5)
  assert.equal(result.row.choice, choices[1])
  assert.deepEqual(result.row.roles, suggestion.roles)
  assert.equal(
    verifyDiscovery({ ...request, suggestion: { roles: kits[1] } }, simulate).runs,
    base.runs + 4,
  )
  assert.equal(
    verifyDiscovery({ ...request, suggestion: { roles: kits[0] } }, simulate).runs,
    base.runs,
  )
})

test('混沌上下半每套完整六场，按耗轮优先，保留不同单件光锥占用的实测方案', () => {
  const tier = 3
  const team = propose(['1506', '1502', '1511', '1503'])
  const kits = teamOutfits(team, benchGrades[tier])
  const signatures = new Set(kits.map((o) => limitedCones(team, tier, o).join('/')))
  assert.ok(signatures.size > 1)
  const result = verifyDiscovery(
    { line: team, target: half, tier, history: history([], tier, half.id) },
    (_l, _g, o, node, sample) => {
      assert.equal(node, half.id)
      const win = sample === 4 && sameOutfit(team.team, o, kits[1])
      return { ...as(sample, 3700), bestTurn: win ? 0 : 1, bestAV: win ? 210 : 165, score: null }
    },
  )
  assert.equal(result.runs, kits.length * benchSamples)
  assert.equal(discoveryRunLimit(team, tier, half), result.runs)
  assert.equal(result.row.sample, 4)
  assert.equal(result.row.zero, 1)
  assert.equal(result.row.bestAV, 210)
  const records = [result.row, ...(result.row.alternatives ?? [])]
  assert.equal(records.length, signatures.size)
  assert.deepEqual(new Set(records.map((r) => limitedCones(team, tier, r.roles).join('/'))), signatures)
  for (const r of records) assert.equal(r.trials?.length, 6)
  assert.ok(!result.qualified)
})

test('预留场次只补未跑的样本，单配装或单增益不重复预留整组', () => {
  const third = seasonTargets.find((t) => t.mode === 'moc' && t.id.endsWith('-third'))!
  const single = propose(['1104', '1105', '1106', '1108'])
  const tier = benchGrades.indexOf('极高')
  for (const [team, node] of [
    [single, third],
    [single, target],
    [line, third],
  ] as const) {
    const kits = teamOutfits(team, benchGrades[tier])
    const choices = seasonChoices(node, team)
    assert.equal(kits.length === 1, team === single)
    assert.equal(choices.length === 1, node === third)
    const suggestion = { roles: kits.at(-1)!, choice: choices.at(-1) }
    const result = verifyDiscovery(
      { line: team, tier, target: node, history: history([], tier, node.id), suggestion },
      (_l, _g, _o, _node, sample) =>
        node === third ? { ...as(sample, 3700), score: null, bestTurn: 1 } : as(sample, 3700),
    )
    assert.equal(discoveryRunLimit(team, tier, node), result.runs)
  }
})

test('达标不给自动入围，近似打法比较不受其他体系的最高分或未完成行干扰', () => {
  const rows = [other, closest, { ...prior('wolf-duo', 3970), pending: true }]
  const review = (score: number) =>
    verifyDiscovery({ ...request, history: history(rows) }, stable(score))
  assert.ok(!review(3200).qualified)
  assert.ok(!review(3655).qualified)
  assert.equal(review(3655).reference?.id, closest.id)
  assert.ok(review(3720).qualified)
  assert.ok(
    !verifyDiscovery({ ...request, line: propose(['1511', '1503', '1502', '1506']) }, stable(3900))
      .qualified,
  )
  const low = verifyDiscovery({ ...request, tier: 0, history: history(rows, 0) }, stable(3590))
  assert.ok(low.qualified)
  assert.match(low.reason, /低配/)
  const hot = verifyDiscovery(
    { ...request, history: history([other, closest, prior('wolf-duo', 3700)]) },
    stable(3590),
  )
  assert.ok(hot.qualified)
  assert.match(hot.reason, /真珠/)
})

test('未验证的建议、错关历史与带乐观标记或错号的场次均不能发布', () => {
  assert.throws(() =>
    verifyDiscovery({ ...request, history: history([], grade, half.id) }, stable(3800)),
  )
  assert.throws(() =>
    verifyDiscovery({ ...request, suggestion: { roles: {}, choice: 'unknown' } }, stable(3800)),
  )
  assert.throws(() => verifyDiscovery(request, () => as(730000, 3900)))
  assert.throws(() =>
    verifyDiscovery(request, (_l, _g, _o, _node, sample) => ({
      ...as(sample, 3950),
      survivalDebt: { peak: 20, remaining: 15, limit: 100, exceeded: false },
    })),
  )
  assert.throws(() =>
    verifyDiscovery(request, (_l, _g, _o, _node, sample) => ({ ...as(sample, 3950), bossLeft: 0 })),
  )
})
