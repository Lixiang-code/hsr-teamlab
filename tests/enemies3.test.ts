import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  enemySchema,
  resolve,
} from '../src/engine/model'
import {
  enemy3Ids,
  enemyCatalog,
  enemyPreset,
  allEnemyIds,
  fourthIds,
  thirdIds,
} from '../src/engine/enemyCatalog'
import { bossCatalog, boss3Ids, bossAdd3Ids, sharedRoster } from '../src/engine/bossCatalog'
import { BossBrain, type BossMove } from '../src/engine/bossActions'
import type { Hooks } from '../src/engine/bossField'
import { EncounterState } from '../src/engine/encounter'
import { Afflictions } from '../src/engine/afflictions'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
import { moc3Seasons } from '../src/engine/moc'

function setup(id: string) {
  const enemy = { ...enemyPreset(id, 90), hp: 250000 }
  const cfg = configSchema.parse({
    ...defaultConfig(),
    enemyLevel: 90,
    cycles: 4,
    samples: 1,
    strategy: 'auto',
    encounter: { ...defaultEncounter(), waves: [[enemy]] },
  })
  const team = cfg.team.map(resolve)
  const f = new EncounterState(cfg, team, 0)
  const points: number[] = [],
    advances: number[][] = [],
    energy: number[][] = [],
    costs: number[] = [],
    fixed: number[] = []
  const afflictions = new Afflictions(team, f.life, 1, 0, { res: () => 0, delay: () => {} })
  const hooks: Hooks = {
    av: 10,
    afflictions,
    note: () => {},
    point: (n) => points.push(n),
    advance: (i, n) => advances.push([i, n]),
    energy: (i, n) => energy.push([i, n]),
    lose: (i, n) => costs.push(n),
    heroHit: () => {},
    heroBonus: () => {},
    heroBarrier: () => {},
    cleanse: () => {},
    spawn: (id) => {
      f.summonEnemy(enemyPreset(id, 90))
    },
    bossSpawn: (id, j) => f.summonEnemy(enemyPreset(id, 90), j),
    collateral: (_, n) => fixed.push(n),
  }
  function act(m: BossMove, j = 0) {
    f.boss.before(m, j, hooks)
    for (const id of m.summon ?? []) hooks.spawn(id)
    f.boss.after(m, hooks)
  }
  return {
    f,
    cfg,
    team,
    hooks,
    points,
    advances,
    energy,
    costs,
    fixed,
    afflictions,
    act,
    b: f.foe.brain as BossBrain,
  }
}
test('3.x 独立计数，9期混沌中的每一项初始阵容和模板召唤都可载入', () => {
  assert.equal(thirdIds.length, 49)
  assert.equal(new Set(allEnemyIds).size, 185 + fourthIds.length)
  assert.deepEqual([enemy3Ids.length, boss3Ids.length, bossAdd3Ids.length], [24, 11, 14])
  assert.equal(moc3Seasons.length, 9)
  const used = new Set<string>()
  for (const m of moc3Seasons)
    for (const floor of m.floors)
      for (const wave of [...floor.upper, ...floor.lower])
        for (const x of wave) {
          assert.ok(x.enemyId && enemyCatalog[x.enemyId])
          used.add(x.enemyId)
          for (const k of bossCatalog[x.enemyId]?.summonIds ?? []) used.add(k)
        }
  assert.ok(thirdIds.filter((id) => used.has(id)).length >= 34)
  for (const id of thirdIds) {
    const p = bossCatalog[id]
    assert.match(p.release, /^3\.[0-8]$/)
    assert.equal(p.phaseHP.length, p.phases)
    assert.equal(p.phaseNotes.length, p.phases)
    assert.equal(Object.keys(p.elemental).length, 7)
    for (const add of p.summonIds) assert.ok(enemyCatalog[add], add)
    for (let level = 1; level <= 100; level++)
      assert.equal(enemySchema.parse(enemyPreset(id, level)).enemyId, id)
  }
  assert.equal(bossCatalog['4044010'].phases, 1)
  assert.equal(enemyPreset('4064010', 90).toughness, 480)
  assert.equal(enemyPreset('4014020', 90).spd, 79.2)
})
test('3.x 逐形态验证动作名、倍率、召唤和每阶段唯一开场', () => {
  for (const id of thirdIds) {
    const b = new BossBrain(id, 4, 0, 1)
    const check = (m: BossMove) => {
      assert.ok(enemyCatalog[id].skills.includes(m.name), id + ' ' + m.name)
      assert.ok(Number.isFinite(m.mult) && m.mult >= 0)
      if (m.kind === 'bounce') assert.ok(m.hits! > 0)
      if (m.kind === 'blast') assert.ok(m.adjacent! > 0)
      for (const add of m.summon ?? []) assert.ok(enemyCatalog[add], add)
    }
    b.opening().forEach(check)
    for (let phase = 1; phase <= b.maxPhase; phase++) {
      assert.equal(b.phase, phase)
      assert.deepEqual(b.opening(), [])
      for (let n = 0; n < 13; n++) b.next({ allies: 2, alliedIds: [id, '4032020'] }).forEach(check)
      b.advance().forEach(check)
    }
  }
})
test('疯王与受控体用各自倍率，战甲破坏和神躯按行动扣层，神躯打空仅回一次全队能量', () => {
  const { b, f, act, fixed, hooks, energy, team } = setup('4014010')
  assert.equal(b.next()[0].mult, 3.6)
  assert.equal(new BossBrain('4014012').next()[0].mult, 2.6)
  assert.equal(f.boss.receive('direct', 100), 90)
  for (let n = 0; n < 7; n++) f.boss.struck(0, hooks)
  assert.deepEqual(fixed, [25000])
  assert.deepEqual(energy, [[0, team[0].cap * 0.15]])
  f.boss.struck(1, hooks)
  assert.equal(fixed.at(-1), 2500)
  const cast = b.next()
  assert.equal(cast[0].hits, 5)
  act(cast[1])
  assert.equal(f.boss.receive('direct', 100), 70)
  assert.equal(f.boss.bonus3(0), 30)
  for (let n = 0; n < 6; n++) {
    f.boss.command(0, 'skill', [0], 1, hooks)
    f.boss.struck(0, hooks)
  }
  assert.equal(f.boss.regen3(0), 20)
  assert.equal(f.boss.receive('direct', 100), 100)
  assert.equal(fixed.at(-1), 25000)
  assert.equal(energy.length, 5)
  b.advance()
  assert.equal(b.next()[0].mult, 4)
  b.next()
  assert.equal(b.next()[0].mult, 22)
})
test('天谴之矛后台不占场位，压制和反伤按对应单位，转阶段清掉全部旧目标', () => {
  const { f, act, hooks, afflictions, fixed } = setup('4014020')
  assert.deepEqual(
    f.foes.map((x) => x.target.enemyId),
    sharedRoster['4014020'],
  )
  const c = f.controller()!,
    member = f.foes[0]
  assert.equal(c.rate, 79.2)
  assert.equal(c.gap, 5000)
  f.foes[0] = c
  act((c.brain as BossBrain).next()[0])
  f.foes[0] = member
  assert.equal(f.aliveCount, 5)
  assert.equal(afflictions.capped(0), 50)
  f.foes[1].hp /= 2
  assert.equal(afflictions.capped(0), 75)
  assert.equal(afflictions.capped(2), 50)
  f.foes[1].hp = 0
  f.boss.defeated(1, hooks, 0)
  assert.equal(afflictions.capped(0), 100)
  assert.equal(fixed[0], 250000 * 0.135)
  f.foes[0].hp = 0
  f.advancePhase(0, 80)
  assert.equal(f.aliveCount, 1)
  assert.equal((f.foes[0].brain as BossBrain).phase, 2)
  assert.equal((f.controller()!.brain as BossBrain).phase, 2)
  assert.equal(afflictions.capped(1), 100)
})
test('玻吕刻斯与双臂只计一条生命，各自韧性独立，转阶段时刷新手臂和初始减伤', () => {
  const { f, b, act, hooks, fixed } = setup('4014030')
  act(b.opening()[0])
  assert.equal(f.aliveCount, 3)
  assert.equal(f.result().remainingHP, 500000)
  f.deal('direct', 10000, 1)
  assert.ok(f.foes.every((x) => x.hp === 249000))
  f.foes[1].gauge.value = 0
  assert.ok(!f.foes[2].gauge.broken)
  f.boss.lose3(0, 1e6, 'hit')
  assert.equal(f.foe.gap, 0)
  act(b.next()[0])
  assert.equal(f.boss.receive('direct', 100), 100)
  f.boss.command(0, 'skill', [1], 1, hooks, [{ index: 1, damage: 170000 }])
  assert.equal(fixed.at(-1), 30000)
  f.foes[1].hp = 0
  for (const m of f.advancePhase(1, 50)) act(m)
  assert.equal(f.aliveCount, 3)
  assert.equal(f.result().remainingHP, 250000)
  assert.equal(f.boss.receive('direct', 100), 10)
  f.boss.lose3(0, 1e6, 'cost')
  act(b.next()[0])
  assert.equal(f.boss.locked(), true)
  assert.equal(f.boss.noDelay3(), true)
  f.beginEnemyTurn()
  assert.equal(f.boss.noDelay3(), false)
})
test('黑潮造物，盗火行者的召唤、共祭、减伤递减与转阶段', () => {
  const { f, b, act, hooks, fixed } = setup('4034010')
  assert.equal(f.boss.receive('direct', 100), 60)
  b.next().forEach((m) => act(m))
  assert.equal(f.aliveCount, 5)
  assert.ok(Math.abs(f.hp - 250000 * 0.98 ** 4) < 1e-5)
  f.foes[1].hp = 0
  f.boss.defeated(1, hooks, 0)
  assert.equal(fixed.at(-1), 12500)
  assert.ok(Math.abs(f.boss.receive('direct', 100) - 65) < 1e-8)
  const second = b.next({ alliedIds: ['4032020'] })
  assert.equal(second[1].name, '幽冥的悼念')
  second.forEach((m) => act(m))
  // 第一批扩散容器已被消灭一个，只能吸收余下的一个，同场两名群攻容器仍在。
  assert.equal(f.aliveCount, 3)
  assert.equal(second[1].mult, 4.5)
  const third = b.next({ alliedIds: ['4032020', '4032020'] })
  third.forEach((m) => act(m))
  assert.equal(f.aliveCount, 1)
  assert.deepEqual(third[1].weights, [1, 1, 1, 2])
  f.hp = 0
  f.advancePhase(0, 60)
  assert.equal(f.aliveCount, 1)
  b.next().forEach((m) => act(m))
  assert.equal(f.aliveCount, 5)
  assert.equal(b.next()[1].name, '沉默的悲叹')
  assert.equal(b.charging, true)
  b.interrupt()
  assert.equal(b.charging, false)
})
test('赞达尔演化与论证共用一条生命，独立时钟召唤不会视作新阶段', () => {
  const { f, b, act, hooks } = setup('4044010')
  act(b.opening()[0])
  assert.equal(f.aliveCount, 3)
  assert.equal(f.boss.timer, 100)
  f.boss.step(100)
  f.boss.fire(hooks)
  assert.equal(f.aliveCount, 5)
  assert.equal(f.foe.gap, 0)
  const m = b.next()[0]
  assert.equal(m.name, 'SET论证方法=黑潮')
  act(m)
  assert.equal(f.hp, 250000)
  assert.equal(f.aliveCount, 5)
  assert.equal(f.boss.vulnerability(), 50)
  assert.equal(f.result().remainingHP! > 250000, true)
  assert.equal(f.hasMoreBars(), false)
})
test('裁定忘却四层韧性，追打有盾时至少保留一点，雉形阵亡能击破，反伤仅结算一次', () => {
  const { f, b, act, hooks, fixed } = setup('4064010')
  act(b.opening()[0])
  assert.equal(f.gauge.layerSize, 120)
  assert.equal(f.gauge.max, 480)
  f.gauge.value = 45
  f.life.shield[0] = 1000
  b.next().forEach((m) => act(m))
  assert.equal(f.gauge.value, 1)
  f.foes[1].hp = 0
  f.boss.defeated(1, hooks)
  assert.equal(f.gauge.value, 0)
  assert.deepEqual(fixed, [50000])
  assert.equal(f.boss.vulnerability(), 50)
  f.boss.struck(0, hooks)
  assert.deepEqual(fixed, [50000])
})
test('深魇蝗灾按活虫数、天敌及死灭本能推进，最后一只倒下后解除复制', () => {
  const { f, b, act, hooks, advances } = setup('3024030')
  act(b.next()[1])
  assert.equal(f.aliveCount, 5)
  assert.equal(advances.length, 1)
  const actor = advances[0][0]
  assert.equal(f.boss.break3(actor), 200)
  f.index = 1
  assert.equal(f.boss.canCrit3(actor), true)
  assert.equal(f.boss.canCrit3((actor + 1) % 4), false)
  f.index = 0
  for (let j = 1; j <= 4; j++) {
    f.foes[j].hp = 0
    f.boss.defeated(j, hooks)
  }
  assert.ok(f.gauge.broken)
  assert.ok(f.boss.vulnerability() >= 50)
  assert.equal(f.boss.break3(actor), 0)
})
test('飓风大母的孵育、提前孵化、剩余卵的屏障及海洪胎动锁韧按实例隔离', () => {
  const { f, b, act, hooks, fixed } = setup('4053020')
  b.next()
  act(b.next()[1])
  assert.equal(f.boss.locked(), false)
  assert.equal(f.boss.timer, 100)
  for (let n = 0; n < 4; n++) f.boss.command(0, 'basic', [0], 0, hooks)
  assert.equal(f.aliveCount, 3)
  assert.deepEqual(fixed, [12500])
  assert.ok(f.foes.slice(1).every((x) => x.hp === x.target.hp / 2 && !x.barrier))
  assert.equal(f.boss.locked(), false)
  f.boss.step(f.boss.timer)
  f.boss.fire(hooks)
  assert.equal(f.aliveCount, 5)
  assert.equal(f.boss.locked(), true)
  assert.ok(f.foes.slice(3).every((x) => x.barrier === 1))
  for (let j = 1; j < 5; j++) {
    f.foes[j].hp = 0
    f.boss.defeated(j, hooks)
  }
  assert.equal(f.boss.locked(), false)
})
test('翼蛇形对同回合的不同我方单位各反击一次，击破可打断', () => {
  const { f, b, act, hooks } = setup('4063010')
  act(b.next()[1])
  for (const i of [0, 0, 1]) f.boss.command(i, 'basic', [0], 0, hooks)
  assert.equal(b.third!.stacks, 3)
  assert.equal(f.boss.next()?.move.name, '扭矩反打')
  assert.equal(f.boss.next()?.move.name, '扭矩反打')
  assert.equal(f.boss.next(), undefined)
  f.interrupt()
  assert.equal(b.charging, false)
})
test('天谴先锋左右横扫各自固定三名队员，蓄力打断后重新召唤', () => {
  const { f, b, hooks } = setup('4013010')
  const left = b.next()[0]
  f.boss.before(left, 3, hooks)
  assert.deepEqual(left.divided, [0, 1, 2])
  const right = b.next()[0]
  f.boss.before(right, 0, hooks)
  assert.deepEqual(right.divided, [1, 2, 3])
  assert.equal(b.charging, true)
  b.interrupt()
  assert.equal(b.next()[0].name, '从天帷斩向黎明')
})
test('黑日弓手没有自然回合，先解除自身击破再恢复队友的协同攻击', () => {
  const { f, b, act } = setup('4033030')
  act(b.next()[1])
  assert.ok(f.foes.slice(1).every((x) => x.profileBoss?.idle))
  f.foes[1].gauge.value = 0
  act(b.next()[0])
  assert.equal(f.foes[1].gauge.broken, false)
  assert.equal(f.boss.next()?.j, 2)
  assert.equal(f.boss.next(), undefined)
})

