import test from 'node:test'
import assert from 'node:assert/strict'
import { asConfig, demoBase, preselected } from '../src/engine/choices'
import { assumptions, ruleApplies } from '../src/engine/assumptions'
import type { KingQuadrant } from '../src/engine/challengeKing'
import { Afflictions } from '../src/engine/afflictions'
import { BossBrain, type BossMove } from '../src/engine/bossActions'
import type { Hooks } from '../src/engine/bossField'
import { EncounterState } from '../src/engine/encounter'
import { inDamageWindow } from '../src/engine/math'
import { configSchema, resolve } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { stageSetup } from '../src/engine/stageSetup'

const option = preselected().find((option) => option.key === 'silver-clock')!.options[0]
const near = (a: number, b: number, epsilon = 1e-5) =>
  assert.ok(Math.abs(a - b) <= epsilon, a + ' 与 ' + b + ' 不符')

function simulate(id: 'king-48-normal' | 'king-48-plight', choice: KingQuadrant, stress = false) {
  // 正常阵容保留预设。绝境压力例升至六魂叠五，覆盖自然战斗中的两次首领转段。
  const selected = stress
    ? { ...option, team: option.team.map((member) => ({ ...member, eidolon: 6, rank: 5 })) }
    : option
  const config = configSchema.parse(
    asConfig(stageSetup({ ...demoBase(), samples: 1 }, id, choice), selected),
  )
  const team = config.team.map(resolve)
  const policy = optimize(config, team)
  const trace = run(config, team, policy, 0, true)
  const quiet = run(config, team, policy, 0)
  assert.equal(quiet.events.length, 0)
  assert.equal(quiet.timeline.length, 0)
  assert.equal(trace.total, quiet.total)
  assert.equal(trace.damage300, quiet.damage300)
  assert.equal(trace.combat?.stageScore, quiet.combat?.stageScore)
  assert.equal(trace.combat?.clearAV, quiet.combat?.clearAV)
  assert.deepEqual(trace.units, quiet.units)
  near(
    trace.total,
    trace.events.reduce((sum, event) => sum + event.damage, 0),
  )
  near(
    trace.damage300,
    trace.events
      .filter((event) => inDamageWindow(event.av))
      .reduce((sum, event) => sum + event.damage, 0),
  )
  return { config, team, trace }
}

function opening(trace: ReturnType<typeof run>, ownerHp: number, handHp: number) {
  const summons = trace.events.find((event) => event.action === '魔术助理的提示')!
  assert.deepEqual(
    summons.frame?.enemies
      ?.filter((enemy) => enemy.hp > 0)
      .map(({ enemyId, hp, maxHP }) => [enemyId, hp, maxHP]),
    [
      ['5035012', ownerHp, ownerHp],
      ['5032022', ownerHp, ownerHp],
      ['5032032', ownerHp, ownerHp],
    ],
  )
  const grasp = trace.events.find((event) => event.action === '大手发力咯！')!
  assert.deepEqual(
    grasp.frame?.enemies
      ?.filter((enemy) => ['5032023', '5032033'].includes(enemy.enemyId ?? ''))
      .map(({ enemyId, hp, maxHP }) => [enemyId, hp, maxHP]),
    [
      ['5032023', handHp, handHp],
      ['5032033', handHp, handHp],
    ],
  )
}

function phases(trace: ReturnType<typeof run>, bars: number[]) {
  const changes = trace.events.filter((event) => event.action === '首领转阶段')
  assert.deepEqual(
    changes.map((event) => event.frame?.enemies?.find((enemy) => enemy.enemyId === '5035012')?.maxHP),
    bars,
  )
  for (const action of ['命运，轮盘豪赌', '轮到你了！', '衡量欢笑的准绳']) {
    assert.ok(
      trace.events.some((event) => event.action === action),
      action,
    )
  }
}

