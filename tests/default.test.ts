import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultConfig, resolve, template, type Config, type Member } from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `实算 ${actual}，预期 ${expected}`)
}

function replay(config: Config, sample = 0, expectation = false) {
  const team = config.team.map(resolve)
  return run(config, team, optimize(config, team), sample, true, expectation)
}

function solo(planar: string, spd: number, extra: Partial<Member> = {}): Config {
  // 其余三名角色在首轮不行动，避免队伍的增益干扰套装结算。
  const dan: Member = {
    ...template('1002'),
    mode: 'gear',
    cone: '',
    planar,
    spd: spd - 110,
    atk: 0,
    hp: 0,
    def: 0,
    cd: 0,
    crit: 0,
    bonus: 0,
    err: 0,
    start: 0,
    ...extra,
  }
  return {
    ...defaultConfig(),
    cycles: 1,
    enemyLevel: 80,
    team: [dan, template('1105', 60), template('1104', 60), template('1211', 60)],
  }
}

test('默认队拉条后战技接终结技，共享一回合增伤和减速，主伤害可独立复算', () => {
  const config = defaultConfig()
  // 固定允许主输出用掉最后 1 点的候选，避免优化选择变化改变测试的动作前提。
  const policy = { carry: 0, reserve: 1, secondary: false, savePull: false }
  const team = config.team.map(resolve)
  const { events } = run(config, team, policy, 0, true)
  const first = events.find((e) => e.slot === 0)!
  const ult = events.find((e) => e.slot === 0 && e.action === '终结技')!
  const preceding = events[events.indexOf(ult) - 1]
  assert.deepEqual(
    [first.hits, first.crits, preceding.hits, preceding.crits, ult.hits],
    [4, 1, 4, 3, 1],
  )
  near(first.av, 10000 / 135)
  near(ult.av, 10000 / 134)
  near(ult.av, preceding.av)
  const atk = 2850 + Math.min((546.84 + 476.28) * 0.5, 2450 * 0.25)
  const defToughness = (100 / 210) * 0.9
  // 首战技享受一次风穿。第二段暴击，占总倍率 15%，额外雷伤不带风穿和风伤。
  assert.deepEqual(
    first.segments!.map((r) => r.crit),
    [false, true, false, false],
  )
  assert.deepEqual(
    first.segments!.map((r) => r.mult),
    [78, 39, 39, 104],
  )
  near(first.damage - first.extra, atk * 2.6 * 1.4888 * 1.36 * (1 + 1.4 * 0.15) * defToughness)
  near(first.extra, atk * 0.4 * 1.1 * defToughness)
  near(ult.damage - ult.extra, atk * 5.2 * 2.1488 * 2.4 * defToughness)
  near(ult.extra, atk * 0.4 * 1.76 * 2.4 * defToughness)
  const resisted = run({ ...config, enemyRes: 100 }, team, policy, 0, true).events.find(
    (e) => e.slot === 0 && e.action === '终结技',
  )!
  near(resisted.damage - resisted.extra, atk * 4 * 2.1488 * 2.4 * defToughness)
})

test('停云普攻触发受福者的雷伤，附伤归属和整场伤害守恒', () => {
  const result = replay(defaultConfig())
  const hit = result.events.find((e) => e.name === '停云' && e.action === '普攻')!
  assert.equal(hit.extraOwner, 0)
  assert.deepEqual(
    hit.segments!.map((r) => r.mult),
    [30, 70],
  )
  near(hit.extra, ((3361.56 * 0.6 * 1.1 * 2.4 * 100) / 210) * 0.9)
  near(hit.damage - hit.extra, ((2450 * 1.5 * 100) / 210) * 0.9)
  const byOwner = [0, 0, 0, 0]
  for (const e of result.events) {
    byOwner[e.slot] += e.damage - e.extra
    if (e.extraOwner !== null) byOwner[e.extraOwner] += e.extra
    else assert.equal(e.extra, 0)
    if (e.name === '停云' && e.action !== '普攻') assert.equal(e.extra, 0)
  }
  result.units.forEach((u, i) => near(u.damage, byOwner[i]))
  near(
    result.total,
    byOwner.reduce((a, b) => a + b, 0),
  )
})