test('天空的化身的首轮修复、分摊和氦闪，部件只按实际扣血同步且独立破韧', () => {
  const { f, b, act, hooks } = setup('4015011')
  act(b.opening()[0])
  assert.equal(f.aliveCount, 5)
  assert.equal(f.result().remainingHP, 750000)
  assert.equal(f.boss.immune(1), true)
  assert.equal(f.boss.immune(2), true)
  const turn = b.next()
  act(turn[0])
  assert.equal(f.boss.immune(1), false)
  assert.equal(f.boss.immune(2), true)
  act(turn[1])
  assert.equal(f.boss.immune(2), false)
  const end = f.foes[1]
  const start = (end.hp = 5000)
  f.select(1)
  assert.equal(f.deal('direct', 1000, 3), 1000)
  assert.equal(f.foes[0].hp, 249000)
  assert.equal(f.hp, start - 1000)
  assert.equal(f.deal('follow', 1e8, 4), start - 1000)
  assert.equal(f.boss.immune(1), true)
  assert.equal(f.deal('direct', 1000, 4), 0)
  assert.equal(f.dealt, start)
  assert.equal(f.result().remainingHP, 750000 - start)
  f.boss.command(0, 'follow', [1], 0, hooks)
  assert.equal(f.foes[0].gauge.value, 280)
  assert.equal(f.foes[2].gauge.value, 100)
  f.select(0)
  b.next().forEach((m) => act(m))
  assert.equal(f.boss.immune(1), false)
  assert.equal(b.third!.stacks, 40)
  f.boss.command(1, 'ult', [0, 1, 2, 3, 4], 0, hooks)
  assert.equal(b.third!.stacks, 35)
  f.hp = 0
  f.advancePhase(0, 30).forEach((m) => act(m))
  assert.equal(b.phase, 2)
  assert.equal(f.gauge.max, 384)
  assert.equal(f.boss.immune(1), true)
  f.hp = 0
  f.advancePhase(0, 60).forEach((m) => act(m))
  assert.equal(b.phase, 3)
  assert.equal(f.aliveCount, 3)
  assert.equal(f.boss.timer, 100)
  f.boss.step(100)
  assert.equal(f.boss.fire(hooks), '黑潮')
  assert.ok(hooks.afflictions.capped(0) < 100)
})

