import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultConfig, defaultEncounter, querySchema, resolve, template } from '../src/engine/model'
import { scanPair } from '../src/engine/sweep'
import { run, optimize } from '../src/engine/rotation'
import { analyze } from '../src/engine/analysis'
const pair = { x: 0, y: 1, step: 1, radius: 2 }
test('双人扫描有边界，且与基准或另一种扫描互斥', () => {
  const config = defaultConfig()
  for (const arg of [
    { pair: { ...pair, x: 1 } },
    { pair: { ...pair, radius: 5 } },
    { pair: { ...pair, step: 0 } },
    { pair, baseline: config },
    { pair, scan: { slot: 0, min: 100, max: 160, step: 1 } },
  ]) {
    assert.equal(querySchema.safeParse({ config, ...arg }).success, false)
  }
  assert.equal(querySchema.safeParse({ config, pair }).success, true)
})
test('相同输入可复算，原位保留速度尾数，低于可实现装备速度的格不进入比较', () => {
  const cfg = defaultConfig()
  cfg.team[0] = { ...template('1002'), mode: 'gear', spd: 0, spdPct: 6 }
  cfg.team[1].spd = 134.3234567
  cfg.strategy = 'auto'
  cfg.cycles = 1
  const copy = structuredClone(cfg)
  const r = scanPair(cfg, pair)
  assert.deepEqual(cfg, copy)
  assert.deepEqual(r, scanPair(cfg, pair))
  assert.equal(r.cells.length, 15)
  assert.equal(r.cells[r.current].rawY, cfg.team[1].spd)
  assert.equal(r.cells[r.current].x, resolve(cfg.team[0]).spd)
  assert.ok(r.cells.every((v) => v.ix >= 0 && v.x >= resolve(cfg.team[0]).spd))
})
test('同 AV 的两人按首次自然出手次序统计，没有双方出手时比例为空', () => {
  const cfg = defaultConfig()
  cfg.strategy = 'auto'
  cfg.cycles = 1
  cfg.team = ['1003', '1104', '1110', '1105'].map((id) => template(id, 130))
  const r = scanPair(cfg, pair)
  assert.equal(r.cells[r.current].orderRate, 1)
  assert.equal(r.cells.find((z) => z.ix === 0 && z.iy === 1)?.orderRate, 0)
  const mirror = scanPair(cfg, { ...pair, x: 1, y: 0 })
  assert.equal(mirror.cells[mirror.current].orderRate, 0)
  cfg.team[1].spd = 40
  const partial = scanPair(cfg, pair)
  assert.equal(partial.cells[partial.current].orderRate, null)
})
test('双人筛选只使用独立的32个样本，推荐结果可用完整单场引擎重算', () => {
  const cfg = {
    ...defaultConfig(),
    encounter: defaultEncounter(),
    samples: 1,
    strategy: 'auto' as const,
  }
  const res = analyze({ config: cfg, pair }).pair!
  const best = res.cells[res.best]
  const next = structuredClone(cfg)
  next.team[0].spd = best.rawX
  next.team[1].spd = best.rawY
  const team = next.team.map(resolve),
    policy = optimize(next, team)
  const outcomes = Array.from({ length: 32 }, (_, i) => run(next, team, policy, 200000 + i))
  assert.equal(res.samples, 32)
  assert.equal(best.score, outcomes.reduce((s, v) => s + v.total, 0) / 32)
  assert.equal(best.winRate, outcomes.filter((v) => v.combat?.clearAV != null).length / 32)
  assert.equal(best.winRate, Math.max(...res.cells.map((x) => x.winRate)))
})
