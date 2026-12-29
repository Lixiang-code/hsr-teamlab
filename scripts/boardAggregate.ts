import { limitedCones } from '../src/engine/stock'
import { seasonOrder } from '../src/engine/seasonRanking'
import assert from 'node:assert/strict'
import type { KitResult } from '../src/engine/benchWinners'
import type { SeasonRow, SeasonTrial, StageRecord } from '../src/engine/seasonRanking'
import { seasonChoices, type SeasonTarget } from '../src/engine/seasonTargets'
import { inDamageWindow } from '../src/engine/math'
import { benchModes, benchSamples, pressureStages, type Trial } from '../src/engine/teamBench'
import {
  baseStages,
  chooseNode,
  pilotCount,
  type NodeLog,
  shot,
  type Log,
  type Shot,
  type Spec,
} from './boardRound'

// 新增换装、晋升或补测可能保留多套六场。每套只覆盖自己的初筛，只有当前胜者
// 覆盖后四场。额外战斗保留在实际场数中，不能抵消其他配装尚未覆盖的缺口。
export function nodeCoverage(t: SeasonTarget, node: NodeLog) {
  let pilots = 0,
    runs = 0
  for (const shots of [...node.sets, ...node.extras]) {
    if (!shots?.length) continue
    runs += shots.length
    pilots += Math.min(pilotCount, shots.length)
  }
  const winner = node.sets.some((x) => x?.length) ? chooseNode(t, node).records.length : 0
  return { runs, covered: pilots + Math.max(0, Math.min(benchSamples, winner) - pilotCount) }
}

// 仅中途统计附带分母，跑满后保持与原先六场文件完全相同的字段和顺序。
function sampleCount(n: number) {
  return n < benchSamples ? { samples: n } : {}
}

export function race(records: Shot[], official: boolean): Trial {
  const times: number[] = []
  let best: Shot | undefined
  let max = records[0]
  let damage = 0,
    cycles = 0,
    flawless = 0,
    wipe = 0,
    zero = 0
  for (const r of records) {
    damage += r.damage300
    if (r.damage300 > max.damage300) max = r
    if (r.bestAV === null) {
      if (r.wipe) wipe++
      continue
    }
    times.push(r.bestAV)
    if (r.intact) flawless++
    if (official) {
      assert.notEqual(r.bestTurn, null)
      cycles += r.bestTurn!
      if (r.bestTurn === 0) zero++
      if (
        !best ||
        r.bestTurn! < best.bestTurn! ||
        (r.bestTurn === best.bestTurn && r.bestAV < best.bestAV!)
      )
        best = r
    }
  }
  return {
    ...(official
      ? {
          bestTurn: best?.bestTurn ?? null,
          turnAV: best?.bestAV ?? null,
          sample: (best ?? max).sample,
          bestDamage: max.damage300,
          damage300: damage / records.length,
          meanCycles: times.length ? cycles / times.length : null,
        }
      : {}),
    clear: times.length,
    flawless,
    wipe,
    zero,
    meanAV: times.length ? times.reduce((sum, time) => sum + time, 0) / times.length : null,
    bestAV: times.length ? Math.min(...times) : null,
    ...sampleCount(records.length),
  }
}

// 榜单及离线制表共用同一口径。最快通关与最佳失败场均保留原样本号，不能拿
// 前 300 行动值最高伤害那一场的编号去回放另一场的最终进度。
export function sprintTrial(records: Shot[]): Trial {
  assert.ok(records.length > 0, '速通缺少实测样本')
  const summary = race(records, false)
  if (records.every((r) => r.limit === undefined && r.progress === undefined)) {
    // 旧窗内已经清场的最快编号可直接从逐场记录恢复，不能为超时样本推断完整时限推进度。
    const fastest =
      summary.bestAV == null ? undefined : records.find((r) => r.bestAV === summary.bestAV)
    return fastest ? { ...summary, sample: fastest.sample } : summary
  }
  const limit = records[0].limit
  assert.ok(limit !== undefined && Number.isFinite(limit) && limit > 300, '速通时限异常')
  let best: Shot | undefined
  let fast300 = 0,
    damage = 0,
    bestDamage = 0
  for (const r of records) {
    assert.ok(
      r.limit === limit && r.progress !== undefined && r.progress >= 0 && r.progress <= 1,
      '不可混合时限或缺少进度的速通样本',
    )
    damage += r.damage300
    bestDamage = Math.max(bestDamage, r.damage300)
    if (r.bestAV !== null) {
      assert.ok(r.bestAV >= 0 && r.bestAV < limit && r.progress === 1, '速通通关记录异常')
      if (inDamageWindow(r.bestAV)) fast300++
      if (!best || best.bestAV === null || r.bestAV < best.bestAV) best = r
    } else if (!best || (best.bestAV === null && r.progress > best.progress!)) {
      best = r
    }
  }
  return {
    ...summary,
    limit,
    progress: best!.progress,
    sample: best!.sample,
    ...(best!.bestAV === null ? { bestWipe: best!.wipe } : {}),
    fast300,
    damage300: damage / records.length,
    bestDamage,
  }
}

