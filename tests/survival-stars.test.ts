import test from 'node:test'
import assert from 'node:assert/strict'
import { Cleanse } from '../src/engine/cleanse'
import { Survival } from '../src/engine/survival'
import { survivalStarNotes } from '../src/engine/survivalStars'
import {
  resolve,
  template,
  defaultConfig,
  defaultEncounter,
  configSchema,
  type Member,
} from '../src/engine/model'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

const member = (id: string, eidolon = 0, extra: Partial<Member> = {}): Member => ({
  ...template(id, 1),
  eidolon,
  cone: '',
  atk: 1000,
  hp: 4000,
  def: 1000,
  crit: 0,
  cd: 0,
  bonus: 0,
  err: 100,
  start: 0,
  ...extra,
})
function setup(...people: Member[]) {
  const roster = people.map(resolve),
    s = new Survival(roster, 23, 0)
  const energy: number[][] = [],
    advance: number[][] = []
  s.hooks.charge = (i, n, scaled) => energy.push([i, n, +scaled])
  s.hooks.advance = (i, n) => advance.push([i, n])
  s.open()
  return { s, roster, energy, advance }
}
const ally = member('1002', 0, { hp: 10000 })
function tick(s: Survival, i: number) {
  const n = s.start(i)
  s.end(i)
  return n
}
function near(x: number, y: number) {
  assert.ok(Math.abs(x - y) < 1e-6, '实际 ' + x + '，预期 ' + y)
}
function hit(s: Survival, t: number, raw: number) {
  for (let k = 0; k < 1000; k++) if (s.strike(k, 0, 80).target === t) return s.strike(k, raw, 80)
  throw new Error('受击目标缺失')
}
function battle(
  hero: Member,
  rawDamage = 0,
  enemySpd = 1,
  changes: Partial<Member> = {},
  seed = 19,
  sp = defaultConfig().sp,
) {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    team: [hero, member('1003', 0, changes), member('1002'), member('1109')],
    enemyLevel: 80,
    cycles: 1,
    strategy: 'auto',
    seed,
    sp,
    enemySpd,
    samples: 1,
    encounter: { ...defaultEncounter(), hp: 1e6, weaknesses: [], hitEnergy: 0, rawDamage },
  })
  const t = cfg.team.map(resolve)
  return run(cfg, t, candidates(t, false)[0], 0, true)
}

test('九名生存角色逐阶从零星魂到六星魂，实战结果有限且可复现', () => {
  assert.deepEqual(Object.keys(survivalStarNotes).sort(), [
    '1001',
    '1104',
    '1105',
    '1110',
    '1203',
    '1208',
    '1211',
    '1217',
    '8003',
  ])
  for (const [id, notes] of Object.entries(survivalStarNotes)) {
    assert.equal(notes.length, 6)
    assert.ok(
      notes.every((n) => /^(已接入|部分|待核)/.test(n)),
      id,
    )
    for (let e = 0; e <= 6; e++) {
      const input = member(id, e, { spd: 140, start: 100 })
      const v = battle(input, 2400, 160)
      assert.deepEqual(v, battle(input, 2400, 160))
      assert.ok(Number.isFinite(v.total) && v.total >= 0)
      for (const a of v.events)
        assert.ok(a.frame?.hp.every((h, j) => h >= 0 && h <= a.frame!.maxHP[j] + 1e-7))
    }
  }
})

