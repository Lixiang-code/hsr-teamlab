import test from 'node:test'
import assert from 'node:assert/strict'
import { mocSeasons, mocFloor, mocEnemy, mocScaling } from '../src/engine/moc'
import { enemyCatalog } from '../src/engine/enemyCatalog'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  type EnemySpec,
} from '../src/engine/model'
import { candidates } from '../src/engine/strategy'

// 各期在档案库列出的每条血条先取整，再按上下半分别求和。仅含初始编队，不含召唤、复起与治疗。
const totals: Record<string, number[][]> = {
  '1007': [
    [309032, 316277],
    [340986, 344520],
    [426371, 444958],
    [479707, 557398],
    [505070, 851406],
    [607866, 622111],
    [718660, 726108],
    [807969, 843187],
    [944330, 1097269],
    [1018892, 1590332],
  ],
  '1008': [
    [309032, 316277],
    [340986, 344520],
    [426371, 444958],
    [479707, 557398],
    [505070, 764822],
    [607866, 622111],
    [718660, 726108],
    [807969, 843187],
    [944330, 1097269],
    [943419, 1428604],
  ],
  '1009': [
    [317080, 339615],
    [362187, 293282],
    [426371, 466824],
    [557397, 487106],
    [516615, 770594],
    [623696, 668017],
    [763342, 618121],
    [807969, 884623],
    [1097268, 958896],
    [964981, 1439386],
    [1341388, 1458031],
    [1784021, 1848896],
  ],
  '1010': [
    [314667, 320299],
    [333918, 336569],
    [431838, 382641],
    [480940, 549999],
    [542589, 836974],
    [618946, 630026],
    [703765, 709350],
    [818329, 725099],
    [946758, 1082703],
    [1013502, 1563378],
    [1370548, 1341388],
    [1459653, 1784021],
  ],
}
const sideHP = (waves: EnemySpec[][]) =>
  waves
    .flat()
    .reduce((total, v) => total + (v.phaseHP?.reduce((a, b) => a + b, 0) ?? v.hp * (v.phases ?? 1)), 0)
const ids = (waves: EnemySpec[][]) => waves.map((w) => w.map((v) => v.autoId ?? v.enemyId))

test('四期分别为 10、10、12、12 层，176 波与 458 个初始位置按半场逐一核对', () => {
  let waves = 0,
    count = 0
  const stages = new Set<string>()
  const modern = mocSeasons.filter((s) => s.number >= 16 && s.number <= 19)
  assert.deepEqual(modern.map((s) => s.id).sort(), Object.keys(totals))
  for (const season of modern) {
    assert.equal(season.floors.length, totals[season.id].length)
    const levels = [68, 70, 73, 75, 78, 80, 83, 85, 88, 90, 92, 95]
    for (const [i, floor] of season.floors.entries()) {
      assert.equal(floor.floor, i + 1)
      assert.equal(floor.level, levels[i])
      assert.equal(floor.turns, 30)
      assert.deepEqual(floor.stars, [10, 20])
      assert.equal(floor.difficulty, 3)
      assert.equal(floor.eliteGroup, [221, 222][i - 10] ?? 1)
      assert.deepEqual(
        [sideHP(floor.upper), sideHP(floor.lower)],
        totals[season.id][i],
        season.id + ' 第 ' + (i + 1) + ' 层',
      )
      for (const stage of floor.stages) stages.add(stage)
      for (const side of [floor.upper, floor.lower]) {
        assert.equal(side.length, 2)
        waves += side.length
        for (const target of side.flat()) {
          count++
          assert.ok(target.enemyId && Object.hasOwn(enemyCatalog, target.enemyId))
          assert.ok(target.toughness > 0 && target.spd > 0 && target.hp > 0 && target.rawDamage > 0)
        }
      }
    }
  }
  assert.deepEqual([stages.size, waves, count], [88, 176, 458])
})

