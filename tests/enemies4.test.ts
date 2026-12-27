import { dice4 } from '../src/engine/enemyDice4'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  enemySchema,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  type EnemySpec,
} from '../src/engine/model'
import { allEnemyIds, enemyPreset, fourthIds, enemy4Ids } from '../src/engine/enemyCatalog'
import { boss4Ids, bossAdd4Ids, bossCatalog } from '../src/engine/bossCatalog'
import { BossBrain, type BossMove } from '../src/engine/bossActions'
import { EncounterState } from '../src/engine/encounter'
import type { Hooks } from '../src/engine/bossField'
import { Afflictions } from '../src/engine/afflictions'
import { mask, moon, art, eye, pom, lotus, live } from '../src/engine/enemyActions4'

const spec = (id: string, v: Partial<EnemySpec> = {}) => ({ ...enemyPreset(id, 90), hp: 100000, ...v })
function setup(id: string, p = 1, v: Partial<EnemySpec> = {}) {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    cycles: 6,
    enemyLevel: 90,
    strategy: 'auto',
    samples: 1,
    encounter: { ...defaultEncounter(), waves: [[spec(id, v)]] },
  })
  const team = cfg.team.map(resolve),
    f = new EncounterState(cfg, team, 1),
    l = f.life,
    b = f.foe.brain as BossBrain
  const notes: string[] = [],
    actual: number[] = [],
    advances: number[][] = [],
    extra: number[] = [],
    points: number[] = []
  let punch = 0
  const h: Hooks = {
    av: 0,
    afflictions: new Afflictions(team, l, 1, 1, { res: () => 0, delay: () => {} }),
    advance: (i, n) => advances.push([i, n]),
    heroBarrier: () => {},
    heroBonus: () => {},
    heroHit: () => {},
    cleanse: () => {},
    note: (s, m) => notes.push(s + m),
    point: (n) => points.push(n),
    punchTotal: () => punch,
    punch: (n) => {
      punch = Math.max(0, punch + n)
      f.boss.punch4(n)
    },
    extraAha: (n) => extra.push(n),
    bossSpawn: (key, j) => f.summonEnemy(spec(key), j),
    spawn: (key) => {
      f.summonEnemy(spec(key))
    },
    collateral: (j, n) => {
      const old = f.index
      f.select(j)
      actual.push(f.deal('chain', n, h.av))
      if (!f.hp && !f.hasMoreBars()) f.boss.defeated(j, h, -1, 'chain')
      f.select(old)
    },
  }
  l.hooks = { absent: (i) => f.boss.away4(i), healCap: (i) => 100 - f.boss.healCap4(i) }
  const act = (m: BossMove, target = 0, victims: number[] = []) => {
    f.boss.before(m, target, h)
    for (const k of m.summon ?? []) h.spawn(k)
    f.boss.after(m, h, {
      victims: victims.map((i) => ({ target: i, damage: 10, energy: 5, absorbed: 0 })),
    })
  }
  const perform = (m: BossMove[]) => m.forEach((x) => act(x))
  const next = () =>
    perform(
      b.next({
        allies: f.aliveCount,
        alliedIds: f.livingEnemies().map((j) => f.foes[j].target.enemyId ?? ''),
      }),
    )
  const timer = () => {
    const t = f.boss.timer
    assert.ok(Number.isFinite(t))
    f.boss.step(t)
    h.av += t
    return f.boss.fire(h)
  }
  const kill = (j: number, i = 0) => {
    f.foes[j].hp = 0
    f.boss.defeated(j, h, i)
  }
  const change = () => {
    f.select(0)
    f.hp = 0
    perform(f.advancePhase(0, h.av))
  }
  if (b instanceof BossBrain) perform(b.opening())
  for (let k = 1; k < p; k++) change()
  return { f, l, h, b, act, next, change, kill, timer, notes, actual, points, extra, advances }
}
const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-5, x + ' / ' + y)
test('4.x 编号、各级数值与 7 名首领各阶段的开场、招式和召唤关系可追溯', () => {
  assert.deepEqual(
    [fourthIds.length, enemy4Ids.length, boss4Ids.length, bossAdd4Ids.length],
    [46, 23, 7, 16],
  )
  assert.equal(new Set(allEnemyIds).size, 231)
  for (const id of fourthIds) {
    const p = bossCatalog[id],
      b = new BossBrain(id, 1, 2, 3)
    assert.match(p.release, /^4\.[0-7]$/)
    assert.equal(p.phaseHP.length, p.phases)
    assert.equal(p.phaseToughness.length, p.phases)
    for (let n = 1; n <= 100; n++) assert.equal(enemySchema.parse(enemyPreset(id, n)).enemyId, id)
    const check = (m: BossMove) => {
      assert.ok(p.skills.includes(m.name), id + ' / ' + m.name)
      assert.ok(m.mult >= 0 && Number.isFinite(m.mult))
      for (const add of m.summon ?? []) {
        assert.ok(fourthIds.includes(add))
        assert.ok(p.summonIds.includes(add))
      }
    }
    b.opening().forEach(check)
    assert.deepEqual(b.opening(), [])
    for (let k = 1; k <= p.phases; k++) {
      for (let r = 0; r < 9; r++) b.next().forEach(check)
      if (k < p.phases) b.advance().forEach(check)
    }
  }
})
test('贪饕污染 1 不锁下一段，2 锁到下一招，实际伤害只计穿过压制后的有效数值', () => {
  for (const level of [1, 2]) {
    const { f } = setup('8003010', 1, { pollution: level })
    f.boss.beginAttack()
    assert.equal(f.deal('direct', 3e5, 0), 1e5)
    const max = level === 1 ? 20000 : 40000
    assert.equal(f.hp, max)
    assert.equal(f.result().kills, 0)
    const second = f.deal('direct', 1000, 0)
    assert.equal(second, level === 1 ? 1000 : 0)
    f.boss.beginAttack()
    assert.equal(f.deal('direct', 1e6, 10), max * 0.5 - second)
    assert.equal(f.dealt, 1e5 + max * 0.5)
    assert.equal(f.result().clearAV, 10)
  }
})
test('污染3非欢愉需二次压制，欢愉单条即可，未击穿常规末条前不触发', () => {
  for (const joy of [true, false]) {
    const { f } = setup('4063010', 1, { pollution: 3 })
    f.deal('chain', 1e6, 0)
    assert.equal(f.hp, 80000)
    f.boss.beginAttack()
    f.boss.elation4 = joy
    const first = f.deal('direct', 1e6, 1)
    assert.equal(first, joy ? 20000 : 40000)
    assert.equal(f.hp, joy ? 0 : 40000)
    if (!joy) {
      assert.equal(f.deal('direct', 1e6, 1), 0)
      f.boss.beginAttack()
      assert.equal(f.deal('follow', 1e6, 2), 20000)
    }
    assert.equal(f.hp, 0)
  }
  const { f, change } = setup(pom, 1, { pollution: 3 })
  f.deal('chain', 1e6, 0)
  assert.equal(f.hp, 0)
  change()
  f.deal('chain', 1e6, 10)
  assert.equal(f.hp, 144000)
  assert.equal(f.snapshot().enemies![0].maxHP, 144000)
})
test('火花大会连麦时双方各三位，涨粉与掉粉独立，非连麦场地不能召出第六人', () => {
  const { f, next, h, kill, change, extra } = setup(live)
  assert.equal(f.aliveCount, 3)
  f.select(1)
  f.deal('direct', 250, 0)
  f.select(0)
  assert.equal(f.hp, 99750)
  next()
  assert.equal(f.aliveCount, 6)
  const host = f.team.findIndex((_, i) => f.boss.actorState(i).includes('连麦对决'))
  assert.ok(host >= 0)
  f.boss.actor3(host)
  assert.deepEqual(f.selectable(), [3, 4, 5])
  f.boss.actor3((host + 1) % 4)
  assert.deepEqual(f.selectable(), [0, 1, 2])
  f.select(1)
  f.boss.struck((host + 1) % 4, h)
  assert.equal(f.boss.pen4(host), 5)
  f.select(2)
  f.boss.struck((host + 1) % 4, h)
  assert.ok(f.boss.status(0).includes('涨粉 1 · 掉粉 3'))
  f.boss.elation4 = true
  assert.deepEqual(f.selectable(), [3, 4, 5])
  f.boss.elation4 = false
  f.boss.actor3(host)
  for (let j = 3; j <= 5; j++) kill(j, host)
  assert.deepEqual(extra, [20])
  assert.equal(f.boss.timer, Infinity)
  assert.equal(f.aliveCount, 3)
  change()
  next()
  assert.deepEqual(
    f.foes.map((x) => x.target.enemyId),
    [live, '5012070', '5012080', '5012031', '5014011', '5012031'],
  )
  const other = setup(art)
  for (let k = 0; k < 4; k++) assert.ok(other.f.summonEnemy(spec('5023020')) >= 0)
  assert.equal(other.f.summonEnemy(spec('5012031')), -1)
  assert.ok(
    !configSchema.safeParse({
      ...defaultConfig(),
      encounter: { ...defaultEncounter(), waves: [Array(6).fill(spec('5012031'))] },
    }).success,
  )
})
test('连麦倒计时失败清场，二阶段不是提前复用一阶段技能', () => {
  for (const p of [1, 2]) {
    const { f, next, timer } = setup(live, p)
    next()
    assert.equal(timer(), '连麦倒计时')
    assert.equal(f.aliveCount, 3)
    assert.equal(f.boss.next()!.move.name, p === 1 ? '开始控评！' : '弹幕满载！')
  }
})
test('抗菌按剩余层数减伤，保姆累计 20 笑点行动，清空后只触发一次反伤', () => {
  const { f, timer, h, actual } = setup(pom, 2)
  near(f.boss.receive('direct', 100), 10)
  assert.equal(timer(), '维护会场秩序')
  h.punch!(19)
  f.boss.command(0, 'basic', [0], 0, h)
  near(f.boss.receive('direct', 100), 10)
  h.punch!(1)
  f.boss.command(0, 'basic', [0], 0, h)
  near(f.boss.receive('direct', 100), 55)
  h.punch!(40)
  f.boss.command(0, 'basic', [0], 0, h)
  near(f.boss.receive('direct', 100), 100)
  assert.deepEqual(actual, [10000])
})
test('画板孔雀逐次记颜色，欢愉额外两层，六层解锁并按命中颜色改变抗性', () => {
  const { f, h } = setup('5013030'),
    e = f.team[0].c.element
  assert.equal(f.boss.res4(e), 40)
  for (let k = 0; k < 2; k++) {
    f.boss.beginAttack()
    f.boss.elation4 = true
    f.deal('direct', 50, 0)
    f.boss.struck(0, h)
  }
  assert.ok(f.gauge.weak(e))
  assert.ok(!f.boss.locked())
  assert.equal(f.boss.res4(e), -20)
  assert.equal(h.punchTotal!(), 30)
})
test('摇滚时刻可被阿哈打断并挂两回合易伤', () => {
  const { f, h, next, b } = setup('5013010')
  next()
  assert.ok(b.charging)
  f.boss.aha4(h)
  assert.equal(b.charging, false)
  assert.equal(b.next()[0].name, '左扫弦！')
  assert.equal(f.boss.vulnerability(), 50)
  assert.equal(h.punchTotal!(), 10)
  for (let i = 0; i < 2; i++) {
    f.beginEnemyTurn()
    f.endEnemyTurn()
  }
  assert.equal(f.boss.vulnerability(), 0)
})
test('破晓战队开领域锁韧，七次受击后失意，两次自然行动到期', () => {
  const { f, b, next, h, act } = setup('5013050')
  next()
  next()
  assert.ok(f.boss.locked())
  for (let i = 0; i < 7; i++) f.boss.struck(0, h)
  const move = b.next()[0]
  assert.equal(move.name, '破晓退散')
  f.beginEnemyTurn()
  act(move)
  f.endEnemyTurn()
  assert.equal(f.boss.res4('火'), -40)
  assert.equal(f.boss.vulnerability(), 30)
  for (let i = 0; i < 2; i++) {
    f.beginEnemyTurn()
    f.endEnemyTurn()
  }
  assert.equal(f.boss.vulnerability(), 0)
})
test('天人被击败后两次分裂，每次生成的都是两个独立单位', () => {
  const { f, h, kill } = setup('5023010')
  kill(0)
  assert.equal(f.aliveCount, 2)
  assert.equal(f.foes[1].gauge.value, 120)
  kill(1)
  assert.equal(f.aliveCount, 3)
  assert.equal(f.foes[3].gauge.value, 80)
  assert.equal(h.punchTotal!(), 10)
  assert.equal(f.result().clearAV, null)
})
test('吞神子嗣的饱食按六次攻击逐步返还，最后一击另得三回合攻击', () => {
  const { f, h, next } = setup('5023020')
  next()
  assert.equal(f.boss.healCap4(0), 50)
  const amount = Math.min(1000, f.team[0].baseAtk)
  near(f.boss.atk4(0), -amount)
  for (let k = 0; k < 6; k++) f.boss.struck(1, h)
  assert.equal(f.boss.healCap4(0), 0)
  assert.equal(f.boss.atk4(1), amount * 0.5)
})
test('绘世召唤的子嗣参加异魔画，倒下返还战技点和首领生命反伤', () => {
  const { f, b, next, kill, actual, points } = setup(art, 2)
  next()
  assert.equal(f.aliveCount, 5)
  assert.equal((f.foes[1].brain as BossBrain).next().length, 1)
  kill(1)
  assert.deepEqual(points, [1])
  assert.deepEqual(actual, [5000])
  assert.equal(b.next()[0].name, '空想异魔画')
})
test('莲华主施加幸福，攻击和击杀分别减层，清空后暴伤只覆盖三个完整回合', () => {
  const { f, h, next, kill } = setup(lotus, 2)
  next()
  f.boss.heroTurn(0, h)
  assert.ok(f.boss.actorState(0).includes('幸福 ×4'))
  assert.equal(f.aliveCount, 3)
  kill(1)
  kill(2)
  f.boss.command(0, 'skill', [0], 1, h)
  f.boss.command(0, 'ult', [0], 0, h)
  f.boss.onHeroEnd(0, h)
  assert.equal(f.boss.cd4(0), 200)
  for (let j = 0; j < 3; j++) {
    f.boss.heroTurn(0, h)
    f.boss.onHeroEnd(0, h)
  }
  assert.equal(f.boss.cd4(0), 0)
})
test('亚婆离一阶段独立时点生成胚芽，屏障只触发一次并被失衡摧毁', () => {
  const { f, h, timer, kill } = setup(eye)
  assert.ok(f.foe.profileBoss?.idle)
  assert.equal(timer(), '破胞分生')
  f.deal('direct', 32000, 5)
  f.boss.struck(0, h)
  assert.ok(f.boss.locked())
  near(f.foe.shield.value, 30000)
  kill(1)
  kill(2)
  timer()
  timer()
  assert.equal(f.foe.shield.value, 0)
  assert.ok(f.gauge.broken)
  f.boss.struck(0, h)
  assert.equal(f.foe.shield.value, 0)
})
test('归寂跨阶段采用三种韧性，三面共享生命，击倒期才可直接选择另两面', () => {
  const { f, change, timer } = setup(mask)
  assert.equal(f.gauge.max, 400)
  change()
  assert.equal(f.gauge.max, 440)
  change()
  assert.equal(f.gauge.max, 680)
  assert.equal(f.aliveCount, 3)
  assert.deepEqual(f.selectable(), [0])
  for (let k = 0; k < 8 && f.boss.immune(1); k++) timer()
  assert.ok(!f.boss.immune(1))
  assert.equal(f.boss.vulnerability(2), 30)
  f.select(2)
  f.deal('direct', 5000, 300)
  assert.equal(f.foes[0].hp, 95000)
})
test('神颅双手共享，紧握双手单独受击，正确救出后回复共用双手、笑点和穿透', () => {
  const { f, h, b, next, kill } = setup(moon)
  f.select(1)
  f.deal('direct', 500, 0)
  f.select(0)
  assert.equal(f.hp, 99500)
  next()
  assert.ok(f.boss.away4(b.fourth!.watch))
  const right = f.foes.findIndex((x) => x.instance === b.fourth!.target)
  assert.ok(!f.foes[right].pool)
  kill(right)
  f.boss.command(0, 'basic', [right], 0, h)
  assert.equal(f.aliveCount, 3)
  assert.equal(h.punchTotal!(), 20)
  assert.equal(f.boss.pen4(0), 20)
})
test('神颅第二阶段只按剩余上限复起，第三阶段不扣笑点并有独立支援', () => {
  const { f, change, timer, h } = setup(moon, 2)
  let result = 0
  for (const left of [1.6e5, 8e4, 4e4, 0]) {
    f.boss.beginAttack()
    result += f.deal('direct', 1e6, 1)
    near(f.hp, left)
  }
  near(result, 2.4e5)
  change()
  assert.ok(f.boss.keepPunch4())
  for (let n = 0; n < 13; n++) f.boss.command(0, 'skill', [], 1, h)
  assert.equal(timer(), '超银河欢愉魔术秀')
  assert.equal(f.boss.crit4(0), 100)
})

