import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BossBrain, type BossMove } from '../src/engine/bossActions'
import { EncounterState } from '../src/engine/encounter'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { defaultConfig, resolve, template } from '../src/engine/model'
import { stageSetup } from '../src/engine/stageSetup'
import { Afflictions } from '../src/engine/afflictions'
import type { Hooks } from '../src/engine/bossField'
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, a + ' / ' + b)

// 单独进入正式王棋的首领波次，保留关卡等级、阶段血量、所选象限及召唤物表。
function fixture(period: number, choice: number, phase = 1) {
  const cfg = stageSetup(defaultConfig(), 'peak-' + period + '-normal', 'q' + choice)
  const waves = cfg.encounter!.waves!
  cfg.encounter!.waves = [waves.at(-1)!]
  cfg.team[0] = template('1506')
  cfg.team[1] = template('1001')
  const team = cfg.team.map(resolve)
  const f = new EncounterState(cfg, team, 7)
  assert.equal(f.peak?.choice, choice)
  const b = f.foe.brain as BossBrain
  const pulls: number[] = []
  const damage: number[] = []
  let punches = 0
  const spawn = (id: string, j = 0) =>
    f.summonEnemy(f.peak?.summon(waves.length, id) ?? enemyPreset(id, 100), j)
  const h: Hooks = {
    av: 0,
    afflictions: new Afflictions(team, f.life, 1, 1, { res: () => 0, delay: () => {} }),
    advance: (i) => pulls.push(i),
    spawn,
    bossSpawn: spawn,
    heroHit: () => {},
    heroBonus: () => {},
    heroBarrier: () => {},
    cleanse: () => {},
    point: () => {},
    note: () => {},
    punch: (n) => {
      punches += n
      f.boss.punch4(n)
    },
    collateral: (j, n, _, fixed) => {
      const old = f.index
      f.select(j)
      damage.push(f.deal('chain', n, h.av, fixed))
      f.select(old)
    },
  }
  f.life.hooks = {
    absent: (i) => f.boss.eclipsed3(i),
    rescue: (i) => f.boss.eclipse3(i),
    hpBonus: (i) => f.boss.rainbowHP3(i),
  }
  const act = (m: BossMove) => {
    f.boss.before(m, 0, h)
    for (const k of m.summon ?? []) spawn(k)
    f.boss.after(m, h)
  }
  const next = () =>
    b
      .next({
        allies: f.aliveCount,
        alliedIds: f.livingEnemies().map((j) => f.foes[j].target.enemyId ?? ''),
      })
      .forEach(act)
  const tick = () => {
    const dt = f.boss.timer
    assert.ok(Number.isFinite(dt))
    h.av += dt
    f.boss.step(dt)
    return f.boss.fire(h)
  }
  b.opening().forEach(act)
  for (let i = 1; i < phase; i++) {
    f.select(0)
    f.hp = 0
    f.advancePhase(0, 0).forEach(act)
  }
  return { f, h, tick, next, pulls, damage, points: () => punches }
}

test('仲裁 002 虹彩按速度与技能提前，治疗与上限单算，战技增攻和速度按层数结算', () => {
  for (const choice of [20, 21, 22]) {
    const { f, h, tick } = fixture(2, choice, 3)
    const base = f.target.rawDamage * 1.95
    const hp = f.life.hp[0]
    f.life.hp[0] = 1
    const atk = f.boss.atk4(0),
      spd = f.boss.heroSpeed3(0)
    near(f.boss.timer, 10000 / 120)
    f.boss.command(0, 'ult', [0], 0, h)
    near(f.boss.timer, (10000 / 120) * 0.97)
    assert.equal(tick(), '治愈的虹彩')
    near(f.life.max[0] - hp, base * (choice === 20 ? 1.6 : 1))
    near(f.life.hp[0], 1 + base)
    near(f.boss.atk4(0) - atk, choice === 21 ? 2000 : 0)
    near(f.boss.heroSpeed3(0) - spd, choice === 22 ? 30 : 0)
    assert.equal(tick(), '黑潮')
    assert.equal(tick(), '治愈的虹彩')
    near(f.boss.atk4(0) - atk, choice === 21 ? 4000 : 0)
    near(f.boss.heroSpeed3(0) - spd, choice === 22 ? 60 : 0)
  }
})