test('普通王棋走真实配置，明确三阶段、裁决象限、通关轮数与300 AV结算', () => {
  const cleanup = simulate('king-48-normal', 'cleanup')
  const chortle = simulate('king-48-normal', 'chortle')
  const navigator = simulate('king-48-normal', 'navigator')
  assert.ok([cleanup, chortle, navigator].every(({ config }) => config.enemyLevel === 100))
  const { trace, team } = chortle
  assert.equal(trace.events[0].action, '王棋入场')
  assert.match(trace.events[0].reason, /速度增幅 -20% \/ 0% \/ 0% \/ 15%/)
  assert.deepEqual(
    trace.events[0].frame?.hp,
    team.map((unit) => unit.hp * 0.5),
  )
  opening(trace, 25851235, 1816575)
  phases(trace, [25851235, 60750402])
  const firstSkill = (battle: ReturnType<typeof simulate>) =>
    battle.trace.events
      .find((event) => event.action === '战技')!
      .frame!.elation!.actors.find(({ slot }) => slot === 0)!.rating
  near(firstSkill(chortle) - firstSkill(cleanup), 50)
  near(firstSkill(navigator) - firstSkill(cleanup), 0)
  const firstAha = (battle: ReturnType<typeof simulate>) => {
    const events = battle.trace.events
    const grasp = events.find((e) => e.action === '大手发力咯！')!
    const end = events.find((e) => e.action === '阿哈结算')!
    assert.ok(grasp.frame!.states![1].includes('紧握 · 离场'))
    assert.ok(end.frame!.states![1].some((s) => s.includes('穿透 +20%')))
    // 爻光本次被抓，结算后即使救出也仍只有初始的 20 好活。救援笑点留给下次。
    const meters = end.frame!.elation!
    near(meters.actors.find((a) => a.slot === 1)!.award, 20)
    near(meters.punch, 20)
    return meters.actors.find((a) => a.slot === 0)!.award
  }
  near(firstAha(chortle) - firstAha(cleanup), 10)
  assert.equal(trace.combat?.stageScore, 3)
  assert.equal(trace.combat?.spentCycles, 2)
  assert.equal(navigator.trace.combat?.stageScore, 2)
  // 叠一专锥和行迹各返还 20。核对首次开大的扣分，再核对相同种子的通关轴。
  const ult = trace.events.findIndex((e) => e.slot === 0 && e.action === '终结技')
  assert.ok(ult > 0)
  near(trace.events[ult].energy, trace.events[ult - 1].energyTeam[0] - 20)
  // 神颅自然行动时解除双手击破，后续攻击恢复未击破的减伤倍率。
  assert.ok(trace.timeline.some((x) => x.stages.some((s) => s.label === '神颅行动')))
  near(trace.combat!.clearAV!, 436.4178146763724)
  near(trace.damage300, 59318238.33123316)
  assert.ok(trace.damage300 < trace.total)
})

test('绝境王棋使用120级配置，500 AV超时和提前击杀按各自窗口结算', () => {
  const standard = simulate('king-48-plight', 'chortle')
  const stress = simulate('king-48-plight', 'cleanup', true)
  assert.equal(standard.config.enemyLevel, 120)
  assert.equal(stress.config.enemyLevel, 120)
  assert.match(standard.trace.events[0].reason, /速度增幅 -20% \/ -20% \/ 0% \/ 15%/)
  standard.trace.events[0].frame!.hp.forEach((hp, slot) => near(hp, standard.team[slot].hp * 0.3))
  opening(standard.trace, 133425726, 9375871)
  assert.equal(standard.trace.combat?.clearAV, null)
  assert.equal(standard.trace.combat?.stageScore, 0)
  assert.equal(standard.trace.timeline.at(-1)?.av, 500)
  // 银狼百段弹射等同段造成的击破不继承欢愉专属的无视防御和易伤。
  near(standard.trace.damage300, 24269967.29763219)
  const prior = structuredClone(standard.config)
  prior.encounter!.rules = { integerJoyAward: false }
  const party = prior.team.map(resolve)
  near(run(prior, party, optimize(prior, party), 0).damage300, 24271584.748405058)
  opening(stress.trace, 133425726, 9375871)
  phases(stress.trace, [133425726, 313550456])
  assert.equal(stress.trace.combat?.stageScore, 1)
  assert.equal(stress.trace.combat?.spentCycles, 0)
  near(stress.trace.combat!.clearAV!, 178.9291409489206)
  assert.equal(stress.trace.damage300, stress.trace.total)
})

