import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mocSeasons,
  moc4Seasons,
  mocFloor,
  mocEnemy,
  mocScaling,
  type MocSeasonId,
} from '../src/engine/moc'
import { stageConfig, hallExample, analysisConfigs, scoreHall, hallSeed } from '../src/engine/hall'
import { planarcadiaExample } from '../src/engine/mocTeams'
import { querySchema, configSchema, resolve, template, type Config } from '../src/engine/model'
import { EncounterState, totalHealth } from '../src/engine/encounter'
import { analyze } from '../src/engine/analysis'
import { hallRequest } from '../src/ui/hallRequest'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

// 另从关卡档案逐位置、逐阶段四舍五入后相加，两队与星启第三队按实际编号排列。
const totals: Record<string, number[][]> = {
  '1030': [
    [320299, 314667],
    [325968, 348937],
    [524765, 393573],
    [631388, 595009],
    [721529, 750391],
    [693028, 680839],
    [716128, 766587],
    [1093864, 820398],
    [1429362, 1347007],
    [2663133, 2487928],
    [6699460, 5024594],
    [17318228, 20809806],
  ],
  '1031': [
    [296962, 370196],
    [477027, 318018],
    [419813, 555377],
    [443944, 601793],
    [756164, 937988],
    [642530, 800986],
    [1047993, 698661],
    [875091, 1157672],
    [1005020, 1362362],
    [3924617, 2873381],
    [7417261, 4181180],
    [27688215, 20970415],
  ],
  '1032': [
    [386291, 289719],
    [452292, 426232],
    [435119, 427465],
    [455042, 487106],
    [1096723, 1024573],
    [835813, 626859],
    [993653, 936401],
    [906995, 891045],
    [1898370, 1507532],
    [2593049, 5326265],
    [5622762, 5024594],
    [20516513, 17611518],
  ],
  '1033': [
    [296962, 370196],
    [477027, 318018],
    [419813, 555377],
    [443944, 601793],
    [756164, 937988],
    [642530, 800986],
    [1047993, 698661],
    [875091, 1157672],
    [1005020, 1362362],
    [3924617, 2873381],
    [7417261, 4181180],
    [17066834, 17429958, 28016424],
  ],
  '1034': [
    [362147, 297767],
    [573049, 413414],
    [573381, 658086],
    [661686, 640789],
    [1166736, 717327],
    [362147, 297767],
    [573049, 413414],
    [573381, 658086],
    [661686, 640789],
    [3118669, 2277679],
    [5383495, 7536892],
    [17248396, 23830020, 29971705],
  ],
  '1035': [
    [278451, 362149],
    [463776, 339220],
    [448237, 448237],
    [426679, 441480],
    [505071, 490640],
    [602483, 783574],
    [1018881, 745239],
    [934342, 934342],
    [965935, 999438],
    [3118669, 2593050],
    [5443311, 6819093],
    [24964783, 32000313, 23770663],
  ],
  '1036': [
    [395948, 313863],
    [381621, 355120],
    [559749, 590361],
    [468608, 513001],
    [548362, 753275],
    [856707, 679097],
    [838393, 780171],
    [1166791, 1230597],
    [1284192, 1161357],
    [3644288, 3048586],
    [6938726, 4426428],
    [19971827, 23035684, 22045824],
  ],
  '1037': [
    [310641, 371805],
    [432857, 316250],
    [529138, 289714],
    [549996, 478473],
    [701327, 479096],
    [846262, 804470],
    [873327, 908260],
    [1034615, 991315],
    [1245108, 1027353],
    [2698174, 2522967],
    [9092123, 5562945],
    [28012931, 39790024, 40589595],
  ],
}
test('4.x 已开放八期共 192 个常规半场与五个星启第三队关卡，逐一核对阶段生命和污染标记', () => {
  assert.equal(moc4Seasons.length, 8)
  assert.equal(mocSeasons.at(-1)?.id, '1037')
  let n = 0,
    poll = 0
  const ids = new Set<string>()
  for (const [j, m] of moc4Seasons.entries()) {
    assert.equal(m.number, 39 + j)
    assert.equal(m.floors.length, 12)
    for (const f of m.floors) {
      const sides = [f.upper, f.lower, ...(f.third ? [f.third] : [])]
      assert.equal(!!f.third, j >= 3 && f.floor === 12)
      for (const stage of [...f.stages, ...(f.thirdStage ? [f.thirdStage] : [])]) ids.add(stage)
      assert.deepEqual(
        sides.map((x) => x.flat().reduce((s, e) => s + totalHealth(e), 0)),
        totals[m.id][f.floor - 1],
        m.name + f.floor,
      )
      for (const waves of sides) {
        assert.equal(waves.length, 2)
        n += waves.flat().length
        poll += waves.flat().filter((x) => x.pollution).length
      }
    }
  }
  assert.deepEqual([ids.size, n, poll], [197, 859, 9])
  const no = mocFloor('1037', 11).lower
  assert.equal(no[0].find((x) => x.enemyId === '1003010')?.pollution, 2)
  assert.equal(no[0].find((x) => x.enemyId === '4013010')?.pollution, undefined)
  assert.equal(mocFloor('1036', 12).third![1][0].pollution, 3)
  assert.deepEqual(mocFloor('1036', 12).lower[1][0].phaseHP, [5106433, 10212866])
  assert.deepEqual(
    ['upper', 'lower', 'third'].map(
      (s) => mocScaling(95, '1037', s as 'upper' | 'lower' | 'third').healthFactor,
    ),
    [7.1, 7.4, 12.5],
  )
  assert.equal(mocEnemy('5032010', 95, true, '1036', 'lower').toughness, 40)
})