export function coreResult(spec: Spec, log: Log, k: number): KitResult | undefined {
  if (log.ready[k]) return log.ready[k]
  const rounds = log.core[k]
  if (!rounds?.length) return
  const stages = baseStages.map((_, i) => rounds.map((row) => row[i]))
  const modes = aggregateModes(stages)
  const pressure = pressureStages.map((id) => race(stages[baseStages.indexOf(id)], true))
  return { roles: spec.options[k], modes, pressure }
}

export function aggregateModes(stages: Shot[][]) {
  return benchModes.map((_, i) => {
    return { ...outputStats(stages[i]), sprint: sprintTrial(stages[benchModes.length + i]) }
  })
}

export function outputStats(records: Shot[]) {
  const n = records.length
  const damages = records.map((r) => r.damage300)
  return {
    front: damages.reduce((sum, d) => sum + d, 0) / n,
    low: Math.min(...damages),
    high: Math.max(...damages),
    kills: records.reduce((sum, r) => sum + r.kills, 0) / n,
    alive: records.filter((r) => r.intact).length,
    ...sampleCount(n),
  }
}

function recordOf({ sample, bestAV, bestTurn, score, damage300 }: Shot): StageRecord {
  return { sample, bestAV, bestTurn, score, damage300 }
}

// 数组下标就是原样本编号。旧聚合或缺号日志不能用最佳场填补，也不能压缩错位。
export function trialSeries(
  records: Pick<Shot, 'sample' | 'score' | 'bestTurn' | 'bestAV' | 'intact'>[],
): Pick<SeasonRow, 'trials'> {
  const trials: SeasonTrial[] = []
  for (const r of records) {
    if (!r || r.sample !== trials.length || typeof r.intact !== 'boolean') return {}
    trials.push([r.score, r.bestTurn, r.bestAV, r.intact ? 1 : 0])
  }
  return trials.length ? { trials } : {}
}

// 旧缓存可能只有聚合值。明细有缺口时仍可展示单关结果，但不能参与同号合计。
export function savedTrials(trial: Trial & Pick<SeasonRow, 'trials'>): Pick<SeasonRow, 'trials'> {
  const { trials, sample } = trial
  if (!trials || trials.length !== (trial.samples ?? benchSamples) || sample === undefined) return {}
  for (const entry of trials) if (!entry || entry.length !== 4) return {}
  if (trials[sample]?.[1] !== trial.bestTurn || trials[sample]?.[2] !== trial.turnAV) return {}
  return { trials }
}

function progress(n: number, tested: number, candidates: number) {
  return n < benchSamples || tested < candidates ? { samples: n, tested } : {}
}