test('魔仙棒的首次受击只给我方三点笑点，三种随机效果均留在敌侧', () => {
  const { f, h, advances } = setup('5012010')
  let energy = 0
  h.energy = (_, n) => {
    energy += n
  }
  f.summonEnemy(spec('5012020'))
  for (let j = 0; j < 2; j++) f.boss.struck(0, h)
  assert.deepEqual(advances, [])
  assert.equal(energy, 0)
  assert.equal(h.punchTotal!(), 3)
  assert.equal(h.afflictions.blocked(0), false)
  for (const [id, type] of [
    ['5012040', '冰'],
    ['5012050', '风'],
    ['5012060', '雷'],
  ]) {
    const p = bossCatalog[id]
    assert.equal(p.elemental[type], 80)
    assert.ok(p.weaknesses.every((k) => p.elemental[k] === -20))
  }
})
test('连麦失败按副场总余血缩放，助手居中且不会按单位个数均摊生命', () => {
  const { f, next, timer } = setup(live, 2)
  next()
  assert.equal(f.foes[4].target.enemyId, '5014011')
  f.foes[3].hp = 0
  f.foes[4].hp = 1e5
  f.foes[5].hp = 5e4
  timer()
  near(f.boss.receive('direct', 100), 62.5)
  near(f.boss.next()!.move.mult, 6)
})