function stage() {
  const { upper, lower, third } = planarcadiaExample()
  return {
    config: { ...upper, samples: 1 },
    hall: { season: '1037' as const, floor: 12, lower, third },
  }
}
test('星启三队身份、可用层数、45轮预算、初始能量独立，导入后按组号分配随机流', () => {
  const s = stage()
  assert.ok(querySchema.safeParse(s).success)
  for (const hall of [
    { ...s.hall, season: '1032' },
    { ...s.hall, floor: 11 },
    { ...s.hall, third: s.hall.lower },
  ]) {
    assert.ok(!querySchema.safeParse({ config: s.config, hall }).success)
  }
  const group = analysisConfigs(querySchema.parse(JSON.parse(JSON.stringify(s))))
  assert.equal(group.length, 3)
  assert.equal(new Set(group.map((c) => c.seed)).size, 3)
  assert.equal(group[2].seed, hallSeed(s.config.seed, 'third'))
  for (const c of group) {
    assert.ok(configSchema.safeParse(c).success)
    assert.ok(c.team.every((m) => m.start === 50))
    assert.equal(c.cycles, 45)
    assert.equal(c.sp, 3)
  }
  assert.equal(analysisConfigs({ ...s, hall: { ...s.hall, third: undefined } }).length, 2)
  assert.equal(analysisConfigs({ ...s, hall: { ...s.hall, third: undefined } })[0].cycles, 30)
})
test('星启依据同一组总耗轮，余 33 轮且三星才获棱彩星，常规仍按 30 轮计分', () => {
  const make = (cycles: number, alive = true, won = true) => ({ cycles, won, alive })
  const x = scoreHall(Array(6).fill(make(4)), Array(6).fill(make(4)), '1037', 12, [
    make(4),
    make(5),
    make(7),
    make(8),
    make(4, false),
    make(1, true, false),
  ])
  assert.equal(x.prismatic, 1)
  assert.equal(x.prismaticRate, 1 / 6)
  assert.equal(x.firstRun.used, 12)
  assert.equal(x.firstRun.prismatic, true)
  assert.deepEqual(x.counts, [1, 0, 2, 3])
  assert.equal(x.failedThird, 1)
  assert.equal(scoreHall([make(5)], [make(5)], '1037', 12).firstRun.stars, 3)
  assert.equal(scoreHall([make(5)], [make(6)], '1037', 12).firstRun.stars, 2)
  assert.throws(() => scoreHall([make(1)], [make(2)], '1037', 12, []))
  assert.throws(() => scoreHall([make(1)], [make(2)], '1032', 12, [make(3)]))
})

