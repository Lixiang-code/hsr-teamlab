import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chars,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates, type Policy } from '../src/engine/strategy'
import { scenarios } from '../src/engine/presets'
import {
  auto3Bank,
  auto3Care,
  auto3Poem,
  auto3Recipient,
  auto3Skill,
  auto3Target,
} from '../src/engine/auto3'
import { autoCarry, autoUltOrder } from '../src/engine/auto'
import { EncounterState } from '../src/engine/encounter'

const quiet = ['1105', '1110', '1211']
function scene(ids: string[], sp = 3, techniques: string[] = [], n = 1, cycles = 2): Config {
  const team = ids.map((id, i) => ({
    ...template(id, i === 0 ? 125 : 1),
    cone: '',
    atk: 2200,
    hp: 6400,
    def: 1800,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    start: 0,
  }))
  const config: Config = {
    ...defaultConfig(),
    team,
    sp,
    seed: 322,
    samples: 1,
    cycles,
    strategy: 'auto',
    enemyLevel: 80,
    enemySpd: 1,
    encounter: {
      ...defaultEncounter(),
      hp: 1e7,
      rawDamage: 0,
      weaknesses: [],
      toughness: 800,
      techniques,
    },
  }
  if (n > 1)
    config.encounter!.enemies = Array.from({ length: n }, (_, idx) => ({
      hp: 1e7,
      toughness: 800,
      spd: 1,
      rawDamage: 0,
      weaknesses: [],
      rank: idx ? 'normal' : 'elite',
    }))
  return config
}
const group = (...ids: string[]) =>
  ids.map((id) => resolve({ ...template(id, 100), atk: 2000, hp: 6000, cone: '' }))
