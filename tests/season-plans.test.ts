import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { recommendSeason, summarizePlan } from '../src/engine/seasonPlans'
import { seasonTargets, type SeasonTarget } from '../src/engine/seasonTargets'
import { identity } from '../src/engine/model'
import type { SeasonSnapshot, SeasonRow, SeasonTrial } from '../src/engine/seasonRanking'
import { boardTiers } from '../src/engine/teamBench'

const targets = (m: string) => seasonTargets.filter((t) => t.mode === m)
const as = targets('as').slice(0, 2)
function item(id: string, ...scores: number[]): SeasonRow {
  const best = Math.max(...scores)
  const clear = scores.filter((s) => s >= 2000).length
  return {
    id,
    roles: {},
    score: best,
    samples: scores.length,
    clear,
    flawless: clear,
    candidates: 1,
    sample: scores.indexOf(best),
    zero: 0,
    damage300: 0,
    bestAV: best >= 2000 ? 4000 - best : null,
    bestTurn: null,
    trials: scores.map((s) => [s, null, s >= 2000 ? 4000 - s : null, 1]),
  }
}
function records(t: SeasonTarget, ...rows: SeasonRow[]): SeasonSnapshot {
  return { id: t.id, version: 'test', samples: 6, runs: 0, rows: [rows] }
}
test('一关让出欢愉队保留整组最优，选定后补齐另一关，不按关贪心', () => {
  const ds = [
    records(as[0], item('wolf-aha', 3900), item('cast-tribbie', 3800)),
    records(as[1], item('wolf-aha', 3900), item('ellen-dragon', 2200)),
  ]
  const plan = recommendSeason(as, ds, 0, 'rush')!
  assert.equal(plan.summary!.best.score, 7700)
  assert.equal(plan.picks[0].line.id, 'cast-tribbie')
  assert.equal(
    recommendSeason(as, ds, 0, 'rush', { [as[0].id]: 'wolf-aha' })!.summary!.best.score,
    6100,
  )
  assert.equal(
    recommendSeason(as, ds, 0, 'rush', { [as[0].id]: 'wolf-aha', [as[1].id]: 'wolf-aha' }),
    undefined,
  )
  assert.equal(recommendSeason(as, ds.reverse(), 0, 'rush'), undefined)
})
test('开拓者的两种命途也不能跨队，未保留的旧明细不拼接成整套得分', () => {
  const old = item('cast-tribbie', 3600, 3500)
  delete old.trials
  const ds = [records(as[0], item('wolf-mc', 3900)), records(as[1], item('cast-mem', 4000), old)]
  const plan = recommendSeason(as, ds, 0, 'rush')!
  assert.equal(plan.picks[1].line.id, 'cast-tribbie')
  assert.equal(plan.summary, undefined)
})
test('单份光锥冲突时选择实测替补，按同号成绩比较且不解析已剪枝配装', () => {
  const first = item('ellen-concert', 3900, 3600)
  const original = item('wolf-speed', 3999, 3999)
  const alternative = { ...item('wolf-speed', 3590, 3960), roles: { '@1409': '21054' } }
  original.alternatives = [alternative]
  let reads = 0
  const slower = {
    ...item('cast-tribbie', 2300, 2500),
    get roles() {
      reads++
      return {}
    },
  }
  const data = [records(as[0], first, slower), records(as[1], original)]
  for (const d of data) d.rows[3] = d.rows[0]
  for (const bias of ['rush', 'steady'] as const) {
    const plan = recommendSeason(as, data, 3, bias)!
    assert.equal(plan.picks[1].row, alternative)
    assert.ok(plan.picks[1].alternate)
    assert.ok(plan.picks[0].limited!.includes('24005'))
    assert.ok(!plan.picks[1].limited!.includes('24005'))
    assert.equal(plan.summary!.best.score, 7560)
  }
  assert.equal(reads, 0)
})
test('冲分仅合计同编号，稳定倾向优先有多次通关证据的方案', () => {
  const ds = [
    records(as[0], item('wolf-aha', 3800, 3400)),
    records(as[1], item('cast-tribbie', 3100, 4000), item('ellen-dragon', 3700, 1000)),
  ]
  const peak = recommendSeason(as, ds, 0, 'rush')!,
    stable = recommendSeason(as, ds, 0, 'steady')!
  assert.equal(peak.summary!.best.score, 7500)
  assert.equal(peak.summary!.wins, 1)
  assert.equal(stable.summary!.wins, 2)
  assert.equal(stable.summary!.best.score, 7400)
  assert.equal(stable.summary!.best.sample, 1)
  ds[1].rows[0] = [item('cast-tribbie', 4000), item('ellen-dragon', 3200, 3200)]
  assert.equal(recommendSeason(as, ds, 0, 'steady')!.picks[1].line.id, 'ellen-dragon')
})
test('同号全清优先于各关通过但成功恰好错开的组合，不能补齐缺失尾场', () => {
  const ds = [
    records(as[0], item('wolf-aha', 1200, 3700)),
    records(as[1], item('cast-tribbie', 3800, 1200), item('ellen-dragon', 1000, 3200)),
  ]
  for (const bias of ['rush', 'steady'] as const) {
    const plan = recommendSeason(as, ds, 0, bias)!
    assert.equal(plan.summary!.best.sample, 1)
    assert.equal(plan.summary!.wins, 1)
  }
  const summary = summarizePlan(as, [ds[0].rows[0][0].trials!, [[3450, null, 550, 1]]], 30)!
  assert.equal(summary.count, 1)
  assert.equal(summary.best.sample, 30)
  assert.equal(summary.wins, 0)
})
test('虚构合计达标可以未清场，末日要击杀。星启按对应玩法三星和棱彩线计数', () => {
  const pf = targets('pf')
  const leg: SeasonTrial[] = [
    [30000, null, null, 1],
    [33000, null, null, 1],
    [15000, null, null, 1],
  ]
  const summary = summarizePlan(pf, [leg, leg, leg])!
  assert.deepEqual([summary.wins, summary.hits, summary.prism], [3, 2, 1])
  assert.equal(summarizePlan(as, [[[3900, null, 100, 1]], [[1999, null, null, 1]]])!.wins, 0)
  const perf: SeasonTrial[] = [
    [3400, null, 600, 1],
    [3300, null, 700, 1],
  ]
  assert.equal(summarizePlan(targets('as'), [perf, perf, perf])!.prism, 1)
})
test('混沌按耗轮优先，分开无损与 0T，骑士按总星数和耗时，保留开场 0 AV', () => {
  const side: SeasonTrial[] = [
    [null, 0, 80, 1],
    [null, 1, 30, 1],
    [null, 0, 0, 0],
  ]
  const s = summarizePlan(targets('moc'), [side, side, side])!
  assert.deepEqual([s.wins, s.zero, s.hits, s.prism, s.best.av], [3, 2, 2, 2, 0])
  const knight: SeasonTrial[] = [
    [2, 0, 0, 0],
    [3, 1, 315, 1],
  ]
  const k = summarizePlan(targets('king').slice(0, 3), [knight, knight, knight])!
  assert.deepEqual([k.wins, k.hits, k.best.score, k.best.av], [2, 1, 9, 945])
})
test('四玩法、两倾向、四档均能从仓库快照找出身份互斥的阵容', () => {
  for (const mode of ['moc', 'pf', 'as', 'king']) {
    const n = targets(mode)
    const groups = mode === 'king' ? [n.slice(0, 3), [n[3]], [n[4]]] : [n.slice(0, 2), n]
    for (const group of groups) {
      const data = group.map((t) => JSON.parse(readFileSync('public/season/' + t.id + '.json', 'utf8')))
      for (const bias of ['rush', 'steady'] as const)
        for (const tier of boardTiers) {
          const plan = recommendSeason(group, data, tier, bias)!
          assert.equal(
            new Set(plan.picks.flatMap((p) => p.line.team.map(identity))).size,
            group.length * 4,
          )
          assert.deepEqual(
            plan.picks.map((p) => p.target.id),
            group.map((t) => t.id),
          )
        }
    }
  }
})