test('帕姆王保姆普攻、累计笑点的强化普攻独立计时，二阶段蓄力攻击发八点', () => {
  const { f, h, actual, points, timer, next } = setup(pom, 2, {
    support4: { first: 10, interval: 40, basic: 101, damage: 202 },
  })
  assert.equal(timer(), '维护会场秩序')
  h.punch!(20)
  f.boss.command(0, 'basic', [0], 0, h)
  assert.equal(timer(), '合金保姆·普攻')
  assert.equal(h.av, 10)
  assert.equal(timer(), '合金保姆·普攻')
  assert.equal(h.av, 50)
  assert.deepEqual(actual, [202, 101, 101])
  assert.deepEqual(points, [])
  next()
  f.boss.sprite4 = true
  f.boss.command(0, 'basic', [0, 1], 0, h)
  near(h.punchTotal!(), 24)
  f.boss.sprite4 = false
  f.boss.command(0, 'basic', [0, 1], 0, h)
  near(h.punchTotal!(), 29)
  assert.deepEqual(actual.slice(-2), [2000, 2000])
  next()
  assert.equal(f.boss.locked(), true)
  next()
  assert.equal(f.boss.locked(), false)
  assert.equal(h.punchTotal!(), 40)
})

test('怨火扑灭不扣战技点，尝试失败不提前结束，低血忍耐反而回一点', () => {
  const { f, h, act, l, b, points } = setup(art)
  h.sp = () => 0
  let failed = 0,
    burn = 0
  h.heroHit = (_, n, label) => {
    if (label === '扑灭怨火') failed++
    if (label === '怨火灼身') burn += n
  }
  b.fourth!.random = () => 0.99
  const move = { name: '炼狱无惨绘', kind: 'single', mult: 4, element: '火' } as BossMove
  act(move, 0, [0])
  assert.ok(f.boss.noUlt4(0))
  f.boss.heroTurn(0, h)
  assert.equal(failed, 2)
  near(burn, f.target.rawDamage * 2)
  assert.deepEqual(points, [])
  assert.equal(f.boss.skip4(0), '')
  f.boss.onHeroEnd(0, h)
  l.hp[0] = l.max[0] * 0.2
  act(move, 0, [0])
  f.boss.heroTurn(0, h)
  assert.equal(f.boss.skip4(0), '忍受怨火')
  assert.deepEqual(points, [1])
})

