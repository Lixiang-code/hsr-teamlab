import assert from 'node:assert/strict'
import test from 'node:test'
import { solveBudgets } from '../src/engine/relicFarm'
import {
  blankSpend,
  checkBudget,
  completion,
  poolCounts,
  presets,
  subKeys,
  subRules,
  tableScale,
  type Budget,
  type MainKey,
  type RelicPlan,
  type SubKey,
} from '../src/engine/relicTypes'

const mains: RelicPlan['mains'] = ['crit', 'spd', 'bonus', 'err']
const six: Budget = { total: 6, resin: 0, dice: 0, keys: 0 }
const near = (a: number, b: number, eps = 1e-8) =>
  assert.ok(Math.abs(a - b) < eps, a + ' 与 ' + b + ' 不符')
const orb = 0.09 / 2,
  rope = 0.055 / 2

test('四个隧洞部位和两个位面部位分别抽取。六件恰好集齐只可能为两组各自的排列', () => {
  assert.deepEqual(poolCounts(mains, six), [4, 2])
  const empty = Array.from({ length: 6 }, blankSpend)
  const allOuter = (24 * 0.1 * 0.125) / 4 ** 4
  near(completion(mains, six, empty), allOuter * 2 * orb * rope, 1e-14)
  // 只增加位面件数时，外圈概率不变。三件位面可能为一球一绳加不合格件、两球一绳或一球两绳。
  const seven = { ...six, total: 7, outer: 4 }
  near(
    completion(mains, seven, empty),
    allOuter * (6 * orb * rope * (1 - orb - rope) + 3 * orb * rope * (orb + rope)),
    1e-14,
  )
  empty[5].crafts[0] = 1
  near(completion(mains, six, empty), allOuter * (1 - (1 - orb) ** 2), 1e-14)
  empty[4].crafts[2] = 1
  near(completion(mains, six, empty), allOuter, 1e-14)
})

// 参考算法按抽取次序遍历四个副属性，保留定向的前缀。与生产代码的无序集合实现分开。
function ordered(main: MainKey, forced: SubKey[], visit: (keys: SubKey[], p: number) => void) {
  function step(keys: SubKey[], p: number) {
    if (keys.length === 4) {
      visit(keys, p)
      return
    }
    const options = subKeys.filter((k) => k !== main && !keys.includes(k))
    const total = options.reduce((s, k) => s + subRules[k][0], 0)
    for (const k of options) step([...keys, k], (p * subRules[k][0]) / total)
  }
  step(forced, 1)
}

test('最低预算按整套集齐作条件，六部位的 72 项期望均还原为单件随机副属性', () => {
  const [out] = solveBudgets(mains, { spd: 10, crit: 9, cd: 8 }, [six])
  const all: MainKey[] = ['hp', 'atk', ...mains]
  assert.equal(out.values.length, 6 * subKeys.length)
  all.forEach((main, j) => {
    const wanted = new Float64Array(subKeys.length)
    ordered(main, [], (keys, p) => {
      for (const k of keys) {
        const [, base, step] = subRules[k]
        wanted[subKeys.indexOf(k)] += p * (1 + (4 * 0.8 + 5 * 0.2) / 4) * (base + step)
      }
    })
    wanted.forEach((v, i) => near(out.values[j * subKeys.length + i] / tableScale, v))
  })
})

// 两项同分的双暴总档位分布，或单条速度的十分之一点分布。逐次独立卷积后转为累积概率。
function cdf(tiers: number[], initial: number, hits: number, probability: number) {
  let mass = [1]
  for (let n = 0; n < initial + hits; n++) {
    const chance = n < initial ? 1 : probability
    const next = Array<number>(mass.length + tiers[2]).fill(0)
    mass.forEach((p, i) => {
      next[i] += p * (1 - chance)
      for (const tier of tiers) next[i + tier] += (p * chance) / 3
    })
    mass = next
  }
  let sum = 0
  return mass.map((p) => (sum += p))
}

