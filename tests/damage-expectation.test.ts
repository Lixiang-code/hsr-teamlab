import assert from 'node:assert/strict'
import test from 'node:test'
import { damageExpectation, damageInterval, expectationPlan } from '../src/engine/damageExpectation'
import {
  chars,
  cones,
  sets,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
  type Member,
} from '../src/engine/model'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

const member = (id: string, changes: Partial<Member> = {}): Member => ({
  ...template(id, 1),
  cone: '',
  crit: 25,
  cd: 100,
  bonus: 0,
  atk: 1000,
  err: 100,
  start: 0,
  hp: 4000,
  def: 1000,
  ...changes,
})
function solo(id: string, changes: Partial<Member> = {}, cfg: Partial<Config> = {}): Config {
  return {
    ...defaultConfig(),
    enemyLevel: 80,
    sp: 5,
    cycles: 1,
    strategy: 'auto',
    team: [
      member(id, { spd: 100, ...changes }),
      ...['1105', '1110', '1211', '1104']
        .filter((x) => x !== id)
        .slice(0, 3)
        .map((x) => member(x)),
    ],
    ...cfg,
  }
}
function examine(cfg: Config) {
  const team = cfg.team.map(resolve)
  const policy = candidates(team, false)[0]
  return {
    team,
    policy,
    plan: expectationPlan(cfg, team),
    estimate: (n = 1, start = 0) => damageExpectation(cfg, team, policy, n, start),
    actual: (n: number) => run(cfg, team, policy, n, true),
    expected: (n: number) => run(cfg, team, policy, n, false, true),
  }
}
function near(a: number, b: number, rtol = 1e-9) {
  assert.ok(Math.abs(a - b) <= rtol * Math.max(1, Math.abs(a), Math.abs(b)), a + ' 与 ' + b + ' 不一致')
}
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
const variance = (values: number[]) => {
  const m = mean(values)
  return values.reduce((a, b) => a + (b - m) ** 2, 0) / (values.length - 1)
}

test('固定靶的姬子七段战技只需一个队列，用 128 种独立暴击组合核对均值与方差', () => {
  const q = examine(solo('1003')),
    result = q.estimate(10000)!
  assert.equal(result.mode, 'analytic')
  assert.equal(result.runs, 1)
  assert.equal(result.integrated, 7)
  assert.equal(result.sampled, 0)
  const parts = [180, 180, 45, 45, 45, 45, 360]
  let first = 0,
    second = 0
  for (let mask = 0; mask < 128; mask++) {
    let total = 900,
      p = 1
    for (const [k, part] of parts.entries()) {
      if (mask & (1 << k)) {
        total += part
        p *= 0.25
      } else p *= 0.75
    }
    first += p * total
    second += p * total * total
  }
  near(result.mean, first)
  near(result.variance, second - first * first)
  near(result.sd, Math.sqrt(37968.75))
  assert.equal(result.meanSE, 0)
  assert.deepEqual([result.lower, result.upper], [900, 1800])
  assert.deepEqual(result.by[0], { mean: 1125, variance: 37968.75 })
  const bound = damageInterval(result, 0.75)!
  near(bound.lower, 900)
  near(bound.upper, first + 2 * result.sd)
  assert.equal(damageInterval(result, 1), null)
})

test('暴击率零、必暴、溢出、零暴伤均为单点分布；布洛妮娅必暴普攻不依赖面板暴击率', () => {
  for (const [crit, cd, total] of [
    [0, 100, 900],
    [100, 100, 1800],
    [155, 100, 1800],
    [50, 0, 900],
  ]) {
    const r = examine(solo('1003', { crit, cd })).estimate()!
    near(r.mean, total)
    near(r.variance, 0)
    near(r.lower!, total)
    near(r.upper!, total)
  }
  const bronya = examine(solo('1101', { crit: 1 }, { sp: 0 })).estimate()!
  near(bronya.mean, 1000 * 1.1 * 2 * 0.45)
  near(bronya.variance, 0)
})

test('娜塔莎六魂的独立附伤单独计算二阶矩，不与普攻合成一次暴击', () => {
  const r = examine(solo('1105', { eidolon: 6, crit: 50 })).estimate()!
  assert.equal(r.integrated, 2)
  near(r.mean, (495 + 720) * 1.5)
  near(r.variance, (495 ** 2 + 720 ** 2) * 0.25)
  near(r.upper!, 2430)
  near(r.lower!, 1215)
})

