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
  enemy2Ids,
  enemyCatalog,
  enemyPreset,
  legacyEnemyIds,
  secondIds,
} from '../src/engine/enemyCatalog'
import { bossCatalog, boss2Ids, bossAdd2Ids, sharedRoster } from '../src/engine/bossCatalog'
import { BossBrain, type BossMove } from '../src/engine/bossActions'
import type { Hooks } from '../src/engine/bossField'
import { EncounterState } from '../src/engine/encounter'
import { Afflictions } from '../src/engine/afflictions'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
import { moc2Seasons } from '../src/engine/moc'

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
test('2.x 角色以外的敌方目录独立计数，覆盖对应十期混沌所列模板', () => {
  assert.equal(legacyEnemyIds.length, 90)
  assert.equal(secondIds.length, 42)
  assert.equal(new Set([...legacyEnemyIds, ...secondIds]).size, 132)
  assert.deepEqual([enemy2Ids.length, boss2Ids.length, bossAdd2Ids.length], [20, 9, 13])
  assert.equal(moc2Seasons.length, 10)
  const required = new Set<string>()
  for (const m of moc2Seasons)
    for (const floor of m.floors) {
      for (const wave of [...floor.upper, ...floor.lower])
        for (const x of wave) {
          assert.ok(x.enemyId && enemyCatalog[x.enemyId])
          required.add(x.enemyId)
        }
    }
  assert.ok(required.has('3004010') && required.has('3004020'))
  for (const id of secondIds) {
    const p = bossCatalog[id]
    assert.match(p.release, /^2\.[0-7]$/)
    assert.equal(p.phaseHP.length, p.phases)
    assert.equal(p.phaseNotes.length, p.phases)
    assert.equal(Object.keys(p.elemental).length, 7)
    for (const code of p.summonIds) assert.ok(enemyCatalog[code], code)
    for (let n = 1; n <= 100; n++) assert.equal(enemySchema.parse(enemyPreset(id, n)).enemyId, id)
  }
  const hoolay = enemyPreset('2034010', 90)
  assert.equal(hoolay.spd, 264)
  assert.equal(hoolay.toughness, 240)
  assert.equal(enemyPreset('3024020', 90).toughness, 200)
})
test('2.x 可执行技能逐个匹配图鉴，按实体重置状态，预备和释放分开', () => {
  for (const id of secondIds) {
    const b = new BossBrain(id, 17, 1, 0)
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
      for (let n = 0; n < 12; n++) {
        if (n === 6) b.second!.favorable = true
        b.next({ allies: n % 2 ? 5 : 1 }).forEach(check)
      }
      b.advance().forEach(check)
    }
  }
})
test('剧目与蕉研按固定成员关联同一条生命，成员各有韧性，阶段更新不重复算血', () => {
  for (const id of ['3004010', '3004012', '3004020']) {
    const { f } = setup(id)
    assert.deepEqual(
      f.foes.map((x) => x.target.enemyId),
      sharedRoster[id],
    )
    assert.equal(f.result().remainingHP, 500000)
    f.deal('direct', 12000, 30)
    assert.ok(f.foes.every((x) => x.hp === 238000))
    assert.equal(f.foes[1].actual, 0)
    f.gauge.value = 0
    assert.ok(!f.foes[1].gauge.broken)
    f.deal('direct', 1e7, 30)
    f.advancePhase(0, 30)
    assert.equal(f.result().remainingHP, 250000)
    assert.ok(f.foes.every((x) => x.hp === 250000 && !x.gauge.broken))
    const c = f.controller()!
    assert.equal((c.brain as BossBrain).next()[0].special, id === '3004020' ? 'festival' : 'concert')
  }
})
test('萨姆在第二动解锁，五点能量耗尽时触发一次退场效果，恢复后重新锁韧', () => {
  const { f, b, hooks, costs, fixed, points, act } = setup('3024020')
  assert.ok(f.boss.locked())
  assert.equal(b.next()[0].name, 'BHF-天火')
  const ignite = b.next()[0]
  assert.equal(ignite.name, 'DHGDR-次级燃烧')
  act(ignite)
  assert.equal(f.boss.locked(), false)
  assert.equal(f.boss.healPenalty(), 90)
  assert.equal(f.boss.speed(), f.target.spd! * 0.5)
  for (const n of [3, 2])
    f.boss.command(0, 'skill', [0], n, hooks, [{ index: 0, damage: 100, bonus: 80, instant: 20 }], n)
  assert.equal(costs.length, 2)
  assert.deepEqual(fixed, [60, 60])
  assert.deepEqual(points, [5])
  assert.equal(f.boss.vulnerability(), 50)
  assert.equal(f.boss.healPenalty(), 0)
  f.gauge.turn()
  f.boss.recovered()
  assert.equal(f.boss.vulnerability(), 0)
  assert.ok(f.boss.locked())
})
test('梦死不清除角色生命，格数血条按一次攻击、击破与持续伤害独立扣格', () => {
  const { f, b, act, hooks, energy } = setup('3014020')
  assert.deepEqual(
    b.next().map((m) => m.name),
    ['葬仪之吻', '沦没黑雨'],
  )
  const [, mark] = b.next()
  assert.equal(mark.name, '光明消歇')
  act(mark)
  f.boss.command(2, 'skill', [], 1, hooks)
  f.boss.command(0, 'follow', [0], 0, hooks)
  f.boss.command(1, 'basic', [0], 0, hooks)
  assert.equal(f.aliveCount, 1)
  f.boss.command(3, 'ult', [0], 0, hooks)
  assert.equal(f.aliveCount, 2)
  assert.ok(f.boss.gripped(3) && f.life.alive(3))
  f.select(1)
  assert.equal(f.hp, 5)
  f.boss.beginAttack()
  for (const k of [0, 1, 2, 3]) f.deal('direct', 999, k)
  assert.equal(f.hp, 4)
  f.deal('breakDamage', 120, 5)
  assert.equal(f.hp, 3)
  for (let n = 0; n < 3; n++) f.deal('dot', 120, 6 + n)
  f.boss.defeated(1, hooks, 2, 'dot')
  assert.ok(!f.boss.gripped(3))
  assert.equal(energy[0][0], 3)
})
test('砂金的弹射段数、押注、能量与赌局胜负均可模拟，骰子随赌局退场', () => {
  const { f, b, act, hooks, energy, advances } = setup('8034010')
  const [heavy, fountain] = b.next()
  assert.equal(heavy.mult, 3.5)
  act(fountain)
  assert.deepEqual(
    energy.map((e) => e[1]),
    [-10, -10, -10, -10],
  )
  const [toss, game] = b.next()
  assert.equal(toss.hits, 5)
  assert.equal(toss.energyPerHit, true)
  act(game, 0)
  assert.equal(f.aliveCount, 3)
  assert.ok(f.boss.immune(0))
  assert.ok(!f.boss.blocked(0) && f.boss.blocked(1))
  assert.deepEqual(advances, [[0, 100]])
  for (let n = 0; n < 5; n++) f.boss.command(0, 'skill', [1, 2], 1, hooks)
  f.boss.onHeroEnd(0, hooks)
  assert.equal(f.aliveCount, 1)
  assert.equal(f.boss.immune(0), false)
  assert.equal(f.boss.blocked(1), false)
  assert.equal(energy.at(-1)![1], f.team[0].cap)
  b.advance()
  assert.equal(b.next()[0].hits, 8)
  const gala = b.next()[1]
  act(gala)
  assert.equal(f.aliveCount, 5)
  for (let i = 0; i < 4; i++) {
    b.second!.scores.set(i, b.second!.wager)
    f.boss.onHeroEnd(i, hooks)
    assert.ok(f.boss.immune(0))
  }
  const draw = b.next()
  assert.deepEqual(
    draw.map((m) => m.name),
    ['诡弈赌约', '押以重注', '分散投资'],
  )
  act(draw[0])
  assert.equal(f.boss.next(), undefined)
  assert.equal(f.aliveCount, 1)
  act(b.next()[1])
  b.second!.scores.set(1, b.second!.wager + 1)
  const lost = b.next()
  assert.deepEqual(
    lost.map((m) => m.name),
    ['诡弈赌约', '分散投资'],
  )
  act(lost[0])
  assert.deepEqual(
    [0, 2, 3].map(() => f.boss.next()?.move.target),
    [0, 2, 3],
  )
  assert.equal(energy.at(-1)![1], f.team[1].cap)
})
test('圆幕切换、幸运贩售的致命攻击类型、异梦解控、两类持续伤害独立结算', () => {
  const { f, b, hooks, act, energy, afflictions } = setup('3002010')
  f.boss.struck(0, hooks)
  act(b.next()[0], 1)
  assert.equal(energy[0][1], f.team[1].cap * 0.5)
  assert.equal(b.next()[0].name, '惊吓播报')
  for (const a of ['basic', 'dot', 'skill', 'follow', 'ult'] as const) {
    const c = setup('3002020')
    c.f.hp = 0
    c.f.boss.defeated(0, c.hooks, 0, a)
    assert.equal(c.energy.length, ['skill', 'follow', 'ult'].includes(a) ? 4 : 0)
    assert.equal(c.points.length, ['basic', 'dot', 'ult'].includes(a) ? 1 : 0)
  }
  for (const type of ['dream', 'feastShock', 'feastWind'] as const)
    afflictions.apply(1, { type, chance: 1000, value: 1, turns: 2 }, type, 1, 200)
  assert.equal(afflictions.vulnerable(1), 50)
  afflictions.struck(1, 2)
  assert.ok(!afflictions.blocked(1))
  assert.equal(afflictions.detonateAndClear(1), 400)
  assert.equal(afflictions.detonateAndClear(1), 0)
})
test('42 个模板实跑，回放/批量完全一致且没有无穷数、负生命或超额敌人', () => {
  for (const id of secondIds) {
    const { cfg, team } = setup(id),
      policy = candidates(team, false)[0]
    const a = run(cfg, team, policy, 0, true)
    assert.deepEqual({ ...a, events: [], timeline: [] }, run(cfg, team, policy, 0, false), id)
    assert.ok(Number.isFinite(a.total) && a.combat!.remainingHP >= 0, id)
    for (const e of a.events) {
      const enemies = e.frame?.enemies ?? []
      assert.ok(enemies.length <= 5 && enemies.every((x) => x.hp >= 0 && x.hp <= x.maxHP + 1e-5), id)
    }
  }
})

