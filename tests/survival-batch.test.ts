import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve, template, type Unit } from '../src/engine/model'
import { Survival } from '../src/engine/survival'
import { Cleanse } from '../src/engine/cleanse'

function hero(id: string, eidolon = 0, changes: Partial<Unit> = {}): Unit {
  return {
    ...resolve({ ...template(id), eidolon, hp: 4000, def: 1000, atk: 1000, cone: '', err: 100 }),
    ...changes,
  }
}
function create(...team: Unit[]) {
  const s = new Survival(team, 23, 0)
  const charge: number[][] = [],
    direct: number[] = [],
    lost: (number | string)[][] = []
  s.hooks.charge = (i, n, scale) => charge.push([i, n, +scale])
  s.hooks.onStrike = (i) => direct.push(i)
  s.hooks.onLose = (i, n, kind) => lost.push([i, n, kind])
  s.open()
  return { s, charge, direct, lost, team }
}
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, '实际 ' + actual + '，应为 ' + expected)
}
function pass(s: Survival, i: number, turns = 1) {
  for (let t = 0; t < turns; t++) {
    s.start(i)
    s.end(i)
  }
}
const friend = hero('1002')
const pair = () => [hero('1003'), hero('1109')]

test('按仇恨选人保持旧随机流，单体显式选人不重抽，多段按一次攻击判定', () => {
  const { s, direct, lost, charge } = create(hero('1105', 4), ...pair())
  for (let k = 0; k < 100; k++) assert.equal(s.chooseTarget(k), s.strike(k, 0, 80).target)
  const v = s.strikeBatch(
    0,
    { kind: 'single', target: 0, raw: 1500, hits: [0.3, 0.2, 0.5], energy: 10 },
    80,
  )
  assert.deepEqual(v.hits, [{ target: 0, damage: 750, absorbed: 0, energy: 10 }])
  assert.deepEqual(direct, [0])
  assert.deepEqual(charge, [[0, 5, 1]])
  assert.deepEqual(lost, [[0, 750, 'hit']])
  assert.equal(v.damage, 750)
  assert.equal(v.absorbed, 0)
})

test('扩散用主位和左右各一位，邻位独立倍率和基础回能，不命中队尾之外的成员', () => {
  const { s } = create(friend, ...pair(), hero('1204'))
  const v = s.strikeBatch(
    0,
    { kind: 'blast', target: 1, raw: 1600, side: 0.4, energy: 10, sideEnergy: 5, hits: [2, 3] },
    80,
  )
  assert.deepEqual(
    v.hits.map((h) => [h.target, h.energy, h.damage]),
    [
      [1, 10, 800],
      [0, 5, 320],
      [2, 5, 320],
    ],
  )
  near(v.damage, 1440)
  const edge = s.strikeBatch(1, { kind: 'blast', target: 3, raw: 1000, side: 0.25 }, 80)
  assert.deepEqual(
    edge.hits.map((x) => x.target),
    [3, 2],
  )
  near(edge.damage, 625)
})

test('弹射按指定目标顺序分配伤害和回能，重复命中不重复挂负面、受击叠层或触发低血量救治', () => {
  const { s, direct, charge, lost } = create(friend, hero('1105', 4), hero('1107', 4))
  const v = s.strikeBatch(
    0,
    { kind: 'bounce', targets: [1, 2, 1, 2], raw: 2000, hits: [1, 2, 3, 4], energy: 20 },
    80,
  )
  assert.deepEqual(direct, [1, 2])
  assert.deepEqual(lost, [
    [1, 400, 'hit'],
    [2, 540, 'hit'],
  ])
  assert.deepEqual(
    v.hits.map((h) => h.energy),
    [8, 12],
  )
  assert.deepEqual(charge, [[1, 5, 1]])
  near(s.strikeBatch(1, { kind: 'single', target: 2, raw: 1000 }, 80).damage, 500 * 0.9 * 0.7)
  assert.throws(
    () => s.strikeBatch(2, { kind: 'bounce', raw: 1000, targets: [0, 1], hits: [1] }, 80),
    RangeError,
  )
  assert.throws(() => s.strikeBatch(2, { kind: 'aoe', raw: 1000, hits: [0, 0] }, 80), RangeError)
  assert.throws(() => s.strikeBatch(2, { kind: 'single', raw: NaN }, 80), RangeError)
})

