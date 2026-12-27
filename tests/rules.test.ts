import { pointLimit, resourceLimit } from '../src/engine/capacity'
import assert from 'node:assert/strict'
import test from 'node:test'
import { analyze, stats } from '../src/engine/analysis'
import { equipmentEffects } from '../src/engine/equipment'
import { direct, remaining, roll, schedule, shift, windowAV, type Hit } from '../src/engine/math'
import {
  catalog,
  chars,
  cones,
  sets,
  configSchema,
  defaultConfig,
  memberSchema,
  querySchema,
  resolve,
  template,
  type Member,
  type Config,
} from '../src/engine/model'
import { profiles } from '../src/engine/profiles'
import { optimize, run } from '../src/engine/rotation'
import { traces } from '../src/engine/traces'

function near(actual: number, expected: number, tolerance = 1e-8) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    '实际值 ' + actual + ' 与预期值 ' + expected + ' 之差超过 ' + tolerance,
  )
}

// 将套装、光锥与遗器词条全部清空，只留下角色基础值及满小行迹。
function gear(id: string, extra: Partial<Member> = {}): Member {
  return {
    ...template(id),
    mode: 'gear',
    cone: '',
    rank: 1,
    set1: '',
    set2: '',
    planar: '',
    spd: 0,
    atk: 0,
    hp: 0,
    def: 0,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 0,
    ehr: 0,
    res: 0,
    atkPct: 0,
    defPct: 0,
    hpPct: 0,
    spdPct: 0,
    start: 0,
    ...extra,
  }
}

// 单敌同级，三位队友首轮不行动。默认只发生一次攻击，便于手算。
function isolated(id = '1003', extra: Partial<Member> = {}): Config {
  const panel = (key: string) => ({
    ...template(key, 60),
    cone: '',
    atk: 1000,
    hp: 3000,
    def: 500,
    crit: 0,
    cd: 100,
    bonus: 0,
    err: 100,
    start: 0,
  })
  return {
    ...defaultConfig(),
    strategy: 'auto',
    cycles: 1,
    sp: 3,
    enemyLevel: 80,
    samples: 1,
    enemySpd: 80,
    resistance: 0,
    shred: 0,
    vulnerability: 0,
    broken: false,
    team: [{ ...panel(id), spd: 100, ...extra }, panel('1105'), panel('1211'), panel('1104')],
  }
}

test('停云普攻对照样例保留未取整值，已击破与未击破分别计算', () => {
  // https://www.prydwen.gg/star-rail/guides/damage-formula
  const hit: Hit = {
    raw: 1062 * 0.6,
    level: 50,
    enemy: 50,
    bonus: 35.8,
    critExtra: 0,
    shred: 0,
    resistance: 20,
    vulnerability: 0,
    broken: false,
  }
  near(direct(hit), 311.514336)
  near(direct({ ...hit, broken: true }), 346.12704)
})

test('直伤、暴击和期望，减防与无视防御合计至多消除全部防御', () => {
  const hit: Hit = {
    raw: 3000,
    level: 80,
    enemy: 80,
    bonus: 50,
    critExtra: 0,
    shred: 0,
    resistance: 20,
    vulnerability: 0,
    broken: false,
  }
  const normal = direct(hit)
  const crit = direct({ ...hit, critExtra: 100 })
  near(normal, 1620)
  near(crit, 3240)
  near(0.4 * normal + 0.6 * crit, 2592)
  for (const shred of [100, 130])
    near(direct({ ...hit, shred, resistance: -20, vulnerability: 50, broken: true }), 8100)
  near(direct({ ...hit, enemy: 100, shred: 50 }), 2025)
})

test('临界速度用完整小数，恰在窗口右端的行动按当前约定不计', () => {
  assert.equal(windowAV(1), 150)
  assert.equal(windowAV(3), 350)
  assert.equal(schedule(133.3, 1).length, 1)
  const fast = schedule(133.34, 1)
  assert.equal(fast.length, 2)
  near(fast[1], 149.99250037498124)
  assert.deepEqual(
    [159.99, 160, 160.01].map((v) => schedule(v, 2).length),
    [3, 3, 4],
  )
})

