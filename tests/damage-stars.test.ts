import test from 'node:test'
import assert from 'node:assert/strict'
import { DamageStars, damageStarNotes, damageHitStar } from '../src/engine/damageStars'
import { Destruction } from '../src/engine/destruction'
import { Enhanced } from '../src/engine/enhanced'
import { EncounterState } from '../src/engine/encounter'
import { Specialists } from '../src/engine/specialists'
import { Cleanse } from '../src/engine/cleanse'
import { resolveHits } from '../src/engine/hits'
import {
  configSchema,
  defaultConfig,
  template,
  resolve,
  type Member,
  type Config,
  type Encounter,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function near(actual: number, want: number) {
  assert.ok(Math.abs(actual - want) < 1e-6, `实算 ${actual}，预期 ${want}`)
}
function unit(id: string, spd = 1, eidolon = 0, extra: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    eidolon,
    atk: 1000,
    hp: 10000,
    crit: 0,
    cd: 0,
    bonus: 0,
    start: 0,
    def: 1000,
    err: 100,
    cone: '',
    ...extra,
  }
}
function scene(
  id: string,
  e: number,
  m: Partial<Member> = {},
  s: Partial<Config> = {},
  g: Partial<Encounter> = {},
): Config {
  return configSchema.parse({
    ...defaultConfig(),
    strategy: 'auto',
    samples: 1,
    enemySpd: 1,
    enemyLevel: 80,
    cycles: 3,
    sp: 5,
    team: [unit(id, 125, e, m), unit('1105'), unit('1211'), unit('1110')],
    encounter: { hp: 1e6, toughness: 400, weaknesses: [], rawDamage: 0, hitEnergy: 0, ...g },
    ...s,
  })
}
function trial(cfg: Config, sample = 0, trace = true) {
  const team = cfg.team.map(resolve)
  return run(cfg, team, candidates(team, false)[0], sample, trace)
}

test('20 个输出形态每个星魂档均能运行，样本互不污染，事件、角色及分类伤害守恒', () => {
  const ids = Object.keys(damageStarNotes)
  assert.equal(ids.length, 20)
  const ref = scene('1002', 0)
  const first = trial(ref)
  for (const id of ids) {
    assert.equal(damageStarNotes[id].length, 6)
    for (const note of damageStarNotes[id]) assert.match(note, /^(已接入|部分|待核)/)
    for (let e = 0; e <= 6; e++) {
      const cfg = scene(id, e, { start: 100 }, { cycles: 2 })
      const r = trial(cfg)
      const quiet = trial(cfg, 0, false)
      assert.ok(Number.isFinite(r.total) && r.total > 0, id + ' E' + e)
      assert.ok(r.events.every((x) => x.sp >= 0 && x.sp <= 5 && x.damage >= 0))
      near(quiet.total, r.total)
      near(
        r.events.reduce((sum, x) => sum + x.damage, 0),
        r.total,
      )
      near(
        r.units.reduce((sum, x) => sum + x.damage, 0),
        r.total,
      )
      const c = r.combat!
      near(c.direct + c.follow + c.breakDamage + c.dot, r.total)
    }
  }
  assert.deepEqual(trial(ref), first)
})

test('丹恒、希儿与姬子的百分比条件按每段判定，包括临界值', () => {
  assert.equal(damageHitStar('1002', 1, 0.5, false, 0).crit, 12)
  assert.equal(damageHitStar('1002', 1, 0.499, false, 0).crit, 0)
  assert.equal(damageHitStar('1003', 2, 0.5, false, 0).bonus, 15)
  assert.equal(damageHitStar('1003', 2, 0.501, false, 1).bonus, 0)
  assert.equal(damageHitStar('1102', 1, 0.8, false, 0).ignore, 20)
  assert.equal(damageHitStar('1102', 1, 0.801, false, 1).crit, 0)
})

test('丹恒终结技击杀补位后立即得到常规行动，战技减速受六魂影响', () => {
  const kill = trial(scene('1002', 4, { start: 100 }, { cycles: 1 }, { hp: 1000, targets: 2 }))
  assert.equal(kill.events[0].action, '终结技')
  near(kill.events[1].av, 0)
  const r = trial(scene('1002', 6, { crit: 100 }, { cycles: 1, enemySpd: 100 }))
  near(r.events.find((e) => e.action === '敌方攻击')!.av, 80 + 2000 / 80)
})

test('希儿六魂乱蝶按终结技直伤结算真实伤害，二魂第二次战技叠速', () => {
  const r = trial(scene('1102', 6, { start: 100 }))
  const direct = r.events[0]
  const echo = r.events.find((e) => e.reason.includes('乱蝶'))!
  near(echo.damage, direct.damage * 0.3)
  const skill = r.events.filter((e) => e.action === '战技')
  near(skill[1].av, 80 + 10000 / (125 + 115 * 0.25))
  near(skill[2].av - skill[1].av, 10000 / (125 + 115 * 0.5))
})

test('刃六魂第四次损血触发追击，强化普攻计入累计损血，镜流转魄拥有五层并消耗一次增伤', () => {
  const team = [unit('1205', 100, 6), unit('1212', 100, 6), unit('1105'), unit('1211')].map(resolve)
  const d = new Destruction(team)
  const prep = d.prepare(0, false, 1)
  const sword = d.before(0, 'basic', prep.sp)!
  near(sword.flat, 4000 * 1.5)
  near(sword.hpMult, 143)
  near(sword.bonus, 45.6)
  near(sword.crit, 15)
  d.lost(0, 100)
  d.lost(0, 100)
  assert.equal(d.next()?.slot, 0)
  near(d.before(0, 'follow', 0)!.hpMult, 143 + 50)
  d.before(1, 'ult', 1)
  d.after(1, 'ult', 0, false, false)
  d.before(1, 'skill', 1)
  assert.equal(d.after(1, 'skill', 0, false, false), 100)
  assert.match(d.describe(1), /朔望 5\/5/)
  const ice = d.before(1, 'skill', 0)!
  assert.deepEqual([ice.crit, ice.pen, ice.bonus, ice.extraHp], [52, 30, 80, 80])
  near(ice.cd, 36 + 3 * (48.4 + 20))
  assert.equal(d.before(1, 'skill', 0)!.bonus, 0)
})