test('三月七 2 魂开场盾与 6 魂战技盾分开，只有后者在受益者回合初治疗', () => {
  const { s } = setup(member('1001', 6), ally)
  assert.deepEqual(s.shield, [560, 0])
  s.hp[0] = 2000
  s.hp[1] = 3000
  near(tick(s, 0), 0)
  s.cast(0, 'skill', 1)
  near(s.shield[1], 0.608 * 1000 + 845.5)
  near(tick(s, 1), 0.04 * 10000 + 106)
  hit(s, 1, 5000)
  near(tick(s, 1), 0)
})
test('三月七 1 魂只在终结技冻结成功时回能，3 魂提高直伤和冻结伤害', () => {
  const v = battle(member('1001', 3, { start: 100, ehr: 100 }), 0, 100)
  near(v.events[0].damage, 1620 * 0.45)
  near(v.events[0].energy, 5 + 6)
  near(v.events.find((e) => e.reason.includes('冻结解除') && e.slot === 0)!.damage, 660 * 0.45)
})
test('杰帕德 3 魂提高护盾，4 魂提高全队效果抵抗，6 魂自救恢复至上限并立即行动', () => {
  const { s, advance } = setup(member('1104', 6), ally)
  near(s.star(1).res, 20)
  s.cast(0, 'ult', 0)
  near(s.shield[1], 1000 * 0.48 + 667.5)
  assert.equal(hit(s, 0, 100000).fullEnergy, 0)
  near(s.hp[0], 4000)
  assert.deepEqual(advance, [[0, 100]])
  hit(s, 0, 100000)
  assert.equal(s.alive(0), false)
  near(s.star(1).res, 0)
})
test('杰帕德 1 魂战技保证无抵抗目标冻结，2 魂解冻减速持续一个敌方回合', () => {
  const v = battle(member('1104', 2, { spd: 120 }), 0, 110)
  assert.equal(v.events[0].action, '战技')
  const frozen = v.events.find((x) => x.action === '跳过行动')!
  near(frozen.av, 10000 / 110)
  near(v.events.find((x) => x.action === '敌方攻击')!.av, 10000 / 110 + 5000 / (110 * 0.8))
})

test('娜塔莎受击急救每场一次，低血量星魂与行迹按百分点相加，额外回能每次判定', () => {
  const { s, energy } = setup(member('1105', 5))
  s.strike(0, 5600, 80)
  near(s.hp[0], 1200 + (4000 * 0.15 + 400) * 1.65)
  s.strike(1, 3600, 80)
  near(s.hp[0], 1050)
  assert.deepEqual(energy, [
    [0, 5, 1],
    [0, 5, 1],
  ])
})
test('娜塔莎按施放前的 30% 血线附加独立持续治疗，6 魂普攻额外计算一次生命伤害', () => {
  const { s } = setup(member('1105', 6), ally)
  s.hp[1] = 3000
  near(s.cast(0, 'ult', 0), (0.1472 * 4000 + 409.4) * 1.65)
  near(tick(s, 1), (0.06 * 4000 + 160) * 1.1)
  near(tick(s, 1), 0)
  near(s.cast(0, 'skill', 1), (0.112 * 4000 + 311.5) * 1.1)
  near(tick(s, 1), (0.0768 * 4000 + 213.6) * 1.1)
  near(battle(member('1105', 6, { spd: 100 })).events[0].damage, (1100 + 4000 * 0.4) * 0.45)
})
test('玲可 1、3、4、5、6 魂治疗、两种生命增益、攻击力与效果抵抗各自计时', () => {
  const { s } = setup(member('1110', 6), ally)
  s.hp[1] = 1000
  near(s.cast(0, 'skill', 1), (0.128 * 4000 + 356) * 1.2)
  near(s.max[1], 10000 + (0.08 + 0.06) * 4000 + 222.5)
  near(s.atkBonus(1), 120)
  near(s.star(1).res, 30)
  near(tick(s, 1), ((0.0384 + 0.048) * 4000 + 106.8 + 133.5) * 1.2)
  near(s.atkBonus(1), 0)
  tick(s, 1)
  near(s.max[1], 10000)
  near(s.star(1).res, 0)
})
test('玲可求生反应先于角色自身效果抵抗判断，刷新后重获机会', () => {
  const { s, roster } = setup(member('1110', 2), ally)
  const c = new Cleanse(roster, 1, 0, { enemyDef: 0, slow: 20, slowChance: 100 })
  c.resistOnce = (i) => s.resistOnce(i)
  s.cast(0, 'skill', 1)
  assert.equal(c.struck(1, 0, 100), false)
  assert.equal(c.struck(1, 1), true)
  assert.equal(c.struck(1, 2), true)
  s.cast(0, 'skill', 1)
  assert.equal(c.struck(1, 3), false)
})