test('藏于深空之秘的首层保留重复敌人原站位，十二层独立使用卡芙卡变体和真蛰虫双阶段', () => {
  const first = mocFloor('1009', 1)
  assert.deepEqual(ids(first.upper)[0], ['2022060', '2023030', '2022060', '2022110'])
  const f = mocFloor('1009', 12)
  assert.deepEqual(f.stages, ['30018121', '30018122'])
  assert.deepEqual(ids(f.upper), [
    ['8013010', '2023010'],
    ['2023010', '200401004'],
  ])
  assert.deepEqual(ids(f.lower), [['2023030', '1003010'], ['8024011']])
  const [trampler, shifter] = f.upper[0]
  assert.deepEqual([trampler.hp, trampler.spd, trampler.toughness], [356804, 132, 100])
  assert.deepEqual([shifter.hp, shifter.spd, shifter.toughness], [389241, 158.4, 120])
  const kafka = f.upper[1][1]
  assert.deepEqual(
    [kafka.enemyId, kafka.autoId, kafka.hp, kafka.spd, kafka.toughness],
    ['2004010', '200401004', 648735, 157.08, 150],
  )
  const swarm = f.lower[1][0]
  assert.deepEqual([swarm.hp, swarm.phases, swarm.spd, swarm.toughness], [583862, 2, 190.08, 160])
  assert.equal(swarm.rawDamage, 625.5117)
})

test('重燃之光十二层卡芙卡位于下半、玄鹿位于上半，两个版本不能复用同一套阵容', () => {
  const f = mocFloor('1010', 12)
  assert.deepEqual(f.stages, ['30020121', '30020122'])
  assert.deepEqual(ids(f.upper), [['2023030', '2023020'], ['2024010']])
  assert.deepEqual(ids(f.lower), [
    ['8003050', '2013020'],
    ['200401004', '2013020'],
  ])
  assert.equal(f.upper[1][0].phases, 2)
  assert.equal(f.upper[1][0].hp, 356804)
})

test('召唤变体和首发单位分开取值，不用第 1 组等级曲线或重复乘精英组系数', () => {
  const ice = mocEnemy('1022010', 90, true)
  assert.equal(ice.autoId, '102201002')
  assert.equal(ice.hp, 24259)
  assert.equal(ice.spd, 132)
  assert.equal(ice.rawDamage, Number((18 * 0.833333 * 33.894764).toFixed(6)))
  assert.equal(mocEnemy('1022010', 90).autoId, undefined)
  const small = mocEnemy('8022020', 95, true)
  assert.equal(small.autoId, '802202002')
  assert.deepEqual([small.hp, small.spd, small.toughness], [81092, 105.6, 40])
  assert.equal(mocEnemy('2022010', 95, true).hp, 38924)
  assert.equal(mocScaling(92).healthFactor, 0.975)
  assert.equal(mocScaling(90).hp, 289.8364)
  assert.throws(() => mocEnemy('unknown', 95), RangeError)
  assert.throws(() => mocScaling(1.5), RangeError)
})

test('每次选择独立复制，编辑一次不会污染基础档案或其他场次', () => {
  const a = mocFloor('1009', 12)
  a.upper[0][0].hp = 1
  a.lower[1][0].weaknesses.length = 0
  a.notes.length = 0
  const b = mocFloor('1009', 12)
  assert.equal(b.upper[0][0].hp, 356804)
  assert.deepEqual(b.lower[1][0].weaknesses, ['冰', '量子', '虚数'])
  assert.ok(b.notes.length > 0)
  assert.throws(() => mocFloor('1007', 11), RangeError)
  assert.throws(() => mocFloor('9999', 1), RangeError)
})

