import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  configSchema,
  type Member,
  type EnemySpec,
  type Config,
} from '../src/engine/model'
import { analyze } from '../src/engine/analysis'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
const member = (id: string, spd = 1, opts: Partial<Member> = {}) => ({
  ...template(id, spd),
  atk: 1000,
  hp: 5000,
  crit: 0,
  cd: 0,
  bonus: 0,
  start: 0,
  err: 100,
  cone: '',
  ...opts,
})
const enemy = (hp = 50, x: Partial<EnemySpec> = {}): EnemySpec => ({
  spd: 1,
  hp,
  toughness: 90,
  rawDamage: 0,
  weaknesses: [],
  ...x,
})
function stage(id = '1109', n = 2): Config {
  return {
    ...defaultConfig(),
    team: [member(id, 100), member('1105'), member('1110'), member('1211')],
    cycles: 1,
    samples: 1,
    enemyLevel: 80,
    strategy: 'auto',
    sp: 5,
    encounter: { ...defaultEncounter(), waves: Array.from({ length: n }, () => [enemy()]) },
  }
}
function trial(input: Config, trace = true) {
  const c = configSchema.parse(input),
    u = c.team.map(resolve)
  return run(c, u, candidates(u, false)[0], 0, trace)
}
function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, a + ' / ' + b)
}
test('多波分别重置首轮，累计 AV 单调，保留战技点与能量，每波均清空才通关', () => {
  const c = stage('1002', 3),
    v = trial(c)
  assert.deepEqual(
    v.events.map((x) => x.frame?.wave),
    [1, 2, 3],
  )
  assert.equal(v.sp, 2)
  assert.equal(v.combat!.kills, 3)
  assert.equal(v.combat!.remainingHP, 0)
  assert.equal(v.total, 150)
  assert.deepEqual(
    v.combat!.waves!.map((x) => x.damage),
    [50, 50, 50],
  )
  assert.equal(v.timeline.filter((x) => x.kind === 'wave').length, 2)
  assert.equal(v.timeline.filter((x) => x.kind === 'end').length, 1)
  assert.equal(v.events[0].energy, 40)
  assert.equal(v.events[1].energy, 80)
  assert.equal(v.combat!.clearAV, v.events.at(-1)!.av)
  for (const [i, e] of v.events.entries()) if (i) close(e.av - v.events[i - 1].av, 10000 / e.speed)
  assert.deepEqual({ ...v, events: [], timeline: [] }, trial(c, false))
})
test('连续计时模式不赠送首轮、不重排行动条，未到达波次不计通关', () => {
  const c = stage('1002', 3)
  c.encounter!.waveRule = 'continuous'
  const r = trial(c)
  assert.equal(r.combat!.clearAV, null)
  assert.equal(r.combat!.kills, 1)
  assert.equal(r.combat!.remainingHP, 100)
  const waves = analyze({ config: c }).report.combat!.waves!
  assert.deepEqual(
    waves.map((x) => x.reached),
    [1, 1, 0],
  )
  assert.deepEqual(
    waves.map((x) => x.clearRate),
    [1, 0, 0],
  )
  assert.equal(waves[2].conditional, null)
})
test('换波使所有我方重排，消耗完整轮数后新波预算相应减少', () => {
  const c = stage('1109')
  c.team[0].spd = 60
  c.cycles = 2
  const r = trial(c)
  assert.equal(r.combat!.kills, 1)
  close(r.timeline.at(-1)!.av, 10000 / 60 + 150)
  c.cycles = 3
  const v = trial(c)
  assert.equal(v.combat!.kills, 2)
  close(v.combat!.clearAV!, 20000 / 60)
})
test('再现可跨波，额外行动归属换波窗口，希儿普通回合不重复加一', () => {
  const c = stage('1102')
  c.encounter!.waves![1] = [enemy(1e6)]
  const r = trial(c),
    w = r.timeline.find((x) => x.kind === 'wave')!
  assert.equal(
    w.stages.some((x) => x.label === '跨波再现'),
    true,
  )
  assert.equal(
    w.stages.some((x) => x.label === '再现行动'),
    true,
  )
  const extra = r.events[w.stages.find((x) => x.label === '再现行动')!.event!]
  assert.equal(extra.av, r.events[0].av)
  assert.equal(extra.frame!.wave, 2)
  assert.ok(r.events.some((x) => x.slot === 0 && x.av > extra.av))
  assert.equal(r.units[0].turns, 2)
})
test('翁瓦克不重复入场，镜中故我每波回能，秘技只使用一次', () => {
  const c = stage('1109')
  c.team[0] = member('1109', 40, { mode: 'gear', planar: '308', atk: 1200, err: 0 })
  c.team[1] = member('1101', 0, { mode: 'gear', cone: '23019', rank: 1, err: 0 })
  c.encounter!.techniques = ['1101']
  const r = trial(c)
  const stages = r.timeline.flatMap((x) => x.stages)
  assert.equal(stages.filter((x) => x.label === '翁瓦克入场').length, 1)
  assert.equal(stages.filter((x) => x.label === '秘技准备').length, 1)
  assert.equal(stages.filter((x) => x.label === '镜中故我').length, 2)
  const e = r.events.filter((x) => x.slot === 0)
  close(e[0].av, 6000 / e[0].speed)
  close(e[1].av - e[0].av, 10000 / e[1].speed)
})
test('瓦尔特六魂按命中前减速状态逐段切换，弹射再次触发天赋', () => {
  const c = stage('1004', 1)
  c.team[0] = member('1004', 100, { eidolon: 6, ehr: 100 })
  c.encounter!.waves = [[enemy(1e6)]]
  const e = trial(c).events[0]
  assert.deepEqual(
    e.segments!.map((x) => x.critBonus),
    [0, 60, 60, 60, 60],
  )
  assert.equal(e.additions!.filter((x) => x.name.includes('时空扭曲')).length, 4)
  c.encounter!.waves = [[enemy(1e6), enemy(1e6), enemy(1e6)]]
  const v = trial(c).events[0],
    seen = new Set<number>()
  for (const x of v.segments!) {
    assert.equal(x.critBonus, seen.has(x.target!) ? 60 : 0)
    seen.add(x.target!)
  }
  assert.ok(seen.size > 1)
  assert.equal(v.additions!.filter((x) => x.name.includes('时空扭曲')).length, 5 - seen.size)
})
test('桑博四魂风化在每段直接伤害后独立触发，首轮第六段满足条件', () => {
  const c = stage('1108', 1)
  c.team[0] = member('1108', 100, { eidolon: 4, ehr: 100 })
  c.encounter!.waves = [[enemy(1e6)]]
  const r = trial(c),
    e = r.events[0]
  const amounts = e.segments!.map((x) => x.windDamage ?? 0)
  assert.equal(amounts.length, 6)
  assert.ok(amounts.slice(0, 5).every((x) => !x))
  close(amounts[5], 1000 * 0.52 * 5 * 0.45 * 0.08)
  close(r.combat!.dot, amounts[5])
  close(
    e.damage,
    e.segments!.reduce((s, h) => s + h.damage + (h.windDamage ?? 0), 0),
  )
})
test('卡芙卡四魂可从游丝、技能触电和雷击破触电分别恢复能量', () => {
  const c = stage('1005', 1)
  c.team[0] = member('1005', 0, {
    mode: 'gear',
    eidolon: 4,
    cone: '23006',
    rank: 1,
    err: 0,
    start: 100,
  })
  c.encounter!.waves = [[enemy(1e6, { toughness: 20, weaknesses: ['雷'] })]]
  const r = trial(c).events.filter((e) => e.av === 0 && e.slot === 0)
  assert.equal(r.filter((e) => e.action === '持续伤害').length, 3)
  close(r.at(-1)!.energy - r[0].energy, 6)
})
