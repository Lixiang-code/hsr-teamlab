import { EncounterState } from '../src/engine/encounter'
import { resolveGroup } from '../src/engine/targets'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chars,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
} from '../src/engine/model'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
import { scenarios } from '../src/engine/presets'
import { segments4 } from '../src/engine/segments4'
import type { FourthMove } from '../src/engine/planarcadia'
import { weights, knownCounts, lossWeights } from '../src/engine/weights'
import type { HitRecord } from '../src/engine/hits'

const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-5, '计算值 ' + x + '，预期 ' + y)
const sum = (n: number[]) => n.reduce((x, y) => x + y, 0)
const mult = (a: HitRecord[]) => a.map((x) => x.mult)
const loss = (a: HitRecord[]) => a.map((x) => x.before! - x.after!)
const check = (record: number[], expected: number[]) => {
  assert.equal(record.length, expected.length)
  expected.forEach((w, i) => near(record[i], w))
}
function sample(id: string, count = 1, rank = 0, seed = 0) {
  const preset = scenarios.find((x) => x.key === id)
  const empty = defaultConfig()
  const enemy = {
    hp: 20000000,
    toughness: 900,
    rawDamage: 0,
    weaknesses: ['物理', '火', '冰', '风', '量子', '虚数', '雷'],
  }
  const src = preset
    ? structuredClone(preset.config)
    : {
        ...empty,
        samples: 1,
        strategy: 'auto',
        cycles: 3,
        sp: 5,
        enemyLevel: 80,
        enemySpd: 1,
        team: [id, '1104', '1105', '1110'].map((key, j) => ({
          ...template(key, j ? 1 : 156),
          start: j ? 0 : 100,
          cone: '',
          err: 100,
          eidolon: rank,
          atk: 3100,
          crit: 0,
          cd: 0,
          hp: 8500,
          def: 2200,
          bonus: 0,
        })),
      }
  const cfg = configSchema.parse({
    ...src,
    encounter: {
      ...(preset?.config.encounter ?? defaultEncounter()),
      ...enemy,
      ...(count > 1
        ? { priority: 'center', enemies: Array.from({ length: count }, () => ({ ...enemy, spd: 1 })) }
        : {}),
    },
  })
  const team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  const report = run(cfg, team, policy, seed, true)
  assert.deepEqual({ ...report, events: [], timeline: [] }, run(cfg, team, policy, seed, false))
  near(report.total, sum(report.events.map((e) => e.damage)))
  return report.events
}
type Events = ReturnType<typeof sample>
const read = (events: Events, name: string, slot = 0) => {
  const e = events.find((x) => x.slot === slot && x.action === name)
  assert.ok(e, name)
  assert.ok(e.segments, name)
  assert.equal(e.segments.length, e.hits)
  return e.segments
}

test('4.x 静态权重与削韧各自归一，条件攻击和变长弹射单独拆分', () => {
  const roles = chars.filter((c) => c.release.startsWith('4.'))
  assert.equal(roles.length, 16)
  for (const u of roles)
    for (const t of [weights, lossWeights]) {
      for (const key of ['basic', 'skill', 'ult', 'follow'] as const) {
        const row = t[u.id]?.[key]
        if (!row) continue
        near(sum(row), 1)
        assert.equal(row.length, knownCounts[u.id][key], u.id + key)
      }
    }
  assert.equal(lossWeights['1504'].ult, undefined)
  assert.equal(lossWeights['1514'].skill, undefined)
})

