export { completion } from './relicTypes'
import {
  inclusion,
  pow0,
  blankSpend,
  chances,
  chosenSubs,
  mainKeyList,
  poolCounts,
  resinCosts,
  subKeys,
  tableScale,
  type Budget,
  type MainKey,
  type Packed,
  type RelicPlan,
  type Spending,
} from './relicTypes'
import { distribution, clearMathCache, type Point } from './relicMath'
type Weights = RelicPlan['weights']
type Profile = {
  main: MainKey
  probability: number
  forced: ReturnType<typeof chosenSubs>[]
  grids: Point[][]
}
const family = (slot: number) => (slot < 4 ? 0 : 1)
const baseValue = 130 * 100
function profile(
  k: MainKey,
  slot: number,
  weights: Weights,
  resin: number,
  dist: typeof distribution,
): Profile {
  const forced = [[] as ReturnType<typeof chosenSubs>]
  if (slot > 1)
    for (const count of [1, 2])
      if (resin >= resinCosts[count]) forced.push(chosenSubs(weights, k, count))
  const grids = forced.map((x) => dist(k, weights, x))
  return { main: k, probability: chances(slot, k) / (slot < 4 ? 4 : 2), forced, grids }
}
// 分配时先计算“再合成一件”带来的期望边际收益。主属性合格按约十个满档词条计入，缺件计零。
// 在原始评分的所有断点上积分，目标件已有好副词条时，重复定向的收益会自动降低。
function offer(p: Profile, n: number, spend: Spending) {
  const base = p.grids[0]
  const scores = base.map((x, i) => x.score - (base[i + 1]?.score ?? -baseValue))
  const cdfs = p.grids.map((d) => {
    let above = 0,
      i = 0
    return Float64Array.from(base, (t) => {
      while (i < d.length && d[i].score >= t.score) above += d[i++].mass
      return Math.max(0, 1 - above)
    })
  })
  const pending = Float64Array.from(scores, (gap, j) => gap * pow0((1 - cdfs[0][j]) * p.probability, n))
  const gains: number[] = []
  return {
    costEffect(k: number) {
      if (gains[k] !== undefined) return gains[k]
      let gain = 0
      for (let i = 0; i < pending.length; i++) gain += pending[i] * (1 - cdfs[k][i])
      return (gains[k] = gain / resinCosts[k])
    },
    take(k: number) {
      gains.length = 0
      spend.crafts[k]++
      for (let i = 0; i < pending.length; i++) pending[i] *= cdfs[k][i]
    },
  }
}
function choose(profiles: Profile[], counts: readonly number[], budget: Budget) {
  const spent = profiles.map(blankSpend)
  if (budget.resin) {
    const offers = profiles.map((p, j) => (j < 2 ? null : offer(p, counts[family(j)], spent[j])))
    let left = budget.resin
    while (left) {
      let best = -1,
        slot = 2,
        kind = 0
      for (let j = 2; j < 6; j++)
        for (let k = 0; k <= 2 && resinCosts[k] <= left; k++) {
          const gain = offers[j]!.costEffect(k)
          if (gain > best) {
            best = gain
            slot = j
            kind = k
          }
        }
      offers[slot]!.take(kind)
      left -= resinCosts[kind]
    }
  }
  // 一颗骰子只能交给一件。优先合格候选较少、且有定向底子的部位，第二颗起降低该部位的优先度。
  const pressure = profiles.map((p, j) => {
    const [basic, one, two] = spent[j].crafts
    return (
      (two ? 1.35 : one ? 1.15 : 1) / Math.sqrt(counts[family(j)] * p.probability + basic + one + two)
    )
  })
  for (let i = 0; i < budget.dice; i++) {
    let best = -1,
      slot = 0
    for (let j = 0; j < 6; j++) {
      const score = pressure[j] / (1 + spent[j].dice)
      if (score > best) {
        best = score
        slot = j
      }
    }
    spent[slot].dice++
    if (i < budget.keys) spent[slot].keys++
  }
  return spent
}

