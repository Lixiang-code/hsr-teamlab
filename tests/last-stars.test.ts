import test from 'node:test'
import assert from 'node:assert/strict'
import {
  alternateRule,
  assumptions,
  primaryRule,
  ruleApplies,
  type Rules,
} from '../src/engine/assumptions'
import {
  configSchema,
  defaultConfig,
  template,
  resolve,
  type Member,
  type Config,
  type Encounter,
} from '../src/engine/model'
import { starNotes } from '../src/engine/starNotes'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { Survival } from '../src/engine/survival'

const near = (a: number, b: number) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-6, '计算值 ' + a + '，预期 ' + b)
const actor = (id: string, eidolon = 0, m: Partial<Member> = {}): Member => ({
  ...template(id, 1),
  hp: 10000,
  def: 1000,
  atk: 1000,
  bonus: 0,
  crit: 0,
  cd: 0,
  cone: '',
  start: 0,
  err: 100,
  res: 0,
  heal: 0,
  eidolon,
  ...m,
})
function config(
  id: string,
  eidolon: number,
  extra: Partial<Member> = {},
  field: Partial<Encounter> = {},
): Config {
  const bench = ['1105', '1211', '1110', '1104'].filter((x) => x !== id).slice(0, 3)
  return configSchema.parse({
    ...defaultConfig(),
    cycles: 1,
    strategy: 'auto',
    samples: 1,
    enemyLevel: 80,
    enemySpd: 1,
    sp: 5,
    team: [actor(id, eidolon, { spd: 100, ...extra }), ...bench.map((c) => actor(c))],
    encounter: { hp: 1e6, toughness: 400, weaknesses: [], rawDamage: 0, hitEnergy: 0, ...field },
  })
}
function play(c: Config, rules?: Rules, index = 0) {
  const cfg = configSchema.parse({ ...c, encounter: { ...c.encounter, rules } })
  const team = cfg.team.map(resolve)
  const p = candidates(team, false)[0]
  const v = run(cfg, team, p, index, true)
  assert.deepEqual({ ...v, events: [], timeline: [] }, run(cfg, team, p, index, false))
  return v
}
const enemies = (count: number, weaknesses: Encounter['weaknesses'] = []) =>
  Array.from({ length: count }, () => ({ hp: 1e6, spd: 1, toughness: 900, rawDamage: 0, weaknesses }))
function party(team: Member[], rules: Rules = {}) {
  const s = new Survival(team.map(resolve), 111, 0)
  s.rules = rules
  s.open()
  return s
}

test('第一批的 13 个星魂边界各有默认规则，十个开关覆盖 12 阶，希儿六魂按击杀来源单独对照', () => {
  const first = assumptions.filter(
    (x) =>
      x.requires.length > 0 &&
      x.requires.every(([id, rank]) => rank > 0 && !id.startsWith('15') && id !== '8009'),
  )
  assert.equal(first.length, 10)
  const pairs = first.flatMap((x) => x.requires.map(([id, e]) => id + '-' + e)).sort()
  assert.deepEqual(pairs, [
    '1102-2',
    '1105-6',
    '1206-6',
    '1208-2',
    '1211-4',
    '1212-1',
    '1214-2',
    '1217-2',
    '1217-6',
    '8001-2',
    '8003-1',
    '8003-6',
  ])
  const uncertain = ['8001-2', '8003-1', '8003-6', '1214-2', '1102-6']
  for (const item of [...pairs, '1102-6']) {
    const [id, rank] = item.split('-')
    const current = starNotes[id][Number(rank) - 1]
    assert.ok(current.startsWith('已接入'), item)
    assert.equal(current.includes('待实测'), uncertain.includes(item), item)
  }
})

test('希儿 E2 两层各计三回合，先取得的一层到期时少 28.75 速度', () => {
  const c = config('1102', 2)
  c.sp = 2
  c.cycles = 4
  const turns = (rules?: Rules) =>
    play(c, rules).events.filter((e) => e.action === '战技' || e.action === '普攻')
  const normal = turns(),
    shared = turns({ separateSeele: false })
  assert.deepEqual(normal, turns({ separateSeele: true }))
  // 两次战技、一次普攻、一次战技补最早到期层、一次普攻。第二层先到期。
  assert.deepEqual(
    normal.slice(0, 6).map((e) => e.speed),
    [100, 128.75, 157.5, 157.5, 157.5, 128.75],
  )
  near(shared[5].speed, 157.5)
  near(normal[5].av - normal[4].av, 8000 / 128.75)
  near(shared[5].av - shared[4].av, 8000 / 157.5)
  assert.equal(primaryRule('separateSeele', c.team), true)
})

