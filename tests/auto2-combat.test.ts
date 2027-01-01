import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
  type Member,
} from '../src/engine/model'
import { run, optimize } from '../src/engine/rotation'
import { candidates, type Policy } from '../src/engine/strategy'

function player(id: string, spd = 1, stats: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    cone: '',
    atk: 2000,
    hp: 4200,
    def: 1100,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    start: 0,
    ...stats,
  }
}
function scene(team: Member[], sp = 3): Config {
  return configSchema.parse({
    ...defaultConfig(),
    team,
    sp,
    seed: 322,
    samples: 1,
    cycles: 1,
    strategy: 'auto',
    enemyLevel: 80,
    enemySpd: 1,
    encounter: { ...defaultEncounter(), hp: 1e7, rawDamage: 0, weaknesses: [], toughness: 400 },
  })
}
function perform(c: Config, policy?: Policy) {
  const team = c.team.map(resolve),
    p = policy ?? candidates(team, false)[0]
  const a = run(c, team, p, 0, true)
  assert.deepEqual({ ...a, events: [], timeline: [] }, run(c, team, p, 0, false))
  return a.events.filter((e) => e.decision)
}
const quiet = [player('1105'), player('1110'), player('1211')]
test('整场自动按椒丘 3 点门槛决策，智能以椒丘为主输出可直接用 2 点。自动基线仍复现自动记录', () => {
  const c = scene([player('1218', 100), ...quiet], 2)
  const auto = perform(c)
  assert.equal(auto[0].action, '普攻')
  assert.equal(auto[0].sp, 3)
  assert.match(auto[0].reason, /不足 3/)
  const p = { carry: 0, reserve: 0, savePull: false, secondary: false }
  const smart = perform({ ...c, strategy: 'smart' }, p)
  assert.equal(smart[0].action, '战技')
  assert.equal(smart[0].decision!.method, 'smart')
  assert.deepEqual(perform({ ...c, strategy: 'smart' }, { ...p, autoBase: true }), auto)
  c.sp = 3
  assert.equal(perform(c)[0].action, '战技')
})
test('砂金开局护盾存在时低点普攻，充裕时叠盾。灵砂无浮元时其他队员为其保留一点', () => {
  for (const sp of [3, 4]) {
    const c = scene([player('1304', 100), ...quiet], sp)
    assert.equal(perform(c)[0].action, sp === 3 ? '普攻' : '战技')
  }
  const c = scene([player('1220', 120), player('1222', 105), player('1105'), player('1110')], 1)
  const e = perform(c)
  assert.deepEqual(
    e.slice(0, 2).map((x) => [x.slot, x.action, x.sp]),
    [
      [0, '普攻', 2],
      [1, '战技', 1],
    ],
  )
  assert.match(e[0].reason, /保留/)
})
test('整场自动中巡猎三月七拜较快的攻击队友，翡翠优先智识，忘归人按击破特攻单独指定', () => {
  const allies = [
    player('1003', 114, { atk: 2400, break: 54 }),
    player('1220', 118, { atk: 3100, break: 25 }),
    player('1315', 100, { break: 206 }),
  ]
  for (const [id, name] of [
    ['1224', '飞霄'],
    ['1314', '姬子'],
    ['1225', '波提欧'],
  ]) {
    const c = scene([player(id, 175), ...allies])
    const e = perform(c).find((x) => x.slot === 0)!
    assert.equal(e.action, '战技')
    assert.equal(e.target, name)
    assert.ok(e.reason.includes(name))
  }
  const alone = perform(scene([player('1225', 120), ...quiet]))[0]
  assert.equal(alone.target, '忘归人')
})
test('加拉赫满能时在无损血队伍保留终结技。忘归人或已生效的伴舞允许主动插入，流萤单人超击破不替代全队条件', () => {
  const g = player('1301', 100, { start: 100 })
  const has = (c: Config) => perform(c).some((e) => e.slot === 0 && e.action === '终结技')
  assert.equal(has(scene([g, ...quiet])), false)
  assert.equal(
    has(scene([g, player('1310', 1, { start: 100 }), player('1105'), player('1110')])),
    false,
  )
  assert.equal(has(scene([g, player('1225'), player('1105'), player('1110')])), true)
  assert.equal(has(scene([g, player('8005'), player('1105'), player('1110')])), false)
  const list = perform(scene([g, player('8005', 1, { start: 100 }), player('1105'), player('1110')]))
  assert.deepEqual(
    list
      .filter((e) => e.action === '终结技')
      .slice(0, 2)
      .map((x) => x.slot),
    [1, 0],
  )
})
test('自动模式星期日与输出队友同时满能时，先让输出队友消耗能量再为其充能', () => {
  const c = scene([
    player('1313', 130, { start: 100 }),
    player('1102', 100, { start: 100 }),
    player('1105'),
    player('1110'),
  ])
  const list = perform(c).filter((e) => e.action === '终结技')
  assert.deepEqual(
    list.slice(0, 2).map((e) => e.slot),
    [1, 0],
  )
  assert.equal(list[1].target, '希儿')
  assert.ok(list[1].energyTeam[1] >= 40)
})

