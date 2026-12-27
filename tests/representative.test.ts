import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze } from '../src/engine/analysis'
import { defaultConfig, resolve } from '../src/engine/model'
import { run } from '../src/engine/rotation'
test('分位回放对应真实抽取的轨迹，样本号可重算', () => {
  const config = { ...defaultConfig(), samples: 55 }
  const { report } = analyze({ config })
  const team = config.team.map(resolve)
  const totals = Array.from(
    { length: config.samples },
    (_, k) => run(config, team, report.policy, k).total,
  )
  assert.equal(report.typical.length, 3)
  report.typical.forEach(({ index, trace }, j) => {
    const q = [report.p05, report.median, report.p95][j]
    assert.equal(trace.total, totals[index])
    assert.equal(Math.abs(trace.total - q), Math.min(...totals.map((x) => Math.abs(x - q))))
    assert.deepEqual(trace, run(config, team, report.policy, index, true))
  })
})

test('单靶条件先于门槛，唯有沉默可使繁星竞技场跨过暴击率要求', () => {
  const u = resolve({
    ...defaultConfig().team[0],
    mode: 'gear',
    cone: '21003',
    rank: 1,
    crit: 45,
    planar: '309',
  })
  assert.equal(u.crit, 70)
  assert.equal(u.skillBonus, 20)
  const wrong = resolve({ ...defaultConfig().team[1], mode: 'gear', cone: '21003', rank: 1, crit: 45 })
  assert.equal(wrong.crit, 50)
})

test('光锥按能量上限换算时只应用符合命途的效果', () => {
  const all = resolve({ ...defaultConfig().team[0], id: '1302', mode: 'gear', cone: '21034', rank: 1 })
  const base = resolve({ ...defaultConfig().team[0], id: '1302', mode: 'gear', cone: '', rank: 1 })
  const ult = resolve({ ...defaultConfig().team[0], id: '1302', mode: 'gear', cone: '23018', rank: 1 })
  assert.ok(Math.abs(all.bonus - base.bonus - 32) < 1e-8)
  assert.ok(Math.abs(ult.ultBonus - 64.8) < 1e-8)
})
test('全体达成相同伤害上限，分位轨迹仍区分样本号和耗时', () => {
  const cfg = defaultConfig()
  cfg.encounter = { hp: 1000, toughness: 100, weaknesses: [], rawDamage: 0, hitEnergy: 0 }
  cfg.samples = 100
  const { report } = analyze({ config: cfg })
  assert.equal(report.combat?.winRate, 1)
  assert.equal(new Set(report.typical.map((x) => x.index)).size, 3)
  const times = report.typical.map((x) => x.trace.combat!.clearAV!)
  assert.ok(times[0] >= times[1] && times[1] >= times[2])
})
