import test from 'node:test'
import assert from 'node:assert/strict'
import { acheronCut, boothillBreakWeights, segments2, type SegmentPlan } from '../src/engine/segments2'
import { weights, knownCounts, lossWeights } from '../src/engine/weights'
import { profiles } from '../src/engine/profiles'
import { toughnessLoss } from '../src/engine/break'
import { catalog, defaultConfig, defaultEncounter, template, resolve } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `实算 ${actual}，预期 ${expected}`)
}
function array(actual: number[], expected: number[]) {
  assert.equal(actual.length, expected.length)
  actual.forEach((x, j) => near(x, expected[j]))
}
function values(plan: SegmentPlan, mult: number, loss: number[], damage: number[]) {
  near(
    plan.toughness!,
    loss.reduce((n, v) => n + v, 0),
  )
  array(
    plan.lossSplit!.map((x) => x * plan.toughness!),
    loss,
  )
  array(
    plan.hits!.map((x) => x * mult),
    damage,
  )
}
const copies = (n: number, x: number) => Array<number>(n).fill(x)

test('20 个形态的普通攻击分段齐全，命中数、权重及回能与角色相符', () => {
  const actors = catalog.characters.filter((x) => x.release.startsWith('2.'))
  assert.equal(actors.length, 20)
  for (const { id } of actors) {
    assert.equal(toughnessLoss(id, 'basic'), 10, id)
    assert.ok(weights[id].basic?.length, id)
    for (const a of ['basic', 'skill', 'ult', 'follow'] as const) {
      for (const p of [weights[id][a], lossWeights[id]?.[a]]) {
        if (!p) continue
        assert.equal(p.length, knownCounts[id][a])
        near(
          p.reduce((n, v) => n + v, 0),
          1,
        )
        assert.ok(p.every((v) => v > 0 && v <= 1))
      }
    }
  }
  for (const id of ['1308', '1220'])
    assert.deepEqual(
      [profiles[id].basicEnergy, profiles[id].skillEnergy, profiles[id].ultEnergy],
      [0, 0, 0],
    )
  assert.equal(profiles['1310'].skillEnergy, 0)
  assert.equal(profiles['1309'].skillEnergy, 35)
  assert.equal(profiles['1306'].basicEnergy, 30)
  assert.equal(profiles['1222'].basicEnergy, 30)
  assert.equal(profiles['1315'].skillEnergy, 0)
})

test('按单段伤害分配记录每个动作，缺失的普通攻击削韧分配不会从伤害表复制', () => {
  assert.deepEqual(weights['1301'].basic, [0.5, 0.5])
  assert.deepEqual(weights['1309'].basic, [0.33, 0.33, 0.34])
  assert.deepEqual(weights['1315'].basic, [0.3, 0.7])
  assert.deepEqual(weights['1315'].ult, [0.2, 0.8])
  assert.deepEqual(weights['1310'].skill, [0.4, 0.6])
  assert.deepEqual(weights['1220'].basic, [0.2, 0.2, 0.6])
  assert.deepEqual(weights['1220'].skill, [0.34, 0.33, 0.33])
  assert.deepEqual(weights['1223'].skill, [0.15, 0.15, 0.7])
  assert.deepEqual(weights['1223'].follow, [0.08, 0.08, 0.08, 0.08, 0.08, 0.6])
  assert.deepEqual(weights['1224'].basic, [0.4, 0.6])
  assert.deepEqual(weights['1317'].basic, [0.5, 0.5])
  assert.deepEqual(weights['1317'].skill, [0.5, 0.5])
  assert.equal(knownCounts['1308'].skill, 4)
  assert.deepEqual(weights['1308'].skill, [0.1, 0.1, 0.1, 0.7])
  assert.equal(lossWeights['1220'].skill, undefined)
})