test('物理开拓者击杀后叠层，阿兰按耗血后的生命判定战技与终结技增伤', () => {
  const d = new Destruction([unit('8001', 125, 6), unit('1008', 125, 6)].map(resolve))
  d.after(0, 'ult', 0, false, true)
  const hero = d.before(0, 'basic', 1, 0, 60)!
  near(hero.atkPct, 22)
  assert.equal(hero.crit, 25)
  for (let i = 0; i < 3; i++) d.before(1, 'skill', 0)
  near(d.before(1, 'skill', 0)!.bonus, 79.2 * 0.6 + 10)
  near(d.before(1, 'ult', 0)!.bonus, 79.2 * 0.6 + 20)
})

test('饮月六魂的其他队友终结技只影响下一次三阶强化，亢心上限十层、叱咤保留至下一回合末', () => {
  const party = [unit('1213', 125, 6)].map(resolve)
  const x = new Enhanced(1, 0, party)
  for (const id of ['1105', '1101', '1213', '1211', '1105']) x.allyUltimate(id)
  x.attack('1213', 'ult', 0)
  x.prepare('1213', 0)
  const action = x.attack('1213', 'basic', 0)!
  assert.equal(action.sp, 0)
  assert.equal(action.pen, 60)
  near(
    action.hits.reduce((s, h) => s + h.mult, 0),
    550,
  )
  near(action.hits[0].bonus, 66)
  near(action.hits[2].bonus, 110)
  near(action.hits.at(-1)!.cd, 4 * 13.2)
  x.leave('1213')
  near(x.inherited('1213').cd, 4 * 13.2)
  x.prepare('1213', 3)
  assert.equal(x.attack('1213', 'basic', 3)!.pen ?? 0, 0)
  x.leave('1213')
  x.attack('1213', 'basic', 0)
  x.leave('1213')
  near(x.inherited('1213').cd, 0)
})

test('青雀终结技增伤、摸牌回能、暗杠回点以及不求人只复制一次普攻', () => {
  const team = [unit('1201', 125, 6)].map(resolve)
  const x = new Enhanced(0, 0, team)
  x.enter('1201', true)
  assert.equal(x.drawEnergy(), 1)
  assert.equal(x.drawEnergy(), 0)
  const ult = x.attack('1201', 'ult', 2)!
  assert.equal(ult.hits[0].bonus, 10)
  const enhanced = x.attack('1201', 'basic', 2)!
  assert.equal(enhanced.sp, 3)
  near(enhanced.hits[0].mult, 264)
  let proc = 0
  for (let k = 0; k < 512; k++) {
    const q = new Enhanced(999, k, team)
    q.enter('1201', true)
    q.prepare('1201', 1, 0, 1)
    const attack = q.attack('1201', 'basic', 1)!
    const copy = q.next()
    if (copy) {
      proc++
      assert.deepEqual(copy.copy.hits, attack.hits)
      assert.equal(copy.energy, 0)
    }
    assert.equal(q.next(), undefined)
  }
  assert.ok(proc > 75 && proc < 175)
})

test('景元神君逐段易伤最高三层，四魂按五段回十能量，二魂提高后续战技', () => {
  const r = trial(scene('1204', 6, { spd: 100 }))
  const lord = r.events.find((e) => e.action === '追加攻击')!
  assert.equal(lord.hits, 5)
  near(lord.energy, 15 + 30 + 10)
  lord.segments!.forEach((s, k) => near(s.damage, 726 * 0.45 * (1 + 0.12 * Math.min(3, k))))
  const skills = r.events.filter((e) => e.action === '战技')
  near(skills[0].damage, 1100 * 0.45)
  near(skills[1].damage, 1100 * 0.45 * 1.2)
})

test('托帕六魂强化三次，独立账账回能并使托帕提前，普攻不重复消耗次数', () => {
  const r = trial(scene('1112', 6, { start: 100 }))
  const hits = r.events.filter((e) => e.hits > 0)
  assert.deepEqual(
    hits.slice(0, 4).map((e) => e.hits),
    [8, 8, 8, 7],
  )
  near(hits[0].damage, 3300 * 0.45 * 1.55 * 1.1)
  near(hits[1].energy - hits[0].energy, 15)
  near(hits[2].av, 80 + 8000 / 125)
})

test('真理医生六魂终结技标记可触发三次追击，四魂使每次共回能 20', () => {
  const cfg = scene('1305', 6, { start: 100, spd: 1 }, { cycles: 1 })
  cfg.team[1].spd = 125
  cfg.team[2].spd = 110
  cfg.team[3].spd = 100
  const hits = trial(cfg).events.filter((e) => e.action === '追加攻击')
  assert.equal(hits.length, 3)
  assert.deepEqual(
    hits.map((e) => e.energy),
    [25, 45, 65],
  )
  for (const hit of hits) near(hit.segments![0].mult, 297)
})