test('忆灵的攻击与击杀不减少角色幸福，笑止只影响触发时在场的敌人', () => {
  const { f, h, kill, next } = setup(lotus, 2)
  next()
  for (let i = 0; i < 3; i++) {
    f.boss.heroTurn(i, h)
    f.boss.sprite4 = true
    f.boss.command(i, 'skill', [0], 1, h)
    for (const j of f.livingEnemies().filter((j) => j !== 0)) kill(j, i)
    assert.ok(f.boss.actorState(i).includes('幸福 ×4'))
    f.boss.onHeroEnd(i, h)
  }
  near(f.boss.vulnerability(), 20)
  f.boss.heroTurn(3, h)
  const child = f.livingEnemies().find((j) => j !== 0)!
  near(f.boss.vulnerability(child), 0)
  for (let i = 0; i < 2; i++) {
    f.beginEnemyTurn()
    f.endEnemyTurn()
  }
  near(f.boss.vulnerability(), 0)
})

test('亚婆离幻身有独立时点，优先攻击胚芽，离场期间本体没有受击损失', () => {
  const { f, timer, h, l, act, advances, actual } = setup(eye, 2, {
    support4: { first: 0, interval: 15, ttl: 20 },
  })
  assert.equal(timer(), '破胞分生')
  const mark = { name: '猎食标记', kind: 'single', mult: 5, element: '量子' } as BossMove
  for (let q = 0; q < 3; q++) act(mark, 1, [1])
  assert.ok(f.boss.away4(1))
  const hp = l.hp[1]
  assert.equal(timer(), '幻身攻击1')
  assert.equal(timer(), '幻身攻击1')
  assert.equal(h.av, 15)
  assert.deepEqual(actual, [50000, 50000, 5000])
  assert.equal(timer(), '幻身归还1')
  assert.deepEqual(advances, [[1, 100]])
  assert.equal(l.hp[1], hp)
  assert.ok(!f.boss.away4(1))
  assert.equal(timer(), '破胞分生')
})