test('主控只在剧目和蕉研第二阶段执行独立动作，回放不增加额外受击槽', () => {
  for (const [id, action, slots, spd] of [
    ['3004010', '为同一律献舞', 3, 70],
    ['3004020', '致博士：蕉学成果汇演', 5, 100],
  ] as const) {
    const { cfg } = setup(id)
    cfg.team = cfg.team.map((x) => ({ ...x, def: 5000, hp: 30000 }))
    cfg.cycles = 5
    cfg.encounter!.waves![0][0].phaseHP = [1, 2000000]
    const team = cfg.team.map(resolve)
    const plan = candidates(team, false)[0]
    const battle = run(cfg, team, plan, 0, true)
    assert.deepEqual({ ...battle, events: [], timeline: [] }, run(cfg, team, plan, 0, false))
    const entered = battle.combat!.phases![0]
    assert.equal(entered.phase, 2)
    const moves = battle.events.filter((e) => e.action === action)
    assert.ok(moves.length > 1)
    assert.equal(moves[0].av, entered.av)
    assert.ok(moves[1].av + 1e-6 >= moves[0].av + 10000 / spd)
    for (const e of moves) assert.equal(e.frame?.enemies?.length, slots)
  }
})

test('萨姆按天火、次级燃烧、过载和焦土循环，逆鳞不引发角色烧血', () => {
  const { f, b, hooks, costs, act } = setup('3024020')
  const opening = b.next()
  assert.equal(opening[0].mult, 2.2)
  const start = b.next()
  assert.deepEqual(
    start.map((m) => m.name),
    ['DHGDR-次级燃烧', 'BHF-天火'],
  )
  assert.equal(start[1].mult, 2.4)
  start.forEach((m) => act(m))
  for (let n = 0; n < 2; n++) {
    assert.deepEqual(
      b.next().map((m) => m.name),
      ['BHF-轰炎推进', 'DHGDR-超新星过载'],
    )
    assert.deepEqual(
      b.next().map((m) => m.name),
      ['BBHF-焦土作战', 'BHF-天火'],
    )
  }
  f.boss.command(0, 'basic', [0], 0, hooks, [{ index: 0, damage: 100 }], 3)
  assert.equal(costs.length, 0)
  assert.equal(b.second!.burning, 2)
  f.boss.command(0, 'skill', [], 1, hooks)
  assert.equal(costs.length, 1)
  assert.equal(b.second!.burning, 2)
  f.boss.command(0, 'basic', [0], 2, hooks, [{ index: 0, damage: 50 }], 2)
  f.gauge.turn()
  f.boss.recovered()
  assert.equal(b.next()[0].mult, 2.2)
})
test('何物朝向死亡转阶段时只加一次夜幕，先行动两人被封印，追击不抢标记', () => {
  const { f, b, act, hooks, energy } = setup('3014020')
  f.hp = 0
  const opening = f.advancePhase(0, 15)
  assert.equal(opening.length, 0)
  const night = b.next()
  assert.deepEqual(
    night.map((m) => m.name),
    ['步入良夜'],
  )
  act(night[0])
  assert.equal(energy.length, 4)
  f.boss.command(0, 'follow', [0], 0, hooks)
  f.boss.command(1, 'basic', [0], 0, hooks)
  f.boss.command(1, 'ult', [0], 0, hooks)
  f.boss.command(2, 'skill', [0], 1, hooks)
  f.boss.command(3, 'ult', [0], 0, hooks)
  const verdict = b.next()
  assert.deepEqual(
    verdict.map((m) => m.name),
    ['如水逝于水中', '葬仪之吻'],
  )
  act(verdict[0])
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => f.boss.gripped(i)),
    [false, true, true, false],
  )
  assert.equal(f.aliveCount, 3)
  assert.deepEqual(
    b.next().map((m) => m.name),
    ['葬仪之吻', '锋锐悼词'],
  )
  assert.deepEqual(
    b.next().map((m) => m.name),
    ['沦没黑雨', '葬仪之吻'],
  )
})
test('呼雷召集使用独立时钟，两阶段各召一只、两只，六次攻击后月狂，满时恢复', () => {
  const { f, b, act, hooks } = setup('2034010')
  assert.equal(f.boss.timer, 100)
  f.boss.step(100)
  assert.match(f.boss.fire(hooks), /召唤 1/)
  assert.equal(f.aliveCount, 2)
  const m = b.next()
  assert.deepEqual(
    m.map((x) => x.name),
    ['碎剑为牙', '斩铁成爪'],
  )
  for (let k = 0; k < 6; k++) act(m[0])
  assert.equal(b.second!.rage, 3)
  assert.equal(f.boss.speed(), f.target.spd! * 0.4)
  f.boss.step(100)
  assert.match(f.boss.fire(hooks), /退出月狂/)
  assert.equal(f.boss.speed(), 0)
  assert.equal(f.boss.timer, 15)
  f.hp = 0
  f.advancePhase(0, 150)
  assert.equal(f.boss.timer, 100)
  f.boss.step(100)
  assert.match(f.boss.fire(hooks), /召唤 2/)
  assert.equal(f.aliveCount, 3)
  for (let k = 0; k < 6; k++) act(m[0])
  assert.equal(f.boss.speed(), f.target.spd! * 0.8)
  assert.equal(b.next()[0].name, '裂地三舍，寸草不留')
  f.gauge.value = 0
  f.interrupt()
  assert.equal(f.boss.speed(), 0)
})
test('飞霄的部件共用生命，二阶段头部共鸣，独立额外行动与击破取消相互独立', () => {
  const { f, b, act, hooks } = setup('2035010')
  const first = b.next()
  assert.deepEqual(
    first.map((m) => m.name),
    ['巨钺·铁爪', '束身天除'],
  )
  act(first[1])
  assert.ok(Number.isFinite(f.boss.timer))
  f.boss.step(f.boss.timer)
  assert.match(f.boss.fire(hooks), /寸飚/)
  assert.equal(f.boss.next()?.move.name, '寸飚')
  assert.ok(f.boss.timer > 0)
  f.gauge.value = 0
  f.interrupt()
  assert.equal(f.boss.timer, Infinity)
  f.hp = 0
  for (const m of f.advancePhase(0, 100)) act(m)
  assert.equal(f.aliveCount, 4)
  const head = f.foes.findIndex((x) => x.target.enemyId === '2032040')
  f.foes[head].gauge.value = 10
  const charge = b.next()[1]
  act(charge)
  assert.ok(f.boss.resonance(head))
  assert.equal(f.foes[head].gauge.value, 70)
  f.boss.step(f.boss.timer)
  assert.match(f.boss.fire(hooks), /共鸣/)
  assert.equal(f.boss.next()?.move.name, '心兽合击')
  assert.equal(f.boss.resonance(head), false)
  f.select(head)
  f.deal('direct', 1000, 120)
  assert.ok(f.foes.every((x) => x.hp === 249400))
})
test('剧目按司律区分单动与双动，蕉研课间与课堂分别拉我方、敌方', () => {
  for (const id of ['3004010', '3004012']) {
    const { f } = setup(id)
    assert.deepEqual(
      f.foes.map((_, i) => f.boss.status(i).includes('司律')),
      [false, true, false],
    )
    f.boss.prepareBrain(1)
    assert.deepEqual(
      f.foes[1].brain!.next().map((m) => m.name),
      ['光华射', '万暗中'],
    )
    f.foes[1].gauge.value = 0
    assert.ok(f.boss.status(0).includes('司律'))
    f.foes[1].gauge.value = 80
    assert.ok(f.boss.status(0).includes('司律'))
  }
  const { f, act, advances, hooks } = setup('3004020')
  assert.deepEqual(
    f.foes.map((x) => x.target.enemyId),
    ['3002021', '3002011', '3003013', '3002011', '3002041'],
  )
  f.select(4)
  f.foes[0].gap = 10000
  act(f.foe.brain!.next()[0])
  assert.equal(f.foes[0].gap, 5000)
  assert.deepEqual(advances, [])
  f.boss.struck(0, hooks)
  act(f.foe.brain!.next()[0])
  assert.deepEqual(advances, [
    [0, 50],
    [1, 50],
    [2, 50],
    [3, 50],
  ])
})
