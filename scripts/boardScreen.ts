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
    keys = s.options.map((roles) => limitedCones(s.line, s.g, roles).join('/'))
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
  return { compare, near }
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
  probe: (stage: string, kit: number) => Shot,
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
  const { deferred, reasons } = shortlist(rows, stages, coneKeys(s), s.index)
  const leaders = metrics.map((m) => rows.reduce((a, b) => (m.compare(a, b) <= 0 ? a : b)))
  const deferredSet = new Set(deferred)
  for (const k of deferred) {
    // 优先复核最接近领先的目标。每类最多一场，任一列追平即恢复整套实测。
    const groups = new Map<string, { j: number; gap: number }>()
    for (const [j, stage] of stages.entries()) {
      const a = rows[k][j],
        b = leaders[j][j]
      const group = stage.split('-')[0]
      const gap =
        group === 'rating' || b.bestAV === null
          ? 1 - a.damage300 / Math.max(1, b.damage300)
          : (a.bestAV ?? Infinity) / Math.max(1, b.bestAV) - 1
      const prev = groups.get(group)
      if (!prev || gap < prev.gap) groups.set(group, { j, gap })
    }
    const forecasts: Record<string, Shot> = {}
    for (const { j } of [...groups.values()].sort((a, b) => a.gap - b.gap)) {
      const check = [...rows[k]]
      check[j] = forecasts[stages[j]] = probe(stages[j], k)
      if (metrics[j].near(check, leaders[j])) {
        deferredSet.delete(k)
        reasons[k] = stages[j] + ' 乐观复核后恢复'
        break
      }
    }
    entry.forecasts[k] = forecasts
    if (deferredSet.has(k)) reasons[k] += '，乐观复核未追上，可恢复完整实测'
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