test('仲裁 003 列车在有效行动和击破后满能，只有意气激昂额外叠加攻击', () => {
  for (const choice of [32, 33]) {
    const { f, h, tick, damage } = fixture(3, choice)
    for (let i = 0; i < 10; i++) f.boss.command(0, 'ult', [0], 0, h)
    for (let i = 0; i < 3; i++) f.boss.peakBroken()
    for (let i = 0; i < 2; i++) f.boss.command(0, 'skill', [0], 1, h)
    assert.notEqual(f.boss.timer, 0)
    f.boss.command(0, 'basic', [0], 0, h)
    near(f.boss.timer, 0)
    near(f.boss.atk4(0), 0)
    assert.equal(tick(), '遥远地平的长音')
    assert.ok(damage.length >= 5)
    near(f.boss.atk4(0), choice === 33 ? f.team[0].baseAtk * 0.2 : 0)
    for (let i = 0; i < 4; i++) f.boss.peakBroken()
    assert.equal(tick(), '遥远地平的长音')
    near(f.boss.atk4(0), choice === 33 ? f.team[0].baseAtk * 0.4 : 0)
  }
})
test('仲裁 004 连麦选手和副场敌人分别识别，结束后恢复主场', () => {
  const { f, next, tick } = fixture(4, 44)
  assert.ok(!f.boss.peakSideHero(0))
  next()
  const host = f.team.findIndex((u, i) => f.boss.peakSideHero(i))
  assert.ok(host >= 0)
  assert.equal(f.team.filter((u, i) => f.boss.peakSideHero(i)).length, 1)
  assert.deepEqual(
    f.livingEnemies().filter((j) => f.boss.peakSideFoe(j)),
    [3, 4, 5],
  )
  assert.equal(tick(), '连麦倒计时')
  assert.ok(!f.boss.peakSideHero(host))
})
test('仲裁 005 后勤发力只加速己方保姆，不加速维护时钟，普攻产生笑点', () => {
  const base = fixture(5, 48, 2),
    fast = fixture(5, 50, 2)
  for (const x of [base, fast]) {
    assert.equal(x.tick(), '维护会场秩序')
    near(x.h.av, 0)
    assert.equal(x.tick(), '合金保姆·普攻')
    assert.equal(x.points(), 5)
    assert.ok(x.damage[0] > 0)
  }
  near(base.h.av / fast.h.av, 1.5)
})
test('仲裁 010 胞吞作用让一层稳态失衡与胚芽连带伤害清空屏障', () => {
  for (const choice of [82, 84]) {
    const { f, h, tick } = fixture(10, choice)
    assert.equal(tick(), '破胞分生')
    f.hp = f.target.hp * 0.65
    f.boss.struck(0, h)
    near(f.foe.shield.value / f.target.hp, 0.3)
    f.foes[1].hp = 0
    f.boss.defeated(1, h, 0)
    tick()
    tick()
    near(f.foe.shield.value / f.target.hp, choice === 84 ? 0 : 0.02)
  }
})
test('仲裁 011 破空斩仅三阶段充能，只有欢愉攻击受无上喜悦加成，按三面分摊且不能击杀', () => {
  const { f, tick, damage, pulls } = fixture(11, 95, 3)
  assert.equal(tick(), '华丽登场')
  const start = f.hp
  for (let i = 0; i < 50; i++) f.boss.peakAttack(1)
  for (let i = 0; i < 49; i++) f.boss.peakAttack(0)
  assert.ok(f.boss.timer > 0)
  f.boss.peakAttack(0)
  near(f.boss.timer, 0)
  pulls.length = 0
  assert.equal(tick(), '三面合一')
  near(f.hp / start, 0.92)
  assert.equal(damage.length, 3)
  assert.equal(pulls.length, 4)
  f.hp = 50
  for (let i = 0; i < 50; i++) f.boss.peakAttack(0)
  for (let i = 0; i < 10 && f.hp > 1; i++) tick()
  near(f.hp, 1)
})