test('亚婆离换阶段或致命群攻提前结束幻身，旧的计时不会重复归还', () => {
  const { f, timer, act, advances, change } = setup(eye)
  timer()
  const mark = { name: '猎食标记', kind: 'single', mult: 5, element: '量子' } as BossMove
  for (let q = 0; q < 3; q++) act(mark, 1, [1])
  assert.ok(f.boss.away4(1))
  change()
  assert.ok(!f.boss.away4(1))
  assert.equal(timer(), '破胞分生')
  for (let q = 0; q < 3; q++) act(mark, 1, [1])
  assert.ok(f.boss.away4(1))
  act({ ...mark, kind: 'all', name: '饥饿的鸣响', mult: 1000 }, 0, [0, 2, 3])
  assert.ok(!f.boss.away4(1))
  assert.deepEqual(advances, [
    [1, 100],
    [1, 100],
  ])
  assert.equal(timer(), '破胞分生')
})

test('归寂骰子 11 种候选不重复抽三张，有持续伤害时立即结算不提前扣回合', () => {
  const { h, b } = setup(mask)
  const faces = new Set<string>()
  for (let r = 0; r < 100; r++) {
    const choices = dice4(b.fourth!, r)
    assert.equal(new Set(choices).size, 3)
    for (const k of choices) faces.add(k)
  }
  assert.equal(faces.size, 11)
  const a = h.afflictions
  a.apply(0, { type: 'burn', value: 0.25, turns: 1, chance: 1000 }, '测试火', 502, 100)
  assert.equal(a.instantDots(0)[0].raw, 25)
  assert.equal(a.instantDots(0)[0].raw, 25)
  assert.equal(a.enter(0)[0].raw, 25)
  a.leave(0)
  assert.equal(a.instantDots(0).length, 0)
})

