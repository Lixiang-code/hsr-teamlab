import assert from 'node:assert/strict'
import test from 'node:test'
import {
  chars,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
  type Encounter,
  type Member,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { techniques } from '../src/engine/techniques'

const m = (id: string, spd = 1, x: Partial<Member> = {}): Member => ({
  ...template(id, spd),
  cone: '',
  start: 0,
  crit: 0,
  cd: 0,
  atk: 1000,
  hp: 4000,
  def: 1000,
  bonus: 0,
  err: 100,
  ...x,
})
const team = (unit: Member) => [
  unit,
  ...['1105', '1211', '1110', '1104']
    .filter((id) => id !== unit.id)
    .slice(0, 3)
    .map((id) => m(id)),
]
function config(
  party: Member[],
  active: string[],
  enemy: Partial<Encounter> = {},
  extra: Partial<Config> = {},
) {
  return {
    ...defaultConfig(),
    enemyLevel: 80,
    enemySpd: 1,
    cycles: 1,
    sp: 3,
    strategy: 'auto' as const,
    samples: 1,
    team: party,
    ...extra,
    encounter: {
      ...defaultEncounter(),
      hp: 1e6,
      toughness: 100,
      weaknesses: [],
      rawDamage: 0,
      hitEnergy: 0,
      techniques: active,
      ...enemy,
    },
  }
}
function simulate(c: Config, trace = true) {
  const cfg = configSchema.parse(c)
  const roster = cfg.team.map(resolve)
  return run(cfg, roster, candidates(roster, false)[0], 0, trace)
}
function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, '实际 ' + a + '，预期 ' + b)
}

test('96 个角色形态逐个开战，所有秘技都在开始时点结算且不占用自然回合', () => {
  for (const c of chars) {
    const cfg = config(team(m(c.id, 100)), [c.id])
    const v = simulate(cfg)
    const start = v.timeline[0]
    assert.equal(start.kind, 'start', c.name)
    assert.equal(start.av, 0, c.name)
    assert.equal(start.stages.filter((x) => x.label === '秘技准备').length, 1, c.name)
    assert.ok(
      start.stages.some((x) => x.note.includes(c.name)),
      c.name,
    )
    assert.equal(v.timeline.filter((t) => t.kind === 'turn' && t.av === 0).length, 0, c.name)
    // 镜流的朔望可触发同刻转魄与第二个真正的常规行动。
    assert.equal(
      v.units[0].turns,
      v.timeline.filter((t) => t.kind === 'turn' && t.owner === c.name).length,
      c.name,
    )
    assert.ok(
      v.events
        .slice(0, start.end)
        .every(
          (e) =>
            e.av === 0 &&
            e.sp === cfg.sp + (c.id === '1501' ? 2 : Number(['1408', '1410'].includes(c.id))),
        ),
      c.name,
    )
    assert.deepEqual({ ...v, events: [], timeline: [] }, simulate(cfg, false), c.name)
    assert.ok(Number.isFinite(v.total) && v.total >= 0, c.name)
    if (c.id === '1407')
      assert.ok(
        v.events
          .slice(0, start.end)
          .some((e) => e.action === '秘技召唤' && e.frame?.memos?.some((m) => m.name === '死龙')),
      )
    else if (c.id === '1507') assert.ok(start.stages.some((x) => x.note.includes(c.name)))
    else if (c.id === '1510') assert.ok(start.stages.some((x) => x.note.includes(c.name)))
    else if (techniques[c.id].kind === 'attack')
      assert.ok(
        v.events.slice(0, start.end).some((e) => e.action === '秘技先攻'),
        c.name,
      )
  }
})

test('开场配置拒绝队外、重复和领域或先攻冲突，领域允许配一名攻击者', () => {
  const party = [m('1003'), m('1212'), m('1207'), m('1006')]
  for (const invalid of [['1101'], ['1003', '1003'], ['1003', '1212'], ['1207', '1006']])
    assert.equal(configSchema.safeParse(config(party, invalid)).success, false)
  assert.ok(configSchema.safeParse(config(party, ['1212', '1006'])).success)
  const empty = config(party, [])
  const noTech: Config = structuredClone(empty)
  delete noTech.encounter!.techniques
  assert.deepEqual(simulate(empty), simulate(noTech))
})

test('阮·梅免费战技不动行动路程或战技点，享受回能效率，后续普通回合照常回能', () => {
  const cfg = config(team(m('1303', 100, { err: 120 })), ['1303'], {}, { sp: 0 })
  const v = simulate(cfg)
  const [opening, basic] = v.events
  assert.deepEqual([opening.av, opening.action, opening.sp, opening.energy], [0, '秘技战技', 0, 36])
  assert.deepEqual([basic.av, basic.action, basic.sp, basic.energy], [100, '普攻', 1, 66])
  assert.equal(v.units[0].turns, 1)
  near(basic.damage, 1000 * 1.32 * 0.45)
})

