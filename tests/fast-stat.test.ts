import assert from 'node:assert/strict'
import test from 'node:test'
import { EncounterState } from '../src/engine/encounter'
import { Loadout } from '../src/engine/loadout'
import { Timed3, type Stat3 } from '../src/engine/memosprite'
import { defaultConfig, defaultEncounter, resolve, template, type Member } from '../src/engine/model'

test('攻击属性一次聚合与逐项读取保持同序，原地修改、移除和回合内刷新立即可见', () => {
  const b = new Timed3()
  const keys = ['crit', 'cd', 'bonus', 'atkPct', 'atk', 'ignore', 'pen'] as const
  function verify() {
    const result = b.offense()
    for (const k of keys) assert.equal(result[k], b.sum(k), k)
  }
  const value: Stat3 = { atk: 1, atkPct: 0.1, ignore: 3, crit: 4, cd: 5, bonus: 6, pen: 7 }
  verify()
  b.set('甲', 1, { atk: 1e16, atkPct: 0.2 })
  b.set('乙', 2, value)
  b.set('丙', 3, { atk: -1e16, bonus: 1, atkPct: -0.3 })
  verify()
  assert.equal(b.offense().atk, 0)
  value.atk = 2
  delete value.crit
  verify()
  assert.equal(b.offense().atk, 2)
  b.enter()
  b.set('甲', 1, { atk: 11 })
  b.leave()
  assert.equal(b.duration('甲'), 1)
  assert.equal(b.duration('乙'), 1)
  assert.deepEqual(b.labels(), ['甲', '乙', '丙'])
  verify()
  b.tick('乙')
  b.clear('丙')
  verify()
  b.enter()
  b.leave()
  assert.equal(b.count, 0)
  verify()
})

function loadout(team: Member[]) {
  const c = { ...defaultConfig(), team, encounter: defaultEncounter() }
  const units = team.map(resolve)
  const fight = new EncounterState(c, units, 0)
  const load = new Loadout(units, 0, 0, {
    fight,
    charge: () => {},
    energy: () => 0,
    regenerate: () => 100,
    skillPoint: () => {},
  })
  load.open()
  return { fight, load }
}

test('不穿装备的成员每次取得独立的攻击面板', () => {
  const { load } = loadout(defaultConfig().team)
  const left = load.stats(0)
  left.atkPct = 100
  assert.equal(load.stats(0).atkPct, 0)
  assert.equal(load.stats(1).atkPct, 0)
})

test('忆灵调度与完整面板的速度一致，含套装、光锥光环、离场及刷新', () => {
  const gear = (id: string, cone = '', planar = ''): Member => ({
    ...template(id),
    mode: 'gear',
    cone,
    planar,
  })
  const { fight, load } = loadout([
    gear('1402'),
    gear('1512', '23063'),
    gear('1203', '23008'),
    gear('1409', '', '323'),
  ])
  function verify() {
    const { spd, spdPct } = load.memoStats(0)
    assert.deepEqual(load.memoSpeed(0), { spd, spdPct })
  }
  verify()
  load.memoSpawn(0)
  load.memoSpawn(3)
  verify()
  const all = load.memoSpeed(0).spdPct
  fight.life.hp[1] = 0
  verify()
  assert.ok(load.memoSpeed(0).spdPct < all)
  fight.life.hp[1] = 1
  verify()
  assert.equal(load.memoSpeed(0).spdPct, all)
  load.before(2, 'ult', true)
  load.after(2, 'ult', { hits: 1, crits: 0, broke: false })
  verify()
  assert.equal(load.memoSpeed(0).spd, 12)
  load.memoExit(3)
  verify()
  assert.equal(load.memoSpeed(0).spdPct, all - 8)
  load.memoExit(0)
  verify()
  load.memoSpawn(0)
  load.enter(0)
  load.leave(0)
  verify()
  assert.equal(load.memoSpeed(0).spd, 0)
})