test('饮月强化普攻每段暴伤会变，必须分别取值', () => {
  const result = examine(solo('1213')).estimate()!
  const base = [71, 71, 71, 71, 71, 71, 74].map((v, k) => 10 * v * (1 + 0.1 * k) * 0.45)
  const cd = [1, 1, 1, 1.12, 1.24, 1.36, 1.48]
  near(
    result.mean,
    base.reduce((sum, v, k) => sum + v * (1 + 0.25 * cd[k]), 0),
  )
  near(
    result.variance,
    base.reduce((sum, v, k) => sum + 0.25 * 0.75 * (v * cd[k]) ** 2, 0),
  )
})

test('停云天赋与战技的附伤使用受福者暴击率和暴击伤害，归在受福者名下', () => {
  const cfg = solo('1103')
  cfg.team[1] = member('1202', { spd: 150, crit: 0, cd: 0 })
  const q = examine(cfg),
    r = q.estimate()!,
    actual = q.actual(0)
  assert.equal(actual.events.filter((e) => e.extraOwner === 0).length, 2)
  assert.equal(r.integrated, 3)
  const buff = Math.min(q.team[0].baseAtk * 0.5, 250)
  const parts = [1.4, 0.4, 0.6].map((m) => (1000 + buff) * m * 0.45)
  near(r.by[0].mean, parts.reduce((a, b) => a + b, 0) * 1.25)
  near(r.by[0].variance, parts.reduce((a, b) => a + b * b, 0) * 0.25 * 0.75)
  near(r.by[1].variance, 0)
  near(
    r.mean,
    r.by.reduce((n, v) => n + v.mean, 0),
  )
})

test('丹恒保留四段战技暴击引发的减速。用每个实际状态枚举终结技暴击，并核算条件方差', () => {
  const q = examine(solo('1002', { crit: 50, start: 70 }))
  assert.equal(q.plan.mode, 'conditional')
  assert.equal(q.estimate(1), null)
  const n = 96,
    start = 1200
  const r = q.estimate(n, start)!
  const conditionalMeans: number[] = [],
    conditionalVariances: number[] = []
  const slowed = new Set<boolean>()
  for (let k = start; k < start + n; k++) {
    const [skill, ult] = q.actual(k).events
    assert.equal(ult.action, '终结技')
    const hasSlow = skill.crits > 0
    slowed.add(hasSlow)
    const base = (hasSlow ? 5200 : 4000) * 0.45
    conditionalMeans.push(skill.damage + base * 1.5)
    conditionalVariances.push(base * base * 0.25)
  }
  assert.equal(slowed.size, 2)
  assert.equal(r.runs, n)
  assert.equal(r.sampled, 4 * n)
  assert.equal(r.integrated, n)
  near(r.mean, mean(conditionalMeans))
  near(r.meanSE, Math.sqrt(variance(conditionalMeans) / n))
  near(r.variance, mean(conditionalVariances) + variance(conditionalMeans))
  assert.equal(r.upper, null)
  assert.equal(r.lower, null)
  assert.equal(damageInterval(r), null)
})

test('青雀摸牌、布洛妮娅返点、佩拉减防抵抗与随机光锥不能当作确定队列', () => {
  for (const cfg of [
    solo('1201'),
    solo('1101', { eidolon: 1 }),
    solo('1106', { start: 100 }, { enemyRes: 50 }),
    ...[
      ['1106', '21015'],
      ['1106', '23007'],
      ['1105', '21021'],
      ['1009', '21032'],
      ['1102', '23012'],
      ['1102', '21037'],
      ['1104', '23023'],
      ['1106', '23029'],
      ['1106', '21061'],
      ['1106', '23043'],
      ['1106', '23047'],
    ].map(([id, cone]) => solo(id, { mode: 'gear', spd: 0, cone })),
  ]) {
    const q = examine(cfg)
    assert.equal(q.plan.mode, 'conditional', cfg.team[0].id + '/' + cfg.team[0].cone)
    assert.ok(q.plan.reasons.length > 0)
    assert.equal(q.estimate(), null)
    assert.equal(q.estimate(8)!.runs, 8)
  }
  // 面板模式只计输入结果。没有进入战斗的光锥被动不会触发额外抽取。
  assert.equal(examine(solo('1009', { cone: '21032' })).plan.mode, 'analytic')
})

test('如泥酣眠未暴击会改变后续暴击率，该受益者的伤害须和原始样本逐项一致', () => {
  const q = examine(
    solo('1102', { mode: 'gear', spd: 10, cone: '23012', crit: 20, err: 0 }, { cycles: 2 }),
  )
  const n = 48,
    r = q.estimate(n)!
  const actual = Array.from({ length: n }, (_, k) => q.actual(k).total)
  assert.equal(r.integrated, 0)
  assert.ok(r.sampled > 0)
  near(r.mean, mean(actual))
  near(r.variance, variance(actual))
  near(r.meanSE, Math.sqrt(variance(actual) / n))
})