export function nodeResult(target: SeasonTarget, spec: Spec, log: Log): SeasonRow | undefined {
  const node = log.nodes[target.id]
  if (!node || node.complete) return node?.complete
  // 只把实际到达的方案交给初筛，同时保留配装在原候选表中的编号。
  const active = node.sets.flatMap((s, i) => (s?.length ? [i] : []))
  if (!active.length) return
  const { k, option, records, record } = chooseNode(target, {
    sets: active.map((i) => node.sets[i]),
    extras: node.extras,
  })
  const roles = spec.options[active[k]]
  const choice = seasonChoices(target, spec.line)[option]
  const passed = records.filter((r) => r.bestAV !== null)
  const candidates = spec.options.length
  const screened = log.screen?.[target.id]?.deferred?.length ?? 0
  return {
    ...recordOf(record),
    id: spec.line.id,
    roles,
    ...(choice ? { choice } : {}),
    candidates,
    clear: passed.length,
    zero: passed.filter((r) => r.bestTurn === 0).length,
    flawless: passed.filter((r) => r.intact).length,
    ...trialSeries(records),
    ...progress(records.length, active.length, candidates - screened),
    ...(screened ? { screened } : {}),
  }
}

export function halfResult(
  target: SeasonTarget,
  spec: Spec,
  log: Log,
  k: number,
  trial: Trial,
): SeasonRow {
  assert.ok(pressureStages.some((id) => target.id === id))
  const roles = spec.options[k]
  const sample = trial.sample
  assert.ok(sample !== undefined && sample >= 0 && sample < (trial.samples ?? benchSamples))
  // 老缓存中只有聚合值，最佳通关场的伤害可能和最高伤害不同。
  const column = baseStages.indexOf(target.id)
  const best = log.ready[k]
    ? shot(spec.line, spec.g, roles, target.id, sample)
    : log.core[k][sample][column]
  assert.equal(best.sample, sample)
  assert.equal(best.bestAV, trial.turnAV)
  assert.equal(best.bestTurn, trial.bestTurn)
  const counts = spec.options.map((_, i) => (log.ready[i] ? benchSamples : (log.core[i]?.length ?? 0)))
  const tested = counts.filter((n) => n > 0).length
  const candidates = spec.options.length
  const screened = log.screen?.bench?.deferred ?? []
  return {
    ...recordOf(best),
    id: spec.line.id,
    roles,
    candidates,
    clear: trial.clear,
    zero: trial.zero,
    flawless: trial.flawless,
    ...(log.ready[k] ? savedTrials(trial) : trialSeries(log.core[k].map((r) => r[column]))),
    ...(screened.length ? { screened: screened.length } : {}),
    ...(counts.some((n, i) => !screened.includes(i) && n < benchSamples)
      ? { samples: trial.samples ?? benchSamples, tested }
      : {}),
  }
}

// 同一节点保持一条单关冠军。同步发布不同光锥占用下的实测备选，让整套方案可以让出稀缺光锥。
export function portfolio(target: SeasonTarget, spec: Spec, log: Log, row: SeasonRow) {
  if (
    row.pending ||
    log.nodes[target.id]?.complete ||
    !spec.options.some((o) => Object.keys(o).some((k) => k.startsWith('@') || k.startsWith('!')))
  )
    return row
  const half = pressureStages.findIndex((t) => target.id === t)
  const key = (option: SeasonRow) => limitedCones(spec.line, spec.g, option.roles).join('/')
  const main = key(row)
  const alternatives = new Map<string, SeasonRow>()
  for (const [k, roles] of spec.options.entries()) {
    const id = limitedCones(spec.line, spec.g, roles).join('/')
    if (id === main) continue
    let item: SeasonRow | undefined
    if (half >= 0) {
      const stats = coreResult(spec, log, k)
      if (stats && log.core[k]?.length) item = halfResult(target, spec, log, k, stats.pressure[half])
    } else {
      const set = log.nodes[target.id]?.sets[k]
      if (!set?.length) continue
      const best = set.reduce((a, b) => (seasonOrder(target, a, b) <= 0 ? a : b))
      const clear = set.filter((r) => r.bestAV !== null)
      item = {
        ...recordOf(best),
        id: spec.line.id,
        roles,
        choice: seasonChoices(target, spec.line)[0],
        candidates: row.candidates,
        samples: set.length,
        clear: clear.length,
        zero: clear.filter((r) => r.bestTurn === 0).length,
        flawless: clear.filter((r) => r.intact).length,
        ...trialSeries(set),
      }
    }
    const old = alternatives.get(id)
    if (item && item.trials && (!old || seasonOrder(target, item, old) < 0)) alternatives.set(id, item)
  }
  return alternatives.size ? { ...row, alternatives: [...alternatives.values()] } : row
}
