import assert from 'node:assert/strict'
import test from 'node:test'
import {
  asAxiomEffects,
  asBreakEffects,
  asCanSummon,
  asConductorOpening,
  asDamageTaken,
  asEnemyName,
  asGuardDamage,
  asRangerRules,
  asResistance,
  asStages,
  asStarGoals,
  asSummon,
  scoreAs,
} from '../src/engine/challengeAS'
import { defaultConfig, resolve } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { stageSetup } from '../src/engine/stageSetup'

const conductor = 'as-3022-4-1',
  pollux = 'as-3022-4-2',
  silver = 'as-3022-4-3',
  cocolia = 'as-3001-4-1'

test('末日幻影三期常规各有四档双节点，星启节点单列且生命条、波次与正式服明确区分', () => {
  assert.equal(asStages.length, 26)
  assert.equal(new Set(asStages.map((stage) => stage.id)).size, 26)
  for (const season of ['3022', '3001', '3023'])
    for (const [floor, level] of [60, 70, 80, 90].entries())
      for (const node of [1, 2]) {
        const stage = asStages.find((row) => row.id === 'as-' + season + '-' + (floor + 1) + '-' + node)
        assert.ok(stage)
        assert.equal(stage.level, level)
        assert.equal(stage.limit, 2000)
        assert.equal(stage.waves.length, 1)
        assert.ok(stage.waves[0][stage.bossSlot].phaseHP)
        assert.equal(stage.axioms.length, 3)
      }
  assert.equal(asStages.find((stage) => stage.id === conductor)!.stageId, 420564)
  assert.deepEqual(asSummon(conductor, '501402404')?.phaseHP, [19357998, 23229598])
  assert.equal(asSummon(conductor, '5014020')?.spd, 176.88)
  assert.equal(asSummon(pollux, '401403604')?.toughness, 800)
  assert.deepEqual(asSummon(pollux, '4014036')?.phaseHP, [29696933, 29696933])
  assert.equal(asSummon(silver, '302401304')?.hp, 13198637)
  const first = asStages.find((stage) => stage.id === cocolia)!
  assert.equal(first.waves[0].length, 2)
  assert.equal(first.waves[0][1].hp, 659932)
  assert.equal(first.waves[0][0].phase2Speed, 165)
})

test('末日召唤使用实例的弱点、抗性和污染等级，双臂生命由首领共享', () => {
  assert.deepEqual(asSummon(pollux, '4012070')?.weaknesses, ['风', '虚数'])
  assert.deepEqual(asSummon(pollux, '401207704')?.weaknesses, ['冰', '量子'])
  assert.equal(asSummon(pollux, '4012070')?.hp, 29696933)
  assert.equal(asSummon(silver, '3021040')?.weaknesses.length, 0)
  assert.equal(asResistance(conductor, '5014020', '雷'), 60)
  assert.equal(asResistance(cocolia, '1005010', '虚数'), 60)
  assert.equal(asResistance(pollux, '4012077', '冰'), 0)
  assert.equal(asEnemyName(conductor, '5014020'), '含辛茹苦的列车长')
  assert.equal(asSummon(conductor, '501402404')?.pollution, undefined)
  assert.equal(asSummon(conductor, '5013050')?.pollution, 3)
  assert.equal(asSummon('as-3022-3-1', '5013050')?.pollution, 2)
  assert.equal(asSummon(conductor, '5013060')?.pollution, undefined)
  assert.deepEqual(asSummon(cocolia, '1002014')?.weaknesses, ['风', '量子'])
  assert.equal(asCanSummon(cocolia, '1002014'), true)
  assert.equal(asCanSummon(cocolia, '1002050'), false)
  assert.equal(asCanSummon('moc-unknown', '1002050'), true)
})

test('终焉公理只能选择当前节点的方案并默认无公理', () => {
  const stage = asStages.find((row) => row.id === silver)!
  assert.deepEqual(
    stage.choices?.map((choice) => choice.key),
    ['none', '3111092', '3111093', '3111089'],
  )
  assert.deepEqual(asAxiomEffects(silver, 'none'), {})
  assert.deepEqual(asAxiomEffects(pollux, '3111096'), {})
  assert.deepEqual(asAxiomEffects(conductor, '3111096'), {
    skillUltimate: 50,
    ultimatePunchline: 10,
  })
  assert.deepEqual(asAxiomEffects(pollux, '3111065'), { memospriteIgnore: 20 })
  assert.deepEqual(asAxiomEffects(silver, '3111093'), { enemyRes: { 风: -40, 雷: -40 } })
  assert.deepEqual(asAxiomEffects(pollux, '3111066'), { skill: 30, lowHpTurnHeal: 15 })
  assert.deepEqual(asAxiomEffects(pollux, '3111067'), { onUltEfficiency: 100, onUltCD: 40 })
  assert.deepEqual(asAxiomEffects(conductor, '3111094'), { teamElation: [0, 10, 20, 30, 60] })
  assert.deepEqual(asAxiomEffects(conductor, '3111095'), { leadJoyAmp: 20, leadJoyPunch: 10 })
  assert.deepEqual(asAxiomEffects(cocolia, '3111011'), { dotStored: 170 })
  assert.deepEqual(asAxiomEffects('as-3001-4-2', '3111012'), { followStored: 200 })
  for (const stage of asStages) assert.equal(stage.choices?.length, 4)
})