test('变速保留剩余路程，拉条按完整路程扣减，溢出不结转', () => {
  const gap = remaining(10000, 100, 40)
  assert.equal(gap, 6000)
  assert.equal(shift(gap, 25), 3500)
  near(40 + shift(gap, 25) / 150, 63.33333333333333)
  assert.equal(shift(gap, 100), 0)
  assert.equal(remaining(100, 100, 2), 0)
  assert.deepEqual(schedule(100, 2, 40), [60, 160])
})

test('目录总量与四批可计算范围分开核对，装备均有条目', () => {
  for (const [rows, size] of [
    [catalog.characters, 96],
    [catalog.cones, 174],
    [catalog.sets, 64],
    [chars, 96],
    [cones, 174],
    [sets, 64],
  ] as const) {
    assert.equal(rows.length, size)
    assert.equal(new Set(rows.map((x) => x.id)).size, size)
  }
  const ids = chars.map((c) => c.id).sort()
  assert.deepEqual(Object.keys(profiles).sort(), ids)
  assert.deepEqual(Object.keys(traces).sort(), ids)
  for (const c of chars) {
    const unit = resolve(gear(c.id))
    assert.equal(unit.cap, c.id === '1407' ? 34000 : c.maxEnergy, c.name)
    assert.ok(unit.hp > 0 && unit.atk > 0 && unit.def > 0 && unit.spd > 0, c.name)
  }
  for (const cone of cones) {
    for (const rank of [1, 2, 3, 4, 5])
      assert.ok(equipmentEffects(cone.id, rank, 0).length > 0, cone.name)
  }
  for (const set of sets) assert.ok(equipmentEffects(set.id, 1, 2).length > 0, set.name)
})

test('已核实的分段权重均为正、总和为一，单敌弹射总倍率可独立复算', () => {
  for (const [id, p] of Object.entries(profiles)) {
    for (const key of ['basicHits', 'skillHits', 'ultHits'] as const) {
      const weights = p[key]
      if (!weights) continue
      assert.ok(weights.length && weights.every((w) => Number.isFinite(w) && w > 0), id + key)
      near(
        weights.reduce((a, b) => a + b, 0),
        1,
      )
    }
  }
  for (const [id, part] of [
    ['1004', 72],
    ['1009', 50],
    ['1108', 56],
  ] as const) {
    const p = profiles[id]
    assert.equal(p.skillHits?.length, 5)
    for (const w of p.skillHits!) near(w * p.skill, part)
  }
  const silver = profiles['1302']
  assert.equal(silver.ultCost, 180)
  assert.equal(silver.ultHits?.length, 7)
  silver.ultHits!.forEach((w, i) => near(w * silver.ult, i === 0 ? 280 : 95))
})

test('面板模式不重复累计小行迹与装备词条，基础攻击仍含光锥白值', () => {
  const m = {
    ...template('1002', 133.34),
    cone: '23001',
    rank: 5,
    set1: '102',
    set2: '102',
    planar: '309',
    atk: 2000,
    atkPct: 120,
    crit: 74,
    cd: 160,
    bonus: 20,
    err: 105,
  }
  const u = resolve(m)
  for (const key of ['atk', 'spd', 'hp', 'def', 'crit', 'cd', 'bonus', 'err'] as const)
    assert.equal(u[key], m[key], key)
  near(u.baseAtk, 546.84 + 582.12)
  assert.equal(u.basicBonus, 0)
  assert.equal(u.skillBonus, 0)
})

