import test from 'node:test'
import assert from 'node:assert/strict'
import { template, resolve, type Unit } from '../src/engine/model'
import { Survival } from '../src/engine/survival'

function unit(id: string, hp = 4000, def = 1000) {
  return resolve({ ...template(id), cone: '', hp, def, err: 100 })
}
function fight(...team: Unit[]) {
  return new Survival(team, 19, 0)
}
function turn(s: Survival, i: number) {
  const n = s.start(i)
  s.end(i)
  return n
}
function near(x: number, y: number, tolerance = 1e-8) {
  assert.ok(Math.abs(x - y) < tolerance, '实际 ' + x + '，预期 ' + y)
}
function strikeAt(s: Survival, target: number, raw: number) {
  // 用零伤害预查一个对应目标的固定样本，不依赖随机数生成器的具体输出。
  for (let i = 0; i < 1000; i++) if (s.strike(i, 0, 80).target === target) return s.strike(i, raw, 80)
  throw new Error('未找到目标槽位 ' + target)
}
function rate(s: Survival, target: number) {
  let hits = 0
  for (let i = 0; i < 20000; i++) if (s.strike(i, 0, 80).target === target) hits++
  return hits / 20000
}

test('单体攻击按敌方等级与目标防御力减伤，过量伤害不计，阵亡后不再选中', () => {
  const s = fight(unit('1002', 1500))
  near(s.strike(0, 1600, 80).damage, 800)
  near(s.strike(1, 1100, 100).damage, 600)
  near(s.strike(2, 1600, 80).damage, 100)
  near(s.taken, 1500)
  assert.equal(s.alive(0), false)
  assert.equal(s.lowest(), -1)
  assert.equal(s.fraction(0), 0)
  assert.deepEqual(s.strike(3, 1000, 80), { target: -1, damage: 0, absorbed: 0 })
})

test('仇恨按存活角色权重归一化，杰帕德额外行迹增加 300%', () => {
  const team = [unit('1104'), unit('1002'), unit('1105'), unit('1109')]
  const s = fight(...team)
  near(rate(s, 0), 600 / 900, 0.015)
  s.hp[0] = 0
  assert.equal(rate(s, 0), 0)
  near(rate(s, 1), 75 / 300, 0.015)
  const a = fight(...team),
    b = fight(...team)
  for (let i = 0; i < 20; i++) assert.deepEqual(a.strike(i, 30, 80), b.strike(i, 30, 80))
})

test('克拉拉终结技提高仇恨并乘算减伤，两个本人回合后恢复', () => {
  const s = fight(unit('1107', 10000), unit('1105'))
  near(strikeAt(s, 0, 2000).damage, 900)
  s.cast(0, 'ult', 0)
  near(rate(s, 0), 750 / 850, 0.015)
  near(strikeAt(s, 0, 2000).damage, 675)
  turn(s, 1)
  turn(s, 0)
  near(strikeAt(s, 0, 2000).damage, 675)
  turn(s, 0)
  near(strikeAt(s, 0, 2000).damage, 900)
  near(rate(s, 0), 125 / 225, 0.015)
})

test('娜塔莎在 30% 生命边界追加治疗量，三次持续治疗按结算时的生命比例重算', () => {
  const s = fight(unit('1105'), unit('1002', 10000))
  s.hp[1] = 3000
  // 首次 (4000×10.5%+280)×1.60。随后三次 (4000×7.2%+192)×1.10。
  near(s.cast(0, 'skill', 1), 1120)
  near(turn(s, 0), 0)
  for (let i = 0; i < 3; i++) near(turn(s, 1), 528)
  near(turn(s, 1), 0)
  near(s.healed, 2704)
  near(s.hp[1], 5704)
})

test('持续治疗刷新不重复叠层，终结技只计实际治疗，不会复活已倒下成员', () => {
  const s = fight(unit('1105'), unit('1002', 10000), unit('1009'))
  s.hp[1] = 4000
  s.hp[2] = 0
  near(s.cast(0, 'skill', 1), 770)
  near(s.cast(0, 'skill', 1), 770)
  near(turn(s, 1), 528)
  near(s.cast(0, 'ult', 1), 1012)
  s.hp[1] = 9995
  near(s.cast(0, 'ult', 1), 5)
  assert.equal(s.alive(2), false)
  near(turn(s, 1), 0)
})

