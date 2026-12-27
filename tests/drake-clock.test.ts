import assert from 'node:assert/strict'
import test from 'node:test'
import { lineups } from '../src/engine/lineups'
import { benchGrades, buildParty } from '../src/engine/teamBench'
import { resolve } from '../src/engine/model'
import { stageSetup } from '../src/engine/stageSetup'
import { optimize, run } from '../src/engine/rotation'
import { seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
test('同刻结算中失去腾荒时，龙灵不会读失效的召唤者或抢占晴歌的时点', () => {
  const stage: SeasonTarget = { id: 'as-3022-4-2', mode: 'as', label: '下半', season: '领航冥茫' }
  for (const [id, g] of [
    ['archer-song', 2],
    ['voyage-fire', 1],
  ] as const) {
    const line = lineups.find((l) => l.id === id)!
    const c = stageSetup(
      buildParty(line, stage.id, benchGrades[g]),
      stage.id,
      seasonChoices(stage, line)[0],
    )
    const t = c.team.map(resolve),
      p = optimize(c, t)
    const a = run(c, t, p, 0, true),
      b = run(c, t, p, 0, false)
    assert.ok(Number.isFinite(a.damage300))
    assert.equal(a.damage300, b.damage300)
    assert.equal(a.combat!.clearAV, b.combat!.clearAV)
    assert.equal(a.combat!.stageScore, b.combat!.stageScore)
  }
})