test('姬子六魂终结技附加两次四成倍率，黑塔大招加攻仅持续第一次常规攻击', () => {
  const h = trial(scene('1003', 6, { start: 100 })).events[0]
  near(h.damage, 2484 * 0.45 * 1.8)
  assert.equal(h.additions?.length, 2)
  const t = trial(scene('1013', 6, { start: 100 })).events.filter((e) => e.action === '战技')
  assert.ok(t[0].damage > t[1].damage)
  near(t[1].damage, t[2].damage)
})

test('银枝六魂终结技无视 30% 防御，素裳开场加速且对已击破目标回点，彦卿高生命穿透', () => {
  const a = trial(scene('1302', 6, { start: 100 })).events[0]
  near(a.damage, (9180 * 0.9) / 1.7)
  const s = trial(scene('1206', 6, {}, { sp: 3 }, { toughness: 20, weaknesses: ['物理'] })).events
  near(s[0].av, 10000 / (125 + 107 * 0.21))
  assert.equal(s[0].sp, 2)
  assert.equal(s[1].sp, 2)
  const y = trial(scene('1209', 6)).events[0]
  near(y.damage, 2420 * 0.45 * 1.12)
  near(y.energy, 33)
})

test('希露瓦四魂补触电并回能，虎克开大后首个强化战技获得一魂增伤', () => {
  const e = trial(scene('1103', 6, { start: 100 })).events[0]
  assert.equal(e.energy, 9)
  assert.ok(e.additions?.some((x) => x.name === '触电附伤'))
  const hook = trial(scene('1109', 6, { start: 100 })).events[1]
  assert.equal(hook.action, '强化战技')
  near(hook.segments![0].bonus, 20)
  near(hook.segments![0].mult, 308)
})

test('雪衣六魂六层、追击独立加成、二魂对非量子弱点削韧、四魂击破特攻到期', () => {
  const q = new Destruction([unit('1214', 125, 6), unit('1002')].map(resolve))
  q.before(0, 'ult', 0, 40, 100)
  assert.equal(q.breakBonus(0), 40)
  q.after(0, 'ult', 40, false, false)
  q.after(1, 'skill', 20, false, false)
  q.after(1, 'skill', 20, false, false)
  assert.equal(q.next()?.slot, 0)
  const follow = q.before(0, 'follow', 0, 20, 100, 0, 40)!
  assert.equal(follow.bonus, 80)
  near(follow.mult, 297)
  for (let n = 0; n < 2; n++) {
    q.enter(0)
    q.end(0)
  }
  assert.equal(q.breakBonus(0), 0)
  const cfg = scene(
    '1214',
    6,
    { start: 100 },
    { cycles: 1 },
    { toughness: 90, weaknesses: ['物理', '雷'] },
  )
  cfg.team[1].spd = 150
  cfg.team[2].spd = 140
  const hit = trial(cfg).events.find((e) => e.action === '追加攻击')!
  assert.equal(hit.frame!.toughness, 15)
})

test('克拉拉六魂前三次反击为强化反击，普通反击标记在使用战技后保留', () => {
  const cfg = scene('1107', 6, { start: 100, spd: 1 }, { enemySpd: 250, cycles: 1 }, { rawDamage: 100 })
  const counters = trial(cfg).events.filter((e) => e.action === '追加攻击')
  assert.equal(counters.length, 3)
  for (const c of counters) near(c.segments![0].mult, 176 + 172.8)
  const c = scene('1107', 1, { spd: 125 }, { enemySpd: 100, cycles: 3 }, { rawDamage: 500 })
  let checked = false
  for (let k = 0; k < 50 && !checked; k++) {
    const r = trial(c, k)
    const strikes = r.events.filter((x) => x.action === '敌方攻击')
    if (strikes[0].target !== '克拉拉' || strikes[1].target === '克拉拉') continue
    const skills = r.events.filter((x) => x.action === '战技')
    near(skills[1].damage, 2400 * 0.45)
    near(skills[2].damage, 2400 * 0.45)
    checked = true
  }
  assert.ok(checked)
})

test('托帕一魂第一段追击即享受本次新层数，同一招多段不能直接叠满两层', () => {
  const r = trial(scene('1112', 1, { crit: 100 }, { cycles: 1 }))
  const attacks = r.events.filter((e) => e.hits > 0)
  assert.deepEqual(
    attacks.map((e) => e.action),
    ['战技', '追加攻击'],
  )
  near(attacks[0].damage, 1500 * 1.5 * 1.25 * 0.45)
  near(attacks[1].damage, 1500 * 1.5 * 1.5 * 0.45)
  assert.ok(attacks[0].segments!.every((s) => s.critBonus === 25))
  assert.ok(attacks[1].segments!.every((s) => s.critBonus === 50))
})

test('多目标神君只按五段主命中回能，六魂按各自累计主命中数结算易伤', () => {
  const cfg = scene(
    '1204',
    6,
    { spd: 100 },
    { cycles: 2 },
    {
      enemies: Array.from({ length: 3 }, () => ({
        hp: 1e6,
        toughness: 400,
        spd: 1,
        weaknesses: [],
        rawDamage: 0,
      })),
    },
  )
  for (let sample = 0; sample < 16; sample++) {
    const r = trial(cfg, sample)
    const lord = r.events.find((x) => x.action === '追加攻击')!
    near(lord.energy, 55)
    const prior = [0, 0, 0]
    let neighbors = 0
    for (const segment of lord.segments!) {
      const target = segment.target! - 1
      const direct = segment.raw > 500
      near(segment.raw, direct ? 726 : 363)
      near(segment.damage, segment.raw * 0.45 * (1 + 0.12 * Math.min(3, prior[target])))
      if (direct) prior[target]++
      else neighbors++
    }
    assert.equal(
      prior.reduce((p, n) => p + n, 0),
      5,
    )
    assert.ok(neighbors >= 5 && neighbors <= 10)
    near(
      lord.damage,
      lord.segments!.reduce((p, s) => p + s.damage, 0),
    )
  }
})

