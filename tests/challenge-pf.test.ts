import assert from 'node:assert/strict'
import test from 'node:test'
import { PureFiction, assistancePF, pfStage, pfStages } from '../src/engine/challengePF'
import { EncounterState } from '../src/engine/encounter'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  enemySchema,
  resolve,
  template,
} from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'

const upper = pfStage('pf-2001-4-upper')!,
  lower = pfStage('pf-2001-4-lower')!,
  modern = pfStage('pf-2028-4-upper')!
const hooks = { damage: () => {}, adjacent: () => [], random: () => 1 }

test('虚构叙事正式关卡保留等级、总时限、首发位置和同波后备顺序', () => {
  assert.equal(pfStages.length, 7)
  assert.equal(new Set(pfStages.map((stage) => stage.id)).size, pfStages.length)
  for (const stage of pfStages) {
    assert.equal(stage.level, 85)
    assert.equal(stage.limit, 450)
    assert.equal(stage.waves.length, 3)
    assert.equal(stage.reserves!.length, 3)
    for (const enemy of [...stage.waves, ...stage.reserves!].flat()) {
      const parse = enemySchema.safeParse(enemy)
      assert.ok(
        parse.success,
        `${stage.id} / ${enemy.autoId ?? enemy.enemyId}: ${parse.error?.message}`,
      )
    }
  }
  assert.deepEqual(
    upper.waves[0].map((e) => e.autoId ?? e.enemyId),
    ['1002050', '1002030', '100301016', '1002050', '1012010'],
  )
  assert.deepEqual(
    lower.waves.map((wave) => wave.length),
    [4, 4, 4],
  )
  assert.deepEqual(
    lower.reserves!.map((wave) => wave.length),
    [9, 10, 21],
  )
  assert.equal(lower.reserves![1][0].enemyId, '1012021')
  assert.equal(lower.reserves![1][4].autoId, '800205010')
  assert.deepEqual(
    upper.waves[2].map((e) => e.hp),
    [38519, 73536, 1138053, 38519, 73536],
  )
  assert.equal(lower.waves[2][2].hp, 962968)
  assert.equal(upper.waves[1][2].spd, 144)
  assert.deepEqual(upper.waves[1][2].weaknesses, ['物理', '冰'])
  assert.deepEqual(lower.waves[1][2].weaknesses, ['火', '雷'])
  assert.equal(pfStage('pf-2002-4-lower')!.waves[2][2].hp, 882429)
  assert.deepEqual(
    modern.waves[0].map((e) => e.enemyId),
    ['5012030', '4012010', '5012110', '5012030', '4012010'],
  )
  assert.equal(pfStage('pf-2028-4-third')?.hard, true)
})

test('早期计分以扣血档与击杀分相加，治疗不重复记分', () => {
  const rule = new PureFiction(upper, hooks)
  const mob = upper.waves[0][0],
    trotter = upper.waves[1][2]
  rule.enter(0, mob, 1)
  rule.hit(0, mob.hp * 0.5, mob.hp)
  assert.equal(rule.summary().score, 150)
  rule.hit(0, mob.hp, mob.hp)
  rule.hit(0, mob.hp * 0.5, mob.hp)
  assert.equal(rule.summary().score, 150)
  rule.defeat(0)
  rule.defeat(0)
  assert.equal(rule.summary().score, 500)
  rule.enter(0, trotter, 2)
  rule.hit(0, trotter.hp * 0.5, trotter.hp)
  assert.equal(rule.summary().score, 750)
  rule.defeat(0)
  assert.equal(rule.summary().score, 2500)
  const complete = new PureFiction(upper, hooks)
  for (const [i, wave] of upper.waves.entries())
    for (const enemy of [...wave, ...upper.reserves![i]]) {
      complete.enter(0, enemy, i + 1)
      complete.defeat(0)
    }
  assert.deepEqual(complete.summary(), { score: 40000, scoreCap: 40000 })
})

test('序列扑满逃走只保留扣血分，其槽位可接纳本波后备', () => {
  const c = {
    ...defaultConfig(),
    cycles: 4,
    enemyLevel: 85,
    encounter: {
      ...defaultEncounter(),
      challenge: upper.id,
      waves: upper.waves,
      waveRule: 'continuous' as const,
    },
  }
  const fight = new EncounterState(c, c.team.map(resolve), 0)
  fight.fiction = new PureFiction(upper, hooks)
  fight.finishPack()
  fight.nextWave(100)
  const trotter = upper.waves[1][2]
  fight.fiction.enter(2, trotter, 2)
  fight.fiction.hit(2, trotter.hp * 0.5, trotter.hp)
  fight.fiction.ultimate([2])
  fight.fiction.escape(2)
  fight.withdraw(2)
  assert.equal(fight.fiction.summary().score, 250)
  assert.ok(fight.admit(2))
  assert.equal(fight.foes[2].target.enemyId, upper.reserves![1][0].enemyId)
  assert.equal(fight.result().kills, 0)
})

