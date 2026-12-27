import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  around,
  firstChange,
  previewAt,
  newSpeeds,
  bestSingle,
  type SpeedPoint,
} from '../src/ui/speedPlan'
import { previewScan } from '../src/engine/speedGrid'
import { lineups } from '../src/engine/lineups'
import { buildParty } from '../src/engine/teamBench'
import { configSchema, resolve } from '../src/engine/model'
const wolf = buildParty(lineups.find((l) => l.id === 'wolf-aha')!)
test('所有推荐队伍的默认调速范围都包含当前装备的原始小数，不会落在固定基础值以下', () => {
  for (const line of lineups) {
    const cfg = buildParty(line)
    for (let i = 0; i < 4; i++) {
      const g = previewScan(cfg, around(cfg, i, 10))
      assert.ok(g.count > 1 && g.count <= 21 && g.includesCurrent)
      assert.ok(g.speeds.every((v) => v >= g.min && v <= g.max))
      assert.equal(g.rawSpeeds[g.speeds.indexOf(g.current)], cfg.team[i].spd)
    }
  }
})
test('银狼录入值 205.45，先比较上下各 10 速，预览能定位首个增加一次自然行动的整数调整档', () => {
  const current = resolve(wolf.team[0]).spd
  const g = previewScan(wolf, around(wolf, 0, 10))
  assert.equal(g.speeds[10], current)
  assert.equal(firstChange(wolf, 0, 1, g.speeds, 'turns'), undefined)
  const ext = previewScan(wolf, around(wolf, 0, 50))
  const target = firstChange(wolf, 0, 1, ext.speeds, 'turns')!
  assert.ok(Math.abs(target - current - 27) < 1e-6)
  assert.equal(previewAt(wolf, 0, current)[0].schedule.length, 6)
  assert.equal(previewAt(wolf, 0, target - 1)[0].schedule.length, 6)
  assert.equal(previewAt(wolf, 0, target)[0].schedule.length, 7)
  assert.ok(previewAt(wolf, 0, target)[0].schedule.every((t) => t < 300))
})
test('新方案只改实际调过的成员，原始配装用于比较', () => {
  const original = structuredClone(wolf)
  const next = newSpeeds(wolf, [
    { slot: 0, raw: wolf.team[0].spd + 1 },
    { slot: 1, raw: wolf.team[1].spd },
  ])
  assert.deepEqual(original, wolf)
  assert.deepEqual(wolf.team.slice(1), next.slice(1))
  assert.equal(next[0].relicFit, undefined)
  assert.equal(next[0].eidolon, wolf.team[0].eidolon)
  assert.equal(next[0].cone, wolf.team[0].cone)
  assert.ok(configSchema.safeParse({ ...wolf, team: next }).success)
})
const point = (spd: number, damage300: number, order: number | null, turns: number): SpeedPoint => ({
  spd,
  raw: spd,
  score: 0,
  damage300,
  stageScore: null,
  winRate: 0,
  aliveRate: 1,
  clearAV: null,
  turns,
  base: 1,
  first: 20,
  last: 20,
  firstRate: [null, order, null, null],
})
test('单人区分出手目标与伤害，同分时先保留原速，空白先手样本不算抢先失败', () => {
  const current = point(150, 4, 0.5, 2),
    hi = point(153, 8, null, 1),
    extra = point(151, 5, 0.25, 3),
    order = point(154, 3, 1, 2)
  assert.equal(bestSingle([hi, extra, order], current, 'damage300', 1), hi)
  assert.equal(bestSingle([hi, extra, order], current, 'turns', 1), extra)
  assert.equal(bestSingle([hi, extra, order], current, 'order', 1), order)
  assert.equal(bestSingle([point(155, 4, 0.5, 2)], current, 'turns', 1), current)
  assert.equal(bestSingle([hi], current, 'order', 2), current)
})