test('队友击杀乱蝶目标只触发一次共同击杀效果，希儿在同一时刻得到一次再现', () => {
  const cfg = scene('1102', 6, { start: 100, spd: 1 }, { cycles: 1 }, { hp: 20000, targets: 2 })
  cfg.team[1] = unit('1002', 125, 0, { atk: 20000 })
  cfg.team[2] = unit('1106', 1, 1)
  const r = trial(cfg)
  const kill = r.events.find((x) => x.slot === 1)!
  near(kill.damage + r.events[0].damage, 20000)
  near(kill.energyTeam[2], 5)
  const extra = r.events.filter((x) => x.slot === 0 && x.reason.includes('再现'))
  assert.equal(extra.length, 1)
  near(extra[0].av, kill.av)
  near(extra[0].energyTeam[2], 5)
})

test('希露瓦五目标回能按所有触电敌人数计算，未被普攻或战技直接命中的仍有附伤', () => {
  for (const sp of [0, 5]) {
    const cfg = scene(
      '1103',
      6,
      { spd: 100, start: 100, ehr: 100 },
      { cycles: 1, sp },
      {
        enemies: Array.from({ length: 5 }, () => ({
          hp: 1e6,
          toughness: 400,
          spd: 1,
          weaknesses: [],
          rawDamage: 0,
        })),
      },
    )
    const [ult, action] = trial(cfg).events
    near(ult.energy, 5 + 4 * 5)
    assert.equal(action.action, sp ? '战技' : '普攻')
    assert.equal(action.hits, sp ? 3 : 2)
    near(action.energy, ult.energy + (sp ? 30 : 20) + 4 * 5)
    for (const x of [ult, action]) {
      const shock = x.additions!.filter((y) => y.name.startsWith('触电附伤'))
      assert.equal(shock.length, 5)
      for (const hit of shock) near(hit.damage, 792 * 0.45 * 1.3)
      near(
        x.damage,
        shock.reduce((n, y) => n + y.damage, 0) + x.segments!.reduce((n, y) => n + y.damage, 0),
      )
    }
  }
})

test('彦卿六魂队友击杀使智剑连心和终结技同时延长，受伤后只保留终结技暴击率', () => {
  for (const e of [5, 6]) {
    const cfg = scene('1209', e)
    const fight = new EncounterState(cfg, cfg.team.map(resolve), 0)
    const zero = () => 0
    const skill = new Specialists(fight, {
      note: zero,
      energy: zero,
      sp: zero,
      advance: zero,
      delay: zero,
      chance: () => false,
      speed: zero,
      effectHit: zero,
      impact: zero,
      slow: () => false,
      attacking: zero,
    })
    skill.after(0, 'skill', 0, 1, 0, false, false, false)
    skill.before(0, 'ult', 1, true)
    const before = skill.offense(0, 'basic', 0)
    assert.ok(before.crit > 60)
    skill.killed(1, 'basic', false)
    skill.enter(0)
    skill.exit(0)
    assert.equal(skill.soulActive(0), e === 6)
    near(skill.offense(0, 'basic', 0).crit, e === 6 ? before.crit : 0)
    skill.lost(0, 'hit')
    assert.equal(skill.soulActive(0), false)
    near(skill.offense(0, 'basic', 0).crit, e === 6 ? 60 : 0)
    skill.enter(0)
    skill.exit(0)
    near(skill.offense(0, 'basic', 0).crit, 0)
  }
})

test('开拓者扩散终结技击杀三个目标只额外回能一次，邻位物理弱点可触发回复', () => {
  const cfg = scene(
    '8001',
    2,
    { spd: 100, start: 100 },
    { cycles: 1 },
    {
      enemies: Array.from({ length: 3 }, (_, j) => ({
        hp: 80,
        toughness: 400,
        spd: 1,
        weaknesses: j === 1 ? [] : ['物理'],
        rawDamage: 0,
      })),
      priority: 'center',
    },
  )
  const ult = trial(cfg).events[0]
  near(ult.damage, 240)
  near(ult.energy, 5 + 3 * 10 + 10)
  const team = cfg.team.map(resolve)
  const fight = new EncounterState(cfg, team, 0)
  const stars = new DamageStars(team, { fight, alive: () => true, charge: () => {}, advance: () => {} })
  fight.life.lose(0, 1000)
  fight.select(1)
  stars.before(0, 'ult')
  stars.after(0, 'ult', { follow: false, broken: false, hits: 1, actual: 80, atk: 1000 })
  near(fight.life.hp[0], 9000)
  for (const slot of [0, 2]) {
    fight.select(slot)
    stars.enemyHit(0, 'ult', 80, false)
    near(fight.life.hp[0], 9050)
  }
})

function enemies(n: number, hp = 1e6, weaknesses: Encounter['weaknesses'] = []) {
  return Array.from({ length: n }, () => ({ hp, spd: 1, toughness: 400, weaknesses, rawDamage: 0 }))
}
function encounter(cfg: Config, sample = 0) {
  return new EncounterState(cfg, cfg.team.map(resolve), sample)
}
function stars(fight: EncounterState) {
  return new DamageStars(fight.team, {
    fight,
    alive: (i) => fight.life.alive(i),
    advance: () => {},
    charge: () => {},
  })
}

