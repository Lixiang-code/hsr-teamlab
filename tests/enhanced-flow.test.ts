import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  type Member,
  type Config,
} from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'
import { candidates, type Policy } from '../src/engine/strategy'
import { scenarios } from '../src/engine/presets'
import { analyze, compareOutcomes } from '../src/engine/analysis'

function unit(id: string, spd = 1, extra: Partial<Member> = {}) {
  return {
    ...template(id, spd),
    atk: 1000,
    bonus: 0,
    crit: 0,
    cd: 0,
    cone: '',
    start: 0,
    err: 100,
    ...extra,
  }
}
function solo(id: string, extra: Partial<Member> = {}): Config {
  return {
    ...defaultConfig(),
    cycles: 1,
    samples: 1,
    seed: 0,
    sp: 5,
    enemyLevel: 80,
    enemySpd: 1,
    encounter: { ...defaultEncounter(), hp: 1e6, weaknesses: [], rawDamage: 0 },
    strategy: 'auto',
    team: [unit(id, 100, extra), unit('1105'), unit('1211'), unit('1104')],
  }
}
function trial(cfg: Config, policy?: Policy) {
  const team = cfg.team.map(resolve)
  return run(cfg, team, policy ?? optimize(cfg, team), 0, true)
}
function near(x: number, y: number) {
  assert.ok(Math.abs(x - y) < 1e-7, '实算 ' + x + '，期望 ' + y)
}

