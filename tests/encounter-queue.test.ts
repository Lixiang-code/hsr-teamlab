import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configSchema,
  defaultConfig,
  resolve,
  template,
  type Config,
  type Encounter,
  type Member,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

// 同级防御乘区 0.5，正常韧性再乘 0.9。关闭角色暴伤，打断暴击伤害的随机性。
// 目标和队伍全部由公开配置生成，事件顺序由 run 驱动。
const L = 3767.5533
const unit = (id: string, spd = 1, extra: Partial<Member> = {}): Member => ({
  ...template(id, spd),
  cone: '',
  atk: 1000,
  hp: 10000,
  def: 1000,
  crit: 0,
  cd: 0,
  bonus: 0,
  err: 100,
  start: 0,
  ...extra,
})
const solo = (id: string, spd = 120, extra: Partial<Member> = {}) => [
  unit(id, spd, extra),
  unit('1105'),
  unit('1211'),
  unit('1110'),
]
function scene(team: Member[], enemy: Partial<Encounter> = {}, params: Partial<Config> = {}): Config {
  return configSchema.parse({
    ...defaultConfig(),
    samples: 1,
    sp: 5,
    strategy: 'auto',
    cycles: 1,
    enemyLevel: 80,
    enemySpd: 1,
    team,
    encounter: { hp: 1000000, toughness: 100, weaknesses: [], rawDamage: 0, hitEnergy: 0, ...enemy },
    ...params,
  })
}
function trial(cfg: Config, sample = 0, trace = true) {
  const team = cfg.team.map(resolve)
  return run(cfg, team, candidates(team, false)[0], sample, trace)
}
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `实算 ${actual}，期望 ${expected}`)
}

test('同一动作造成风击破和半血，姬子与黑塔各追击一次，风化先于敌方行动', () => {
  // 真击破仍乘 0.9，首击约 3713。以 7200 生命保留同一次攻击穿过半血的测试条件。
  const cfg = scene(
    [unit('1002', 120), unit('1003'), unit('1013'), unit('1105')],
    { hp: 7200, toughness: 20, weaknesses: ['风'] },
    { enemyRes: 0, enemySpd: 100 },
  )
  const { events, combat, total } = trial(cfg)
  assert.ok(combat)
  const first = 10000 / 120
  const instant = L * 1.5 * 0.5 * 0.9
  near(combat.breakAV!, first)
  assert.equal(events[0].hits, 4)
  near(events[0].damage, 1000 * 2.6 * 0.45 + instant)
  near(events[0].frame!.breakDamage, instant)
  const follow = events.filter((e) => e.action === '追加攻击')
  assert.equal(follow.length, 2)
  for (const e of follow) {
    near(e.av, first)
    assert.equal(e.sp, 4)
    assert.equal(e.frame!.toughness, 0)
  }
  near(follow.find((e) => e.name === '姬子')!.damage, 1000 * 1.4 * 0.5)
  near(follow.find((e) => e.name === '黑塔')!.damage, 1000 * 0.4 * 0.5)
  const last = events.at(-1)!
  assert.equal(last.action, '持续伤害')
  near(last.av, (10000 * 1.25) / 100)
  // 旧样本用 100% 效果抵抗屏蔽姬子灼烧，却没有抵抗风化。统一判定后，零抵抗样本还有灼烧 150。
  const burn = events.find((e) => e.action === '持续伤害' && e.name === '姬子')!
  near(burn.damage, 1000 * 0.3 * 0.5)
  assert.equal(last.name, '丹恒')
  near(last.damage, 7200 - 1000 * 2.6 * 0.45 - instant - 700 - 200 - 150)
  near(total, 7200)
  assert.equal(combat.clearAV, 125)
  assert.equal(combat.enemyTurns, 0)
})

test('冰击破在 125 AV 解冻并跳过行动，175 AV 恢复韧性并攻击', () => {
  const cfg = scene(solo('1106'), { toughness: 20, weaknesses: ['冰'] }, { enemySpd: 100, cycles: 2 })
  const { events, combat } = trial(cfg)
  assert.ok(combat)
  const skip = events.find((e) => e.action === '跳过行动')!
  const strike = events.find((e) => e.action === '敌方攻击')!
  near(skip.av, 125)
  near(strike.av, 175)
  assert.equal(skip.frame!.toughness, 0)
  assert.equal(strike.frame!.toughness, 20)
  assert.equal(combat.enemyTurns, 1)
  near(combat.breakDamage, L * 0.5 * 0.9 + L * 0.5)
  const attacks = events.filter((e) => e.action === '战技')
  near(attacks[0].damage, 1000 * 2.1 * 0.45 + L * 0.5 * 0.9)
  near(attacks[1].damage, 1000 * 2.1 * 0.5)
})

