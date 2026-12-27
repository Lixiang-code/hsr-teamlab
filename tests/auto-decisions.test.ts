import test from 'node:test'
import assert from 'node:assert/strict'
import { autoCarry, autoReserve, autoShortUlt, autoSkill, autoUltOrder } from '../src/engine/auto'
import { decide } from '../src/engine/strategy'
import { EncounterState } from '../src/engine/encounter'
import { chooseTarget } from '../src/engine/targets'
import { defaultConfig, defaultEncounter, resolve, template, type EnemySpec } from '../src/engine/model'
const hero = (id: string, atk = 1000) => resolve({ ...template(id), atk, cone: '' })
const on = () => true

test('佩拉首动以及后续单敌按四点判定，后续群敌以两点为界', () => {
  const team = [hero('1106')]
  for (const turns of [0, 1, 3])
    for (const enemies of [1, 2, 5])
      for (let sp = 0; sp <= 5; sp++) {
        const threshold = turns === 0 || enemies === 1 ? 4 : 2
        assert.equal(autoSkill(team, 0, sp, 0, false, { turns, enemies }).skill, sp >= threshold)
        assert.equal(
          autoSkill(team, 0, sp, 0, false, { turns, enemies, reserveHeal: true }).skill,
          sp >= threshold + 1,
        )
      }
  // 智能模式固定以佩拉为主输出，不随自动策略的门槛改变。
  const policy = { carry: 0, reserve: 0, secondary: false, savePull: false }
  assert.equal(decide(team, 0, 1, policy, true, false, 0, { reserveHeal: true }).skill, true)
  assert.equal(decide(team, 0, 1, policy, false, false, 0).skill, false)
})

test('布洛妮娅先选拉条目标，再判断对方是否要点数和是否预留治疗点', () => {
  const team = [hero('1101'), hero('1002'), hero('1008'), hero('1105')]
  assert.equal(autoSkill(team, 0, 1, 1, false).skill, false)
  assert.equal(autoSkill(team, 0, 2, 1, false).skill, true)
  assert.equal(autoSkill(team, 0, 1, 1, false, { support: 2 }).skill, true)
  assert.equal(autoSkill(team, 0, 1, 1, false, { supportNeedsPoint: false }).skill, true)
  assert.equal(autoSkill(team, 0, 2, 1, false, { reserveHeal: true }).skill, false)
  assert.equal(autoSkill(team, 0, 3, 1, false, { reserveHeal: true }).skill, true)
  assert.equal(autoSkill(team, 0, 5, 1, false, { support: -1 }).skill, false)
  assert.equal(
    autoReserve(team, on, (j) => j === 3),
    true,
  )
  assert.equal(
    autoReserve(team, (j) => j !== 3, on),
    false,
  )
})

test('停云战技和终结技分别选人，面板或站位改变不会把低级别路径的辅助当输出', () => {
  const team = [hero('1102', 1800), hero('1204', 3500), hero('1202'), hero('1105', 9000)]
  assert.equal(autoCarry(team, 2, on), 1)
  assert.equal(autoCarry(team, 2, on, -1, 'ult'), 0)
  assert.equal(
    autoCarry(team, 2, (j) => j !== 0, -1, 'ult'),
    1,
  )
  assert.equal(
    autoCarry(team, 2, (j) => j !== 1),
    0,
  )
  assert.equal(
    autoCarry(team, 2, (j) => j === 2),
    -1,
  )
  assert.deepEqual(autoUltOrder(team), [2, 0, 1, 3])
  const swapped = [team[1], team[0], team[2], team[3]]
  assert.equal(autoCarry(swapped, 2, on), 0)
  assert.equal(autoCarry(swapped, 2, on, -1, 'ult'), 1)
  // 新增角色不在早期资料名单中，同为限定五星时按首发版本分档。
  swapped[1] = hero('1305', 3800)
  assert.equal(autoCarry(swapped, 2, on, -1, 'ult'), 1)
})

test('银枝能量不足 180 时，已知阶级优先使用敌人构成而非通用斩杀线', () => {
  assert.ok(autoShortUlt(1, 1, false, false))
  assert.ok(autoShortUlt(4, 4, false, false))
  assert.ok(autoShortUlt(5, 4, true, false))
  assert.equal(autoShortUlt(4, 3, true, true), false)
  assert.equal(autoShortUlt(1, 0, true, true), false)
  assert.equal(autoShortUlt(1, 0, false, true), true)
})

test('战技点储备不阻止零成本技能，卡芙卡保留高优先级，真理医生残点技能需已有负面', () => {
  const choose = (id: string, sp: number, debuffs = 0) =>
    autoSkill([hero(id)], 0, sp, 0, false, { reserveHeal: true, debuffs }).skill
  assert.ok(choose('1008', 0))
  assert.ok(choose('1005', 1))
  assert.equal(choose('1005', 0), false)
  assert.equal(choose('1305', 2), false)
  assert.equal(choose('1305', 2, 1), true)
  assert.equal(choose('1305', 1, 4), false)
  assert.equal(autoSkill([hero('1207')], 0, 1, 0, true).skill, false)
  assert.equal(autoSkill([hero('1303')], 0, 1, 0, false).skill, true)
})

test('真理战技按负面数、终结技按血量择敌，银狼只对缺弱点的精英植入，显式优先级覆盖自动规则', () => {
  const enemy = (
    hp: number,
    rank: 'normal' | 'elite',
    weaknesses: EnemySpec['weaknesses'] = [],
  ): EnemySpec => ({ hp, rank, spd: 1, weaknesses, rawDamage: 0, toughness: 100 })
  const enemies = [enemy(300, 'normal'), enemy(10000, 'elite', ['风']), enemy(4000, 'elite')]
  const roster = [hero('1002'), hero('1006'), hero('1305'), hero('1201')]
  const f = new EncounterState(
    { ...defaultConfig(), team: roster, encounter: { ...defaultEncounter(), enemies } },
    roster,
    0,
  )
  const auto = { debuffs: (j: number) => [0, 1, 3][j] }
  assert.equal(chooseTarget(f, roster[0], 'skill', auto), 0)
  assert.equal(chooseTarget(f, roster[1], 'skill', auto), 2)
  assert.equal(chooseTarget(f, roster[2], 'skill', auto), 2)
  assert.equal(chooseTarget(f, roster[2], 'ult', auto), 1)
  assert.equal(chooseTarget(f, roster[3], 'basic', { ...auto, enhancedBlast: true }), 1)
  assert.equal(chooseTarget(f, roster[0], 'skill'), 1)
  f.target.priority = 'low'
  assert.equal(chooseTarget(f, roster[2], 'skill', auto), 0)
  assert.equal(chooseTarget(f, roster[2], 'ult', auto), 0)
  f.foes[0].hp = 0
  assert.equal(chooseTarget(f, roster[2], 'ult', auto), 2)
})
