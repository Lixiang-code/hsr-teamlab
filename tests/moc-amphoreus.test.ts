import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mocSeasons,
  moc3Seasons,
  mocFloor,
  mocEnemy,
  mocDefaults,
  type MocSeasonId,
} from '../src/engine/moc'
import { hallExample, stageConfig } from '../src/engine/hall'
import { amphoreusExample } from '../src/engine/mocTeams'
import { configSchema, querySchema, resolve, type EnemySpec } from '../src/engine/model'
import { EncounterState } from '../src/engine/encounter'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

// 独立汇总各期关卡面板。按阶段逐条取整，主控的共享生命只统计一次。
const totals = [
  [
    [384358, 377600],
    [461127, 343460],
    [524763, 655956],
    [855333, 776904],
    [827738, 1558502],
    [756031, 742733],
    [920965, 685960],
    [994423, 1243030],
    [1753933, 1593103],
    [3924617, 3153711],
    [3732556, 5455273],
    [5726187, 9411548],
  ],
  [
    [558191, 507006],
    [421902, 414483],
    [688753, 548378],
    [1006274, 799102],
    [692666, 865836],
    [756031, 742733],
    [920965, 685960],
    [1305180, 1039172],
    [2063448, 1638620],
    [2067431, 4064783],
    [3684702, 7656525],
    [6564167, 6424504],
  ],
  [
    [465158, 422505],
    [351584, 345401],
    [573962, 500713],
    [838562, 665918],
    [577223, 721530],
    [693028, 680839],
    [844215, 628797],
    [1166789, 2142152],
    [1513115, 1032938],
    [2449382, 5045935],
    [3914398, 4163236],
    [5446862, 9385362],
  ],
  [
    [296962, 305815],
    [351584, 331268],
    [347656, 543897],
    [493271, 628920],
    [756164, 721530],
    [642530, 661684],
    [772410, 727773],
    [724687, 1133744],
    [1116689, 1423779],
    [1836160, 1752060],
    [3499272, 3983785],
    [8533415, 7323935],
  ],
  [
    [386291, 289719],
    [339217, 448758],
    [403413, 502900],
    [542599, 996409],
    [764821, 1385335],
    [835813, 626859],
    [745240, 985889],
    [840908, 1048286],
    [1434947, 2590720],
    [2277680, 3749411],
    [4091456, 5073944],
    [7485943, 7625605],
  ],
  [
    [296962, 370196],
    [424024, 318018],
    [419813, 555377],
    [443944, 601793],
    [756164, 937988],
    [642530, 800986],
    [931549, 698661],
    [875091, 1157672],
    [1005020, 1362362],
    [2277678, 3574205],
    [4414465, 8034866],
    [7039021, 14078042],
  ],
  [
    [320299, 314667],
    [325968, 348937],
    [524765, 393573],
    [631388, 595009],
    [721529, 750391],
    [693028, 680839],
    [716128, 766587],
    [1093864, 820398],
    [1429362, 1347007],
    [2593049, 5326265],
    [4252959, 6029514],
    [10502666, 9385361],
  ],
  [
    [296962, 370196],
    [424024, 318018],
    [419813, 555377],
    [443944, 601793],
    [756164, 937988],
    [642530, 661684],
    [772410, 727773],
    [724687, 1133744],
    [1116689, 1423779],
    [1836160, 2873380],
    [4306795, 8613590],
    [14804291, 12430017],
  ],
  [
    [296962, 305815],
    [351584, 331268],
    [491967, 535697],
    [473541, 626455],
    [519501, 704212],
    [642530, 661684],
    [772410, 727773],
    [875091, 1157672],
    [1284192, 1669452],
    [3293875, 2768255],
    [7596708, 5024594],
    [10614398, 15502607],
  ],
]
test('3.0 至 3.8 九期二百一十六个半场逐一核对阶段生命、等级、轮次、波数与重复站位', () => {
  assert.equal(mocSeasons[0].id, '1009')
  assert.equal(moc3Seasons.length, 9)
  const stages = new Set<string>()
  const single: string[] = []
  let waves = 0,
    slots = 0
  for (const [i, m] of moc3Seasons.entries()) {
    assert.equal(m.id, String(1021 + i))
    assert.equal(m.turbulenceId, String(3030134 + i))
    assert.equal(m.version, '3.' + i)
    assert.equal(m.floors.length, 12)
    for (const [j, f] of m.floors.entries()) {
      assert.deepEqual([f.turns, ...f.stars, f.difficulty], [30, 10, 20, 3])
      assert.equal(f.level, [68, 70, 73, 75, 78, 80, 82, 85, 88, 90, 92, 95][j])
      for (const [n, rows] of [f.upper, f.lower].entries()) {
        stages.add(f.stages[n])
        if (rows.length === 1) single.push(f.stages[n])
        const hp = rows.flat().reduce((s, t) => s + t.hp * (t.phases ?? 1), 0)
        assert.equal(hp, totals[i][j][n], f.stages[n])
        waves += rows.length
        slots += rows.flat().length
      }
    }
  }
  assert.deepEqual(single, ['30113121', '30114111'])
  assert.deepEqual([stages.size, waves, slots], [216, 430, 946])
  assert.equal(moc3Seasons.at(-1)!.end, '2026-03-02')
})
test('三期十二层上、下半精英倍率分开，召唤物继承对应半场曲线', () => {
  for (const [k, a, b] of [
    ['1021', 266, 272],
    ['1024', 286, 287],
    ['1025', 288, 289],
  ] as const) {
    const f = mocFloor(k, 12)
    assert.deepEqual([f.eliteGroup, f.lowerEliteGroup], [a, b])
  }
  const up = mocEnemy('4012010', 95, true, '1021', 'upper'),
    down = mocEnemy('4012010', 95, true, '1021', 'lower')
  assert.ok(Math.abs(down.hp - 0.9 * up.hp) < 1)
  const final = mocFloor('1021', 12)
  assert.equal(final.lower[1][0].hp, 3770904)
  assert.equal(mocFloor('1023', 12).upper[0][0].hp, 2723431)
  assert.deepEqual(
    mocFloor('1026', 12).upper[1].map((x) => [x.enemyId, x.autoId, x.toughness]),
    [
      ['4053010', undefined, 180],
      ['1004020', '100402016', 140],
    ],
  )
  assert.equal(mocFloor('1026', 12).lower[1][0].hp, 11731702)
  assert.equal(mocFloor('1026', 12).lower[1][0].phases ?? 1, 1)
  assert.equal(mocFloor('1027', 12).lower[1][0].toughness, 480)
  const row = mocFloor('1029', 12)
  assert.deepEqual(
    row.upper[1].map((x) => x.autoId),
    ['100401014', '100403002'],
  )
  assert.equal(row.lower[1][0].enemyId, '3024030')
})
test('三代示例双队配置可导入，每个新增半场都能推演第一轮', () => {
  const teams = amphoreusExample(),
    template = hallExample()
  assert.ok(
    querySchema.safeParse({
      config: teams.upper,
      hall: { season: '1029', floor: 12, lower: teams.lower },
    }).success,
  )
  for (const m of moc3Seasons)
    for (const { floor } of m.floors)
      for (const side of ['upper', 'lower'] as const) {
        const cfg = configSchema.parse({
          ...stageConfig(template[side], side, { season: m.id, floor }),
          cycles: 1,
          samples: 1,
        })
        const team = cfg.team.map(resolve)
        const out = run(cfg, team, candidates(team, false)[0], 1, true)
        assert.ok(out.combat && Number.isFinite(out.total), m.id + floor + side)
      }
})
function setup(id: MocSeasonId, fixed?: number, enabled = true) {
  const cfg = stageConfig(hallExample().upper, 'upper', { season: id, floor: 12, fixed, enabled })
  const simple = (rank: 'elite' | 'normal', weaknesses: EnemySpec['weaknesses']): EnemySpec => ({
    hp: 1000000,
    toughness: 100,
    rawDamage: 0,
    spd: 10,
    rank,
    weaknesses,
  })
  const boss = {
    ...mocEnemy('2004010', 95, false, id),
    hp: 1000000,
    weaknesses: ['雷', '火', '冰'] as EnemySpec['weaknesses'],
  }
  cfg.encounter!.waves = [[simple('normal', ['火']), simple('elite', ['雷', '火', '冰', '物理']), boss]]
  const f = new EncounterState(cfg, cfg.team.map(resolve), 0)
  const w = f.weather,
    m = w.legacy
  const damage: number[][] = [],
    energy: number[][] = [],
    points: number[] = [],
    memo: number[] = [],
    summons = [1, 0, 0, 0]
  const h = {
    focus: (j: number) => f.select(j),
    energy: (i: number, n: number) => energy.push([i, n]),
    strike: (n: number, k: number, total: number) => damage.push([f.index, n, k, total]),
    note: () => {},
    advance: () => {},
    debuffs: () => 0,
    randomDamage: (i: number, n: number) => n * 10,
    dots: () => {},
    sp: (n: number) => points.push(n),
    summon: () => {},
    summonCount: (i: number) => summons[i],
    repeatMemos: () => memo.push(1),
  }
  return { f, m, w, h, damage, energy, points, memo, summons }
}
const target = (index: number, count = 5) => ({ index, count, gauge: 1, delay: 0, damage: 100 })
test('创世纷争首轮与跨轮为存活队员回能，场上忆灵获再动，同轮换波不重触', () => {
  const { f, w, h, memo, energy } = setup('1021')
  f.life.hp[1] = 0
  w.begin(0, true, h)
  w.begin(0, true, h)
  assert.deepEqual(memo, [1])
  assert.deepEqual(
    energy,
    [0, 2, 3].map((i) => [i, f.team[i].cap * 0.2]),
  )
  w.begin(1, false, h)
  assert.equal(energy.length, 6)
  assert.equal(memo.length, 2)
})
test('出故乡记按出手去重受击和主动耗血的恢复与段数，遵守治疗上限，禁用时完全跳过', () => {
  const { f, w, h, damage } = setup('1022')
  w.begin(0, true, h)
  f.life.hp[0] = f.life.max[0] * 0.5
  f.life.hp[1] = f.life.max[1] * 0.5
  const healed = f.life.healed
  w.actionStart()
  assert.equal(w.hurt(0, 'hit'), f.life.max[0] * 0.05)
  assert.equal(w.hurt(0, 'hit'), 0)
  assert.equal(w.hurt(1, 'hit'), f.life.max[1] * 0.05)
  assert.equal(w.stacks, 2)
  w.actionStart()
  assert.equal(w.hurt(0, 'cost'), f.life.max[0] * 0.1)
  assert.equal(w.hurt(0, 'cost'), 0)
  assert.equal(w.hurt(1, 'cost'), f.life.max[1] * 0.1)
  assert.equal(w.stacks, 4)
  assert.ok(f.life.healed > healed)
  f.life.hooks.healCap = () => 60
  w.actionStart()
  assert.equal(w.hurt(0, 'cost'), 0)
  for (let k = 0; k < 12; k++) {
    w.actionStart()
    w.hurt(1, 'cost')
  }
  assert.equal(w.stacks, 20)
  w.begin(0, true, h)
  assert.equal(damage.length, 0)
  w.begin(1, false, h)
  assert.equal(damage.length, 20)
  for (const [j, d] of damage) assert.ok(Math.abs(d - (j === 2 ? 6000 : 10000)) < 1e-6)
  assert.equal(w.stacks, 0)
  const off = setup('1022', 0, false)
  off.f.life.hp[0] = 100
  assert.equal(off.w.hurt(0, 'hit'), 0)
  assert.equal(off.w.stacks, 0)
})
test('彼岸之息按实际弱点总数计段。临时弱点独立，弹射只添一个，纯辅助无目标不添加', () => {
  const { f, w, h, damage } = setup('1023', 3000)
  const elems = ['雷', '物理', '风', '火', '量子', '冰', '虚数']
  const weak = (i: number) => elems.filter((el) => f.foes[i].gauge.weak(el))
  w.begin(0, true, h)
  assert.deepEqual(
    damage.map((row) => row[0]),
    [0, 1, 1, 2],
  )
  damage.length = 0
  f.foes[1].gauge.implant('风')
  w.register('skill', [target(1), target(1)], false, 0, true)
  assert.equal(weak(1).length, 6)
  assert.equal(f.foes[1].gauge.natural('风'), false)
  w.register('skill', [target(1, 0)], false, 1)
  assert.equal(weak(1).length, 6)
  w.begin(1, false, h)
  assert.equal(damage.filter((r) => r[0] === 1).length, 4)
  assert.ok(damage.every((r) => r[1] === 3000))
})
test('赤月吞狼的主人和忆灵分别计一回合，终结技后持有印记，刷新当次不减', () => {
  const { m, w, h, damage } = setup('1024')
  w.begin(0, true, h)
  m.allyEnter(0)
  w.register('ult', [target(0)], false, 0)
  assert.equal(w.stacks, 0)
  assert.equal(m.bonus(0), 40)
  assert.equal(w.summonBonus(0, true), 40)
  assert.equal(m.bonus(1), 0)
  w.register('skill', [target(0), target(1)], false, 0)
  w.register('follow', [target(0)], true, 1)
  assert.equal(w.stacks, 2)
  w.memoEnter(0)
  w.register('skill', [target(2)], false, 0, true)
  w.memoLeave(0)
  assert.equal(w.summonBonus(0, true), 0)
  m.allyLeave(0)
  assert.equal(m.bonus(0), 40)
  m.allyEnter(0)
  m.allyLeave(0)
  assert.equal(m.bonus(0), 0)
  w.begin(1, false, h)
  assert.equal(damage.length, 4)
  assert.ok(damage.every((r) => r[1] === 10000))
})
test('博徒困境限定精英或首领获得特殊灼烧。战技附伤独立于灼烧校准数值，最多三人', () => {
  for (const value of [0, 12345]) {
    const { f, m, w, h, damage } = setup('1025', value)
    w.begin(0, true, h)
    const j = f.foes.findIndex((_, i) => m.status(i).some((x) => x.includes('灼烧')))
    assert.ok(j > 0)
    f.select(j)
    m.enter()
    m.leave()
    if (value) assert.equal(damage[0][1], value)
    else assert.equal(damage.length, 0)
    damage.length = 0
    m.environmentDots(0.5, '物理')
    m.after(1, 'basic', [target(j)], 2000, h)
    assert.equal(damage.length, 0)
    m.after(1, 'skill', [target(j), target(j)], 2000, h)
    assert.deepEqual(
      damage.map((r) => r[0]),
      j === 1 ? [0, 1, 2] : [1, 2],
    )
    assert.ok(damage.every((r) => r[1] === 2200))
    assert.equal(f.index, j)
  }
})
test('创世之柱对战技或忆灵攻击计一次，默认 1.5% 可覆盖。范畴错误实时查询在场召唤物', () => {
  for (const pct of [undefined, 0, 2]) {
    const { w, h, f, damage } = setup('1026')
    f.cfg.encounter!.moc!.pct = pct
    w.begin(0, true, h)
    w.register('skill', [target(0), target(2)], false, 2)
    w.register('skill', [target(0)], false, 2, true)
    w.register('basic', [target(0)], false, 2, true)
    w.register('basic', [target(1)], false, 2)
    w.register('skill', [], false, 2)
    assert.equal(w.stacks, 3)
    w.begin(1, false, h)
    assert.equal(damage.length, pct === 0 ? 0 : 3)
    assert.ok(damage.every((row) => row[1] === (pct ?? 1.5) * 1e4))
    assert.equal(w.stacks, 0)
  }
  const { w, m, h, summons, damage } = setup('1027')
  assert.equal(mocDefaults('1027', 12).fixed, 80000)
  w.begin(0, true, h)
  assert.equal(m.bonus(0), 40)
  assert.equal(m.bonus(1), 0)
  assert.equal(damage.length, 6)
  summons[1] = 2
  assert.equal(m.bonus(1), 40)
  damage.length = 0
  w.begin(1, false, h)
  assert.equal(damage.length, 9)
  assert.ok(damage.every((d) => d[1] === 80000))
})
test('猴子把戏按精英的属性弱点和击破分别记账，堤溃蚁穴波初加点，施技和实耗不重复', () => {
  const { w, h } = setup('1028')
  w.begin(0, true, h)
  assert.equal(w.register('skill', [target(0)], false, 0, false, '火'), 0)
  assert.equal(w.register('skill', [target(1), target(2)], false, 0, false, '风'), 0)
  assert.equal(w.register('skill', [target(1), target(2)], false, 0, false, '雷'), 1)
  w.onBreak(0)
  w.onBreak(2)
  assert.equal(w.stacks, 2)
  const second = setup('1029')
  const m = second.w
  m.begin(0, true, second.h)
  m.actionStart()
  m.consume(3)
  m.register('skill', [target(0)], false, 0)
  assert.equal(m.stacks, 1)
  m.actionStart()
  m.register('skill', [], false, 0)
  m.actionStart()
  m.consume(2)
  m.register('basic', [target(0)], false, 0)
  assert.equal(m.stacks, 3)
  m.begin(0, true, second.h)
  assert.equal(m.stacks, 3)
  m.begin(1, false, second.h)
  assert.deepEqual(second.points, [4, 4])
  assert.equal(second.damage.length, 3)
})
test('猴子把戏可分别校准精英和首领，萨姆锁韧时不因弱点属性命中叠段', () => {
  const { upper, lower } = hallExample()
  const hall = { season: '1028' as const, floor: 12, pct: 1.25, elitePct: 1.5, lower }
  const q = querySchema.parse({ config: upper, hall })
  const cfg = stageConfig(q.config, 'upper', q.hall!)
  assert.equal(cfg.encounter!.moc!.elitePct, 1.5)
  assert.equal(cfg.encounter!.moc!.pct, 1.25)
  assert.ok(!querySchema.safeParse({ config: upper, hall: { ...hall, elitePct: -1 } }).success)
  cfg.encounter!.waves = [cfg.encounter!.waves![1]]
  const sam = new EncounterState(cfg, cfg.team.map(resolve), 0)
  assert.equal(sam.target.enemyId, '3024020')
  assert.equal(sam.boss.locked(0), true)
  assert.equal(sam.weather.register('skill', [target(0)], false, 1, false, sam.target.weaknesses[0]), 0)
  for (const [j, n] of [
    [1, 15000],
    [2, 12500],
  ]) {
    const { f, w, h, damage } = setup('1028')
    Object.assign(f.cfg.encounter!.moc!, { pct: hall.pct, elitePct: hall.elitePct })
    f.foes.forEach((x, k) => {
      if (k !== j) x.hp = 0
    })
    w.begin(0, true, h)
    w.register('skill', [target(j)], false, 0, false, '雷')
    w.begin(1, false, h)
    assert.deepEqual(damage, [[j, n, 1, 1]])
  }
})