test('素裳 E6 开场层与第一回合击破层分别计两个回合', () => {
  const c = config('1206', 6, {}, { toughness: 10, weaknesses: ['物理'] })
  c.cycles = 3
  const base = play(c).events
  const shared = play(c, { separateSushang: false }).events
  assert.deepEqual(base, play(c, { separateSushang: true }).events)
  const n = 107 * 0.21
  for (const [k, stacks] of [1, 2, 1, 0].entries()) near(base[k].speed, 100 + stacks * n)
  near(shared[2].speed, 100 + 2 * n)
  near(base[2].av - base[1].av, 8500 / (100 + n))
  near(shared[2].av - shared[1].av, 8500 / (100 + 2 * n))
})

function critPair(
  c: Config,
  key: 'jingliuSharedCrit' | 'natashaSharedCrit',
  base: number,
  critBonus: number,
) {
  const combinations = new Set<string>()
  for (let n = 0; n < 64; n++) {
    const a = play(c, undefined, n).events[0],
      b = play(c, { [key]: true }, n).events[0]
    const hit = a.segments![0]
    assert.deepEqual(a.segments, b.segments)
    const add = a.additions![0].damage
    const bonusCrit = add > base + 1e-6
    combinations.add(Number(hit.crit) + '-' + Number(bonusCrit))
    near(add, base * (1 + (bonusCrit ? critBonus : 0)))
    near(b.additions![0].damage, base * (1 + (hit.crit ? critBonus : 0)))
    near(a.energy, b.energy)
    near(a.sp, b.sp)
    near(a.frame!.toughness, b.frame!.toughness)
  }
  assert.deepEqual([...combinations].sort(), ['0-0', '0-1', '1-0', '1-1'])
}

test('娜塔莎 E6 普攻和 40% 生命附伤单独判暴，共享开关只改变附伤的暴击结果', () => {
  const c = config('1105', 6, { crit: 50, cd: 100, hp: 5000 })
  critPair(c, 'natashaSharedCrit', 5000 * 0.4 * 0.45, 1)
})

test('镜流 E1 主目标额外冰伤独立判暴，首段共享对照保留 36% 暴伤', () => {
  const c = config('1212', 1, { start: 100, spd: 1, crit: 50 }, { enemies: enemies(3) })
  critPair(c, 'jingliuSharedCrit', 10000 * 0.8 * 0.45, 0.36)
})

test('白露 E4 在满血时每次弹射也计层，三次治疗增伤 30%，有效治疗仍为零', () => {
  for (const effectiveHeal of [undefined, true]) {
    const s = party([actor('1211', 4)], effectiveHeal ? { effectiveHeal } : {})
    const before = s.hp[0]
    near(s.cast(0, 'skill', 0), 0)
    near(s.healed, 0)
    near(s.fraction(0), 1)
    assert.ok(s.hp[0] >= before)
    near(s.star(0).bonus, effectiveHeal ? 0 : 30)
    s.lose(0, 1)
    near(s.cast(0, 'skill', 0), 1)
    near(s.star(0).bonus, effectiveHeal ? 10 : 30)
  }
})

test('藿藿 E6 满血治疗仍给受益者两回合增伤，实际补血后两种口径一致', () => {
  for (const effectiveHeal of [undefined, true]) {
    const s = party([actor('1217', 6), actor('1002')], effectiveHeal ? { effectiveHeal } : {})
    near(s.cast(0, 'skill', 1), 0)
    near(s.star(1).bonus, effectiveHeal ? 0 : 50)
    s.lose(1, 1)
    near(s.start(1), 1)
    near(s.star(1).bonus, 50)
    near(s.healed, 1)
  }
})

function rescue(roster: Member[], rules?: Rules) {
  const life = party(roster, rules)
  life.technique(roster.findIndex((u) => u.id === '1208'))
  life.hooks.canAct = () => false
  const trigger = () => life.strikeBatch(2, { kind: 'aoe', raw: 100000, hits: [1, 1] }, 80)
  trigger()
  const first = life.hp.map((_, i) => life.fraction(i))
  trigger()
  return { first, alive: life.hp.filter((v) => v > 0).length }
}

test('符玄 E2 在藿藿之前时先用一次穷观阵保全整招，交换优先级后消耗禳命', () => {
  const team = [actor('1208', 2), actor('1002'), actor('1003'), actor('1217', 2)]
  const primary = rescue(team)
  assert.deepEqual(primary, { first: [0.7, 0.7, 0.7, 0.7], alive: 2 })
  assert.equal(primaryRule('huohuoFirst', team), false)
  assert.equal(alternateRule('huohuoFirst', { huohuoFirst: true }, team), true)
  assert.deepEqual(rescue(team, { huohuoFirst: true }), { first: [0.5, 0.7, 0.7, 0.5], alive: 0 })
})
test('藿藿 E2 换到符玄之前时默认先用禳命，两次机会耗尽后才由穷观阵救其他人', () => {
  const team = [actor('1217', 2), actor('1002'), actor('1003'), actor('1208', 2)]
  assert.deepEqual(rescue(team), { first: [0.5, 0.5, 0.7, 0.7], alive: 0 })
  assert.equal(primaryRule('huohuoFirst', team), true)
  assert.equal(alternateRule('huohuoFirst', { huohuoFirst: false }, team), true)
  assert.deepEqual(rescue(team, { huohuoFirst: false }), { first: [0.7, 0.7, 0.7, 0.7], alive: 2 })
})