test('玲可战技增加生命上限，毁灭目标获得嘲讽，前两次持续治疗强化，第三次恢复普通', () => {
  const lynx = { ...unit('1110'), err: 125 }
  const s = fight(lynx, unit('1109', 10000))
  s.hp[1] = 1000
  near(s.cast(0, 'skill', 1), 800)
  near(s.max[1], 10500)
  near(rate(s, 1), 750 / 850, 0.015)
  assert.deepEqual(strikeAt(s, 1, 200).bonusEnergy, [2.5, 0])
  near(turn(s, 1), 540)
  near(turn(s, 1), 540)
  near(s.max[1], 10000)
  near(rate(s, 1), 125 / 225, 0.015)
  assert.equal(strikeAt(s, 1, 200).bonusEnergy, undefined)
  near(turn(s, 1), 240)
  near(turn(s, 1), 0)
})

test('玲可对巡猎不增加嘲讽。全体终结技为存活成员分别施加三回合持续治疗', () => {
  const s = fight(unit('1110'), unit('1002', 10000))
  s.hp[1] = 1000
  s.cast(0, 'skill', 1)
  near(rate(s, 1), 75 / 175, 0.015)
  turn(s, 1)
  turn(s, 1)
  s.hp[0] = 1000
  near(s.cast(0, 'ult', 1), 1800)
  for (let i = 0; i < 3; i++) {
    near(turn(s, 0), 240)
    near(turn(s, 1), 240)
  }
  near(turn(s, 1), 0)
})

test('白露弹射可命中同一成员，过量治疗不计入有效治疗', () => {
  const s = fight(unit('1211'))
  s.hp[0] = 1
  near(s.cast(0, 'skill', 0), 780 * (1 + 0.85 + 0.85 ** 2))
  near(s.healed, s.hp[0] - 1)
  s.hp[0] = 3900
  near(s.cast(0, 'skill', 0), 100)
})

test('白露生息在伤害后恢复，延长持续时间不会刷新已消耗次数', () => {
  const s = fight(unit('1211', 4000))
  s.hp[0] = 1500
  near(s.cast(0, 'ult', 0), 900)
  near(s.strike(0, 1000, 80).damage, 450)
  near(s.hp[0], 2310)
  s.cast(0, 'ult', 0)
  turn(s, 0)
  turn(s, 0)
  near(s.strike(1, 1000, 80).damage, 450)
  near(s.strike(2, 1000, 80).damage, 450)
  near(s.strike(3, 1000, 80).damage, 500)
})

test('白露每场可挽救一名其他队友，不能挽救自身', () => {
  const s = fight(unit('1211'), unit('1002'))
  strikeAt(s, 1, 100000)
  near(s.hp[1], 1200)
  near(s.healed, 1200)
  strikeAt(s, 1, 100000)
  assert.equal(s.hp[1], 0)
  const solo = fight(unit('1211'))
  solo.strike(0, 100000, 80)
  assert.equal(solo.alive(0), false)
})

test('三月七护盾以施放瞬间的 30% 血线判定嘲讽，四回合到期', () => {
  const s = fight(unit('1001', 4000, 2000), unit('1002'))
  s.hp[1] = 1200
  near(s.cast(0, 'skill', 1), 1900)
  near(s.cast(0, 'skill', 1), 0)
  near(rate(s, 1), 450 / 600, 0.015)
  for (let i = 0; i < 3; i++) turn(s, 1)
  near(s.shield[1], 1900)
  turn(s, 1)
  near(s.shield[1], 0)
  s.hp[1] = 1199
  s.cast(0, 'skill', 1)
  near(rate(s, 1), 75 / 225, 0.015)
})

test('不同来源护盾并行扣减，取最厚值，杰帕德首次致命受击回半血并标记满能', () => {
  const s = fight(unit('1001', 4000, 2000), unit('1104', 4000, 2000), unit('1002'))
  near(s.cast(0, 'skill', 2), 1900)
  near(s.cast(1, 'ult', 1), 3000)
  assert.deepEqual(s.shield, [1500, 1500, 1900])
  const a = strikeAt(s, 2, 2000)
  near(a.absorbed, 1000)
  near(a.damage, 0)
  near(s.shield[2], 900)
  const b = strikeAt(s, 2, 3000)
  near(b.absorbed, 900)
  near(b.damage, 600)
  near(s.taken, 600)
  near(s.shield[2], 0)
  for (let i = 0; i < 3; i++) turn(s, 1)
  near(s.shield[1], 0)
  assert.equal(strikeAt(s, 1, 100000).fullEnergy, 1)
  near(s.hp[1], 2000)
  assert.equal(strikeAt(s, 1, 100000).fullEnergy, undefined)
  assert.equal(s.alive(1), false)
})