test('群攻分摊以前按每人的防御和易伤计算，符玄四魂只因其他三名直接受击者分别回五', () => {
  const { s, direct, charge, lost } = create(hero('1208', 4, { def: 1500 }), friend, ...pair())
  s.hooks.vulnerability = (i) => (i === 0 ? 10 : i === 1 ? 25 : 0)
  s.cast(0, 'skill', 0)
  const v = s.strikeBatch(0, { kind: 'aoe', raw: 1000, hits: [1, 2, 1], energy: 5 }, 80)
  const ally = 350 * 0.5 * 0.804,
    fu = 1000 * 0.4 * 0.804 * 1.1
  near(v.damage, ally * (1.25 + 2) + fu * (1 + 3 * 0.65))
  near(v.hits[0].damage, fu)
  near(v.hits[1].damage, ally * 1.25)
  near(v.hits[1].shared!.damage, fu * 0.65)
  assert.equal(v.hits[0].shared, undefined)
  assert.deepEqual(
    charge,
    Array.from({ length: 3 }, () => [0, 5, 1]),
  )
  assert.deepEqual(direct, [0, 1, 2, 3])
  assert.equal(lost.length, 4)
  near(Number(lost[0][1]), fu * (1 + 3 * 0.65))
  near(s.taken, v.damage)
  assert.deepEqual(
    v.hits.map((h) => h.energy),
    [5, 5, 5, 5],
  )
})

test('群攻命中同一批成员时，前一名受伤不能提前触发罗刹抢救或耗尽符玄翻转', () => {
  const { s } = create(hero('1203'), friend, hero('1003'))
  const v = s.strikeBatch(0, { kind: 'aoe', raw: 99999, hits: [0.1, 0.9] }, 80)
  assert.equal(s.lowest(), -1)
  assert.equal(s.healed, 0)
  assert.equal(v.damage, 12000)
  const fx = create(hero('1208'), friend).s
  fx.cast(0, 'skill', 0)
  fx.strikeBatch(0, { kind: 'aoe', raw: 7000, hits: [0.5, 0.5] }, 80)
  assert.equal(fx.alive(0), false)
  assert.equal(fx.healed, 0)
})

test('符玄二魂整招多人同时致命只消耗一次。不会提前救起再扣余下伤害或在换波后重置', () => {
  const { s } = create(friend, ...pair(), hero('1208', 2))
  s.technique(3)
  const lethal: number[] = []
  const strike = () =>
    s.strikeBatch(1, { kind: 'aoe', raw: 100000, hits: [0.3, 0.7] }, 80, (i) => {
      assert.equal(s.hp[i], 0)
      lethal.push(i)
    })
  const v = strike()
  assert.deepEqual(lethal, [0, 1, 2, 3])
  near(v.damage, 4240 * 4)
  for (let i = 0; i < 4; i++) near(s.fraction(i), 0.7)
  s.newWave()
  assert.equal(s.matrixActive, true)
  strike()
  assert.equal(s.lowest(), -1)
  assert.equal(s.matrixActive, false)
})

test('杰帕德优先自救并回满能量，白露的机会留给第二次致命。藿藿二魂仅有两次且不随波次恢复', () => {
  const { s } = create(hero('1104', 6), hero('1211'))
  const atk = () => s.strikeBatch(0, { kind: 'single', target: 0, raw: 100000 }, 80)
  assert.deepEqual(atk().fullEnergy, [0])
  near(s.fraction(0), 1)
  assert.deepEqual(atk().fullEnergy, [])
  near(s.hp[0], 0.18 * 4000 + 480)
  atk()
  assert.equal(s.alive(0), false)
  const h = create(hero('1217', 2), friend, ...pair()).s
  h.strikeBatch(0, { kind: 'blast', target: 2, raw: 100000 }, 80)
  near(h.fraction(2), 0.5)
  near(h.fraction(1), 0.5)
  assert.equal(h.alive(3), false)
  h.newWave()
  h.strikeBatch(1, { kind: 'single', target: 1, raw: 100000 }, 80)
  assert.equal(h.alive(1), false)
})

test('持续伤害按实际承伤者读取防御和易伤，经过盾和分摊，不调用受击与受击能量', () => {
  const { s, charge, direct } = create(hero('1208', 4), hero('1105', 4), hero('1001'))
  s.hooks.vulnerability = (i) => (i === 1 ? 25 : 0)
  s.cast(0, 'skill', 0)
  s.cast(2, 'skill', 1)
  const r = s.dot(1, 1000, 80)
  near(r.damage, 0)
  near(r.absorbed, 1000 * 0.35 * 0.5 * 0.804 * 1.25)
  near(r.shared!.damage, 1000 * 0.65 * 0.5 * 0.804)
  assert.deepEqual(direct, [])
  assert.deepEqual(charge, [])
  const lethal: number[] = []
  s.dot(1, 100000, 80, (i) => lethal.push(i))
  assert.deepEqual(lethal, [1, 0])
  near(s.fraction(0), 0.7)
  near(s.fraction(1), 0.7)
  assert.equal(s.dot(1, 100, 80).bonusEnergy, undefined)
})

