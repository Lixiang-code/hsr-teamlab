import type { ObserveCrit } from './hits'
import { inDamageWindow } from './math'
import type { Config, Unit } from './model'
import type { Policy } from './strategy'
import { run } from './rotation'

export type ExpectationPlan = {
  mode: 'analytic' | 'conditional' | 'sample'
  reasons: string[]
}

type Moments = { mean: number; variance: number }
type DamageMoments = Moments & {
  sd: number
  /** 只有完全确定的行动队列才给出单场伤害的理论取值上下界。 */
  lower: number | null
  upper: number | null
  /** 均值估计的标准误。 */
  meanSE: number
}
export type DamageExpectation = DamageMoments & {
  mode: 'analytic' | 'conditional'
  runs: number
  damage300: DamageMoments
  by: Moments[]
  reasons: string[]
  /** 所有路径中已解析与保留实抽的随机暴击段数。必暴与必不暴不计入。 */
  integrated: number
  sampled: number
}

// 限定已核对过固定靶代码路径的形态和装备。新增版本须先检查触发条件，再开放求期望。
const reviewed = new Set([
  '1001',
  '1002',
  '1003',
  '1004',
  '1005',
  '1006',
  '1008',
  '1009',
  '1013',
  '1101',
  '1102',
  '1103',
  '1104',
  '1105',
  '1106',
  '1107',
  '1108',
  '1109',
  '1110',
  '1111',
  '1112',
  '1201',
  '1202',
  '1203',
  '1204',
  '1205',
  '1206',
  '1207',
  '1208',
  '1209',
  '1210',
  '1211',
  '1212',
  '1213',
  '1214',
  '1215',
  '1217',
  '1302',
  '1303',
  '1305',
  '8001',
  '8003',
])
const reviewedCone =
  /^(?:200(?:[01]\d|2[0-2])|210(?:[0-3]\d|[45][0-8]|6[0-2])|2200[0-6]|230(?:[0-4]\d|5[0-2])|2400[0-5])$/
const reviewedSet = /^(?:10[1-9]|11\d|12[0-8])$/
const reviewedPlanar = /^(?:30[1-9]|31\d|32[0-4])$/
const randomEquipment: Record<string, string> = {
  '21015': '决心如汗珠般闪耀可能随机施加减防',
  '21021': '等价交换随机选择回能队友',
  '21032': '镂月裁云之意随机切换全队增益',
  '23007': '雨一直下可能随机施加易伤',
  '23012': '如泥酣眠会根据未暴击结果改变后续暴击率',
  '21037': '最后的赢家会根据本段暴击结果改变后续暴击伤害',
  '23023': '命运从未公平的追击易伤可能被抵抗',
  '23029': '那无数个春天需要独立判定卸甲和穷寇',
  '21061': '假日浴场大冒险按敌方抵抗判定易伤',
  '23043': '谎言在风中飘扬按各目标独立判定减防',
  '23047': '海洋为何而歌施加魂迷需要独立判定',
}

/** 只检查固定靶下会实际走到的逻辑。真实敌人一律交回原引擎。 */
export function expectationPlan(cfg: Config, team: readonly Unit[]): ExpectationPlan {
  if (cfg.encounter)
    return { mode: 'sample', reasons: ['实战含生命截断、击破、击杀或受击，使用逐场推演'] }
  if (
    team.length !== 4 ||
    team.length !== cfg.team.length ||
    new Set(team.map((u) => u.id)).size !== team.length
  )
    return { mode: 'sample', reasons: ['队伍不满足固定靶四人独立判定条件'] }
  const reasons = new Set<string>()
  for (const [i, u] of team.entries()) {
    if (/^[234]\./.test(u.c.release))
      return {
        mode: 'sample',
        reasons: ['2.x 至 4.x 角色的攻击、资源或负面反馈尚未逐项审查，使用逐场推演'],
      }
    if (
      u.id !== cfg.team[i]?.id ||
      !reviewed.has(u.id) ||
      (u.passive && !reviewedCone.test(u.passive)) ||
      (u.mode === 'gear' &&
        ((u.set1 && !reviewedSet.test(u.set1)) ||
          (u.set2 && !reviewedSet.test(u.set2)) ||
          (u.planar && !reviewedPlanar.test(u.planar))))
    ) {
      return { mode: 'sample', reasons: ['存在尚未审查随机反馈的角色或装备'] }
    }
    if (u.id === '1002') reasons.add('丹恒的战技暴击影响减速，攻击后还可能随机加速')
    if (u.id === '1201') reasons.add('青雀摸牌和强化状态需要实抽')
    if (u.id === '1101' && (u.eidolon ?? 0) >= 1) reasons.add('布洛妮娅一魂可能返还战技点')
    if (u.id === '1106' && cfg.enemyRes > 0) reasons.add('佩拉的减防可能被抵抗')
    if (randomEquipment[u.passive]) reasons.add(randomEquipment[u.passive])
  }
  return { mode: reasons.size ? 'conditional' : 'analytic', reasons: [...reasons] }
}

