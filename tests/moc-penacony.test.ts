import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mocSeasons,
  moc2Seasons,
  mocEnemy,
  mocFloor,
  mocDefaults,
  mocDamageHP,
  mocScaling,
  type MocSeasonId,
} from '../src/engine/moc'
import { stageConfig, hallExample } from '../src/engine/hall'
import { configSchema, resolve, type EnemySpec } from '../src/engine/model'
import { EncounterState } from '../src/engine/encounter'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

// 逐期逐层直接汇总公开关卡面板的各阶段生命。共享生命只计一次，不含召唤物。
const hpTotals = [
  [
    [313861, 283279],
    [450525, 462892],
    [448238, 483222],
    [461208, 490189],
    [725139, 880267],
    [617362, 557210],
    [899793, 924493],
    [849404, 915697],
    [907916, 964965],
    [1354478, 1644242],
    [2012082, 2500523],
    [1678602, 2173263],
  ],
  [
    [432564, 313861],
    [289748, 371020],
    [443864, 407787],
    [644336, 641253],
    [580109, 750390],
    [850851, 617362],
    [578691, 741006],
    [841117, 772751],
    [1268413, 1262344],
    [1083583, 1415126],
    [1516352, 1858989],
    [1556964, 2781451],
  ],
  [
    [296157, 312251],
    [420489, 450525],
    [415439, 642291],
    [655434, 473539],
    [613301, 1078685],
    [582538, 614198],
    [839807, 899793],
    [787253, 1217132],
    [1098484, 932192],
    [1469035, 2311374],
    [1570933, 2105543],
    [2513936, 3142419],
  ],
  [
    [317081, 321909],
    [369253, 448317],
    [435119, 651582],
    [532733, 672699],
    [764822, 836974],
    [623694, 633191],
    [737478, 895382],
    [824543, 1234741],
    [1048716, 1324246],
    [1428603, 1698152],
    [2105543, 1447561],
    [2702481, 2618682],
  ],
  [
    [302595, 307424],
    [316250, 372786],
    [554830, 491967],
    [488338, 530266],
    [634945, 1237421],
    [595201, 604697],
    [631620, 744535],
    [1051396, 932271],
    [961323, 1043862],
    [1186011, 2311374],
    [2368736, 2056197],
    [2283491, 3829563],
  ],
  [
    [323520, 325933],
    [319784, 360420],
    [513831, 705152],
    [485872, 537667],
    [797292, 606084],
    [636360, 641105],
    [638676, 719835],
    [973704, 1336256],
    [956468, 1058428],
    [1489251, 1132102],
    [2006847, 2164764],
    [3888222, 2220643],
  ],
  [
    [354099, 318690],
    [463776, 353354],
    [505633, 563030],
    [461208, 473541],
    [634945, 1338436],
    [706008, 626859],
    [926258, 705720],
    [958168, 1066935],
    [907916, 932192],
    [1245310, 2625058],
    [2373225, 1994883],
    [2859602, 3277194],
  ],
  [
    [326737, 320301],
    [397522, 379856],
    [535150, 757082],
    [527184, 562330],
    [577223, 930773],
    [642691, 630028],
    [793935, 758649],
    [1014104, 1434663],
    [1037793, 1106979],
    [1132100, 1825512],
    [2243123, 2433789],
    [5119527, 4032773],
  ],
  [
    [300985, 309033],
    [437274, 424025],
    [444957, 754349],
    [480939, 563563],
    [643603, 1111155],
    [592034, 607865],
    [873328, 846864],
    [843190, 1408766],
    [946758, 1109406],
    [1382511, 2386846],
    [3010570, 3140370],
    [3770905, 6913325],
  ],
  [
    [386291, 289719],
    [339217, 448758],
    [393573, 655956],
    [455042, 567262],
    [793681, 937988],
    [759829, 569871],
    [677491, 896264],
    [745817, 1243029],
    [895778, 1116688],
    [1704890, 2014870],
    [3274959, 4396519],
    [5865851, 4958040],
  ],
]
test('2.0 到 2.7 共十期，每层两个半场，按关卡面板总血量逐一对照', () => {
  assert.equal(mocSeasons[0].id, '1009')
  assert.equal(mocSeasons.filter((s) => s.number <= 29).length, 29)
  assert.equal(moc2Seasons.length, 10)
  let count = 0,
    waves = 0
  const stages = new Set<string>()
  const sum = (rows: EnemySpec[][]) => rows.flat().reduce((sum, v) => sum + v.hp * (v.phases ?? 1), 0)
  for (const [i, m] of moc2Seasons.entries()) {
    assert.equal(m.id, String(1011 + i))
    assert.equal(m.number, 20 + i)
    assert.equal(m.floors.length, 12)
    for (const [j, f] of m.floors.entries()) {
      assert.deepEqual([f.turns, ...f.stars], [30, 10, 20])
      assert.equal(f.level, [68, 70, 73, 75, 78, 80, 82, 85, 88, 90, 92, 95][j])
      assert.equal(f.difficulty, 3)
      assert.deepEqual([sum(f.upper), sum(f.lower)], hpTotals[i][j], m.id + ' 第 ' + f.floor + ' 层')
      for (const stage of f.stages) stages.add(stage)
      for (const rows of [f.upper, f.lower]) {
        assert.equal(rows.length, 2)
        waves += rows.length
        count += rows.flat().length
      }
    }
  }
  assert.deepEqual([stages.size, waves, count], [240, 480, 1198])
})
test('混沌难度按期数和层数分开，场景变体、飞剑与共享主控保留各自面板', () => {
  assert.deepEqual(
    moc2Seasons.map((m) => m.floors.slice(9).map((f) => f.eliteGroup)),
    [
      [1, 221, 222],
      [1, 221, 222],
      [1, 223, 224],
      [1, 223, 224],
      [1, 223, 224],
      [1, 223, 224],
      [225, 226, 227],
      [225, 228, 229],
      [250, 251, 252],
      [250, 253, 254],
    ],
  )
  assert.equal(mocScaling(95, '1019').healthFactor, 1.8)
  assert.equal(mocScaling(95, '1020').healthFactor, 2)
  const kafka = mocEnemy('200401007', 95, false, '1020')
  assert.deepEqual(
    [kafka.autoId, kafka.enemyId, kafka.spd],
    ['200401007', '2004010', 132 * mocScaling(95, '1020').speed],
  )
  assert.equal(mocEnemy('2002021', 95, true, '1019').autoId, '200202102')
  assert.equal(mocEnemy('2002021', 95, true, '1011').autoId, undefined)
  assert.equal(mocEnemy('2032010', 95, true, '1018').autoId, '203201003')
  for (const [id, side, hp, boss] of [
    ['1015', 'lower', 1382665, '3004010'],
    ['1016', 'upper', 1382665, '3004010'],
    ['1018', 'upper', 1728331, '3004010'],
    ['1019', 'lower', 2513936, '3004020'],
  ] as const) {
    const wave = mocFloor(id, 12)[side][1]
    assert.deepEqual(
      wave.map((v) => [v.enemyId, v.hp, v.phases]),
      [[boss, hp, 2]],
    )
  }
  const c = stageConfig(hallExample().upper, 'upper', { season: '1016', floor: 12 })
  c.encounter!.waves = [mocFloor('1016', 12).upper[1]]
  const f = new EncounterState(c, c.team.map(resolve), 1)
  const actorHP = f.foes.map((_, i) => {
    f.select(i)
    return mocDamageHP(f)
  })
  assert.deepEqual(actorHP, [460888, 460888, 460888])
  assert.equal(f.target.hp, 1382665)
})
test('新增 240 个关卡半场均可构建，实际运行至少一个轮次预算', () => {
  const sample = hallExample()
  for (const m of moc2Seasons)
    for (const { floor } of m.floors)
      for (const side of ['upper', 'lower'] as const) {
        const cfg = configSchema.parse({
          ...stageConfig(sample[side], side, { season: m.id, floor }),
          cycles: 1,
          samples: 1,
        })
        const units = cfg.team.map(resolve)
        const out = run(cfg, units, candidates(units, false)[0], 2, true)
        assert.ok(out.combat && Number.isFinite(out.total), m.name + ' ' + floor + ' ' + side)
      }
})
function setup(id: MocSeasonId, fixed?: number, enabled = true) {
  const c = stageConfig(hallExample().upper, 'upper', { season: id, floor: 12, fixed, enabled })
  const rows = ['1013010', '1002030'].map((key) => ({ ...mocEnemy(key, 95, false, id), effectRes: 0 }))
  c.encounter!.waves = [rows]
  const f = new EncounterState(c, c.team.map(resolve), 1)
  const w = f.weather,
    m = w.legacy,
    advance: number[] = [],
    damage: number[][] = [],
    dots: number[][] = [],
    energy: number[][] = []
  const h = {
    focus: (j: number) => f.select(j),
    advance: (i: number) => advance.push(i),
    debuffs: () => 0,
    sp: () => {},
    randomDamage: () => 0,
    note: () => {},
    strike: (n: number, k: number, t: number) => damage.push([f.index, n, k, t]),
    dots: (ratio: number) => dots.push([f.index, ratio]),
    summon: (idNew: string) => f.summonEnemy(mocEnemy(idNew, 95, true, id)),
    energy: (i: number, n: number) => energy.push([i, n]),
  }
  w.begin(0, true, h)
  const attack = () =>
    m.after(
      0,
      'skill',
      [
        { index: 0, count: 7, damage: 400 },
        { index: 1, count: 1, damage: 35 },
      ],
      2000,
      h,
    )
  return { f, m, w, h, advance, damage, dots, energy, attack }
}
test('难舍梦乡按实耗战技点计段，曲尽梦散按攻击次数计段，均不因同轮换波重复结算', () => {
  const hits = [
    { count: 7, gauge: 20, delay: 0 },
    { count: 1, gauge: 0, delay: 10 },
  ]
  for (const id of ['1011', '1016'] as const) {
    const { w, m, h, f, damage } = setup(id)
    if (id === '1011') {
      assert.deepEqual(
        (['basic', 'skill', 'ult', 'follow', 'dot'] as const).map((a) => m.bonus(0, a)),
        [50, 50, 0, 0, 0],
      )
      assert.equal(w.consume(3), 3)
      assert.equal(w.register('skill', hits), 0)
    } else {
      assert.equal(w.consume(3), 0)
      assert.equal(w.register('follow', hits), 1)
      assert.equal(w.register('skill', hits, true), 1)
      assert.equal(w.register('ult', hits, true), 1)
      assert.equal(w.register('skill', []), 0)
    }
    w.begin(0, true, h)
    assert.equal(w.stacks, 3)
    assert.equal(damage.length, 0)
    w.begin(1, false, h)
    assert.equal(w.stacks, 0)
    assert.equal(damage.length, 3)
    for (const [i, d] of damage)
      assert.ok(Math.abs(d - f.foes[i].target.hp * (id === '1011' ? 0.05 : 0.06)) < 1e-6)
  }
})
test('一晌荒宴按敌人独立结算，先引爆，后附加四类三回合状态，可被定向引爆且不消耗回合', () => {
  const { f, m, h, dots, damage } = setup('1012', 4000)
  f.select(2)
  assert.equal(m.vuln('basic'), 200)
  assert.equal(m.vuln('dot'), 200)
  assert.equal(m.vuln('skill'), 0)
  f.foe.hp = 0
  m.kill(0, h)
  m.kill(0, h)
  assert.deepEqual(dots, [
    [0, 0.5],
    [1, 0.5],
  ])
  f.select(1)
  assert.equal(m.count, 4)
  m.environmentDots(0.5, '物理')
  assert.deepEqual(damage, [[1, 500, 1, 1]])
  for (let i = 0; i < 4; i++) {
    m.enter()
    m.leave()
  }
  assert.equal(m.count, 0)
  assert.equal(damage.length, 4)
  assert.deepEqual(
    damage.slice(1).map((x) => x[1]),
    [4000, 4000, 4000],
  )
  f.select(0)
  assert.equal(m.count, 4)
})
test('白夜梦国记、梦中之梦、长眠不醒打满六次只结算一次，下一波清层', () => {
  for (const id of ['1013', '1014', '1017'] as const) {
    const { m, w, h, f, attack, damage, energy } = setup(id)
    m.after(0, 'skill', [{ index: 0, count: 0, damage: 0 }], 10, h)
    for (let k = 0; k < 5; k++) attack()
    assert.equal(damage.length + energy.length, 0)
    attack()
    attack()
    assert.equal(m.vuln('basic'), id === '1013' ? 30 : 0)
    assert.equal(m.bonus(1, 'dot'), id === '1014' ? 30 : id === '1017' ? 48 : 0)
    if (id === '1014')
      assert.deepEqual(
        energy,
        f.team.map((t, i) => [i, t.cap * 0.25]),
      )
    else {
      assert.equal(damage.length, 2)
      assert.equal(damage[0][1], f.foes[0].target.hp * (id === '1013' ? 0.15 : 0.12))
      assert.equal(damage[1][1], f.foes[1].target.hp * (id === '1013' ? 0.6 : 0.12))
    }
    w.begin(0, true, h)
    assert.equal(m.bonus(1, 'basic') + m.vuln('basic'), 0)
  }
})
test('弦外之声仅击破扑满时请求立即击杀，击杀后拉条，跨波增益最高五层', () => {
  const { w, h, m, f, advance } = setup('1015')
  assert.equal(w.onBreak(0), false)
  for (let n = 0; n < 6; n++) {
    if (n) w.begin(n, true, h)
    f.select(f.foes.findIndex((t) => t.hp > 0 && t.target.enemyId === '8002050'))
    assert.equal(w.onBreak(f.index), true)
    f.foe.hp = 0
    m.kill(2, h)
    m.kill(2, h)
  }
  assert.deepEqual(advance, [2, 2, 2, 2, 2, 2])
  assert.equal(w.breakBonus(2), 150)
  assert.equal(m.atkPct(0), 75)
})
test('鳞渊潮动计真实和虚韧性，次轮归零。与梦共舞满十五段，连续两轮保留', () => {
  for (const id of ['1018', '1019'] as const) {
    const { w, h, damage } = setup(id, 12345)
    w.onBreak(0)
    w.onBreak(0, true)
    w.onBreak(1)
    assert.equal(w.stacks, id === '1018' ? 7 : 5)
    for (let n = 0; n < 15; n++) w.onBreak(1)
    w.register('skill', [])
    assert.equal(w.stacks, id === '1018' ? 10 : 15)
    w.begin(1, false, h)
    w.begin(2, false, h)
    assert.equal(damage.length, id === '1018' ? 10 : 30)
    assert.ok(damage.every((d) => d[1] === 12345))
  }
})
test('舸舰迷津每只扑满仅伤及精英，显式零值覆盖默认值，禁用紊流时不召唤', () => {
  assert.equal(mocDefaults('1020', 12).fixed, 141915)
  assert.equal(mocDefaults('1020', 11).fixed, 121562)
  assert.equal(mocDefaults('1020', 10).fixed, 0)
  for (const fixed of [undefined, 0]) {
    const { m, h, f, damage } = setup('1020', fixed)
    assert.equal(f.foes.length, 4)
    for (const i of [2, 3]) {
      f.select(i)
      f.foe.hp = 0
      m.kill(0, h)
    }
    assert.deepEqual(
      damage,
      fixed === 0
        ? []
        : [
            [0, 141915, 1, 1],
            [0, 141915, 1, 1],
          ],
    )
  }
  assert.equal(setup('1020', undefined, false).f.foes.length, 2)
})

