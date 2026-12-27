import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
  type Member,
  type Encounter,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

// E0、满行迹。除各测试显式覆盖外，攻击力固定 1000，同级、无暴伤、无抗性。
const m = (id: string, spd = 1, plus: Partial<Member> = {}): Member => ({
  ...template(id, spd),
  cone: '',
  atk: 1000,
  def: 1000,
  hp: 10000,
  crit: 0,
  cd: 0,
  bonus: 0,
  err: 100,
  start: 0,
  ...plus,
})
const solo = (first: Member) => [first, m('1105'), m('1211'), m('1104')]
const runTeam = (
  team: Member[],
  options: Partial<Config> = {},
  encounter: Partial<Encounter> = {},
  sample = 0,
) => {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    enemyLevel: 80,
    enemySpd: 1,
    cycles: 1,
    strategy: 'auto',
    samples: 1,
    sp: 5,
    team,
    ...options,
    encounter: {
      ...defaultEncounter(),
      weaknesses: [],
      hp: 1e6,
      toughness: 500,
      rawDamage: 0,
      hitEnergy: 0,
      ...encounter,
    },
  })
  const roster = cfg.team.map(resolve)
  return run(cfg, roster, candidates(roster, false)[0], sample, true)
}
function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, '实际 ' + a + '，独立预期 ' + b)
}

test('银狼强化形态先植入再伤害，同属性天然弱点不产生第二份减抗', () => {
  // https://shouyou.3dmgame.com/gl/584320.html
  for (const native of [false, true]) {
    const { events } = runTeam(
      solo(m('1006', 100)),
      // 独立检验“使用战技但天然已有弱点”的效果，自动决策会选择普攻。
      { resistance: 20, strategy: 'smart' },
      { weaknesses: native ? ['量子'] : [] },
    )
    const hit = events[0]
    near(hit.energy, 20 + 5 + 30)
    near(hit.frame!.toughness, 480)
    near(hit.damage, 1000 * 1.96 * 0.45 * (1 - 0.2 + 0.13 + (native ? 0 : 0.2)))
  }
})

test('银狼按效果命中每满 10% 转 10% 攻击，上限五层，佩拉的全队命中参与计算', () => {
  for (const [ehr, stacks] of [
    [0, 0],
    [9.9, 0],
    [10, 1],
    [49.99, 4],
    [50, 5],
    [87, 5],
  ]) {
    const hero = m('1006', 100, { ehr })
    const base = resolve(hero).baseAtk
    const hit = runTeam(solo(hero)).events[0]
    near(hit.damage, (1000 + base * 0.1 * stacks) * 1.96 * 0.45 * 1.33)
  }
  const hero = m('1006', 100)
  const hit = runTeam([hero, m('1106'), m('1211'), m('1104')]).events[0]
  near(hit.damage, (1000 + resolve(hero).baseAtk * 0.1) * 1.96 * 0.45 * 1.33)
})

test('银狼终结技减防先于本次伤害，当前次攻击后的随机缺陷不反向修改伤害', () => {
  const c = runTeam(solo(m('1006', 1, { start: 100 })))
  assert.equal(c.events[0].action, '终结技')
  near(c.events[0].damage, (3800 * 0.9) / (2 - 0.45))
  near(c.events[0].energy, 5)
})

test('佩拉终结技通解按敌方行动消耗两次，友方攻击不提前移除，天赋回能只结算一次', () => {
  // https://wiki.biligame.com/sr/佩拉
  const { events } = runTeam([m('1106', 1, { start: 100 }), m('1105', 120), m('1211'), m('1104')], {
    cycles: 3,
    enemySpd: 100,
  })
  near(events[0].energy, 5 + 10)
  const hits = events.filter((e) => e.slot === 1)
  near(hits[0].damage, (1000 * 0.9) / (2 - 0.4))
  near(hits[1].damage, (1000 * 0.9) / (2 - 0.4))
  near(hits[2].damage, (1000 * 0.9) / 2)
})

test('佩拉战技先驱散敌方防御，追歼只覆盖下一次攻击', () => {
  const { events } = runTeam(
    solo(m('1106', 130)),
    { cycles: 2, strategy: 'smart' },
    { modifiers: { enemyDef: 40, slow: 0, slowChance: 0 } },
  )
  const hits = events.filter((e) => e.slot === 0)
  assert.deepEqual(
    hits.map((e) => e.action),
    ['战技', '战技', '战技'],
  )
  near(hits[0].damage, 2100 * 0.45)
  near(hits[1].damage, 2100 * 0.45 * 1.2)
  near(hits[2].damage, 2100 * 0.45)
})