test('阿兰二魂自净化与队友净化共用接口，一次仅移除一个负面且不能清除队友状态', () => {
  for (const e of [1, 2]) {
    const cfg = scene('1008', e)
    const c = new Cleanse(cfg.team.map(resolve), 123, 0, { enemyDef: 0, slow: 15, slowChance: 100 })
    let removed = 0
    c.externalClean = () => {
      removed++
      return true
    }
    assert.equal(c.struck(0, 1, 0), true)
    assert.equal(c.clean(0, 1), false)
    assert.equal(c.clean(0, 0), e === 2)
    assert.equal(removed, 0)
    assert.equal(c.slow(0), e === 2 ? 0 : 15)
    assert.equal(c.clean(0, 0), e === 2)
    assert.equal(removed, e === 2 ? 1 : 0)
  }
})

test('虎克四魂普攻、战技和终结技触发旧灼烧也扩散，每个邻位独立抵抗', () => {
  for (const action of ['basic', 'skill', 'ult'] as const) {
    const rows: NonNullable<Encounter['enemies']> = enemies(3)
    rows[2].effectRes = 100
    rows[1].effectRes = 100
    const f = encounter(scene('1109', 4, { ehr: 0 }, { enemyRes: 0 }, { enemies: rows }))
    f.select(1)
    f.openingEffect(1, '灼烧', 50, 1)
    f.after(0, action, 1, 1, false, false, 0)
    const burn = f.foes[0].dots.get('0灼烧')
    assert.equal(burn?.turns, 3)
    assert.equal(f.foes[2].dots.size, 0)
    assert.equal(f.foes[1].dots.size, 1)
    f.foes[1].dots.clear()
    f.foes[0].dots.clear()
    f.after(0, action, 2, 1, false, false, 0)
    assert.equal(f.foes[0].dots.size, 0)
  }
})

test('镜流一魂三目标终结技只给主目标一份生命倍率，暴伤增加 36 个百分点', () => {
  const c = scene(
    '1212',
    1,
    { start: 100, spd: 1, crit: 100 },
    { cycles: 1 },
    { enemies: enemies(3), priority: 'center' },
  )
  const h = trial(c).events[0]
  assert.equal(h.additions?.length, 1)
  near(h.additions![0].damage, 10000 * 0.8 * 1.36 * 0.45)
  near(h.damage, 10000 * (1.8 + 0.9 + 0.9 + 0.8) * 1.36 * 0.45)
  near(h.frame!.enemies![0].hp, 1e6 - 10000 * 0.9 * 1.36 * 0.45)
  near(h.frame!.enemies![1].hp, 1e6 - 10000 * 2.6 * 1.36 * 0.45)
  near(h.frame!.enemies![2].hp, h.frame!.enemies![0].hp)
})

test('雪衣二魂三段追击使非量子弱点敌人发生量子击破，暂按整招只回复一次', () => {
  for (const e of [1, 2]) {
    const c = scene('1214', e, {}, {}, { weaknesses: ['火'], toughness: 10 })
    const f = encounter(c)
    f.life.lose(0, 2000)
    const d = new Destruction(f.team, f.life)
    const h = resolveHits(
      {
        id: '1214',
        action: 'follow',
        slot: 0,
        element: '量子',
        seed: 1,
        sample: 0,
        ordinal: 0,
        trace: true,
        expectation: false,
        av: 0,
        teamLevel: 80,
        enemyLevel: 80,
        fixedBroken: false,
        shred: 0,
        resistance: 0,
        vulnerability: 0,
        raw: 3000,
        mult: 300,
        atk: 1000,
        bonus: 0,
        rate: 0,
        cd: 0,
        breakEffect: 0,
        efficiency: 0,
        weights: [1 / 3, 1 / 3, 1 / 3],
        canApplyStatus: true,
      },
      f,
    )
    assert.equal(h.count, 3)
    assert.equal(f.gauge.has('纠缠'), e === 2)
    near(h.segments![2].damage, e === 2 ? 500 : 450)
    d.after(0, 'follow', 10 - f.gauge.value, f.gauge.broken, false)
    near(f.life.hp[0], e === 2 ? 8500 : 8000)
  }
})

test('希儿二魂速度第二层刷新后按自身三回合到期，换波保留提速但不保留乱蝶', () => {
  const f = encounter(scene('1102', 6))
  const d = stars(f)
  const turn = () => {
    d.enter(0)
    d.leave(0)
  }
  near(d.seeleBonus(0), 0.25)
  turn()
  near(d.seeleBonus(0), 0.5)
  near(d.enemyHit(0, 'ult', 1000, false), 0)
  near(d.enemyHit(1, 'basic', 100, false), 300)
  d.newWave()
  near(d.enemyHit(1, 'basic', 100, false), 0)
  near(d.seeleBonus(0), 0.5)
  turn()
  turn()
  turn()
  near(d.seeleBonus(0), 0.25)
  d.enemyHit(0, 'ult', 500, false)
  d.removed(0)
  near(d.enemyHit(1, 'basic', 100, false), 0)
})

test('希儿六魂大招直接击杀只授予一次再现，能量、击杀行迹与佩拉回能仅一次', () => {
  const rows = enemies(3)
  rows[0].hp = 5000
  const c = scene('1102', 6, { start: 100, spd: 1 }, { cycles: 1 }, { enemies: rows })
  c.team[1] = unit('1106', 1, 1)
  const r = trial(c)
  const later = r.events.filter((x) => x.reason.includes('再现'))
  assert.equal(later.length, 1)
  near(r.events[0].energy, 5 + 10 + 15)
  near(r.events[0].energyTeam[1], 5)
  for (const action of later) {
    near(action.av, 0)
    near(action.energyTeam[1], 5)
    near(action.damage, 1000 * 3.96 * (1 + 0.88 + 0.5) * 0.45 * 1.25)
  }
})

