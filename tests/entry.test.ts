import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultConfig, defaultEncounter, resolve, template, type Config } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { entryPanel } from '../src/engine/entry'
import { scanSpeed, scanPair } from '../src/engine/sweep'
function setup(): Config {
  const h = { ...template('1002', 5), mode: 'gear' as const, cone: '', planar: '308', start: 0 }
  return {
    ...defaultConfig(),
    encounter: { ...defaultEncounter(), hp: 1e6, weaknesses: [] },
    sp: 0,
    team: [h, ...['1303', '1105', '1110'].map((id) => ({ ...template(id, 1), start: 0 }))],
    enemySpd: 1,
    cycles: 1,
    samples: 1,
    strategy: 'auto',
  }
}
function trace(c: Config) {
  return run(
    c,
    c.team.map(resolve),
    { carry: 0, reserve: 0, secondary: false, savePull: false },
    1,
    true,
  )
}
function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-8, a + ' / ' + b)
}
test('翁瓦克的阈值取阮梅入场加速后的速度，首次提前一次，不把场内速度写入原始面板', () => {
  const c = setup(),
    u = c.team.map(resolve)
  const before = structuredClone(c)
  near(u[0].spd, 115)
  const start = entryPanel(u, 0)
  assert.equal(start.initial, 126)
  assert.equal(start.advance, 40)
  const r = trace(c)
  near(r.events[0].av, 6000 / 126)
  assert.equal(r.timeline.flatMap((t) => t.stages).filter((s) => s.label === '翁瓦克入场').length, 1)
  const e = r.events.filter((x) => x.slot === 0 && x.action !== '终结技')
  near(e[1].av - e[0].av, 10000 / e[1].speed)
  assert.deepEqual(c, before)
})
test('无阮梅时面板115不提前，艾丝妲开场插大跨阈值也不补入场提前', () => {
  const c = setup()
  c.team[1] = { ...template('1009', 1), start: 0 }
  near(trace(c).events[0].av, 10000 / 115)
  c.team[1].start = 100
  const r = trace(c)
  assert.equal(r.events[0].action, '终结技')
  near(r.events.find((e) => e.slot === 0)!.av, 10000 / 165)
})
test('队伍面板与扫描在阮梅加速的120门槛两侧一致，期间不对面板取整', () => {
  const c = setup()
  c.team[0] = { ...c.team[0], id: '1101', spd: 11.1 }
  const points = scanSpeed(c, { slot: 0, min: 110.05, max: 110.15, step: 0.05 })
  near(points[0].first!, 10000 / 119.95)
  near(points[1].first!, 6000 / 120)
  near(points[2].first!, 6000 / 120.05)
  const r = scanPair(c, { x: 0, y: 1, radius: 2, step: 0.05 })
  assert.equal(r.cells[r.current].orderRate, null)
  near(trace(c).events[0].av, 50)
})
test('阮梅本人不吃自己的天赋加速，调和只加首次区间且不与翁瓦克重复提前', () => {
  const c = setup()
  c.team[0] = { ...c.team[0], id: '1303', spd: 6 }
  c.team[1] = template('1009', 1)
  near(trace(c).events[0].av, 10000 / 115)
  c.team[1] = { ...c.team[1], start: 0, spd: 0, mode: 'gear', cone: '20019', rank: 1 }
  near(trace(c).events[0].av, 6000 / 127)
})
