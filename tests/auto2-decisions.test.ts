import test from 'node:test'
import assert from 'node:assert/strict'
import { autoCarry, autoUltOrder } from '../src/engine/auto'
import { auto2Skill, auto2Reserve, auto2Target, auto2Ult } from '../src/engine/auto2'
import { EncounterState } from '../src/engine/encounter'
import {
  chars,
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  type EnemySpec,
  type Member,
} from '../src/engine/model'

const unit = (id: string, stats: Partial<Member> = {}) =>
  resolve({ ...template(id, 100), atk: 2000, hp: 4000, cone: '', ...stats })
const on = () => true
const group = (...ids: string[]) => ids.map((id) => unit(id))
const enemy = (
  hp: number,
  rank: 'normal' | 'elite' = 'normal',
  weaknesses: EnemySpec['weaknesses'] = [],
): EnemySpec => ({ hp, spd: 30, toughness: 100, weaknesses, rawDamage: 0, rank })
function field(ids: string[], waves = [enemy(1e6, 'elite')]) {
  const team = ids.map((id) => ({ ...template(id, 100), hp: 4000, cone: '' }))
  const cfg = { ...defaultConfig(), team, encounter: { ...defaultEncounter(), waves: [waves] } }
  return new EncounterState(cfg, team.map(resolve), 0)
}
test('20 名角色在没点时不透支，明确的免费技能除外', () => {
  const roster = chars.filter((c) => c.release.startsWith('2.'))
  assert.equal(roster.length, 20)
  for (const u of roster) {
    const t = group(u.id, '1002', '1003', '1105')
    assert.equal(auto2Skill(t, 0, 0, true).skill, false, u.name)
    if (t[0].p.role !== '生存')
      assert.equal(auto2Skill(t, 0, 1, true, { reserveHeal: true }).skill, false, u.name)
  }
  assert.equal(auto2Skill(group('1306'), 0, 0, true, { cost: 0 }).skill, true)
  assert.equal(auto2Skill(group('1310'), 0, 0, true, { cost: 0, transformed: true }).skill, true)
})
test('虚无点数边界按实耗和可用点判断，椒丘 3 点，黑天鹅单敌 1 点、多敌 2 点', () => {
  for (const [id, n, limit] of [
    ['1307', 1, 1],
    ['1307', 3, 2],
    ['1218', 1, 3],
    ['1218', 3, 3],
  ] as const) {
    const fight = field(
      [id, '1002', '1003', '1105'],
      Array.from({ length: n }, () => enemy(1e5)),
    )
    for (const reserveHeal of [true, false])
      for (let sp = 0; sp <= 5; sp++) {
        const d = auto2Skill(fight.team, 0, sp, true, { fight, reserveHeal })
        assert.equal(d.skill, sp >= limit + Number(reserveHeal))
      }
  }
})
test('砂金按有无盾判断。全员只剩一点盾仍可普攻，四点时主动叠盾，阵亡者不补盾', () => {
  const fight = field(['1304', '1003', '1002', '1105'])
  const cast = (sp: number) => auto2Skill(fight.team, 0, sp, true, { fight }).skill
  fight.life.shield.fill(1)
  assert.equal(cast(3), false)
  assert.equal(cast(4), true)
  fight.life.shield[2] = 0
  assert.equal(cast(1), true)
  fight.life.hp[2] = 0
  assert.equal(cast(1), false)
})
test('灵砂浮元剩余 0、4、5 次分别判断，缺血线时优先治疗；加拉赫持有强化普攻时先用普攻', () => {
  const f = field(['1222', '1301', '1304', '1105'])
  const act = (rabbitCount: number, sp: number) =>
    auto2Skill(f.team, 0, sp, true, { fight: f, rabbitCount }).skill
  for (const n of [0, 1, 4, 5])
    for (let sp = 0; sp <= 5; sp++) assert.equal(act(n, sp), sp > 0 && (n === 0 || (n <= 4 && sp >= 4)))
  assert.equal(auto2Reserve(f.team, 0, f, 0), true)
  assert.equal(auto2Reserve(f.team, 0, f, 1), false)
  f.life.hp[2] = 2001
  assert.equal(act(5, 1), false)
  f.life.hp[2] = 2000
  assert.equal(act(5, 1), true)
  assert.equal(auto2Reserve(f.team, 1, f), true)
  assert.equal(auto2Skill(f.team, 1, 1, true, { fight: f }).skill, true)
  assert.equal(auto2Skill(f.team, 1, 1, false, { fight: f, active: true }).skill, false)
  assert.equal(auto2Ult(f.team, 1, 1, { fight: f }), true)
  f.life.hp[2] = 0
  assert.equal(auto2Ult(f.team, 1, 3, { fight: f }), false)
  assert.equal(auto2Ult(f.team, 1, 3, { fight: f, superBreak: true }), true)
  assert.equal(auto2Reserve(f.team, 0, f, 2), false)
})
test('星期日与花火对最后一点的处理不同，蒙福者可触发战技点返还', () => {
  const team = group('1313', '1306', '1102', '1105')
  assert.equal(auto2Skill(team, 0, 1, true, { support: 2 }).skill, false)
  assert.equal(auto2Skill(team, 0, 1, true, { support: 2, blessed: true }).skill, true)
  assert.equal(auto2Skill(team, 0, 1, true, { support: 2, supportNeedsPoint: false }).skill, true)
  assert.equal(auto2Skill(team, 1, 1, true, { support: 2 }).skill, true)
  assert.equal(auto2Skill(team, 0, 5, true, { support: -1 }).skill, false)
  assert.equal(auto2Skill(team, 1, 5, true, { support: -1 }).skill, false)
})
test('忘归人比较输出者击破特攻，先于开拓者和加拉赫，缺候选时选灵砂或自己', () => {
  const team = [
    unit('1225'),
    unit('1310', { break: 210 }),
    unit('1315', { break: 250 }),
    unit('8005', { break: 300 }),
  ]
  assert.equal(autoCarry(team, 0, on, 1), 2)
  assert.equal(
    autoCarry(team, 0, (j) => j !== 2, 2),
    1,
  )
  assert.equal(
    autoCarry(team, 0, (j) => j === 0 || j === 3),
    0,
  )
  team[1] = unit('1222', { break: 280 })
  assert.equal(autoCarry(team, 0, on), 2)
  team[2] = unit('1301', { break: 290 })
  assert.equal(autoCarry(team, 0, on), 1)
  team[2] = unit('1002', { break: 0 })
  assert.equal(autoCarry(team, 0, on), 1)
})
test('师父优先级同档按面板速度，翡翠优先选择智识，没有可用队友时只有翡翠可指定自己', () => {
  const t = [
    unit('1224'),
    unit('1003', { spd: 141, atk: 4000 }),
    unit('1220', { spd: 142 }),
    unit('1308', { spd: 170 }),
  ]
  assert.equal(autoCarry(t, 0, on, 1), 2)
  assert.equal(
    autoCarry(t, 0, (j) => j !== 2),
    1,
  )
  assert.equal(
    autoCarry(t, 0, (j) => j === 0 || j === 3),
    3,
  )
  assert.equal(
    autoCarry(t, 0, (j) => j === 0),
    -1,
  )
  const j = [unit('1314'), unit('1220', { atk: 5000 }), unit('1003'), unit('1105')]
  assert.equal(autoCarry(j, 0, on), 2)
  assert.equal(
    autoCarry(j, 0, (i) => i !== 2),
    1,
  )
  assert.equal(
    autoCarry(j, 0, (i) => i === 0 || i === 3),
    0,
  )
})
test('星期日可大黄泉飞霄，停云回能跳过特殊能量角色。智能与自动保持独立顺序', () => {
  const t = group('1313', '1308', '1202', '1220')
  assert.equal(autoCarry(t, 0, on, 1, 'ult'), 1)
  assert.equal(autoCarry(t, 0, on, 3, 'ult'), 3)
  assert.equal(autoCarry(t, 2, on, 1, 'ult'), 0)
  assert.equal(
    autoCarry(t, 2, (j) => j !== 0, 1, 'ult'),
    -1,
  )
  const team = group('1313', '8005', '1225', '1303')
  assert.deepEqual(autoUltOrder(team, false), [3, 2, 1, 0])
  assert.deepEqual(autoUltOrder(team, true), [0, 1, 3, 2])
})
test('知更鸟仅在自己即将出手时保留；飞霄和云璃在满足最低能量时就允许插大', () => {
  const team = group('1309', '1220', '1221', '1222')
  assert.equal(auto2Ult(team, 0, 3, { beforeOwnAction: true }), false)
  assert.equal(auto2Ult(team, 0, 3, { beforeOwnAction: false }), true)
  for (const [i, need] of [
    [1, 6],
    [2, 120],
  ]) {
    assert.equal(auto2Ult(team, i, 3, { energy: need - 1 }), false)
    assert.equal(auto2Ult(team, i, 3, { energy: need, nextEnemy: false }), true)
  }
  assert.equal(auto2Ult(team, 3, 3, { rabbitCount: 0 }), true)
})
test('波提欧满三层后改变对峙目标。飞霄战技收割、终结技找大目标。貊泽优先残血', () => {
  const f = field(
    ['1315', '1220', '1223', '1105'],
    [
      enemy(80000, 'normal', ['物理']),
      enemy(1e6, 'elite', ['物理']),
      enemy(20000),
      enemy(7e5, 'elite'),
    ],
  )
  assert.equal(auto2Target(f, f.team[0], 'skill', false, 2), 0)
  assert.equal(auto2Target(f, f.team[0], 'skill', false, 3), 1)
  assert.equal(auto2Target(f, f.team[0], 'ult'), 3)
  assert.equal(auto2Target(f, f.team[1], 'skill'), 2)
  assert.equal(auto2Target(f, f.team[1], 'ult'), 1)
  assert.equal(auto2Target(f, f.team[2], 'ult'), 2)
  assert.equal(auto2Target(f, f.team[2], 'skill'), 2)
  f.foes[2].hp = 0
  assert.equal(auto2Target(f, f.team[2], 'skill'), 0)
  f.target.priority = 'low'
  assert.equal(auto2Target(f, f.team[1], 'ult'), undefined)
})
test('流萤强化战技扩散按存活邻位取覆盖数，最后一名残血敌人可用强化普攻收尾', () => {
  const fight = field(
    ['1310', '1307', '1317', '1308'],
    [enemy(1), enemy(10), enemy(1e6, 'elite'), enemy(2)],
  )
  fight.foes[1].hp = 0
  const u = fight.team[0]
  assert.equal(auto2Target(fight, u, 'skill', true), 2)
  assert.equal(auto2Target(fight, u, 'skill', false), undefined)
  assert.equal(auto2Skill(fight.team, 0, 3, true, { fight, transformed: true }).skill, true)
  fight.foes[0].hp = fight.foes[2].hp = 0
  assert.equal(auto2Skill(fight.team, 0, 3, true, { fight, transformed: true }).skill, false)
  assert.equal(auto2Skill(fight.team, 0, 3, true, { fight, transformed: false }).skill, true)
})

test('全员低血、全员缺盾都不会让旧版生存位选择覆盖任何 2.x 角色的决策', () => {
  for (const { id, name } of chars.filter((c) => c.release.startsWith('2.'))) {
    const f = field([id, '1105', '1110', '1211'])
    for (const fraction of [1, 0.49, 0.01]) {
      f.life.hp.forEach((_, j) => (f.life.hp[j] = f.life.max[j] * fraction))
      f.life.shield.fill(0)
      assert.equal(f.life.skillTarget(0, false), -1, name)
      assert.equal(f.life.skillTarget(0, true), -1, name)
      assert.equal(f.life.ultTarget(0, false), -1, name)
    }
  }
})