test('装备模式中百分比只乘角色与光锥基础值，四件套的两件效果只算一次', () => {
  const u = resolve(
    gear('1002', {
      cone: '23001',
      rank: 3,
      set1: '102',
      set2: '102',
      atk: 352.8,
      atkPct: 43.2,
      spd: 25.032,
    }),
  )
  // 丹恒小行迹攻击 18%、防御 12.5%、风增伤 22.4%。快枪手攻击 12%、速度 6%。
  near(u.atk, (546.84 + 582.12) * 1.732 + 352.8)
  near(u.def, (396.9 + 463.05) * 1.125)
  near(u.spd, 110 * 1.06 + 25.032)
  near(u.bonus, 22.4)
  near(u.crit, 5 + 24)
  near(u.basicBonus, 10)
})

test('强化分支只取一组小行迹，固定速度不受速度百分比放大', () => {
  const welt = resolve(gear('1004'))
  near(welt.ehr, 28)
  near(welt.atk, 620.928)
  near(welt.bonus, 14.4)
  const mei = resolve(gear('1303', { spdPct: 10 }))
  near(mei.spd, 104 * 1.1 + 5)
})

test('命途不符时光锥基础值保留，被动失效。元素不符时两件套增伤失效', () => {
  const u = resolve(gear('1003', { cone: '23001', rank: 5, set1: '110', set2: '107' }))
  near(u.baseAtk, 756.756 + 582.12)
  near(u.hp, 1047.816 + 1058.4)
  near(u.crit, 5)
  near(u.bonus, 22.4 + 10)
  assert.ok(u.effects.some((e) => e.from === '23001' && e.disabled && !e.on))
  assert.ok(u.effects.some((e) => e.from === '110' && e.disabled && !e.on))
  assert.ok(u.effects.some((e) => e.from === '107' && e.on))
})

test('装备门槛使用已计无条件效果的面板。苍穹两档互斥，繁星计入自身暴击', () => {
  const sky = (spd: number) => resolve(gear('1002', { planar: '311', spd: spd - 110 }))
  for (const [spd, expected] of [
    [134.99, 0],
    [135, 12],
    [159.99, 12],
    [160, 18],
  ])
    near(sky(spd).bonus, 22.4 + expected)
  // 角色基础 5% + 套装自身 8% + 外加 57% = 70%。
  const arena = (crit: number) => resolve(gear('1002', { planar: '309', crit }))
  near(arena(56.99).skillBonus, 0)
  near(arena(57).skillBonus, 20)
  near(arena(57).basicBonus, 20)
  near(arena(57).ultBonus, 0)
})

test('翁瓦克在 120 速触发且只提前首次行动', () => {
  const slow = resolve(gear('1002', { planar: '308', spd: 9.999 }))
  const fast = resolve(gear('1002', { planar: '308', spd: 10 }))
  near(slow.advance, 0)
  near(fast.err, 105)
  near(fast.advance, 40)
  const times = schedule(fast.spd, 1, fast.advance)
  near(times[0], 50)
  near(times[1], 133.33333333333334)
})

test('禁止重复角色及开拓者双命途同时出现，配置边界在进入引擎前校验', () => {
  const cfg = defaultConfig()
  assert.ok(configSchema.safeParse(cfg).success)
  for (const [a, b] of [
    ['1002', '1002'],
    ['8001', '8003'],
  ]) {
    const team = [template(a), template(b), template('1105'), template('1202')]
    assert.equal(configSchema.safeParse({ ...cfg, team }).success, false)
  }
  for (const patch of [
    { samples: 0 },
    { samples: 10001 },
    { sp: 6 },
    { strategy: 'manual' },
    { team: cfg.team.slice(1) },
  ])
    assert.equal(configSchema.safeParse({ ...cfg, ...patch }).success, false)
  assert.equal(memberSchema.safeParse({ ...cfg.team[0], planar: '102' }).success, false)
  assert.equal(memberSchema.safeParse({ ...cfg.team[0], set1: '309' }).success, false)
  const scan = { slot: 0, min: 100, max: 150, step: 0.2 }
  assert.ok(querySchema.safeParse({ config: cfg, scan }).success)
  assert.equal(querySchema.safeParse({ config: cfg, scan, baseline: cfg }).success, false)
  assert.equal(querySchema.safeParse({ config: cfg, scan: { ...scan, step: 0.1 } }).success, false)
})

