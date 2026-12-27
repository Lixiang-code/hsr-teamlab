import test from 'node:test'
import assert from 'node:assert/strict'
import {
  enemyCatalog,
  enemyIds,
  enemyPreset,
  enemyAccuracy,
  enemyStatusRes,
} from '../src/engine/enemyCatalog'
import { EnemyBrain, type EnemyMove } from '../src/engine/enemyActions'
import {
  enemySchema,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

const brain = (id: string) => new EnemyBrain(id, 7921, 3, 1)

test('敌方图鉴 · 55 个模板，151 条图鉴技能名与 5500 份合法等级快照', () => {
  assert.equal(enemyIds.length, 55)
  assert.equal(new Set(enemyIds).size, enemyIds.length)
  assert.equal(enemyIds.filter((id) => enemyCatalog[id].rank === 'elite').length, 17)
  assert.equal(
    enemyIds.reduce((n, id) => n + enemyCatalog[id].skills.length, 0),
    151,
  )
  for (const id of enemyIds) {
    const p = enemyCatalog[id]
    assert.equal(p.id, id)
    assert.ok(p.area && p.name && p.note.length >= 10)
    assert.match(p.release, /^1\.[0-6]$/)
    assert.equal(Object.keys(p.elemental).length, 7)
    for (const weak of p.weaknesses) assert.equal(p.elemental[weak], 0)
    let hp = 0,
      atk = 0,
      spd = 0
    for (let lv = 1; lv <= 100; lv++) {
      const s = enemySchema.parse(enemyPreset(id, lv))
      assert.equal(s.enemyId, id)
      assert.equal(s.rank, p.rank)
      assert.equal(s.toughness, p.toughness)
      assert.deepEqual(s.weaknesses, p.weaknesses)
      assert.ok(hp <= s.hp && atk <= s.rawDamage && spd <= s.spd, id + ' Lv.' + lv)
      hp = s.hp
      atk = s.rawDamage
      spd = s.spd
    }
  }
})

test('独立数值截面 · 银鬃尉官等级成长与抵抗、命中拐点', () => {
  const id = '1003010'
  for (const [level, hp, rawDamage, spd, effectRes, hit] of [
    [1, 744, 11.52, 120, 20, 0],
    [50, 20590, 234.031932, 120, 20, 0],
    [51, 23435, 244.459026, 120, 20.4, 0.8],
    [70, 88338, 435.804984, 132, 28, 16],
    [75, 112994, 494.062902, 132, 30, 20],
    [90, 219977, 662.784912, 158.4, 30, 32],
    [95, 273812, 718.01703, 158.4, 30, 36],
    [100, 338371, 773.249076, 158.4, 30, 40],
  ]) {
    assert.deepEqual(enemyPreset(id, level), {
      enemyId: id,
      hp,
      rawDamage,
      toughness: 80,
      spd,
      rank: 'elite',
      weaknesses: ['物理', '冰', '量子'],
      effectRes,
    })
    assert.equal(enemyAccuracy(id, level), hit)
  }
  const edited = enemyPreset(id, 90)
  edited.weaknesses.length = 0
  assert.equal(enemyPreset(id, 90).weaknesses.length, 3)
  for (const level of [0, 2.5, 101, Infinity, NaN])
    assert.throws(() => enemyPreset(id, level), RangeError)
  for (const key of ['unknown', '__proto__', 'toString']) {
    assert.throws(() => brain(key), RangeError)
    assert.throws(() => enemyPreset(key, 50), RangeError)
    assert.equal(enemyStatusRes(key, 'freeze'), 0)
  }
})

test('元素抗性与状态免疫分开，次蛰虫冻结抵抗保留 75%', () => {
  assert.equal(enemyStatusRes('8003010', '冻结'), 100)
  assert.equal(enemyStatusRes('8022020', 'freeze'), 75)
  assert.equal(enemyStatusRes('8001050', '风化'), 100)
  assert.equal(enemyStatusRes('8001020', 'shock'), 0)
  assert.equal(enemyStatusRes('8001020', 'constructor'), 0)
  assert.equal(enemyCatalog['8003010'].elemental['冰'], 40)
})

test('逐模板执行与种子回放 · 每个动作可追溯至当前模板，所有召唤目标存在', () => {
  const used = new Set<string>()
  for (const id of enemyIds) {
    const a = brain(id),
      b = brain(id)
    const check = (move: EnemyMove) => {
      assert.ok(enemyCatalog[id].skills.includes(move.name), id + ' ' + move.name)
      used.add(id + '-' + move.name)
      if (move.kind === 'prepare') assert.equal(move.mult, 0)
      else assert.ok(move.mult > 0 && move.element)
      if (move.kind === 'blast') assert.ok((move.adjacent ?? 0) > 0)
      if (move.kind === 'bounce') assert.ok(Number.isInteger(move.hits) && move.hits! >= 1)
      if (move.energy != null) assert.ok(move.energy >= 0)
      if (move.effect) {
        assert.ok(move.effect.turns >= 1)
        assert.ok(move.effect.chance > 0)
      }
      for (const child of move.summon ?? []) assert.ok(enemyCatalog[child])
    }
    for (let turn = 0; turn < 24; turn++) {
      const c = { allies: 1 + (turn % 2), hpRatio: turn < 9 ? 1 : 0.25 }
      const list = a.next(c)
      assert.deepEqual(list, b.next(c))
      assert.ok(list.length > 0)
      for (const move of list) check(move)
      const answer = a.attacked()
      assert.deepEqual(answer, b.attacked())
      if (answer) check(answer)
    }
    // 满场时不会继续发出召唤申请
    const full = brain(id)
    for (let turn = 0; turn < 12; turn++) assert.ok(full.next({ allies: 5 }).every((m) => !m.summon))
  }
  assert.ok(used.size >= 115)
})

test('同模板独立 · 尉官召唤两近卫，盾反只触发一次且能打断', () => {
  const a = brain('1003010'),
    b = brain('1003010')
  const actions = a.next()
  assert.deepEqual(actions[0].summon, ['1002040', '1002040'])
  assert.ok(actions[1].counter)
  assert.equal(b.attacked(), undefined)
  assert.equal(a.attacked()?.mult, 6.5)
  assert.equal(a.attacked(), undefined)
  assert.equal(a.next()[0].name, '突击')
  assert.equal(b.next({ alliedIds: ['1002040'] }).length, 1)
  assert.equal(b.interrupt(), true)
  assert.equal(b.attacked(), undefined)
})

test('锁定存在例外 · 齿狼保留十段砍伐，灰熊蓄力可被中断', () => {
  const wolf = brain('1013020')
  assert.equal(wolf.next()[1].lock, 'set')
  assert.equal(wolf.interrupt(), false)
  assert.ok(wolf.charging)
  const [saw, bonus] = wolf.next()
  assert.equal(saw.lock, 'use')
  assert.equal(saw.hits, 10)
  assert.equal(saw.mult / saw.hits!, 0.4)
  assert.equal(saw.energy, 20)
  assert.equal(saw.effect?.chance, 50)
  assert.equal(saw.effect?.maxStacks, 10)
  assert.equal(bonus.effect?.chance, 100)
  assert.equal(bonus.ifUnshielded, true)
  const bear = brain('1013010')
  assert.deepEqual(bear.next()[0].summon, ['1012021', '1012021'])
  assert.equal(bear.next()[0].name, '过载指令')
  assert.equal(bear.interrupt(), true)
  assert.equal(bear.next({ allies: 5 })[0].name, '破坏指令')
  const spider = brain('1012021')
  assert.equal(spider.next()[0].name, '定时模块')
  assert.ok(spider.next()[0].selfDestruct)
})

test('追忆刻度扣至 0 时不再产生伪伤害，剩余几层便弹射几段', () => {
  for (const received of [0, 2, 8, 9, 11]) {
    const a = brain('8003040')
    a.next()
    a.next()
    for (let k = 0; k < received; k++) a.attacked()
    const v = a.next()[0]
    if (received < 9) {
      assert.equal(v.hits, 9 - received)
      assert.equal(v.mult, 2.25)
    } else {
      assert.equal(v.kind, 'prepare')
      assert.equal(v.mult, 0)
    }
    assert.equal(a.charging, false)
  }
})

test('增伤与锁定条件 · 长右允许 0 号位，炼形者仅在重生尚存时采气', () => {
  const ape = brain('2023020')
  assert.equal(ape.next()[0].lock, 'set')
  for (const [slot, atk] of [
    [0, 20],
    [3, 40],
    [2, 60],
  ]) {
    const [buff, hit] = ape.next({ lastSkillUser: slot })
    assert.equal(buff.selfBuff?.value, atk)
    assert.equal(hit.target, slot)
  }
  assert.equal(ape.next()[0].name, '怒啸')
  for (const id of ['2022010', 'spent']) {
    const x = brain('2023010'),
      c = { allies: 2, alliedIds: [id] }
    x.next(c)
    assert.equal(x.next(c)[0].healPct, id === 'spent' ? undefined : 2.5)
    const skill = x.next(c)[0]
    assert.equal(skill.hits, 8)
    assert.equal(skill.healPct, id === 'spent' ? undefined : 20)
  }
})

test('蓄力、冻结、熔聚与击破重置', () => {
  const ice = brain('8003010')
  assert.equal(ice.next()[1].name, '汲取霜晶')
  for (let k = 0; k < 3; k++) {
    const [a, b] = ice.next()
    assert.equal(a.name, '叹息之寒')
    assert.equal(b.effect?.chance, 60)
    assert.equal(b.effect?.type, 'freeze')
  }
  ice.interrupt()
  assert.equal(ice.next()[1].name, '汲取霜晶')
  const fire = brain('8003020')
  for (const n of [30, 60, 90, 90]) {
    const [a, b] = fire.next()
    assert.equal(a.selfBuff?.value, n)
    if (n > 30) assert.equal(b.hits, 5)
  }
  fire.interrupt()
  assert.equal(fire.next()[0].selfBuff?.value, 30)
  const prowler = brain('1023010')
  prowler.next()
  assert.ok(prowler.next()[1].overdrive)
  prowler.interrupt()
  assert.equal(prowler.next()[0].name, '赤红刀锋')
})

test('震荡、拘魂令取消、纠缠与风化筛选', () => {
  assert.equal(brain('2002030').next()[0].effect?.chance, 35)
  const gate = brain('2013020')
  assert.equal(gate.next()[1].effect?.type, 'concussion')
  const [stun, lock] = gate.next()
  assert.equal(stun.effect?.chance, 70)
  assert.equal(lock.lock, 'set')
  gate.interrupt()
  assert.equal(gate.next()[0].name, '剖判')
  const trampler = brain('8013010')
  trampler.next()
  assert.equal(trampler.next()[1].lock, 'set')
  assert.deepEqual(trampler.next()[0].effect, {
    type: 'entangle',
    chance: 100,
    turns: 1,
    value: 0.8,
  })
  const wind = brain('8003050')
  wind.next()
  wind.next()
  assert.equal(wind.next()[0].windOnly, true)
})

test('全模板联动 · 同场两名敌人，保留日志和批量关闭日志得出相同结果', () => {
  for (const [index, id] of enemyIds.entries()) {
    const foes = [enemyPreset(id, 90), enemyPreset(enemyIds[(index + 5) % enemyIds.length], 90)]
    const cfg = configSchema.parse({
      ...defaultConfig(),
      cycles: 3,
      samples: 1,
      enemyLevel: 90,
      strategy: 'auto',
      encounter: { ...defaultEncounter(), waves: [foes] },
    })
    const team = cfg.team.map(resolve)
    const policy = candidates(team, false)[0]
    const trace = run(cfg, team, policy, 0, true)
    assert.deepEqual({ ...trace, events: [], timeline: [] }, run(cfg, team, policy, 0, false), id)
    let av = 0
    for (const event of trace.events) {
      const f = event.frame!
      assert.ok(
        [event.av, event.total, f.incoming, f.enemyHP, f.toughness, ...f.hp, ...event.energyTeam].every(
          (value) => Number.isFinite(value) && value >= -1e-6,
        ),
        id,
      )
      assert.ok(event.av >= av - 1e-6)
      av = event.av
      if (f.skill && f.enemyId)
        assert.ok(enemyCatalog[f.enemyId].skills.includes(f.skill), f.enemyId + '/' + f.skill)
    }
  }
})