test('反造物主重创保留目标并同步伤害，双部件重创解除减伤，本体击杀标志只消费一次', () => {
  const { f, b, act, hooks, energy, advances } = setup('4035010')
  act(b.opening()[0])
  assert.equal(f.aliveCount, 3)
  assert.equal(f.result().remainingHP, 750000)
  assert.equal(f.boss.receive('direct', 100), 50)
  const x = f.foes[1],
    y = f.foes[2]
  x.hp = 1000
  y.hp = 1000
  f.select(1)
  assert.equal(f.deal('direct', 2000, 1), 1000)
  f.boss.command(0, 'skill', [1], 0, hooks)
  assert.equal(f.hp, 1)
  assert.equal(f.boss.immune(1), false)
  assert.equal(advances.length, 4)
  assert.equal(f.deal('direct', 100, 3), 65)
  f.select(2)
  f.deal('direct', 2000, 4)
  f.boss.command(0, 'basic', [2], 0, hooks)
  assert.equal(energy.length, 4)
  assert.equal(f.boss.receive('direct', 100), 100)
  assert.equal(f.foes[0].hp, 250000 - 1000 - 65 - 1300)
  assert.equal(f.dealt, 2365)
  f.select(0)
  for (const n of [1, 2]) {
    f.hp = 0
    f.advancePhase(0, n * 10).forEach((m) => act(m))
  }
  assert.equal(b.phase, 3)
  act(b.next()[0])
  assert.equal(f.boss.immune(0), true)
  for (const j of [1, 2]) {
    f.select(j)
    f.hp = 1
    f.deal('direct', 200, 30)
    f.boss.command(0, 'skill', [j], 0, hooks)
  }
  assert.equal(f.boss.immune(0), false)
  assert.equal(f.foes[0].gauge.value, 0)
  f.deal('direct', 1e7, 40)
  assert.equal(f.boss.mirroredKill3(), 0)
  assert.equal(f.boss.mirroredKill3(), -1)
  assert.equal(f.result().remainingHP, 0)
  assert.equal(f.result().kills, 1)
  assert.equal(f.foes[0].killAV, 40)
})