test('388 个半场配置均可通过校验，启动后实跑一轮', async () => {
  const { run } = await import('../src/engine/rotation')
  for (const season of mocSeasons.filter((s) => s.number <= 19))
    for (const f of season.floors)
      for (const side of ['upper', 'lower'] as const) {
        const scenario = configSchema.parse({
          ...defaultConfig(),
          enemyLevel: f.level,
          cycles: 1,
          samples: 1,
          strategy: 'auto',
          encounter: {
            ...defaultEncounter(),
            waves: f[side],
            waveRule: 'memory',
            moc: { season: season.id, floor: f.floor, side, effect: season.turbulence },
          },
        })
        const team = scenario.team.map(resolve)
        const v = run(scenario, team, candidates(team, false)[0], 0, true)
        assert.ok(Number.isFinite(v.total) && v.combat && v.combat.waves?.length)
      }
})

test('第 1 至 15 期普通难度曲线，各10层及前5层两组敌人，每个版本三期共用敌方阵容', () => {
  const hp: Record<string, number[]> = {
    '1.0': [437796, 515010, 534224, 663277, 764170, 1145251, 1287071, 1519740, 1748010, 1891808],
    '1.1': [461136, 535327, 557944, 639548, 695166, 1086060, 1271940, 1362162, 1753037, 1660829],
    '1.2': [471599, 521194, 571351, 616950, 711779, 1197555, 1368310, 1418191, 1775150, 1924803],
    '1.3': [453894, 485860, 565163, 670055, 757781, 1036507, 1154861, 1232600, 1547982, 1823613],
    '1.4': [498959, 495578, 643543, 637287, 867678, 1128730, 1137337, 1447955, 1835463, 2089784],
  }
  const early = mocSeasons.filter((s) => s.number <= 15)
  assert.equal(early.length, 15)
  let waves = 0,
    n = 0
  for (const s of early) {
    const first = s.number <= 9
    assert.equal(s.floors.length, 10)
    for (const f of s.floors) {
      const stage = f.floor
      assert.equal(f.difficulty, 1)
      assert.equal(f.eliteGroup, 1)
      assert.equal(f.turns, first ? 40 : 30)
      const t = stage < 6 ? 0 : stage <= 8 ? 1 : 2
      assert.deepEqual(
        f.stars,
        first
          ? [
              [20, 28],
              [16, 24],
              [10, 20],
            ][t]
          : [
              [10, 18],
              [8, 16],
              [6, 14],
            ][t],
      )
      assert.equal(sideHP(f.upper) + sideHP(f.lower), hp[s.version][stage - 1])
      assert.deepEqual(
        f.groupStarts,
        stage < 6
          ? [
              [0, 1],
              [0, 1],
            ]
          : [[0], [0]],
      )
      for (const groups of f.groups!) assert.equal(groups.length, stage < 6 ? 2 : 1)
      for (const half of [f.upper, f.lower]) {
        assert.equal(half.length, first && stage >= 6 ? 3 : 2)
        waves += half.length
        n += half.flat().length
      }
    }
  }
  assert.deepEqual([waves, n], [690, 2103])
  const special = mocFloor('1001', 10)
    .lower.flat()
    .find((r) => r.autoId === '200402002')!
  assert.deepEqual(
    [special.enemyId, special.hp, special.spd, special.toughness],
    ['2004020', 494949, 158.4, 160],
  )
  assert.equal(special.rawDamage, Number((18 * 1.052632 * 36.821384).toFixed(6)))
  assert.deepEqual(mocFloor('117', 1).groups, [
    ['30001161', '30001162'],
    ['30001163', '30001164'],
  ])
})

test('彦卿 1.3 变体召唤的两类飞剑使用各自的个体编号，其他期保留十点韧性', () => {
  for (const id of ['2002020', '2002021']) {
    const variant = mocEnemy(id, 90, true, '1001')
    assert.equal(variant.autoId, id + '02')
    assert.equal(variant.hp, 98990)
    assert.equal(variant.spd, 132)
    assert.equal(variant.toughness, 30)
    assert.equal(variant.rawDamage, Number((18 * 1.111111 * 36.821384).toFixed(6)))
    assert.equal(mocEnemy(id, 90, true, '1006').toughness, 10)
  }
})