const preset = (key: string) => structuredClone(scenarios.find((x) => x.key === key)!.config)
const policy: Policy = { carry: 0, reserve: 0, secondary: true, savePull: false }
function trace(c: Config, p?: Policy) {
  const cfg = configSchema.parse(c),
    team = cfg.team.map(resolve),
    strategy = p ?? candidates(team, false)[0]
  const r = run(cfg, team, strategy, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(cfg, team, strategy, 0, false))
  return r.events
}
const choices = (c: Config, p?: Policy) => trace(c, p).filter((e) => e.decision)
test('18 个角色形态均检查零战技点和无外力首动，血仇免点，特殊普攻不能被点数覆盖', () => {
  const units = chars.filter((c) => c.release.startsWith('3.'))
  assert.equal(units.length, 18)
  for (const c of units) {
    const [u] = group(c.id)
    assert.equal(auto3Skill(u, 0, true, {}).skill, ['1404', '1407', '1413'].includes(c.id), c.name)
    const e = choices(scene([u.id, ...quiet], 5))[0]
    assert.equal(e.decision!.method, 'auto')
    assert.ok(e.decision!.beforeSP >= 0 && e.sp >= 0)
  }
  assert.equal(auto3Skill(group('1404')[0], 0, false, { feud: true }).skill, true)
  for (const id of ['1402', '8007', '1014', '1415'])
    assert.equal(auto3Skill(group(id)[0], 5, true, { memo: true, enhanced: true }).skill, false)
})
test('万敌、遐蝶与长夜月的战技消耗生命，零点和生存位预留均不阻止施放', () => {
  for (const id of ['1404', '1407', '1413']) {
    const u = group(id)[0]
    assert.equal(auto3Skill(u, 1, false, { reserveHeal: true }).skill, true)
    for (const sp of [0, 1]) {
      const c = scene([id, ...quiet], sp)
      const e = choices(c)[0]
      assert.equal(e.decision!.kind, 'skill', u.c.name)
      assert.equal(e.sp, sp, u.c.name)
      assert.ok(e.frame!.hp[0] < e.frame!.maxHP[0], u.c.name)
    }
  }
})
test('那刻夏单智识用最后一点，双智识到三点才开战技。智能候选与自动回退整场分离', () => {
  const single = scene(['1405', ...quiet], 1)
  assert.equal(choices(single)[0].action, '战技')
  const c = scene(['1405', '1401', '1110', '1211'], 2),
    auto = choices(c)
  assert.deepEqual(
    auto.slice(0, 2).map((e) => [e.action, e.decision!.beforeSP]),
    [
      ['普攻', 2],
      ['战技', 3],
    ],
  )
  const smart = { ...c, strategy: 'smart' as const }
  assert.equal(choices(smart, policy)[0].action, '战技')
  assert.deepEqual(choices(smart, { ...policy, autoBase: true }), auto)
})
test('万敌优先侧边精英，普通扩散选中间，大黑塔强化战技优先最高解读，指定集火优先', () => {
  const c = scene(['1404', ...quiet], 3, [], 3)
  assert.equal(choices(c)[0].targets![0].index, 0)
  const f = new EncounterState(c, c.team.map(resolve), 0)
  const ctx = {
    read: (j: number) => (j === 2 ? 42 : 1),
    weak: (j: number) => (j === 0 ? 5 : 1),
    patron: 2,
    linked: true,
    inspiration: 1,
  }
  assert.equal(auto3Target(f, '1401', 'skill', ctx), 2)
  assert.equal(auto3Target(f, '1401', 'skill', { ...ctx, inspiration: 0 }), 1)
  assert.equal(auto3Target(f, '1402', 'basic', ctx), 1)
  assert.equal(auto3Target(f, '1405', 'skill', ctx), 0)
  assert.equal(auto3Target(f, '1406', 'basic', ctx), 2)
  f.foes[2].hp = f.foes[2].target.hp * 0.4
  assert.equal(auto3Target(f, '1015', 'ult', ctx), 2)
  f.target.priority = 'center'
  assert.equal(auto3Target(f, '1404', 'skill', ctx), undefined)
  c.encounter!.priority = 'center'
  assert.equal(choices(c)[0].targets![0].index, 1)
})
test('丹恒·腾荒优先给卡芙卡而非更高攻击的海瑟音，自动补盾以同袍、护盾与三点门槛判断', () => {
  const c = scene(['1414', '1410', '1005', '1202'], 1, ['1414'])
  c.team[1].atk = 3800
  const auto = choices(c)
  assert.equal(auto[0].action, '普攻')
  assert.equal(auto[0].decision!.beforeSP, 2)
  assert.equal(auto[1].target, '卡芙卡')
  assert.equal(auto[1].decision!.beforeSP, 3)
  const u = c.team.map(resolve)
  assert.equal(auto3Recipient(u, 0, [1, 3], 2), 1)
  assert.equal(auto3Skill(u[0], 1, false, { companion: true, missingShield: true }).skill, true)
  assert.equal(auto3Skill(u[0], 1, false, { companion: false }).skill, true)
  assert.equal(auto3Skill(u[0], 2, true, { companion: true, missingShield: false }).skill, false)
})
test('大丽花无结界优先用技，结界中单敌普攻，多敌在三点和两点之间切换', () => {
  const c = scene(['1321', ...quiet], 1)
  assert.equal(choices(c)[0].action, '战技')
  const one = choices(scene(['1321', ...quiet], 4, ['1321']))
  assert.deepEqual(
    one.slice(0, 3).map((e) => e.action),
    ['普攻', '普攻', '战技'],
  )
  const many = choices(scene(['1321', ...quiet], 4, ['1321'], 2))
  assert.deepEqual(
    many.slice(0, 3).map((e) => e.action),
    ['战技', '战技', '普攻'],
  )
})
test('刻律德菈已有军功仍可用最后一点，星期日给已有衣匠的阿格莱雅不预留消耗', () => {
  const grant = choices(scene(['1412', '1401', '1110', '1211'], 1, ['1412']))[0]
  assert.deepEqual([grant.action, grant.target, grant.sp], ['战技', '大黑塔', 0])
  const c = scene(['1313', '1402', '1110', '1211'], 1, ['1402'])
  const find = () => choices(c).find((e) => e.slot === 0)!
  assert.equal(find().action, '战技')
  assert.equal(find().target, '阿格莱雅')
  c.encounter!.techniques = []
  assert.equal(find().action, '普攻')
})
test('Archer 暂按六点开启连射，第一发后不再检查储备门槛，缺点时普攻', () => {
  const c = scene(['1015', ...quiet], 5)
  const auto = choices(c)
  assert.deepEqual(
    auto.slice(0, 4).map((e) => [e.action, e.sp]),
    [
      ['普攻', 6],
      ['战技', 4],
      ['战技', 2],
      ['战技', 0],
    ],
  )
  assert.equal(auto[1].av, auto[3].av)
  const smart = choices({ ...c, strategy: 'smart' }, policy)
  assert.equal(smart[0].action, '战技')
  const u = group('1015')[0]
  assert.equal(auto3Skill(u, 4, true, { limit: 4 }).skill, true)
  assert.equal(auto3Skill(u, 1, true, { limit: 1 }).skill, false)
})
test('Archer 队辅助在拟合储备线下普攻，达到七点恢复技能判断，免费技能不受影响', () => {
  for (const id of ['1306', '1313', '8007', '1409']) {
    const c = scene([id, '1015', '1110', '1211'], 5)
    const first = choices(c)[0]
    assert.match(first.reason, /Archer/)
    assert.equal(first.action, '普攻')
    c.sp = 7
    assert.equal(choices(c)[0].action, '战技')
  }
  assert.equal(auto3Bank('1306', 3, 9, 0), false)
  assert.equal(auto3Bank('1306', 3, 9, 1), true)
})
test('遐蝶在场时六名单体治疗者可对满血遐蝶施放战技，半血急救和不可选目标优先', () => {
  for (const id of ['1105', '1110', '1203', '1217', '1211', '1301']) {
    const c = scene([id, '1407', '1408', '1215'])
    const first = choices(c)[0]
    assert.deepEqual([first.action, first.target], ['战技', '遐蝶'])
    const f = new EncounterState(c, c.team.map(resolve), 0)
    f.life.hp[3] = f.life.max[3] * 0.5
    assert.equal(auto3Care(f, 0), -1)
    f.life.hp[3] = 0
    assert.equal(auto3Care(f, 0), 1)
    f.life.hp[1] = 0
    assert.equal(auto3Care(f, 0), -1)
  }
})
test('迷迷在长夜月和遐蝶中优先声援遐蝶，受益人退场后重选。风堇可作为单体拉条对象', () => {
  const u = group('8007', '1413', '1407', '1409')
  u[1].atk = 5000
  assert.equal(auto3Recipient(u, 0, [1, 2, 3], 1), 2)
  assert.equal(auto3Recipient(u, 0, [1, 3], 2), 1)
  assert.equal(
    autoCarry(group('1313', '1409', '1105', '1001'), 0, () => true),
    1,
  )
  const t = group('1202', '1408', '1415', '1407')
  assert.equal(
    autoCarry(t, 0, () => true, 1, 'ult'),
    -1,
  )
})
test('白厄有 12 火种时等待昔涟赠诗。智能候选可立即变身', () => {
  const c = scene(['1408', '1415', '1202', '1211'], 5, [], 1, 7)
  c.team[0].eidolon = 6
  c.team[1].spd = 90
  c.team[1].eidolon = 2
  const events = trace(c),
    white = events.find((e) => e.slot === 0 && e.action === '终结技')!
  const poem = events.find((e) => e.action === '德谬歌 · 赠诗')!
  assert.equal(poem.target, '白厄')
  assert.equal(white.av, poem.av)
  assert.ok(events.some((e) => e.slot === 0 && e.energy === 12 && e.av < white.av))
  const firstSmart = trace({ ...c, strategy: 'smart' }, policy).find(
    (e) => e.slot === 0 && e.action === '终结技',
  )!
  assert.ok(firstSmart.av < white.av)
})
test('白厄变身后优先支柱，毁伤不足时双目标扩散，三目标反击', () => {
  for (const n of [2, 3]) {
    const c = scene(['1408', ...quiet], 5, [], n, 8)
    c.team[0].eidolon = 6
    const actions = trace(c).filter((e) => e.name === '白厄' && /支柱|创生|灾厄/.test(e.action))
    assert.match(actions[0].action, /支柱/)
    assert.match(actions[1].action, n === 2 ? /创生/ : /灾厄/)
  }
})
test('四记忆自动只赠诗遐蝶、长夜月，此后主动花与箭，真我另行排队', () => {
  const c = preset('memoria'),
    events = trace(c)
  const gifts = events.filter((e) => e.action === '德谬歌 · 赠诗')
  assert.deepEqual(
    gifts.map((e) => e.target),
    ['遐蝶', '长夜月'],
  )
  assert.equal(gifts[0].av, gifts[1].av)
  const activeArrow = events.findIndex((e) => e.action === '德谬歌 · 花与箭')
  assert.ok(activeArrow > events.indexOf(gifts[1]))
  assert.ok(events.some((e) => e.action === '德谬歌 · 花与箭（真我）'))
  const first = events.findIndex((e) => e.name === '昔涟' && e.action === '终结技')
  const simultaneous = events
    .slice(first)
    .filter((e) => e.av === events[first].av && e.action === '终结技')
  assert.deepEqual(
    simultaneous.slice(0, 5).map((e) => e.name),
    ['昔涟', '风堇', '遐蝶', '长夜月', '昔涟'],
  )
})
test('非黄金裔主输出在同点重复收到德谬歌赐福，已有增益并不挡住刷新', () => {
  const c = scene(['1415', '1401', '1202', '1211'], 5, [], 1, 5)
  c.team[0].eidolon = 2
  c.team.forEach((u) => (u.spd = 151))
  const gifts = trace(c).filter((e) => e.action === '德谬歌 · 赠诗')
  assert.ok(gifts.length >= 2)
  assert.ok(gifts.every((e) => e.target === '大黑塔'))
  assert.equal(gifts[0].av, gifts[1].av)
  const u = group('1415', '1401', '1408', '1409')
  assert.equal(
    auto3Poem(u, [1, 2, 3], new Set(['1408', '1409']), new Set(), 1, () => false),
    2,
  )
})
test('昔涟在首大前后采用不同优先级，混合队缇宝先于输出，智能排序不随赠诗发生改变', () => {
  const u = group('1408', '1415', '1403', '1405')
  assert.deepEqual(autoUltOrder(u, false, false), [2, 3, 0, 1])
  assert.deepEqual(autoUltOrder(u, false, true), [1, 2, 3, 0])
  assert.deepEqual(autoUltOrder(u, true, true), autoUltOrder(u, true, false))
  assert.deepEqual(autoUltOrder(group('1321', '8005', '1225', '1303')), [3, 2, 1, 0])
})