test('虚构个体按专用行动序列，扑满退场和召唤位不影响后备的有序补充', () => {
  const rule = new PureFiction(upper, hooks)
  const after = new PureFiction(pfStage('pf-2002-4-upper')!, hooks)
  assert.deepEqual(
    rule.enemyMoves('100402004', 1)?.map((move) => move.name),
    ['一意之拳', '霜之惩击'],
  )
  assert.deepEqual(
    rule.enemyMoves('100402004', 2)?.map((move) => move.name),
    ['戍卫气场', '极寒瀑流'],
  )
  assert.deepEqual(
    rule.enemyMoves('101301018', 1)?.map((move) => move.name),
    ['破坏指令', '愤怒指令'],
  )
  assert.deepEqual(
    after.enemyMoves('200402005', 4)?.map((move) => move.name),
    ['快哉风', '剑气近'],
  )
  assert.equal(after.enemyMoves('2004020', 1), undefined)
  const hard = new PureFiction(pfStage('pf-2028-4-third')!, hooks)
  assert.equal(hard.summonLimit('5024014', '5022010'), 9)
  assert.ok(hard.canRefill(4, 3))
  assert.ok(!hard.canRefill(5, 3))
})

test('星启第三节点仅在正式指派的治安忠犬、喜剧学家增援上轮替三级污染', () => {
  const stage = pfStage('pf-2028-4-third')!
  assert.ok(assistancePF(stage.id))
  assert.ok(!assistancePF(modern.id))
  for (const [waveIndex, species] of [
    [0, '5012020'],
    [2, '8012040'],
  ] as const) {
    const units = [...stage.waves[waveIndex], ...stage.reserves![waveIndex]]
    assert.ok(units.filter((enemy) => enemy.enemyId !== species).every((enemy) => !enemy.pollution))
    assert.ok(
      units
        .filter((enemy) => enemy.enemyId === species)
        .every((enemy, i) => enemy.pollution === (i % 2 ? undefined : 3)),
    )
  }
})

test('狸猫记者评级取未截顶的致命一击，专用个体只可取得 A 或 B', () => {
  const punch: number[] = [],
    press: number[][] = []
  const rule = new PureFiction(modern, {
    ...hooks,
    punch: (n) => punch.push(n),
    press: (...args) => press.push(args),
  })
  const enemy = modern.waves[0][2]
  for (const [i, multiple] of [0.29, 0.3, 1.5].entries()) {
    rule.enter(2, enemy, 1)
    rule.hit(2, 10, enemy.hp)
    rule.hit(2, 0, enemy.hp, multiple * enemy.hp)
    rule.defeat(2, 60, i)
  }
  assert.deepEqual(punch, [1, 3, 1, 5, 1, 5])
  assert.deepEqual(press, [
    [0, 10, 2],
    [1, 20, 2],
    [2, 20, 2],
  ])
})

test('爆裂支持三个可选增益、邻位伤害和槽位重用', () => {
  const damage: { slot: number; amount: number }[] = []
  const fixture = {
    ...hooks,
    damage: (slot: number, amount: number) => damage.push({ slot, amount }),
    adjacent: () => [1],
  }
  const rule = new PureFiction(upper, fixture)
  rule.enter(0, upper.waves[0][0], 1)
  for (let n = 0; n < 4; n++) rule.ultimate([0, 0])
  rule.enemyTurn(0)
  rule.enemyTurn(0)
  assert.deepEqual(
    damage.map((x) => x.slot),
    [0, 1],
  )
  assert.ok(damage.every((entry) => Math.abs(entry.amount - 60997.4064) < 1e-6))
  rule.ultimate([0])
  rule.defeat(0)
  rule.enter(0, upper.reserves![0][0], 1)
  rule.enemyTurn(0)
  assert.equal(damage.length, 3)
  assert.equal(damage[2].slot, 1)
  assert.ok(Math.abs(damage[2].amount - 20332.4688) < 1e-6)
  const entry = new PureFiction(upper, { ...fixture, random: () => 0.79 }, 'encouragement')
  entry.enter(0, upper.waves[0][0], 1)
  entry.enemyTurn(0)
  assert.ok(Math.abs(damage[3].amount - 10166.2344) < 1e-6)
  const onKill = new PureFiction(upper, fixture, 'rupture')
  for (let n = 0; n < 21; n++) {
    onKill.enter(0, upper.waves[0][0], 1)
    onKill.ultimate([0])
    onKill.defeat(0)
  }
  assert.equal(onKill.bonus('ult'), 300)
  assert.equal(onKill.bonus('skill'), 0)
})

