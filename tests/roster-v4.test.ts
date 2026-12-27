import { pointLimit, resourceLimit } from '../src/engine/capacity'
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
  chars,
  cones,
  sets,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { kitNotes } from '../src/engine/coverage'
import { loadoutNotes } from '../src/engine/loadout'
function unit(id: string, spd = 1, extra: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    bonus: 0,
    crit: 0,
    cd: 0,
    atk: 1000,
    def: 1000,
    hp: 5000,
    start: 0,
    err: 100,
    cone: '',
    ...extra,
  }
}
function base(id: string, extra: Partial<Member> = {}): Config {
  const team = [
    unit(id, 125, extra),
    ...['1105', '1110', '1211', '1104']
      .filter((k) => k !== id)
      .slice(0, 3)
      .map((x) => unit(x)),
  ]
  return {
    ...defaultConfig(),
    enemySpd: 1,
    enemyLevel: 80,
    team,
    strategy: 'auto',
    cycles: 2,
    sp: 5,
    samples: 1,
    encounter: { ...defaultEncounter(), rawDamage: 0, hp: 1e6, weaknesses: [] },
  }
}
function simulate(c: Config, sample = 0) {
  const t = c.team.map(resolve)
  return run(c, t, candidates(t, false)[0], sample, true)
}
function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, '实际 ' + a + '，预期 ' + b)
}
test('瓦尔特同一次战技弹射五段，同一目标天赋附伤最多一次，额外能力独立核对', () => {
  const c = base('1004', { ehr: 40 })
  const r = simulate(c)
  const attacks = r.events.filter((x) => x.action === '战技')
  assert.equal(attacks.length, 3)
  for (const [n, e] of attacks.entries()) {
    assert.equal(e.hits, 5)
    const talents = e.additions!.filter((a) => a.name === '时空扭曲')
    assert.equal(talents.length, 1, '第 ' + (n + 1) + ' 次战技，同一目标不得重复触发天赋')
    near(talents[0].damage, 450)
    const trace = e.additions!.filter((a) => a.name.includes('单段口径'))
    assert.equal(trace.length, 1)
    near(trace[0].damage, 388.8)
    near(e.damage, 1000 * (3.6 + 1 + 0.864) * 0.45)
  }
})
test('瓦尔特未减速且完全抵抗时无天赋附伤，仍有明确独立行迹', () => {
  const c = base('1004')
  c.enemyRes = 100
  const first = simulate(c).events[0]
  assert.equal(first.additions?.length, 1)
  assert.ok(first.additions?.[0].name.includes('单段口径'))
})
test('托帕战技只消耗一次自然行动，独立账账推进后不会自拉，七段与强化八段分别结算', () => {
  for (const charged of [false, true]) {
    const c = base('1112', { start: charged ? 100 : 0 })
    const r = simulate(c)
    const skill = r.events.find((e) => e.action === '战技')!,
      numby = r.events.find((e) => e.action === '追加攻击')!
    assert.equal(skill.hits, charged ? 8 : 7)
    assert.equal(numby.hits, charged ? 8 : 7)
    near(skill.damage, 1000 * (charged ? 3 : 1.5) * 1.5 * 0.45)
    near(skill.av, 80)
    near(numby.av, 80)
    assert.equal(r.timeline.find((t) => t.kind === 'summon')?.owner, '账账')
    assert.equal(r.units[0].turns, 3)
    assert.equal(numby.sp, skill.sp)
    assert.equal(numby.energy - skill.energy, charged ? 10 : 0)
    assert.equal(r.events.filter((e) => e.av === 80 && e.action === '追加攻击').length, 1)
  }
})
test('账账和神君可共处，互不覆盖自身的行动计时', () => {
  const c = base('1112')
  c.team[1] = unit('1204', 115)
  const summons = simulate(c).timeline.filter((t) => t.kind === 'summon')
  assert.ok(summons.some((t) => t.owner === '神君'))
  assert.ok(summons.some((t) => t.owner === '账账'))
  assert.ok(summons.length <= 8)
})
test('希儿半血自动战技不扣点不回能，同一轮不能无限触发', () => {
  const c = base('1102')
  c.encounter!.hp = 3000
  const r = simulate(c)
  const [first, automatic] = r.events
  assert.equal(first.action, '战技')
  assert.equal(automatic.action, '自动战技')
  assert.equal(automatic.av, first.av)
  assert.equal(automatic.energy, first.energy + 10)
  assert.equal(automatic.sp, first.sp)
  assert.equal(r.combat!.kills, 1)
  assert.equal(r.units[0].turns, 1)
})
test('希儿击杀补位产生再现，额外行动不能递归再现，普通行动值不重置两次', () => {
  const c = base('1102')
  Object.assign(c.encounter!, { hp: 1000, targets: 5 })
  const r = simulate(c)
  assert.ok(r.timeline.some((t) => t.stages.some((e) => e.label === '再现行动')))
  // 普通战技和强化后的免费自动战技各自击杀，各产生一次再现。再现本身的击杀不得再产生额外回合。
  const steps = r.timeline
    .find((t) => t.kind === 'turn')!
    .stages.filter((e) => e.event != null)
    .map((e) => e.label)
  assert.deepEqual(steps, ['普通出手', '自动战技', '再现行动', '再现行动', '插入终结技'])
  assert.equal(r.units[0].turns, 1)
  assert.equal(r.sp, 2)
  assert.equal(r.total, 5000)
  assert.equal(r.combat!.kills, 5)
  assert.equal(r.combat!.remainingHP, 0)
  assert.equal(r.combat!.clearAV, r.events.at(-1)?.av)
  assert.ok(r.units[0].turns < 5)
})
test('虎克战技施灼烧后有天赋附伤与回能，终结技后战技强化且自身提前', () => {
  const r = simulate(base('1109', { start: 80 }))
  const [first, ult, next] = r.events
  assert.equal(first.additions?.[0].name, '火上浇油')
  near(first.damage, 1000 * (2.4 + 1) * 0.45)
  assert.equal(ult.action, '终结技')
  near(ult.energy, 15)
  assert.equal(next.action, '强化战技')
  near(next.av, 144)
  near(next.segments![0].mult, 280)
})
test('希露瓦触电延长，天赋附伤按每次攻击而非每段判定', () => {
  const c = base('1103', { start: 55 })
  const r = simulate(c)
  const [skill, ult] = r.events
  assert.equal(skill.action, '战技')
  near(skill.damage, (1.4 + 0.72) * 1000 * 0.45)
  assert.equal(ult.action, '终结技')
  near(ult.damage, (1.8 + 0.72) * 1000 * 0.45)
})
test('卢卡第二动强化普攻立即引爆裂伤，恢复战技点，不重复消耗回合', () => {
  const c = base('1111')
  const r = simulate(c)
  const [one, second, dot] = r.events
  assert.equal(one.action, '战技')
  assert.equal(second.action, '强化普攻')
  assert.equal(second.sp, one.sp + 1)
  assert.ok(second.hits >= 4 && second.hits <= 7)
  assert.equal(dot.action, '持续伤害')
  near(dot.av, second.av)
  near(dot.damage, 1000 * 3.38 * 0.45 * 0.85)
})
test('银枝按实际敌人回能并叠层，90 能量的分支可在斩杀线使用', () => {
  const c = base('1302', { atk: 3000, start: 50 })
  c.encounter!.hp = 1200
  const r = simulate(c)
  const e = r.events[0]
  assert.ok(e.action.includes('90'))
  assert.equal(e.av, 0)
  near(e.energy, 2 + 5 + 3 + 10)
})
test('每个角色、光锥、遗器都有独立可读的处理范围', () => {
  assert.equal(Object.keys(kitNotes).length, 96)
  assert.equal(Object.keys(loadoutNotes).length, 238)
  for (const x of chars)
    assert.ok(kitNotes[x.id].active.length > 6 && kitNotes[x.id].limits.length > 6, x.name)
  for (const x of [...cones, ...sets]) assert.ok(loadoutNotes[x.id]?.length > 6, x.name)
})
test('全角色、装备、减速净化与补位组合实跑，记录模式不改变随机流，战斗内每项归属与数值守恒', () => {
  for (const [j, x] of chars.entries()) {
    const c = base(x.id)
    const group = [
      x,
      ...[3, 13, 18, 25, 33, 41]
        .map((k) => chars[(j + k) % chars.length])
        .filter((y) => !x.id.startsWith('80') || !y.id.startsWith('80'))
        .slice(0, 3),
    ]
    c.team = group.map((ch, i) => ({
      ...unit(ch.id, 30),
      mode: 'gear',
      cone: cones.filter((q) => q.path === ch.path)[0].id,
      set1: String(101 + ((j + i) % 16)),
      set2: String(101 + ((j + i) % 16)),
      planar: String(301 + ((j + i) % 12)),
      hp: 1300,
      rank: 5,
      err: 10,
      crit: 65,
      cd: 100,
      start: 100,
    }))
    Object.assign(c.encounter!, {
      modifiers: { enemyDef: 20, slow: 20, slowChance: 100 },
      targets: 4,
      hp: 24000,
      toughness: 30,
      weaknesses: ['火', '冰', '雷', '风', '量子', '虚数', '物理'],
      rawDamage: 3400,
    })
    c.enemySpd = 152
    c.cycles = 5
    const cfg = configSchema.parse(c)
    const team = cfg.team.map(resolve),
      policy = candidates(team, false)[0]
    const r = run(cfg, team, policy, 0, true)
    const silent = run(cfg, team, policy, 0, false)
    assert.deepEqual({ ...r, events: [], timeline: [] }, silent)
    assert.ok(Number.isFinite(r.total) && r.total > 0 && r.total <= 96000, x.name)
    near(
      r.total,
      r.units.reduce((s, u) => s + u.damage, 0),
    )
    near(
      r.total,
      r.events.reduce((s, e) => s + e.damage, 0),
    )
    near(r.total, r.combat!.dot + r.combat!.direct + r.combat!.follow + r.combat!.breakDamage)
    for (const e of r.events) {
      assert.ok(e.sp >= 0 && e.sp <= pointLimit(c.team), x.name + ' ' + e.action)
      assert.ok(e.frame?.hp.every((v, k) => v >= 0 && v <= e.frame!.maxHP[k] + 1e-6))
    }
  }
})
test('敌人完全抵抗击破附带状态时，基础击破伤害和25%延后仍存在', () => {
  const c = base('1002')
  c.enemySpd = 100
  c.cycles = 1
  c.enemyRes = 100
  Object.assign(c.encounter!, { weaknesses: ['风'], toughness: 20 })
  const r = simulate(c)
  assert.ok(r.combat!.breakDamage > 0)
  assert.equal(r.combat!.dot, 0)
  near(r.events.find((e) => e.slot === 4)!.av, 125)
  assert.ok(r.timeline.some((t) => t.stages.some((x) => x.label === '抵抗击破状态')))
})
test('火主嘲讽只约束当时的目标，补位后需要重新施放', () => {
  const c = base('8003', { atk: 2000 })
  c.team = [unit('8003', 140), unit('1003', 130, { atk: 2000 }), unit('1202'), unit('1105')]
  Object.assign(c.encounter!, { targets: 2, hp: 1500 })
  c.enemySpd = 110
  const r = simulate(c)
  assert.deepEqual(
    r.events
      .filter((e) => e.slot === 0)
      .map((e) => e.action)
      .slice(0, 2),
    ['战技', '战技'],
  )
})