test('海洋之诗优先给海瑟音，昔涟强化普攻只按命中目标触发物理结界，德谬歌不触发', () => {
  for (const n of [1, 3]) {
    const c = scene(['1415', '1410', '1005', '1307'], 5, [], n, 4)
    c.team.forEach((u, i) => (u.spd = 170 - i * 10))
    c.team[0].eidolon = 2
    for (const oceanPerHit of [false, true]) {
      c.encounter!.rules = { oceanPerHit }
      const events = trace(c)
      const gifts = events.filter((e) => e.action === '德谬歌 · 赠诗')
      assert.equal(gifts[0].target, '海瑟音')
      const attacks = events.filter((e) => e.name === '昔涟' && e.action === '强化普攻')
      assert.ok(attacks.length > 1)
      assert.ok(events.some((e) => e.action.includes('花与箭')))
      const ticks = events.filter((e) => e.action === '持续伤害' && e.reason.includes('昔涟'))
      assert.ok(
        ticks.every(
          (e) =>
            e.name === '海瑟音' &&
            e.reason.includes('结界 · 昔涟强化普攻') &&
            e.damage > 0 &&
            attacks.some((a) => a.av === e.av),
        ),
      )
      const count = oceanPerHit ? (n === 1 ? 3 : 7) : n
      for (const a of attacks) assert.equal(ticks.filter((t) => t.av === a.av).length, count)
    }
  }
})