test('火花欢愉技全体首击与二十段弹射，爻光五弹，开拓者末段才扣韧', () => {
  const events = sample('aha')
  const spar = read(events, '火花 · 欢愉技'),
    yao = read(events, '爻光 · 欢愉技', 1),
    trail = read(events, '欢愉开拓者 · 欢愉技', 2)
  check(mult(spar), [50, ...Array(20).fill(25)])
  check(loss(spar), [20 / 3, ...Array(20).fill(5 / 3)])
  check(loss(yao), [20, 5, 5, 5, 5, 5])
  check(loss(trail), [...Array(8).fill(0), 20])
  check(mult(trail), [...Array(8).fill(20), 60])
  const six = sample('1501', 1, 6)
  for (const e of six.filter((x) => x.action === '火花 · 欢愉技')) {
    const pts = e.frame!.elation!.spent!
    assert.equal(e.hits, 21 + Math.min(20, Math.floor(pts)))
  }
})
test('砂金·戏浪全押时热意增加的弹射保留独立倍率但不增加削韧', () => {
  for (const enemies of [1, 3]) {
    const hits = read(sample('1513', enemies), '砂金 · 欢愉技 · 全押')
    assert.ok(hits.length > enemies + 10)
    check(mult(hits.slice(0, enemies)), Array(enemies).fill(60))
    check(mult(hits.slice(enemies, enemies + 10)), Array(10).fill(18))
    near(sum(loss(hits)), 20 * enemies + 50)
    for (const x of hits.slice(enemies + 10)) {
      near(x.mult, 21)
      near(x.before!, x.after!)
    }
  }
})
test('不死途战技的基础二段与饲饵第三段分开，强化追击前十段才削韧和回能', () => {
  const events = sample('1504')
  const ultimate = read(events, '终结技'),
    skill = read(events, '饲饵 · 战技'),
    extra = read(events, '饲饵 · 强化追击')
  check(mult(ultimate), Array(20).fill(20))
  check(mult(skill), [120, 80, 100])
  check(loss(skill), [0, 20, 0])
  check(mult(extra).slice(0, 10), Array(10).fill(20))
  near(sum(loss(extra)), 5)
  const r: FourthMove = { mult: 600, tag: '强化追击', hits: [1 / 3, 1 / 3, 1 / 3] }
  segments4('1504', 'follow', r)
  assert.equal(r.hits!.length, 12)
  near(sum(r.hits!), 1)
  near(sum(r.lossSplit!), 1)
  assert.equal(r.energy, 5)
  assert.equal(r.toughness, 5)
  assert.deepEqual(r.lossSplit!.slice(-2), [0, 0])
})
test('绯英战技主目标二二二四，邻位各一段，按存活数增加终结技弹射', () => {
  for (const n of [1, 2, 3]) {
    const events = sample('1505', n)
    const skill = read(events, '战技'),
      ult = read(events, '终结技')
    check(mult(skill), [60, 60, 60, 120, ...Array(n - 1).fill(150)])
    near(sum(loss(skill)), 20 + 10 * (n - 1))
    assert.equal(ult.length, n + [9, 7, 6][n - 1])
    near(sum(loss(ult)), 20 * n + 5 * [9, 7, 6][n - 1])
  }
})
test('银狼每次大剑合计一次补给，内部五段各自判暴并在最后一次命中后结算真伤', () => {
  let seen = 0
  for (const enemies of [1, 3]) {
    const events = sample('silver999', enemies)
    const series = events.filter(
      (x) => x.action.includes('百段弹射') && x.segments!.some((y) => y.step?.includes('大剑')),
    )
    for (const e of series) {
      const hits = e.segments!
      if (hits.some((x) => x.before === 0)) continue
      near(sum(loss(hits)), 50)
      let ordinary = 0
      for (let k = 0; k < hits.length; k++) {
        if (hits[k].step?.startsWith('隐藏分')) ordinary++
        if (!hits[k].step?.startsWith('补给 · 大剑 1/5')) continue
        assert.ok([33, 66, 100].includes(ordinary))
        const swords = hits.slice(k, k + 5 * enemies)
        assert.equal(swords.length, 5 * enemies)
        for (let n = 0; n < swords.length; n++) {
          const part = 1 + Math.floor(n / enemies)
          assert.ok(swords[n].step?.includes('大剑 ' + part + '/5'))
          near(swords[n].mult, swords[0].mult)
        }
        near(sum(loss(swords)), 10)
        const payments = swords.filter((x) => x.modifiers?.some((label) => label.includes('大剑真伤')))
        assert.equal(payments.length, 1)
        assert.match(payments[0].step!, /5\/5/)
        seen++
        k += swords.length - 1
      }
    }
  }
  assert.ok(seen > 0)
})
test('宝石强化战技的群攻先分四段，再弹射。单体与三敌时弹射数相同', () => {
  const single = read(sample('1508'), '第二魔法实验')
  const wide = read(sample('1508', 3), '第二魔法实验')
  assert.equal(single.length + 8, wide.length)
  check(mult(single.slice(0, 4)), [22.5, 22.5, 22.5, 22.5])
  check(mult(wide.slice(0, 12)), Array(12).fill(22.5))
  check(mult(wide.slice(12)), mult(single.slice(4)))
  near(sum(loss(single)), 20 + (single.length - 4) * 2)
  near(sum(loss(wide)), sum(loss(single)) + 40)
})
test('两组连携由实际攻击者取分段。每方各削十，双方共削二十', () => {
  for (const [key, label, ids, factors] of [
    [
      'gem',
      '宝石 · 连携追击',
      ['Archer', '远坂凛'],
      [
        [75, 75, 75, 75],
        [60, 60, 60, 60, 60],
      ],
    ],
    ['kings', '王者 · 连携追击', ['Saber', '吉尔伽美什'], [[600], [72, 72, 72, 184]]],
  ] as const) {
    const duo = sample(key)
      .filter((e) => e.action === label)
      .slice(0, 2)
    assert.deepEqual(
      duo.map((e) => e.name),
      ids,
    )
    near(duo[0].av, duo[1].av)
    for (const [i, e] of duo.entries()) {
      check(mult(e.segments!), [...factors[i]])
      near(sum(loss(e.segments!)), 10)
    }
  }
})
test('晴空乐手独立行动基础回能二十，艾莲和耀嘉音零号连线保留两人的分段', () => {
  const r: FourthMove = { tag: '乐手', music: true, energy: 0, flat: 1000 }
  segments4('1512', 'skill', r)
  assert.equal(r.energy, 20)
  assert.equal(r.toughness, 10)
  const zero = sample('zero')
  check(mult(read(zero, '零号连线 · 高歌', 1)), [48, 48, 64])
  check(mult(read(zero, '零号连线 · 冰海潜游式')), [120, 280, 200, 200, 200])
  check(mult(read(zero, '鲨牙布 · 追击')), [...Array(8).fill(30), 360])
  check(mult(read(zero, '战技')), [40, 40, 40, 40, 240])
})
test('艾莲五敌强普弹射优先主目标及其相邻者，不误选外侧两名', () => {
  const r = read(sample('zero', 5), '零号连线 · 冰海潜游式')
  assert.equal(r.length, 9)
  const slots = new Set(r.slice(0, 6).map((x) => x.target))
  assert.equal(slots.size, 3)
  assert.ok(r.slice(6).every((x) => slots.has(x.target)))
  near(sum(loss(r)), 40)
})

