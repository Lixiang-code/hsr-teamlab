import test from 'node:test'
import assert from 'node:assert/strict'
import { eidolonParams, skillParams } from '../src/engine/eidolonData'
import { defaultConfig, defaultEncounter, template, resolve } from '../src/engine/model'
import { Survival } from '../src/engine/survival'
import { Specialists } from '../src/engine/specialists'
import { EncounterState } from '../src/engine/encounter'
import { Loadout } from '../src/engine/loadout'
import { resolveHits, type HitInput, type ObserveCrit } from '../src/engine/hits'

const unit = (id: string, eidolon = 0) =>
  resolve({
    ...template(id, 100),
    hp: 4000,
    atk: 1000,
    def: 1000,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    cone: '',
    eidolon,
  })
const none = () => 0
function field() {
  const team = [unit('1002'), unit('1004'), unit('1105'), unit('1110')]
  const c = {
    ...defaultConfig(),
    enemyLevel: 80,
    encounter: {
      ...defaultEncounter(),
      enemies: [0, 1].map(() => ({ hp: 1000, toughness: 100, weaknesses: [], spd: 110, rawDamage: 0 })),
    },
  }
  return new EncounterState(c, team, 5)
}

test('每个角色的技能短编号指向当前等级的同一行，不接受继承属性或无效阶位', () => {
  for (const [id, table] of Object.entries(eidolonParams)) {
    for (const [k, key] of ['basic', 'skill', 'ult', 'talent'].entries()) {
      for (let e = 0; e <= 6; e++) {
        const current = skillParams(id, e, key)
        assert.equal(current, skillParams(id, e, '0' + (k + 1)))
        assert.equal(current, e >= table[key].eidolon ? table[key].up : table[key].base)
      }
    }
  }
  for (const key of ['constructor', '__proto__', 'toString', 'notASkill']) {
    assert.throws(() => skillParams('1002', 0, key), RangeError)
    assert.throws(() => skillParams(key, 0, '01'), RangeError)
  }
  for (const rank of [-1, 1.5, 7, NaN]) assert.throws(() => skillParams('1002', rank, '01'), RangeError)
})

test('存活与最低生命按当时血线判断，相同比例时保留站位靠前者，全部阵亡后允许再次复活', () => {
  const s = new Survival([unit('1002'), unit('1004'), unit('1105')], 0, 0)
  s.hp[0] = 0
  s.hp[1] = 1000
  s.hp[2] = 2000
  s.max[2] = 8000
  assert.equal(s.alive(-1), false)
  assert.equal(s.anyAlive(), true)
  assert.equal(s.lowest(), 1)
  s.hp[1]++
  assert.equal(s.lowest(), 2)
  s.hp.fill(0)
  assert.equal(s.anyAlive(), false)
  assert.equal(s.lowest(), -1)
  s.hp[0] = 1
  assert.equal(s.lowest(), 0)
  assert.equal(s.anyAlive(), true)
})

test('旧减速在敌方回合内刷新不重复计数，离场、换敌、换波后各自清理', () => {
  const fight = field()
  const s = new Specialists(fight, {
    note: none,
    energy: none,
    sp: none,
    advance: none,
    delay: none,
    chance: () => true,
    speed: none,
    effectHit: none,
    impact: none,
    slow: () => false,
    attacking: none,
  })
  s.applyWeltSlow(1, 1)
  s.applyWeltSlow(1, 2)
  assert.equal(s.count, 1)
  s.startEnemy()
  s.applyWeltSlow(1, 3)
  s.endEnemy()
  s.startEnemy()
  s.endEnemy()
  assert.equal(s.enemySpeedReduction, 10)
  assert.equal(s.count, 1)
  fight.select(1)
  assert.equal(s.count, 0)
  s.applyWeltSlow(1, 1)
  s.newTarget()
  assert.equal(s.count, 0)
  fight.select(0)
  assert.equal(s.count, 1)
  s.startEnemy()
  s.endEnemy()
  assert.equal(s.count, 0)
  s.after(1, 'ult', 1, 1, 0, false, false, false)
  assert.ok(s.imprisoned)
  const count = s.count
  s.clearControl(0)
  s.clearControl(0)
  assert.equal(s.count, count - 1)
  s.newWave()
  assert.equal(s.count, 0)
})

test('大公追击重新起算并按最后一次授予的回合到期，重复读取不消耗装备状态', () => {
  const u = { ...unit('1204'), mode: 'gear' as const, set1: '115', set2: '115' }
  const messages: string[] = []
  const load = new Loadout([u], 3, 2, {
    fight: null,
    charge: none,
    energy: none,
    regenerate: () => 100,
    skillPoint: none,
    note: (name, t) => messages.push(name + t),
  })
  load.before(0, 'follow', true)
  for (let k = 0; k < 10; k++) load.onHit(0, 'follow', k, false)
  assert.equal(load.stats(0).atkPct, 48)
  assert.equal(load.stats(0).atkPct, 48)
  load.before(0, 'follow', true)
  assert.equal(load.stats(0).atkPct, 0)
  load.onHit(0, 'follow', 0, false)
  load.onHit(0, 'follow', 1, true)
  for (let k = 0; k < 3; k++) {
    load.enter(0)
    assert.equal(load.stats(0).atkPct, 12)
    load.leave(0)
  }
  assert.equal(load.stats(0).atkPct, 0)
  assert.equal(messages.filter((x) => x.includes('装备到期') && x.includes('大公')).length, 1)
})

test('按段观察暴击不改变原始随机数、日志、伤害或击杀截断，丹恒战技标记反馈', () => {
  const input: HitInput = {
    id: '1002',
    action: 'skill',
    slot: 0,
    element: '风',
    seed: 912,
    sample: 2,
    ordinal: 12,
    trace: true,
    expectation: false,
    av: 100,
    teamLevel: 80,
    enemyLevel: 80,
    fixedBroken: false,
    shred: 0,
    resistance: 0,
    vulnerability: 0,
    raw: 4000,
    mult: 400,
    atk: 1000,
    bonus: 0,
    rate: 0.5,
    cd: 100,
    breakEffect: 0,
    efficiency: 0,
    weights: [0.25, 0.25, 0.25, 0.25],
  }
  const plain = resolveHits(input, field())
  const observations: Parameters<ObserveCrit>[] = []
  const observed = resolveHits({ ...input, observeCrit: (...args) => observations.push(args) }, field())
  assert.deepEqual(plain, observed)
  assert.ok(plain.count > 0 && plain.count < 4)
  assert.deepEqual(
    observations,
    plain.segments!.map((x) => [0, x.damage, 0.5, 100, x.crit, true, input.av]),
  )
  const off: Parameters<ObserveCrit>[] = []
  resolveHits(
    { ...input, action: 'basic', trace: false, observeCrit: (...args) => off.push(args) },
    field(),
  )
  assert.ok(off.length > 0 && off.every((x) => x[5] === false))
})
