import test from 'node:test'
import assert from 'node:assert/strict'
import {
  template,
  defaultConfig,
  defaultEncounter,
  configSchema,
  resolve,
  type Config,
  type EnemySpec,
  type Member,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates, type Policy } from '../src/engine/strategy'

function actor(id: string, spd = 1, opts: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    start: 0,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    cone: '',
    hp: 5000,
    def: 1000,
    atk: 1000,
    ...opts,
  }
}
function foe(rank: 'normal' | 'elite' = 'elite', opts: Partial<EnemySpec> = {}): EnemySpec {
  return { hp: 1e6, spd: 1, toughness: 100, weaknesses: [], rawDamage: 0, rank, ...opts }
}
function stage(team: Member[], enemies: EnemySpec[] = [foe()], opts: Partial<Config> = {}): Config {
  return configSchema.parse({
    ...defaultConfig(),
    samples: 1,
    cycles: 1,
    strategy: 'auto',
    seed: 1,
    enemyLevel: 80,
    team,
    encounter: { ...defaultEncounter(), waves: [enemies], hitEnergy: 0 },
    ...opts,
  })
}
function trial(cfg: Config, policy?: Policy) {
  const team = cfg.team.map(resolve)
  const p = policy ?? candidates(team, false)[0]
  const result = run(cfg, team, p, 0, true)
  assert.deepEqual({ ...result, events: [], timeline: [] }, run(cfg, team, p, 0, false))
  return result
}
const quiet = [actor('1105'), actor('1110'), actor('1211')]
const solo = (id: string, spd = 100, opts: Partial<Member> = {}) => [actor(id, spd, opts), ...quiet]

test('佩拉按本人首动与在场敌人数选择，首动前插入终结技不会提前解除首动门槛', () => {
  const c = stage(solo('1106', 140, { start: 100 }), [foe(), foe()], { sp: 2 })
  const events = trial(c).events
  assert.deepEqual(
    events.map((x) => [x.action, x.sp]),
    [
      ['终结技', 2],
      ['普攻', 3],
      ['战技', 2],
    ],
  )
  assert.match(events[1].reason, /首动.*4 点/)
  assert.match(events[2].reason, /多敌.*2 点/)
  const one = trial(stage(solo('1106', 140), [foe()], { sp: 4 }))
  assert.deepEqual(
    one.events.map((x) => [x.action, x.sp]),
    [
      ['战技', 3],
      ['普攻', 4],
    ],
  )
})

test('双输出时停云分别选择充能与赐福对象，附伤按真正的受福者归属', () => {
  const party = [
    actor('1107', 120, { atk: 3500 }),
    actor('1003', 100, { atk: 1800 }),
    actor('1202', 160, { start: 100 }),
    actor('1105'),
  ]
  const c = stage(party)
  const v = trial(c)
  const [ult, skill, clara, himeko, ting] = v.events
  assert.deepEqual([ult.target, skill.target], ['姬子', '克拉拉'])
  assert.deepEqual(ult.energyTeam, [0, 50, 5, 0])
  assert.deepEqual([clara.extraOwner, himeko.extraOwner, ting.extraOwner], [0, null, 0])
  assert.equal(ting.action, '普攻')
  assert.ok(clara.extra > 0 && ting.extra > 0)
  assert.ok(Math.abs(v.units[0].damage - clara.damage - ting.extra) < 1e-6)
  // 调用相同的智能候选时只按该候选的指定受益者操作。
  const p = { carry: 1, reserve: 1, secondary: true, savePull: false }
  const smart = trial({ ...c, strategy: 'smart' }, p)
  assert.deepEqual(
    smart.events.slice(0, 2).map((x) => x.target),
    ['姬子', '姬子'],
  )
  const baseline = trial(
    { ...c, strategy: 'smart' },
    { ...candidates(c.team.map(resolve), false)[0], autoBase: true },
  )
  assert.deepEqual(baseline, v)
})

test('停云和丹恒同时满能时，在同一个可用窗口先放丹恒再补能，辅助不浪费回能', () => {
  const v = trial(
    stage([
      actor('1002', 1, { start: 100 }),
      actor('1105'),
      actor('1202', 1, { start: 100 }),
      actor('1110'),
    ]),
  )
  assert.deepEqual(
    v.events.map((x) => [x.name, x.av]),
    [
      ['丹恒', 0],
      ['停云', 0],
    ],
  )
  assert.equal(v.events[1].target, '丹恒')
  assert.equal(v.events[1].energyTeam[0], 55)
})

