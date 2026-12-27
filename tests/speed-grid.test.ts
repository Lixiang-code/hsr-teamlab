import { strict as assert } from 'node:assert'
import test from 'node:test'
import { analyze } from '../src/engine/analysis'
import { lineups } from '../src/engine/lineups'
import { defaultConfig, defaultEncounter, querySchema, resolve, template } from '../src/engine/model'
import { speedBounds, previewScan, previewPair } from '../src/engine/speedGrid'
import { optimize, run } from '../src/engine/rotation'
import { scanComparison, scanPair, scanSpeed } from '../src/engine/sweep'
import { buildParty } from '../src/engine/teamBench'

function simple() {
  const cfg = defaultConfig()
  cfg.samples = 1
  cfg.cycles = 1
  cfg.strategy = 'auto'
  cfg.team = ['1003', '1104', '1110', '1105'].map((id) => template(id, 130))
  return cfg
}

test('银狼 LV.999 的原速基准只计算一次，保留真实尾数，扫描样本独立于首条展示回放', () => {
  const cfg = buildParty(lineups.find((x) => x.id === 'wolf-aha')!)
  cfg.samples = 1
  const before = structuredClone(cfg)
  const { current } = speedBounds(cfg.team[0])
  assert.ok(current > 200)
  const rounded = Math.round(current * 1e6) / 1e6
  const scan = { slot: 0, min: rounded - 1, max: rounded + 1, step: 1 }
  const grid = previewScan(cfg, scan)
  assert.equal(grid.includesCurrent, true)
  assert.equal(grid.speeds[1], current)
  assert.equal(grid.rawSpeeds[1], cfg.team[0].spd)
  assert.equal(grid.samples, 4)
  assert.equal(grid.trials, 12)
  const r = analyze({ config: cfg, scan })
  assert.equal(r.scanCurrent, r.points[1])
  assert.equal(r.scanCurrent?.raw, cfg.team[0].spd)
  assert.equal(r.scanSamples, 4)
  assert.deepEqual(
    r.points.map((v) => v.spd),
    grid.speeds,
  )
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  const outcomes = Array.from({ length: grid.samples }, (_, i) =>
    run(cfg, team, policy, 200000 + i, false),
  )
  assert.equal(r.scanCurrent!.damage300, outcomes.reduce((s, v) => s + v.damage300, 0) / 4)
  assert.equal(r.scanCurrent!.turns, outcomes.reduce((s, v) => s + v.units[0].turns, 0) / 4)
  assert.equal(r.scanCurrent!.firstRate[0], null)
  for (let j = 1; j < 4; j++) {
    const comparable = outcomes.filter((x) => x.units[0].firstOrder >= 0 && x.units[j].firstOrder >= 0)
    assert.equal(
      r.scanCurrent!.firstRate[j],
      comparable.length
        ? comparable.filter((x) => x.units[0].firstOrder < x.units[j].firstOrder).length /
            comparable.length
        : null,
    )
  }
  assert.deepEqual(cfg, before)
})

test('区间不含当前面板仍可对照，单人和双人的同速先后及未出手规则一致', () => {
  const cfg = simple()
  cfg.team[3].spd = 20
  const scan = { slot: 1, min: 131, max: 132, step: 1 }
  const grid = previewScan(cfg, scan)
  assert.equal(grid.includesCurrent, false)
  assert.equal(grid.trials, 3)
  const r = analyze({ config: cfg, scan })
  assert.equal(r.scanSamples, 1)
  assert.equal(r.scanCurrent?.spd, 130)
  assert.deepEqual(
    r.points.map((x) => x.spd),
    [131, 132],
  )
  assert.deepEqual(r.scanCurrent?.firstRate, [0, null, 1, null])
  assert.deepEqual(r.points[0].firstRate, [1, null, 1, null])
  const p = { x: 1, y: 0, radius: 2, step: 1 }
  const pair = scanPair(cfg, p)
  assert.equal(pair.cells[pair.current].orderRate, r.scanCurrent?.firstRate[0])
  assert.equal(pair.cells.find((c) => c.ix === 1 && c.iy === 0)!.orderRate, r.points[0].firstRate[0])
  const plain = analyze({ config: cfg })
  assert.equal(plain.scanSamples, 0)
  assert.equal(plain.scanCurrent, null)
  assert.deepEqual(plain.points, [])
})

test('非整数装备边界与超 300 面板能进入扫描，单人和双人不会创建负速度词条', () => {
  const cfg = simple()
  cfg.team[0] = { ...cfg.team[0], mode: 'gear', spd: 0, spdPct: 8.012345678 }
  const cap = speedBounds(cfg.team[0])
  assert.ok(!Number.isInteger(cap.min))
  assert.equal(cap.min, cap.current)
  assert.equal(cap.max, resolve({ ...cfg.team[0], spd: 400 }).spd)
  const scan = { slot: 0, min: cap.min - 0.1, max: cap.min + 0.1, step: 0.05 }
  const grid = previewScan(cfg, scan)
  assert.equal(grid.count, 3)
  assert.equal(grid.skipped, 2)
  assert.equal(grid.speeds[0], cap.min)
  assert.equal(grid.rawSpeeds[0], 0)
  assert.equal(scanSpeed(cfg, scan).length, grid.count)
  const pair = { x: 0, y: 1, radius: 2, step: 1 }
  const plan = previewPair(cfg, pair)
  assert.equal(plan.count, 15)
  assert.equal(plan.skipped, 10)
  assert.equal(plan.trials, 15 * 32)
  assert.equal(scanPair(cfg, pair).cells.length, plan.count)
  cfg.team[0].spd = 400
  const upper = { slot: 0, min: cap.max - 1, max: cap.max + 1, step: 1 }
  assert.equal(querySchema.safeParse({ config: cfg, scan: upper }).success, true)
  const v = scanComparison(cfg, upper)
  assert.equal(v.points.length, 2)
  assert.equal(v.scanCurrent, v.points[1])
  assert.equal(v.scanCurrent.raw, 400)
  cfg.team[0] = template('1003', 1)
  assert.deepEqual(speedBounds(cfg.team[0]), { min: 1, max: 400, current: 1 })
})

test('预览计算范围与真实抽样一致，非法步长、超档和同人双轴不产生虚假档数', () => {
  const cfg = simple()
  const scan = { slot: 0, min: 110, max: 135, step: 0.1 }
  assert.equal(previewScan(cfg, scan).count, 251)
  assert.equal(previewScan(cfg, { ...scan, max: 135.1 }).count, 0)
  assert.equal(previewScan(cfg, { ...scan, step: 0 }).trials, 0)
  assert.equal(previewPair(cfg, { x: 0, y: 0, step: 1, radius: 2 }).count, 0)
  cfg.team[0] = template('1002', 130)
  assert.equal(previewScan(cfg, scan).samples, 16)
  cfg.encounter = defaultEncounter()
  assert.equal(previewScan(cfg, scan).samples, 32)
})

test('按原速加减整数时保留队友的同速点，避免对称网格引入虚假的先后变化', () => {
  const c = simple()
  c.team[0].spd = 134.123456789
  c.team[1].spd = 135.123456789
  const result = scanComparison(c, { slot: 1, min: c.team[1].spd - 1, max: c.team[1].spd + 1, step: 1 })
  assert.equal(result.points[0].spd, c.team[0].spd)
  assert.equal(result.points[0].raw, c.team[0].spd)
  assert.equal(result.points[0].firstRate[0], 0)
  assert.equal(result.scanCurrent.firstRate[0], 1)
})
