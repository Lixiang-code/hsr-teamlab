import { invested } from '../src/engine/benchKits'
import { limitedCones } from '../src/engine/stock'
import { screenCandidate } from '../src/engine/optimistic'
import { seasonOrder } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'
import { benchModes, sprintModes } from '../src/engine/teamBench'
import type { Log, Shot, Spec } from './boardRound'

// 试算只写 forecasts。编号与真实候选完全一致，不能把试算当成实测。
export type ScreenLog = {
  forecasts: Record<string, Shot>[]
  pilots?: Shot[][][]
  deferred?: number[]
  reasons?: string[]
}

const occupations = new WeakMap<Spec, string[]>()
function coneKeys(s: Spec) {
  let keys = occupations.get(s)
  if (!keys) {
    keys = s.options.map((roles) =>
      [Number(invested(roles)), ...limitedCones(s.line, s.g, roles)].join('/'),
    )
    occupations.set(s, keys)
  }
  return keys
}

function objective(stage: string, column: number) {
  const target = seasonTargets.find((t) => t.id === stage)
  const sprint = sprintModes.findIndex((id) => id === stage)
  const rating = benchModes.some((id) => id === stage)
  if (!target && sprint < 0 && !rating) throw Error('未知初筛目标 ' + stage)
  const damage = (row: Shot[]) =>
    sprint < 0 ? row[column].damage300 : (row[column].progress ?? row[sprint].damage300)
  function compare(a: Shot[], b: Shot[]) {
    if (target) return seasonOrder(target, a[column], b[column])
    if (!rating) {
      const at = a[column].bestAV ?? Infinity
      const bt = b[column].bestAV ?? Infinity
      if (at !== bt) return at - bt
    }
    return damage(b) - damage(a)
  }
  function near(row: Shot[], leader: Shot[]) {
    // 乐观复核可能把未通关变成通关，或提前一个整轮，不能用同轮的 AV 窗口挡掉。
    if (compare(row, leader) <= 0) return true
    const a = row[column],
      b = leader[column]
    let optimistic: number
    let threshold: number
    if ((target?.mode === 'as' || target?.mode === 'pf') && b.score && a.score !== b.score) {
      optimistic = a.score ?? 0
      threshold = b.score * 0.985
    } else if (!rating && b.bestAV !== null) {
      if (target?.mode === 'moc' && a.bestTurn !== b.bestTurn) return false
      optimistic = -(a.bestAV ?? Infinity)
      threshold = -b.bestAV - Math.max(1, b.bestAV * 0.01)
    } else {
      optimistic = damage(row)
      threshold = damage(leader) * 0.99
    }
    return screenCandidate({ optimistic, target: threshold }).decision === 'keep'
  }
  // 与正式比较器同方向。不同轮次不强行量化，短窗或未知推进度不用于激进暂缓。
  function closeness(row: Shot[], leader: Shot[]) {
    if (compare(row, leader) <= 0) return 1
    const a = row[column],
      b = leader[column]
    if (rating) return b.damage300 > 0 ? a.damage300 / b.damage300 : 1
    if (sprint >= 0 && (a.limit == null || b.limit !== a.limit)) return 1
    if (b.bestAV !== null) {
      if (a.bestAV === null) return sprint >= 0 ? (a.progress ?? 1) : 0
      if (target?.mode === 'moc' && a.bestTurn !== b.bestTurn) return 0
      return (b.bestAV + 1) / (a.bestAV + 1)
    }
    if (sprint >= 0) return a.progress != null && b.progress ? a.progress / b.progress : 1
    return b.damage300 > 0 ? a.damage300 / b.damage300 : 1
  }
  return { compare, near, closeness }
}

// 先跑完所有关键分支再决定。常规榜的十个目标共用记录，任意一列有竞争力均须留在整组。
export function shortlist(
  rows: Shot[][],
  stages: readonly string[],
  stock: string[],
  auditSeed: number,
) {
  if (
    rows.length !== stock.length ||
    !rows.length ||
    !stock.every((_, i) => rows[i]?.length === stages.length)
  )
    throw Error('关键配装尚未试齐')
  const reasons = rows.map(() => '')
  reasons[0] = '原配'
  for (const [j, stage] of stages.entries()) {
    const { compare, near } = objective(stage, j)
    const best = new Map<string, number>()
    let first = 0
    for (const [i, row] of rows.entries()) {
      const prev = best.get(stock[i])
      if (prev === undefined || compare(row, rows[prev]) < 0) best.set(stock[i], i)
      if (compare(row, rows[first]) < 0) first = i
    }
    reasons[first] ||= stage + ' 领先'
    for (const i of best.values()) reasons[i] ||= stage + ' 保留光锥占用方案'
    for (const [i, row] of rows.entries()) {
      if (!reasons[i] && near(row, rows[first])) reasons[i] = stage + ' 接近领先'
    }
  }
  const deferred = reasons.flatMap((r, i) => (r ? [] : [i]))
  // 固定抽查，任务中断、增量重算或改变进程数不会换一批候选。
  if (deferred.length && auditSeed % 10 === 0) {
    const [i] = deferred.splice(Math.floor(auditSeed / 10) % deferred.length, 1)
    reasons[i] = '暂缓组抽查'
  }
  for (const i of deferred) reasons[i] = '各项初测均落后'
  return { deferred, reasons }
}

