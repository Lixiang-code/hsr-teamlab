import test from 'node:test'
import assert from 'node:assert/strict'
import {
  checkBench,
  checkRelease,
  checkSeason,
  parseReplayOptions,
  replay,
} from '../scripts/board-replay-check'
import { outputStats, sprintTrial, trialSeries } from '../scripts/boardAggregate'
import { shot, type Shot } from '../scripts/boardRound'
import { lineupById } from '../src/engine/lineups'
import { highBudgetRule, type BoardManifest } from '../src/engine/liveBoard'
import { version } from '../src/engine/model'
import { seasonChoices, seasonTargets } from '../src/engine/seasonTargets'
import { stageSetup } from '../src/engine/stageSetup'
import { benchSamples, buildParty, type TierMark } from '../src/engine/teamBench'

test('拒绝落后发布、待测、覆盖缺失和空分片参数', () => {
  const m: BoardManifest = {
    active: true,
    version,
    revision: '1798593455540-0b6a0eb9',
    stamp: 'new',
    budgetRule: highBudgetRule,
    publishedAt: 0,
    state: 'done',
    kind: 'full',
    completed: 10,
    total: 10,
    covered: 4,
    expected: 4,
    errors: 0,
    round: 5,
    kit: 1,
  }
  checkRelease(m)
  for (const patch of [
    { budget: true },
    { completed: 9 },
    { covered: 3 },
    { errors: 1 },
    { tacticMismatch: 1 },
    { warehouseStale: 1 },
    { revision: '../test' },
  ])
    assert.throws(() => checkRelease({ ...m, ...patch }))
  assert.equal(parseReplayOptions([]).mode, 'full')
  assert.equal(parseReplayOptions(['--shard', '1', '--shards', '2']).shard, 1)
  for (const args of [
    ['--shard', '0'],
    ['--shards', '1', '--shard', '1'],
    ['--quick', '--check-only'],
  ])
    assert.throws(() => parseReplayOptions(args))
})

function samples(): Shot[] {
  return Array.from({ length: benchSamples }, (_, i) => ({
    sample: i,
    damage300: 100 + i,
    score: null,
    bestAV: null,
    bestTurn: null,
    intact: true,
    wipe: false,
    kills: 0,
    limit: 1000,
    progress: 0.5 + i / 100,
    role: [100 + i, 0, 0, 0, 0, i, 0, 0, 100 + i, null],
  }))
}
test('输出均伤和速通未过用全部样本的角色贡献，已过只取最快样本号', () => {
  const shots = samples()
  const mean = { damage: [102.5, 0, 0, 0], protect: [0, 2.5, 0, 0], samples: 6, total: 102.5 }
  const m: TierMark = {
    score: 0,
    marks: [],
    pressure: [],
    modes: [{ ...outputStats(shots), sprint: sprintTrial(shots) }],
    roles: [mean, null, null, null, mean],
  }
  checkBench(m, 0, shots)
  checkBench(m, 4, shots)
  for (const i of [3, 4]) Object.assign(shots[i], { bestAV: 200, progress: 1 })
  m.modes[0].sprint = sprintTrial(shots)
  assert.throws(() => checkBench(m, 4, shots))
  m.roles![4] = { damage: [103, 0, 0, 0], protect: [0, 3, 0, 0], best: true, samples: 1, total: 103 }
  checkBench(m, 4, shots)
  m.modes[0].sprint.sample = 4
  assert.throws(() => checkBench(m, 4, shots))
  m.modes[0].front++
  assert.throws(() => checkBench(m, 0, shots))
})

test('实关核对六场通关序列、最佳场和存活，初筛两场只允许作为备选', () => {
  const t = seasonTargets[0]
  const shots = samples()
  Object.assign(shots[2], { bestAV: 125, bestTurn: 0 })
  const r = {
    id: 'a',
    roles: {},
    candidates: 1,
    sample: 2,
    bestAV: 125,
    bestTurn: 0,
    score: null,
    damage300: 102,
    clear: 1,
    flawless: 1,
    zero: 1,
    ...trialSeries(shots),
  }
  checkSeason(t, r, true, shots)
  assert.throws(() => checkSeason(t, { ...r, pending: true }, true))
  assert.throws(() => checkSeason(t, { ...r, damage300: 200 }, true, shots))
  const two = shots.slice(0, 2)
  const s = {
    ...r,
    sample: 1,
    bestAV: null,
    bestTurn: null,
    damage300: 101,
    clear: 0,
    flawless: 0,
    zero: 0,
    samples: 2,
    ...trialSeries(two),
  }
  checkSeason(t, s, false, two)
  assert.throws(() => checkSeason(t, s, true, two))
  shots[0].intact = false
  assert.throws(() => checkSeason(t, r, true, shots))
})

test('实关从榜单配置还原增益、顶配仓库技和操作，同号独立跑与正式计算一致', () => {
  const t = seasonTargets.find((t) => t.id === 'as-3023-4-3')!
  const line = lineupById.get('ellen-breeze')!
  const choice = seasonChoices(t, line)[0]
  const c = stageSetup(buildParty(line, t.id, '极高'), t.id, choice)
  c.warehouse = { moon: true, wall: true, aha: 0 }
  c.tactic = {
    stage: t.id,
    v: 1,
    team: line.team,
    choice,
    aim: 'center',
    hold: [],
    window: 'none',
    at: 1,
  }
  const official = shot(line, 2, {}, t.id, 0, choice, false, undefined, undefined, undefined, {
    choice: c.warehouse,
    tactic: c.tactic,
    seen: new Set(),
  })
  assert.deepEqual(replay(c, t.id, 1)[0], { ...official, role: undefined })
  c.tactic.choice = 'invalid'
  assert.throws(() => replay(c, t.id, 1))
})
