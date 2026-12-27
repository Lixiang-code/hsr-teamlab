import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultConfig, defaultEncounter, resolve, template, type Config } from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { EncounterState } from '../src/engine/encounter'
import { Crimson } from '../src/engine/crimson'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { Penacony } from '../src/engine/penacony'

function lab(ids: string[], n = 1, level = 0): Config {
  const names = [...ids, ...['1105', '1110', '1211', '1104'].filter((id) => !ids.includes(id))].slice(
    0,
    4,
  )
  const weaknesses = ['火', '雷', '物理', '虚数', '量子', '冰', '风'] as NonNullable<
    Config['encounter']
  >['weaknesses']
  const c: Config = {
    ...defaultConfig(),
    strategy: 'auto',
    sp: 5,
    enemyLevel: 80,
    enemyRes: 0,
    enemySpd: 1,
    samples: 1,
    cycles: 1,
    team: names.map((id, i) => ({
      ...template(id, i === 0 ? 122 : 1),
      start: 0,
      cone: '',
      atk: 2000,
      hp: 6000,
      def: 2000,
      err: 100,
      ehr: 300,
      crit: 0,
      cd: 0,
      bonus: 0,
      eidolon: i ? 0 : level,
    })),
    encounter: { ...defaultEncounter(), hp: 1e7, rawDamage: 0, weaknesses, toughness: 300 },
  }
  if (n > 1)
    c.encounter!.enemies = Array.from({ length: n }, () => ({
      hp: 1e6,
      toughness: 300,
      weaknesses,
      spd: 1,
      rawDamage: 0,
    }))
  return c
}
function play(c: Config, k = 0) {
  const t = c.team.map(resolve),
    p = candidates(t, false)[0],
    r = run(c, t, p, k, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(c, t, p, k, false))
  near(
    r.total,
    r.events.reduce((v, e) => v + e.damage, 0),
  )
  return r
}
function near(x: number, y: number) {
  assert.ok(Math.abs(x - y) < 1e-5, '实算 ' + x + '，应为 ' + y)
}
function state(c: Config) {
  const team = c.team.map(resolve),
    f = new EncounterState(c, team, 0),
    units = team.map(() => ({ energy: 0, gap: 10000 }))
  let points = 3
  const hooks: ConstructorParameters<typeof Penacony>[4] = {
    point: (n) => {
      points += n
    },
    advance: () => {},
    advanceAll: () => {},
    impact: (i) => team[i].break,
    atk: (i) => team[i].atk,
    energy: (i, n) => {
      units[i].energy += n
    },
    change: (i, n) => {
      units[i].energy += n
    },
    cd: (i) => team[i].cd,
    ehr: (i) => team[i].ehr,
    clean: () => {},
    focus: (i) => f.select(i),
    inflict: () => {},
    sp: () => points,
    bonus: () => {},
    ripple: () => {},
  }
  const p = new Penacony(team, f, 42, 0, hooks, 1, units, [])
  p.open()
  p.wave()
  return { p, f, units, sp: () => points }
}
test('黄泉雷心首刀生效，按三刀依次叠层；返渡和雷心独立分段，无额外行动点', () => {
  const c = lab(['1308', '1218', '1307', '1304'], 1, 2)
  c.team.slice(1).forEach((x) => (x.start = 100))
  const r = play(c),
    e = r.events.find((x) => x.slot === 0 && x.action === '终结技')!
  const hits = e.segments!
  assert.equal(hits.length, 17)
  const at = (s: string) => hits.filter((h) => h.step === s)
  assert.deepEqual(
    at('啼泽 1').map((x) => x.mult),
    [12, 12],
  )
  near(at('啼泽 1')[0].bonus, 30 + Math.min(72, c.team[2].ehr * 0.6))
  near(at('啼泽 2')[0].bonus - at('啼泽 1')[0].bonus, 30)
  near(at('啼泽 3')[0].bonus - at('啼泽 2')[0].bonus, 30)
  assert.deepEqual(
    at('返渡').map((x) => Math.round(x.mult)),
    [12, 108],
  )
  assert.equal(at('消印 3 层').length, 3)
  near(
    hits.reduce((n, x) => n + x.before! - x.after!, 0),
    40,
  )
  assert.ok(hits.slice(-6).every((x) => x.before === x.after))
  near(e.energy, 0)
  near(
    hits.reduce((v, h) => v + h.mult, 0),
    522,
  )
  assert.equal(
    r.timeline.filter((t) => t.stages.some((s) => s.event === r.events.indexOf(e))).length,
    1,
  )
})
test('集真赤重选与死亡转移只读存活实例，不向已被击杀的目标分配', () => {
  const { f } = state(lab(['1308'], 3))
  const x = new Crimson(f)
  x.add(4, 0)
  x.add(3, 1)
  x.add(2, 2)
  assert.equal(x.select(), 0)
  assert.equal(x.consume(0), 3)
  assert.equal(x.select(), 1)
  f.select(1)
  f.deal('direct', 1e8, 0)
  x.transfer()
  assert.equal(x.total, 6)
  assert.equal(x.select(), 2)
  assert.equal(x.consume(2), 3)
  assert.equal(x.consume(2), 2)
  assert.equal(x.select(), 0)
  x.reset()
  assert.equal(x.total, 0)
})
test('忘归人狐祈先减防，多次攻击同一目标只试一次，未命中者不挂减防', () => {
  const c = lab(['1225', '1220'], 3)
  c.team[0].spd = 150
  c.team[1].spd = 110
  c.team[1].break = 180
  const r = play(c)
  const skill = r.events.find((e) => e.slot === 1 && e.action === '战技')!
  assert.ok(skill.segments![0].modifiers?.includes('狐祈减防'))
  assert.equal(skill.segments!.filter((s) => s.modifiers?.includes('狐祈减防')).length, 1)
  const single = skill.segments![0]
  near(single.damage, (single.raw * 0.9 * 100) / 182)
  assert.equal(skill.frame!.enemies!.filter((e) => e.status?.includes('狐祈')).length, 1)
})
test('米沙二魂逐段在伤害前判定；首段冻结加成只给第一发，非每个目标各一发', () => {
  const c = lab(['1312'], 3, 2)
  c.team[0].start = 100
  const e = play(c).events[0]
  assert.equal(e.action, '终结技')
  assert.ok(e.segments![0].modifiers?.includes('米沙 E2 减防'))
  near(e.segments![0].critBonus, 30)
  near(e.segments![0].damage, (e.segments![0].raw * 0.9 * 100) / 184)
})
test('知更鸟协奏对群攻、弹射均只结算一份，弹射跟随实际末段', () => {
  for (const id of ['8005', '1317']) {
    const c = lab([id, '1309'], 3)
    c.team[1].start = 100
    c.team[1].eidolon = 6
    const r = play(c),
      a = r.events.find((x) => x.slot === 0 && x.action === '战技')!
    const start = r.events.indexOf(a)
    const echoes = r.events
      .slice(start + 1, start + 2)
      .filter((x) => x.av === a.av && x.reason === '协奏')
    assert.equal(
      r.events.filter((x) => x.reason === '协奏' && x.av === 0).length,
      r.events.filter((x) => x.hits && x.av === 0).length,
    )
    assert.equal(echoes.length, 1)
    if (id === '8005') assert.equal(echoes[0].frame!.targetNumber, a.segments!.at(-1)!.target)
  }
})
test('翡翠六魂自身双计充能，但天赋追击本身不产点也不能无限触发', () => {
  const c = lab(['1314'], 5, 6)
  c.team[0].spd = 141
  c.team[0].start = 100
  const r = play(c)
  const jobs = r.events.filter((x) => x.action === '追加攻击')
  assert.equal(jobs.length, 1)
  assert.match(jobs[0].frame!.states![0].join('/'), /充能 3 \/ 8/)
  assert.equal(jobs[0].hits, 25)
  near(jobs[0].segments![4].mult / jobs[0].segments![0].mult, 6)
})
test('翡翠与星期日按施放者的三个回合扣减，不随目标的额外行动提前到期', () => {
  for (const [id, key, a] of [
    ['1314', '收债人', 'skill'],
    ['1313', '蒙福者', 'ult'],
  ] as const) {
    const { p } = state(lab([id, '1002']))
    p.move(0, a, 3, undefined, 1)
    for (let n = 0; n < 5; n++) {
      p.enter(1)
      p.leave(1)
    }
    assert.ok(p.ally[1].has(key))
    for (let n = 0; n < 2; n++) {
      p.enter(0)
      p.leave(0)
    }
    assert.ok(p.ally[1].has(key))
    p.enter(0)
    assert.ok(!p.ally[1].has(key))
  }
})
test('云璃格挡在下一个队友离场时补斩，不拖到下一次敌人行动', () => {
  const c = lab(['1221', '1105'], 1, 6)
  c.team[0].start = 50
  c.team[1].spd = 160
  const r = play(c),
    x = r.events.find((e) => e.action === '追加攻击')!
  assert.equal(x.reason, '勘破·斩')
  assert.ok(x.damage>0)
  near(r.combat!.damageTags.ult,x.damage)
  near(r.combat!.damageTags.follow,x.damage)
  near(r.combat!.damageTags.ultOrFollow,x.damage)
  near(x.av, 62.5)
  assert.equal(r.combat!.enemyTurns, 0)
})
test('云璃六魂抵挡同一招多目标攻击只触发一次灭，技能被跳过时补斩', () => {
  const { p } = state(lab(['1221'], 2, 6))
  p.move(0, 'ult', 4)
  p.enemyEnter()
  p.struck(1, false)
  p.struck(0, false)
  p.struck(2, false)
  p.endStrike()
  p.enemySkill()
  assert.equal(p.next()?.name, '勘破·灭')
  assert.equal(p.next(), undefined)
  p.enemyLeave()
  p.move(0, 'ult', 4)
  p.enemyEnter()
  assert.ok(p.endGuard())
  assert.equal(p.next()?.name, '勘破·斩')
})
test('砂金受击按整招结算，群攻盲注先封顶十再扣七；四魂先升防再追击', () => {
  const { p } = state(lab(['1304'], 1, 4))
  for (let i = 0; i < 3; i++) {
    p.struck(0, true)
    p.endStrike()
  }
  for (let j = 0; j < 4; j++) p.struck(j, true)
  assert.equal(p.next(), undefined)
  p.endStrike()
  assert.match(p.actorState(0).join(' '), /盲注 3/)
  const job = p.next()!
  assert.equal(job.hits, 10)
  p.move(0, 'follow', 4, job)
  near(p.status(0, 'def'), 40)
})
test('波提欧二魂同时击破并消灭对峙者，双层双回能，只返一个战技点', () => {
  const { p, f, units, sp } = state(lab(['1315'], 1, 2))
  p.move(0, 'skill', 3)
  f.deal('direct', 1e8, 0)
  p.after(0, 'basic', [{ index: 0, count: 1, delay: 25 }], {}, false, true)
  p.kill()
  assert.equal(p.pocketCount, 3)
  near(units[0].energy, 20)
  assert.equal(sp(), 4)
})
test('椒丘战技主目标比邻位多一层，结界在回合初持续伤害后才加层', () => {
  const { p, f } = state(lab(['1218'], 3, 1))
  f.select(1)
  p.after(
    0,
    'skill',
    [1, 0, 2].map((index) => ({ index, count: 1, delay: 0 })),
    {},
    false,
    true,
  )
  const at = (j: number) => p.statusFor(f.foes[j].instance).join('/')
  assert.match(at(1), /烬煨 × 3/)
  assert.match(at(0), /烬煨 × 2/)
  p.move(0, 'ult', 2)
  p.enemyEnter()
  assert.match(at(1), /烬煨 × 3/)
  p.enemyAct()
  assert.match(at(1), /烬煨 × 4/)
})
test('飞霄首领前一阶段单体，后两阶段为同池独立部件，换阶段不重复累加池生命', () => {
  const c = lab(['1220'])
  c.encounter!.waves = [[{ ...enemyPreset('2035010', 80), phaseHP: [100, 200, 300] }]]
  const { f } = state(c)
  assert.equal(f.foes[0].pool, undefined)
  f.deal('direct', 200, 0)
  f.advancePhase(0, 1)
  for (const id of ['2032040', '2032050', '2032060']) f.summonEnemy(enemyPreset(id, 80), 0)
  assert.ok(f.foes[0].pool && f.foes.every((x) => x.pool === f.foes[0].pool))
  f.select(2)
  f.deal('direct', 50, 2)
  assert.ok(f.foes.every((x) => x.hp === 170))
  near(f.result().remainingHP, 470)
  f.deal('direct', 300, 3)
  f.advancePhase(0, 3)
  near(f.result().remainingHP, 300)
})
test('飞霄前六招按实时韧性改用刀或斧，一魂按招数叠加而非拆分后的小段数', () => {
  for (const toughness of [10, 50, 100]) {
    const c = lab(['1220', '1309', '1104', '1105'], 1, 1)
    c.team[0].spd = 160
    c.team[1].start = 100
    c.team[1].spd = 112
    c.team[2].spd = 135
    c.team[3].spd = 128
    c.cycles = 4
    c.encounter!.toughness = toughness
    const e = play(c).events.find((e) => e.slot === 0 && e.action === '终结技')!
    const seg = e.segments!
    const axes = Math.min(6, Math.ceil(seg[0].before! / 10))
    assert.equal(seg.length, axes + (6 - axes) * 2 + 1)
    near(
      seg.reduce((v, x) => v + x.mult, 0),
      915,
    )
    near(seg.at(-1)!.mult, 240)
  }
})
test('砂金终结技的惊惶作用于本次伤害，一魂在本次伤害后补盾', () => {
  const c = lab(['1304'], 1, 1)
  c.team[0].start = 100
  const first = play(c).events[0]
  assert.equal(first.action, '终结技')
  near(first.segments![0].critBonus, 35)
  near(first.frame!.shield[0], 1600)
})
test('貊泽离场后追击回点按本人回合重置，其他角色普攻不替他重置', () => {
  const { p, sp } = state(lab(['1223', '1002']))
  p.enter(0)
  p.move(0, 'skill', 3)
  p.leave(0)
  const attack = [{ index: 0, count: 1, delay: 0 }]
  p.after(0, 'follow', attack, {}, true, true)
  near(sp(), 4)
  p.after(1, 'basic', attack, {}, false, true)
  p.after(0, 'follow', attack, {}, true, true)
  near(sp(), 4)
  p.enter(0)
  p.after(0, 'follow', attack, {}, true, true)
  near(sp(), 5)
})
test('星期日六魂追加暴击时三层独立计时，达到上限只替换剩余时间最短者', () => {
  const { p } = state(lab(['1313', '1002'], 1, 6))
  p.move(0, 'skill', 3, undefined, 1)
  p.enter(1)
  p.leave(1)
  p.move(0, 'ult', 3, undefined, 1)
  p.move(0, 'skill', 3, undefined, 1)
  p.move(0, 'skill', 3, undefined, 1)
  const stack = Array.from(p.ally[1].live.entries()).filter(([k]) => k.startsWith('暴击'))
  assert.equal(stack.length, 3)
  assert.deepEqual(
    stack.map(([, v]) => v.turns.turns),
    [4, 4, 4],
  )
})
test('花火在饮月类累计三点消耗后只令下一战技免费', () => {
  const { p, sp } = state(lab(['1306', '1213'], 1, 4))
  p.spentPoints(1, 2)
  p.spentPoints(1, 1)
  assert.equal(p.cost(0), 0)
  const move = p.move(0, 'skill', sp(), undefined, 1)
  assert.equal(move.cost, 0)
  assert.equal(p.cost(0), 1)
})