test('全队共同随机增益产生队员间协方差，单场方差不能只加个人方差', () => {
  const c = solo('1103', { spd: 120, crit: 0, cd: 0 })
  c.team[1] = member('1109', { spd: 110, crit: 0, cd: 0 })
  c.team[2] = member('1202', { mode: 'gear', cone: '21032', spd: 0, crit: 0, cd: 0, err: 0 })
  const q = examine(c),
    n = 80,
    r = q.estimate(n)!
  const actual = Array.from({ length: n }, (_, k) => q.expected(k))
  const values = actual.map((v) => v.total)
  near(r.mean, mean(values))
  near(r.meanSE, Math.sqrt(variance(values) / n))
  assert.ok(Math.abs(r.variance - r.by.reduce((s, x) => s + x.variance, 0)) > 1)
  for (const [i, slot] of r.by.entries()) near(slot.mean, mean(actual.map((v) => v.units[i].damage)))
})

test('遭遇战、未审查的装备和非法样本数回退；逐段观测不改变原引擎日志', () => {
  const q = examine(solo('1003', {}, { encounter: defaultEncounter() }))
  assert.equal(q.plan.mode, 'sample')
  assert.equal(q.estimate(8), null)
  const c = solo('1003'),
    v = examine(c)
  assert.equal(v.estimate(0), null)
  assert.equal(v.estimate(2, -1), null)
  assert.equal(v.estimate(10001), null)
  assert.equal(v.estimate(1.5), null)
  assert.deepEqual(
    run(c, v.team, v.policy, 1, true, false, () => {}),
    v.actual(1),
  )
  assert.throws(() => run(c, v.team, v.policy, 0, false, true, () => {}), /固定靶/)
  const unreviewed = v.team.slice()
  unreviewed[0] = { ...unreviewed[0], passive: '99999' }
  assert.equal(expectationPlan(c, unreviewed).mode, 'sample')
})

test('已收录形态与光锥逐个运行，确定队列跨不同随机种子与原期望路径一致', () => {
  const check = (cfg: Config) => {
    const q = examine(cfg)
    const result = q.estimate(3)!
    assert.ok(result && Number.isFinite(result.mean) && result.variance >= 0)
    if (result.mode === 'analytic') {
      for (const k of [0, 11, 73]) {
        near(q.expected(k).total, result.mean)
        const n = q.actual(k).total
        assert.ok(n + 1e-5 >= result.lower! && n <= result.upper! + 1e-5)
      }
    }
  }
  for (const u of chars)
    for (const eidolon of [0, 6]) {
      const cfg = solo(u.id, { eidolon, start: 100, spd: 140 }, { cycles: 2 })
      if (/^[234]\./.test(u.release)) {
        const q = examine(cfg)
        assert.equal(q.plan.mode, 'sample', u.name)
        assert.equal(q.estimate(3), null, u.name)
      } else check(cfg)
    }
  for (const cone of cones) {
    const actor = chars.find((x) => x.path === cone.path && x.id !== '1002')!
    const cfg = solo(
      actor.id,
      { mode: 'gear', cone: cone.id, eidolon: 6, spd: 30, start: 100 },
      { cycles: 2 },
    )
    if (/^[34]\./.test(actor.release) || cone.release.startsWith('4.')) {
      const q = examine(cfg)
      assert.equal(q.plan.mode, 'sample', cone.name)
      assert.equal(q.estimate(3), null, cone.name)
    } else check(cfg)
  }
  for (const x of sets) {
    const slots = x.id.startsWith('3') ? { planar: x.id } : { set1: x.id, set2: x.id }
    const cfg = solo('1102', { mode: 'gear', spd: 30, ...slots })
    if (x.release.startsWith('4.')) assert.equal(examine(cfg).plan.mode, 'sample', x.name)
    else check(cfg)
  }
})

test('最后的赢家保留暴击造成的层数反馈，单人输出时与相同种子的逐场样本均值一致', () => {
  const q = examine(
    solo('1102', { mode: 'gear', spd: 10, cone: '21037', crit: 30, err: 0 }, { cycles: 2 }),
  )
  const n = 48,
    r = q.estimate(n)!
  const actual = Array.from({ length: n }, (_, k) => q.actual(k).total)
  assert.equal(r.mode, 'conditional')
  assert.equal(r.integrated, 0)
  assert.ok(r.sampled > 0)
  near(r.mean, mean(actual))
  near(r.variance, variance(actual))
})