test('王棋真伤不会再次乘绝境护甲或普通后期易伤，仍然受盾量与剩余生命限制', () => {
  for (const id of ['king-48-normal', 'king-48-plight']) {
    const cfg = configSchema.parse(stageSetup(demoBase(), id, 'chortle'))
    const f = new EncounterState(cfg, cfg.team.map(resolve), 0)
    const av = id === 'king-48-normal' ? 400 : 0
    const coefficient =
      f.king!.armorMultiplier({ phase: f.bossPhase, instance: f.foe.instance }) *
      f.king!.lateDamageMultiplier(av)
    assert.notEqual(coefficient, 1)
    near(f.deal('direct', 1000, av), 1000 * coefficient)
    near(f.dealTrue(360, av), 360)
    f.foe.shield.value = 260
    near(f.dealTrue(360, av), 100)
    f.hp = 60
    near(f.dealTrue(360, av), 60)
    near(f.result().damageTags.trueDamage, 520)
  }
})

test('王棋轮盘伤害按最大生命逐枪翻倍，三阶段支援八段合计 4% 和 5 韧', () => {
  const { trace } = simulate('king-48-normal', 'chortle')
  const firstRoulettes = trace.events
    .filter(({ reason }) => /^轮盘命中 · 第 \d+ 枪$/.test(reason))
    .slice(0, 2)
  assert.deepEqual(
    firstRoulettes.map(({ reason }) => reason),
    ['轮盘命中 · 第 1 枪', '轮盘命中 · 第 2 枪'],
  )
  near(firstRoulettes[0].damage, 25851235 * 0.025)
  near(firstRoulettes[1].damage, 25851235 * 0.05)
  assert.ok(trace.events.every(({ reason }) => !reason.includes('轮盘命中 · 第 3 枪')))

  const support = trace.events.find(({ action }) => action === '王棋支援')!
  assert.equal(support.hits, 8)
  assert.equal(support.split, 'verified')
  assert.ok(support.segments?.every(({ raw }) => Math.abs(raw - 60750402 * 0.005) < 1e-5))
  // 用「清扫时间」的完整支援验证 400 行动值后额外的 50% 轮次易伤，避免尾刀截断。
  assert.ok(support.av >= 300 && support.av < 400)
  near(support.damage, 60750402 * 0.04)
  const later = simulate('king-48-normal', 'cleanup').trace.events.find(
    (e) => e.action === '王棋支援' && e.av >= 400,
  )!
  assert.ok(later.av < 500)
  near(later.damage, 60750402 * 0.04 * 1.5)
  const standing = trace.events.find(
    ({ action, segments }) => action === '王棋支援' && (segments?.[0]?.before ?? 0) >= 5,
  )!
  near(
    standing.segments!.reduce((total, row) => total + (row.before! - row.after!), 0),
    5,
  )
  assert.deepEqual(
    trace.events
      .find(({ action }) => action === '谵妄痴愚，寰宇笑剧')!
      .frame!.victims!.map(({ energy }) => energy),
    [0, 0, 0, 0],
  )
})

function kingFixture(phase: 2 | 3, initialPunch = 50) {
  const cfg = configSchema.parse(stageSetup(demoBase(), 'king-48-normal', 'cleanup'))
  const team = cfg.team.map(resolve)
  const fight = new EncounterState(cfg, team, 0)
  let punch = initialPunch
  const losses: [number, number][] = [],
    drained: number[] = []
  const h: Hooks = {
    av: 0,
    afflictions: new Afflictions(team, fight.life, 1, 0, { res: () => 0, delay: () => {} }),
    punchTotal: () => punch,
    heroHit: () => {},
    advance: () => assert.fail('初始同点直接认定欢笑领先'),
    heroBarrier: () => {},
    heroBonus: () => {},
    note: () => {},
    point: () => {},
    cleanse: () => {},
    spawn: () => {},
    collateral: () => {},
    shieldedLoss: (i, raw) => losses.push([i, raw]),
    energy: (i, n) => {
      if (n === -Infinity) drained.push(i)
    },
  }
  const perform = (m: BossMove, target = 0) => {
    fight.boss.prepareBrain(0)
    fight.boss.before(m, target, h)
    fight.boss.after(m, h)
  }
  for (let i = 1; i < phase; i++) {
    fight.hp = 0
    for (const m of fight.advancePhase(0, h.av)) perform(m)
  }
  const brain = fight.foe.brain
  assert.ok(brain instanceof BossBrain)
  return {
    fight,
    brain,
    hooks: h,
    perform,
    losses,
    drained,
    punch: (n: number) => {
      punch = n
    },
  }
}