test('攻击类秘技按开场弱点削韧，阮·梅自动战技在先攻之后生效', () => {
  const party = [m('1303'), m('1008', 110), m('1105'), m('1211')]
  const cfg = config(party, ['1303', '1008'], { weaknesses: ['雷'] })
  const v = simulate(cfg)
  const [hit, free, normal] = v.events
  assert.deepEqual([hit.action, free.action], ['秘技先攻', '秘技战技'])
  near(hit.damage, 1000 * 0.8 * 0.45)
  near(hit.frame!.toughness, 80)
  near(normal.frame!.toughness, 50)
  assert.equal(v.timeline[0].end, 2)
})

test('镜流开场获得朔望和能量，冻结按生命上限结算，常规战技与转魄后的行动分开', () => {
  const v = simulate(config(team(m('1212', 100)), ['1212'], {}, { enemySpd: 120 }))
  const [thaw, skip, normal, enhanced] = v.events
  near(thaw.av, 10000 / 120)
  near(thaw.damage, 4000 * 0.8 * 0.45)
  near(thaw.energy, 15)
  assert.equal(skip.action, '跳过行动')
  assert.deepEqual([normal.action, enhanced.action], ['战技', '强化战技'])
  near(normal.av, 100)
  near(enhanced.av, 100)
  assert.equal(v.units[0].turns, 2)
  const points = v.timeline.filter((t) => t.owner === '镜流' && t.kind === 'turn')
  assert.equal(points.length, 2)
  assert.equal(points[0].end, points[1].start)
})

test('冻结被完全抵抗时不影响镜流自身开战资源', () => {
  const v = simulate(config(team(m('1212', 100)), ['1212'], { controlRes: 100 }, { enemySpd: 120 }))
  const [enemy, normal, enhanced] = v.events
  assert.equal(enemy.action, '敌方攻击')
  assert.equal(enemy.energyTeam[0], 15)
  assert.equal(normal.action, '战技')
  assert.equal(enhanced.action, '强化战技')
})

test('银狼无视弱点削韧 20，量子击破以目标韧性和 80 级系数独立验算', () => {
  for (const t of [20, 30]) {
    const v = simulate(config(team(m('1006')), ['1006'], { toughness: t }))
    const e = v.events[0]
    const instant = t === 20 ? 3767.5533 * 0.5 * (0.5 + 20 / 40) * 0.5 * 0.9 : 0
    near(e.damage, 1000 * 0.8 * 0.45 + instant)
    near(e.frame!.toughness, t - 20)
    near(e.frame!.breakDamage, instant)
    assert.equal(v.combat!.breakAV, t === 20 ? 0 : null)
    assert.equal(e.energy, 20) // 角色开场行迹，不是额外一次秘技回能。
    assert.equal(v.units[0].turns, 0)
  }
})

test('银狼秘技与击破的缺陷判定彼此独立', () => {
  // https://www.taptap.cn/moment/639469243879917839
  for (const [toughness, attempts] of [
    [20, 2],
    [30, 1],
  ]) {
    const v = simulate(config(team(m('1006')), ['1006'], { toughness }))
    assert.equal(v.timeline[0].stages.filter((s) => s.label === '缺陷').length, attempts)
  }
})

test('强化卡芙卡秘技施加触电，首个敌方回合开始结算，随后战技按 75% 引爆', () => {
  const v = simulate(config(team(m('1005', 100)), ['1005'], {}, { enemySpd: 120 }))
  const [opening, tick, enemy, skill, detonate] = v.events
  near(opening.damage, 1000 * 0.5 * 0.45)
  near(tick.damage, 1000 * 2.9 * 0.45)
  near(tick.av, enemy.av)
  assert.equal(tick.action, '持续伤害')
  assert.equal(skill.action, '战技')
  near(detonate.damage, 1000 * 2.9 * 0.45 * 0.75)
  near(detonate.av, skill.av)
})

test('卡芙卡触电被抵抗时保留秘技直伤，不产生持续伤害或引爆', () => {
  const v = simulate(config(team(m('1005', 100)), ['1005'], {}, { enemySpd: 120, enemyRes: 100 }))
  near(v.events[0].damage, 225)
  assert.equal(v.events.filter((e) => e.action === '持续伤害').length, 0)
})

test('布洛妮娅全队增益与黑塔自身增益叠加，按本人完整回合依次移除', () => {
  const party = [m('1013', 120), m('1101'), m('1211'), m('1110')]
  const v = simulate(config(party, ['1013', '1101'], {}, { cycles: 3, sp: 5 }))
  const base = resolve(party[0]).baseAtk
  const hits = v.events.filter((e) => e.action === '战技' && e.slot === 0)
  // 黑塔战技 100%，高血量目标 +20%、行迹 +25%、布洛妮娅行迹 +10%。
  for (const [k, pct] of [55, 55, 40, 0].entries())
    near(hits[k].damage, (1000 + (base * pct) / 100) * 1.55 * 0.45)
})

