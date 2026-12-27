import { createOutcome } from './outcome'
import { emptyKingBalance, kingStage, kingFields } from './challengeKing'
import { damageTagKeys, emptyDamageTags } from './damageTags'
import { unpack, width, type PreparedBatch, type ChosenPolicy } from './samples'
import { analysisConfigs, scoreHall } from './hall'
import { resolve, version, type Config, type Query, type Unit } from './model'
import { optimize, run } from './rotation'
import { scanComparison, scanPair, type SweepPiece } from './sweep'
export type { PairCell, PairResult, ScanPoint } from './sweep'

export function stats(xs: number[]) {
  const n = xs.length,
    mean = xs.reduce((s, x) => s + x, 0) / n
  const sd = n > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0
  const sorted = [...xs].sort((a, b) => a - b)
  function percentile(q: number) {
    const index = q * (n - 1),
      i = Math.floor(index)
    return sorted[i] + (index - i) * (sorted[Math.min(i + 1, n - 1)] - sorted[i])
  }
  return {
    n,
    mean,
    sd,
    ci: n < 2 ? null : (1.96 * sd) / Math.sqrt(n),
    p05: percentile(0.05),
    median: percentile(0.5),
    p95: percentile(0.95),
    min: sorted[0],
    max: sorted[n - 1],
  }
}
// 所有统计共用同一套累加逻辑。浏览器批量从第 0 场起只保留数字，首场也不生成时间线。
function aggregate(
  cfg: Config,
  team: Unit[],
  policy: ChosenPolicy,
  prepared: PreparedBatch | undefined,
  collectRounds: boolean,
  first?: ReturnType<typeof run>,
) {
  if (prepared && prepared.rows.length !== cfg.samples * width(cfg)) throw Error('样本表长度不符')
  const points: number[] = []
  const outcomes: (number | null)[] = []
  const rounds: { cycles: number; won: boolean; alive: boolean }[] = []
  const totals: number[] = [],
    totals300: number[] = [],
    by = team.map(() => ({ turns: 0, ults: 0, damage: 0 }))
  const kingBalance = kingStage(cfg.encounter?.challenge) ? emptyKingBalance() : undefined
  const results = createOutcome(cfg)
  const combat = {
    winRate: 0,
    aliveRate: 0,
    breakRate: 0,
    clearAV: 0,
    breakAV: 0,
    taken: 0,
    healed: 0,
    kills: 0,
    direct: 0,
    breakDamage: 0,
    follow: 0,
    dot: 0,
    chain: 0,
    turbulence: 0,
    damageTags: emptyDamageTags(),
    damageTags300: emptyDamageTags(),
    meanCycles: 0,
    wipeRate: 0,
  }
  const waves = cfg.encounter?.waves?.map(() => ({
    seen: 0,
    clears: 0,
    duration: 0,
    damage: 0,
    kills: 0,
    attacks: 0,
  }))
  const perTarget = cfg.encounter?.enemies?.map(() => ({
    damage: 0,
    turns: 0,
    kills: 0,
    breaks: 0,
    breakTime: 0,
    clearTime: 0,
  }))
  for (let sample = 0; sample < cfg.samples; sample++) {
    const v =
      sample === 0 && first
        ? first
        : prepared
          ? unpack(cfg, prepared.rows, sample)
          : run(cfg, team, policy, sample, false)
    totals.push(v.total)
    totals300.push(v.damage300)
    if (v.combat) {
      const c = v.combat
      if (c.stageScore !== undefined) points.push(c.stageScore)
      outcomes.push(c.clearAV)
      results?.add(sample, c)
      if (kingBalance && c.kingBalance) {
        for (const k of kingFields) kingBalance[k] += c.kingBalance[k] / cfg.samples
      }
      for (const k of damageTagKeys) {
        combat.damageTags[k] += c.damageTags[k]
        combat.damageTags300[k] += c.damageTags300[k]
      }
      if (collectRounds && cfg.encounter?.moc)
        rounds.push({ cycles: c.spentCycles, won: c.clearAV !== null, alive: c.alive })
      if (waves)
        for (const wave of c.waves ?? []) {
          const v = waves[wave.wave - 1]
          v.seen++
          v.damage += wave.damage
          v.kills += wave.kills
          v.attacks += wave.attacks
          if (wave.end != null) {
            v.clears++
            v.duration += wave.end - wave.start
          }
        }
      if (perTarget)
        c.enemies?.forEach((x, j) => {
          const t = perTarget[j]
          t.damage += x.damage
          t.turns += x.turns
          if (x.breakAV != null) {
            t.breakTime += x.breakAV
            t.breaks++
          }
          if (x.killAV != null) {
            t.clearTime += x.killAV
            t.kills++
          }
        })
      if (c.clearAV !== null) {
        combat.clearAV += c.clearAV
        combat.meanCycles += c.spentCycles
        combat.winRate++
      }
      if (c.breakAV !== null) {
        combat.breakAV += c.breakAV
        combat.breakRate++
      }
      if (c.alive) combat.aliveRate++
      if (c.defeat) combat.wipeRate++
      for (const k of [
        'kills',
        'taken',
        'healed',
        'direct',
        'breakDamage',
        'follow',
        'dot',
        'chain',
        'turbulence',
      ] as const)
        combat[k] += c[k] / cfg.samples
    }
    v.units.forEach((u, i) => {
      by[i].turns += u.turns
      by[i].ults += u.ults
      by[i].damage += u.damage
    })
  }
  // 未触发某类伤害的样本同样计入分母。先按样本号累加，再与总伤使用相同的除法。
  if (cfg.encounter)
    for (const k of damageTagKeys) {
      combat.damageTags[k] /= cfg.samples
      combat.damageTags300[k] /= cfg.samples
    }
  const outcome = results?.finish()
  const summary = stats(totals)
  // 相同有效伤害很常见，尤其在击杀上限。相同分数再按用时从长到短排列。
  const ordered = totals
    .map((_, k) => k)
    .sort((a, b) => totals[a] - totals[b] || (outcomes[b] ?? 0) - (outcomes[a] ?? 0) || a - b)
  const typical =
    cfg.samples < 2
      ? []
      : [summary.p05, summary.median, summary.p95].map((wanted, j) => {
          const at = [0.05, 0.5, 0.95][j] * (totals.length - 1)
          const lo = ordered[Math.floor(at)],
            hi = ordered[Math.ceil(at)]
          const index =
            Math.abs(totals[lo] - wanted) < Math.abs(totals[hi] - wanted)
              ? lo
              : Math.abs(totals[hi] - wanted) < Math.abs(totals[lo] - wanted)
                ? hi
                : ordered[Math.round(at)]
          return { index, label: ['低位 P05', '中位 P50', '高位 P95'][j] }
        })
  const buckets = Array<number>(summary.max === summary.min ? 1 : 20).fill(0)
  for (const y of totals)
    buckets[
      Math.min(
        buckets.length - 1,
        Math.floor(((y - summary.min) / (summary.max - summary.min || 1)) * buckets.length),
      )
    ]++
  return {
    totals,
    totals300,
    points,
    outcomes,
    rounds,
    data: {
      ...summary,
      damage300: stats(totals300),
      ...(points.length ? { stageScore: stats(points) } : {}),
      combat: cfg.encounter
        ? {
            ...combat,
            ...(kingBalance ? { kingBalance } : {}),
            ...(outcome ? { outcome } : {}),
            ...(outcome?.zero?.rule === 'peak' ? { zeroClears: outcome.zero.clears } : {}),
            meanCycles: combat.winRate ? combat.meanCycles / combat.winRate : null,
            ...(waves
              ? {
                  waves: waves.map((v, k) => ({
                    wave: k + 1,
                    reached: v.seen / cfg.samples,
                    clearRate: v.clears / cfg.samples,
                    conditional: v.seen ? v.clears / v.seen : null,
                    duration: v.clears ? v.duration / v.clears : null,
                    damage: v.damage / cfg.samples,
                    kills: v.kills / cfg.samples,
                    attacks: v.attacks / cfg.samples,
                  })),
                }
              : {}),
            ...(perTarget
              ? {
                  enemies: perTarget.map((t) => ({
                    mean: t.damage / cfg.samples,
                    turns: t.turns / cfg.samples,
                    killRate: t.kills / cfg.samples,
                    breakRate: t.breaks / cfg.samples,
                    clearAV: t.kills ? t.clearTime / t.kills : null,
                    breakAV: t.breaks ? t.breakTime / t.breaks : null,
                  })),
                }
              : {}),
            clearAV: combat.winRate ? combat.clearAV / combat.winRate : null,
            breakAV: combat.breakRate ? combat.breakAV / combat.breakRate : null,
            winRate: combat.winRate / cfg.samples,
            aliveRate: combat.aliveRate / cfg.samples,
            breakRate: combat.breakRate / cfg.samples,
            wipeRate: combat.wipeRate / cfg.samples,
          }
        : null,
      rate: totals.filter((v) => v >= cfg.threshold).length / cfg.samples,
      policy,
      buckets,
      typical,
      by: by.map((u) => ({
        turns: u.turns / cfg.samples,
        ults: u.ults / cfg.samples,
        damage: u.damage / cfg.samples,
      })),
    },
  }
}
type Aggregate = ReturnType<typeof aggregate>
function summaryBatch(cfg: Config, prepared: PreparedBatch | undefined, collectRounds: boolean) {
  const team = cfg.team.map(resolve)
  const policy = prepared?.policy ?? optimize(cfg, team)
  return aggregate(cfg, team, policy, prepared, collectRounds)
}
// 现有服务和命令行仍输出完整首场与分位回放。相同编号只重放一次，缓存随本次汇总释放。
function detailedBatch(cfg: Config, prepared: PreparedBatch | undefined, collectRounds: boolean) {
  const team = cfg.team.map(resolve)
  const policy = prepared?.policy ?? optimize(cfg, team)
  const first = run(cfg, team, policy, 0, true)
  const result = aggregate(cfg, team, policy, prepared, collectRounds, first)
  const replays = new Map([[0, first]])
  const typical = result.data.typical.map(({ index, label }) => {
    let trace = replays.get(index)
    if (!trace) {
      trace = run(cfg, team, policy, index, true)
      replays.set(index, trace)
    }
    return { index, label, trace }
  })
  return { ...result, data: { ...result.data, typical, first } }
}
// 有效伤害到达敌方生命上限后会出现大量同分。只在双方都击杀的同号样本中比较用时。
export function compareOutcomes(a: (number | null)[], b: (number | null)[]) {
  if (a.length === 0 || a.length !== b.length) return null
  let nowOnly = 0,
    baseOnly = 0,
    both = 0,
    neither = 0
  const saved: number[] = []
  for (let i = 0; i < a.length; i++) {
    const now = a[i],
      base = b[i]
    if (now == null) {
      if (base == null) neither++
      else baseOnly++
    } else if (base == null) nowOnly++
    else {
      both++
      saved.push(base - now)
    }
  }
  return { nowOnly, baseOnly, both, neither, saved: both ? stats(saved) : null }
}
function combine<Report>(
  batch: (
    cfg: Config,
    prepared: PreparedBatch | undefined,
    collectRounds: boolean,
  ) => Omit<Aggregate, 'data'> & { data: Report },
  query: Query,
  prepared?: PreparedBatch[],
  includeRounds = false,
  sweep?: SweepPiece[],
) {
  const { baseline, scan, pair, hall } = query
  const [config, otherConfig, thirdConfig] = analysisConfigs(query)
  const current = batch(config, prepared?.[0], includeRounds || !!hall)
  const lower = hall ? batch(otherConfig, prepared?.[1], true) : null
  const third = hall?.third ? batch(thirdConfig, prepared?.[2], true) : null
  const other = baseline ? batch(otherConfig, prepared?.[1], false) : null
  const delta = other ? stats(current.totals.map((x, i) => x - other.totals[i])) : null
  const delta300 = other ? stats(current.totals300.map((x, i) => x - other.totals300[i])) : null
  return {
    report: current.data,
    ...(includeRounds && config.encounter?.moc
      ? {
          rounds: {
            version,
            first: current.rounds,
            second: lower?.rounds,
            ...(third ? { third: third.rounds } : {}),
          },
        }
      : {}),
    ...(hall && lower
      ? {
          hall: {
            summary: scoreHall(current.rounds, lower.rounds, hall.season, hall.floor, third?.rounds),
            lower: lower.data,
            ...(third ? { third: third.data } : {}),
          },
        }
      : {}),
    paired: other ? compareOutcomes(current.outcomes, other.outcomes) : null,
    environmentDiff:
      !!baseline &&
      (baseline.cycles !== config.cycles ||
        baseline.sp !== config.sp ||
        baseline.enemyLevel !== config.enemyLevel ||
        baseline.resistance !== config.resistance ||
        baseline.shred !== config.shred ||
        baseline.enemyRes !== config.enemyRes ||
        baseline.enemySpd !== config.enemySpd ||
        baseline.vulnerability !== config.vulnerability ||
        (!config.encounter && baseline.broken !== config.broken) ||
        JSON.stringify(baseline.encounter) !== JSON.stringify(config.encounter)),
    reference: other ? other.data : null,
    delta,
    delta300,
    ...(other &&
    other.points.length &&
    other.points.length === current.points.length &&
    config.encounter?.challenge === otherConfig.encounter?.challenge
      ? { scoreDelta: stats(current.points.map((n, i) => n - other.points[i])) }
      : {}),
    pair: pair ? scanPair(config, pair, sweep) : null,
    ...(scan ? scanComparison(config, scan, sweep) : { points: [], scanCurrent: null, scanSamples: 0 }),
  }
}
export function analyze(
  query: Query,
  prepared?: PreparedBatch[],
  includeRounds = false,
  sweep?: SweepPiece[],
) {
  return combine(detailedBatch, query, prepared, includeRounds, sweep)
}
export type Analysis = ReturnType<typeof analyze>

// 浏览器可以把按需重放的一场附加到统计结果里，各队独立加载，混沌复用也允许只更换其中一队。
type Trace = ReturnType<typeof run>
export type BrowserReport = Omit<Aggregate['data'], 'typical'> & {
  first?: Trace
  typical: (Aggregate['data']['typical'][number] & { trace?: Trace })[]
}
export type BrowserAnalysis = ReturnType<typeof combine<BrowserReport>> & { speedTraining?: number }
export function analyzeSummary(
  query: Query,
  prepared?: PreparedBatch[],
  includeRounds = false,
  sweep?: SweepPiece[],
): BrowserAnalysis {
  return combine(summaryBatch, query, prepared, includeRounds, sweep)
}
