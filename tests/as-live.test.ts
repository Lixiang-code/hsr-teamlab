import assert from 'node:assert/strict'
import test from 'node:test'
import type { Hooks } from '../src/engine/bossField'
import { EncounterState } from '../src/engine/encounter'
import { defaultConfig, resolve, template, type Member } from '../src/engine/model'
import { optimize, run, type Event } from '../src/engine/rotation'
import { stageSetup } from '../src/engine/stageSetup'

const conductor = 'as-3022-4-1'
const pollux = 'as-3022-4-2'
const knight = 'as-3022-4-3'
const cocolia = 'as-3001-4-1'

function panel(id: string, spd: number, start = 0): Member {
  return {
    ...template(id, spd),
    start,
    hp: 20000,
    atk: 1800,
    def: 2000,
    crit: 0,
    cd: 50,
    bonus: 0,
    res: 100,
    cone: '',
  }
}

function support() {
  return [panel('1104', 125), panel('1105', 111)]
}

function replay(stage: string, team: Member[], choice = 'none') {
  const cfg = stageSetup(
    { ...defaultConfig(), team, sp: 5, strategy: 'auto', samples: 1 },
    stage,
    choice,
  )
  const units = cfg.team.map(resolve)
  return run(cfg, units, optimize(cfg, units), 0, true)
}

function findEvent(events: Event[], where: (event: Event) => boolean) {
  const found = events.find(where)
  assert.ok(found)
  return found
}

function firstSegment(event: Event) {
  const segment = event.segments?.[0]
  assert.ok(segment)
  return segment
}

function closeTo(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, '实际 ' + actual + '，预期 ' + expected)
}

test('膏腴之地按编队位置加成，才藻富赡只改变风雷伤害，末法余烬的战技易伤与公理独立', () => {
  const team = [panel('1002', 204, 100), panel('1003', 199), ...support()]
  const neutral = replay(knight, team)
  const fertile = replay(knight, team, '3111092')
  const brilliance = replay(knight, team, '3111093')
  const mainUlt = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.slot === 0 && e.action === '终结技'))
  const windSkill = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.slot === 0 && e.action === '战技'))
  const fireSkill = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.slot === 1 && e.action === '战技'))

  assert.equal(mainUlt(fertile.events).bonus - mainUlt(neutral.events).bonus, 60)
  assert.equal(windSkill(fertile.events).bonus - windSkill(neutral.events).bonus, 60)
  assert.equal(fireSkill(fertile.events).bonus - fireSkill(neutral.events).bonus, 30)
  closeTo(mainUlt(fertile.events).damage / mainUlt(neutral.events).damage, 1.6)
  closeTo(fireSkill(fertile.events).damage / fireSkill(neutral.events).damage, 1.3)
  closeTo(mainUlt(brilliance.events).damage / mainUlt(neutral.events).damage, 5 / 3)
  closeTo(fireSkill(brilliance.events).damage, fireSkill(neutral.events).damage)

  const ult = mainUlt(neutral.events)
  const skill = windSkill(neutral.events)
  const defenseResToughnessGuard = (100 / 210) * 0.6 * 0.9 * 0.5
  closeTo(ult.damage, ult.raw * defenseResToughnessGuard)
  closeTo(skill.damage, skill.raw * defenseResToughnessGuard * 1.25)
})

test('魔城陷落的终结技给十个笑点，战技增伤覆盖正常技能与终结技且欢愉技仍独立结算', () => {
  const team = [panel('1002', 204, 100), panel('1501', 186), ...support()]
  const neutral = replay(conductor, team)
  const demonCity = replay(conductor, team, '3111096')
  const ult = (events: Event[]) => findEvent(events, (e) => e.slot === 0 && e.action === '终结技')
  const naturalSkill = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.slot === 0 && e.action === '战技'))
  const elationSkill = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.slot === 1 && e.action === '火花 · 欢愉技'))

  const initial = ult(neutral.events)
  const enhanced = ult(demonCity.events)
  assert.equal(enhanced.av, 0)
  assert.equal(enhanced.frame!.elation!.punch - initial.frame!.elation!.punch, 10)
  assert.equal(firstSegment(enhanced).bonus - firstSegment(initial).bonus, 50)
  closeTo(firstSegment(enhanced).damage / firstSegment(initial).damage, 1.5)
  assert.equal(naturalSkill(demonCity.events).bonus - naturalSkill(neutral.events).bonus, 50)
  assert.equal(elationSkill(demonCity.events).bonus, elationSkill(neutral.events).bonus)
})