test('丹恒普攻两段，战技四段，减速依据各段实际判定，期望伤害不改变状态转移', () => {
  const cfg = solo('', 135, { crit: 65, start: 70 })
  const basic = replay({ ...cfg, sp: 0 }).events[0]
  assert.deepEqual([basic.action, basic.hits], ['普攻', 2])
  const observed = new Set<boolean>()
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  for (let sample = 0; sample < 512; sample++) {
    const real = run(cfg, team, policy, sample, true).events
    const expected = run(cfg, team, policy, sample, true, true).events
    assert.equal(real[0].hits, 4)
    const hasSlow = real[0].crits > 0
    observed.add(hasSlow)
    assert.equal(expected[0].crits, real[0].crits)
    assert.equal(expected[1].action, '终结技')
    near(expected[1].damage, resolve(cfg.team[0]).atk * (hasSlow ? 5.2 : 4) * 1.224 * 1.35 * 0.45)
    assert.deepEqual(
      real.map((e) => [e.av, e.action, e.sp]),
      expected.map((e) => [e.av, e.action, e.sp]),
    )
  }
  assert.equal(observed.size, 2)
})

test('苍穹在丹恒从 138 加速到 160 时切换档位，已计入的 12% 不能重复相加', () => {
  const cfg = solo('311', 138)
  const baseline = resolve(cfg.team[0]).atk * 2.6 * (1 + 0.05 * 0.5) * 0.45
  const speeds = new Set<number>()
  for (let sample = 0; sample < 16; sample++) {
    const [first, second] = replay(cfg, sample, true).events
    near(first.damage, baseline * 1.344)
    speeds.add(second.speed)
    near(second.damage, baseline * (second.speed === 160 ? 1.404 : 1.344))
  }
  assert.deepEqual([...speeds].sort(), [138, 160])
})

test('符玄将暴击率从 58% 提至 70% 时，繁星对战技动态生效', () => {
  const cfg = solo('309', 120, { id: '1003', crit: 45 })
  const u = resolve(cfg.team[0])
  near(u.crit, 58)
  near(u.skillBonus, 0)
  cfg.team[1] = template('1208', 160)
  const himeko = replay(cfg, 0, true).events.find((e) => e.slot === 0)!
  near(himeko.damage, u.atk * 2 * 1.424 * 1.35 * 0.45)
})

test('单输出队剔除无效副攻开关，存在可消费战技点的副输出时保留', () => {
  const team = defaultConfig().team.map(resolve)
  const controls = candidates(team, true)
  assert.equal(controls.length, 6)
  assert.ok(controls.every((c) => !c.secondary))
  assert.equal(candidates(team, false).length, 1)
  assert.equal(candidates(solo('', 120).team.map(resolve), true).length, 1)
  team[3] = resolve(template('1003'))
  assert.ok(candidates(team, true).some((c) => c.secondary))
})

test('临时加速跨过 120 时重新判断太空站与仙舟，翁瓦克不重复触发', () => {
  for (const planar of ['301', '302', '308']) {
    const cfg = solo(planar, 119)
    cfg.team[1] = { ...template('1009', 60), start: 100 }
    const u = resolve(cfg.team[0])
    const event = replay(cfg, 0, true).events.find((e) => e.slot === 0)!
    near(event.av, 10000 / 169)
    const dynamic = planar === '301' ? 0.12 : planar === '302' ? 0.08 : 0
    // 艾丝妲终结技指向全队，丹恒首次攻击触发天赋风穿。
    near(event.damage, (u.atk + u.baseAtk * dynamic) * 2.6 * 1.224 * 1.025 * 0.45 * 1.36)
  }
})

test('星体差分机仅首次攻击加暴击率，停转在达到 50% 后仅增强终结技', () => {
  const cfg = solo('305', 120, { cd: 54, start: 70 })
  const u = resolve(cfg.team[0])
  near(u.cd, 120)
  const [opening, next] = replay(cfg, 0, true).events
  near(opening.damage, u.atk * 2.6 * 1.224 * (1 + 0.65 * 1.2) * 0.45)
  near(next.damage, u.atk * (opening.crits ? 5.2 : 4) * 1.224 * (1 + 0.05 * 1.2) * 0.45)

  const alt = solo('306', 120, { id: '1003', crit: 25, start: 80 })
  alt.team[1] = template('1208', 160)
  const himeko = resolve(alt.team[0])
  near(himeko.crit, 38)
  const [skill, ult] = replay(alt, 0, true).events.filter((e) => e.slot === 0)
  near(skill.damage, himeko.atk * 2 * 1.224 * 1.25 * 0.45)
  near(ult.damage, himeko.atk * 2.3 * 1.374 * 1.25 * 0.45)
})

test('智能候选含拟合自动基线，选中后精确复用战技点和终结技规则', () => {
  const cfg = defaultConfig()
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  assert.equal(policy.count, 7)
  assert.equal(policy.autoBase, true)
  const auto: Config = { ...cfg, strategy: 'auto' }
  const baseline = optimize(auto, team)
  assert.equal(baseline.autoBase, false)
  for (const sample of [0, 1, 23]) {
    assert.deepEqual(run(cfg, team, policy, sample, true), run(auto, team, baseline, sample, true))
  }
})