// 0、1 号先按真实规则算，原配先发，其他候选等初筛结束后再发布。既有数据的迁移不筛。
export function benchRecords(s: Spec, log: Log, round: number, k: number) {
  let entry = log.screen?.bench
  if (
    !entry &&
    !round &&
    !k &&
    s.options.length >= 5 &&
    !Object.keys(log.ready).length &&
    !log.core.some((rows) => rows?.length)
  ) {
    entry = (log.screen ??= {}).bench = { forecasts: [], pilots: [] }
  }
  if (entry?.deferred?.includes(k)) return
  if (k && entry?.pilots && !entry.deferred) return (entry.pilots[k] ??= [])
  return (log.core[k] ??= [])
}

// 实关只初测两场，照原规则跑完。常规榜还可节省四轮，才值得对落后候选追加乐观复查。
export function finishScreen(
  s: Spec,
  log: Log,
  stages: readonly string[],
  count: number,
  probe: (stage: string, kit: number, sample: number) => Shot,
) {
  const entry = log.screen?.bench
  if (!entry?.pilots || entry.deferred) return
  const pilots = entry.pilots
  const metrics = stages.map(objective)
  const rows = s.options.map((_, k) => {
    const records = k ? pilots[k] : log.core[0]
    if (records?.length !== count) throw Error('常规榜缺少真实初测记录')
    return stages.map((_, j) => {
      const best = records.reduce((a, b) => (metrics[j].compare(a, b) <= 0 ? a : b))[j]
      if (j >= benchModes.length) return best
      return { ...best, damage300: records.reduce((sum, r) => sum + r[j].damage300, 0) / count }
    })
  })
  // 原配和重新分金各有独立上榜机会。让出单份光锥的备选也只与同占用的方案竞争。
  const stock = coneKeys(s)
  const { deferred, reasons } = shortlist(rows, stages, stock, s.index)
  const records = [log.core[0], ...pilots.slice(1)]
  const floors = new Map<string, Shot[][]>()
  const ceilings = records.map((trials, k) => {
    let leaders = floors.get(stock[k])
    if (!leaders) floors.set(stock[k], (leaders = []))
    return metrics.map(({ compare }, j) => {
      const weak = trials.reduce((a, b) => (compare(a, b) >= 0 ? a : b))
      if (!leaders[j] || compare(weak, leaders[j]) < 0) leaders[j] = weak
      return trials.reduce((a, b) => (compare(a, b) <= 0 ? a : b))
    })
  })
  const deferredSet = new Set(deferred)
  for (const k of deferred) {
    // 候选的最好一场对比竞争者较差的一场。只有十列都稳定落后才收缩预算。
    const leaders = floors.get(stock[k])!
    let closest = -1
    let j = 0
    for (const [i, m] of metrics.entries()) {
      const ratio = m.closeness(ceilings[k][i], leaders[i])
      if (ratio > closest) {
        closest = ratio
        j = i
      }
    }
    if (!Number.isFinite(closest) || closest < 0 || closest >= 0.9) {
      deferredSet.delete(k)
      reasons[k] = stages[j] + ' 仍有竞争力或初测波动'
      continue
    }
    if (closest < 0.8) {
      reasons[k] = '两场实测各项均明显落后，跳过额外试算，可恢复'
      continue
    }
    // 灰区最多补一次。复用最接近那列的原样本号，乐观反降时交还正式复核。
    const best = ceilings[k][j]
    const check = [...best]
    const forecast = probe(stages[j], k, best[j].sample)
    entry.forecasts[k] = { [stages[j]]: forecast }
    check[j] = forecast
    if (metrics[j].compare(check, best) > 0 || metrics[j].closeness(check, leaders[j]) >= 0.9) {
      deferredSet.delete(k)
      reasons[k] = stages[j] + ' 乐观复核后恢复'
    } else reasons[k] += '，同号乐观复核仍落后，可恢复完整实测'
  }
  entry.deferred = [...deferredSet]
  entry.reasons = reasons
  for (let k = 1; k < s.options.length; k++) {
    if (deferredSet.has(k)) log.core[k] = []
    else {
      log.core[k] = pilots[k]
      pilots[k] = []
    }
  }
}