test('神君动态变速保留已走路程，五段与八段分别削韧 25 和 40，无额外战技点消耗', () => {
  for (const opening of [false, true]) {
    const cfg = scene(
      solo('1204', 100, { start: opening ? 100 : 0, crit: 100 }),
      { weaknesses: ['雷'] },
      { cycles: 2 },
    )
    const { events } = trial(cfg)
    const summon = events.find((e) => e.action === '追加攻击')!
    const before = opening ? 6 : 3
    const n = before + 2
    // 初始速度 60，开局终结技增加三段后改为 90。100 AV 时战技增加两段。
    const gap = 10000 - 100 * (60 + (before - 3) * 10)
    near(summon.av, 100 + gap / (60 + (n - 3) * 10))
    assert.equal(summon.hits, n)
    assert.equal(summon.sp, 4)
    assert.equal(summon.frame!.toughness, 100 - (opening ? 20 : 0) - 10 - n * 5)
    near(summon.damage, 1000 * 0.66 * n * (n >= 6 ? 1.25 : 1) * 0.45)
  }
})

test('桑博五层风化、卡芙卡触电与桂乃芬灼烧共同引爆，回合初保留原有持续伤害', () => {
  const cfg = scene(
    [unit('1108', 125, { ehr: 60 }), unit('1210', 75), unit('1005', 90), unit('1105')],
    {},
    { enemySpd: 80 },
  )
  const { events } = trial(cfg)
  const triggers = events.filter((e) => e.action === '追加攻击')
  assert.equal(triggers.length, 2)
  for (const hit of triggers) near(hit.damage, 1000 * 1.4 * 0.45)
  // 65% 基础命中 × 1.6 超过 100%，桑博五段必叠满。桂乃芬对灼烧目标有 20% 增伤。
  const base = [1000 * 0.52 * 5, 1000 * 2.182 * 1.2, 1000 * 2.9]
  const dot = events.filter((e) => e.action === '持续伤害')
  assert.equal(dot.length, 6)
  for (const [i, raw] of base.entries()) {
    const [explosion, tick] = dot.filter((e) => e.slot === i)
    near(explosion.av, 10000 / 90)
    near(explosion.damage, raw * 0.45 * 0.75)
    near(tick.av, 125)
    // 引爆使敌人获得一层吞火，之后的回合初伤害提高 7%。
    near(tick.damage, raw * 0.45 * 1.07)
  }
})

test('桂乃芬终结技只引爆灼烧，桑博终结技的持续伤害易伤和吞火相加', () => {
  const cfg = scene(
    [
      unit('1108', 125, { ehr: 60, start: 100 }),
      unit('1210', 75, { start: 75 }),
      unit('1105'),
      unit('1211'),
    ],
    {},
    { enemySpd: 80 },
  )
  const dot = trial(cfg).events.filter((e) => e.action === '持续伤害')
  assert.equal(dot.length, 3)
  assert.equal(dot[0].slot, 1)
  near(dot[0].av, 100)
  near(dot[0].damage, 1000 * 2.182 * 1.2 * 0.45 * 1.3 * 0.92)
  const natural = dot.slice(1)
  near(natural.find((e) => e.slot === 0)!.damage, 1000 * 0.52 * 5 * 0.45 * (1 + 0.3 + 0.07))
  near(natural.find((e) => e.slot === 1)!.damage, 1000 * 2.182 * 1.2 * 0.45 * (1 + 0.3 + 0.07))
})

test('卡芙卡满能开场立即引爆触电并强化下一次追击，后续追击不再引爆', () => {
  const cfg = scene([
    unit('1005', 1, { start: 100 }),
    unit('1105', 125),
    unit('1211', 110),
    unit('1110', 100),
  ])
  const result = trial(cfg)
  const follow = result.events.filter((e) => e.action === '追加攻击')
  const dot = result.events.filter((e) => e.action === '持续伤害')
  assert.equal(follow.length, 2)
  assert.equal(dot.length, 2)
  near(dot[0].av, 0)
  near(dot[0].damage, 1000 * 2.9 * 0.45 * 1.2)
  near(dot[1].av, 80)
  near(dot[1].damage, 1000 * 2.9 * 0.45 * 0.8)
})

test('真理医生终结技由接下来两次队友攻击触发，追击不消耗自然行动', () => {
  const cfg = scene([
    unit('1305', 1, { start: 100 }),
    unit('1105', 125),
    unit('1211', 110),
    unit('1110', 100),
  ])
  const result = trial(cfg)
  const follow = result.events.filter((e) => e.action === '追加攻击')
  assert.equal(follow.length, 2)
  for (const [i, hit] of follow.entries()) {
    assert.equal(hit.slot, 0)
    near(hit.av, 10000 / [125, 110][i])
    near(hit.damage, 1000 * 2.7 * 0.45)
  }
  assert.equal(result.units[0].turns, 0)
  assert.equal(result.units[0].ults, 1)
})