test('治疗策略按最低生命比例判定，阵亡成员不占用目标或主动施放', () => {
  const s = fight(unit('1105'), unit('1002', 10000), unit('1109'))
  assert.equal(s.skillTarget(0, false), -1)
  assert.equal(s.ultTarget(0, true), -1)
  s.hp[1] = 6000
  s.hp[2] = 2800
  assert.equal(s.lowest(), 1)
  assert.equal(s.skillTarget(0, false), -1)
  assert.equal(s.skillTarget(0, true), 1)
  assert.equal(s.ultTarget(0, true), 1)
  s.hp[1] = 5000
  assert.equal(s.ultTarget(0, false), 1)
  s.hp[1] = 0
  assert.equal(s.lowest(), 2)
  s.hp[0] = 0
  assert.equal(s.skillTarget(0, true), -1)
  near(s.cast(0, 'ult', 2), 0)
})

test('入场后获得防护不扣时长，最后一回合直到全部插入事件结束仍有盾', () => {
  const s = fight(unit('1104'), unit('1002'))
  s.start(1)
  s.cast(0, 'ult', 1)
  s.end(1)
  turn(s, 1)
  turn(s, 1)
  s.start(1)
  near(s.shield[1], 1050)
  near(strikeAt(s, 1, 200).absorbed, 100)
  near(s.shield[1], 950)
  s.end(1)
  near(s.shield[1], 0)
  s.end(1)
  near(s.shield[1], 0)
})

test('同一行动内以相同持续时间刷新同源盾，离场不扣新盾一回合', () => {
  const s = fight(unit('1001'), unit('1002'))
  s.cast(0, 'skill', 1)
  s.start(1)
  s.cast(0, 'skill', 1)
  s.end(1)
  for (let k = 0; k < 3; k++) turn(s, 1)
  near(s.shield[1], 1330)
  turn(s, 1)
  near(s.shield[1], 0)
})

test('行动中刷新的持续治疗不提前扣减，重复进入不会再次触发', () => {
  const s = fight(unit('1105'), unit('1002', 12000))
  s.hp[1] = 4000
  s.cast(0, 'skill', 1)
  near(s.start(1), 528)
  near(s.start(1), 0)
  s.cast(0, 'skill', 1)
  s.end(1)
  for (let k = 0; k < 3; k++) near(turn(s, 1), 528)
  near(turn(s, 1), 0)
})

test('克拉拉最后一回合离场前仍有终结技减伤，插入重施后再保留两回合', () => {
  const s = fight(unit('1107', 10000))
  s.cast(0, 'ult', 0)
  turn(s, 0)
  s.start(0)
  near(s.strike(0, 2000, 80).damage, 675)
  s.cast(0, 'ult', 0)
  s.end(0)
  turn(s, 0)
  s.start(0)
  near(s.strike(1, 2000, 80).damage, 675)
  s.end(0)
  near(s.strike(2, 2000, 80).damage, 900)
})

test('受击归零时先触发濒死检查，再执行一次自救；未归零时没有濒死事件', () => {
  const s = fight(unit('1104'))
  const seen: number[][] = []
  const record = (i: number) => seen.push([i, s.hp[i]])
  s.strike(0, 100, 80, record)
  assert.deepEqual(seen, [])
  s.strike(1, 100000, 80, record)
  assert.deepEqual(seen, [[0, 0]])
  assert.equal(s.hp[0], 2000)
  s.strike(2, 100000, 80, record)
  assert.deepEqual(seen, [
    [0, 0],
    [0, 0],
  ])
  assert.equal(s.alive(0), false)
})

test('白露过量治疗只按生命白值提高上限，插入期间获得的加成不在本次离场扣除', () => {
  const party = [unit('1211'), unit('1002')]
  const s = fight(...party)
  s.start(1)
  near(s.cast(0, 'ult', 1), 0)
  s.end(1)
  near(s.max[1], 4000 + 882 * 0.1)
  near(s.max[0], 4000 + party[0].baseHp * 0.1)
  near(s.healed, 0)
  turn(s, 1)
  s.start(1)
  near(s.max[1], 4088.2)
  s.end(1)
  near(s.max[1], 4000)
  near(s.hp[1], 4000)
})

test('娜塔莎装备模式行迹与一件两件套治疗加成只加一次，术后对话仅额外放大终结技', () => {
  const nat = resolve({
    ...template('1105'),
    mode: 'gear',
    heal: 0,
    cone: '21000',
    set1: '101',
    set2: '',
    rank: 1,
    hp: 0,
  })
  const s = fight(nat, unit('1002', 10000))
  near(nat.heal, 20)
  s.hp[1] = 4000
  near(s.cast(0, 'skill', 1), (0.105 * nat.hp + 280) * 1.2)
  s.hp[1] = 4000
  near(s.cast(0, 'ult', 1), (0.138 * nat.hp + 368) * 1.32)
})