test('归寂一次爆梗各角色单独检查屏障、护盾和噬命，噬命可被净化', () => {
  const { f, l, h, act, b } = setup(mask)
  const hits: number[] = []
  h.heroHit = (i) => hits.push(i)
  h.barrier4 = (i) => i === 0
  l.shield[1] = 1
  b.fourth!.random = () => 0
  act({ name: '埋梗时刻', kind: 'prepare', mult: 0, element: '量子' })
  f.boss.heroTurn(0, h)
  assert.deepEqual(hits, [1, 2, 3])
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => h.afflictions.capped(i)),
    [100, 100, 85, 85],
  )
  h.afflictions.clean(2)
  assert.equal(h.afflictions.capped(2), 100)
  assert.ok(f.boss.noUlt4(0))
})

test('归寂第三阶段数值支援同时打到三面，共享条扣三笔，击倒结束再可复用', () => {
  const { f, timer, h, advances, actual } = setup(mask, 3, {
    support4: { first: 0, interval: 120, damage: 200 },
  })
  advances.length = 0
  assert.equal(timer(), '华丽登场')
  assert.equal(timer(), '三面合一')
  assert.equal(h.av, 0)
  assert.equal(f.hp, 99400)
  assert.deepEqual(actual, [200, 200, 200])
  assert.equal(advances.length, 4)
  assert.equal(timer(), '击倒解除')
  assert.equal(f.boss.immune(1), true)
  assert.equal(timer(), '华丽登场')
  assert.equal(timer(), '三面合一')
  assert.equal(h.av, 120)
  assert.equal(f.hp, 98800)
})