test('刃按生命上限支付开场消耗，饮月只获一枚逆鳞、不与普通先攻重复扣韧', () => {
  const blade = simulate(config(team(m('1205')), ['1205']))
  near(blade.events[0].damage, 4000 * 0.4 * 0.45)
  near(blade.events[0].frame!.hp[0], 3200)
  near(blade.combat!.taken, 0)
  const il = simulate(config(team(m('1213', 100)), ['1213'], { weaknesses: ['虚数'] }, { sp: 2 }))
  near(il.events[0].frame!.toughness, 90)
  near(il.events[0].damage, 1000 * 1.2 * 0.45)
  assert.equal(il.events[1].action, '三阶强化普攻')
  assert.equal(il.events[1].sp, 0)
  near(il.events[1].frame!.toughness, 50)
})

test('神君首轮从六段起算，账账在首次攻击后才向托帕提供一次 60 能量', () => {
  const jing = simulate(config(team(m('1204')), ['1204']))
  const lord = jing.events.find((e) => e.action === '追加攻击')!
  near(lord.av, 10000 / 90)
  assert.equal(lord.hits, 6)
  near(jing.combat!.damageTags.summon,lord.damage)
  near(jing.combat!.damageTags.follow,lord.damage)
  const numby = simulate(config(team(m('1112')), ['1112'], {}, { cycles: 3, enemySpd: 100 }))
  near(numby.events[0].energyTeam[0], 0)
  const strikes = numby.events.filter((e) => e.action === '追加攻击')
  near(strikes[0].av, 125)
  near(strikes[0].energy, 60)
  near(strikes[1].energy, 60)
})

test('停云开战前恢复 50 点，满能终结技原地插入且不占用普通回合', () => {
  const ids = [m('1202', 1, { start: 70, err: 150 }), m('1003'), m('1105'), m('1211')]
  const v = simulate(config(ids, ['1202']))
  const e = v.events[0]
  assert.deepEqual([e.name, e.action, e.av, e.energy], ['停云', '终结技', 0, 7.5])
  near(e.energyTeam[1], 50)
  assert.equal(v.units[0].turns, 0)
  assert.equal(v.timeline[0].end, 1)
})

test('强化希儿先获得增幅再结算一次必暴伤害，仅保留普通先攻削韧', () => {
  // https://www.prydwen.gg/star-rail/characters/seele
  const v = simulate(
    config(team(m('1102', 100, { crit: 0, cd: 100 })), ['1102'], { weaknesses: ['量子'] }),
  )
  const [opening, normal] = v.events
  assert.equal(opening.crits, 1)
  assert.equal(opening.energy, 0)
  assert.equal(opening.sp, 3)
  near(opening.damage, 1000 * 3.6 * 1.8 * 2 * 1.25 * 0.45)
  near(opening.frame!.toughness, 90)
  near(normal.av, 100)
  assert.equal(v.units[0].turns, 1)
})

test('阮·梅秘技只消耗自己的计时，第一次自然行动前已充能时可在原时点插大', () => {
  const v = simulate(config(team(m('1303', 100, { start: 80 })), ['1303']))
  const [skill, ult, basic] = v.events
  assert.deepEqual([skill.action, skill.av, skill.energy, skill.sp], ['秘技战技', 0, 130, 3])
  assert.deepEqual([ult.action, ult.av, ult.energy, ult.sp], ['终结技', 0, 5, 3])
  assert.equal(v.timeline[0].end, 2)
  near(basic.av, 100)
  near(basic.damage, 1000 * 1.32 * 1.25 * 0.45)
})

test('战前护盾、白露生息与罗刹结界不消耗常规行动，存护开拓者持盾入场回能', () => {
  const party = [m('8003', 100), m('1104'), m('1211'), m('1203')]
  const cfg = config(
    party,
    party.map((x) => x.id),
  )
  const v = simulate(cfg)
  const first = v.events[0]
  assert.equal(first.action, '战技')
  near(first.energy, 35)
  near(first.av, 100)
  near(first.frame!.shield[0], 684)
  near(first.frame!.shield[1], 390)
  near(first.sp, 2)
  assert.equal(v.units[0].turns, 1)
})

test('战前干扰与领域可以共存，桑博延后和真理医生减速分别作用于路程和速度', () => {
  const party = [m('1108'), m('1305'), m('1105'), m('1211')]
  for (const [resistance, speed] of [
    [0, 85],
    [100, 100],
  ]) {
    const cfg = config(party, ['1108', '1305'], {}, { enemySpd: 100, enemyRes: resistance })
    const hit = simulate(cfg).events.find((e) => e.action === '敌方攻击')!
    near(hit.av, 12500 / speed)
  }
})