function setup(id: MocSeasonId, enabled = true, pct?: number) {
  const c = stageConfig(hallExample().upper, 'upper', { season: id, floor: 12, pct, enabled })
  if (id === '1034') c.team[1] = template('1102', 145)
  c.encounter!.waves = [
    [
      { hp: 1000000, spd: 100, weaknesses: ['火'], rawDamage: 0, toughness: 120 },
      { hp: 2000000, spd: 100, weaknesses: ['火'], rawDamage: 0, toughness: 120 },
    ],
  ]
  const f = new EncounterState(c, c.team.map(resolve), 0),
    w = f.weather
  const strikes: number[][] = [],
    gains: number[] = [],
    extra: [number, boolean][] = [],
    advance: number[] = []
  const h = {
    focus: (j: number) => f.select(j),
    energy: () => {},
    strike: (n: number, k: number, total: number) => strikes.push([f.index, n, k, total]),
    note: () => {},
    advance: (i: number) => advance.push(i),
    debuffs: () => 0,
    randomDamage: () => 0,
    dots: () => {},
    sp: () => {},
    summon: () => {},
    punchline: (n: number) => gains.push(n),
    extraAha: (n: number, flag: boolean) => extra.push([n, flag]),
  }
  return { f, w, h, gains, strikes, extra, advance }
}
const many = [
  { index: 0, count: 4, gauge: 100, delay: 0 },
  { index: 1, count: 6, gauge: 30, delay: 0 },
]
test('网络谜踪逐次攒笑点，满 50 后只限制紊流，同轮换波不清空，下一轮先释放再补充', () => {
  const { w, h, gains, strikes } = setup('1030')
  w.begin(0, true, h)
  assert.equal(w.stacks, 5)
  assert.equal(w.punchline(19), 19)
  w.begin(0, true, h)
  assert.equal(w.stacks, 29)
  assert.deepEqual(gains, [5, 5])
  assert.equal(w.punchline(55), 21)
  assert.equal(strikes.length, 0)
  w.begin(1, false, h)
  assert.equal(w.stacks, 5)
  assert.deepEqual(strikes, [
    [0, 175000, 1, 1],
    [1, 350000, 1, 1],
  ])
})
test('演剧终焉群体多段攻击只计一次，每个欢愉技能独立计数，伤害不随充能自动重复', () => {
  const { w, h, gains, strikes } = setup('1031', true, 1)
  w.begin(0, true, h)
  w.register('skill', many)
  w.register('skill', [])
  w.register('skill', many, false, 0, false, undefined, false)
  w.punchline(5)
  assert.equal(w.stacks, 2)
  assert.deepEqual(gains, [1, 1])
  w.begin(1, false, h)
  assert.deepEqual(strikes, [
    [0, 20000, 1, 1],
    [1, 40000, 1, 1],
  ])
})
test('值日行动的暴伤只用于大招，辅助开大也加段，超限封顶；学院怪谈终结追击同招只计一次', () => {
  const z = setup('1032')
  z.w.begin(0, true, z.h)
  assert.equal(z.w.critBonus('ult'), 50)
  assert.equal(z.w.critBonus('skill'), 0)
  for (let i = 0; i < 14; i++) z.w.register('ult', [])
  assert.equal(z.w.stacks, 20)
  z.w.begin(1, false, z.h)
  assert.equal(z.strikes.length, 20)
  const x = setup('1033')
  x.w.begin(0, true, x.h)
  x.w.register('ult', many, true, 0, false, undefined, true)
  x.w.register('follow', many, true)
  x.w.register('skill', many, false, 0, true)
  assert.equal(x.w.stacks, 2)
  assert.equal(x.w.attackBonus(0, 'ult', true), 50)
  assert.equal(x.w.attackBonus(0, 'skill', false), 0)
})
test('扫除风暴仅在新轮次从存活的巡猎和智识中拉一位，完整回合结束移除增伤', () => {
  const { w, h, advance } = setup('1034')
  w.begin(0, true, h)
  w.begin(0, true, h)
  assert.deepEqual(advance, [1])
  assert.equal(w.attackBonus(1, 'basic'), 80)
  w.legacy.allyLeave(1)
  assert.equal(w.attackBonus(1, 'basic'), 80)
  w.legacy.allyEnter(1)
  w.legacy.allyLeave(1)
  assert.equal(w.attackBonus(1, 'basic'), 0)
})
test('来生泅渡与物竞天择每轮仅触发一次额外阿哈回合，只有前者为一号位附加欢愉技', () => {
  for (const id of ['1035', '1036'] as const) {
    const { w, h, gains, extra } = setup(id)
    w.begin(0, true, h)
    w.begin(0, true, h)
    w.begin(1, false, h)
    w.register('ult', many)
    w.register('ult', many, false, 0, true, undefined, false)
    assert.deepEqual(extra, [
      [20, id === '1035'],
      [20, id === '1035'],
    ])
    assert.deepEqual(gains, id === '1036' ? [5] : [])
  }
})
test('漆黑残响每次角色普攻一次，忆灵后半不重复计数，调零只取消比例伤害，关闭时也移除增益', () => {
  const { w, h, strikes } = setup('1037', true, 0)
  w.begin(0, true, h)
  w.register('basic', many)
  w.register('basic', many, false, 0, true)
  assert.equal(w.stacks, 1)
  assert.equal(w.attackBonus(0, 'basic'), 50)
  w.begin(1, false, h)
  assert.equal(strikes.length, 0)
  const off = setup('1037', false)
  off.w.register('basic', many)
  assert.equal(off.w.stacks, 0)
  assert.equal(off.w.attackBonus(0, 'basic'), 0)
})
test('全部4.x节点运行一轮，无记录时总伤害与回放一致', () => {
  const teams = hallExample()
  for (const m of moc4Seasons)
    for (const f of m.floors)
      for (const side of ['upper', 'lower', 'third'] as const) {
        if (!f[side]) continue
        const c = configSchema.parse({
          ...stageConfig(teams[side === 'lower' ? 'lower' : 'upper'], side, {
            season: m.id,
            floor: f.floor,
          }),
          cycles: 1,
          samples: 1,
        })
        const team = c.team.map(resolve),
          policy = candidates(team, false)[0]
        const r = run(c, team, policy, 1, true)
        assert.ok(Number.isFinite(r.total))
        assert.equal(r.total, run(c, team, policy, 1, false).total)
      }
})
test('仅改第三队不重算前两队，切回常规双队不会沿用三队结果', async () => {
  const q = stage(),
    signal = new AbortController().signal
  const calls: Config[] = []
  const request = async (next: Parameters<typeof analyze>[0]) => {
    calls.push(next.config)
    return analyze(next, undefined, true)
  }
  const a = await hallRequest(q, null, signal, request)
  assert.ok(a.result.hall?.third && a.result.rounds?.third)
  const updated = structuredClone(q)
  updated.hall.third.team[0].spd += 7
  const b = await hallRequest(updated, a.memo, signal, request)
  assert.deepEqual(b.result, analyze(updated, undefined, true))
  assert.equal(calls[1].encounter?.moc?.side, 'third')
  const plain = { ...q, hall: { ...q.hall, third: undefined } }
  const c = await hallRequest(plain, b.memo, signal, request)
  assert.ok(!c.result.hall?.third && !c.result.rounds?.third)
  assert.equal(calls.length, 3)
})