test('反造物主的行动锁、声援独立行动、恨值阈值和跨波重置', () => {
  const { f, b, act, hooks } = setup('4035010')
  act(b.opening()[0])
  f.boss.after({ kind: 'single', name: '莫要困毙洞中', mult: 5, element: '虚数' }, hooks, {
    victims: [{ target: 2, damage: 1, absorbed: 0, energy: 0 }],
  })
  assert.equal(f.boss.gripped(2), true)
  f.boss.lockRelease3(2, 19)
  assert.equal(f.boss.gripped(2), true)
  f.boss.lockRelease3(2, 1)
  assert.equal(f.boss.gripped(2), false)
  assert.equal(f.boss.timer, 100)
  f.boss.step(100)
  assert.equal(f.boss.fire(hooks), '昔涟的声援')
  const m: BossMove = { name: '编织受难与死亡', kind: 'all', element: '物理', mult: 4.5 }
  for (let i = 0; i < 4; i++) act(m)
  assert.equal(f.boss.spLoss3(), 1)
  assert.equal(hooks.afflictions.capped(0), 90)
  for (let i = 0; i < 3; i++) act(m)
  assert.equal(f.boss.spLoss3(), 2)
  for (let i = 0; i < 3; i++) act(m)
  assert.equal(f.boss.spLoss3(), 4)
  for (let i = 0; i < 4; i++) f.boss.command(i, 'ult', [], 0, hooks)
  assert.equal(f.boss.spLoss3(), 1)
  for (let i = 0; i < 6; i++) act(m)
  assert.equal(f.boss.lostAll(), true)
  f.boss.newWave()
  assert.equal(f.boss.timer, Infinity)
  assert.equal(f.boss.spLoss3(), 0)
  assert.equal(f.boss.lostAll(), false)
})

