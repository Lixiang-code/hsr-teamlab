import { entryPanel, openingSchedule } from '../engine/entry'
import { resolve, type Config, type Scan, type Pair } from '../engine/model'
import { adjustedSpeed, speedBounds } from '../engine/speedGrid'
import type { Analysis } from '../engine/analysis'
export type SpeedGoal = 'damage300' | 'order' | 'turns' | 'stage'
export type SpeedPoint = Analysis['points'][number]
export const steps = [5, 10, 20]
// 区间的中心保留真实小数，不把显示值回写到原装配。
export function around(cfg: Config, slot: number, radius: number, step = 1): Scan {
  const { current, min, max } = speedBounds(cfg.team[slot])
  const left = Math.min(Math.floor(radius / step + 1e-9), Math.floor((current - min) / step + 1e-9))
  const right = Math.min(Math.floor(radius / step + 1e-9), Math.floor((max - current) / step + 1e-9))
  return { slot, min: Math.max(1, current - left * step), max: current + right * step, step }
}
export function newSpeeds(cfg: Config, changes: { slot: number; raw: number }[]) {
  return cfg.team.map((m, i) => {
    const row = changes.find((r) => r.slot === i)
    return !row || row.raw === m.spd ? m : { ...m, spd: row.raw, relicFit: undefined }
  })
}
// 这里只推算不受战斗内插队影响的时间点，不调用策略搜索、战斗或网络。
export function previewAt(
  cfg: Config,
  slot: number,
  speed: number,
  other?: { slot: number; speed: number },
) {
  const units = cfg.team.map(resolve)
  for (const edit of [{ slot, speed }, ...(other ? [other] : [])]) {
    const m = cfg.team[edit.slot]
    const raw = adjustedSpeed(m, edit.speed - units[edit.slot].spd)
    if (raw != null) units[edit.slot] = resolve({ ...m, spd: raw })
  }
  const opts = [
    !!cfg.encounter,
    cfg.encounter?.techniques,
    cfg.encounter?.challenge,
    cfg.encounter?.challengeChoice,
  ] as const
  return units.map((u, i) => {
    const details = entryPanel(units, i, ...opts)
    const schedule = openingSchedule(units, i, cfg.cycles, ...opts)
    return {
      i,
      id: u.id,
      name: u.c.name,
      spd: u.spd,
      initial: details.initial,
      first: details.first,
      schedule,
    }
  })
}
export function pairSpeeds(cfg: Config, pair: Pair, key: 'x' | 'y') {
  const m = cfg.team[pair[key]],
    current = resolve(m).spd
  return Array.from({ length: 2 * pair.radius + 1 }, (_, n) => (n - pair.radius) * pair.step)
    .filter((delta) => adjustedSpeed(m, delta) != null)
    .map((delta) => current + delta)
}
export function firstChange(cfg: Config, slot: number, y: number, speeds: number[], goal: SpeedGoal) {
  const current = resolve(cfg.team[slot]).spd
  const base = previewAt(cfg, slot, current)
  const order = goal === 'order'
  const enough = (s: ReturnType<typeof previewAt>) =>
    order
      ? s[slot].schedule.length > 0 && s[slot].first < s[y].first - 1e-7
      : s[slot].schedule.length > base[slot].schedule.length
  const eligible = speeds.filter((x) => (order && enough(base) ? x < current : x > current))
  // 只按有限的备选档估算。二分定位第一个达标档，既不穷举战斗也不改动真实装备。
  let lo = 0,
    hi = eligible.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (enough(previewAt(cfg, slot, eligible[m]))) hi = m
    else lo = m + 1
  }
  return eligible[lo]
}
export function metric(p: SpeedPoint, goal: SpeedGoal, y: number) {
  if (goal === 'turns') return p.turns
  if (goal === 'order') return p.firstRate[y]
  if (goal === 'stage') return p.stageScore
  return p.damage300
}
export function bestSingle(points: SpeedPoint[], current: SpeedPoint, goal: SpeedGoal, y: number) {
  const distance = (x: SpeedPoint) => Math.abs(x.spd - current.spd)
  return points.reduce((a, b) => {
    const v = metric(b, goal, y),
      old = metric(a, goal, y)
    if (v === null) return a
    if (old === null) return b
    const lead =
      v - old ||
      (goal === 'stage'
        ? b.winRate - a.winRate ||
          b.aliveRate - a.aliveRate ||
          b.score - a.score ||
          (a.clearAV ?? Infinity) - (b.clearAV ?? Infinity)
        : 0) ||
      b.damage300 - a.damage300 ||
      distance(a) - distance(b)
    return lead > 1e-8 ? b : a
  }, current)
}
