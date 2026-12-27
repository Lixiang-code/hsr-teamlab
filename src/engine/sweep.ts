import { resolve, type Config, type Pair, type Scan, type Query, type Unit } from './model'
import { adjustedSpeed, previewPair, previewScan } from './speedGrid'
import { openingSchedule } from './entry'
import { optimize, run } from './rotation'
import { unpack, type PreparedBatch } from './samples'
type SpeedData = PreparedBatch & { orders: Float64Array }

export type PairCell = {
  ix: number
  iy: number
  x: number
  y: number
  rawX: number
  rawY: number
  turnsX: number
  turnsY: number
  score: number
  stageScore: number | null
  damage300: number
  winRate: number
  aliveRate: number
  clearAV: number | null
  orderRate: number | null
}
export type PairResult = { cells: PairCell[]; best: number; current: number; samples: number }

// 粗筛与正式样本、智能策略训练使用不同编号。各档之间使用共同随机数。
export const SCREEN_START = 200000
function probe(
  cfg: Config,
  units: Unit[],
  x: number,
  y: number | null,
  count: number,
  prepared?: SpeedData,
) {
  const policy = prepared?.policy ?? optimize(cfg, units)
  const first = units.map(() => 0)
  const both = units.map(() => 0)
  let points: number | null = null
  let total = 0,
    damage300 = 0,
    wins = 0,
    alive = 0,
    elapsed = 0,
    turnsX = 0,
    turnsY = 0
  for (let j = 0; j < count; j++) {
    const record = prepared ? null : run(cfg, units, policy, SCREEN_START + j, false, !cfg.encounter)
    const v = record ?? unpack(cfg, prepared!.rows, j)
    const order = (i: number) => (record ? record.units[i].firstOrder : prepared!.orders[4 * j + i])
    total += v.total
    damage300 += v.damage300
    if (v.combat) {
      if (v.combat.stageScore != null) points = (points ?? 0) + v.combat.stageScore
      if (v.combat.clearAV !== null) {
        wins++
        elapsed += v.combat.clearAV
      }
      if (v.combat.alive) alive++
    }
    turnsX += v.units[x].turns
    if (y !== null) turnsY += v.units[y].turns
    // 只比较双方实际出手的样本。同一行动值的出手仍按引擎排定的序号比较。
    const a = order(x)
    if (a < 0) continue
    for (let i = 0; i < v.units.length; i++) {
      if (i === x || (y !== null && i !== y)) continue
      const b = order(i)
      if (b < 0) continue
      both[i]++
      if (a < b) first[i]++
    }
  }
  return {
    score: total / count,
    stageScore: points == null ? null : points / count,
    damage300: damage300 / count,
    turnsX: turnsX / count,
    turnsY: turnsY / count,
    winRate: wins / count,
    aliveRate: alive / count,
    clearAV: wins ? elapsed / wins : null,
    firstRate: both.map((n, i) => (n ? first[i] / n : null)),
  }
}

function singlePoint(
  cfg: Config,
  index: number,
  spd: number,
  raw: number,
  samples: number,
  prepared?: SpeedData,
) {
  const next =
    raw === cfg.team[index].spd
      ? cfg
      : { ...cfg, team: cfg.team.map((m, i) => (i === index ? { ...m, spd: raw } : m)) }
  const units = next.team.map(resolve)
  const base = openingSchedule(
    units,
    index,
    cfg.cycles,
    !!cfg.encounter,
    cfg.encounter?.techniques,
    cfg.encounter?.challenge,
    cfg.encounter?.challengeChoice,
  )
  const v = probe(next, units, index, null, samples, prepared)
  return {
    spd,
    base: base.length,
    first: base[0] ?? null,
    last: base.at(-1) ?? null,
    score: v.score,
    stageScore: v.stageScore,
    damage300: v.damage300,
    winRate: v.winRate,
    aliveRate: v.aliveRate,
    clearAV: v.clearAV,
    turns: v.turnsX,
    firstRate: v.firstRate,
    raw,
  }
}
export type ScanPoint = ReturnType<typeof singlePoint>
type Speed = Pick<ScanPoint, 'spd' | 'raw'>
type Axes = Pick<PairCell, 'ix' | 'iy' | 'rawX' | 'rawY'>
export type SweepChunk =
  | { slot: number; points: Speed[]; samples: number }
  | { x: number; y: number; cells: Axes[]; samples: number }
export type SweepPiece = ({ points: ScanPoint[] } | { cells: PairCell[] }) & { samples?: number }

function speeds(cfg: Config, slot: number, grid: ReturnType<typeof previewScan>, compare: boolean) {
  const points = grid.speeds.map((spd, i) => ({ spd, raw: grid.rawSpeeds[i] }))
  // 单次报告用样本 0，不能充当同号扫描基准。区间外的原速作为最后一个候选一起分配。
  if (compare && !grid.includesCurrent) points.push({ spd: grid.current, raw: cfg.team[slot].spd })
  return points
}
function axes(cfg: Config, p: Pair) {
  const cells: Axes[] = []
  for (let iy = -p.radius; iy <= p.radius; iy++) {
    const rawY = adjustedSpeed(cfg.team[p.y], iy * p.step)
    if (rawY == null) continue
    for (let ix = -p.radius; ix <= p.radius; ix++) {
      const rawX = adjustedSpeed(cfg.team[p.x], ix * p.step)
      if (rawX == null) continue
      cells.push({ ix, iy, rawX, rawY })
    }
  }
  return cells
}

