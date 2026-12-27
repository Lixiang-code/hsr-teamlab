import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chars,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
} from '../src/engine/model'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
import { segments3 } from '../src/engine/segments3'
import { weights, knownCounts, lossWeights } from '../src/engine/weights'
import { Spirit } from '../src/engine/memosprite'
import type { Move3 } from '../src/engine/amphoreus'
import type { HitRecord } from '../src/engine/hits'
import type { Action } from '../src/engine/encounter'

const plan = (id: string, a: Action, r: Move3, n = 1) => {
  segments3(id, a, r, n)
  return r
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, '计算值 ' + a + '，预期 ' + b)
function check(a: number[], b: number[]) {
  assert.equal(a.length, b.length)
  for (let j = 0; j < a.length; j++) near(a[j], b[j])
}
function battle(id: string, n = 1, e = 0) {
  const foe = {
    hp: 10000000,
    toughness: 800,
    rawDamage: 0,
    weaknesses: ['量子', '虚数', '冰', '火', '风', '雷', '物理'],
  }
  const cfg = configSchema.parse({
    ...defaultConfig(),
    strategy: 'auto',
    samples: 1,
    enemySpd: 1,
    sp: 5,
    cycles: 2,
    encounter: {
      ...defaultEncounter(),
      ...foe,
      ...(n === 1 ? {} : { enemies: Array.from({ length: n }, () => ({ ...foe, spd: 1 })) }),
    },
    team: [id, '1105', '1104', '1110'].map((k, j) => ({
      ...template(k, j ? 1 : 145),
      start: j ? 0 : 100,
      eidolon: j ? 0 : e,
      hp: 6500,
      atk: 2400,
      err: 100,
      cone: '',
      crit: 0,
      cd: 0,
      bonus: 0,
    })),
  })
  const team = cfg.team.map(resolve),
    p = candidates(team, false)[0]
  const r = run(cfg, team, p, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(cfg, team, p, 0, false))
  near(
    r.total,
    r.events.reduce((n, x) => n + x.damage, 0),
  )
  return (a: string) => {
    const x = r.events.find((t) => t.slot === 0 && t.action === a)
    assert.ok(x, id + ' 缺少动作 ' + a)
    return x
  }
}
const losses = (z: HitRecord[]) => z.map((r) => r.before! - r.after!)
const mult = (z: HitRecord[]) => z.map((r) => r.mult)

test('3.x 固定动作按直伤和削韧分别归一，缺失的多段削韧权重不能从伤害权重推出', () => {
  const actors = chars.filter((x) => x.release.startsWith('3.'))
  assert.equal(actors.length, 18)
  for (const c of actors) {
    const id = c.id
    assert.ok(weights[id].basic?.length, id)
    for (const a of ['basic', 'skill', 'ult', 'follow'] as const) {
      for (const fields of [weights, lossWeights]) {
        const row = fields[id]?.[a]
        if (!row) continue
        assert.equal(row.length, knownCounts[id][a], id + ' ' + a)
        assert.ok(row.every((x) => x > 0))
        near(
          row.reduce((p, q) => p + q, 0),
          1,
        )
      }
    }
  }
  assert.equal(lossWeights['1406'].skill, undefined)
  assert.equal(lossWeights['1015'].ult, undefined)
  assert.deepEqual(weights['1406'].follow, [0.2, 0.1, 0.1, 0.6])
  assert.deepEqual(weights['1407'].basic, [0.2, 0.8])
  assert.deepEqual(weights['1414'].basic, [0.3, 0.7])
})

