import { mainStats5Max } from './traces'

// 自动选装允许小幅溢出，暴击判定本身仍封顶 100%。
export const gearCritCap = 100.8
// 已发布的榜单只记录定位、光锥和配速档差，重建时必须沿用当时的选装阈值。
export const boardCritCap = 100

export const subKeys = [
  'hp',
  'atk',
  'def',
  'hpPct',
  'atkPct',
  'defPct',
  'spd',
  'crit',
  'cd',
  'ehr',
  'res',
  'break',
] as const
export type SubKey = (typeof subKeys)[number]
export type MainKey = keyof typeof mainStats5Max
export const slots = ['头部', '手部', '躯干', '脚部', '位面球', '连结绳'] as const
export type RelicPlan = {
  sets: [string, string, string]
  mains: [MainKey, MainKey, MainKey, MainKey]
  weights: Partial<Record<SubKey, number>>
  note: string
  source: string
}
export const grades = ['低', '中', '高', '极高', '作弊'] as const
export type Grade = (typeof grades)[number]
export const budgets = [400, 1200, 4000, 12000] as const
export const mainStats = mainStats5Max
export const statNames: Record<MainKey | SubKey, string> = {
  hp: '固定生命',
  atk: '固定攻击',
  def: '固定防御',
  hpPct: '生命',
  atkPct: '攻击',
  defPct: '防御',
  spd: '速度',
  crit: '暴击率',
  cd: '暴击伤害',
  ehr: '效果命中',
  res: '效果抵抗',
  break: '击破特攻',
  err: '能量恢复效率',
  bonus: '属性伤害',
  heal: '治疗量加成',
}
// 分母为同一套装的同部位五星自然掉落。位面球的 9% 只表示一种属性。
export const mainChances: Partial<Record<MainKey, number>>[] = [
  { hp: 1 },
  { atk: 1 },
  { hpPct: 0.2, atkPct: 0.2, defPct: 0.2, crit: 0.1, cd: 0.1, heal: 0.1, ehr: 0.1 },
  { hpPct: 0.275, atkPct: 0.3, defPct: 0.3, spd: 0.125 },
  { hpPct: 0.125, atkPct: 0.125, defPct: 0.12, bonus: 0.09 },
  { hpPct: 0.275, atkPct: 0.275, defPct: 0.245, break: 0.15, err: 0.055 },
]
export const fourLineRate = 0.2
// StarRailRes 03907e7 五星副词条。以百分数而非小数倍率表示，固定属性保留原单位。
export const subRules: Record<SubKey, readonly [weight: number, base: number, step: number]> = {
  hp: [10, 33.87004, 4.233755],
  atk: [10, 16.935019, 2.116877],
  def: [10, 16.935019, 2.116877],
  hpPct: [10, 3.4560002, 0.43200003],
  atkPct: [10, 3.4560002, 0.43200003],
  defPct: [10, 4.32, 0.54],
  spd: [4, 2, 0.3],
  crit: [6, 2.592, 0.32400002],
  cd: [6, 5.184, 0.64800004],
  ehr: [8, 3.4560002, 0.43200003],
  res: [8, 3.4560002, 0.43200003],
  break: [8, 5.184, 0.64800004],
}
export const maxRoll = (k: SubKey) => subRules[k][1] + 2 * subRules[k][2]
export const mainKeyList = (m: RelicPlan['mains']): MainKey[] => ['hp', 'atk', ...m]
export function chances(slot: number, main: MainKey) {
  const p = mainChances[slot]?.[main]
  if (!p) throw Error('该部位没有此主属性')
  return p
}

export type BudgetGrade = Grade | '自定义'
export const tableScale = 1e9
export const minBudget = 6
export const maxBudget = 1000000
export const resinCosts = [1, 2, 5] as const
export type Budget = { total: number; resin: number; dice: number; keys: number; outer?: number }
export type Spending = { crafts: number[]; dice: number; keys: number }
export type Packed = { values: number[]; spend: Spending[] }
export const presets: Budget[] = budgets.map((total, i) => ({
  total,
  resin: [2, 6, 20, 60][i],
  dice: [0, 1, 3, 6][i],
  keys: [0, 0, 1, 3][i],
}))
export function checkBudget(b: Budget) {
  const ok = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max
  return (
    ok(b.total, minBudget, maxBudget) &&
    ok(b.resin, 0, 200) &&
    ok(b.dice, 0, 60) &&
    ok(b.keys, 0, b.dice) &&
    (b.outer === undefined || ok(b.outer, 4, b.total - 2))
  )
}
// 预算为已经命中目标套装的五星件数。仅两个副本之间分配，不给头、手等单独指定掉落数。
// 一半参考 4:2 部位个数，另一半参考各组综合主属性稀缺度，避免只刷难度最高的一边。
export function poolCounts(mains: RelicPlan['mains'], budget: Budget) {
  if (!checkBudget(budget)) throw RangeError('请检查件数、外圈预算、尘脂和骰子。密钥不能超过骰子。')
  const costs = mainKeyList(mains).map((k, i) => 1 / chances(i, k))
  const outerCost = costs.slice(0, 4).reduce((s, v) => s + v, 0)
  const ratio = outerCost / costs.reduce((s, v) => s + v, 0)
  const outer =
    budget.outer ??
    Math.min(budget.total - 2, Math.max(4, Math.round((budget.total * (2 / 3 + ratio)) / 2)))
  return [outer, budget.total - outer] as const
}
export function chosenSubs(weights: RelicPlan['weights'], main: MainKey, n: number) {
  return subKeys
    .filter((k) => k !== main)
    .sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0) || subRules[a][0] - subRules[b][0])
    .slice(0, n)
}
export const blankSpend = (): Spending => ({ crafts: [0, 0, 0], dice: 0, keys: 0 })

export const pow0 = (q: number, n: number) => (q >= 1 ? 0 : Math.exp(n * Math.log1p(-q)))

// 一个副本内各部位互斥。用容斥求所有未定向部位都至少一次合格的概率。
// q 为本部位出现比指定分更好的概率，组合里漏掉的其他部位另计。
export function inclusion(needs: number[], n: number) {
  const terms = [{ p: 0, sign: 1 }]
  for (const p of needs) {
    const len = terms.length
    for (let i = 0; i < len; i++) terms.push({ p: terms[i].p + p, sign: -terms[i].sign })
  }
  return (q: number) => {
    let mass = 0
    for (const { p, sign } of terms) mass += sign * pow0(p + q, n)
    return mass
  }
}
export function completion(mains: RelicPlan['mains'], budget: Budget, spent: Spending[]) {
  const pools = poolCounts(mains, budget)
  const keys = mainKeyList(mains)
  return pools.reduce((joint, n, g) => {
    const required = keys.flatMap((k, i) =>
      (i < 4 ? 0 : 1) === g && !spent[i].crafts.some(Boolean) ? [chances(i, k) / (g ? 2 : 4)] : [],
    )
    return joint * inclusion(required, n)(0)
  }, 1)
}

// 同一角色在队伍中承担不同职责时，主属性和词条优先级可以完全不同。
export type RolePlan = RelicPlan & {
  key: string
  title: string
  variantOf?: string
  basis?: import('./attributePlans').AttributePlan['basis']
  cones?: import('./coneTypes').ConePlan
  byGrade?: Partial<Record<Grade, Partial<Pick<RelicPlan, 'mains' | 'weights'>>>>
}
