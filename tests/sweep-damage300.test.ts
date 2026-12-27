import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultConfig, defaultEncounter, resolve } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { scanPair, scanSpeed } from '../src/engine/sweep'

test('单人扫描按该档原有样本汇总前 300 AV，总伤仍覆盖完整窗口', () => {
  const cfg = {
    ...defaultConfig(),
    cycles: 4,
    strategy: 'auto' as const,
    encounter: { ...defaultEncounter(), hp: 1e8, rawDamage: 0 },
  }
  const speed = resolve(cfg.team[0]).spd
  const [point] = scanSpeed(cfg, { slot: 0, min: speed, max: speed + 1, step: 1 })
  const units = cfg.team.map(resolve)
  const policy = optimize(cfg, units)
  const samples = Array.from({ length: 32 }, (_, i) => run(cfg, units, policy, 200000 + i))
  assert.equal(point.score, samples.reduce((sum, sample) => sum + sample.total, 0) / samples.length)
  assert.equal(
    point.damage300,
    samples.reduce((sum, sample) => sum + sample.damage300, 0) / samples.length,
  )
  assert.ok(point.damage300 > 0 && point.damage300 < point.score)
})

test('双人扫描的短窗口只统计已经推演的伤害，沿用整场指标选推荐', () => {
  const cfg = { ...defaultConfig(), cycles: 2, strategy: 'auto' as const }
  const result = scanPair(cfg, { x: 0, y: 1, step: 1, radius: 2 })
  assert.ok(result.cells.every((cell) => cell.damage300 === cell.score))
  assert.ok(result.cells[result.current].damage300 > 0)
  assert.equal(result.cells[result.best].score, Math.max(...result.cells.map((cell) => cell.score)))
})