test('饮月 0 至 3 点逐档消耗、回能和三阶逐段独立复算，强化不增加行动次数', () => {
  for (const sp of [0, 1, 2, 3]) {
    const c = solo('1213')
    c.sp = sp
    const r = trial(c),
      hit = r.events[0]
    assert.equal(hit.hits, [2, 3, 5, 7][sp])
    assert.equal(hit.sp, sp ? 0 : 1)
    near(hit.energy, 15 + [20, 30, 35, 40][sp])
    assert.equal(r.units[0].turns, 1)
    assert.equal(r.timeline.flatMap((x) => x.stages).filter((x) => x.label === '强化选择').length, sp)
    if (sp === 3) {
      near(hit.damage, 2929.05)
      assert.deepEqual(
        hit.segments?.map((h) => h.bonus),
        [0, 10, 20, 30, 40, 50, 60],
      )
      assert.deepEqual(
        hit.segments?.map((h) => h.critBonus),
        [0, 0, 0, 12, 24, 36, 48],
      )
    }
  }
})
test('三强普打完充满，插大继承亢心和叱咤。下一动扣逆鳞并重算层数', () => {
  const c = solo('1213', { start: 65 })
  c.cycles = 2
  c.sp = 4
  const r = trial(c),
    [a, b, d] = r.events
  assert.equal(a.sp, 1)
  assert.equal(a.av, b.av)
  assert.equal(b.action, '终结技')
  assert.deepEqual(
    b.segments?.map((s) => s.bonus),
    [60, 60, 60],
  )
  assert.deepEqual(
    b.segments?.map((s) => s.critBonus),
    [48, 48, 48],
  )
  assert.equal(d.sp, 0)
  assert.equal(d.action, '三阶强化普攻')
  assert.equal(d.segments![0].bonus, 0)
  assert.equal(d.segments![0].critBonus, 0)
})
test('龙吟每次最终普攻只叠一层，按首次叠一和第二次叠二回能', () => {
  const c = solo('1213', { mode: 'gear', cone: '23015', rank: 1, err: 0, spd: 0 })
  c.cycles = 2
  const [a, b] = trial(c).events
  near(a.energy, 15 + 40 * 1.06)
  near(b.energy, 15 + 40 * 1.06 + 35 * 1.12)
  assert.equal(a.hits, 7)
  assert.equal(b.hits, 5)
})
test('青雀 6 次摸牌仍是同一回合，灵钥限一次，能量满时优先插大后停止抽牌', () => {
  for (const start of [0, 95]) {
    const c = solo('1201', { mode: 'gear', cone: '20013', rank: 1, start, err: 0, spd: 0 })
    const r = trial(c)
    const steps = r.timeline[1].stages
    assert.equal(steps.filter((s) => s.label === '光锥回能').length, 1)
    assert.equal(steps.filter((s) => s.label === '回合内战技').length, start ? 1 : 6)
    assert.equal(r.units[0].turns, 1)
    if (start) {
      const [ult, basic] = r.events
      assert.equal(ult.action, '终结技')
      assert.equal(ult.av, basic.av)
      assert.equal(basic.action, '强化普攻')
      assert.equal(basic.energy, 25)
      assert.equal(basic.sp, 5)
    } else {
      assert.equal(r.events[0].energy, 28)
      assert.equal(r.events[0].sp, 1)
    }
  }
})
test('同一回合停云赐福雷伤只继承受福者的适用增伤，每次攻击只触发一次', () => {
  for (const id of ['1201', '1213']) {
    const c = solo(id)
    c.team[1] = unit('1202', 120)
    const hit = trial(c).events.find((e) => e.slot === 0)!
    near(hit.extra, 225 * (id === '1201' ? 2.52 : 1.6))
    near(hit.damage, hit.extra + hit.segments!.reduce((s, h) => s + h.damage + h.breakDamage, 0))
  }
})
test('新增策略不制造回合中间的 AV，青雀可持大招至摸牌后，饮月可留点', () => {
  const c = solo('1201', { start: 100 })
  c.strategy = 'smart'
  const hold = candidates(c.team.map(resolve), true).find((p) => p.holdForDraw)
  assert.ok(hold)
  const r = trial(c, hold)
  assert.deepEqual(
    r.events.map((e) => e.av),
    [100, 100],
  )
  assert.deepEqual(
    r.events.map((e) => e.action),
    ['终结技', '强化普攻'],
  )
  const steps = r.timeline[1].stages
  assert.ok(
    steps.findIndex((x) => x.label === '回合内战技') < steps.findIndex((x) => x.label === '插入终结技'),
  )
  const d = solo('1213')
  d.sp = 2
  d.strategy = 'smart'
  const bank = candidates(d.team.map(resolve), true).find((p) => p.bankForThree)
  assert.ok(bank)
  const result = trial(d, bank)
  assert.equal(result.events[0].action, '普攻')
  assert.equal(result.events[0].sp, 3)
})
test('预设机制样例配置有效，演示内容可重现', () => {
  for (const { config, key } of scenarios) {
    const { report } = analyze({ config: configSchema.parse(config) })
    const { events, timeline } = report.first
    assert.equal(report.n, key === 'expectation' ? 1000 : 1)
    if (key === 'lord') {
      const first = events.find((v) => v.action === '追加攻击')!
      assert.equal(first.hits, 5)
      assert.equal(
        first.segments?.findIndex((v) => v.breakDamage > 0),
        1,
      )
    }
    if (key === 'tiles')
      assert.equal(timeline[1].stages.filter((s) => s.label === '回合内战技').length, 6)
    if (key === 'dragon')
      assert.deepEqual(
        events.slice(0, 2).map((v) => v.hits),
        [7, 3],
      )
    if (key.startsWith('dance'))
      near(
        timeline.filter((t) => t.owner === '停云')[1].av,
        80 + (key === 'dance-before' ? 10000 : 7600) / 147.4,
      )
  }
})
test('双方击杀仅在同号样本配对，时间为零仍是成功击杀', () => {
  const result = compareOutcomes([9, null, 3, null, 0], [11, 5, null, null, 7])!
  assert.deepEqual([result.both, result.nowOnly, result.baseOnly, result.neither], [2, 1, 1, 1])
  assert.equal(result.saved?.mean, 4.5)
  assert.equal(compareOutcomes([null], [null])?.saved, null)
  assert.equal(compareOutcomes([], []), null)
})
test('姬子战技伤害分七段，削韧仍按待核处理；防御和生命分量计入基础伤害', () => {
  const x = trial(solo('1003')).events[0]
  assert.equal(x.split, 'last')
  assert.equal(x.hits, 7)
  const y = trial(solo('8003', { start: 100, def: 500 })).events[0]
  assert.equal(y.segments?.[0].raw, 1750)
})
