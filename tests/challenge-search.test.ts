import assert from 'node:assert/strict'
import test from 'node:test'
import { searchChallenge, challengeSeconds } from '../src/engine/challengeSearch'
import { lineupById } from '../src/engine/lineups'
import { buildParty } from '../src/engine/teamBench'
import { resolve } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { computeTrial } from '../src/engine/clientTrials'
import { outfitDifference } from '../src/engine/outfitStudy'
import { BudgetTooShort } from '../src/engine/budget'

const party = () => buildParty(lineupById.get('cast-mem')!, 'as-3023-4-1', '中')
test('批量保留角色和光锥，隔离初筛样本，推荐与原配同号复测，战报可按所选操作复现', async () => {
  const c = party()
  const original = structuredClone(c)
  const offsets: number[] = []
  const phases = new Set<string>()
  let stop = false,
    alternate = false
  const result = await searchChallenge(c, 60, {
    started: performance.now(),
    parallel: 2,
    dispatch: async (task) => {
      assert.equal(task.kind, 'samples')
      offsets.push(task.start)
      if (
        task.config.team.some(
          (m, i) => m.relicFit?.mains[1] !== c.team[i].relicFit?.mains[1] && m.relicFit?.packed,
        )
      )
        alternate = true
      assert.deepEqual(
        task.config.team.map((m) => [m.id, m.cone, m.rank, m.eidolon, m.relicFit?.grade]),
        c.team.map((m) => [m.id, m.cone, m.rank, m.eidolon, m.relicFit?.grade]),
      )
      return computeTrial(task)
    },
    progress: (p) => {
      phases.add(p.phase)
      if (p.phase === '复测' && (p.best?.n ?? 0) >= 4) stop = true
    },
    stop: () => stop,
  })
  assert.deepEqual(c, original)
  assert.equal(result.stopped, true)
  assert.ok(alternate, '应按原培养预算真实重配速度鞋')
  assert.deepEqual([...phases], ['原配测试', '配装与排轴', '手法搜索', '复测'])
  assert.ok(offsets.some((n) => n >= 10000))
  assert.ok(offsets.filter((n) => n === 0).length >= 2)
  const { winner, config, analysis } = result
  assert.equal(result.original.n, winner.n)
  assert.equal(analysis.report.n, winner.n)
  assert.equal(config.samples, winner.n)
  assert.ok(outfitDifference(winner, result.original, 'best').delta >= 0)
  const replay = run(config, config.team.map(resolve), analysis.report.policy, winner.sample, true)
  assert.equal(replay.combat?.stageScore, winner.best.score)
  assert.equal(replay.combat?.clearAV ?? null, winner.best.clear)
  assert.ok(Math.abs(replay.damage300 - winner.best.damage300) < 0.001)
})
test('复测中途超时整轮不计，短预算和提前结束都能交还完整原配样本', async () => {
  assert.deepEqual(challengeSeconds, [1, 2, 3, 5, 8, 15, 30, 60])
  const c = party()
  const early = await searchChallenge(c, 1, { started: performance.now(), stop: () => true })
  assert.equal(early.analysis.report.n, 2)
  assert.equal(early.improved, false)
  const answer = await searchChallenge(c, 60, {
    started: performance.now(),
    dispatch: async (t) => {
      if (t.kind === 'samples' && t.start === 2) throw new BudgetTooShort()
      return computeTrial(t)
    },
  })
  assert.equal(answer.original.n, 2)
  assert.equal(answer.analysis.report.n, 2)
  await assert.rejects(() => searchChallenge(c, 61, { started: performance.now() }), /预算/)
})