test('罗刹按战技前血线分流，低于半血增加治疗，恰好半血时给盾', () => {
  const { s, roster } = setup(member('1203', 6), ally)
  s.hp[1] = 4999
  near(s.cast(0, 'skill', 1), (1000 * 0.64 + 890) * 1.3)
  near(s.shield[1], 0)
  s.hp[1] = 5000
  near(s.cast(0, 'skill', 1), 1530)
  near(s.shield[1], 420)
  near(s.atkBonus(1), roster[1].baseAtk * 0.2)
  near(hit(s, 1, 2000).damage, 1000 * 0.88 - 420)
  const before = s.hp[1]
  s.before(1, 'basic')
  s.after(1, 'basic', true)
  near(s.hp[1] - before, (1000 + 0.2 * roster[0].baseAtk) * 0.192 + 267)
})
test('罗刹 6 魂每个敌人分别按自身两个回合倒计时，清除单个敌人不污染其他敌人', () => {
  const { s } = setup(member('1203', 6))
  s.hooks.enemies = () => [0, 1, 2]
  s.cast(0, 'ult', 0)
  for (let i = 0; i < 2; i++) {
    s.beginEnemy()
    s.endEnemy()
  }
  assert.equal(s.starResistance, 0)
  s.enemyIndex = 1
  assert.equal(s.starResistance, 20)
  s.clearEnemy()
  assert.equal(s.starResistance, 0)
  s.enemyIndex = 2
  assert.equal(s.starResistance, 20)
  s.beginEnemy()
  s.cast(0, 'ult', 0)
  s.endEnemy()
  s.beginEnemy()
  s.endEnemy()
  assert.equal(s.starResistance, 20)
})

test('符玄 1 至 6 魂的阵法、分摊、回能与损血累计，终结技取快照后清空', () => {
  const { s, energy } = setup(member('1208', 6), ally)
  s.cast(0, 'skill', 0)
  near(s.max[0], 4264)
  near(s.star(1).cd, 30)
  near(s.star(1).crit, 1.2)
  hit(s, 1, 1000)
  near(s.taken, 500 * (1 - 0.196))
  s.lose(1, 100)
  near(s.fuUltFlat, 2 * (402 + 100))
  assert.deepEqual(energy, [[0, 5, 1]])
  s.lose(1, 6000)
  near(s.fuUltFlat, 2 * 1.2 * 4264)
  s.cast(0, 'ult', 0)
  near(s.fuUltFlat, 0)
})

test('符玄 2 魂同一次攻击可救回直接目标和分摊者，但不抵挡下一次致命攻击', () => {
  const { s } = setup(member('1208', 2), ally)
  s.cast(0, 'skill', 0)
  hit(s, 1, 100000)
  near(s.fraction(0), 0.7)
  near(s.fraction(1), 0.7)
  hit(s, 1, 100000)
  assert.equal(s.lowest(), -1)
})
test('白露生息到期满血回能只结算一次，战技三次治疗叠加到 30%，两次致命救治', () => {
  const { s, energy } = setup(member('1211', 6))
  s.technique(0)
  tick(s, 0)
  tick(s, 0)
  tick(s, 0)
  assert.deepEqual(energy, [[0, 8, 0]])
  s.hp[0] = 1
  near(s.cast(0, 'skill', 0), (0.1248 * 4000 + 347.1) * (1 + 0.85 + 0.85 ** 2))
  near(s.star(0).bonus, 30)
  tick(s, 0)
  tick(s, 0)
  near(s.star(0).bonus, 0)
  const pair = setup(member('1211', 6), ally).s
  for (let k = 0; k < 2; k++) {
    hit(pair, 1, 1e5)
    near(pair.hp[1], 0.192 * 4000 + 534)
  }
  hit(pair, 1, 1e5)
  assert.equal(pair.alive(1), false)
})
test('白露终结技先治疗后获得两回合 15% 治疗加成', () => {
  const { s } = setup(member('1211', 5), ally)
  s.hp[0] = s.hp[1] = 1000
  near(s.cast(0, 'ult', 1), 2 * (0.144 * 4000 + 400.5))
  near(s.restore(1, 100, 0), 115)
  tick(s, 0)
  tick(s, 0)
  near(s.restore(1, 100, 0), 100)
})

