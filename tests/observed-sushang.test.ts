import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Member,
  type EnemySpec,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

const near = (n: number, m: number) => assert.ok(Math.abs(n - m) < 1e-5, `${n} 与 ${m} 不一致`)
const target: EnemySpec = { hp: 800000, toughness: 240, spd: 1, rawDamage: 0, weaknesses: [] }
const geared: Member = {
  ...template('1206'),
  mode: 'gear',
  cone: '',
  set1: '105',
  set2: '105',
  planar: '',
  spd: 40,
  atk: 0,
  def: 0,
  hp: 0,
  crit: 0,
  cd: 0,
  bonus: 0,
  err: 0,
  start: 0,
}

function play(u: Member, foes: EnemySpec[], tech = true, sp = 5) {
  const x = configSchema.parse({
    ...defaultConfig(),
    samples: 1,
    cycles: 3,
    enemySpd: 1,
    enemyLevel: 80,
    strategy: 'auto',
    sp,
    team: [u, ...['1110', '1105', '1211'].map((id) => ({ ...template(id, 1), start: 0 }))],
    encounter: {
      ...defaultEncounter(),
      hp: target.hp,
      toughness: target.toughness,
      rawDamage: 0,
      weaknesses: [],
      priority: 'high',
      techniques: tech ? [u.id] : [],
      enemies: foes,
    },
  })
  const team = x.team.map(resolve),
    p = candidates(team, false)[0]
  const r = run(x, team, p, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(x, team, p, 0, false))
  const stacks = r.timeline.flatMap((x) => x.stages).filter((t) => t.label === '拳王叠层')
  return { stacks, events: r.events.filter((e) => e.slot === 0) }
}

// https://www.youtube.com/watch?v=K-xIcPVVTQk&t=12s 实拍为 60 级手动出手。
// 这里沿用现有 80 级面板，只比对层数、出手归属及首招两段分配，不套用异等级绝对伤害。
test('拳王秘技四目标合计叠一层，下一次战技和剑势合计一层', () => {
  const foes = Array.from({ length: 4 }, () => ({ ...target }))
  const { events, stacks } = play(geared, foes)
  const attacks = events.filter((x) => x.action === '秘技先攻')
  assert.equal(attacks.length, 4)
  assert.ok(attacks.every((x) => x.damage === attacks[0].damage))
  assert.equal(stacks[0].note, '素裳 · 秘技后 1 层')
  assert.equal(stacks[1].note, '素裳 · 攻击后 2 层')
  assert.equal(stacks.at(-1)!.note, '素裳 · 攻击后 5 层')
  const first = events.find((e) => e.action === '战技')!
  assert.equal(first.segments!.length, 2)
  const u = resolve(geared)
  const atk = u.atk + u.baseAtk * 0.05
  for (const [j, w] of [0.3, 0.7].entries()) near(first.segments![j].raw, atk * 2.1 * w)
  assert.ok(events.some((e) => e.additions?.some((a) => a.name.includes('剑势'))))
  const firstOnly = play(geared, foes, false).events[0]
  near(firstOnly.segments![0].raw, u.atk * 2.1 * 0.3)
  assert.equal(play({ ...geared, set2: '' }, foes).stacks.length, 0)
})
test('非攻击的入场增益不叠拳王，伤害秘技与终结技各算一次', () => {
  const enemies = [target, target]
  const a = play({ ...geared, start: 100 }, enemies)
  assert.equal(a.events[2].action, '终结技')
  assert.equal(a.stacks[1].note, '素裳 · 攻击后 2 层')
  assert.ok(play({ ...geared, id: '1101' }, enemies).stacks.every((x) => !x.note.includes('秘技')))
})

// 场上任意敌人击破即可触发行迹「破敌」，不改变「剑势」只检查受击者的规则。
// https://starrailstation.com/cn/character/sushang
test('主敌未破、两名邻位均已破时，素裳普攻或战技均只提前一次', () => {
  const u = { ...template('1206', 130), cone: '', start: 0 }
  const main: EnemySpec = { ...target, weaknesses: ['物理'], rank: 'elite' }
  const other: EnemySpec = { ...main, hp: 50000, toughness: 10, rank: 'normal' }
  for (const sp of [5, 0]) {
    const a = play(u, [main, other, other], true, sp)
    const [first, second] = a.events.filter((e) => e.action !== '秘技先攻')
    assert.equal(first.action, sp ? '战技' : '普攻')
    assert.equal(first.target, '敌方 1')
    assert.ok(first.frame!.toughness > 0)
    near(first.av, 10000 / 151.4)
    near(second.av - first.av, 8500 / 151.4)
  }
  for (const add of [
    { ...other, hp: 1 },
    { ...other, toughness: 200 },
  ]) {
    const [first, second] = play(u, [main, add]).events.filter((e) => e.action !== '秘技先攻')
    near(second.av - first.av, 10000 / 130)
  }
})