test('攻无不克只为忆灵的实际攻击提供百分之二十防御无视', () => {
  const team = [panel('8007', 204, 100), panel('1002', 186), ...support()]
  const neutral = replay(pollux, team)
  const breach = replay(pollux, team, '3111065')
  const memUlt = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.action === '迷迷 · 终结技'))
  const masterBasic = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.action === '连携普攻'))
  closeTo(memUlt(breach.events).damage / memUlt(neutral.events).damage, 210 / 188)
  closeTo(masterBasic(breach.events).damage, masterBasic(neutral.events).damage)
})

test('膏腴之地不会把首位角色的倍率加到迷迷独立施放的忆灵技', () => {
  const team = [panel('8007', 204, 100), panel('1002', 189), ...support()]
  const neutral = replay(knight, team)
  const fertile = replay(knight, team, '3111092')
  const firstMemSkill = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.action === '迷迷 · 连续攻击'))
  assert.equal(firstMemSkill(fertile.events).bonus, firstMemSkill(neutral.events).bonus)
  assert.ok(firstMemSkill(neutral.events).damage > 0)
  closeTo(firstMemSkill(fertile.events).damage, firstMemSkill(neutral.events).damage)
})

test('喜上眉梢的欢愉易伤与全队削韧作用于标准入口，包括互动弹射', () => {
  const team = [panel('1003', 204), panel('1501', 186, 100), ...support()]
  const neutral = replay(knight, team)
  const bliss = replay(knight, team, '3111089')
  const ult = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.slot === 1 && e.action === '终结技'))
  const bounce = (events: Event[]) =>
    firstSegment(findEvent(events, (e) => e.slot === 1 && e.reason === '互动 · 弹射'))
  const joyAddition = (events: Event[]) =>
    findEvent(events, (e) => e.slot === 1 && e.action === '附加伤害' && e.av === 0)
  const loss = (segment: ReturnType<typeof firstSegment>) => segment.before! - segment.after!

  closeTo(joyAddition(bliss.events).damage / joyAddition(neutral.events).damage, 1.45 / 1.15)
  closeTo(ult(bliss.events).damage, ult(neutral.events).damage)
  assert.equal(loss(ult(neutral.events)), 20)
  assert.equal(loss(ult(bliss.events)), 30)
  assert.equal(loss(bounce(neutral.events)), 5)
  assert.equal(loss(bounce(bliss.events)), 7.5)

  const teamWithoutElation = [panel('1002', 204, 100), panel('1003', 199), ...support()]
  assert.deepEqual(
    replay(knight, teamWithoutElation, '3111089').events,
    replay(knight, teamWithoutElation).events,
  )
})

test('列车长在行动值零召唤正式力场成员，难度四面板和初始属性免伤在轨迹可见', () => {
  const team = [panel('1002', 204, 100), panel('1501', 186), ...support()]
  const result = replay(conductor, team)
  const opening = findEvent(result.events, (e) => e.action === '洗地机之乱')
  assert.equal(opening.av, 0)
  const enemies = opening.frame!.enemies!
  assert.deepEqual(
    enemies.map((x) => [x.enemyId, x.hp, x.toughness]),
    [
      ['5014020', 19357998, 480],
      ['5013050', 3145675, 160],
      ['5013070', 3145675, 160],
    ],
  )
  assert.ok(enemies[0].status?.includes('火伤害免疫'))
  assert.ok(enemies[1].status?.includes('污染等级 3'))
  const toBoss = findEvent(
    result.events,
    (e) => e.slot === 1 && e.reason === '互动 · 弹射' && e.frame?.targetNumber === 1,
  )
  const toFlame = findEvent(
    result.events,
    (e) => e.slot === 1 && e.reason === '互动 · 弹射' && e.frame?.targetNumber === 2,
  )
  const extras = result.events.filter(
    (e) => e.slot === 1 && e.av === toFlame.av && e.reason === '互动 · 欢愉',
  )
  assert.ok(firstSegment(toBoss).raw > 0 && firstSegment(toFlame).raw > 0)
  assert.equal(toBoss.damage, 0)
  assert.equal(toFlame.damage, 0)
  assert.ok(extras.some((e) => e.frame?.targetNumber === 3 && e.damage > 0))
  assert.ok(!extras.some((e) => e.frame?.targetNumber === 2 && e.damage > 0))
})