test('守备减伤、击破易伤、阶段恢复以及每期末法余烬分别结算', () => {
  assert.equal(asGuardDamage(conductor, false), 0.5)
  assert.equal(asGuardDamage(conductor, true), 2)
  assert.equal(asGuardDamage(conductor, false, true), 1)
  assert.equal(asGuardDamage(silver, false), 0.5)
  assert.equal(asGuardDamage(cocolia, false), 0.5)
  assert.equal(asGuardDamage(cocolia, true), 2)
  assert.equal(asDamageTaken(conductor, 'skill'), 25)
  assert.equal(asDamageTaken(pollux, 'elation'), 15)
  assert.equal(asDamageTaken(cocolia, 'break'), 15)
  assert.equal(asDamageTaken(cocolia, 'superBreak'), 40)
  assert.deepEqual(asBreakEffects(pollux), {
    readyUltimates: true,
    cleanseControl: true,
    restoreSkillPoints: false,
    bossActionValue: 150,
  })
  assert.deepEqual(asBreakEffects(cocolia), {
    readyUltimates: true,
    cleanseControl: false,
    restoreSkillPoints: true,
    bossActionValue: null,
  })
})

test('破晓力场的召唤数量、计数门槛、受击充能与难度四减伤按专属规则', () => {
  assert.deepEqual(asConductorOpening(conductor, 1), ['5013050', '5013070'])
  assert.deepEqual(asConductorOpening(conductor, 2), ['5013050', '5013070', '5013040', '5013060'])
  assert.deepEqual(asConductorOpening(pollux, 2), [])
  assert.deepEqual(asRangerRules(conductor, '5013050'), {
    element: '火',
    hits: 16,
    normalCharge: 1,
    elationCharge: 2,
    damageFactor: 0.25,
  })
  assert.equal(asRangerRules('as-3022-2-1', '5013052')?.hits, 8)
  assert.equal(asRangerRules('as-3022-3-1', '5013052')?.damageFactor, 1)
})

test('失败仅按每段首领生命计分，击败后加剩余行动值，星启单独有棱彩目标', () => {
  assert.equal(scoreAs(conductor, { clearAV: null, bossPhase: 1, bossHp: 19357998 / 2 }), 500)
  assert.equal(scoreAs(conductor, { clearAV: null, bossPhase: 2, bossHp: 23229598 }), 1000)
  assert.equal(scoreAs(conductor, { clearAV: null, bossPhase: 2, bossHp: 23229598 / 2 }), 1500)
  assert.equal(scoreAs(conductor, { clearAV: 699.25, bossPhase: 2, bossHp: 0 }), 3300)
  assert.equal(scoreAs(conductor, { clearAV: 2000, bossPhase: 2, bossHp: 0 }), 2000)
  assert.deepEqual(asStarGoals(false), { stars: [4000, 5200, 6600] })
  assert.deepEqual(asStarGoals(true), { stars: [6000, 7800, 9900], prismatic: 10200 })
})

test('领航冥茫标准入口让破晓力场和共享双臂在行动值零进入真实战场', () => {
  function firstEvent(stageId: string, action: string) {
    const cfg = stageSetup({ ...defaultConfig(), strategy: 'auto', samples: 1 }, stageId)
    const units = cfg.team.map(resolve)
    const result = run(cfg, units, optimize(cfg, units), 0, true)
    const event = result.events.find((entry) => entry.action === action)
    assert.ok(event?.frame?.enemies)
    assert.equal(event.av, 0)
    assert.ok(Number.isInteger(result.combat?.stageScore))
    return event.frame.enemies
  }
  const conductorUnits = firstEvent(conductor, '洗地机之乱')
  assert.deepEqual(
    conductorUnits.map((enemy) => enemy.enemyId),
    ['5014020', '5013050', '5013070'],
  )
  assert.ok(conductorUnits[0].status?.includes('物理伤害免疫'))
  assert.ok(conductorUnits[0].status?.includes('韧性保护'))
  for (const ranger of conductorUnits.slice(1)) {
    assert.ok(ranger.status?.includes('破晓力场 0/16'))
    assert.ok(ranger.status?.includes('污染等级 3'))
  }
  const polluxUnits = firstEvent(pollux, '濒死之梦，浓烟似墨')
  assert.ok(polluxUnits.every((enemy) => enemy.shared === '4014030' && enemy.hp === 29696933))
  assert.deepEqual(
    polluxUnits.map((enemy) => enemy.toughness),
    [800, 60, 60],
  )
})