test('未赠海洋之诗时强化普攻不触发，停云和龙灵仅在伤害归属昔涟时联动', () => {
  const c = scene(['1415', '1410', '1401', '1202'], 5, [], 1, 4)
  c.team.forEach((u, i) => (u.spd = 170 - i * 10))
  c.team[0].eidolon = 2
  c.team[0].atk = 5000
  const absent = trace(c)
  assert.ok(absent.some((e) => e.name === '昔涟' && e.action === '强化普攻'))
  assert.ok(!absent.some((e) => e.action === '德谬歌 · 赠诗' && e.target === '海瑟音'))
  assert.ok(!absent.some((e) => e.reason.includes('结界 · 昔涟')))
  const d = scene(['1415', '1410', '1202', '1414'], 5, [], 1, 4)
  d.team.forEach((u, i) => (u.spd = 170 - i * 10))
  d.team[0].eidolon = 2
  d.team[0].atk = 5000
  const auto = trace(d)
  assert.ok(auto.some((e) => e.reason.includes('结界 · 昔涟强化普攻')))
  assert.ok(!auto.some((e) => e.reason.includes('结界 · 昔涟 ·')))
  d.strategy = 'smart'
  const smart = trace(d, policy)
  for (const source of ['停云赐福', '龙灵同袍'])
    assert.ok(
      smart.some(
        (e) => e.reason.includes('结界 · 昔涟 · ' + source) && e.name === '海瑟音' && e.damage > 0,
      ),
    )
})

test('昔涟逐段触发结界时按各段削韧后的状态计伤，按目标触发时仍只结算一次', () => {
  const c = scene(['1415', '1410', '1005', '1307'], 5, [], 1, 4)
  c.team.forEach((u, i) => (u.spd = 170 - i * 10))
  c.team[0].eidolon = 2
  Object.assign(c.encounter!, { toughness: 46, weaknesses: ['冰'] })
  for (const oceanPerHit of [true, false]) {
    c.encounter!.rules = { oceanPerHit }
    const events = trace(c)
    const attack = events.find((e) => e.name === '昔涟' && e.action === '强化普攻')!
    assert.deepEqual(
      attack.segments!.map((s) => Math.round(s.after!)),
      [1, 0, 0],
    )
    const ticks = events.filter((e) => e.av === attack.av && e.reason.includes('结界 · 昔涟强化普攻'))
    assert.equal(ticks.length, oceanPerHit ? 3 : 1)
    if (oceanPerHit) {
      assert.ok(Math.abs(ticks[0].damage - ticks[1].damage * 0.9) < 1e-6)
      assert.equal(ticks[1].damage, ticks[2].damage)
    } else assert.equal(Math.round(ticks[0].damage), 3972)
  }
})