test('多段攻击先破盾后扣血。被选中者直接回能，分摊者不单独获得受击回能', () => {
  const { s } = create(hero('1001'), hero('1110', 0, { err: 125 }), friend)
  s.cast(0, 'skill', 2)
  s.cast(1, 'skill', 2)
  const batch = s.strikeBatch(
    4,
    { kind: 'single', target: 2, hits: [0.5, 0.5], raw: 3000, energy: 10 },
    80,
  )
  near(batch.absorbed, 1330)
  near(batch.damage, 170)
  assert.deepEqual(batch.bonusEnergy, [0, 2.5, 0])
  assert.equal(batch.hits[0].energy, 10)
  assert.equal(s.shield[2], 0)
})

test('穷观阵每次开阵抵抗一整招控制，普通负面消耗个人求生反应，刷新开阵后可再次抵抗', () => {
  const { s } = create(hero('1208'), hero('1110', 2), friend)
  s.technique(0)
  s.cast(1, 'skill', 2)
  assert.equal(s.resistDebuff(0, false, 1), false)
  for (let i = 0; i < 3; i++) assert.equal(s.resistDebuff(i, true, 2), true)
  assert.equal(s.resistDebuff(0, true, 3), false)
  assert.equal(s.resistDebuff(2, false, 3), true)
  assert.equal(s.resistDebuff(2, false, 4), false)
  s.cast(0, 'skill', 0)
  assert.equal(s.resistDebuff(1, true, 4), true)
  s.newWave()
  assert.equal(s.resistDebuff(1, true, 4), false)
})

test('阿兰二魂只允许自净化，先消除实验减速，再请求一次真实敌人负面净化', () => {
  const { team } = create(hero('1008', 2), hero('1110'), friend)
  const c = new Cleanse(team, 3, 0, { slow: 15, slowChance: 100, enemyDef: 30 })
  let external = 0
  c.externalClean = () => {
    external++
    return true
  }
  assert.equal(c.struck(0, 1), true)
  assert.equal(c.clean(0, 1), false)
  assert.equal(c.clean(0, 0), true)
  assert.equal(external, 0)
  assert.equal(c.clean(0, 0), true)
  assert.equal(external, 1)
  assert.equal(c.clean(1, 2), true)
  assert.equal(external, 2)
  assert.equal(c.clean(2, 2), false)
  assert.equal(external, 2)
})

test('换波清除罗刹降抗和敌方驱散记录，保留我方减速、现有护盾和回合计数', () => {
  const { s, team } = create(hero('1203', 6), hero('1001'), friend)
  const c = new Cleanse(team, 3, 0, { slow: 15, slowChance: 100, enemyDef: 30 })
  s.cast(0, 'ult', 0)
  near(s.starResistance, 20)
  c.before(0, 'ult')
  near(c.defense, 0)
  s.cast(1, 'skill', 2)
  c.struck(2, 2)
  pass(s, 2)
  s.newWave()
  c.newWave()
  near(c.defense, 30)
  near(c.slow(2), 15)
  near(s.starResistance, 0)
  near(s.shield[2], 1330)
  pass(s, 2, 3)
  near(s.shield[2], 0)
})

test('她已闭上双眼逐波按缺血量恢复，地火只在初次进战恢复，五回合减伤不延长', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const eye = create(hero('1001', 0, { passive: '23011', rank }), friend).s
    eye.hp[1] = 1000
    eye.newWave()
    near(eye.hp[1], 1000 + 3000 * (0.75 + 0.05 * rank))
    const wild = new Survival([hero('1001', 0, { passive: '21023', rank }), friend], 23, 0)
    wild.hp[1] = 1000
    wild.open()
    near(wild.hp[1], 1000 + 3000 * (0.25 + 0.05 * rank))
    pass(wild, 1, 4)
    wild.hp[1] = 3000
    wild.newWave()
    near(wild.hp[1], 3000)
    near(wild.dot(1, 100, 80).damage, 50 * (1 - (6 + 2 * rank) / 100))
    pass(wild, 1)
    near(wild.dot(1, 100, 80).damage, 50)
  }
})

