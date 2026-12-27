import test from 'node:test'
import assert from 'node:assert/strict'
import { EnemyBrain } from '../src/engine/enemyActions'
import {
  legacyEnemyIds,
  enemyIds,
  enemyPreset,
  enemyStatusRes,
  enemyCatalog,
} from '../src/engine/enemyCatalog'
import { bossIds, bossAddIds, bossCatalog } from '../src/engine/bossCatalog'
import { BossBrain, type BossMove } from '../src/engine/bossActions'
import {
  defaultConfig,
  defaultEncounter,
  resolve,
  enemySchema,
  configSchema,
  type EnemySpec,
} from '../src/engine/model'
import { EncounterState } from '../src/engine/encounter'
import { Afflictions } from '../src/engine/afflictions'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

const all = [...bossIds, ...bossAddIds]
const brain = (id: string) => new BossBrain(id, 149, 1, 2)
function stage(foes: EnemySpec[]) {
  return configSchema.parse({
    ...defaultConfig(),
    cycles: 4,
    samples: 1,
    enemyLevel: 90,
    strategy: 'auto',
    sp: 5,
    encounter: { ...defaultEncounter(), waves: [foes] },
  })
}
function arena(id: string) {
  const c = stage([enemyPreset(id, 90)])
  const team = c.team.map(resolve)
  const f = new EncounterState(c, team, 0)
  const state = new Afflictions(team, f.life, c.seed, 0, { res: () => 0, delay: () => {} })
  const hits: { i: number; amount: number; name: string; ignore: boolean }[] = []
  const barriers: number[] = []
  const bonuses: number[][] = []
  const points: number[] = []
  const advances: number[][] = []
  const hooks: Parameters<typeof f.boss.after>[1] = {
    av: 42,
    afflictions: state,
    heroHit: (i, amount, name, ignore = false) => hits.push({ i, amount, name, ignore }),
    heroBarrier: (i) => barriers.push(i),
    heroBonus: (...args) => bonuses.push(args),
    advance: (...args) => advances.push(args),
    point: (i) => points.push(i),
    spawn: (code) => f.summonEnemy(enemyPreset(code, 90)),
    note: () => {},
    cleanse: () => {},
    collateral: (j, amount) => {
      f.foes[j].hp = Math.max(0, f.foes[j].hp - amount)
    },
  }
  function move(j: number, m: BossMove, target = 0) {
    f.index = j
    if (m.lock === 'set') f.foe.lock = target
    f.boss.before(m, target, hooks)
    for (const child of m.summon ?? []) hooks.spawn(child)
    f.boss.after(m, hooks)
  }
  return { f, state, hooks, hits, barriers, bonuses, points, advances, move }
}
test('15 种首领、19 种专属召唤物、1 种事件模板，保留原 55 项索引', () => {
  assert.equal(enemyIds.length, 55)
  assert.equal(bossIds.length, 15)
  assert.equal(bossAddIds.filter((id) => id !== '8002050').length, 19)
  assert.equal(new Set(legacyEnemyIds).size, 90)
  for (const id of all) {
    const p = bossCatalog[id]
    assert.equal(enemyCatalog[id].id, id)
    assert.equal(p.boss, bossIds.includes(id))
    for (const arr of [p.phaseHP, p.phaseNotes, p.phaseToughness, p.phaseWeaknesses])
      assert.equal(arr.length, p.phases, id)
    for (const child of p.summonIds) assert.ok(enemyCatalog[child], child)
    for (let lv = 1; lv <= 100; lv++) assert.equal(enemySchema.parse(enemyPreset(id, lv)).enemyId, id)
  }
  assert.equal(enemyStatusRes('1004010', '冻结'), 100)
  assert.equal(enemyStatusRes('1004010', '控制'), 50)
  assert.equal(enemyStatusRes('2004020', '禁锢'), 50)
  assert.equal(enemyStatusRes('8025010', '纠缠'), 100)
  assert.equal(enemyPreset('2004010', 90).spd, 157.08)
  assert.equal(enemyPreset('8015020', 90).rawDamage, 552.32076)
  assert.equal(bossCatalog['8015020'].initialDelayRatio, 0.5)
  assert.equal(bossCatalog['8015010'].idle, true)
  assert.equal(bossCatalog['2024020'].noToughness, true)
  assert.equal(enemyPreset('3024010', 90).hp, 329966)
  assert.equal(enemyPreset('8024011', 90).toughness, 160)
})
test('阶段脚本 · 所有技能名、召唤 ID、阶段上限和固定种子逐项校验', () => {
  for (const id of all) {
    const a = brain(id),
      b = brain(id),
      p = bossCatalog[id]
    assert.ok(a instanceof EnemyBrain)
    const check = (m: BossMove) => {
      assert.ok(p.skills.includes(m.name), id + ' ' + m.name)
      assert.ok(m.kind === 'prepare' ? m.mult === 0 : m.mult > 0)
      for (const child of m.summon ?? []) assert.ok(p.summonIds.includes(child), id + ' ' + child)
      if (m.kind === 'blast') assert.ok(m.adjacent && m.adjacent > 0)
    }
    let first = a.opening()
    assert.deepEqual(first, b.opening())
    for (let phase = 1; phase <= p.phases; phase++) {
      assert.equal(a.phase, phase)
      first.forEach(check)
      assert.deepEqual(a.opening(), [])
      for (let n = 0; n < 12; n++) {
        const context = { allies: n % 2 === 0 ? 1 : 5, alliedIds: [id] }
        const actions = a.next(context)
        assert.deepEqual(actions, b.next(context))
        assert.ok(actions.length > 0)
        actions.forEach(check)
        if (context.allies === 5) assert.ok(actions.every((m) => !m.summon?.length))
      }
      first = a.advance()
      assert.deepEqual(first, b.advance())
    }
    assert.equal(a.phase, p.phases)
    assert.deepEqual(a.advance(), [])
  }
  const single = new BossBrain('3024010', 0, 0, 0, 1)
  single.advance()
  assert.equal(single.phase, 1)
  assert.throws(() => new BossBrain('3024010', 0, 0, 0, 0), RangeError)
  assert.throws(() => brain('1003010'), RangeError)
})
test('标准模板和定制阶段生命分离，转阶段清除旧召唤与待施放动作', () => {
  const c = stage([{ ...enemyPreset('3024010', 90), phases: 2, phaseHP: [300, 450] }])
  const f = new EncounterState(c, c.team.map(resolve), 0)
  assert.equal(f.hp, 300)
  const child = f.summonEnemy(enemyPreset('3021030', 90))
  assert.notEqual(child, -1)
  const previous = f.foe.instance
  f.hp = 0
  assert.equal(f.hasMoreBars(), true)
  f.advancePhase(0, 33)
  assert.equal(f.hp, 450)
  assert.notEqual(f.foe.instance, previous)
  assert.ok(f.foes[child].retired)
  assert.equal(f.hasMoreBars(), false)
  assert.equal(f.phaseLog[0].av, 33)
  const bug = brain('8025010')
  bug.next()
  bug.next()
  assert.ok(bug.charging)
  bug.advance()
  assert.equal(bug.charging, false)
  assert.equal(bug.next()[0].name, '王虫炮')
})
test('战技点和噬命 · 丰饶玄莲扣一回三，破灭玄莲上限压至六成', () => {
  const { f, points, hooks, move, state } = arena('8015020')
  move(0, (f.foe.brain as BossBrain).opening()[0])
  move(1, f.foes[1].brain!.next()[0])
  assert.deepEqual(points, [-1])
  f.foes[1].hp = 0
  f.boss.defeated(1, hooks, 1)
  f.boss.defeated(1, hooks, 1)
  assert.deepEqual(points, [-1, 3])
  const target = 0
  const e = brain('8012210').next()[0].effect!
  state.apply(target, e, '玄莲', 18, 10)
  assert.equal(state.capped(target), 60)
  assert.ok(state.clean(target))
  assert.equal(state.capped(target), 100)
  state.apply(target, { ...e, value: 30 }, '承露天人', 19, 10)
  assert.equal(state.capped(target), 70)
})
test('绽放、破灭、解除与双回合休眠按所属幻胧实例结算', () => {
  const { f, hits, move } = arena('8015020')
  const lotus = f.summonEnemy(enemyPreset('8012210', 90))
  const mark = {
    kind: 'prepare' as const,
    name: '劫数将至',
    special: 'bloom' as const,
    element: '',
    mult: 0,
  }
  assert.ok(f.boss.locked(lotus))
  move(0, mark, 1)
  assert.equal(f.boss.locked(lotus), false)
  assert.equal(f.foes[lotus].lock, 1)
  move(lotus, f.foes[lotus].brain!.next()[0], 1)
  assert.equal(hits[0].amount, f.life.max[1] * 0.59)
  assert.equal(hits[0].ignore, true)
  assert.ok(f.boss.locked(lotus))
  move(0, mark)
  const before = f.foes[0].gap
  f.index = lotus
  assert.equal(f.boss.dispel(), '绽放')
  assert.equal(f.foes[0].gap, before + 5000)
  assert.equal(f.foes[0].fragile.turns, 1)
  assert.equal(f.boss.dispel(), '')
  f.hp = 0
  f.foe.killAV = 12
  assert.equal(f.boss.sleep(), true)
  assert.equal(f.foe.killAV, null)
  assert.equal(f.hp, 1)
  assert.ok(f.boss.immune(lotus) && f.boss.locked(lotus))
  assert.ok(f.boss.skipSleep(lotus))
  assert.ok(f.boss.skipSleep(lotus))
  assert.equal(f.boss.skipSleep(lotus), false)
  assert.equal(f.hp, f.target.hp)
  assert.equal(f.boss.immune(lotus), false)
  f.foes[0].hp = 0
  f.hp = 0
  assert.equal(f.boss.sleep(), false)
})
test('雕塑 · 受致命攻击时按强化状态决定我方增益的范围和层数', () => {
  const { f, move, barriers, bonuses, hooks } = arena('3024010')
  const shield = f.summonEnemy(enemyPreset('3021040', 90))
  const medal = f.summonEnemy(enemyPreset('3021020', 90))
  const spear = f.summonEnemy(enemyPreset('3021030', 90))
  move(shield, f.foes[shield].brain!.next()[0])
  assert.equal(f.foes[0].barrier, 1)
  assert.equal(f.foes[medal].barrier, 0)
  for (const j of [shield, medal, spear]) {
    const b = f.foes[j].brain as BossBrain
    b.empower()
    move(j, b.next()[0])
  }
  assert.equal(f.foes[medal].barrier, 1)
  assert.equal(f.foes[0].power, 24)
  f.foes[shield].hp = 0
  f.boss.defeated(shield, hooks, 1)
  assert.deepEqual(barriers, [0, 1, 2, 3])
  f.foes[medal].hp = 0
  f.boss.defeated(medal, hooks, 2)
  assert.deepEqual(bonuses, [[2, 40, 3]])
  const old = f.foes[0].hp
  f.foes[spear].hp = 0
  f.boss.defeated(spear, hooks, 2)
  assert.equal(f.foes[0].hp, old - f.foes[spear].target.hp * 0.8)
})
test('枪尖的连锁死亡保留原实体顺序并避免递归重入', () => {
  const { f, hooks } = arena('3024010')
  for (let n = 0; n < 4; n++) f.summonEnemy({ ...enemyPreset('3021030', 90), hp: 1000 })
  for (const x of f.foes.slice(1)) x.hp = 100
  let depth = 0,
    high = 0
  const initial = f.hp
  hooks.collateral = (j, n) => {
    depth++
    high = Math.max(depth, high)
    const x = f.foes[j]
    x.hp = Math.max(0, x.hp - n)
    if (!x.hp) f.boss.defeated(j, hooks)
    depth--
  }
  f.foes[1].hp = 0
  f.boss.defeated(1, hooks, 1)
  assert.equal(high, 1)
  assert.equal(f.hp, initial - 4 * 600)
  assert.equal(f.aliveCount, 1)
})
test('言灵与残酷 · 支配成功才拉条，触电触发每回合至多一次追击', () => {
  const { f, state, move, hooks, advances, hits } = arena('2004010')
  const b = f.foe.brain!
  const [strike, control] = b.next()
  move(0, control, 0)
  assert.deepEqual(advances, [[0, 100]])
  assert.ok(f.boss.release(0))
  assert.ok(!f.boss.release(0))
  state.apply(1, strike.effect!, '触电', 1, 200)
  assert.equal(state.shock(1), 150)
  f.boss.dominatedHit(1, hooks)
  f.boss.dominatedHit(1, hooks)
  assert.equal(f.boss.next()!.move.name, '残酷')
  assert.equal(f.boss.next(), undefined)
  f.foe.turns++
  f.boss.dominatedHit(1, hooks)
  assert.equal(f.boss.next()!.move.target, 1)
  f.boss.after({ kind: 'all', name: '缄默厉声嘲笑', element: '雷', mult: 2.5 }, hooks, {
    victims: [{ target: 1, damage: 1, absorbed: 0, energy: 15 }],
  })
  assert.equal(hits[0].amount, 150)
})
test('机械臂 · 过载警告或击破立即解除拘束，过载后下一动才起爆', () => {
  const { f, move, hits } = arena('1014010')
  const arm = f.summonEnemy(enemyPreset('1012040', 90))
  const b = f.foes[arm].brain!
  move(arm, b.next()[0], 3)
  assert.ok(f.boss.gripped(3))
  move(arm, b.next()[0], 3)
  assert.equal(hits[0].amount, f.life.max[3] * 0.5)
  move(arm, b.next()[0], 3)
  assert.ok(!f.boss.gripped(3))
  assert.ok(b.charging)
  assert.equal(b.next()[0].mult, 15)
  move(arm, brain('1012040').next()[0], 2)
  f.interrupt()
  assert.ok(!f.boss.blocked(2))
})
test('飞剑和嘉实 · 最后一把剑才解阵，已消失的果实不计入触发', () => {
  const { f, hooks, move } = arena('2004020')
  move(0, f.foe.brain!.next()[1])
  assert.ok(f.boss.locked(0))
  assert.equal(f.boss.speed(0), 50)
  const base = f.hp
  for (let j = 1; j <= 4; j++) {
    f.foes[j].hp = 0
    f.boss.defeated(j, hooks, 0)
    assert.equal(f.hp, j === 4 ? base * 0.9 : base)
  }
  assert.equal(f.boss.locked(0), false)
  const deer = arena('2024010')
  const one = deer.f.summonEnemy(enemyPreset('2022100', 90))
  const two = deer.f.summonEnemy(enemyPreset('2022100', 90))
  deer.move(one, deer.f.foes[one].brain!.next()[0])
  deer.f.foes[one].hp = 0
  deer.move(two, deer.f.foes[two].brain!.next()[0])
  assert.equal(deer.f.boss.next(), undefined)
  deer.move(two, deer.f.foes[two].brain!.next()[0])
  assert.equal(deer.f.boss.next()!.move.name, '斑龙触')
})
test('序列扑满锁韧免控，第三次行动逃跑，离场不计击杀', () => {
  const { f, move } = arena('8002050')
  const b = f.foe.brain!
  for (let i = 0; i < 2; i++) move(0, b.next()[0])
  assert.equal(f.boss.locked(0), true)
  assert.equal(f.statusChance('冻结'), 0)
  move(0, b.next()[0])
  assert.equal(f.clearAV, 42)
  assert.equal(f.result().kills, 0)
  assert.equal(f.foe.killAV, null)
})
test('所有首领及其召唤物执行整场，开关日志保留相同结果', () => {
  for (const id of all) {
    const cfg = stage([{ ...enemyPreset(id, 90), hp: 240000 }])
    const team = cfg.team.map(resolve)
    const policy = candidates(team, false)[0]
    const a = run(cfg, team, policy, 0, true),
      b = run(cfg, team, policy, 0, false)
    assert.deepEqual({ ...a, events: [], timeline: [] }, b, id)
    assert.ok(
      a.events.every((x, i) => Number.isFinite(x.av) && x.av >= (a.events[i - 1]?.av ?? 0) - 1e-6),
      id,
    )
  }
})