test('乱蝶标记以敌方各自三回合计，队友收尾不额外叠加希儿个人击杀增伤', () => {
  const f = encounter(scene('1102', 6, {}, {}, { enemies: enemies(2) }))
  const d = stars(f)
  d.enemyHit(0, 'ult', 1000, false)
  for (let k = 0; k < 3; k++) {
    f.select(1)
    d.enemyEnter()
    d.enemyLeave()
    near(d.enemyHit(1, 'skill', 100, false), 0)
    f.select(0)
    near(d.enemyHit(1, 'skill', 100, false), 300)
    d.enemyEnter()
    d.enemyLeave()
  }
  near(d.enemyHit(1, 'skill', 100, false), 0)
  const cfg = scene('1102', 6, { start: 100, spd: 1 }, { cycles: 1 }, { hp: 20000, targets: 2 })
  cfg.team[1] = unit('1002', 125, 0, { atk: 20000 })
  const extra = trial(cfg).events.find((e) => e.reason.includes('再现'))!
  near(extra.segments![0].bonus, 88)
})

test('素裳六魂的进场层先于首次行动内取得的加速层到期', () => {
  const c = scene('1206', 6, { spd: 100 }, { cycles: 4 }, { toughness: 10, weaknesses: ['物理'] })
  const e = trial(c).events.filter((x) => x.action === '战技')
  const base = 100,
    layer = 107 * 0.21
  near(e[0].speed, base + layer)
  near(e[1].speed, base + 2 * layer)
  near(e[2].speed, base + layer)
  near(e[3].speed, base)
  near(e[1].av - e[0].av, 8500 / (base + 2 * layer))
})

test('托帕一魂同招只新增一层，移除负债证明后旧层清空，六魂剩余强化次数不随换靶重置', () => {
  const f = encounter(scene('1112', 6, {}, {}, { enemies: enemies(2) }))
  const d = stars(f)
  f.empowerNumby()
  for (const j of [0, 1, 0]) {
    d.moveDebt()
    f.debtIndex = j
    f.select(j)
    assert.ok(f.useNumby())
    near(d.stats(1, 'follow').cd, 25)
    d.enemyHit(1, 'follow', 500, true)
    near(d.stats(1, 'follow').cd, 50)
    f.select(1 - j)
    near(d.stats(1, 'follow').cd, 0)
  }
  assert.equal(f.useNumby(), false)
  d.newWave()
  f.select(0)
  near(d.stats(0, 'follow').cd, 25)
})

test('托帕强化战技两次 50% 提前相加，第三次强化后火穿结束，账账出手不会自拉', () => {
  const c = scene('1112', 6, { start: 100, spd: 250 }, { cycles: 1 }, { enemies: enemies(3) })
  const actions = trial(c).events.filter((x) => x.hits > 0)
  assert.deepEqual(
    actions.slice(0, 4).map((x) => x.hits),
    [8, 8, 8, 7],
  )
  near(actions[0].av, 40)
  near(actions[1].av, 40)
  near(actions[2].av, 72)
  near(actions[3].av, 72)
  for (const x of actions.slice(0, 3)) near(x.damage, 3300 * 1.55 * 0.45 * 1.1)
  near(actions[3].damage, 1650 * 1.55 * 0.45)
})

test('姬子六魂两次弹射只选择存活者且不追加削韧，主攻击和弹射同受终结技增伤', () => {
  const rows = enemies(3, 1e6, ['火'])
  rows[0].hp = rows[2].hp = 100
  const cfg = scene('1003', 6, { start: 100, spd: 1 }, { cycles: 1 }, { enemies: rows })
  const party = cfg.team.map(resolve)
  party[0].ultBonus = 20
  const h = run(cfg, party, candidates(party, false)[0], 0, true).events[0]
  near(h.damage, 200 + 2484 * 1.2 * 0.45 * 1.8)
  assert.equal(h.additions?.length, 2)
  for (const hit of h.additions!) {
    assert.ok(hit.name.includes('敌方 2'))
    near(hit.damage, 2484 * 1.2 * 0.45 * 0.4)
  }
  near(h.frame!.enemies![1].toughness, 380)
})

test('青雀二魂单次战技固定摸两张回两点，已暗杠不再摸牌', () => {
  const party = scene('1201', 2).team.map(resolve)
  for (let sample = 0; sample < 64; sample++) {
    const q = new Enhanced(231, sample, party)
    q.enter('1201', true)
    near(q.drawEnergy(), 1)
    const prep = q.prepare('1201', 5)
    near(q.drawEnergy(), 2 * prep.steps.length)
    q.attack('1201', 'ult', prep.sp)
    q.enter('1105', true)
    near(q.drawEnergy(), 0)
  }
})

test('青雀四魂追击只判定一次、保留扩散和削韧，不继承暗杠加攻，击杀主目标后不改打他人', () => {
  const c = scene(
    '1201',
    4,
    { spd: 125 },
    { cycles: 1 },
    { enemies: enemies(3, 1e6, ['量子']), priority: 'center' },
  )
  const team = c.team.map(resolve)
  let count = 0
  for (let sample = 0; sample < 80 && count < 4; sample++) {
    const r = trial(c, sample)
    if (r.events[0].action !== '强化普攻' || !r.events.some((e) => e.reason.includes('不求人'))) continue
    const [first, copy] = r.events
    assert.equal(r.events.length, 2)
    near(first.energy, copy.energy)
    near(first.sp, copy.sp)
    near(first.av, copy.av)
    near(copy.segments![0].raw, 2400)
    near(first.segments![0].raw, 2.4 * (team[0].atk + team[0].baseAtk * 0.792))
    near(first.segments![0].bonus, copy.segments![0].bonus)
    assert.equal(copy.hits, 3)
    assert.deepEqual(
      copy.frame!.enemies!.map((x) => x.toughness),
      [380, 360, 380],
    )
    const kill = structuredClone(c)
    kill.encounter!.enemies![1].hp = 1
    const afterKill = trial(kill, sample)
    assert.equal(afterKill.events[0].action, '强化普攻')
    assert.ok(!afterKill.events.some((x) => x.reason.includes('不求人')))
    const serial = scene('1201', 4, { spd: 125 }, { cycles: 1 }, { hp: 1000, targets: 2 })
    assert.ok(!trial(serial, sample).events.some((x) => x.reason.includes('不求人')))
    count++
  }
  assert.equal(count, 4)
})