test('开场满能量插入终结技，保留自然行动及战技点，按动作回能', () => {
  const { first } = analyze({ config: isolated('1003', { start: 100 }) }).report
  const rows = first.events.map((e) => [e.action, e.av, e.sp, e.energy])
  assert.deepEqual(rows, [
    ['终结技', 0, 3, 5],
    ['战技', 100, 2, 35],
  ])
  near(first.events[0].damage, 1035)
  near(first.events[1].damage, 900)
  near(first.total, 1935)
  assert.equal(first.units[0].turns, 1)
})

test('零战技点时有费用的技能改用普攻，零费用战技仍可执行', () => {
  const regular = analyze({ config: { ...isolated(), sp: 0 } }).report.first.events[0]
  const free = analyze({ config: { ...isolated('1008'), sp: 0 } }).report.first.events[0]
  assert.deepEqual([regular.action, regular.sp, regular.energy], ['普攻', 1, 20])
  assert.deepEqual([free.action, free.sp, free.energy], ['战技', 0, 30])
})

test('135 速输出与 134 速布洛妮娅两次拉条，首轮输出四次常规行动', () => {
  const cfg = isolated('1003', { spd: 135 })
  cfg.sp = 5
  cfg.team[1] = { ...template('1101', 134), start: 0 }
  cfg.team[2].spd = 133
  cfg.team[3].spd = 132
  const result = analyze({ config: cfg }).report.first
  const attacks = result.events.filter((e) => e.slot === 0 && e.action !== '终结技')
  const expected = [10000 / 135, 10000 / 134, 10000 / 134 + 10000 / 135, 20000 / 134]
  assert.equal(attacks.length, 4)
  expected.forEach((av, i) => near(attacks[i].av, av))
  for (const [i, e] of result.events.entries()) {
    if (e.slot === 1 && e.action === '战技') {
      assert.equal(result.events[i + 1].slot, 0)
      near(result.events[i + 1].av, e.av)
    }
  }
})

test('配速扫描同时覆盖两侧，临界前后实推行动次数和伤害独立验算', () => {
  const cfg = isolated()
  const { points } = analyze({ config: cfg, scan: { slot: 0, min: 133.3, max: 133.4, step: 0.05 } })
  assert.deepEqual(
    points.map((p) => [p.spd, p.base, p.turns]),
    [
      [133.3, 1, 1],
      [133.35, 2, 2],
      [133.4, 2, 2],
    ],
  )
  near(points[0].score, 900)
  near(points[1].score, 1800)
  assert.equal(cfg.team[0].spd, 100)
})

test('样本分位数按位置线性插值，标准差用 n-1，单样本不报置信区间', () => {
  assert.equal(stats([10]).ci, null)
  const s = stats([50, 20, 30, 40, 10])
  near(s.mean, 30)
  near(s.sd, Math.sqrt(250))
  near(s.ci!, 1.96 * Math.sqrt(50))
  assert.deepEqual([s.p05, s.median, s.p95], [12, 30, 48])
})

test('固定种子可重放，记录日志不改变结果，首场与批量首场一致', () => {
  const cfg = { ...defaultConfig(), samples: 32 }
  const backup = structuredClone(cfg)
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  const traced = run(cfg, team, policy, 0, true)
  const silent = run(cfg, team, policy, 0, false)
  assert.deepEqual({ ...traced, events: [], timeline: [] }, silent)
  const result = analyze({ config: cfg })
  assert.deepEqual(result, analyze({ config: structuredClone(cfg) }))
  assert.deepEqual(result.report.first, traced)
  assert.equal(
    result.report.buckets.reduce((a, b) => a + b, 0),
    32,
  )
  assert.ok(result.report.sd > 0)
  near(
    result.report.by.reduce((a, b) => a + b.damage, 0),
    result.report.mean,
    1e-6,
  )
  assert.deepEqual(cfg, backup)
  assert.notEqual(roll(2026, 0, 1002, 1, 0), roll(2026, 0, 1002, 1, 1))
  assert.notEqual(roll(2026, 0, 1002, 1, 0), roll(2026, 1, 1002, 1, 0))
})