test('末日兽转阶段重建部件，第二阶段引擎恢复双手韧性并更换攻击', () => {
  const { f, move } = arena('8015010')
  const b = f.foe.brain as BossBrain
  move(0, b.opening()[0])
  assert.ok(f.boss.immune(0))
  for (const j of [1, 2, 3]) f.foes[j].hp = 0
  assert.equal(f.boss.immune(0), false)
  f.hp = 0
  move(0, f.advancePhase(0, 103)[0])
  const hands = f
    .livingEnemies()
    .filter((k) => ['8012140', '8012142'].includes(f.foes[k].target.enemyId ?? ''))
  assert.equal(hands.length, 2)
  const engine = f.foes.findIndex((x) => x.target.enemyId === '8013141' && x.hp > 0)
  for (const j of hands) f.foes[j].gauge.value = 0
  const action = f.foes[engine].brain!.next({ alliedIds: ['8013141', '8012140', '8012142'] })[0]
  assert.equal(action.name, '引擎升变')
  move(engine, action)
  for (const j of hands) {
    assert.equal(f.foes[j].gauge.broken, false)
    assert.ok(['劫虐崩裂之时', '曙光黯然之时'].includes(f.foes[j].brain!.next()[0].name))
  }
})
test('真蛰虫繁殖按实体叠加，阶段切换清空之前的增伤，风化可被战争兵器引爆', () => {
  const { f, state, move, hooks, hits } = arena('8024011')
  const b = f.foe.brain as BossBrain
  move(0, b.next()[0])
  assert.equal(f.foe.power, 16)
  assert.equal(f.foes[1].power, 16)
  f.boss.spawned(1)
  assert.equal(f.foes[1].power, 16)
  const victim = { target: 1, damage: 1, energy: 0, absorbed: 0 }
  state.apply(
    1,
    { type: 'wind', value: 0.5, chance: 100, turns: 2, stacks: 2, maxStacks: 5 },
    '虫群',
    0,
    250,
  )
  f.boss.after({ kind: 'single', name: '战争兵器', element: '风', mult: 3 }, hooks, {
    victims: [victim],
  })
  assert.equal(hits[0].amount, 250)
  f.hp = 0
  f.advancePhase(0, 105)
  assert.equal(f.foe.power, 0)
  move(0, b.next()[0])
  assert.equal(f.foe.power, 16)
})
test('全体首领跨阶段、清场及换波 · 逐条生命计数，每条倒下恰好登记一次', () => {
  for (const id of bossIds) {
    const c = defaultConfig()
    const config = configSchema.parse({
      ...c,
      seed: 17,
      team: c.team.map((m) => ({
        ...m,
        atk: 4500,
        hp: 9500,
        spd: 150,
        err: 130,
        start: 100,
        crit: 80,
        cd: 170,
        eidolon: 6,
      })),
      cycles: 10,
      samples: 1,
      enemyLevel: 90,
      strategy: 'auto',
      sp: 5,
      encounter: {
        ...defaultEncounter(),
        waves: [[{ ...enemyPreset(id, 90), hp: 2000 }], [{ ...enemyPreset('2004010', 90), hp: 1000 }]],
      },
    })
    const u = config.team.map(resolve),
      policy = candidates(u, false)[0]
    const a = run(config, u, policy, 0, true)
    assert.deepEqual({ ...a, events: [], timeline: [] }, run(config, u, policy, 0, false))
    const result = a.combat!
    assert.notEqual(result.clearAV, null, id)
    assert.equal(result.remainingHP, 0, id)
    assert.equal(result.waves?.length, 2, id)
    assert.equal(result.phases?.length ?? 0, bossCatalog[id].phases - 1, id)
    assert.equal(
      a.events.filter((e) => e.action === '首领转阶段').length,
      bossCatalog[id].phases - 1,
      id,
    )
    assert.ok(result.kills >= 2, id)
    assert.equal(result.waves?.[1].kills, 1, id)
    assert.equal(result.waves?.[1].damage, 1000, id)
    assert.equal(result.waves?.[1].end, result.clearAV, id)
  }
})

test('史瓦罗用增效部署召唤机械臂，巨掌之间由机械臂施放。拘束者退出指定目标抽取', () => {
  const { f, move } = arena('1014010')
  const summons = f.foe.brain!.next().find((x) => x.summon?.length)!
  assert.equal(summons.name, '增效部署')
  move(0, summons)
  const arm = f.foes[1].brain!
  const grip = arm.next()[0]
  assert.equal(grip.name, '巨掌之间')
  move(1, grip, 2)
  const blocked = (j: number) => f.boss.gripped(j)
  assert.ok(blocked(2))
  for (let n = 0; n < 50; n++) assert.notEqual(f.life.chooseTarget(n, blocked), 2)
  assert.equal(
    f.life.chooseTarget(1, () => true),
    -1,
  )
  f.interrupt()
  assert.ok(!blocked(2))
})