test('存护开拓者 E1 防御附伤默认只计主目标，备选覆盖强化普攻两个邻位', () => {
  const c = config('8003', 1, { start: 100 }, { enemies: enemies(3), priority: 'center' })
  const first = (rules?: Rules) => play(c, rules).events.find((e) => e.action === '强化普攻')!
  const a = first(),
    b = first({ fireSplash: true })
  assert.deepEqual(a.segments, b.segments)
  assert.equal(a.additions!.length, 1)
  assert.equal(b.additions!.length, 3)
  near(a.additions![0].damage, 1000 * 0.5 * 0.45)
  near(b.damage - a.damage, 2 * 1000 * 0.5 * 0.45)
  assert.deepEqual(a.frame!.shield, b.frame!.shield)
})
test('存护开拓者 E6 面板先叠防再计算全队护盾，备选只改变本次护盾', () => {
  const c = config('8003', 6)
  const a = play(c).events[0],
    b = play(c, { shieldBeforeStack: true }).events[0]
  assert.equal(a.action, '强化普攻')
  near(a.damage, b.damage)
  const delta = resolve(c.team[0]).baseDef * 0.1 * 0.084
  for (let i = 0; i < 4; i++) {
    near(b.frame!.shield[i], 1000 * 0.084 + 116)
    near(a.frame!.shield[i] - b.frame!.shield[i], delta)
  }
})

test('毁灭开拓者 E2 两个弱点邻位默认只回复一次，备选每个实际命中的物理弱点各一次', () => {
  const rows = enemies(3, ['物理']).map((x, i) => ({
    ...x,
    spd: 200,
    rawDamage: 1000,
    weaknesses: i === 1 ? [] : x.weaknesses,
  }))
  const c = config('8001', 2, { spd: 125 }, { enemies: rows, priority: 'center' })
  const first = (index: number, rules?: Rules) =>
    play(c, rules, index).events.find((e) => e.slot === 0 && e.action === '战技')!
  let tested = 0
  for (let n = 0; n < 64 && tested < 4; n++) {
    const a = first(n)
    if (!a || a.frame!.healing !== 50 || a.frame!.hp[0] > 9950) continue
    const b = first(n, { trailblazerPerTarget: true })
    near(b.frame!.healing, 100)
    near(b.frame!.hp[0] - a.frame!.hp[0], 50)
    near(a.damage, b.damage)
    tested++
  }
  assert.equal(tested, 4)
})

test('雪衣 E2 默认整招回复一次，另可按实际落地的各段计算', () => {
  const c = config(
    '1214',
    6,
    { start: 100, spd: 125 },
    { toughness: 900, weaknesses: ['量子'], rawDamage: 4000 },
  )
  c.enemySpd = 280
  const follow = (index: number, rules?: Rules) =>
    play(c, rules, index).events.find((e) => e.action === '追加攻击')!
  let tested = 0
  for (let n = 0; n < 64 && tested < 4; n++) {
    const a = follow(n)
    if (!a || a.frame!.healing !== 500 || a.frame!.hp[0] > 9000) continue
    const b = follow(n, { xueyiPerHit: true })
    near(b.frame!.healing, 500 * a.hits)
    near(b.frame!.hp[0] - a.frame!.hp[0], 1000)
    near(a.damage, b.damage)
    tested++
  }
  assert.equal(tested, 4)
})

test('希儿 E6 与 E5 对照，队友收尾从零次变一次，本人收尾仍只有一次再现', () => {
  for (const e of [5, 6]) {
    const c = config('1102', e, { start: 100, spd: 1 }, { hp: 20000, targets: 2 })
    c.team[1] = actor('1002', 0, { atk: 20000, spd: 125 })
    const ally = play(c).events
    const extra = ally.filter((x) => x.reason.includes('再现'))
    assert.equal(extra.length, Number(e === 6))
    if (e === 6) near(extra[0].av, 80)
    const first = enemies(1)
    first[0].hp = 50
    const direct = config('1102', e, { start: 100, spd: 1 }, { waves: [first, enemies(1)] })
    const own = play(direct).events.filter((x) => x.reason.includes('再现'))
    assert.equal(own.length, 1)
    near(own[0].av, 0)
    assert.equal(own[0].frame!.wave, 2)
  }
})

test('海洋之诗分段对照仅限昔涟和海瑟音同时在队，默认逐目标', () => {
  const rule = assumptions.find((r) => r.key === 'oceanPerHit')!
  const pair = [{ id: '1410' }, { id: '1415' }]
  assert.ok(ruleApplies(rule, pair))
  for (const member of pair) assert.equal(ruleApplies(rule, [member]), false)
  assert.equal(primaryRule(rule.key, pair), false)
  assert.ok(alternateRule(rule.key, { oceanPerHit: true }, pair))
})