test('驭空襄尺在实验减速和关卡负面之间共用一次抵抗，经过两次完整行动刷新', () => {
  const { team } = create(hero('1207'), friend)
  const c = new Cleanse(team, 12, 0, { slow: 15, slowChance: 100, enemyDef: 0 })
  assert.equal(c.resistPersonal(1), false)
  assert.equal(c.resistPersonal(0), true)
  assert.equal(c.struck(0, 1), true)
  c.enter(0)
  c.leave(0)
  assert.equal(c.resistPersonal(0), false)
  c.enter(0)
  c.leave(0)
  assert.equal(c.struck(0, 2), false)
  assert.equal(c.resistPersonal(0), false)
})

test('杰帕德持续伤害归零后自救仍给出回满能量标记，生命结算不生成直接受击', () => {
  const { s, direct } = create(hero('1104', 6))
  const r = s.dot(0, 100000, 80)
  assert.equal(r.fullEnergy, 0)
  assert.equal(s.fraction(0), 1)
  assert.deepEqual(direct, [])
})

test('藿藿与队友同招归零时模型优先救自己，避免末位藿藿无法使用第二次禳命机会', () => {
  for (const team of [
    [friend, hero('1217', 2)],
    [hero('1217', 2), friend],
  ]) {
    const { s } = create(...team)
    const strike = () => s.strikeBatch(0, { kind: 'aoe', raw: 20000, hits: [0.7, 0.3] }, 80)
    strike()
    near(s.fraction(0), 0.5)
    near(s.fraction(1), 0.5)
    strike()
    assert.equal(s.lowest(), -1)
  }
})

test('只认有效治疗时白露四魂和藿藿六魂都跳过满血治疗，且不会改变治疗量或回调次数', () => {
  for (const effectiveHeal of [false, true]) {
    const { s } = create(hero('1211', 4))
    s.rules = { effectiveHeal }
    let calls = 0
    s.hooks.onHeal = () => {
      calls++
    }
    s.hp[0]--
    near(s.cast(0, 'skill', 0), 1)
    assert.equal(calls, 3)
    near(s.star(0).bonus, effectiveHeal ? 10 : 30)
    pass(s, 0)
    s.cast(0, 'skill', 0)
    pass(s, 0)
    near(s.star(0).bonus, effectiveHeal ? 0 : 30)
    const h = create(hero('1217', 6), friend).s
    h.rules = { effectiveHeal }
    h.hp[0] -= 20
    near(h.cast(0, 'skill', 1), 20)
    near(h.star(0).bonus, 50)
    near(h.star(1).bonus, effectiveHeal ? 0 : 50)
    h.hp[1]--
    near(h.start(1), 1)
    near(h.star(1).bonus, 50)
  }
})

test('火主六魂两种顺序只改变本次盾量，强普、终结技各增加一次防御，普通战技不叠防御', () => {
  for (const shieldBeforeStack of [true, false]) {
    const { s, team } = create(hero('8003', 6), friend)
    s.rules = { shieldBeforeStack }
    const expected = (n: number) => 1000 + Math.min(3, n) * team[0].baseDef * 0.1
    for (const [k, a] of (['basic', 'ult', 'basic', 'ult'] as const).entries()) {
      if (a === 'ult') s.cast(0, a, 0)
      else assert.equal(s.fireEnhanced(0), true)
      s.after(0, a, true)
      near(s.defense(0), expected(k + 1))
      for (const shield of s.shield)
        near(shield, expected(k + Number(!shieldBeforeStack)) * 0.084 + 116)
    }
    s.cast(0, 'skill', 0)
    s.after(0, 'skill', false)
    near(s.shield[0], expected(3) * 0.084 + 116)
    near(s.defense(0), expected(3))
  }
})

test('藿藿优先时同一招先消耗两次禳命，剩余多人由一次穷观阵保全，下一招不重复消耗', () => {
  for (const huohuoFirst of [true, false]) {
    const { s } = create(hero('1208', 2), friend, hero('1003'), hero('1217', 2))
    s.rules = { huohuoFirst }
    s.technique(0)
    s.hooks.canAct = () => false // 仅隔离符玄半血自动翻转
    const hit = () => s.strikeBatch(0, { kind: 'aoe', raw: 100000, hits: [1, 1, 1] }, 80)
    hit()
    near(s.fraction(3), huohuoFirst ? 0.5 : 0.7)
    near(s.fraction(0), huohuoFirst ? 0.5 : 0.7)
    near(s.fraction(1), 0.7)
    near(s.fraction(2), 0.7)
    s.newWave()
    hit()
    assert.equal(s.hp.filter((h) => h > 0).length, huohuoFirst ? 0 : 2)
    if (!huohuoFirst) hit()
    assert.equal(s.lowest(), -1)
  }
})