test('神颅本体倍率对照只适用于普通王棋二阶段，双手和转场后的本体照常计算', () => {
  const rule = assumptions.find((x) => x.key === 'kingSecondBody')!
  assert.ok(ruleApplies(rule, [], 'king-48-normal'))
  assert.equal(ruleApplies(rule, [], 'king-48-plight'), false)
  for (const phase of [2, 3] as const) {
    const { fight } = kingFixture(phase)
    assert.equal(fight.ignoreToughnessReduction, false)
    fight.cfg.encounter!.rules = { kingSecondBody: true }
    assert.equal(fight.ignoreToughnessReduction, phase === 2)
    for (const i of [1, 2]) {
      fight.index = i
      assert.equal(fight.ignoreToughnessReduction, false)
    }
  }
})

test('三阶段从疯狂领先到欢笑领先才全队提前，战技加三点的起始区间是 48 或 49', () => {
  for (const initial of [47, 48, 49, 50, 51]) {
    const { fight, hooks, punch } = kingFixture(3, initial)
    const gains: number[] = []
    hooks.advanceAll = (pct) => gains.push(pct)
    punch(initial + 3)
    fight.boss.syncKing(hooks)
    fight.boss.syncKing(hooks)
    assert.deepEqual(gains, initial === 48 || initial === 49 ? [50] : [])
  }
})

test('临时领先时先排队，失去领先取消全队提前，保住领先只执行一次', () => {
  const { fight, hooks, punch } = kingFixture(3, 49)
  const pulls: number[] = []
  hooks.advanceAll = (pct) => pulls.push(pct)
  fight.foe.gap = 10000
  fight.king!.deferOvertake = true
  punch(109)
  fight.boss.syncKing(hooks)
  assert.equal(fight.boss.crit4(0), 100)
  assert.deepEqual(pulls, [])
  punch(49)
  fight.boss.syncKing(hooks)
  fight.king!.deferOvertake = false
  fight.boss.syncKing(hooks)
  assert.deepEqual(pulls, [])
  assert.equal(fight.foe.gap, 5000)
  assert.equal(fight.boss.crit4(0), 0)
  fight.king!.deferOvertake = true
  punch(52)
  fight.boss.syncKing(hooks)
  punch(56)
  fight.boss.syncKing(hooks)
  assert.deepEqual(pulls, [])
  fight.king!.deferOvertake = false
  fight.boss.syncKing(hooks)
  fight.boss.syncKing(hooks)
  assert.deepEqual(pulls, [50])
})

test('王棋首轮真珠接三枪，敌方第四枪炸膛。我方主动开四枪仍需逐枪判定', () => {
  const { fight, brain, hooks, perform, losses } = kingFixture(2)
  near(fight.boss.timer, 100 / 1.32)
  const max = fight.hp
  const taken: number[] = []
  hooks.collateral = (_, n) => {
    taken.push(n)
  }
  const enemy: BossMove = { name: '命运，轮盘豪赌', element: '量子', mult: 1, kind: 'single' }
  brain.fourth!.random = () => 0.8
  perform(enemy, 1)
  assert.equal(enemy.hits, 3)
  near(enemy.mult, 7)
  near(enemy.energy!, 15)
  assert.deepEqual(enemy.weights, [1 / 7, 2 / 7, 4 / 7])
  near(taken[0], max * 0.08)
  const handOver: BossMove = { name: '轮到你了！', element: '', mult: 0, kind: 'prepare' }
  fight.king!.firstShots = 4
  brain.fourth!.random = () => 0.99
  perform(handOver, 1)
  assert.equal(taken.length, 5)
  near(
    taken.slice(1).reduce((n, x) => n + x, 0),
    9694213.125,
  )
  near(0.9 - taken.reduce((n, x) => n + x, 0) / max, 0.445)
  assert.equal(losses.length, 0)
  perform(handOver, 1)
  assert.equal(taken.length, 7)
})