test('赞达尔演化计入忆灵入场，论证计入退场与角色倒下，达到阈值时解除控制', () => {
  const { f, b, hooks, act } = setup('4044010')
  act(b.opening()[0])
  f.boss.memo3(false)
  f.boss.memo3(true)
  assert.ok(f.boss.status(0).includes('演化 3/4'))
  f.gauge.value = 0
  f.boss.memo3(true)
  assert.equal(f.foe.gap, 0)
  assert.equal(f.gauge.value, f.gauge.max)
  for (const m of b.next()) act(m)
  assert.ok(f.boss.status(0).includes('论证 0/10'))
  assert.ok(f.foes.slice(1).every((x) => x.hp === x.target.hp * 0.6))
  f.boss.memo3(true)
  for (let n = 0; n < 8; n++) f.boss.memo3(false)
  f.boss.ko3(1)
  assert.ok(f.boss.status(0).includes('论证 9/10'))
  f.foe.gap = 10000
  f.foes[1].hp = 0
  f.boss.defeated(1, hooks)
  assert.ok(f.boss.status(0).includes('论证 10/10'))
  assert.equal(f.foe.gap, 0)
  const next = b.next()
  assert.equal(next[0].name, '求解：第一因之果')
  assert.equal(next[1].name, '秘所思公理')
})
test('二律背反只快照第一次临时充满前的资源，未用者在完整回合结束时恢复', () => {
  const { f, hooks } = setup('4044010')
  const records: number[] = []
  let read = 0,
    value = 37
  const advances: number[] = []
  hooks.advance = (_, n) => advances.push(n)
  hooks.afflictions.apply(0, { type: 'freeze', turns: 1, chance: 1000, value: 0 }, 'freeze', 1, 0)
  assert.ok(hooks.afflictions.blocked(0))
  hooks.readEnergy = () => {
    read++
    return value
  }
  hooks.restoreEnergy = (_, n) => {
    value = n
    records.push(n)
  }
  hooks.readyUlt = () => {
    value = 120
  }
  const cast = () => {
    const m: BossMove = { name: '智识的二律背反', kind: 'single', element: '量子', mult: 2 }
    f.boss.before(m, 0, hooks)
    f.boss.after(m, hooks, {
      victims: [
        { target: 0, damage: 100, energy: 10, absorbed: 0 },
        { target: 1, damage: 50, energy: 0, absorbed: 0 },
      ],
    })
  }
  f.boss.heroTurn(0, hooks)
  cast()
  f.boss.onHeroEnd(0, hooks)
  assert.equal(value, 120)
  assert.ok(!hooks.afflictions.blocked(0))
  assert.deepEqual(advances, [100])
  assert.ok(!f.boss.actorState(1).includes('二律背反'))
  cast()
  assert.equal(read, 1)
  f.boss.heroTurn(0, hooks)
  f.boss.onHeroEnd(0, hooks)
  assert.deepEqual(records, [37])
  cast()
  f.boss.newWave()
  assert.deepEqual(records, [37, 37])
})
test('二律背反施放时先消耗公共盾和个人盾，余量最多扣至一点，终结技标签不二次扣血', () => {
  const { f, hooks } = setup('4044010')
  const life = f.life
  const victim = { target: 0, damage: 100, energy: 10, absorbed: 0 }
  const m: BossMove = { name: '智识的二律背反', kind: 'single', element: '量子', mult: 2 }
  const phase = () => {
    f.boss.before(m, 0, hooks)
    f.boss.after(m, hooks, { victims: [victim] })
    f.boss.useUlt3(0)
    f.boss.command(0, 'ult', [0], 0, hooks)
  }
  life.fortify(0, 0, 125, 1000)
  const before = life.shield[0]
  life.collectiveShield = 100
  phase()
  assert.equal(life.hp[0], life.max[0] * 0.5 + 100 + before)
  assert.equal(life.collectiveShield, 0)
  assert.equal(life.shield[0], 0)
  life.hp[0] = 50
  phase()
  assert.equal(life.hp[0], 1)
  assert.ok(!f.boss.actorState(0).includes('二律背反'))
})
test('赞达尔的风行在击破后消失，惩戒继续按生命上限扣除', () => {
  const { f, b, hooks, act, fixed } = setup('4044010')
  act(b.opening()[0])
  f.boss.memo3(true)
  f.boss.memo3(true)
  act(b.next()[0])
  act(b.next()[0])
  f.select(1)
  const hit = (f.foe.brain as BossBrain).next()[0]
  act(hit)
  assert.ok(f.boss.next()?.move.note?.includes('风行'))
  f.gauge.value = 0
  f.boss.interrupt()
  f.gauge.value = f.gauge.max
  act(hit)
  assert.equal(f.boss.next(), undefined)
  assert.equal(fixed.at(-1), f.foe.target.hp * 0.2)
})
test('泰坦神躯留到首领进入行动前，进入后战甲已恢复，余威只针对下一击', () => {
  const { f, b, act } = setup('4014010')
  b.next()
  act(b.next()[1])
  assert.equal(f.boss.bonus3(0), 30)
  f.beginEnemyTurn()
  assert.equal(f.boss.bonus3(0), 0)
  assert.equal(f.boss.receive('direct', 100), 90)
  const m = b.next()
  assert.equal(m[0].effect?.type, 'imprison')
  assert.equal(m[1].effect, undefined)
})
test('梦泡已空时先恢复部分生命并解除长眠，等角色离开行动再回满和结算反伤', () => {
  const { f, b, act, hooks, fixed } = setup('4014030')
  act(b.opening()[0])
  hooks.decay = (i, n, _, soft) => {
    f.life.decay(i, n, soft)
  }
  f.boss.lose3(0, 1e6, 'cost')
  act(b.next()[0])
  assert.equal(f.life.hp[0], 1)
  assert.ok(f.boss.actorState(0).includes('沉沦于长眠'))
  f.boss.heroTurn(0, hooks)
  f.boss.command(0, 'skill', [0], 1, hooks, [{ index: 0, damage: 200000 }])
  assert.ok(f.life.hp[0] > f.life.max[0] / 2 && f.life.hp[0] < f.life.max[0])
  assert.ok(!f.boss.actorState(0).includes('沉沦于长眠'))
  assert.deepEqual(fixed, [])
  f.boss.onHeroEnd(0, hooks)
  assert.equal(f.life.hp[0], f.life.max[0])
  assert.deepEqual(fixed, [30000])
})
test('盗火行者蓄力消耗当前生命的5%，镣锁容器韧性40，补位消耗一层', () => {
  const { f, b, act, hooks } = setup('4034010')
  f.hp = 0
  f.advancePhase(0, 10)
  b.next().forEach((m) => act(m))
  b.next({ alliedIds: Array(4).fill('4032020') }).forEach((m) => act(m))
  assert.ok(Math.abs(f.hp - f.foe.target.hp * 0.95 ** 4) < 1e-5)
  assert.ok(f.foes.slice(1).every((x) => x.gauge.max === 40))
  f.foes[1].hp = 0
  f.boss.defeated(1, hooks)
  act(f.boss.next()!.move)
  assert.ok(Math.abs(f.hp - f.foe.target.hp * 0.95 ** 5) < 1e-5)
  assert.ok(f.boss.status(0).includes('灾难之力 ×7'))
  const m = b.next()[0]
  act(m)
  assert.deepEqual(m.weights, [3, ...Array(7).fill(1.6)])
})
test('枭首将祸首与队友按不同倍率结算在一次群攻中，腐蚀只记穿盾部分', () => {
  const { f, b, act, hooks, team } = setup('4064010')
  f.hp = 0
  f.advancePhase(0, 10)
  b.next()
  const m = b.next()
  f.life.fortify(0, 0, 300, 1000)
  for (let j = 1; j < team.length; j++) f.life.hp[j] = 80
  act(m[0])
  f.boss.before(m[1], 0, hooks)
  const focus = m[1].primaryHit!
  assert.deepEqual(focus, { slot: 0, mult: 14 })
  const raw = 100
  const batch = f.life.strikeBatch(
    0,
    {
      kind: 'aoe',
      raw: raw * m[1].mult,
      ignoreDefense: true,
      primaryHit: { slot: 0, raw: raw * focus.mult },
    },
    90,
  )
  assert.equal(batch.hits.length, team.length)
  const row = batch.hits.find((x) => x.target === 0)!
  assert.ok(Math.abs(row.damage + row.absorbed - 1400) < 1e-5)
  f.boss.after(m[1], hooks, { victims: batch.hits })
  let lost = 0
  hooks.decay = (i, n) => {
    if (!i) lost = n
  }
  f.boss.heroTurn(0, hooks)
  assert.equal(lost, row.damage * 0.5)
})
test('深魇蝗灾避开天敌，先拉主体再拉召唤物，三阶段变体首段两只末段阈值三层', () => {
  const { b, f, hooks, act } = setup('3024032')
  const order: string[] = []
  hooks.advance = (i) => order.push('主体' + i)
  hooks.pullCompanion = (i) => order.push('同伴' + i)
  act(b.next()[1])
  assert.equal(f.aliveCount, 3)
  const focus = f.boss.swarmTarget3()
  assert.ok(focus >= 0)
  assert.deepEqual(order, ['主体' + focus, '同伴' + focus])
  assert.equal(b.next()[1].name, '饕虐外肢')
  for (let k = 1; k < 3; k++) {
    f.hp = 0
    f.advancePhase(0, k * 10)
    act(b.next()[1])
    assert.equal(f.aliveCount, 5)
  }
  for (let j = 1; j <= 2; j++) {
    f.select(j)
    f.boss.prepareBrain(j)
    const action = (f.foe.brain as BossBrain).next()[0]
    assert.equal(f.boss.swarmTarget3(), -1)
    assert.equal(action.target, focus)
    act(action)
  }
  f.select(0)
  assert.equal(b.next()[0].name, '荒潮到临，蝗灾示死')
})