test('相同方案按共同种子逐场配对，差值及其抽样误差严格为零', () => {
  const cfg = { ...defaultConfig(), samples: 32 }
  const baseline = { ...structuredClone(cfg), seed: 77, samples: 1, threshold: 1 }
  const { report, reference, delta } = analyze({ config: cfg, baseline })
  assert.deepEqual(report, reference)
  assert.ok(delta)
  assert.equal(delta.n, 32)
  for (const key of ['min', 'max', 'mean', 'median', 'p05', 'p95', 'sd', 'ci'] as const)
    assert.equal(delta[key], 0, key)
})

test('配对差按当前减基准计算，达标率包括恰好达标的场次', () => {
  const cfg = { ...isolated(), samples: 8, threshold: 900 }
  const baseline = isolated('1003', { atk: 500 })
  const { report, reference, delta } = analyze({ config: cfg, baseline })
  assert.equal(report.rate, 1)
  assert.equal(reference?.rate, 0)
  assert.deepEqual(report.buckets, [8])
  near(delta!.mean, 450)
})

test('五段弹射每段独立判暴击，单体总伤害可由暴击段数验算', () => {
  const cfg = isolated('1009', { crit: 50 })
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  const observed = new Set<number>()
  for (let i = 0; i < 20; i++) {
    const event = run(cfg, team, policy, i, true).events[0]
    assert.equal(event.hits, 5)
    assert.equal(event.action, '战技')
    observed.add(event.crits)
    // 艾丝妲每段 500 原始伤害，同级未破韧时未暴击 225，暴击 450。
    near(event.damage, 225 * (5 + event.crits))
  }
  assert.ok([...observed].some((n) => n > 0 && n < 5))
})

test('生命倍率和存护开拓者的攻击、防御混合倍率分开验算', () => {
  const lynx = analyze({ config: isolated('1110') }).report.first.events[0]
  assert.equal(lynx.action, '普攻')
  near(lynx.damage, 3000 * 0.5 * 0.45)
  const trailblazer = analyze({ config: isolated('8003', { start: 100 }) }).report.first.events[0]
  assert.equal(trailblazer.action, '终结技')
  near(trailblazer.damage, (1000 + 500 * 1.5) * 0.45)
})

test('首批所有形态在两种策略下出场，事件有序、资源不越界、总伤害守恒', () => {
  for (const c of chars) {
    for (const mode of ['smart', 'auto'] as const) {
      const cfg = defaultConfig()
      cfg.strategy = mode
      cfg.cycles = 2
      cfg.samples = 1
      const friends = ['1003', '1009', '1105', '1104'].filter((id) => id !== c.id).slice(0, 3)
      cfg.team = [c.id, ...friends].map((id) => gear(id, { start: 100 }))
      const { first } = analyze({ config: configSchema.parse(cfg) }).report
      assert.ok(first.units[0].turns > 0, c.name)
      const caps = cfg.team.map((m) => resourceLimit(resolve(m)))
      let last = 0,
        total = 0
      for (const e of first.events) {
        assert.ok(e.av >= last && e.av < 250, c.name)
        assert.ok(Number.isInteger(e.sp) && e.sp >= 0 && e.sp <= pointLimit(cfg.team), c.name)
        assert.equal(e.energyTeam.length, 4)
        e.energyTeam.forEach((v, j) => assert.ok(v >= 0 && v <= caps[j], c.name))
        assert.ok(e.damage >= 0 && Number.isFinite(e.damage), c.name)
        total += e.damage
        near(e.total, total)
        last = e.av
      }
      near(first.total, total)
      near(
        first.units.reduce((sum, u) => sum + u.damage, 0),
        total,
      )
    }
  }
})
