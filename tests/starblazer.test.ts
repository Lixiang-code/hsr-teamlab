import test from 'node:test'
import assert from 'node:assert/strict'
import { Starblazer } from '../src/engine/starblazer'
import { Award, SparxiePrizes } from '../src/engine/elation'
import { Timed3 } from '../src/engine/memosprite'
import { ActionOrder } from '../src/engine/turns'
import { scenarios } from '../src/engine/presets'
import { configSchema, resolve, template, type Config } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { starNotes } from '../src/engine/starNotes'
import { starOrder4 } from '../src/engine/starOrder4'

const example = (key: string) => structuredClone(scenarios.find((s) => s.key === key)!.config)
function play(c: Config, sample = 0) {
  const x = configSchema.parse(c),
    t = x.team.map(resolve),
    p = candidates(t, false)[0]
  const result = run(x, t, p, sample, true)
  assert.deepEqual({ ...result, events: [], timeline: [] }, run(x, t, p, sample, false))
  assert.ok(Math.abs(result.events.reduce((v, e) => v + e.damage, 0) - result.total) < 1e-5)
  return result
}
function nav(e = 0) {
  const u = example('orbit6').team[0]
  u.eidolon = e
  return new Starblazer(resolve(u))
}
test('四代星魂说明记录六档及各档独立触发口径', () => {
  assert.equal(Object.keys(starOrder4).length, 16)
  for (const [id, timings] of Object.entries(starOrder4)) {
    assert.equal(starNotes[id].length, 6)
    assert.deepEqual(
      [0, 1, 3, 5].map((k) => starNotes[id][k]),
      timings,
    )
    assert.ok(starNotes[id].every((v) => v.length > 8 && !v.includes('undefined')))
  }
})
test('姬子每回合仅能使用一次普通助战，队友共用次数，本人不扣', () => {
  const n = nav(2)
  assert.equal(n.charges, 1)
  assert.equal(n.start(0, true, true), true)
  assert.equal(n.charges, 2)
  assert.equal(n.use(0, '1510'), '本人')
  assert.equal(n.use(0, '1510'), undefined)
  assert.equal(n.use(1, '1004'), '队友')
  assert.equal(n.charges, 1)
  assert.equal(n.start(2, false, true), false)
  assert.equal(n.use(2, '1002'), '队友')
  assert.equal(n.charges, 0)
  assert.equal(n.use(3, '8009'), undefined)
  assert.equal(n.start(0, true, false), false)
  assert.equal(n.charges, 0)
})
test('裁决与歼破互斥并保存各自进度，两者共用同一额度，耗尽后须等姬子终结技', () => {
  const n = nav()
  n.use(1, '1002')
  assert.equal(n.register(true, 3), undefined)
  n.refill()
  n.use(2, '1004')
  assert.equal(n.register(true, 5), undefined)
  assert.equal(n.register(false, 5, '歼破'), undefined)
  assert.deepEqual([n.verdict, n.decimation], [1, 5])
  n.refill()
  n.use(1, '1002')
  assert.equal(n.register(true, 3), '裁决')
  n.refill()
  n.use(2, '1004')
  assert.equal(n.register(false, 4), '歼破')
  assert.deepEqual([n.remaining, n.verdict, n.decimation], [0, 0, 0])
  n.refill()
  assert.equal(n.register(false, 9), undefined)
  assert.equal(n.decimation, 9)
  n.register(false, 2)
  assert.equal(n.decimation, 9)
  n.refreshExtras()
  assert.deepEqual([n.remaining, n.decimation], [2, 9])
  assert.equal(n.register(false, 1), '歼破')
  assert.deepEqual([n.remaining, n.decimation], [1, 0])
})
test('歼破按不同受击目标计数，三次三目标攻击启动一次。额外助战 18 回能且不能自己充能', () => {
  const r = play(example('decimation')),
    e = r.events
  assert.deepEqual(
    e.slice(0, 6).map((x) => x.frame!.navigator!.decimation),
    [0, 3, 6, 6, 0, 0],
  )
  assert.deepEqual(
    e.slice(0, 6).map((x) => x.hits),
    [0, 6, 5, 0, 7, 7],
  )
  assert.equal(e[0].energy - e[0].decision!.beforeEnergy, 4)
  assert.equal(e[1].energy - e[0].energyTeam[1], 18)
  assert.equal(e[5].energy - e[4].energy, 18)
  assert.equal(e[5].frame!.navigator!.remaining, 1)
  assert.equal(e[4].frame!.navigator!.charges, 1)
  assert.deepEqual(
    [e[1], e[4], e[5]].map((x) => Math.round(x.segments!.reduce((n, t) => n + t.mult, 0))),
    [552, 728, 728],
  )
  assert.equal(e[4].frame!.navigator!.flag, 2)
})
test('裁决在队友回能插大后触发，随后追加出手，不重置第二次自然路程', () => {
  const c = example('verdict')
  c.cycles = 1
  const r = play(c),
    a = r.events
  assert.deepEqual(
    a.slice(0, 5).map((e) => e.action),
    ['使用助战技', '拓星者 · 助战', '终结技', '拓星者 · 助战 · 裁决', '战技'],
  )
  assert.ok(a.slice(0, 5).every((e) => e.av === a[0].av))
  assert.equal(a[3].energy - a[1].energy, 18)
  assert.equal(a[0].decision?.kind, 'assist')
  assert.equal(a[3].decision, undefined)
  assert.equal(a[3].frame!.navigator!.remaining, 2)
  assert.equal(r.units[0].turns, 2)
  assert.ok(Math.abs(a.find((e) => e.slot === 0 && e.av > a[0].av)!.av - 20000 / 150) < 1e-6)
})
test('零魂单目标轨道脉冲 27 次判定，1032% 总倍率与 48 点削韧，消耗终结技一次', () => {
  const c = example('orbit6')
  c.team[0].eidolon = 0
  c.cycles = 1
  const r = play(c),
    e = r.events[0],
    s = e.segments!
  assert.equal(s.length, 27)
  assert.equal(s[0].step, '脉冲 · 3 源能 · 弹射 1')
  assert.deepEqual(
    s.slice(-3).map((t) => t.step),
    ['最后一击 · 1', '最后一击 · 2', '最后一击 · 3'],
  )
  assert.ok(Math.abs(s.reduce((v, t) => v + t.mult, 0) - 1032) < 1e-6)
  assert.equal(s[0].before! - s.at(-1)!.after!, 48)
  assert.equal(e.frame!.navigator!.beams, 0)
  assert.equal(e.energy, 5)
  assert.equal(r.units[0].ults, 1)
})
test('六魂先用光束补到六点，每次满额脉冲末尾独立群伤，助战产源能', () => {
  const r = play(example('orbit6')),
    s = r.events[0].segments!
  assert.equal(s.length, 34)
  assert.match(s[0].step!, /光束 1 · 源能 5/)
  assert.equal(s.filter((h) => h.step?.includes('六魂')).length, 2)
  assert.equal(r.events[2].frame!.navigator!.source, 1)
})
test('跨波只带剩余光束，在同一行动值继续，不再发放大招能量或计终结技次数', () => {
  const c = example('orbit6')
  c.team[0].eidolon = 0
  c.cycles = 1
  const target = { hp: 100, rawDamage: 0, spd: 1, toughness: 600, weaknesses: [] }
  c.encounter!.waves = [[target], [{ ...target, hp: 2e7 }]]
  c.encounter!.techniques = []
  const r = play(c),
    [a, b] = r.events
  assert.equal(a.frame!.navigator!.beams, 6)
  assert.equal(b.av, a.av)
  assert.equal(b.energy, a.energy)
  assert.equal(b.decision, undefined)
  assert.match(b.segments![0].step!, /^光束 1/)
  assert.equal(b.hits, 23)
  assert.equal(b.frame!.navigator!.beams, 0)
  assert.equal(r.units[0].ults, 1)
})
test('互动保底按战斗内历次抽取累计，首三后七，正常中奖后重新计数', () => {
  const p = new SparxiePrizes()
  let calls = 0
  const draw = () =>
    p.draw(0.28, () => {
      calls++
      return 1
    })
  assert.deepEqual(Array.from({ length: 10 }, draw), [
    false,
    false,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  ])
  assert.equal(calls, 8)
  assert.equal(
    p.draw(0.28, () => 0.27),
    true,
  )
  assert.equal(Array.from({ length: 7 }, draw).filter(Boolean).length, 1)
})
test('每次互动额外弹射各扣五点火韧性，零韧时只结算一次击破，不额外消耗资源', () => {
  const c = example('spark4')
  c.encounter!.toughness = 70
  c.encounter!.weaknesses = ['火']
  const e = play(c).events
  const first = e.find((x) => x.action.includes('互动'))!
  const shots = e.filter((x) => x.reason === '互动 · 弹射' && x.av === first.av)
  assert.equal(shots.length, Number(first.action.match(/互动 (\d+)/)![1]))
  assert.ok(shots.length >= 8)
  for (const [k, event] of shots.entries()) {
    const hit = event.segments![0]
    assert.equal(hit.after, Math.max(0, hit.before! - 5))
    assert.equal(event.sp, first.sp)
    assert.equal(event.energy, first.energy)
    assert.equal(event.frame!.breakDamage > 0, k === 7)
  }
})
test('银狼二魂延长旧批次不改变进入与离开配对，后加的批次不扣当回合', () => {
  const ledger = new Award(),
    buff = new Timed3()
  ledger.add(12, 1)
  buff.set('已有', 1)
  ledger.enter()
  buff.enter()
  ledger.extend(1)
  buff.extend(1)
  ledger.add(3, 1)
  buff.set('新授', 1)
  ledger.leave()
  buff.leave()
  assert.equal(ledger.total, 15)
  assert.equal(buff.duration('已有'), 1)
  assert.equal(buff.duration('新授'), 1)
  ledger.enter()
  assert.equal(ledger.leave(), 15)
})
test('嘉宾只限制他人的正向行动提前，自身与行动延后不受影响', () => {
  const s = [{ gap: 10000 }, { gap: 10000 }]
  const q = new ActionOrder(
    s,
    () => 100,
    () => true,
    undefined,
    (i) => i === 0,
  )
  q.pull(1)
  q.advance(1, 30)
  q.advanceAll(20)
  assert.deepEqual(
    s.map((t) => t.gap),
    [8000, 10000],
  )
  q.advance(1, -10)
  assert.equal(s[1].gap, 11000)
})
test('六魂对照只改变首次开炮时机，后续同样按六点结算，零魂不受影响', () => {
  const c = example('orbit6')
  c.encounter!.rules = { pulseFirst: true }
  const r = play(c),
    s = r.events[0].segments!
  assert.match(s[0].step!, /脉冲 · 3 源能/)
  assert.equal(s.filter((h) => h.step?.includes('六魂')).length, 2)
  assert.equal(r.events[0].energy, 5)
  c.team[0].eidolon = 0
  const base = play(c)
  delete c.encounter!.rules
  assert.deepEqual(base, play(c))
})
function trial(ids: string[], eidolon: number, techniques: string[] = []) {
  const c = example('verdict')
  c.team = ids.map((id, i) => ({
    ...template(id, 150 - i * 8),
    cone: '',
    atk: 2000,
    hp: 7000,
    def: 2000,
    crit: 0,
    cd: 0,
    err: 100,
    bonus: 0,
    eidolon: i === 0 ? eidolon : 0,
    start: i === 0 ? 100 : 0,
  }))
  c.cycles = 4
  c.encounter!.techniques = techniques
  return c
}
test('不死途开大后的强化追击不再自叠婪酣，后续普通追击仍加两层', () => {
  const c = trial(['1504', '1110', '1105', '1211'], 2)
  const e = play(c).events.filter((x) => x.slot === 0)
  assert.match(e[1].action, /强化追击/)
  assert.match(e[0].frame!.states![0].join(' '), /婪酣 2/)
  assert.deepEqual(e[1].frame!.states![0], e[0].frame!.states![0])
  assert.match(e[3].frame!.states![0].join(' '), /婪酣 5/)
})
test('真珠强化普攻先结算自身伤害，再按底本面板追加两笔。伤害和击杀归施放者', () => {
  const c = trial(['1503', '1506', '1501', '1502'], 6, ['1503'])
  const e = play(c).events
  const i = e.findIndex((x) => x.reason === '美学底本')
  assert.ok(i > 0)
  assert.deepEqual(
    e.slice(i - 1, i + 2).map((x) => [x.slot, x.reason]),
    [
      [0, '临摹 · 欢愉'],
      [0, '美学底本'],
      [0, '临摹 · 六魂'],
    ],
  )
  c.team[1].crit = 100
  c.team[1].cd = 200
  const x = play(c).events
  assert.equal(x[i - 1].damage, e[i - 1].damage)
  assert.ok(x[i].damage > e[i].damage * 2)
  assert.ok(x[i + 1].damage > e[i + 1].damage * 2)
})
test('真珠两档低血线共享设置，固定在同一场战斗可以复现两种首动', () => {
  const c = example('pearl4')
  const pick = () =>
    play(c)
      .events.filter((e) => e.decision)
      .slice(0, 2)
      .map((e) => e.action)
  assert.deepEqual(pick(), ['战技', '普攻'])
  c.encounter!.rules = { pearl60: true }
  assert.deepEqual(pick(), ['普攻', '战技'])
})
test('固定一级速度来源，晴空乐手按局外速度的 1.8 倍起算', () => {
  const c = trial(['1512', '1504', '1110', '1211'], 0, ['1512'])
  const e = play(c).events.find((x) => x.action.includes('合奏'))!
  assert.equal(e.frame!.memos!.find((x) => x.id === '1512')!.spd, 270)
})