type Row = { actual: number; mean: number; variance: number; low: number; high: number }
const fresh = (): Row => ({ actual: 0, mean: 0, variance: 0, low: 0, high: 0 })
function reset(row: Row) {
  row.actual = row.mean = row.variance = row.low = row.high = 0
}
function add(row: Row, damage: number, mean: number, variance: number, low: number, high: number) {
  row.actual += damage
  row.mean += mean
  row.variance += variance
  row.low += low
  row.high += high
}
const same = (a: number, b: number) =>
  Number.isFinite(a) &&
  Number.isFinite(b) &&
  Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

// 用稳定的在线算法累计路径均值的样本方差，另求路径内的条件方差均值。
class Across {
  mean = 0
  private m2 = 0
  private within = 0
  update(n: number, mean: number, variance: number) {
    const gap = mean - this.mean
    this.mean += gap / n
    this.m2 += gap * (mean - this.mean)
    this.within += (variance - this.within) / n
  }
  between(n: number) {
    return n > 1 ? Math.max(0, this.m2 / (n - 1)) : 0
  }
  result(n: number): Moments {
    return { mean: this.mean, variance: this.within + this.between(n) }
  }
}

/**
 * 走原来的实际战斗路径，只在观测端积分掉不反馈的暴击。
 * 空结果表示应继续逐场抽样，绝不能把未计算的方差当作零。
 */
