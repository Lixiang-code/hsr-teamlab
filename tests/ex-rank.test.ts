import test from 'node:test'
import assert from 'node:assert/strict'
import {
  template,
  resolve,
  configSchema,
  defaultConfig,
  defaultEncounter,
  memberSchema,
  type Config,
  type Member,
} from '../src/engine/model'
import { run, optimize, type Event } from '../src/engine/rotation'
import { ExRankState, exRanks } from '../src/engine/exRank'
import { Enhanced } from '../src/engine/enhanced'
import { EncounterState } from '../src/engine/encounter'
import { asConfig, currentOptions, demoBase, preselected } from '../src/engine/choices'
import { sampleBlock, unpack } from '../src/engine/samples'
import { newMember, equipRecommended } from '../src/engine/relics'
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' / ' + b)
function actor(id: string, spd = 1, plus: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    atk: 1000,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    cone: '',
    start: 0,
    ...plus,
  }
}
function make(team: Member[], options: Partial<Config> = {}): Config {
  return configSchema.parse({
    ...defaultConfig(),
    team,
    cycles: 2,
    samples: 1,
    sp: 5,
    strategy: 'auto',
    seed: 11,
    enemyLevel: 80,
    enemySpd: 1,
    encounter: {
      ...defaultEncounter(),
      hp: 1e8,
      weaknesses: ['虚数', '雷'],
      toughness: 1000,
      rawDamage: 0,
    },
    ...options,
  })
}
function check(c: Config) {
  const t = c.team.map(resolve),
    p = optimize(c, t),
    x = run(c, t, p, 0, true)
  assert.deepEqual({ ...x, timeline: [], events: [] }, run(c, t, p, 0, false))
  const first = unpack(c, sampleBlock(c, p, 0, 1), 0)
  assert.equal(x.total, first.total)
  assert.equal(x.damage300, first.damage300)
  return x
}
const normal = () => [actor('1105'), actor('1211'), actor('1104')]
const hit = (v: Event) => v.segments!.map((x) => Math.round(x.mult))
test('4.8 独立奇缘只对三形态开放，E0/E6 与换档不互相影响，显式关闭等价旧输入', () => {
  assert.deepEqual(Object.keys(exRanks).sort(), ['1204', '1213', '1308'])
  assert.equal(memberSchema.safeParse({ ...newMember('1002'), exRank: true }).success, false)
  for (const id of Object.keys(exRanks)) {
    for (const eidolon of [0, 6]) {
      const m = { ...newMember(id), eidolon, exRank: true }
      const e = memberSchema.parse(equipRecommended(m, '极高'))
      assert.equal(e.exRank, true)
      assert.equal(e.eidolon, eidolon)
      const c = make([m, ...normal()])
      assert.equal(currentOptions(c, 0, 'exRank').options[1].team[0].exRank, undefined)
    }
    const c = make([actor(id, 130), ...normal()])
    const x = check(c)
    c.team[0].exRank = false
    assert.deepEqual(check(c), x)
  }
})
test('饮月开大后以 2 片逆鳞加 1 战技点发动三阶，计满 3 点，第二次追击前先增伤且只回 5 能量', () => {
  const c = make([actor('1213', 100, { exRank: true, start: 100 }), ...normal()])
  const r = check(c),
    actions = r.events.filter((x) => x.slot === 0)
  assert.deepEqual(
    actions.map((x) => x.sp),
    [5, 4, 1, 1],
  )
  assert.deepEqual(
    actions.map((x) => x.rankProgress),
    [0, 3, 1, 1],
  )
  const f = actions[3]
  assert.equal(f.exRank, 'dragon')
  assert.equal(f.av, actions[2].av)
  assert.equal(f.energy - actions[2].energy, 5)
  assert.deepEqual(hit(f), [80, 80, 80, 80, 80, 100])
  assert.deepEqual(
    f.segments!.map((x) => x.bonus),
    [300, 300, 300, 300, 300, 300],
  )
  near(f.segments![0].before! - f.segments!.at(-1)!.after!, 10)
  assert.equal(f.decision, undefined)
  assert.equal(r.units[0].turns, 2)
  assert.equal(r.units[0].ults, 1)
  const turn = r.timeline.find((x) => x.kind === 'turn' && x.av === 200)!
  assert.ok(turn.start <= r.events.indexOf(f) && turn.end > r.events.indexOf(f))
  assert.ok(turn.stages.some((x) => x.label === '奇缘逆鳞' && x.note.includes('逆鳞 1/4')))
})
test('饮月与队友共用耗点计数，群攻每敌六段，余点、控制等待与多次阈值可独立重放', () => {
  const c = make([
    actor('1213', 100, { exRank: true, start: 100 }),
    actor('1002', 102),
    actor('1103', 104),
    actor('1104'),
  ])
  c.encounter!.enemies = Array.from({ length: 3 }, () => ({
    hp: 1e8,
    spd: 1,
    toughness: 1000,
    weaknesses: ['虚数', '雷'],
    rawDamage: 0,
  }))
  const x = check(c)
  const f = x.events.find((v) => v.exRank === 'dragon')!
  assert.equal(f.av, 100)
  assert.equal(f.rankProgress, 0)
  assert.equal(f.sp, 2)
  assert.deepEqual(
    f.targets?.map((t) => t.count),
    [6, 6, 6],
  )
  const state = new ExRankState(c.team.map(resolve))
  assert.equal(state.spend(12), 2)
  assert.equal(state.remainder, 2)
  assert.equal(
    state.next(() => false),
    undefined,
  )
  assert.equal(state.next(() => true)?.slot, 0)
  assert.equal(state.next(() => true)?.slot, 0)
  assert.equal(
    state.next(() => true),
    undefined,
  )
  const scale = new Enhanced(11, 0, c.team.map(resolve))
  for (let j = 0; j < 6; j++) scale.addScale()
  assert.equal(scale.scaleCount, 4)
})
test('黄泉对有印队友命中的目标触发一次，自己不触发，下一次回合开始恢复，伤害不算施放终结技', () => {
  const c = make([
    actor('1308', 100, { exRank: true }),
    actor('1002', 188),
    actor('1103', 180),
    actor('1104'),
  ])
  const r = check(c),
    arr = r.events.filter((x) => x.exRank === 'crimson')
  assert.equal(arr.length, 2)
  assert.equal(arr[0].av, r.events[0].av)
  assert.deepEqual(hit(arr[0]), [300, 80, 80, 80, 80, 80, 80])
  assert.equal(arr[0].energy, 6)
  assert.ok(arr.every((e) => !e.decision))
  assert.equal(
    r.units[0].ults,
    r.events.filter((e) => e.slot === 0 && e.decision?.kind === 'ult').length,
  )
  assert.ok(arr[1].av >= 100 && arr[1].av < 200)
  assert.equal(r.timeline.flatMap((t) => t.stages).filter((t) => t.label === '奇缘重置').length, 2)
  assert.ok(r.events.some((e) => e.slot === 0 && e.action === '终结技' && e.energy === 0))
  assert.ok(r.events.some((e) => e.slot === 1 && e.av >= 200))
  assert.ok(!r.events.some((e) => e.exRank === 'crimson' && e.av >= 200))
  const s = new ExRankState(c.team.map(resolve))
  assert.equal(s.contact(0, true), false)
  assert.equal(s.contact(1, false), false)
  assert.equal(s.contact(1, true), true)
  assert.equal(s.contact(2, true), false)
  s.next(() => true)
  s.enter(3)
  assert.equal(s.contact(2, true), false)
  s.enter(0)
  assert.ok(s.contact(2, true))
})
test('奇缘黄泉的首枚新印不追溯触发，群攻按目标独立削韧，后六次弹射不再削韧', () => {
  const c = make([
    actor('1308', 1, { exRank: true }),
    actor('1002', 188, { crit: 100, ehr: 200 }),
    actor('1103', 180),
    actor('1104'),
  ])
  c.encounter!.priority = 'center'
  c.encounter!.enemies = Array.from({ length: 3 }, (_, j) => ({
    hp: 1e8,
    spd: 1,
    toughness: 1000,
    weaknesses: ['雷', '虚数'],
    rawDamage: 0,
    rank: j === 0 ? 'elite' : 'normal',
  }))
  const r = check(c),
    f = r.events.find((e) => e.exRank === 'crimson')!
  const first = r.events[0]
  assert.equal(first.slot, 1)
  assert.ok(first.frame!.enemies![1].status?.some((v) => v.includes('集真赤')))
  assert.ok(f.av > first.av)
  assert.equal(f.av, r.events[1].av)
  assert.deepEqual(hit(f), [300, 300, 300, 80, 80, 80, 80, 80, 80])
  for (const [j, h] of f.segments!.entries()) near(h.before! - h.after!, j < 3 ? 10 : 0)
})
test('黄泉奇缘追击受奈落倍率影响，只在奇缘开关开启时改变额外攻击', () => {
  const damage = (n: number) => {
    const c = make([
      actor('1308', 1, { exRank: true }),
      actor('1002', 190),
      actor(n ? '1108' : '1105'),
      actor(n === 2 ? '1106' : '1104'),
    ])
    return check(c).events.find((e) => e.exRank === 'crimson')!.damage
  }
  near(damage(1) / damage(0), 1.15)
  near(damage(2) / damage(0), 1.6)
})
test('神君按 3 + 15 段开大、战技再加 8 段，满 30 立即出手且不多算景元回合', () => {
  const c = make([actor('1204', 100, { exRank: true, start: 100 }), ...normal()])
  const e = check(c).events
  assert.equal(e[0].segments![0].bonus, 240)
  assert.equal(e[1].exRank, 'lord')
  near(e[1].av, 10000 / 210)
  assert.equal(e[1].hits, 18)
  assert.equal(e[3].hits, 11)
  const f = new EncounterState(c, c.team.map(resolve), 0)
  for (const a of ['ult', 'skill'] as const) f.after(0, a, 0, 1, false, false, 0, false, true)
  assert.equal(f.lordHits, 26)
  assert.equal(f.summonSpeed, 290)
  f.after(0, 'skill', 1, 1, false, false, 0, false, true)
  assert.equal(f.lordHits, 30)
  assert.equal(f.summonTime, 0)
  f.summon()
  assert.equal(f.lordHits, 3)
  assert.equal(f.next()?.hits, 30)
  const p = preselected().find((d) => d.key === 'ex-yuan')!
  const run2 = check(asConfig({ ...demoBase(), encounter: c.encounter, sp: 5 }, p.options[1]))
  const lord = run2.events.findIndex((e) => e.exRank === 'lord')
  assert.ok(lord > 0)
  assert.equal(run2.events[lord].av, run2.events[lord - 1].av)
  assert.equal(run2.events[lord].hits, 30)
  assert.equal(run2.events[lord].segments!.filter((s) => s.before !== s.after).length, 30)
})
test('景元四魂待核假设 · 神君 30 主命中回 60 基础能量，受充能效率加成，邻位不另计', () => {
  const d = preselected().find((d) => d.key === 'ex-yuan')!
  for (const err of [100, 119.44]) {
    const c = asConfig(
      {
        ...demoBase(),
        cycles: 2,
        sp: 5,
        enemySpd: 1,
        encounter: { ...defaultEncounter(), hp: 1e8, toughness: 1000, rawDamage: 0, weaknesses: [] },
      },
      d.options[1],
    )
    c.team[0] = actor('1204', 138.81, { exRank: true, start: 50, err, eidolon: 4 })
    c.team[1].start = 0
    const r = check(c)
    const j = r.events.findIndex((e) => e.exRank === 'lord')
    assert.ok(j > 0)
    assert.equal(r.events[j].hits, 30)
    near(r.events[j].energy - r.events[j - 1].energyTeam![0], (60 * err) / 100)
  }
})