test('黄泉印记与雷心单独结算，三刀、叠印群伤、返渡的主副目标总削韧不同', () => {
  const cuts = ([0, 1, 2, 3] as const).map(acheronCut)
  assert.deepEqual(
    cuts.map((x) => x.hits.length),
    [2, 3, 1, 2],
  )
  assert.deepEqual(
    cuts.map((x) => x.toughness),
    [5, 5, 5, 10],
  )
  for (const cut of cuts) {
    near(
      cut.hits.reduce((n, v) => n + v, 0),
      1,
    )
    near(
      cut.lossSplit.reduce((n, v) => n + v, 0),
      1,
    )
  }
  assert.equal(cuts.reduce((n, p) => n + p.toughness, 0) + 3 * 5, toughnessLoss('1308', 'ult'))
  assert.equal(cuts[3].toughness + 3 * 5, 25)
  assert.equal(cuts.reduce((n, p) => n + p.hits.length, 0) + 3 + 6, 17)
  assert.equal(cuts[2].approximate, false)
  assert.deepEqual(
    cuts.map((p) => p.hits),
    [[0.5, 0.5], [0.3, 0.3, 0.4], [1], [0.1, 0.9]],
  )
})

test('飞霄未击破时每次用钺贯天冲，击破后下一次改成两小段，最后一击无削韧', () => {
  const plan = (initialToughness: number, efficiency = 100) =>
    segments2('1220', 'ult', { initialToughness, efficiency })
  values(plan(60), 700, [...copies(6, 5), 0], [...copies(6, 90), 160])
  values(plan(50), 700, [...copies(5, 5), 0.5, 4.5, 0], [...copies(5, 90), 9, 81, 160])
  values(plan(50, 150), 700, [5, 5, 5, 5, 0.5, 4.5, 0.5, 4.5, 0], [90, 90, 90, 90, 9, 81, 9, 81, 160])
  values(
    plan(0, 0),
    700,
    [...Array(6).fill([0.5, 4.5]).flat(), 0],
    [...Array(6).fill([9, 81]).flat(), 160],
  )
  assert.equal(plan(Infinity).hits!.length, 7)
  const first = segments2('1220', 'ult', { eidolon: 1, initialToughness: 10, efficiency: 100 })
  values(
    first,
    915,
    [5, ...Array(5).fill([0.5, 4.5]).flat(), 0],
    [90, 9.9, 89.1, 10.8, 97.2, 11.7, 105.3, 12.6, 113.4, 13.5, 121.5, 240],
  )
})

test('流萤强普、强化战技和波提欧强普分别使用自己的伤害、削韧与回能', () => {
  const a = segments2('1310', 'skill', { boosted: true })
  values(a, 100, [4.5, 4.5, 4.5, 4.5, 12], [15, 15, 15, 15, 40])
  array(
    a.lossSplit!.map((x) => x * 45),
    [6.75, 6.75, 6.75, 6.75, 18],
  )
  assert.equal(segments2('1310', 'skill', { boosted: true, secondary: true }).toughness, 15)
  assert.equal(segments2('1310', 'basic', { boosted: true }).energy, 0)
  assert.equal(segments2('1310', 'ult').energy, 5)
  assert.equal(segments2('1310', 'skill').hits, undefined)
  const b = segments2('1315', 'basic', { boosted: true })
  assert.equal(b.energy, 30)
  near(b.toughness!, 20)
  array(b.hits!, copies(6, 1 / 6))
  assert.deepEqual(boothillBreakWeights, [0.2, 0.2, 0.6])
  assert.equal(segments2('1301', 'basic', { boosted: true }).energy, 20)
  assert.deepEqual(segments2('1301', 'basic', { boosted: true }).hits, [0.25, 0.15, 0.6])
})

test('米沙与同谐主的弹射首段不同，命中数增加时每段削韧和能量没有混同', () => {
  for (let n = 3; n <= 15; n++) {
    const plan = segments2('1312', 'ult', { count: n })
    values(plan, 60 * n, [10, ...copies(n - 1, 5)], copies(n, 60))
    assert.equal(plan.energy, 5)
  }
  for (const eidolon of [0, 5, 6]) {
    const plan = segments2('8005', 'skill', { eidolon })
    const n = eidolon === 6 ? 7 : 5
    values(plan, n * 50, [20, ...copies(n - 1, 5)], copies(n, 50))
    assert.equal(plan.energy, n * 6)
  }
  for (let n = 3; n <= 8; n++)
    values(segments2('1224', 'basic', { boosted: true, count: n }), 80 * n, copies(n, 5), copies(n, 80))
})