test('王棋手动轮盘没有保底，第四枪炸膛按两倍生命扣盾并清能', () => {
  const { fight, brain, hooks, perform, losses, drained, punch } = kingFixture(2)
  fight.king!.firstShots = 4
  punch(41)
  let hits = 0
  hooks.collateral = () => {
    hits++
  }
  brain.fourth!.random = () => 0.6
  perform({ name: '轮到你了！', element: '', mult: 0, kind: 'prepare' }, 1)
  assert.equal(hits, 3)
  assert.deepEqual(losses, [[1, fight.life.max[1] * 2]])
  assert.deepEqual(drained, [1])
})

test('王棋轮盘首局只标记交枪对象，下一局标记全队，预判按当前生命停枪', () => {
  const { fight, brain, perform, losses, drained, punch } = kingFixture(2)
  brain.fourth!.random = () => 0
  punch(0)
  const handOver: BossMove = { name: '轮到你了！', element: '', mult: 0, kind: 'prepare' }
  perform(handOver, 1)
  assert.deepEqual(losses, [[1, fight.life.max[1] * 0.5]])
  assert.deepEqual(drained, [1])
  losses.length = drained.length = 0
  fight.life.hp[2] = fight.life.max[2] * 0.5
  perform(handOver, 1)
  assert.deepEqual(losses, [])
  assert.deepEqual(drained, [])
  fight.life.hp[2] = fight.life.max[2]
  perform(handOver, 1)
  assert.deepEqual(
    losses,
    fight.life.max.map((hp, i) => [i, hp * 0.5]),
  )
  assert.deepEqual(drained, [0, 1, 2, 3])
})

test('王棋二阶段恢复原始生命，压制低于 77% 时截断本招并恢复剩余生命', () => {
  const { fight } = kingFixture(2)
  const max = fight.hp
  const nextAttack = () => {
    fight.foe.blockCurrent = false
    return fight.deal('direct', max, 0)
  }
  near(nextAttack(), max)
  near(fight.hp, max)
  assert.equal(fight.deal('direct', max, 0), 0)
  assert.equal(fight.boss.timer, 0)

  near(nextAttack(), max * 0.5)
  near(fight.hp, max * 0.5)
  near(nextAttack(), max * 0.25)
  near(fight.hp, max * 0.25)
  near(nextAttack(), max * 0.125)
  assert.equal(fight.hp, 0)
  assert.equal(fight.hasMoreBars(), true)
})

test('王棋第三阶段每累计 35% 生命损失插队，丢弃插队前继续承受的损失', () => {
  const { fight, brain, perform } = kingFixture(3)
  assert.equal(fight.bossPhase, 3)
  assert.equal(fight.boss.crit4(0), 100)
  const max = fight.hp
  // 50 笑点让友方倍率为 1.10，传入净生命损失以百分比核对脚本。
  const hit = (percent: number) => fight.deal('direct', (max * percent) / 1.1, 0)
  hit(0.4)
  hit(0.24)
  fight.gauge.value = 0
  const first = fight.boss.next()!
  assert.equal(first.move.name, '为死而生的啼哭')
  assert.equal(first.move.kingRecoverBreak, true)
  perform(first.move)
  assert.equal(fight.gauge.value, fight.gauge.max)
  hit(0.349)
  assert.equal(fight.boss.next(), undefined)
  hit(0.001)
  const second = fight.boss.next()!
  assert.equal(second.move.name, '为死而生的啼哭')
  perform(second.move)
  assert.ok(brain.fourth?.charged)
  fight.onShatter()
  assert.equal(brain.fourth?.charged, false)
  assert.equal(brain.next()[0].name, '为死而生的啼哭')
  assert.equal(fight.boss.next(), undefined)
})