test('领航冥茫污染节点固定获得三级助阵，原面板 204 战内以 216 行动', () => {
  const team = [panel('1002', 204), panel('1003', 199), ...support()]
  const firstNatural = (stage: string) =>
    findEvent(
      replay(stage, team).events,
      (e) => e.slot === 0 && (e.decision?.kind === 'basic' || e.decision?.kind === 'skill'),
    )
  const ordinary = firstNatural('as-3022-2-1')
  assert.equal(ordinary.speed, 204)
  closeTo(ordinary.av, 10000 / 204)
  for (const stage of ['as-3022-3-1', conductor]) {
    const aided = firstNatural(stage)
    assert.equal(aided.speed, 216)
    closeTo(aided.av, 10000 / 216)
    assert.equal(aided.frame?.maxHP[0], 20600)
  }
  assert.equal(firstNatural(pollux).speed, 204)
  assert.equal(team[0].spd, 204)
})

test('冽风骑士使用正式冰锋与开场杰帕德，通用银鬃召唤不进入关卡', () => {
  const result = replay(cocolia, [panel('1002', 130), panel('1003', 129), ...support()])
  const firstCall = findEvent(result.events, (e) => e.action === '漫长冰期的预兆')
  assert.deepEqual(
    firstCall.frame!.enemies!.map((x) => [x.enemyId, x.maxHP, x.maxToughness]),
    [
      ['1005010', 1374858, 250],
      ['1004020', 659932, 200],
      ['1002013', 72593, 40],
      ['1002014', 72593, 40],
    ],
  )
  const cfg = stageSetup(defaultConfig(), cocolia)
  const fight = new EncounterState(cfg, cfg.team.map(resolve), 0)
  const shard = fight.foes[fight.summonEnemy(fight.spawnSpec('1002014'), 0)]
  assert.ok(shard.gauge.natural('风') && shard.gauge.natural('量子'))
  assert.ok(!shard.gauge.natural('火'))
  assert.deepEqual(
    ['1002060', '1002061', '1002062', '1002063'].map((id) => fight.spawnSpec(id).weaknesses),
    [['量子'], ['雷'], ['风'], ['火']],
  )
  assert.ok(
    result.events.every(
      (e) => e.frame?.enemies?.every((x) => x.enemyId !== '1002030' && x.enemyId !== '1002050') ?? true,
    ),
  )
})

test('引路人负载在治疗前保持 1 点生命，并在未清空负载的第三次自然回合处决', () => {
  const cfg = stageSetup(defaultConfig(), pollux)
  const life = new EncounterState(cfg, cfg.team.map(resolve), 0).life
  const max = life.max[0]
  life.decay(0, max + 400, false, 'unshared')
  assert.equal(life.hp[0], 1)
  assert.equal(life.restore(0, 300, 0, false), 0)
  assert.match(life.polluxStatus(0)!, /3 回合 · 负载生命 101/)
  for (let round = 0; round < 2; round++) {
    life.polluxStartTurn(0)
    assert.equal(life.hp[0], 1)
  }
  life.polluxStartTurn(0)
  assert.equal(life.hp[0], 0)
  assert.equal(life.polluxStruggling(0), false)
  life.decay(1, life.max[1] + 10, false, 'unshared')
  assert.equal(life.restore(1, 21, 1, false), 10)
  assert.equal(life.polluxStruggling(1), false)
  assert.equal(life.hp[1], 11)
})

test('引路人双臂击破借出弱点，恢复归还且不清掉植入，四档受伤随弱点个数重算', () => {
  const cfg = stageSetup(defaultConfig(), pollux)
  const fight = new EncounterState(cfg, cfg.team.map(resolve), 0)
  const leftIndex = fight.summonEnemy(fight.spawnSpec('4012070'), 0)
  const rightIndex = fight.summonEnemy(fight.spawnSpec('4012071'), 0)
  const boss = fight.foes[0].gauge,
    left = fight.foes[leftIndex].gauge,
    right = fight.foes[rightIndex].gauge
  assert.equal(boss.natural('风'), false)
  assert.equal(right.natural('风'), false)
  boss.implant('火')
  const initialDamage = fight.boss.receive('direct', 100)
  closeTo(initialDamage, 8.5)
  fight.index = leftIndex
  left.value = 0
  fight.boss.interrupt()
  assert.ok(boss.natural('风') && boss.natural('虚数') && right.natural('风'))
  assert.ok(boss.weak('火'))
  fight.index = 0
  closeTo(fight.boss.receive('direct', 100), 9.5)
  fight.index = leftIndex
  left.value = left.max
  fight.boss.recovered()
  assert.equal(boss.natural('风'), false)
  assert.equal(right.natural('风'), false)
  assert.ok(boss.weak('火'))
})