test('强化藿藿开场加速，免死两次会缩短禳命，战技与天赋按强化档位计算', () => {
  const { s, roster } = setup(member('1217', 6), ally)
  near(s.star(1).speed, 0.12 * roster[1].c.spd)
  s.hp[1] = 5000
  s.hp[0] = 4000
  near(s.cast(0, 'skill', 1), (0.256 * 4000 + 712) * (1 + 0.2 + 0.4))
  near(s.star(1).bonus, 50)
  for (let i = 0; i < 2; i++) {
    hit(s, 1, 1e5)
    near(s.fraction(1), 0.5)
  }
  hit(s, 1, 1e5)
  assert.equal(s.alive(1), false)
})

test('火主初始强化、护盾加成、防御叠层与附伤都使用实际等级', () => {
  const { s, roster } = setup(member('8003', 6), ally)
  assert.equal(s.fireEnhanced(0), true)
  s.after(0, 'basic', true)
  assert.equal(s.fireEnhanced(0), false)
  const def = 1000 + roster[0].baseDef * 0.1
  near(s.defense(0), def)
  near(s.shield[1], def * (0.064 + 0.02) + 89 + 27)
  const hit = battle(member('8003', 6, { spd: 100 })).events[0]
  assert.equal(hit.action, '强化普攻')
  near(hit.damage, (1000 * 1.4625 + 1000 * 0.5) * 0.45)
})

test('阿兰、克拉拉、素裳的减伤与免死按各自时点结束，刃只在跨越半血时加生命', () => {
  const arlan = setup(member('1008', 4)).s
  arlan.strike(0, 1e5, 80)
  near(arlan.hp[0], 1000)
  arlan.strike(1, 1e5, 80)
  near(arlan.hp[0], 0)
  const clara = setup(member('1107', 4)).s
  near(clara.strike(0, 1000, 80).damage, 450)
  near(clara.strike(1, 1000, 80).damage, 315)
  tick(clara, 0)
  near(clara.strike(2, 1000, 80).damage, 450)
  const ss = setup(member('1206', 2)).s
  ss.swordStance(0)
  near(ss.strike(0, 1000, 80).damage, 400)
  tick(ss, 0)
  near(ss.strike(1, 1000, 80).damage, 500)
  const { s, roster } = setup(member('1205', 4))
  s.lose(0, 2000)
  s.lose(0, 10)
  near(s.max[0], 4000 + roster[0].baseHp * 0.2)
  s.restore(0, 1e5)
  s.lose(0, 3000)
  near(s.max[0], 4000 + roster[0].baseHp * 0.4)
})
test('三月七对三个独立目标成功冻结三次，基础回能只结算一次', () => {
  const enemies = Array.from({ length: 3 }, () => ({
    hp: 1000000,
    spd: 1,
    toughness: 100,
    weaknesses: [],
    rawDamage: 0,
  }))
  const cfg = configSchema.parse({
    ...defaultConfig(),
    team: [member('1001', 6, { start: 100, ehr: 100 }), member('1003'), member('1002'), member('1109')],
    enemyLevel: 80,
    cycles: 1,
    strategy: 'auto',
    encounter: { ...defaultEncounter(), enemies },
  })
  const t = cfg.team.map(resolve)
  const v = run(cfg, t, candidates(t, false)[0], 0, true)
  const ult = v.events[0]
  near(ult.energy, 5 + 3 * 6)
  near(ult.damage, 3 * 1620 * 0.45)
})

test('三月七星魂提高反击上限，同时叠加防御力倍率', () => {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    team: [member('1001', 5), member('1104', 0, { start: 100 }), member('1002'), member('1109')],
    enemyLevel: 80,
    enemySpd: 250,
    cycles: 1,
    strategy: 'auto',
    encounter: { ...defaultEncounter(), weaknesses: [], rawDamage: 50, hitEnergy: 0 },
  })
  const t = cfg.team.map(resolve)
  const v = run(cfg, t, candidates(t, false)[0], 0, true)
  const follow = v.events.filter((x) => x.action === '追加攻击')
  assert.equal(follow.length, 3)
  for (const action of follow) near(action.damage, (1000 * 1.1 + 1000 * 0.3) * 0.45)
})