test('藿藿优先的单人免死保留符玄整招机会，不改变杰帕德自救优先权', () => {
  const { s } = create(hero('1208', 2), hero('1217', 2), hero('1104'), friend)
  s.rules = { huohuoFirst: true }
  s.technique(0)
  s.hooks.canAct = () => false
  const hit = () => s.strikeBatch(0, { kind: 'single', raw: 1e5, target: 0 }, 80)
  for (const hp of [0.5, 0.5, 0.7, 0]) {
    hit()
    near(s.fraction(0), hp)
  }
  const h = create(hero('1104'), hero('1217', 2)).s
  h.rules = { huohuoFirst: true }
  const first = h.strikeBatch(0, { kind: 'single', raw: 1e5, target: 0 }, 80)
  assert.deepEqual(first.fullEnergy, [0])
  h.strikeBatch(1, { kind: 'aoe', raw: 1e5 }, 80)
  near(h.fraction(0), 0.5)
  near(h.fraction(1), 0.5)
})

test('克拉拉家人按一次直接受击判定 35% 自身净化，分段不额外判定，持续伤害不触发', () => {
  const { s, team } = create(hero('1107'), friend)
  const c = new Cleanse(team, 1, 0)
  let cleansed = 0
  c.externalClean = () => {
    cleansed++
    return true
  }
  s.hooks.onCleanse = (source, target) => c.clean(source, target)
  for (let k = 0; k < 1500; k++) {
    s.strikeBatch(k, { kind: 'single', target: 0, raw: 0.1, hits: [1, 2, 3, 4] }, 80)
  }
  assert.ok(Math.abs(cleansed / 1500 - 0.35) < 0.04)
  const prior = cleansed
  for (let k = 0; k < 20; k++) s.dot(0, 0.1, 80)
  assert.equal(cleansed, prior)
  assert.equal(c.clean(0, 1), false)
})

test('白厄单独在场时，弹射中途生命归零不让已离场的符玄重新参与本招分摊', () => {
  const { s, charge, lost } = create(hero('1208', 4), hero('1408'))
  s.technique(0)
  const before = s.hp[0]
  s.hp[1] = 1
  // 模拟场地回调在主体归零后改变判定。免死流程要到整招结束才恢复生命。
  s.hooks.absent = (i) => i === 0 && s.alive(1)
  s.hooks.rescue = (i) => {
    s.hp[i] = s.max[i] * 0.25
    return true
  }
  const result = s.strikeBatch(
    15,
    { kind: 'bounce', targets: Array(9).fill(1), raw: 9000, energy: 10 },
    90,
  )
  assert.equal(result.hits.length, 1)
  assert.equal(result.hits[0].target, 1)
  assert.equal(result.hits[0].shared, undefined)
  near(result.damage, 1)
  near(s.hp[0], before)
  near(s.hp[1], s.max[1] * 0.25)
  assert.deepEqual(charge, [])
  assert.deepEqual(lost, [[1, 1, 'hit']])
  // 下一招重新取得在场名单，符玄已返场后应正常分摊并回能。
  s.hooks.absent = () => false
  const next = s.strikeBatch(16, { kind: 'single', target: 1, raw: 100 }, 90)
  assert.equal(next.hits[0].shared?.target, 0)
  assert.ok(s.hp[0] < before)
  assert.deepEqual(charge, [[0, 5, 1]])
})

test('半血减伤只影响跨线后的命中，各目标独立判断，和已有减伤相加', () => {
  const { s } = create(hero('1002'), hero('1003'))
  s.hp[0] = 2090
  s.hp[1] = 2000
  s.hooks.damageReduction = () => 10
  s.hooks.halfHpReduction = () => 15
  const hit = s.strikeBatch(1, { kind: 'aoe', raw: 300, ignoreDefense: true, hits: [1, 1, 1] }, 80)
  near(hit.hits[0].damage, 90 + 75 + 75)
  near(hit.hits[1].damage, 3 * 75)
  near(s.hp[0], 1850)
  near(s.hp[1], 1775)
})