test('希儿六魂终结技或乱蝶收尾时，清场只带一次再现到下一波，旧目标标记失效', () => {
  for (const waveRule of ['continuous', 'memory'] as const)
    for (const hp of [50, 15000]) {
      const cfg = scene(
        '1102',
        6,
        { start: 100, spd: 1 },
        { cycles: 1 },
        { waves: [enemies(1, hp), enemies(2)], waveRule },
      )
      const r = trial(cfg)
      const waveOne = r.events.filter((x) => x.frame?.wave === 1)
      const waveTwo = r.events.filter((x) => x.frame?.wave === 2)
      assert.equal(waveOne.filter((x) => x.reason.includes('乱蝶')).length, hp === 50 ? 0 : 1)
      near(waveOne.at(-1)!.energy, 30)
      near(
        waveOne.reduce((sum, e) => sum + e.damage, 0),
        hp,
      )
      assert.equal(waveTwo.length, 1)
      assert.ok(waveTwo[0].reason.includes('再现'))
      near(waveTwo[0].av, waveOne.at(-1)!.av)
      near(waveTwo[0].energy, 60)
      near(waveTwo[0].damage, 1000 * 3.96 * (1 + 0.88 + 0.5) * 0.45 * 1.25)
      near(r.total, trial(cfg, 0, false).total)
    }
})

test('希儿六魂再现击杀下一波不会连锁第三次，乱蝶不能带入新敌人', () => {
  const cfg = scene(
    '1102',
    6,
    { start: 100, spd: 1 },
    { cycles: 1 },
    { waves: [enemies(1, 50), enemies(1, 50), enemies(1)] },
  )
  const r = trial(cfg)
  assert.deepEqual(
    r.events.map((x) => x.frame?.wave),
    [1, 2],
  )
  near(r.total, 100)
  assert.equal(r.combat!.waves![2].kills, 0)
  assert.ok(!r.events.some((x) => x.reason.includes('乱蝶')))
})

test('物主六魂开场群杀跨波保留两层攻击，终结技击杀额外回能与入场回能均不重复', () => {
  for (const n of [1, 3]) {
    const cfg = scene(
      '8001',
      6,
      { start: 100, spd: 100 },
      { cycles: 1 },
      { waves: [enemies(n, 80), enemies(2)] },
    )
    const r = trial(cfg)
    const [ult, skill] = r.events
    near(ult.energy, 5 + 10 * n + 10)
    near(skill.energy, ult.energy + 30)
    near(skill.segments![0].raw, (1000 + resolve(cfg.team[0]).baseAtk * 0.22 * Math.min(n, 2)) * 1.375)
    near(r.combat!.waves![0].kills, n)
    near(r.total, trial(cfg, 0, false).total)
  }
})

test('物主零魂一次扩散击破三个目标即叠满两层，下次攻击取双层加成', () => {
  const rows = enemies(3, 1e6, ['物理'])
  for (const x of rows) x.toughness = 10
  const cfg = scene('8001', 0, { start: 100, spd: 100 }, { cycles: 1 }, { waves: [rows] })
  const [ult, skill] = trial(cfg).events
  assert.equal(ult.frame!.enemies!.filter((x) => x.broken).length, 3)
  near(skill.segments![0].raw, (1000 + resolve(cfg.team[0]).baseAtk * 0.4) * 1.25)
})

test('托帕六魂换波保留两次剩余强化次数，新波的首段暴伤只含一层被执行', () => {
  const c = scene(
    '1112',
    6,
    { start: 100, spd: 150, crit: 100 },
    { cycles: 2 },
    { waves: [enemies(1, 50), enemies(1)], waveRule: 'memory' },
  )
  const [first, second, third] = trial(c).events.filter((x) => x.frame?.wave === 2 && x.hits > 0)
  assert.deepEqual([first.hits, second.hits, third.hits], [8, 8, 7])
  near(first.segments![0].critBonus, 25 + 27.5)
  near(second.segments![0].critBonus, 50 + 27.5)
  near(third.segments![0].critBonus, 50)
})

test('青雀不求人不会跨波追击新敌人，转场不重置已经支付的战技点', () => {
  const c = scene('1201', 4, { spd: 125 }, { cycles: 1 }, { waves: [enemies(1, 60), enemies(2)] })
  const regular = scene('1201', 4, { spd: 125 }, { cycles: 1 })
  let triggered = 0
  for (let i = 0; i < 60 && triggered < 4; i++) {
    if (!trial(regular, i).events.some((x) => x.reason.includes('不求人'))) continue
    const r = trial(c, i),
      w = r.events.find((x) => x.frame?.wave === 2)!
    assert.ok(w.av > r.events[0].av)
    assert.ok(!w.reason.includes('不求人'))
    assert.equal(w.sp <= r.events[0].sp + 1, true)
    triggered++
  }
  assert.equal(triggered, 4)
})