test('藿藿满星魂实战提速、终结技充能和治疗增伤只按本人有效持续窗口计算', () => {
  // 只给两点以隔离普攻倍率。三点及以上的自动战技另测。
  const v = battle(member('1217', 6, { start: 100, spd: 100 }), 0, 1, {}, 19, 2)
  const [ult, basic] = v.events
  near(ult.energyTeam[1], 120 * 0.21)
  near(basic.speed, 100 + 98 * 0.12)
  near(basic.damage, 4000 * 0.55 * 1.5 * 0.45)
})

test('克拉拉 5 魂终结技减伤提高到 27%，4 魂受击后减伤独立乘算', () => {
  for (const [rank, reduction] of [
    [4, 0.25],
    [5, 0.27],
    [6, 0.27],
  ]) {
    const { s } = setup(member('1107', rank))
    s.cast(0, 'ult', 0)
    near(s.strike(0, 2000, 80).damage, 1000 * 0.9 * (1 - reduction))
    near(s.strike(1, 2000, 80).damage, 1000 * 0.9 * (1 - reduction) * 0.7)
    tick(s, 0)
    tick(s, 0)
    near(s.strike(2, 2000, 80).damage, 900)
  }
})

test('三月七二魂满血选最左，同血量不同上限时比较生命比例，转波不再发放', () => {
  const { s } = setup(ally, member('1003'), member('1001', 2))
  assert.deepEqual(s.shield, [560, 0, 0])
  s.newWave()
  tick(s, 0)
  tick(s, 0)
  tick(s, 0)
  s.newWave()
  assert.deepEqual(s.shield, [0, 0, 0])
  const low = new Survival([member('1001', 2), ally, member('1109')].map(resolve), 15, 0)
  low.hp[0] = 2500
  low.hp[1] = 3000
  low.hp[2] = 2400
  low.open()
  assert.deepEqual(low.shield, [0, 560, 0])
})

test('白露一魂判定生息耗尽和到期两种边界，只回固定八点，未满血不回', () => {
  const { s, energy } = setup(member('1211', 1), member('1204', 0, { err: 150 }), ally)
  s.technique(0)
  for (let n = 0; n < 3; n++)
    s.strikeBatch(n, { kind: 'single', target: 1, raw: 200, hits: [1, 1] }, 80)
  assert.deepEqual(energy, [[1, 8, 0]])
  s.hp[2]--
  for (const t of [0, 1, 2]) for (let n = 0; n < 3; n++) tick(s, t)
  assert.deepEqual(energy, [
    [1, 8, 0],
    [0, 8, 0],
  ])
})

test('白露四魂按战技每次名义治疗叠层，满血溢出不虚增有效治疗，终结技不增加层数', () => {
  const { s } = setup(member('1211', 4))
  const events: number[] = []
  s.hooks.onHeal = (_i, _j, n) => events.push(n)
  s.cast(0, 'ult', 0)
  near(s.star(0).bonus, 0)
  s.cast(0, 'skill', 0)
  near(s.star(0).bonus, 30)
  assert.deepEqual(events, [0, 0, 0, 0])
  near(s.healed, 0)
  s.newWave()
  tick(s, 0)
  near(s.star(0).bonus, 30)
  tick(s, 0)
  near(s.star(0).bonus, 0)
})

test('藿藿四魂按治疗前损血比例线性加成，六魂主动与禳命治疗的增伤分别按目标计时', () => {
  for (const missing of [0.25, 0.6, 0.9]) {
    const { s } = setup(member('1217', 4), ally)
    s.hp[1] = 10000 * (1 - missing)
    near(s.cast(0, 'skill', 1), (4000 * 0.24 + 640) * (1 + 0.2 + 0.8 * missing))
  }
  const { s } = setup(member('1217', 6), ally, member('1003'), member('1109'))
  // 满血时本模型按名义治疗授予增伤。这里固定计算口径，不把满血触发视作实测。
  near(s.cast(0, 'skill', 0), 0)
  near(s.star(0).bonus, 50)
  near(s.star(1).bonus, 50)
  near(s.star(2).bonus, 0)
  s.start(3)
  near(s.star(3).bonus, 50)
  s.end(3)
  for (let n = 0; n < 4; n++) tick(s, 0)
  tick(s, 3)
  near(s.star(3).bonus, 50)
  tick(s, 3)
  near(s.star(3).bonus, 0)
})