test('第 24 期十二层的上下半扑满弱点分开，第 29 期的两个扑满独立生成，不能污染基础模板', () => {
  const { f, w, h } = setup('1015')
  assert.deepEqual(f.foes[2].target.weaknesses, ['物理', '雷'])
  assert.equal(f.foes[2].profile!.elemental.雷, 0)
  assert.equal(f.foes[2].profile!.elemental.量子, 20)
  f.cfg.encounter!.moc!.side = 'lower'
  w.begin(1, false, h)
  assert.deepEqual(f.foes[3].target.weaknesses, ['火', '雷'])
  assert.equal(f.foes[3].profile!.elemental.火, 0)
  const p = setup('1020').f
  for (const actor of p.foes.slice(2)) {
    assert.equal(actor.gauge.max, 20)
    assert.equal(actor.target.weaknesses.length, 1)
    assert.ok(['风', '雷'].includes(actor.target.weaknesses[0]))
    assert.equal(actor.hp, 83798)
    assert.equal(actor.profile!.elemental[actor.target.weaknesses[0]], 0)
  }
  assert.deepEqual(mocEnemy('8002050', 95).weaknesses, ['物理', '量子', '虚数'])
})

function trial(id: MocSeasonId, enabled = true) {
  const c = stageConfig(hallExample().upper, 'upper', {
    season: id,
    floor: 12,
    fixed: 200,
    pct: 1,
    enabled,
  })
  c.cycles = 2
  c.encounter!.techniques = []
  c.encounter!.waves = [
    [
      {
        hp: 10000000,
        toughness: 10,
        spd: 10,
        rawDamage: 0,
        weaknesses: ['风', '雷', '冰', '火', '物理', '量子', '虚数'],
        rank: 'elite',
      },
    ],
  ]
  const u = c.team.map(resolve)
  return run(c, u, candidates(u, false)[0], 1, true)
}
test('难舍梦乡计入逆鳞抵扣的消耗。辅助战技和强化普攻均不触发曲尽梦散', () => {
  const x = trial('1011')
  // 停云战技消耗一点，饮月首次三阶强化另付三点，第二次由逆鳞全额抵扣，仍计三次消耗。
  assert.equal(x.combat!.turbulence, 7 * 100000)
  assert.equal(trial('1016').combat!.turbulence, 0)
})
test('整场鳞渊潮动真、虚韧各加三段。禁用紊流与同关卡无天气的击破伤害一致', () => {
  const active = trial('1018')
  assert.equal(active.combat!.turbulence, 2 * 3 * 200)
  assert.equal(
    active.timeline.flatMap((t) => t.stages).filter((e) => e.label === '虚韧性击破').length,
    1,
  )
  const disabled = trial('1018', false)
  assert.equal(disabled.combat!.turbulence, 0)
  assert.equal(
    disabled.timeline.flatMap((t) => t.stages).filter((e) => e.label === '虚韧性击破').length,
    0,
  )
  assert.equal(disabled.total, trial('1019', false).total)
  assert.equal(trial('1019').combat!.turbulence, 2 * 200)
})
