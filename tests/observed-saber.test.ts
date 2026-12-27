import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
} from '../src/engine/model'
import { auto4Recipient } from '../src/engine/auto4'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
const near = (x: number, y: number, n = 1e-6) =>
  assert.ok(Math.abs(x - y) < n, x + ' 与 ' + y + ' 不符')
function field() {
  return configSchema.parse(
    JSON.parse(readFileSync(new URL('../examples/field-saber.json', import.meta.url), 'utf8')).config,
  )
}
function play(input: Config) {
  const c = configSchema.parse(input),
    t = c.team.map(resolve),
    p = candidates(t, false)[0]
  const r = run(c, t, p, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, t, p, 0, false))
  return r
}
function paired(ally: string, tech: boolean, err = 100) {
  const team = ['1014', ally, '1105', '1110'].map((id, i) => ({
    ...template(id, i === 1 ? 180 : 1),
    cone: '',
    start: i === 1 ? 100 : 0,
    err: i === 0 ? err : 100,
  }))
  return play({
    ...defaultConfig(),
    samples: 1,
    team,
    strategy: 'auto',
    cycles: 1,
    sp: 3,
    enemySpd: 1,
    encounter: {
      ...defaultEncounter(),
      techniques: tech ? ['1014'] : [],
      hp: 2e7,
      weaknesses: [],
      toughness: 500,
      rawDamage: 0,
    },
  })
}
test('双王实战片段 · 先拉 Saber，藿藿开大后在同一时点触发魔力放出，随后自然行动不占用两个回合', () => {
  const r = play(field())
  const choices = r.events.filter((e) => e.decision)
  assert.deepEqual(
    choices.slice(0, 11).map((e) => [e.name, e.action]),
    [
      ['花火', '战技'],
      ['花火', '终结技'],
      ['Saber', '战技'],
      ['藿藿', '战技'],
      ['藿藿', '终结技'],
      ['Saber', '战技'],
      ['Saber', '终结技'],
      ['吉尔伽美什', '终结技'],
      ['吉尔伽美什', '战技'],
      ['花火', '战技'],
      ['Saber', '强化普攻'],
    ],
  )
  for (const k of [0, 3, 9]) assert.equal(choices[k].target, 'Saber')
  near(choices[0].av, 6000 / 157)
  // 花火启动后，禳命的治疗激活女武神，藿藿由145加速至150.88。
  near(choices[3].speed, 150.88)
  near(choices[3].av, choices[0].av + (7600 - 145 * choices[0].av) / 150.88)
  assert.equal(choices[4].energyTeam[0], 322)
  assert.equal(choices[4].sp, 7)
  assert.ok(choices[4].frame!.states![0].includes('炉心共鸣 12'))
  assert.equal(choices[5].energy, 448)
  assert.equal(choices[5].sp, 6)
  assert.ok(choices.slice(4, 8).every((e) => e.av === choices[3].av))
  assert.ok(choices[8].av > choices[7].av)
})
test('双王实战片段 · 两次战技按段检查，主邻共鸣均加 168 个倍率点，削韧仍独立', () => {
  const r = play(field())
  const casts = r.events.filter((e) => e.name === 'Saber' && e.action === '战技')
  for (const [k, base, adj, total, mainEnd, sideEnd] of [
    [0, 150, 75, 91649, 45529, 18625],
    [1, 318, 243, 277486, 119516, 74723],
  ]) {
    const e = casts[k],
      s = e.segments!
    assert.equal(s.length, 8)
    for (const [offset, amount] of [
      [0, base],
      [4, adj],
    ]) {
      for (const [idx, weight] of [0.1, 0.1, 0.1, 0.7].entries())
        near(s[offset + idx].mult, amount * weight)
      near(s[offset].before! - s[offset + 3].after!, offset ? 0 : 20)
    }
    // 只检查可读的整招和两次末段。录像未显示面板小数，容差不适用于整场伤害。
    near(e.damage / total, 1, 0.001)
    near(s[3].damage / mainEnd, 1, 0.001)
    near(s[7].damage / sideEnd, 1, 0.001)
  }
  const basic = r.events.find((e) => e.name === 'Saber' && e.action === '强化普攻')!
  near(basic.damage / 341431, 1, 0.001)
})
test('花火 · 未解锁战技的吉尔仍可作为唯一输出，解锁后能反选，施放前临时攻击参与同档选择', () => {
  const t = field().team.map(resolve)
  const choose = (active: boolean, a: number, b: number) =>
    auto4Recipient(t, 2, [0, 1, 3], { gilSkill: active, attack: (j) => [a, b, 0, 20000][j] })
  assert.equal(choose(false, 5297, 5342), 0)
  assert.equal(choose(true, 5297, 5342), 1)
  assert.equal(choose(true, 6587, 6539), 0)
  assert.equal(auto4Recipient(t, 2, [1, 3], { gilSkill: false }), 1)
  assert.equal(auto4Recipient(t, 2, [0, 1, 3], {}), 1)
})
test('魔力放出 · 星期日和藿藿的外部充能均触发，同次回能和共鸣不能形成两次拉条', () => {
  for (const j of ['1313', '1217']) {
    const r = paired(j, true)
    assert.deepEqual(
      r.events.filter((e) => e.av === 0 && e.decision).map((e) => [e.slot, e.action, e.sp]),
      [
        [1, '终结技', 4],
        [0, '战技', 3],
        [0, '终结技', 3],
      ],
    )
    assert.equal(r.events[0].energyTeam[0], 288)
    assert.equal(r.events[1].energy, 366)
    assert.equal(r.timeline.flatMap((q) => q.stages).filter((q) => q.label === '魔力放出').length, 1)
  }
})
test('魔力放出 · 固定回能和可放大的战技回能分开，不预支普通战技将获得的层数', () => {
  const low = paired('1217', false, 133),
    high = paired('1217', false, 134)
  assert.equal(low.events[0].energyTeam[0], 288)
  assert.equal(low.events[0].sp, 3)
  assert.ok(low.events[1].av > 0)
  assert.equal(high.events[0].sp, 4)
  near(high.events[1].energy, 288 + 4 * 8 + 30 * 1.34)
})
test('陨落 · 吉尔秘技攻击全场一次叠一层，单纯削韧的克拉拉秘技不额外叠层', () => {
  const c = field()
  const r = play(c)
  assert.deepEqual(
    r.events.filter((e) => e.action === '秘技先攻').map((e) => e.target),
    ['敌方 1', '敌方 2'],
  )
  const g = r.events.find((e) => e.name === '吉尔伽美什' && e.action === '终结技')!
  const last = g.segments!.find((s) => s.mult === 100 && s.crit)!
  near(last.damage / 45637, 1, 0.001)
  const test = (tech: boolean) => {
    const team = ['1107', '1105', '1110', '1211'].map((id, i) => ({
      ...template(id, i === 0 ? 180 : 1),
      cone: '',
      start: 0,
    }))
    team[0] = { ...team[0], mode: 'gear', cone: '24000', rank: 5, atk: 0, spd: 80, err: 0 }
    const x = play({
      ...defaultConfig(),
      samples: 1,
      team,
      strategy: 'auto',
      cycles: 1,
      sp: 3,
      enemySpd: 1,
      encounter: {
        ...defaultEncounter(),
        techniques: tech ? ['1107'] : [],
        hp: 2e7,
        weaknesses: ['物理'],
        toughness: 500,
        rawDamage: 0,
      },
    })
    return x.events.find((e) => e.name === '克拉拉' && e.action === '战技')!.segments![0].raw
  }
  near(test(true), test(false))
})
