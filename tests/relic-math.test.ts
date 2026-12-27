import test from 'node:test'
import assert from 'node:assert/strict'
import { bestOf, distribution, lines, type Point } from '../src/engine/relicMath'
import { chances, mainChances, subKeys, subRules } from '../src/engine/relicTypes'

function near(actual: number, expected: number, tolerance = 1e-10) {
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' 与 ' + expected + ' 不符')
}
// 单部位参考向量的样本量独立于整套预算。
const budgets = [100, 300, 1000, 3000]
const speed = subKeys.indexOf('spd')
const fixedHP = subKeys.indexOf('hp')

// 对照算法直接枚举四个位置的有序结果，既不使用集合状态，也不调用引擎的抽取逻辑。
// 充能绳与副属性无同名项，12 种都在池中。前两项特意取固定生命和速度。
const directPool = [10, 4, 10, 10, 10, 10, 10, 6, 6, 8, 8, 8]
function membership() {
  const p = [0, 0, 0, 0]
  function next(chosen: number[], remaining: number, probability: number) {
    if (chosen.length === 4) {
      p[Number(chosen.includes(0)) + 2 * Number(chosen.includes(1))] += probability
      return
    }
    for (const [i, w] of directPool.entries())
      if (!chosen.includes(i)) {
        next([...chosen, i], remaining - w, (probability * w) / remaining)
      }
  }
  next([], 100, 1)
  return p
}
const [neither, hpOnly, speedOnly, both] = membership()
const withSpeed = speedOnly + both

test('主属性概率包含七种单属性球，同名副属性退出，固定值和百分比可同时存在', () => {
  for (const [i, table] of mainChances.entries()) {
    const mass = Object.values(table).reduce((total, p) => total + p, 0)
    near(mass + (i === 4 ? 6 * chances(4, 'bonus') : 0), 1)
  }
  near(chances(5, 'err'), 0.055)
  near(chances(4, 'bonus'), 0.09)
  assert.throws(() => chances(2, 'spd'))
  const head = lines('hp')
  assert.equal(head.length, 330)
  assert.ok(head.every((x) => !x.keys.includes('hp') && new Set(x.keys).size === 4))
  assert.ok(head.some((x) => x.keys.includes('hpPct')))
  const rope = lines('err')
  assert.equal(rope.length, 495)
  near(neither + hpOnly + speedOnly + both, 1)
  near(withSpeed, 0.17481627367669)
  near(
    rope.filter((x) => x.keys.includes('spd')).reduce((s, x) => s + x.mass, 0),
    withSpeed,
  )
})

test('两件、四分之一主属性命中率、等概率优劣：至少一件合格 7/16，条件优质率 15/28', () => {
  const point = (v: number): Point => {
    const moments = new Float64Array(subKeys.length)
    moments[speed] = v / 2
    return { mass: 0.5, moments, score: v * 130, four: 0 }
  }
  const b = bestOf([point(1), point(0)], 0.25, 2)
  near(b.success, 7 / 16)
  near(b.score, 15 / 28)
  near(b.values[speed], 15 / 28)
})

test('只抽一件时评分不影响属性，三词条与四词条合计平均强化量为 8.2 次', () => {
  for (const main of ['crit', 'hp', 'atk', 'spd', 'err'] as const) {
    const dist = distribution(main, { spd: 7, crit: 10, cd: 9, hpPct: 7, ehr: 3 })
    const x = bestOf(dist, 0.055, 1)
    near(x.success, 0.055)
    near(x.four, 0.2)
    const count = x.values.reduce(
      (v, p, i) => v + p / (subRules[subKeys[i]][1] + subRules[subKeys[i]][2]),
      0,
    )
    near(count, 8.2)
    if (main === 'err') near(x.values[speed], ((withSpeed * 8.2) / 4) * 2.3)
    else near(x.values[subKeys.indexOf(main)], 0)
  }
})

test('同分时按原组合权重计算，固定生命和速度不会被等概率平分', () => {
  const dist = distribution('err', { hp: 10, spd: 10 })
  // 单次满档为 10 分。两次最低档相加仍高于 10 分，因此此格中恰有一条有用属性，且从未被追加强化。
  const single = dist.find((x) => x.score === 10 * 130)!
  const miss = (0.8 * 0.75 ** 4 + 0.2 * 0.75 ** 5) / 3
  near(single.mass, (hpOnly + speedOnly) * miss)
  near(single.moments[fixedHP], hpOnly * miss * 42.33755)
  near(single.moments[speed], speedOnly * miss * 2.6)
  near(single.four, ((hpOnly + speedOnly) * 0.2 * 0.75 ** 5) / 3)
  assert.ok(hpOnly > speedOnly)
})