test('神颅紧握时先试探，观察到受击联动的手后阿哈优先解救', () => {
  const { f, h, b, next } = setup(moon)
  next()
  const slot = b.fourth!.watch
  const right = f.foes.findIndex((x) => x.instance === b.fourth!.target)
  f.select(right)
  f.boss.struck(0, h)
  assert.ok(f.boss.status(right).includes('发现被藏角色'))
  f.select(0)
  f.boss.aha4(h)
  assert.equal(f.boss.away4(slot), false)
  assert.equal(h.punchTotal!(), 20)
})

test('神颅贪食按欢愉三倍压制，截断本次溢出，纯欢愉合计 150% 有效伤害', () => {
  const { f } = setup(moon, 2)
  let total = 0
  for (const hp of [160000, 40000, 0]) {
    f.boss.beginAttack()
    f.boss.elation4 = true
    total += f.deal('direct', 1e6, 0)
    near(f.hp, hp)
    if (hp > 0) {
      near(f.boss.max4(0)!, hp)
      f.select(1)
      near(f.deal('direct', 1000, 0), 0)
      f.select(0)
    }
  }
  near(total, 150000)
})

test('神颅轮盘首枪必定成功，敌方炸膛只发一次笑点，我方可指定弃枪', () => {
  for (const shots of [0, 1, 4]) {
    const { h, b, next, actual } = setup(moon, 2, { support4: { shots } })
    b.fourth!.random = () => 0
    const energy: number[] = [],
      hits: number[] = []
    h.energy = (_, n) => energy.push(n)
    h.heroHit = (_, amount) => hits.push(amount)
    next()
    assert.equal(h.punchTotal!(), 20)
    assert.equal(actual.length, shots === 0 ? 1 : 2)
    near(actual[0], 2000)
    if (shots) near(actual[1], 3500)
    assert.deepEqual(energy, shots === 4 ? [-Infinity] : [])
    assert.equal(hits.length, energy.length)
  }
})