test('现代虚构首波按击杀到8000换波，后两波以主位敌人的扣血计分', () => {
  const inherited = modern.waves[1][2]
  const tally = new PureFiction(modern, {
    ...hooks,
    damage: (slot, amount) => {
      assert.equal(slot, 2)
      tally.hit(2, inherited.hp - amount, inherited.hp)
    },
  })
  for (let n = 0; n < 21; n++) {
    tally.enter(0, modern.waves[0][0], 1)
    tally.defeat(0)
  }
  assert.equal(tally.summary().score, 8000)
  assert.ok(tally.waveCleared(1))
  assert.ok(!tally.waveCleared(2))
  tally.enter(0, modern.waves[1][0], 2)
  tally.enter(2, inherited, 2)
  tally.defeat(0)
  assert.equal(tally.summary().score, 8480)
  tally.hit(2, inherited.hp / 2, inherited.hp)
  assert.equal(tally.summary().score, 16000)
  tally.defeat(2)
  assert.equal(tally.summary().score, 24000)
  assert.ok(tally.waveCleared(2))
})

test('星启第三节点同样每侧最多40000分，战意累积与狂欢独立于计分', () => {
  const stage = pfStage('pf-2028-4-third')!
  const phase: number[][] = []
  const rule = new PureFiction(stage, {
    ...hooks,
    surge: (points, factor) => phase.push([points, factor]),
  })
  rule.punchline(50, 25)
  assert.deepEqual(phase, [[20, 0.5]])
  assert.equal(rule.surgeUntil(), 125)
  assert.equal(rule.vulnerability(80), 50)
  assert.equal(rule.vulnerability(80, true), 80)
  assert.equal(rule.ahaSpeed(80), 60)
  for (let i = 0; i < 20; i++) {
    rule.enter(0, stage.waves[0][0], 1)
    rule.defeat(0, 80)
  }
  rule.advanceClock(125)
  assert.equal(rule.vulnerability(125), 0)
  rule.punchline(34, 125)
  assert.equal(phase.length, 1)
  rule.punchline(1, 125)
  assert.equal(phase.length, 2)
  for (let wave = 2; wave <= 3; wave++) {
    rule.enter(2, stage.waves[wave - 1][2], wave)
    rule.defeat(2, 150)
  }
  assert.deepEqual(rule.summary(), { score: 40000, scoreCap: 40000 })
})

test('狂想与谜狂区分普攻战技和忆灵攻击，按实际命中目标供战意', () => {
  const punch: number[] = []
  const produce = { ...hooks, punch: (n: number) => punch.push(n) }
  const target = [
    { slot: 0, dotted: false },
    { slot: 0, dotted: false },
  ]
  const delirium = new PureFiction(modern, produce, 'delirium')
  delirium.punchline(49, 10)
  delirium.afterAttack('skill', target, 15)
  assert.equal(delirium.surgeUntil(), 115)
  assert.equal(delirium.bonus('ult', 30), 50)
  assert.equal(delirium.ahaSpeed(30), 40)
  const riddle = new PureFiction(modern, produce, 'riddle')
  riddle.punchline(49, 10)
  riddle.afterAttack('skill', target, 20)
  assert.equal(riddle.surgeUntil(), Infinity)
  riddle.afterAttack('skill', target, 20, true)
  assert.equal(riddle.surgeUntil(), 120)
  assert.equal(riddle.bonus('skill', 30), 0)
  assert.equal(riddle.bonus('skill', 30, true), 50)
  assert.deepEqual(punch, [1, 2])
})