test('追加攻击分拆普通与强化，命中和资源按各自机制单算', () => {
  assert.deepEqual(weights['1314'].follow, [0.15, 0.15, 0.15, 0.15, 0.4])
  assert.deepEqual(
    segments2('1314', 'follow', { label: '强化当品追击' }).hits,
    [0.1, 0.1, 0.1, 0.1, 0.6],
  )
  assert.equal(segments2('1223', 'follow').energy, 10)
  assert.equal(segments2('1221', 'follow', { label: '反击' }).energy, 5)
  assert.equal(segments2('1221', 'follow', { label: '勘破·斩' }).energy, 10)
  for (const e of [0, 1, 4, 6]) {
    const n = e >= 4 ? 10 : 7,
      blind = segments2('1304', 'follow', { eidolon: e })
    near(blind.toughness!, (10 * n) / 3)
    assert.equal(blind.energy, n)
    assert.equal(blind.hits!.length, n)
    const counter = segments2('1221', 'follow', { eidolon: e, label: '勘破·灭' })
    assert.equal(counter.hits!.length, e ? 17 : 14)
    assert.equal(counter.toughness, e ? 32.5 : 25)
    const main = segments2('1221', 'follow', { eidolon: e, label: '勘破·灭', group: true })
    assert.deepEqual(main.hits, [...copies(7, 0.12), 0.16])
    const rabbit = segments2('1222', 'follow', { eidolon: e })
    assert.equal(rabbit.toughness, e === 6 ? 40 : 20)
    assert.equal(rabbit.hits!.length, e === 6 ? 6 : 2)
    assert.equal(rabbit.energy, 0)
  }
})

test('乱破强化普攻三段，二魂只增加主目标前两段削韧，不提高相邻目标', () => {
  const r = (e: number, secondary = false) =>
    segments2('1317', 'basic', { eidolon: e, boosted: true, secondary })
  values(r(0), 300, [10, 10, 5], [100, 100, 100])
  values(r(2), 300, [15, 15, 5], [100, 100, 100])
  values(r(2, true), 200, [5, 5, 5], [50, 50, 100])
  assert.equal(r(0).energy, 20)
})

function battle(id: string, sp = 3, start = 0, eidolon = 0, many = false) {
  const cfg = defaultConfig()
  cfg.team = [id, '1105', '1110', '1211'].map((k, i) => ({
    ...template(k, i ? 1 : 110),
    atk: 2000,
    hp: 5000,
    cone: '',
    crit: 0,
    cd: 0,
    err: 100,
    bonus: 0,
    start: i ? 0 : start,
    eidolon: i ? 0 : eidolon,
  }))
  cfg.sp = sp
  cfg.cycles = 1
  cfg.strategy = 'auto'
  cfg.enemySpd = 1
  const foe = {
    ...defaultEncounter(),
    hp: 1e7,
    toughness: 300,
    weaknesses: defaultEncounter().weaknesses,
    rawDamage: 0,
  }
  foe.weaknesses = ['物理', '风', '火', '冰', '雷', '虚数', '量子']
  cfg.encounter = many
    ? {
        ...foe,
        enemies: [
          { ...foe, spd: 1 },
          { ...foe, spd: 1 },
        ],
      }
    : foe
  const team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  const trace = run(cfg, team, policy, 0, true),
    hidden = run(cfg, team, policy, 0, false)
  near(trace.total, hidden.total)
  return trace.events.filter((e) => e.slot === 0)
}

test('运行时选中具体动作后才取分段，单体和同场双敌均按整招计费', () => {
  const fire = battle('1310', 3, 100)
  near(fire.find((x) => x.action === '终结技')!.energy, 5)
  const enhanced = fire.find((x) => x.action === '强化战技')!
  array(
    enhanced.segments!.map((x) => x.before! - x.after!),
    [6.75, 6.75, 6.75, 6.75, 18],
  )
  array(
    enhanced.segments!.map((x) => x.mult / enhanced.segments!.reduce((n, t) => n + t.mult, 0)),
    [0.15, 0.15, 0.15, 0.15, 0.4],
  )
  for (const many of [false, true]) {
    const e = battle('8005', 3, 0, 6, many).find((x) => x.action === '战技')!
    assert.equal(e.hits, 7)
    near(e.energy, 42 * 1.25)
    array(
      e.segments!.map((x) => x.before! - x.after!),
      [20, 5, 5, 5, 5, 5, 5],
    )
  }
})