test('阿格莱雅连携先四段后单段，衣匠独立攻击主五邻三，双方基础回能各算一次', () => {
  const get = battle('1402', 2),
    body = get('连携普攻'),
    memo = get('衣匠 · 连携'),
    own = get('衣匠 · 独立行动')
  near(body.av, memo.av)
  near(body.sp, memo.sp)
  near(body.energy, 25)
  near(memo.energy, 25)
  near(own.energy, 35)
  check(mult(body.segments!), [50, 50, 50, 50, 22.5, 22.5, 22.5, 22.5])
  check(mult(memo.segments!), [200, 90])
  check(mult(own.segments!), [33, 33, 11, 11, 22, 16.5, 16.5, 33])
  for (const x of [body, memo, own])
    near(
      losses(x.segments!).reduce((a, b) => a + b, 0),
      15,
    )
})
test('连携分别计算各攻击者削韧，死龙共20，迷迷共10，连携后半不额外回能', () => {
  for (const id of ['1402', '1407', '8007']) {
    const a = plan(id, id === '1407' ? 'skill' : 'basic', { boosted: true })
    const b = plan(id, 'skill', { kind: 'joint', memo: new Spirit(0, id, 1, 1000, 100) })
    const each = id === '8007' ? 5 : 10
    near(a.toughness!, each)
    near(b.toughness!, each)
    assert.equal(b.energy, 0)
    assert.deepEqual(b.hits, [1])
  }
})
test('赛飞儿战技六段，终结技先单攻后扩散，副目标只吃扩散的量子段', () => {
  const get = battle('1406', 2)
  const ult = get('终结技'),
    skill = get('战技')
  check(mult(ult.segments!), [120, 40, 40])
  check(losses(ult.segments!), [10, 20, 20])
  near(ult.energy, 5)
  check(mult(skill.segments!), [20, 20, 20, 20, 20, 100, 10, 10, 10, 10, 10, 50])
  assert.equal(skill.split, 'last')
})
test('Saber 终结技先全体后十次独立弹射，强化普攻的第三段只在一、二敌场触发', () => {
  for (const count of [1, 2, 3]) {
    const get = battle('1014', count)
    const ult = get('终结技')
    near(ult.energy, 5)
    check(losses(ult.segments!), [...Array(count).fill(40), ...Array(10).fill(2)])
    check(mult(ult.segments!), [...Array(count).fill(280), ...Array(10).fill(110)])
    const basic = get('强化普攻')
    const unit = count === 1 ? [75, 75, 220] : count === 2 ? [75, 75, 150] : [75, 75]
    check(mult(basic.segments!), Array(count).fill(unit).flat())
    near(basic.energy, 35)
    near(
      losses(basic.segments!).reduce((a, b) => a + b, 0),
      20 * count,
    )
  }
})
test('Archer 终结技十五段末击44%，星魂提升倍率不增加命中数', () => {
  for (const e of [0, 6]) {
    const ult = battle('1015', 1, e)('终结技')
    const m = mult(ult.segments!),
      total = m.reduce((a, b) => a + b, 0)
    check(
      m.map((n) => n / total),
      [...Array(14).fill(0.04), 0.44],
    )
    near(total, e ? 1080 : 1000)
    near(
      losses(ult.segments!).reduce((a, b) => a + b, 0),
      30,
    )
  }
})
test('独立的龙灵四段均分，长夜首五段合计等于第六段，伤害按所用生命基数核对', () => {
  const drake = battle('1414', 2)('龙灵 · 强化行动')
  check(mult(drake.segments!), Array(8).fill(20))
  const night = battle('1413')('长夜 · 独立行动')
  const raw = night.segments!.map((t) => t.raw)
  assert.equal(raw.length, 6)
  near(
    raw.slice(0, 5).reduce((s, v) => s + v, 0),
    raw[5],
  )
  assert.equal(night.approximateHits, true)
})
test('白厄反击先群体再四次弹射，分散与合并的单敌倍率和削韧一致', () => {
  const r = plan('1408', 'skill', { tag: '反击' })
  check(
    r.hits!.map((n) => 160 * n),
    [40, 30, 30, 30, 30],
  )
  check(
    r.lossSplit!.map((n) => r.toughness! * n),
    [10, 5, 5, 5, 5],
  )
  const p = r.pattern!
  near(p.front! + p.extraLoss! * p.bounce!, r.toughness!)
  near(p.extra!, r.hits![1])
  near(p.loss!, p.front!)
})
test('昔涟强化普攻将首段单体与两段群攻拆开，其他全体攻击不继承副目标权重', () => {
  const wide = { all: true, splash: 0.5, loss: 5 }
  const r = plan('1415', 'basic', { pattern: wide })
  check(
    r.hits!.map((n) => 60 * n),
    [30, 9, 21],
  )
  check(
    r.lossSplit!.map((n) => 15 * n),
    [10, 2.5, 2.5],
  )
  const side = r.pattern!.secondarySplit!
  check(
    side.hits.map((n) => 30 * n),
    [9, 21],
  )
  check(
    side.lossSplit!.map((n) => 5 * n),
    [2.5, 2.5],
  )
  assert.deepEqual(wide, { all: true, splash: 0.5, loss: 5 })
})
test('那刻夏按弹射数恢复能量，奇袭保留技能层指定的回能', () => {
  for (const count of [5, 8]) {
    const pattern = { bounce: count, unique: true }
    assert.equal(plan('1405', 'skill', { pattern }).energy, count * 6)
    assert.equal(plan('1405', 'skill', { pattern, energy: 0, copy: true }).energy, 0)
  }
})

test('大丽花终结技随敌人数均分倍率和总削韧，分配时保留小数', () => {
  for (const n of [1, 2, 3, 5]) {
    const e = battle('1321', n)('终结技')
    check(mult(e.segments!), Array(n).fill(300 / n))
    check(losses(e.segments!), Array(n).fill(20 / n))
    near(e.energy, 5)
  }
})

test('迷迷连续攻击先弹射四次再打全体，增加敌人数不额外回能', () => {
  for (const n of [1, 2, 3]) {
    const e = battle('8007', n)('迷迷 · 连续攻击')
    check(mult(e.segments!), [...Array(4).fill(36), ...Array(n).fill(90)])
    check(losses(e.segments!), [...Array(4).fill(5), ...Array(n).fill(10)])
    near(e.energy, 55)
  }
})