function auditWeather(season: MocSeasonId, enabled = true) {
  const c = stageConfig(hallExample().upper, 'upper', { season, floor: 1, enabled })
  c.cycles = 2
  c.enemySpd = 1
  c.team = ['1105', '1002', '1104', '1102'].map((id, i) => ({
    ...template(id, i === 1 ? 184 : 120),
    start: 100,
    atk: 2700,
    crit: 100,
    hp: 9000,
  }))
  c.encounter!.techniques = []
  c.encounter!.waves = [[{ toughness: 1000, rawDamage: 0, hp: 1e7, spd: 1, weaknesses: ['雷'] }]]
  const cfg = configSchema.parse(c),
    team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  return run(cfg, team, policy, 0, true)
}
test('无欢愉队员的来生泅渡仍在轮初给首位施放额外群攻，不改用输出位', () => {
  const r = auditWeather('1035')
  const skills = r.events.filter((x) => x.action === '记忆紊流 · 欢愉技')
  assert.deepEqual(
    skills.map((x) => [x.slot, Math.round(x.av)]),
    [
      [0, 0],
      [0, 150],
    ],
  )
  assert.ok(skills.every((x) => x.damage > 0))
  assert.ok(!auditWeather('1035', false).events.some((x) => x.action === '记忆紊流 · 欢愉技'))
})
test('物竞天择辅助终结技也给笑点，轮初额外阿哈与自然行动分开', () => {
  const r = auditWeather('1036')
  const ults = r.events.filter((x) => x.av === 0 && x.action === '终结技')
  assert.deepEqual(
    ults.map((x) => x.frame?.elation?.punch),
    [5, 10, 15],
  )
  const shows = r.events.filter((x) => x.action === '阿哈 · 随机弹射')
  assert.deepEqual(
    shows.map((x) => Math.round(x.av)),
    [0, 125, 150],
  )
  assert.equal(shows[1].frame?.elation?.punch, 15)
})
test('网络谜踪笑点被自然阿哈耗尽后，本轮充能仍按真实伤害结算', () => {
  const r = auditWeather('1030')
  const shots = r.events.filter((x) => x.action === '记忆紊流')
  assert.equal(shots.length, 1)
  assert.equal(shots[0].av, 150)
  assert.equal(shots[0].damage, 175000)
})