test('米沙满能开局仅三段时即可开大，不等待队友消耗战技点', () => {
  const es = perform(scene([player('1312', 120, { start: 100 }), ...quiet]))
  assert.equal(es[0].action, '终结技')
  assert.equal(es[0].av, 0)
  assert.equal(es[0].hits, 3)
})
test('灵砂先召浮元，健康队伍下一动仅在还剩四点时提前补充次数', () => {
  for (const sp of [2, 3, 4, 5]) {
    const es = perform(scene([player('1222', 200), ...quiet], sp)).filter((e) => e.slot === 0)
    assert.equal(es[0].action, '战技')
    assert.equal(es[1].decision!.beforeSP, sp - 1)
    assert.equal(es[1].action, sp === 5 ? '战技' : '普攻')
  }
})
test('自动花火和星期日分别判断同样的一点资源。蒙福者战技当次返还', () => {
  const members = [player('1102', 100), player('1105'), player('1110')]
  const first = (id: string, start: number) =>
    perform(scene([player(id, 165, { start }), ...members], 1)).find(
      (e) => e.slot === 0 && e.action !== '终结技',
    )!
  const sparkle = first('1306', 0),
    plain = first('1313', 0),
    blessed = first('1313', 100)
  assert.equal(sparkle.action, '战技')
  assert.equal(sparkle.sp, 0)
  assert.equal(plain.action, '普攻')
  assert.equal(blessed.action, '战技')
  assert.equal(blessed.target, '希儿')
  assert.equal(blessed.sp, 1)
})

test('仅有一个智能候选时，仍比较 2.x 自动基线。选中基线后逐事件完整恢复自动判定', () => {
  const cfg = scene(
    [player('1222', 200), player('1310', 55), player('1303', 55), player('1105', 55)],
    5,
  )
  const smart = { ...cfg, strategy: 'smart' as const }
  const team = cfg.team.map(resolve)
  const options = candidates(team, true)
  assert.equal(options.length, 1)
  const auto = perform(cfg)
  const manualCandidate = perform(smart, options[0])
  const moves = (events: typeof auto) =>
    events
      .filter((e) => e.slot === 0)
      .slice(0, 2)
      .map((e) => e.action)
  assert.deepEqual(moves(auto), ['战技', '战技'])
  assert.deepEqual(moves(manualCandidate), ['战技', '普攻'])
  const selected = optimize(smart, team)
  assert.equal(selected.count, 2)
  assert.equal(selected.autoBase, true)
  assert.deepEqual(perform(smart, selected), auto)
})

test('巡猎三月七强化普攻第二段击破，主伤从第三段、拜师附伤从第二段解除减伤', () => {
  const c = scene([player('1220', 180), player('1224', 155), player('1105'), player('1110')], 5)
  c.cycles = 4
  Object.assign(c.encounter!, { toughness: 80, weaknesses: ['虚数'] })
  const team = c.team.map(resolve)
  const p = candidates(team, false)[0]
  const r = run(c, team, p, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, team, p, 0, false))
  const pos = r.events.findIndex((e) => e.slot === 1 && e.action === '强化普攻')
  assert.ok(pos >= 0)
  const hits = r.events[pos].segments!
  assert.deepEqual(
    hits.map((h) => h.after),
    [5, 0, 0, 0, 0, 0],
  )
  assert.ok(Math.abs(hits[0].damage - hits[1].damage) < 1e-6)
  assert.ok(Math.abs(hits[1].damage - hits[2].damage * 0.9) < 1e-6)
  const bonus = r.events.slice(pos + 1, pos + 1 + hits.length)
  assert.ok(bonus.every((e) => e.reason === '拜师'))
  assert.deepEqual(
    bonus.map((e) => e.damage),
    [180, 200, 200, 200, 200, 200],
  )
})