test('无望冽风的幻灭者换阶段替换杰帕德并召四槊，裂魂寒流追加动作不会递归', () => {
  const strong = (id: string, speed: number) => ({ ...panel(id, speed), atk: 30000 })
  const result = replay(cocolia, [strong('1002', 204), strong('1003', 195), ...support()])
  const second = findEvent(result.events, (e) => e.action === '冷酷灭世者之唤')
  assert.equal(second.frame?.enemies?.[0].maxToughness, 350)
  assert.deepEqual(
    second.frame?.enemies
      ?.slice(1)
      .map((e) => e.enemyId)
      .sort(),
    ['1002060', '1002061', '1002062', '1002063'],
  )
  const echo = result.events.filter((e) => e.action === '裂魂寒流' && e.reason.includes('逃无可逃'))
  assert.ok(echo.length > 0 && echo.length <= 3)
})

test('银骑士在标准入口依次召唤四件同类雕塑，授勋与盾牌阶段可见', () => {
  const result = replay(knight, [panel('1002', 130), panel('1003', 129), ...support()])
  const assertStatues = (action: string, id: string, state: string) => {
    const move = findEvent(result.events, (e) => e.action === action)
    const enemies = move.frame!.enemies!
    assert.equal(enemies.filter((e) => e.enemyId === id && e.hp > 0).length, 4)
    assert.ok(enemies[0].status?.includes(state))
  }
  assertStatues('枪之召唤', '3021030', '韧性保护')
  assertStatues('授勋云集', '3021020', '本体免伤')
  assertStatues('盾之召唤', '3021040', '战斗姿态 · 盾')
  assert.ok(result.events.some((e) => e.action === '盾之奉还'))
})

test('银骑士的盾牌按反向站位绑定主目标，净化解除对应者且独立护盾能叠加', () => {
  const team = [panel('1002', 130), panel('1003', 129), ...support()]
  const cfg = stageSetup({ ...defaultConfig(), team }, knight)
  const fight = new EncounterState(cfg, cfg.team.map(resolve), 0)
  const shields = Array.from({ length: 4 }, () => fight.summonEnemy(fight.spawnSpec('3021040'), 0))
  fight.boss.before({ name: '盾之奉还', kind: 'prepare', mult: 0, element: '' }, 0, {
    av: 0,
    note: (_label: string, _detail: string) => {},
  } as Hooks)
  assert.deepEqual(
    team.map((_, i) => fight.boss.silverTaunt(i)),
    [...shields].reverse(),
  )
  assert.ok(fight.foes[shields[3]].gauge.natural(fight.team[0].c.element))
  assert.equal(fight.boss.clearSilverTaunt(0), true)
  assert.equal(fight.boss.silverTaunt(0), -1)
  assert.equal(fight.boss.silverTaunt(1), shields[2])
  fight.life.grantSilverShield(0)
  fight.life.grantSilverShield(0)
  assert.equal(fight.life.shield[0], fight.life.max[0] * 0.2)
  const hit = fight.life.shieldedLoss(0, 500, () => assert.fail('护盾仍然存在'))
  assert.deepEqual(hit, { damage: 0, absorbed: 500 })
})

test('末日幻影实战通关分为首领生命满分加剩余行动值，召唤物不增加分值', () => {
  // 放大面板让两个阶段和结算在固定种子的短轨迹中均可观测。
  const carry = (id: string, spd: number) => ({
    ...panel(id, spd, 100),
    atk: 30000,
    crit: 100,
    cd: 300,
    bonus: 250,
  })
  const result = replay('as-3001-4-2', [carry('1003', 250), carry('1002', 205), ...support()])
  const combat = result.combat!
  assert.ok(combat.clearAV !== null && combat.clearAV > 0 && combat.clearAV < 2000)
  assert.equal(combat.stageScore, 2000 + Math.floor(2000 - combat.clearAV))
  assert.equal(result.events.filter((e) => e.action === '首领转阶段').length, 1)
})
