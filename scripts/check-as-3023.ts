// 复现 0.28.0 首页的三队分配。只读仓库随附的成绩，配装和公理在复核前固定。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { lineups } from '../src/engine/lineups'
import { character, identity, version } from '../src/engine/model'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'
import { getStage } from '../src/engine/stages'
import { benchSeed, boardTiers } from '../src/engine/teamBench'
import { shot } from './boardRound'

const teams = new Map(lineups.map((l) => [l.id, l]))
const stages = [1, 2, 3].map((n) => {
  const id = 'as-3023-4-' + n
  const data: SeasonSnapshot = JSON.parse(
    readFileSync(new URL(`../public/season/${id}.json`, import.meta.url), 'utf8'),
  )
  assert.equal(data.id, id)
  assert.equal(data.version, version)
  return data
})
assert.deepEqual(
  stages.map((s) => s.stamp),
  ['02b04a7d11bc', '8208c6927e3d', '268193265173'],
  '快照已经轮换，请在本例对应的历史提交中运行',
)

// 编号 0 至 5 留给榜单，6 至 29 用于探索分队。此处只统计此后的 24 组。
const samples = Array.from({ length: 24 }, (_, i) => i + 30)
const plans = [
  { ids: ['cast-tribbie', 'voyage-song', 'tide-aha'], replace: [0, 'luna-stream'] },
  { ids: ['tide-aeon-breeze', 'ellen-dragon', 'wolf-stream'], replace: [1, 'ellen-concert'] },
  { ids: ['cast-tribbie', 'ellen-dragon', 'rush-wolf-stream'], replace: [1, 'rush-ellen-spark'] },
  { ids: ['ellen-dragon', 'cast-poem', 'sparxie-aha'] },
] as const

function test(tier: number, index: number, id: string, rope?: 'main' | 'atk-rope') {
  const data = stages[index]
  const row = data.rows[tier].find((r) => r.id === id)
  const line = teams.get(id)
  assert.ok(row && line)
  const roles = rope ? { ...row.roles, '1514': rope } : row.roles
  const replay = (sample: number) => shot(line, tier, roles, data.id, sample, row.choice)
  if (!rope) {
    const preview = replay(row.sample)
    assert.equal(preview.score, row.score)
    assert.equal(preview.bestAV, row.bestAV)
  }
  const runs = samples.map(replay)
  return {
    id,
    stage: data.id,
    team: line.team.map((m) => character(m).name),
    buff: getStage(data.id)!.choices!.find((c) => c.key === row.choice)!.name,
    roles,
    preview: rope ? undefined : row.score,
    wipes: runs.filter((r) => r.wipe && r.bestAV === null).length,
    clear: runs.filter((r) => r.bestAV !== null).length,
    points: runs.map((r) => {
      assert.ok(r.score !== null)
      return r.score
    }),
    failed: runs.filter((r) => r.bestAV === null).map((r) => r.sample),
  }
}

function summarize(picks: ReturnType<typeof test>[]) {
  const ids = picks.flatMap((p) => teams.get(p.id)!.team.map(identity))
  assert.equal(new Set(ids).size, 12)
  const totals = samples.map((_, i) => picks.reduce((sum, p) => sum + p.points[i], 0))
  const cleared = totals.filter((_, i) => picks.every((p) => !p.failed.includes(samples[i])))
  return {
    bestClear: cleared.length ? Math.max(...cleared) : null,
    cleared: cleared.length,
    threeStars: cleared.filter((v) => v >= 9900).length,
    prismatic: cleared.filter((v) => v >= 10200).length,
    totals,
  }
}

const results = plans.map((plan, i) => {
  const tier = boardTiers[i]
  const picks = plan.ids.map((id, index) => test(tier, index, id))
  const result = { tier, picks, ...summarize(picks) }
  if (!('replace' in plan)) return result
  const [index, id] = plan.replace
  const alternative = test(tier, index, id)
  const changed = picks.slice()
  changed[index] = alternative
  const comparison = { alternative, ...summarize(changed) }
  if (tier !== 1) return { ...result, comparison }

  // 两支高配艾莲队在快照里胜出的绳子不同。交叉再试另一种绳，固定各自的队友和公理。
  assert.equal(picks[index].roles['1514'], 'atk-rope')
  assert.equal(alternative.roles['1514'] ?? 'main', 'main')
  assert.equal(alternative.buff, picks[index].buff)
  const crossChecks = [
    test(tier, index, picks[index].id, 'main'),
    test(tier, index, alternative.id, 'atk-rope'),
  ].map((node) => {
    const trio = picks.slice()
    trio[index] = node
    return { node, ...summarize(trio) }
  })
  return { ...result, comparison, crossChecks }
})
console.log(
  JSON.stringify(
    { version, seed: benchSeed, stamps: stages.map((s) => s.stamp), samples, results },
    null,
    2,
  ),
)