test('镜流一魂独立暴击模型能出现主伤与额外冰伤不同的暴击组合', () => {
  const c = scene('1212', 1, { start: 100, spd: 1, crit: 50 }, { cycles: 1 })
  const result = new Set<string>()
  for (let sample = 0; sample < 96; sample++) {
    const ult = trial(c, sample).events[0]
    const main = ult.segments![0]
    const extra = ult.additions![0].damage
    const secondaryCrit = extra > 3600.01
    near(main.damage, 8100 * (main.crit ? 1.36 : 1))
    near(extra, 3600 * (secondaryCrit ? 1.36 : 1))
    near(ult.damage, main.damage + extra)
    result.add([main.crit, secondaryCrit].join('/'))
  }
  assert.equal(result.size, 4)
})

test('物主二魂可选逐目标回复，仅计算实际命中且有物理弱点的敌人，同一目标多段不重复', () => {
  for (const eidolon of [1, 2]) {
    for (const trailblazerPerTarget of [false, true]) {
      const rows = enemies(3, 1e6, ['物理'])
      rows[1].weaknesses = []
      const f = encounter(
        scene('8001', eidolon, {}, {}, { enemies: rows, rules: { trailblazerPerTarget } }),
      )
      const d = stars(f)
      f.life.lose(0, 2000)
      f.select(1)
      d.before(0, 'skill')
      d.after(0, 'skill', { hits: 1, follow: false, broken: false, actual: 1000, atk: 1000 })
      for (const j of [0, 0, 1, 2, 2]) {
        f.select(j)
        d.enemyHit(0, 'skill', 500, false)
      }
      const count = eidolon === 1 ? 0 : trailblazerPerTarget ? 2 : 1
      near(f.life.hp[0], 8000 + count * 50)
      d.before(0, 'basic')
      d.after(0, 'basic', { hits: 1, follow: false, broken: false, actual: 1000, atk: 1000 })
      near(f.life.hp[0], 8000 + count * 50 + (eidolon === 2 ? 50 : 0))
    }
  }
})

test('雪衣二魂可选按实际追击命中段数回复，目标提前死亡的未命中段不计，受治疗上限约束', () => {
  for (const xueyiPerHit of [false, true])
    for (const eidolon of [1, 2])
      for (const actual of [0, 1, 2, 3]) {
        const f = encounter(scene('1214', eidolon, {}, {}, { rules: { xueyiPerHit } }))
        const d = new Destruction(f.team, f.life)
        d.xueyiPerHit = xueyiPerHit
        f.life.lose(0, 2000)
        d.after(0, 'follow', actual * 5, false, true, actual)
        const count = eidolon === 1 ? 0 : xueyiPerHit ? actual : Math.min(1, actual)
        near(f.life.hp[0], 8000 + 500 * count)
        d.after(0, 'follow', actual * 5, false, false, actual)
        near(f.life.hp[0], Math.min(10000, 8000 + 1000 * count))
      }
})

test('实战对照开关只改变对应回复，物主按敌人数和雪衣按命中段数分别从一次变三次', () => {
  for (const id of ['1214', '8001']) {
    const xue = id === '1214'
    const rows = enemies(3, 1e6, ['物理']).map((x) => ({
      ...x,
      toughness: 900,
      spd: 200,
      rawDamage: 1000,
    }))
    const cfg = scene(
      id,
      xue ? 6 : 2,
      { start: xue ? 100 : 0, spd: 125, heal: 0 },
      { cycles: 1, enemySpd: 280 },
      {
        toughness: 900,
        weaknesses: xue ? ['量子'] : ['物理'],
        rawDamage: 4000,
        ...(xue ? {} : { enemies: rows, priority: 'center' as const }),
      },
    )
    const alternate = structuredClone(cfg)
    alternate.encounter!.rules = xue ? { xueyiPerHit: true } : { trailblazerPerTarget: true }
    const action = xue ? '追加攻击' : '战技'
    const value = xue ? 500 : 50
    let checked = 0
    for (let sample = 0; sample < 64 && checked < 3; sample++) {
      const before = trial(cfg, sample).events.find((e) => e.slot === 0 && e.action === action)
      if (!before || before.frame!.hp[0] > 10000 - value * 2 || before.frame!.healing !== value) continue
      const after = trial(alternate, sample).events.find((e) => e.slot === 0 && e.action === action)!
      near(before.hits, 3)
      near(after.frame!.healing, value * 3)
      near(after.frame!.hp[0] - before.frame!.hp[0], value * 2)
      near(after.damage, before.damage)
      near(after.av, before.av)
      near(after.energy, before.energy)
      checked++
    }
    assert.equal(checked, 3)
  }
})

test('希儿终结技致命时重返幽冥驱散最后一名敌人的复起，零行动值也应记为清场', () => {
  const cfg = scene(
    '1102',
    6,
    { mode: 'gear', cone: '21031', rank: 5, crit: 100, start: 100, err: 0 },
    { cycles: 1 },
    { waves: [[{ ...enemies(1, 100)[0], enemyId: '2022010' }]] },
  )
  const branches = new Set<boolean>()
  for (let sample = 0; sample < 32; sample++) {
    const r = trial(cfg, sample)
    const dispelled = r.timeline[0].stages.some((s) => s.label === '驱散增益' && s.note.includes('复起'))
    branches.add(dispelled)
    assert.equal(
      r.events.some((x) => x.action === '复起'),
      !dispelled,
    )
    if (dispelled) {
      assert.equal(r.combat!.clearAV, 0)
      assert.equal(r.combat!.waves![0].end, 0)
      near(r.total, 100)
    } else {
      near(r.total, 150)
      assert.ok(r.combat!.clearAV! > 0)
    }
    assert.equal(r.combat!.kills, 1)
    near(r.combat!.remainingHP, 0)
    near(r.total, trial(cfg, sample, false).total)
  }
  assert.equal(branches.size, 2)
})