// 分数从高至低。不同获取方式同分时保留旧件，组内同分按各自原概率分配。
// 先依原始分数选出一件，再用该分数对应的重掷后一阶矩。所有骰子共享此件的词条类型、初始条数。
function winner(
  p: Profile,
  weights: Weights,
  n: number,
  spend: Spending,
  required: number[],
  dist: typeof distribution,
) {
  const natural = inclusion(required, n)
  const group = [n, ...spend.crafts]
  const kernels = new Map<number, Point[]>()
  const sources = group.flatMap((count, i) => {
    if (!count) return []
    const type = Math.max(0, i - 1)
    if (!kernels.has(type))
      kernels.set(
        type,
        spend.dice ? dist(p.main, weights, p.forced[type], spend.dice, spend.keys) : p.grids[type],
      )
    return [
      {
        d: kernels.get(type)!,
        idx: 0,
        above: 0,
        cdf: i === 0 ? natural(0) : 1,
        calc: i === 0 ? (x: number) => natural(p.probability * x) : (x: number) => pow0(x, count),
      },
    ]
  })
  const values = new Float64Array(subKeys.length)
  let weight = 0
  for (const { score } of p.grids[0]) {
    for (const s of sources) {
      const t = s.d[s.idx]
      if (t?.score !== score) continue
      s.idx++
      const next = s.calc((s.above += t.mass))
      let mass = Math.max(0, s.cdf - next)
      s.cdf = next
      if (!mass) continue
      for (const other of sources) if (other !== s) mass *= other.cdf
      weight += mass
      const ratio = mass / t.mass
      for (let j = 0; j < values.length; j++) values[j] += t.moments[j] * ratio
    }
  }
  const valid = spend.crafts.some(Boolean) ? natural(0) : natural(0) - natural(p.probability)
  if (!(weight > 0) || Math.abs(weight - valid) > 1e-8) throw Error('整套概率归一化异常')
  return Array.from(values, (v) => Math.round((tableScale * v) / weight))
}
export function solveBudgets(
  mains: RelicPlan['mains'],
  weights: Weights,
  budgets: readonly Budget[],
  dist: typeof distribution = distribution,
): Packed[] {
  if (dist === distribution) clearMathCache()
  const profiles = mainKeyList(mains).map((k, j) =>
    profile(k, j, weights, Math.max(0, ...budgets.map((b) => b.resin)), dist),
  )
  const result = budgets.map((budget) => {
    const counts = poolCounts(mains, budget)
    const spend = choose(profiles, counts, budget)
    const values = profiles.flatMap((p, j) => {
      const g = family(j)
      const required = profiles.flatMap((r, k) =>
        family(k) === g && k !== j && !spend[k].crafts.some(Boolean) ? [r.probability] : [],
      )
      return winner(p, weights, counts[g], spend[j], required, dist)
    })
    return { spend, values }
  })
  if (dist === distribution) clearMathCache()
  return result
}

// 每个编辑线程只保留最近一套权重。完整概率分布可复用，套装预算分摊和边际收益仍逐次计算。
export function createRelicSession() {
  const grids = new Map<string, Point[]>()
  let profile = ''
  const dist: typeof distribution = (main, weights, forced = [], dice = 0, locked = 0) => {
    // 充能、治疗和增伤不与副属性重名，对应同一副属性池。主属性概率由部位单独处理。
    const excluded = subKeys.find((k) => k === main) ?? ''
    const key = [excluded, forced.join('/'), dice, locked].join('|')
    const old = grids.get(key)
    if (old) return old
    if (grids.size >= 32) grids.delete(grids.keys().next().value!)
    const data = distribution(main, weights, forced, dice, locked)
    grids.set(key, data)
    return data
  }
  return (mains: RelicPlan['mains'], weights: Weights, budget: Budget) => {
    const stamp = subKeys.map((k) => weights[k] ?? 0).join('/')
    if (stamp !== profile) {
      clearMathCache()
      grids.clear()
      profile = stamp
    }
    return solveBudgets(mains, weights, [budget], dist)[0]
  }
}