test('哲学的胎儿 8% 充能、66 笑点、倍率独立乘区及反超提前', () => {
  const { f, h, timer, actual, advances, next } = setup(moon, 3, {
    support4: { initial: 92, damage: 2000 },
  })
  assert.ok(f.boss.status(0).includes('超银河充能 92%'))
  f.boss.command(0, 'basic', [0], 0, h)
  assert.equal(timer(), '超银河欢愉魔术秀')
  assert.equal(h.av, 0)
  assert.equal(advances.length, 4)
  assert.deepEqual(actual, [2000])
  near(f.boss.receive('direct', 1000), 1198)
  near(f.boss.receive('chain', 1000), 1000)
  assert.equal(f.boss.crit4(0), 100)
  next()
  assert.ok(f.boss.status(0).some((t) => t.includes('疯狂 90')))
  assert.equal(f.boss.crit4(0), 0)
})

test('神颅单次跨过 65% 和 30% 时，先处理第一条再根据新状态处理第二条', () => {
  const { f, h, act, b } = setup(moon, 3)
  f.deal('direct', f.target.hp * 0.8, 1)
  f.boss.struck(0, h)
  f.boss.struck(0, h)
  const first = f.boss.next()!.move
  assert.equal(first.name, '为死而生的啼哭')
  assert.ok(!f.boss.next())
  act(first)
  assert.ok(b.fourth!.active)
  const second = f.boss.next()!.move
  assert.equal(second.name, '为死而生的啼哭')
  act(second)
  assert.ok(b.fourth!.charged)
  assert.ok(!f.boss.next())
  assert.equal(b.next()[0].name, '谵妄痴愚，寰宇笑剧')
})

test('自建数值参数限定到适配首领，定时与累计选项有边界', () => {
  const valid = (id: string, support4: EnemySpec['support4']) =>
    enemySchema.safeParse(spec(id, { support4 })).success
  assert.ok(valid(moon, { shots: 10, first: 0, initial: 92, damage: 1234, interval: 0 }))
  assert.ok(!valid(moon, { shots: 11 }))
  assert.ok(!valid(mask, { initial: 100 }))
  assert.ok(!valid(eye, { interval: 0 }))
  assert.ok(!valid(pom, { ttl: 20 }))
  assert.ok(!valid(lotus, { first: 100 }))
})

test('乐变化天人的每次弹射单独判断极乐，不能行动的同类不补段，角色普攻可解除', () => {
  const { f, b, h, act, points } = setup('5023010')
  const partner = f.summonEnemy(spec('5023011'))
  const hit = b.next()[1]
  f.foes[partner].gauge.value = 0
  const draws = [0.99, 0, 0]
  b.fourth!.random = () => draws.shift() ?? 1
  hit.hitCounts4 = [2, 0, 0, 0]
  act(hit, 0, [0])
  assert.equal(hit.hits, 2)
  assert.ok(f.boss.actorState(0).includes('极乐'))
  f.boss.command(0, 'skill', [0], 1, h)
  assert.ok(f.boss.actorState(0).includes('极乐'))
  f.boss.command(0, 'basic', [0], 0, h)
  assert.ok(!f.boss.actorState(0).includes('极乐'))
  assert.deepEqual(points, [1])
  f.foes[partner].gauge.value = 30
  act(hit)
  assert.equal(hit.hits, 3)
})

test('神颅按行动值触发支援与充能互斥，支援跨过血线也触发追加行动', () => {
  const { f, h, actual, timer } = setup(moon, 3, {
    support4: { first: 25, interval: 40, damage: 90000 },
  })
  for (let k = 0; k < 13; k++) f.boss.command(0, 'skill', [], 1, h)
  assert.equal(timer(), '超银河欢愉魔术秀')
  assert.equal(h.av, 25)
  assert.equal(f.boss.next()?.move.name, '为死而生的啼哭')
  assert.equal(timer(), '超银河欢愉魔术秀')
  assert.equal(h.av, 65)
  assert.deepEqual(actual, [90000, 90000])
})