test('受福角色阵亡后停云在自己的下一次行动改选，新的雷伤不会记给阵亡角色', () => {
  const party = [
    actor('1305', 1, { atk: 3500 }),
    actor('1003', 70, { atk: 2100 }),
    actor('1202', 160),
    actor('1105'),
  ]
  const v = trial(stage(party, [foe('normal', { spd: 110, rawDamage: 1e5 })], { seed: 2 }))
  const [first, killed, reapply, hit] = v.events
  assert.equal(first.target, '真理医生')
  assert.equal(killed.frame!.hp[0], 0)
  assert.equal(reapply.action, '战技')
  assert.equal(reapply.target, '姬子')
  assert.equal(hit.extraOwner, 1)
  assert.equal(v.units[0].damage, 0)
  assert.ok(hit.extra > 0)
})

test('布洛妮娅用最后一点拉免点阿兰，但会给需点的丹恒保留出手机会', () => {
  for (const id of ['1008', '1002']) {
    const first = trial(
      stage([actor('1101', 100), actor(id), actor('1105'), actor('1110')], undefined, { sp: 1 }),
    ).events
    if (id === '1008') {
      assert.deepEqual(
        first.map((e) => [e.name, e.action, e.sp]),
        [
          ['布洛妮娅', '战技', 0],
          ['阿兰', '战技', 0],
        ],
      )
      assert.equal(first[0].target, '阿兰')
      assert.equal(first[1].av, first[0].av)
    } else {
      assert.equal(first[0].action, '普攻')
      assert.match(first[0].reason, /丹恒.*预留/)
    }
  }
})

test('生存预留只改变判定点数，符玄秘技已经开阵时不再预留，智能候选可独立消耗最后一点', () => {
  const c = stage([actor('1204', 100), actor('1208'), actor('1105'), actor('1110')], undefined, {
    sp: 1,
  })
  const action = trial(c).events[0]
  assert.equal(action.action, '普攻')
  assert.equal(action.sp, 2)
  assert.match(action.reason, /预留/)
  const immediate = trial(
    { ...c, strategy: 'smart' },
    { carry: 0, reserve: 0, secondary: false, savePull: false },
  )
  assert.equal(immediate.events[0].action, '战技')
  c.encounter!.techniques = ['1208']
  const ready = trial(c).events[0]
  assert.equal(ready.action, '战技')
  assert.equal(ready.sp, 0)
})

test('银狼只给缺失首位属性的精英植入，植入后不因仍有点数而重复使用战技', () => {
  const team = [actor('1002'), actor('1006', 140, { ehr: 100 }), actor('1105'), actor('1110')]
  const c = stage(team, [foe('normal'), foe('elite', { weaknesses: ['风'] }), foe()])
  const v = trial(c)
  assert.equal(v.events[0].action, '战技')
  assert.equal(v.events[0].targets![0].index, 2)
  assert.equal(v.events[1].action, '普攻')
  const plain = trial(stage(team, [foe('normal')]))
  assert.equal(plain.events[0].action, '普攻')
})

test('银枝分别识别普通敌人、混编、五人阵和满能量档位', () => {
  const hero = solo('1302', 1, { start: 50 })
  for (const [enemies, should] of [
    [[foe('normal'), foe('normal')], true],
    [[foe('normal'), foe('elite')], false],
    [[foe(), foe(), foe(), foe(), foe()], true],
  ] as const) {
    const events = trial(stage(hero, [...enemies])).events
    assert.equal(
      events.some((e) => e.action.includes('90')),
      should,
    )
  }
  const full = trial(stage(solo('1302', 1, { start: 100 }), [foe(), foe()])).events[0]
  assert.equal(full.hits, 8)
})

test('毁灭开拓者终结技两敌单攻、三敌扩散，饮月三阶普攻优先覆盖相邻目标', () => {
  for (const n of [2, 3]) {
    const enemies = Array.from({ length: n }, (_, j) => foe('normal', { hp: j === 0 ? 10000 : 30000 }))
    const hit = trial(stage(solo('8001', 1, { start: 100 }), enemies)).events[0]
    assert.equal(hit.targets!.length, n === 2 ? 1 : 3)
    if (n === 3) assert.equal(hit.targets![0].index, 1)
  }
  const roster = solo('1213')
  const enemies = [foe('normal'), foe(), foe()]
  const enhanced = trial(stage(roster, enemies)).events[0]
  assert.equal(enhanced.targets!.length, 3)
  assert.equal(enhanced.targets![0].index, 1)
})

test('真实自动模式择敌与明确集火规则相互独立，智能候选保留原先优先精英逻辑', () => {
  const c = stage(solo('1002'), [foe('normal', { hp: 8000 }), foe('elite', { weaknesses: ['风'] })])
  assert.equal(trial(c).events[0].targets![0].index, 0)
  assert.equal(
    trial({ ...c, strategy: 'smart' }, { carry: 0, reserve: 0, secondary: false, savePull: false })
      .events[0].targets![0].index,
    1,
  )
  c.encounter!.priority = 'high'
  assert.equal(trial(c).events[0].targets![0].index, 1)
})