function choose(n: number, k: number): number {
  return k === 0 ? 1 : (n * choose(n - 1, k - 1)) / k
}
// 固定胚子已有速度。强化命中次数服从二项分布，命中后的低、中、高档次数服从三项分布。
// 单独记录普通重掷和密钥重掷的离散分布，速度用十分之一点作整数单位。
function fixedSpeedLaw(r: number, blocked: boolean) {
  const mass = new Map<number, number>()
  const p = blocked ? 1 / 3 : 1 / 4
  for (let n = 1; n <= r + 1; n++) {
    const rolls = choose(r, n - 1) * p ** (n - 1) * (1 - p) ** (r + 1 - n)
    for (let low = 0; low <= n; low++)
      for (let mid = 0; mid <= n - low; mid++) {
        const high = n - low - mid
        const ratio = choose(n, high) * choose(n - high, mid) * 3 ** -n
        const key = 20 * low + 23 * mid + 26 * high
        mass.set(key, (mass.get(key) ?? 0) + rolls * ratio)
      }
  }
  return new Map([...mass].sort(([a], [b]) => a - b))
}
function speedDistribution() {
  const mass = new Map([[0, 1 - withSpeed]])
  for (const r of [4, 5])
    for (const [key, p] of fixedSpeedLaw(r, false)) {
      mass.set(key, (mass.get(key) ?? 0) + withSpeed * (r === 4 ? 0.8 : 0.2) * p)
    }
  return mass
}
test('只追速度的充能绳，完整分布和四档最高值期望与二项、三项分布独立对照一致', () => {
  const expected = speedDistribution()
  const dist = distribution('err', { spd: 10 })
  assert.equal(dist.length, expected.size)
  for (const x of dist) near(x.mass, expected.get(x.score / 50)!)
  near(dist[0].mass, (withSpeed * 0.2 * 0.25 ** 5) / 3 ** 6, 1e-17)
  near(dist[0].moments[speed] / dist[0].mass, 15.6)
  const reference = [3.27606021242, 5.94112539182, 8.07428193781, 9.43127677463]
  for (const [i, n] of budgets.entries()) {
    let value = 0,
      cdf = 1
    for (const [key, p] of [...expected].sort(([a], [b]) => b - a)) {
      value += (key / 10) * (cdf ** n - (cdf - 0.055 * p) ** n)
      cdf -= 0.055 * p
    }
    const b = bestOf(dist, 0.055, n)
    near(b.success, 1 - 0.945 ** n)
    near(b.values[speed], value / (1 - 0.945 ** n))
    near(b.values[speed], reference[i])
    near(b.score, (b.values[speed] * 10) / 2.6)
  }
})

test('极稀有的高分支仍保留非零概率，主属性与唯一有效副属性同名时得分为零', () => {
  const better = new Float64Array(subKeys.length)
  better[speed] = 1e-17
  const rare = bestOf(
    [
      { mass: 1e-17, score: 130, moments: better, four: 0 },
      { mass: 1 - 1e-17, score: 0, moments: new Float64Array(subKeys.length), four: 0 },
    ],
    1,
    3000,
  )
  near(rare.values[speed], 3e-14, 1e-25)
  const locked = bestOf(distribution('spd', { spd: 10 }), 0.125, 3000)
  near(locked.score, 0)
  near(locked.values[speed], 0)
  near(locked.four, 0.2)
})

test('定向只锁定类型，随机余项先排除同名主属性和已锁定项，再按剩余权重逐次抽取', () => {
  const one = lines('crit', ['spd'])
  assert.equal(one.length, 120)
  assert.ok(one.every((q) => q.keys.includes('spd') && !q.keys.includes('crit')))
  near(
    one.reduce((s, q) => s + q.mass, 0),
    1,
  )
  // 先扣掉暴击率 6 与速度 4，固定生命、攻击、防御三项均为 10，可能次序共六种。
  const sample = one.find(
    (q) => q.keys.includes('hp') && q.keys.includes('atk') && q.keys.includes('def'),
  )!
  near(sample.mass, 6 * (10 / 90) * (10 / 80) * (10 / 70))
  const two = lines('err', ['spd', 'cd'])
  assert.equal(two.length, 45)
  assert.ok(two.every((q) => q.keys.includes('spd') && q.keys.includes('cd')))
  near(
    two.reduce((s, q) => s + q.mass, 0),
    1,
  )
  const pair = two.find((q) => q.keys.includes('crit') && q.keys.includes('defPct'))!
  near(pair.mass, (6 / 90) * (10 / 84) + (10 / 90) * (6 / 80))
  assert.deepEqual(two, lines('err', ['cd', 'spd']))
  assert.throws(() => lines('crit', ['crit']))
  assert.throws(() => lines('err', ['spd', 'spd']))
  assert.throws(() => lines('err', ['spd', 'crit', 'cd']))
})

function speedAfterDice(dice: number, locked: number) {
  let total = 0
  // 同一胚子的出厂三条或四条保持不变。在每种条件下，原件、普通骰和密钥骰的最大值分布为各自累积分布之积。
  for (const r of [4, 5]) {
    const raw = fixedSpeedLaw(r, false),
      fixed = fixedSpeedLaw(r, true)
    let normal = 0,
      blocked = 0,
      previous = 0
    for (const [key, mass] of raw) {
      normal += mass
      blocked += fixed.get(key)!
      const cdf = normal ** (1 + dice - locked) * blocked ** locked
      total += (r === 4 ? 0.8 : 0.2) * (key / 10) * (cdf - previous)
      previous = cdf
    }
    near(previous, 1)
  }
  return total
}