test('阮·梅战技按实战击破特攻的 10% 整档提高增伤，速度仅按其他人的基础速度上调', () => {
  // https://wiki.biligame.com/sr/阮•梅
  for (const [baseBreak, delta] of [
    [99, 0],
    [109.9, 0],
    [110, 6],
    [159.99, 30],
    [160, 36],
    [240, 36],
  ]) {
    const c = runTeam([m('1303', 150, { break: baseBreak }), m('1105', 100), m('1211'), m('1104')])
    const [skill, basic] = c.events
    near(skill.speed, 150)
    near(skill.energy, 35)
    near(basic.speed, 100 + 98 * 0.1)
    near(basic.av, 10000 / (100 + 98 * 0.1))
    near(basic.damage, 1000 * 0.45 * (1.32 + delta / 100))
  }
})

test('阮·梅增加削韧、附加击破伤害，残梅绽在尝试恢复时仅延后一次', () => {
  const c = runTeam(
    [m('1303', 150, { start: 100 }), m('1105', 100), m('1211'), m('1104')],
    { enemySpd: 100 },
    { weaknesses: ['物理'], toughness: 15 },
  )
  const strike = c.events.find((e) => e.slot === 1 && e.action === '普攻')!
  near(strike.frame!.toughness, 0)
  const unitBreak = 3767.5533 * (0.5 + 15 / 40) * 1.2 * 1.25 * 0.5
  near(strike.frame!.breakDamage, unitBreak * 2 * 0.9)
  const extra = c.events.filter((e) => e.name === '阮·梅' && e.action === '击破结算')
  assert.equal(extra.length, 2)
  near(extra[0].damage, unitBreak * 1.2)
  near(extra[1].damage, unitBreak * 0.5)
  const delays = c.events.filter((e) => e.action === '延后恢复')
  assert.equal(delays.length, 1)
  near(delays[0].av, 125)
  near(c.events.find((e) => e.action === '敌方攻击')!.av, 125 + 10 + 20 * 0.2)
})

test('寒鸦首次战技算一次承负，随后每两次合格攻击返 1 点与 2 能量，合计触发两次', () => {
  // https://www.miyoushe.com/ys/article/46249214
  const c = runTeam([m('1215', 130), m('1003', 120), m('1109', 110), m('1103', 100)])
  const first = c.events.slice(0, 4)
  assert.deepEqual(
    first.map((e) => e.sp),
    [4, 4, 3, 3],
  )
  assert.deepEqual(
    first.map((e) => e.energyTeam[0]),
    [30, 32, 32, 34],
  )
  near(first[1].damage, 2000 * 1.3 * 0.45)
})

test('寒鸦四件信使先提高自身速度，再按当时速度快照转给主输出', () => {
  // https://ol.3dmgame.com/gl/253517_2.html
  const hanya = m('1215', 34.4, {
    mode: 'gear',
    cone: '',
    set1: '114',
    set2: '114',
    start: 100,
    err: 0,
  })
  // 基础 110，行迹 9，信使两件 6%，固定 34.4，实战面板合计 160。
  const carry = m('1003', 100)
  const c = runTeam([hanya, carry, m('1105'), m('1211')])
  const hero = c.events.filter((e) => e.slot === 1)
  const speed = (160 + 110 * 0.12) * 0.2
  near(hero[0].speed, 100 + 96 * 0.12 + speed)
  near(hero[1].speed, 100 + speed)
  near(hero[0].av, 10000 / (100 + 96 * 0.12 + speed))
  near(hero[1].av, hero[0].av + 10000 / (100 + speed))
})

test('驭空战技获得两层鸣弦号令，自己施放战技也回 2 能量，覆盖之后两位友方', () => {
  // https://www.gamersky.com/handbook/202307/1613653.shtml
  const party = [m('1207', 140), m('1105', 120), m('1211', 100), m('1103', 80)]
  const c = runTeam(party)
  const [skill, first, second, third] = c.events
  assert.equal(skill.action, '战技')
  assert.deepEqual(
    [skill, first, second, third].map((e) => e.energyTeam[0]),
    [32, 34, 36, 36],
  )
  near(first.damage, (1000 + resolve(party[1]).baseAtk * 0.8) * 0.45)
  near(second.damage, (1000 + resolve(party[2]).baseAtk * 0.8) * 0.45)
  // 第三位希露瓦已无号令，战技 140% 加触电附伤 72%。
  near(third.damage, 1000 * 2.12 * 0.45)
})