test('羁鸟奇谭的持续伤效果和三个增益沿各自触发入口结算', () => {
  const stage = pfStage('pf-2002-4-upper')!
  const received: [string, number, number][] = []
  const mock = {
    ...hooks,
    adjacent: () => [1],
    damage: (slot: number, damage: number, label: string) => received.push([label, slot, damage]),
    advanceEnemy: (slot: number, percent: number) => received.push(['敌方提前', slot, percent]),
    wind: (slot: number, raw: number) => received.push(['风化', slot, raw]),
    healWeakest: (ratio: number, advance: number) => received.push(['治疗', ratio, advance]),
  }
  const defamation = new PureFiction(stage, mock, 'defamation')
  assert.equal(defamation.dotVulnerability(), 35)
  assert.equal(defamation.enemyDamageFactor(false), 1)
  assert.equal(defamation.enemyDamageFactor(true), 0.65)
  defamation.enter(0, stage.waves[0][0], 1)
  defamation.afterAttack('skill', [{ slot: 0, dotted: true }], 100)
  defamation.dot(0, 1000)
  const rumor = new PureFiction(stage, mock, 'rumor')
  rumor.enter(0, stage.waves[0][0], 1)
  for (let n = 0; n < 6; n++) rumor.afterAttack('skill', [{ slot: 0, dotted: false }], 110)
  assert.equal(rumor.enemyDamageFactor(false, 0), 0.65)
  for (let n = 0; n < 4; n++) rumor.enemyTurn(0)
  assert.equal(rumor.enemyDamageFactor(false, 0), 1)
  new PureFiction(stage, mock, 'vilification').dot(0, 1000)
  assert.deepEqual(received.slice(0, 2), [
    ['敌方提前', 0, 35],
    ['毁谤', 1, 600],
  ])
  assert.equal(received.filter(([label]) => label === '风化').length, 3)
  assert.ok(Math.abs(received[8][2] - 55067.103) < 1e-6)
  assert.deepEqual(received.at(-1), ['治疗', 0.1, 8])
})

test('单主输出压力用例经真实战斗入口达到旧期及星启第三节点满分', () => {
  const front = {
    ...template('1302', 390),
    // 击杀只回一半能量，计分上限压力用例另配满值回能。
    err: 200,
    start: 100,
    atk: 30000,
    crit: 100,
    cd: 600,
    bonus: 500,
    hp: 50000,
  }
  const support = ['1105', '1110', '1211'].map((id) => ({
    ...template(id, 160),
    hp: 50000,
    start: 100,
    atk: 1,
  }))
  for (const stage of [upper, lower, pfStage('pf-2028-4-third')!]) {
    const config = configSchema.parse({
      ...defaultConfig(),
      cycles: 4,
      enemyLevel: 85,
      samples: 1,
      team: [front, ...support],
      encounter: {
        ...defaultEncounter(),
        challenge: stage.id,
        waves: stage.waves,
        waveRule: 'continuous',
      },
    })
    const team = config.team.map(resolve)
    const policy = optimize(config, team)
    const traced = run(config, team, policy, 0, true)
    const silent = run(config, team, policy, 0)
    assert.equal(traced.combat!.stageScore, 40000)
    assert.equal(silent.combat!.stageScore, 40000)
    assert.equal(traced.damage300, silent.damage300)
    assert.ok(traced.combat!.clearAV! < stage.limit)
    if (stage.id.startsWith('pf-2001'))
      assert.deepEqual(
        traced.combat!.waves!.map((wave) => wave.kills),
        [13, 14, 25],
      )
    else {
      assert.ok(traced.combat!.waves![0].kills >= 20)
      assert.ok(traced.events.some((event) => event.reason.includes('战熄潮平')))
    }
  }
})

test('战熄潮平按第149位参演顺序插入十五段中立虚数欢愉伤害', () => {
  const c = configSchema.parse({
    ...defaultConfig(),
    cycles: 4,
    enemyLevel: 85,
    samples: 1,
    team: [
      { ...template('1501', 165), start: 100 },
      { ...template('1513', 154), start: 100 },
      { ...template('1202', 146), start: 100 },
      { ...template('1105', 136), start: 100 },
    ],
    encounter: {
      ...defaultEncounter(),
      challenge: modern.id,
      challengeChoice: 'delirium',
      waves: modern.waves,
      waveRule: 'continuous',
    },
  })
  const team = c.team.map(resolve)
  const traced = run(c, team, optimize(c, team), 0, true)
  const performances = traced.events.filter(
    (event) => event.reason.includes('战熄潮平') || /^(火花|砂金).*欢愉技/.test(event.action),
  )
  const stage = performances.findIndex((event) => event.reason.includes('战熄潮平'))
  assert.ok(stage >= 0)
  assert.match(performances[stage - 1].action, /火花.*欢愉技/)
  assert.match(performances[stage + 15].action, /砂金.*欢愉技/)
  assert.equal(
    performances
      .slice(stage, stage + 15)
      .every(
        (event, i) => event.slot === 4 && event.crits === 0 && event.reason.includes(`${i + 1} / 15`),
      ),
    true,
  )
})