test('单件强制速度，原件与普通、密钥和混合重掷逐一保优，三条与四条不互换', () => {
  const d0 = distribution('err', { spd: 10 }, ['spd'])
  const zero = bestOf(d0, 1, 1)
  near(zero.values[speed], 4.715)
  for (const [dice, locked] of [
    [1, 0],
    [1, 1],
    [2, 1],
    [4, 2],
    [7, 7],
    [60, 24],
  ]) {
    const d = distribution('err', { spd: 10 }, ['spd'], dice, locked)
    const outcome = bestOf(d, 1, 1)
    near(outcome.values[speed], speedAfterDice(dice, locked))
    near(outcome.four, 0.2)
    // 分数键是使用骰子前的原件分数。重掷只能改变每个格子里的期望面板。
    assert.equal(d.length, d0.length)
    d.forEach((q, j) => {
      assert.equal(q.score, d0[j].score)
      near(q.mass, d0[j].mass, 1e-13)
      near(q.four, d0[j].four, 1e-13)
      assert.ok(q.moments[speed] >= d0[j].moments[speed] - 1e-13)
    })
  }
})

test('密钥不改四种副属性，不移除被屏蔽项的初始数值，重掷低于或等于原件时保留原件', () => {
  // 固定生命排在零权重属性的第一位，密钥阻止它被追加强化。双重枚举原件和一次密钥重掷，独立计算各原分格。
  const dist = distribution('err', { spd: 10 }, ['hp', 'spd'], 1, 1)
  const meanHP = 33.87004 + 4.233755
  const ref = new Map<number, { spd: number; hp: number }>()
  for (const r of [4, 5]) {
    const fresh = fixedSpeedLaw(r, true)
    for (const [old, p] of fixedSpeedLaw(r, false)) {
      const result = ref.get(old) ?? { spd: 0, hp: 0 }
      // 得分 2.0–2.6 只可能有一次初始速度。此处也覆盖初始速度档位会重掷的边界。
      const oldHits = Array.from({ length: r + 1 }, (_, i) => i).find(
        (h) => old >= 20 * (h + 1) && old <= 26 * (h + 1) && (old - 20 * (h + 1)) % 3 === 0,
      )!
      assert.ok(oldHits !== undefined)
      for (const [newValue, q] of fresh) {
        const share = (r === 4 ? 0.8 : 0.2) * p * q
        result.spd += (share * Math.max(old, newValue)) / 10
        // 在普通原件中，未落在速度上的强化均分给余下三种；新件被屏蔽项保留一条初始值。
        result.hp += share * meanHP * (old >= newValue ? 1 + (r - oldHits) / 3 : 1)
      }
      ref.set(old, result)
    }
  }
  for (const row of dist) {
    const v = ref.get(row.score / 50)!
    near(row.moments[speed], v.spd)
    near(row.moments[fixedHP], v.hp)
  }
  const best = bestOf(dist, 1, 1)
  near(best.values[speed], speedAfterDice(1, 1))
  near(best.values[fixedHP], 52.58625600349)
})

test('没有速度类型的原件不可用骰子换出速度，骰子数量和干涉密钥数量须合法', () => {
  const d = distribution('err', { spd: 10 }, [], 3, 1)
  near(bestOf(d, 1, 1).values[speed], withSpeed * speedAfterDice(3, 1))
  assert.ok(d.some((q) => q.score === 0 && q.mass > 0 && q.moments[speed] === 0))
  for (const [dice, keys] of [
    [0, 1],
    [2, 3],
    [-1, 0],
    [1, -1],
    [1.5, 1],
    [2, 0.5],
  ]) {
    assert.throws(() => distribution('err', { spd: 10 }, [], dice, keys))
  }
})

test('两件定向充能绳只重掷原分较高的一件，同分先保留先到的原件', () => {
  // 枚举两件原始速度、各自的出厂词条数以及仅一次胜者重掷。
  const originals = [4, 5].flatMap((r) =>
    [...fixedSpeedLaw(r, false)].map(([v, p]) => ({
      r,
      v,
      p: p * (r === 4 ? 0.8 : 0.2),
    })),
  )
  const chancesByCount = [fixedSpeedLaw(4, true), fixedSpeedLaw(5, true)]
  let speedMean = 0,
    four = 0
  for (const a of originals)
    for (const b of originals) {
      const best = a.v >= b.v ? a : b
      const prob = a.p * b.p
      if (best.r === 5) four += prob
      for (const [re, p] of chancesByCount[best.r - 4])
        speedMean += (prob * p * Math.max(best.v, re)) / 10
    }
  const selected = bestOf(distribution('err', { spd: 10 }, ['spd'], 1, 1), 1, 2)
  near(selected.values[speed], speedMean)
  near(selected.four, four)
  assert.ok(four > 0.2)
})