test('驭空无战技点时的引弓附伤与虚数增伤，首次普攻双倍削韧', () => {
  const first = runTeam(solo(m('1207', 100)), { sp: 0 }, { weaknesses: ['虚数'] }).events[0]
  assert.equal(first.action, '普攻')
  near(first.damage, 1000 * (1 + 0.8) * 1.12 * 0.45)
  near(first.frame!.toughness, 480)
  near(first.energy, 20)
})

test('驭空额外能力对第一个可抵抗的减速生效，保护自己的首次自然行动', () => {
  const party = solo(m('1207', 90))
  let checked = false
  for (let sample = 0; sample < 30; sample++) {
    const c = runTeam(
      party,
      { enemySpd: 100 },
      { rawDamage: 100, modifiers: { enemyDef: 0, slow: 20, slowChance: 100 } },
      sample,
    )
    if (c.events[0].target !== '驭空') continue
    checked = true
    const hit = c.events.find((e) => e.slot === 0)!
    near(hit.av, 10000 / 90)
    near(hit.speed, 90)
    break
  }
  assert.ok(checked)
})

test('素裳战技完成击破后必出剑势，后续行动享受 20% 基础速度和 15% 行动提前', () => {
  const hero = m('1206', 140)
  const cfg = runTeam(solo(hero), {}, { weaknesses: ['物理'], toughness: 20 })
  const [first, second] = cfg.events
  assert.equal(first.additions?.filter((a) => a.name === '剑势').length, 1)
  near(first.frame!.toughness, 0)
  near(first.av, 10000 / 140)
  const speed = 140 + resolve(hero).c.spd * 0.2
  near(second.speed, speed)
  near(second.av, first.av + 8500 / speed)
  assert.equal(second.additions?.filter((a) => a.name === '剑势').length, 1)
})

test('素裳终结技不计常规回合，立即进入下一次行动，已击破时得到三次剑势', () => {
  const c = runTeam(solo(m('1206', 1, { start: 100 })), {}, { weaknesses: ['物理'], toughness: 30 })
  const [ult, skill] = c.events
  assert.equal(ult.action, '终结技')
  assert.equal(skill.action, '战技')
  near(ult.av, 0)
  near(skill.av, 0)
  assert.equal(skill.additions?.filter((a) => a.name === '剑势').length, 3)
  assert.deepEqual([c.units[0].turns, c.units[0].ults], [1, 1])
})

test('彦卿战技伤害后才获得智剑连心，暴击加速在下一次行动生效', () => {
  // https://news.17173.com/content/03152024/120004651.shtml
  const hero = m('1209', 130, { crit: 100, cd: 100 })
  const c = runTeam(solo(hero), { enemyRes: 100 })
  const hits = c.events.filter((e) => e.slot === 0 && e.action === '战技')
  assert.equal(hits.length, 2)
  near(hits[0].damage, 2200 * 2 * 0.45)
  near(hits[1].damage, 2200 * 2.3 * 0.45)
  near(hits[1].av, 10000 / 130 + 10000 / (130 + resolve(hero).c.spd * 0.1))
})

test('彦卿智剑连心随实际受伤解除，完全由盾吸收时保留', () => {
  const hero = m('1209', 130, { crit: 100, cd: 100 })
  const team = [hero, m('1104'), m('1105'), m('1211')]
  let checked = false
  for (let sample = 0; sample < 100; sample++) {
    const exposed = runTeam(team, { enemySpd: 100, enemyRes: 100 }, { rawDamage: 100 }, sample)
    if (exposed.events.find((e) => e.action === '敌方攻击')?.target !== '彦卿') continue
    const shielded = runTeam(
      [hero, m('1104', 1, { start: 100 }), ...team.slice(2)],
      { enemySpd: 100, enemyRes: 100 },
      { rawDamage: 100 },
      sample,
    )
    assert.equal(shielded.events.find((e) => e.action === '敌方攻击')?.target, '彦卿')
    const strike = (v: typeof exposed) =>
      v.events.filter((e) => e.slot === 0 && e.action === '战技')[1].damage
    near(strike(exposed), 2200 * 2 * 0.45)
    near(strike(shielded), 2200 * 2.3 * 0.45)
    checked = true
    break
  }
  assert.ok(checked)
})