export function damageExpectation(
  cfg: Config,
  team: Unit[],
  policy: Policy,
  states = 1,
  start = 0,
  collect?: { rows: Float64Array; guard?: () => void },
): DamageExpectation | null {
  const plan = expectationPlan(cfg, team)
  if (
    plan.mode === 'sample' ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(states) ||
    states < 1 ||
    states > 10000 ||
    !Number.isSafeInteger(start + states)
  )
    return null
  if (!collect && plan.mode === 'conditional' && states < 2) return null
  const runs = plan.mode === 'analytic' ? 1 : states
  const owners = team.map(() => new Across()),
    all = new Across(),
    across300 = new Across()
  let integrated = 0,
    sampled = 0,
    lower = 0,
    upper = 0
  const rows = team.map(fresh),
    window = fresh()
  let invalid = false
  const observe: ObserveCrit = (i, damage, rate, cd, crit, feedback, av) => {
    const row = rows[i]
    if (
      !row ||
      !Number.isFinite(av) ||
      !Number.isFinite(damage) ||
      !Number.isFinite(rate) ||
      !Number.isFinite(cd) ||
      damage < 0 ||
      rate < 0 ||
      rate > 1 ||
      cd < 0 ||
      (rate === 1 && !crit) ||
      (rate === 0 && crit)
    ) {
      invalid = true
      return
    }
    // 如泥酣眠和最后的赢家会把本段暴击结果带入后续段。装备者的全部随机暴击保留实抽。
    const random = rate > 0 && rate < 1
    const keep = random && (feedback || team[i].passive === '23012' || team[i].passive === '21037')
    if (keep) sampled++
    const within300 = inDamageWindow(av)
    if (!random || keep || !cd || !damage) {
      add(row, damage, damage, 0, damage, damage)
      if (within300) add(window, damage, damage, 0, damage, damage)
      return
    }
    integrated++
    const scale = cd / 100
    const base = crit ? damage / (1 + scale) : damage
    const increment = base * scale
    const mean = base + rate * increment,
      variance = rate * (1 - rate) * increment * increment,
      high = base + increment
    add(row, damage, mean, variance, base, high)
    if (within300) add(window, damage, mean, variance, base, high)
  }
  for (let n = 1; n <= runs; n++) {
    collect?.guard?.()
    for (const row of rows) reset(row)
    reset(window)
    const result = run(cfg, team, policy, start + n - 1, false, false, observe, collect?.guard)
    if (invalid || result.combat || (plan.mode === 'analytic' && sampled)) return null
    let actual = 0,
      mean = 0,
      variance = 0
    for (const [i, row] of rows.entries()) {
      // 以后若有新增伤害入口未接入观测器，宁可走原抽样，也不漏掉伤害和协方差。
      if (!same(row.actual, result.units[i].damage)) return null
      owners[i].update(n, row.mean, row.variance)
      actual += row.actual
      mean += row.mean
      variance += row.variance
      if (n === 1) {
        lower += row.low
        upper += row.high
      }
    }
    if (
      !same(actual, result.total) ||
      !same(window.actual, result.damage300) ||
      !Number.isFinite(mean) ||
      !Number.isFinite(variance) ||
      !Number.isFinite(window.mean) ||
      !Number.isFinite(window.variance)
    )
      return null
    // 路径之间通过全队均值直接求方差，保留不同队员受共同随机状态影响的相关性。
    if (collect) {
      const data = collect.rows
      let p = (n - 1) * conditionalStride
      for (const x of rows) {
        data[p++] = x.mean
        data[p++] = x.variance
      }
      data[p++] = mean
      data[p++] = variance
      data[p++] = window.mean
      data[p++] = window.variance
      data[p++] = integrated
      data[p] = sampled
    }
    all.update(n, mean, variance)
    across300.update(n, window.mean, window.variance)
  }
  const stats = all.result(runs)
  const stats300 = across300.result(runs)
  return {
    ...stats,
    mode: plan.mode,
    runs,
    sd: Math.sqrt(stats.variance),
    lower: plan.mode === 'analytic' ? lower : null,
    upper: plan.mode === 'analytic' ? upper : null,
    meanSE: Math.sqrt(all.between(runs) / runs),
    damage300: {
      ...stats300,
      sd: Math.sqrt(stats300.variance),
      lower: plan.mode === 'analytic' ? window.low : null,
      upper: plan.mode === 'analytic' ? window.high : null,
      meanSE: Math.sqrt(across300.between(runs) / runs),
    },
    by: owners.map((x) => x.result(runs)),
    reasons: plan.reasons,
    integrated,
    sampled,
  }
}

/** 解析路径下由切比雪夫不等式保证的单场覆盖区间，不是分位数或均值置信区间。 */
export function damageInterval(result: DamageExpectation, coverage = 0.9) {
  if (result.lower === null || result.upper === null || !(coverage > 0 && coverage < 1)) return null
  const radius = result.sd / Math.sqrt(1 - coverage)
  return {
    coverage,
    lower: Math.max(result.lower, result.mean - radius),
    upper: Math.min(result.upper, result.mean + radius),
  }
}

// 条件期望的各条路径独立抽取，再按全局编号合并。顺序更新沿用单线程 Across，不平均各块标准差。
export const conditionalStride = 14
export function mergeConditional(blocks: Float64Array[], reasons: string[]): DamageExpectation {
  const all = new Across(),
    front = new Across(),
    owners = Array.from({ length: 4 }, () => new Across())
  let runs = 0,
    integrated = 0,
    sampled = 0
  for (const rows of blocks) {
    if (!rows.length || rows.length % conditionalStride) throw Error('条件期望样本不完整')
    for (let p = 0; p < rows.length; p += conditionalStride) {
      runs++
      for (let j = 0; j < 4; j++) owners[j].update(runs, rows[p + j * 2], rows[p + j * 2 + 1])
      all.update(runs, rows[p + 8], rows[p + 9])
      front.update(runs, rows[p + 10], rows[p + 11])
    }
    integrated += rows[rows.length - 2]
    sampled += rows[rows.length - 1]
  }
  function finish(layer: Across) {
    const v = layer.result(runs)
    return {
      ...v,
      sd: Math.sqrt(v.variance),
      lower: null,
      upper: null,
      meanSE: Math.sqrt(layer.between(runs) / runs),
    }
  }
  return {
    ...finish(all),
    mode: 'conditional',
    runs,
    damage300: finish(front),
    by: owners.map((o) => o.result(runs)),
    reasons,
    integrated,
    sampled,
  }
}