test('真理医生面对三种负面效果时战技必追击，只结算一次', () => {
  const cfg = scene([unit('1108', 125, { ehr: 60 }), unit('1210', 75), unit('1305', 90), unit('1105')])
  // 风化、灼烧、效果抵抗降低。追击率 40% + 3 × 20%。
  for (let i = 0; i < 16; i++) {
    const hits = trial(cfg, i).events.filter((e) => e.action === '追加攻击')
    assert.equal(hits.length, 1)
    assert.equal(hits[0].slot, 2)
    near(hits[0].av, 10000 / 90)
  }
})

test('克拉拉前两次强化反击不限制受击者，之后只在自己受击时反击', () => {
  const cfg = scene(solo('1107', 1, { start: 100 }), { rawDamage: 500 }, { enemySpd: 200, cycles: 2 })
  for (let sample = 0; sample < 16; sample++) {
    const { events } = trial(cfg, sample)
    const strikes = events.filter((e) => e.action === '敌方攻击')
    assert.equal(strikes.length, 4)
    for (const [i, strike] of strikes.entries()) {
      const hits = events.filter((e) => e.action === '追加攻击' && e.av === strike.av)
      const counter = i < 2 || strike.target === '克拉拉'
      assert.equal(hits.length, Number(counter))
      if (counter) near(hits[0].damage, 1000 * (i < 2 ? 3.2 : 1.6) * 1.3 * 0.45)
    }
  }
})

test('三月七与杰帕德的全队护盾联动，每回合最多两次反击', () => {
  const cfg = scene(
    [unit('1001'), unit('1104', 1, { start: 100 }), unit('1211'), unit('1110')],
    { rawDamage: 200 },
    { enemySpd: 250 },
  )
  const { events } = trial(cfg)
  const attacks = events.filter((e) => e.action === '敌方攻击')
  assert.equal(attacks.length, 3)
  for (const strike of attacks) near(strike.frame!.absorbed, 100)
  const hits = events.filter((e) => e.action === '追加攻击')
  assert.equal(hits.length, 2)
  for (const [i, event] of hits.entries()) {
    near(event.av, 40 * (i + 1))
    near(event.damage, 1000 * 0.45)
  }
})

test('引爆击杀按剩余生命截断，清场后同一时刻不再发动已就绪的终结技', () => {
  const cfg = scene(
    [unit('1005', 1, { start: 100 }), unit('1003', 1, { start: 100 }), unit('1013'), unit('1105')],
    { hp: 1000 },
  )
  const { events, combat } = trial(cfg)
  assert.equal(combat!.clearAV, 0)
  assert.equal(events.length, 2)
  near(events[0].damage, 1000 * 0.8 * 0.45)
  near(events[1].damage, 640)
  near(events[1].total, 1000)
  assert.equal(combat!.remainingHP, 0)
})

test('死亡角色不再出手，团灭立即停表，所有样本的分类、角色、事件和敌方生命相符', () => {
  const deadly = scene(
    [unit('1107', 1, { start: 100 }), unit('1204'), unit('1003'), unit('1002')],
    { rawDamage: 100000 },
    { enemySpd: 500 },
  )
  const mixed = scene(
    [
      unit('1108', 125, { ehr: 60 }),
      unit('1210', 110),
      unit('1005', 130),
      unit('1107', 100, { start: 100 }),
    ],
    { hp: 50000, toughness: 60, rawDamage: 12000, weaknesses: ['风', '物理', '火', '雷'] },
    { enemySpd: 175, cycles: 5 },
  )
  for (const cfg of [deadly, mixed]) {
    for (let sample = 0; sample < 24; sample++) {
      const result = trial(cfg, sample)
      assert.deepEqual({ ...result, events: [], timeline: [] }, trial(cfg, sample, false))
      const { events, total, combat, units } = result
      assert.ok(combat)
      let cumulative = 0
      let hp = cfg.team.map((x) => x.hp)
      for (const [j, e] of events.entries()) {
        // 已存在的持续伤害可以在施加者倒下后继续结算，主动出手与追击不可以。
        if (e.slot < 4 && ['普攻', '战技', '终结技', '追加攻击'].includes(e.action))
          assert.ok(hp[e.slot] > 0)
        assert.ok(e.frame)
        hp = e.frame.hp
        cumulative += e.damage
        near(cumulative, e.total)
        near(cumulative + e.frame.enemyHP, cfg.encounter!.hp)
        if (e.frame.enemyHP === 0 || hp.every((v) => v === 0)) assert.equal(j, events.length - 1)
      }
      near(total, cumulative)
      near(total, combat.direct + combat.follow + combat.breakDamage + combat.dot)
      near(
        total,
        units.reduce((s, u) => s + u.damage, 0),
      )
      near(total, cfg.encounter!.hp - combat.remainingHP)
      if (cfg === deadly) {
        assert.equal(combat.defeat, true)
        assert.equal(combat.enemyTurns, 4)
        near(events.at(-1)!.av, 80)
      }
    }
  }
})