test('不死途强化追击首段击杀不补发普通追击，婪酣逐段转向剩余低血目标', () => {
  const c = configSchema.parse({
    ...defaultConfig(),
    strategy: 'auto',
    samples: 1,
    team: ['1504', '1104', '1105', '1110'].map((k) => template(k)),
    encounter: {
      ...defaultEncounter(),
      enemies: [100, 15000, 300].map((hp) => ({
        hp,
        toughness: 90,
        spd: 100,
        rawDamage: 0,
        weaknesses: ['雷'],
      })),
    },
  })
  const team = c.team.map(resolve),
    f = new EncounterState(c, team, 0)
  const m: FourthMove = { tag: '强化追击', actual: 'follow', mult: 600, hits: [1 / 3, 1 / 3, 1 / 3] }
  segments4('1504', 'follow', m, 3)
  const a = resolveGroup(
    {
      id: '1504',
      slot: 0,
      action: 'follow',
      element: '雷',
      seed: 0,
      sample: 0,
      ordinal: 0,
      trace: true,
      expectation: false,
      av: 0,
      teamLevel: 80,
      enemyLevel: 80,
      fixedBroken: false,
      shred: 0,
      resistance: 0,
      vulnerability: 0,
      raw: 30000,
      mult: 600,
      atk: 5000,
      bonus: 0,
      rate: 0,
      cd: 0,
      breakEffect: 0,
      efficiency: 0,
      weights: m.hits,
      lossSplit: m.lossSplit,
      toughness: m.toughness,
    },
    f,
    '强化追击',
    '饲饵',
    { focus: (j) => f.select(j), slow: () => false, before: (q) => q },
  )
  assert.deepEqual(
    a.segments!.map((x) => x.target),
    [1, 3, 2],
  )
  check(mult(a.segments!), [20, 200, 200])
  near(sum(loss(a.segments!)), 0)
})
test('千冶·刃强化普攻五段，普攻、欢愉主和爻光的普通行动分段互不混用', () => {
  const blade: FourthMove = { boosted: true, mult: 100 }
  segments4('1507', 'basic', blade)
  check(blade.hits!, Array(5).fill(0.2))
  const yao = sample('1502', 3)
  const hits = read(yao, '普攻')
  check(mult(hits.slice(0, 4)), Array(4).fill(22.5))
  near(sum(loss(hits)), 20)
  const trail = read(sample('8009'), '普攻')
  check(mult(trail), [50, 50])
})
