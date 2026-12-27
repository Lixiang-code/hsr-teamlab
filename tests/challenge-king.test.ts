import test from 'node:test'
import assert from 'node:assert/strict'
import {
  KingRules,
  kingBossTuning,
  kingRouletteShot,
  kingRounds,
  kingStage,
  kingStages,
  kingSummon,
  scoreKing,
} from '../src/engine/challengeKing'

const [normal, plight] = kingStages
const near = (value: number, expected: number) => assert.ok(Math.abs(value - expected) < 1e-6)

test('4.8 王棋读取两个正式关卡的单波三阶段与衍生数值', () => {
  assert.equal(kingStage('king-48-normal'), normal)
  assert.equal(kingStage('king-48-plight'), plight)
  assert.equal(kingStage('pf-unknown'), undefined)
  assert.deepEqual(
    kingStages.map(({ gameStageId, eliteGroupId, waves, limit, level, hard, phaseSpeed }) => ({
      gameStageId,
      eliteGroupId,
      level,
      limit,
      hard,
      phaseSpeed: phaseSpeed.map((n) => Math.round(n * 10) / 10),
      phases: waves.map((wave) => wave.map(({ enemyId, phaseHP }) => [enemyId, phaseHP])),
    })),
    [
      {
        gameStageId: 30512021,
        eliteGroupId: 369,
        level: 100,
        limit: 900,
        hard: false,
        phaseSpeed: [211.2, 211.2, 264],
        phases: [[['5035012', [25851235, 25851235, 60750402]]]],
      },
      {
        gameStageId: 30512022,
        eliteGroupId: 169,
        level: 120,
        limit: 500,
        hard: true,
        phaseSpeed: [240, 240, 300],
        phases: [[['5035012', [133425726, 133425726, 313550456]]]],
      },
    ],
  )
  const [boss] = plight.waves[0]
  assert.deepEqual(boss.weaknesses, ['物理', '量子', '虚数'])
  assert.equal(boss.toughness, 320)
  assert.equal(boss.effectRes, 50)
  near(boss.rawDamage, 897.829308)
  assert.equal(kingSummon(plight, '5032023')!.hp, 9375871)
  assert.equal(kingSummon(normal, '5032032')!.hp, 3493411)
  assert.equal(kingSummon(normal, '5035012'), undefined)
  assert.equal(kingBossTuning.rebirthHpRatio, 1)
  assert.equal(kingBossTuning.madnessAdvance, 50)
  assert.equal(kingBossTuning.madnessHealthCap, 3)
})

test('王棋首轮300 AV，普通按6、4、2轮计星，绝境单独计目标', () => {
  assert.deepEqual([299, 300, 400, 500, 800].map(kingRounds), [0, 1, 2, 3, 6])
  assert.equal(scoreKing(normal, 299).diamond, true)
  assert.equal(scoreKing(normal, 499).stars, 3)
  assert.equal(scoreKing(normal, 500).stars, 2)
  assert.equal(scoreKing(normal, 800).stars, 1)
  assert.equal(scoreKing(normal, 900).cleared, false)
  assert.equal(scoreKing(normal, null).stars, 0)
  assert.deepEqual(scoreKing(plight, 499), {
    cleared: true,
    rounds: 2,
    stars: null,
    hardClear: true,
    diamond: true,
  })
  assert.equal(scoreKing(plight, 500).hardClear, false)
  const rules = new KingRules(normal)
  assert.deepEqual(
    [300, 400, 500, 800].map((av) => rules.lateDamageMultiplier(av)),
    [1, 1.5, 2, 3.5],
  )
  assert.equal(new KingRules(plight).lateDamageMultiplier(450), 1)
})

test('王棋轮盘每枪翻倍，笑点对炸膛率的扣减封顶 40 个百分点', () => {
  const shots = [1, 2, 3, 4].map((n) => kingRouletteShot(n, 0))
  assert.deepEqual(
    shots.map(({ enemyFraction }) => enemyFraction),
    [0.025, 0.05, 0.1, 0.2],
  )
  assert.deepEqual(
    shots.map(({ friendlyFraction }) => friendlyFraction),
    [0.25, 0.5, 1, 2],
  )
  shots.forEach(({ risk }, i) => near(risk, i * 0.33))
  near(kingRouletteShot(2, 40).risk, 0.13)
  near(kingRouletteShot(2, 80).risk, 0)
  near(kingRouletteShot(3, 80).risk, 0.26)
  near(kingRouletteShot(3, 800).risk, 0.26)
  near(kingRouletteShot(6, 80).risk, 1)
})

test('开场削血、速度排序与三个象限互斥', () => {
  const cleanup = new KingRules(normal)
  assert.deepEqual(cleanup.start([176, 128, 140, 200]), { hpLoss: 0.5, speedPercent: [0, 15, 0, -20] })
  const hard = new KingRules(plight)
  assert.deepEqual(hard.start([176, 128, 140, 200]), { hpLoss: 0.7, speedPercent: [-20, 15, 0, -20] })
  assert.equal(cleanup.penetration(3, 'basic'), 60)
  assert.equal(cleanup.penetration(0, 'skill'), 0)
  assert.equal(cleanup.countsBasicAsElation, true)
  assert.equal(cleanup.elation, 0)
  const chortle = new KingRules(plight, 'chortle')
  assert.equal(chortle.elation, 50)
  assert.equal(chortle.ahaPunchline, 10)
  assert.equal(chortle.countsBasicAsElation, false)
  const navigator = new KingRules(normal, 'navigator')
  assert.equal(navigator.penetration(0, 'skill'), 50)
  assert.equal(navigator.penetration(0, 'ult'), 50)
  assert.equal(navigator.penetration(0, 'follow'), 0)
  assert.equal(navigator.penetration(1, 'ult'), 0)
  assert.equal(navigator.ahaPunchline, 0)
})

test('绝境每次独立攻击每目标去一层，首领转段替换全部鳞甲', () => {
  const rules = new KingRules(plight)
  const boss = { instance: 1, phase: 1 }
  const summon = { instance: 2, phase: 1 }
  near(rules.armorMultiplier(boss), 0.4)
  near(new KingRules(normal).armorMultiplier(boss), 1)
  const before = rules.beforeAttack()
  rules.afterAttack([boss, boss, summon], before)
  assert.equal(rules.armorLayers(boss), 19)
  assert.equal(rules.armorLayers(summon), 19)
  near(rules.armorMultiplier(boss), 0.43)
  rules.phaseStart(2)
  rules.afterAttack([boss], before)
  assert.equal(rules.armorLayers(boss), 20)
  assert.equal(rules.armorLayers(summon), 20)
  const nextBoss = { instance: 3, phase: 2 }
  for (let i = 0; i < 22; i++) rules.afterAttack([nextBoss])
  near(rules.armorMultiplier(nextBoss), 1)
})
