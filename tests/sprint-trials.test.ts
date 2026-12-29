import test from 'node:test'
import assert from 'node:assert/strict'
import { shot, sprintMetrics, type Shot } from '../scripts/boardRound'
import { sprintTrial } from '../scripts/boardAggregate'
import { lineups } from '../src/engine/lineups'
import { RoleMeter } from '../src/engine/roleMeter'
import { neutralStages, ratingStages, sprintHealth, sprintStages } from '../src/engine/stages'

const sample = (n: number, av: number | null, damage300: number, progress = 1, wipe = false): Shot => ({
  sample: n,
  limit: 550,
  progress,
  bestAV: av,
  bestTurn: null,
  damage300,
  kills: 0,
  score: null,
  intact: !wipe,
  wipe,
})

test('速通采用各玩法完整时限，推进分母含所有波次与后备，评分仍保留 300 行动值锁血', () => {
  for (const [i, stage] of sprintStages.entries()) {
    const source = neutralStages[i]
    assert.equal(stage.limit, source.limit)
    assert.equal(stage.ratingTarget, undefined)
    assert.equal(ratingStages[i].limit, 300)
    assert.equal(ratingStages[i].ratingTarget, true)
    const hp = [...source.waves, ...(source.reserves ?? [])]
      .flat()
      .reduce((sum, enemy) => sum + enemy.hp, 0)
    assert.equal(sprintHealth(stage.id), hp)
    assert.deepEqual(sprintMetrics(stage.id, hp / 2, null), { limit: source.limit, progress: 0.5 })
    assert.equal(sprintMetrics(stage.id, hp - 0.00001, 320).progress, 1)
    assert.equal(sprintMetrics(stage.id, hp + 1, null).progress, 1)
  }
  assert.throws(() => sprintHealth('rating-as'), /未知速通靶/)
})

test('按最快单场保留样本号，300 整可以通关但不计入快速通关，前窗伤害独立汇总', () => {
  const result = sprintTrial([
    sample(6, 508, 10),
    sample(11, 300, 20),
    sample(12, null, 100, 0.87, true),
    sample(13, 299.99, 30),
  ])
  assert.equal(result.clear, 3)
  assert.equal(result.samples, 4)
  assert.equal(result.wipe, 1)
  assert.equal(result.bestAV, 299.99)
  assert.equal(result.meanAV, (508 + 300 + 299.99) / 3)
  assert.equal(result.flawless, 3)
  assert.equal(result.fast300, 1)
  assert.equal(result.zero, 0)
  assert.equal(result.progress, 1)
  assert.equal(result.sample, 13)
  assert.equal(result.bestWipe, undefined)
  assert.equal(result.limit, 550)
  assert.equal(result.bestDamage, 100)
  assert.equal(result.damage300, 40)
  const late = sprintTrial([sample(3, 320, 20)])
  assert.equal(late.fast300, 0)
  assert.equal(late.bestAV, 320)
})

test('未清场看全程最佳推进，回放编号与失败原因均取同场，不能借用短窗最高伤害', () => {
  const timeout = sample(2, null, 800, 0.7)
  const defeat = sample(7, null, 300, 0.94, true)
  const result = sprintTrial([timeout, defeat])
  assert.equal(result.sample, 7)
  assert.equal(result.bestAV, null)
  assert.equal(result.progress, 0.94)
  assert.equal(result.bestDamage, 800)
  assert.equal(result.bestWipe, true)
  assert.equal(result.clear, 0)
  assert.equal(result.fast300, 0)
  assert.equal(sprintTrial([timeout]).bestWipe, false)
})

test('旧版记录不生成新时限或进度，混用新旧窗口或非法进度时拒绝汇总', () => {
  const { limit, progress, ...legacy } = sample(0, null, 18, 0.2)
  assert.deepEqual(sprintTrial([legacy]), {
    samples: 1,
    clear: 0,
    flawless: 0,
    wipe: 0,
    zero: 0,
    meanAV: null,
    bestAV: null,
  })
  const item = { ...legacy, limit, progress }
  assert.throws(() => sprintTrial([legacy, item]), /时限/)
  assert.throws(() => sprintTrial([item, legacy]), /时限/)
  assert.throws(() => sprintTrial([item, { ...item, limit: 900 }]), /时限/)
  assert.throws(() => sprintTrial([sample(0, null, 50, -0.1)]), /进度/)
  assert.throws(() => sprintTrial([sample(0, 550, 100)]), /通关/)
})

test('个人伤害与保护冻结在 300 前，回放和角色定位仍能匹配实际通关行动值', () => {
  const meter = new RoleMeter()
  const units = [100, 200, 30, 0].map((damage) => ({ damage }))
  meter.add(3, 2, 1200)
  meter.capture300(units)
  units[1].damage += 150
  meter.capture300(units)
  meter.add(3, 2, 500)
  const result = { units, total: 480, damage300: 330, combat: { clearAV: 410.2 } }
  assert.deepEqual(meter.sample(result), [100, 200, 30, 0, 0, 0, 0, 1200, 330, 410.2])
  assert.throws(() => new RoleMeter().sample(result), /快照/)
})

test('实战对照，低配四欢愉的速通靶在 300 后继续推进，但前窗贡献与评分靶相同', () => {
  const line = lineups.find((l) => l.id === 'wolf-aha')!
  const rating = shot(line, 0, {}, 'rating-pf', 0)
  const sprint = shot(line, 0, {}, 'sprint-pf', 0)
  assert.equal(sprint.limit, neutralStages[1].limit)
  assert.equal(sprint.damage300, rating.damage300)
  assert.deepEqual(sprint.role!.slice(0, 9), rating.role!.slice(0, 9))
  assert.equal(sprint.role![9], sprint.bestAV)
  assert.ok(sprint.progress! > sprint.damage300 / sprintHealth('sprint-pf'))
})

test('旧短窗只恢复真实最快编号，不伪造完整时限和未过推进度', () => {
  const records = [sample(0, null, 42), sample(1, 265, 80), sample(2, 206, 86), sample(3, 206, 90)].map(
    ({ limit, progress, ...row }) => row,
  )
  const winner = sprintTrial(records)
  assert.equal(winner.sample, 2)
  assert.equal(winner.bestAV, 206)
  assert.equal(winner.limit, undefined)
  assert.equal(winner.progress, undefined)
  assert.equal(sprintTrial([records[0]]).sample, undefined)
})