// 每档独立选策略并按原样本顺序累加。自动模式每块最多 32 场，智能模式另有训练，每块只做一档。
export function sweepChunks({ config: cfg, scan, pair }: Query, workers: number): SweepChunk[] {
  function split<T>(rows: T[], samples: number, wrap: (part: T[]) => SweepChunk) {
    const smart = cfg.strategy === 'smart'
    if (rows.length < 2 || (!smart && rows.length * samples < 32)) return []
    const count = smart
      ? 1
      : Math.max(1, Math.min(Math.floor(32 / samples), Math.ceil(rows.length / (workers * 3))))
    const chunks: SweepChunk[] = []
    for (let i = 0; i < rows.length; i += count) chunks.push(wrap(rows.slice(i, i + count)))
    return chunks
  }
  if (scan) {
    const grid = previewScan(cfg, scan)
    return split(speeds(cfg, scan.slot, grid, true), grid.samples, (points) => ({
      slot: scan.slot,
      samples: grid.samples,
      points,
    }))
  }
  if (pair) {
    const { samples } = previewPair(cfg, pair)
    return split(axes(cfg, pair), samples, (cells) => ({ x: pair.x, y: pair.y, samples, cells }))
  }
  return []
}
function pairCell(
  cfg: Config,
  p: Pick<Pair, 'x' | 'y'>,
  { ix, iy, rawX, rawY }: Axes,
  samples: number,
  prepared?: SpeedData,
): PairCell {
  const team = cfg.team.slice()
  team[p.x] = { ...team[p.x], spd: rawX }
  team[p.y] = { ...team[p.y], spd: rawY }
  const units = team.map(resolve)
  const { firstRate, ...values } = probe({ ...cfg, team }, units, p.x, p.y, samples, prepared)
  return {
    ix,
    iy,
    x: units[p.x].spd,
    y: units[p.y].spd,
    rawX,
    rawY,
    ...values,
    orderRate: firstRate[p.y],
  }
}
export function sweepChunk(cfg: Config, chunk: SweepChunk): SweepPiece {
  return 'points' in chunk
    ? {
        points: chunk.points.map(({ spd, raw }) =>
          singlePoint(cfg, chunk.slot, spd, raw, chunk.samples),
        ),
      }
    : { cells: chunk.cells.map((row) => pairCell(cfg, chunk, row, chunk.samples)) }
}
export function scanSpeed(cfg: Config, scan: Scan) {
  const grid = previewScan(cfg, scan)
  return speeds(cfg, scan.slot, grid, false).map(({ spd, raw }) =>
    singlePoint(cfg, scan.slot, spd, raw, grid.samples),
  )
}

export function scanComparison(cfg: Config, scan: Scan, pieces?: SweepPiece[]) {
  const grid = previewScan(cfg, scan)
  const points = pieces
    ? pieces.flatMap((piece) => {
        if (!('points' in piece)) throw Error('单人扫描分块类型不符')
        return piece.points
      })
    : speeds(cfg, scan.slot, grid, true).map(({ spd, raw }) =>
        singlePoint(cfg, scan.slot, spd, raw, grid.samples),
      )
  if (points.length !== grid.count + Number(!grid.includesCurrent)) throw Error('单人扫描分块不完整')
  const scanCurrent = grid.includesCurrent ? points[grid.speeds.indexOf(grid.current)] : points.pop()!
  return { points, scanCurrent, scanSamples: pieces?.[0]?.samples ?? grid.samples }
}
function preferred(a: PairCell, b: PairCell) {
  return (
    ((a.stageScore ?? 0) - (b.stageScore ?? 0) ||
      a.winRate - b.winRate ||
      a.aliveRate - b.aliveRate ||
      a.score - b.score ||
      (b.clearAV ?? 0) - (a.clearAV ?? 0) ||
      Math.abs(b.ix) + Math.abs(b.iy) - Math.abs(a.ix) - Math.abs(a.iy)) > 0
  )
}
export function scanPair(cfg: Config, p: Pair, pieces?: SweepPiece[]): PairResult {
  const { samples, count } = previewPair(cfg, p)
  const cells = pieces
    ? pieces.flatMap((piece) => {
        if (!('cells' in piece)) throw Error('双人扫描分块类型不符')
        return piece.cells
      })
    : axes(cfg, p).map((row) => pairCell(cfg, p, row, samples))
  if (pieces && cells.length !== count) throw Error('双人扫描分块不完整')
  let current = -1,
    best = -1
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]
    if (cell.ix === 0 && cell.iy === 0) current = i
    if (best < 0 || preferred(cell, cells[best])) best = i
  }
  return { cells, current, best, samples: pieces?.[0]?.samples ?? samples }
}

// 同一请求内的所有速度档位（包括网格之外的原速）共享一次计时和同一段样本编号。
export function speedTrials({ config, scan, pair }: Query) {
  if (scan) {
    const slots = speeds(config, scan.slot, previewScan(config, scan), true)
    const current = slots.findIndex((p) => p.raw === config.team[scan.slot].spd)
    return {
      current,
      configs: slots.map(({ raw }) => ({
        ...config,
        team: config.team.map((m, i) => (i === scan.slot ? { ...m, spd: raw } : m)),
      })),
      result: (data: SpeedData[], samples: number): SweepPiece => ({
        samples,
        points: slots.map((p, i) => singlePoint(config, scan.slot, p.spd, p.raw, samples, data[i])),
      }),
    }
  }
  if (pair) {
    const slots = axes(config, pair)
    return {
      current: slots.findIndex((p) => p.ix === 0 && p.iy === 0),
      configs: slots.map(({ rawX, rawY }) => ({
        ...config,
        team: config.team.map((m, i) =>
          i === pair.x ? { ...m, spd: rawX } : i === pair.y ? { ...m, spd: rawY } : m,
        ),
      })),
      result: (data: SpeedData[], samples: number): SweepPiece => ({
        samples,
        cells: slots.map((p, i) => pairCell(config, pair, p, samples, data[i])),
      }),
    }
  }
}