test('罗刹六魂在大招伤害前给所有存活敌人降抗，首发大招和队友后续攻击均受益', () => {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    enemyLevel: 80,
    cycles: 1,
    strategy: 'auto',
    team: [
      member('1203', 6, { start: 100 }),
      member('1002', 0, { spd: 100 }),
      member('1105'),
      member('1211'),
    ],
    encounter: {
      ...defaultEncounter(),
      enemies: Array.from({ length: 3 }, () => ({
        hp: 1e5,
        spd: 1,
        toughness: 50,
        weaknesses: [],
        rawDamage: 0,
      })),
    },
  })
  const roster = cfg.team.map(resolve)
  const [ult, next] = run(cfg, roster, candidates(roster, false)[0], 0, true).events
  near(ult.damage, 3 * 1000 * 2.16 * 0.45 * 1.2)
  near(next.damage, 1000 * 2.6 * 0.45 * 1.2)
})

test('娜塔莎六魂附伤随实际生命上限改变，独立暴击不改变本体段数和回能', () => {
  const outcomes = new Set<string>()
  for (let seed = 1; seed <= 32; seed++) {
    const event = battle(member('1105', 6, { spd: 100, crit: 50, cd: 100, hp: 5000 }), 0, 1, {}, seed)
      .events[0]
    const add = event.additions!.find((v) => v.name === '医者仁心')!
    assert.equal(event.hits, 1)
    near(event.energy, 20)
    const base = event.damage - add.damage
    assert.ok(Math.abs(base - 495) < 1e-6 || Math.abs(base - 990) < 1e-6)
    assert.ok(Math.abs(add.damage - 900) < 1e-6 || Math.abs(add.damage - 1800) < 1e-6)
    outcomes.add(String(Number(base > 500)) + Number(add.damage > 1000))
  }
  assert.equal(outcomes.size, 4)
})

test('存护主角一魂按普通和强化普攻分别取防御，六魂只叠三次，不因续盾或换波增加层数', () => {
  const v = battle(member('8003', 1, { spd: 100, start: 100 }))
  near(v.events.find((e) => e.action === '强化普攻')!.additions![0].damage, 1000 * 0.5 * 0.45)
  const { s, roster } = setup(member('8003', 6), member('1002'))
  const cap = 1000 + roster[0].baseDef * 0.3
  for (let n = 0; n < 5; n++) {
    s.cast(0, 'ult', 0)
    s.after(0, 'ult', true)
    const expected = 1000 + roster[0].baseDef * 0.1 * Math.min(3, n + 1)
    near(s.defense(0), expected)
    near(s.shield[1], expected * 0.084 + 116)
  }
  s.newWave()
  s.after(0, 'skill', false)
  near(s.defense(0), cap)
  near(s.shield[1], cap * 0.084 + 116)
})

test('火主未强化的普通攻击只获得防御力四分之一的额外伤害', () => {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    enemyLevel: 80,
    cycles: 1,
    strategy: 'auto',
    sp: 0,
    team: [member('8003', 1, { spd: 100 }), member('1105'), member('1110'), member('1211')],
    enemySpd: 1,
    encounter: { ...defaultEncounter(), hp: 1e6, weaknesses: [], rawDamage: 0 },
  })
  const roster = cfg.team.map(resolve)
  const [basic] = run(cfg, roster, candidates(roster, false)[0], 0, true).events
  assert.equal(basic.action, '普攻')
  near(basic.additions![0].damage, 1000 * 0.25 * 0.45)
  near(basic.energy, 20)
})

test('罗刹六魂降抗在施放阶段只登记一次，结算后不向新补位目标追溯施加', () => {
  const { s } = setup(member('1203', 6))
  let active = [0, 1]
  s.hooks.enemies = () => active
  s.before(0, 'ult')
  near(s.starResistance, 20)
  active = [1, 2]
  s.clearEnemy()
  s.cast(0, 'ult', 0)
  s.enemyIndex = 2
  near(s.starResistance, 0)
  s.enemyIndex = 1
  near(s.starResistance, 20)
  s.beginEnemy()
  s.endEnemy()
  near(s.starResistance, 20)
  s.beginEnemy()
  s.endEnemy()
  near(s.starResistance, 0)
})