test('自然充能绳与定向合成逐件竞争，合成不会占用或增加自然掉落预算', () => {
  // 绳上两种暴击词条权重相等。用整数 8、9、10 表示同一个标准词条的三档。
  const byCount = [0, 1, 2].map((n) => [4, 5].map((r) => cdf([8, 9, 10], n, r, n / 4)))
  const modes: SubKey[][] = [[], ['crit'], ['crit', 'cd']]
  const laws = modes.map((forced) => {
    const chance = [0, 0, 0]
    ordered('err', forced, (keys, p) => {
      chance[+keys.includes('crit') + +keys.includes('cd')] += p
    })
    return Array.from({ length: 70 }, (_, x) =>
      chance.reduce((s, p, n) => {
        const [a, b] = byCount[n]
        return s + p * (0.8 * (a[x] ?? 1) + 0.2 * (b[x] ?? 1))
      }, 0),
    )
  })
  const cases = [1, 6, 20].map((resin) => ({ ...six, resin }))
  const results = solveBudgets(mains, { crit: 10, cd: 10 }, cases)
  for (const [i, { spend, values }] of results.entries()) {
    const counts = spend[5].crafts
    if (i === 0) assert.deepEqual(counts, [1, 0, 0])
    if (i === 2) assert.ok(counts[1] && counts[2], '应覆盖单定向与双定向的混合选择')
    const orbCrafted = spend[4].crafts.some(Boolean)
    let expected = 0
    for (let x = 0; x < 70; x++) {
      const better = 1 - laws[0][x]
      // 球未合成时至少有一件自然球，剩余至多一件自然绳。已合成球时两件自然掉落均可为绳。
      const none = orbCrafted
        ? (1 - rope * better) ** 2
        : 1 - (2 * orb * rope * better) / (1 - (1 - orb) ** 2)
      expected += 1 - counts.reduce((p, n, j) => p * laws[j][x] ** n, none)
    }
    const value = (k: SubKey) => values[5 * subKeys.length + subKeys.indexOf(k)] / tableScale
    // 实际属性表的末位存在浮点尾差，保留十进制档位的一百万分之一点容差。
    near(value('crit') * 2 + value('cd'), expected * 0.648, 1e-6)
  }
})

test('一颗重掷只给一件现有胚子，密钥不额外生成一次重掷', () => {
  const results = solveBudgets(
    mains,
    { spd: 10 },
    [0, 1].map((keys) => ({ ...six, dice: 1, keys })),
  )
  let contains = 0
  ordered('err', [], (keys, p) => {
    if (keys.includes('spd')) contains += p
  })
  results.forEach(({ values, spend }, locked) => {
    assert.equal(spend[5].dice, 1)
    let mean = 0
    for (const r of [4, 5]) {
      const original = cdf([20, 23, 26], 1, r, 1 / 4)
      const after = cdf([20, 23, 26], 1, r, locked ? 1 / 3 : 1 / 4)
      mean +=
        (contains * (r === 4 ? 0.8 : 0.2) * original.reduce((v, p, i) => v + 1 - p * after[i], 0)) / 10
    }
    near(values[5 * subKeys.length + subKeys.indexOf('spd')] / tableScale, mean)
  })
})

test('四档预算的尘脂、骰子和密钥均按整套扣减，拒绝越界或分数预算', () => {
  assert.deepEqual(
    presets.map((b) => b.resin),
    [2, 6, 20, 60],
  )
  const results = solveBudgets(mains, { crit: 10, cd: 10 }, presets)
  for (const [j, b] of presets.entries()) {
    const [outer, inner] = poolCounts(mains, b)
    assert.equal(outer + inner, b.total)
    // 四件的主属性稀缺度为 1+1+10+8，两件位面为 100/9+200/11。平分部位与稀缺度权重。
    assert.equal(outer, Math.round((b.total * (4 / 6 + 20 / (20 + 100 / 9 + 200 / 11))) / 2))
    const { spend } = results[j]
    assert.equal(spend.length, 6)
    let cost = 0,
      dice = 0,
      keys = 0
    for (const [slot, s] of spend.entries()) {
      const [a, c, d] = s.crafts
      if (slot < 2) assert.deepEqual(s.crafts, [0, 0, 0])
      assert.ok([...s.crafts, s.dice, s.keys].every((n) => Number.isSafeInteger(n) && n >= 0))
      assert.ok(s.keys <= s.dice)
      cost += a + 2 * c + 5 * d
      dice += s.dice
      keys += s.keys
    }
    assert.deepEqual([cost, dice, keys], [b.resin, b.dice, b.keys])
  }
  for (const patch of [
    { total: 5 },
    { total: 10.5 },
    { total: 1000001 },
    { outer: 3 },
    { outer: 5 },
    { resin: 201 },
    { resin: -1 },
    { dice: 61 },
    { dice: 0.5 },
    { keys: 1 },
  ]) {
    const invalid = { ...six, ...patch }
    assert.equal(checkBudget(invalid), false)
    assert.throws(() => poolCounts(mains, invalid), RangeError)
  }
})
