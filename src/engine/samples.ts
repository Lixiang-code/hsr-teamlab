// 只传递汇总用数值，不复制战斗内的目标、状态和时间线。
// 每个样本占一行。跨线程后按全局样本号还原，避免改变浮点加法顺序。
import { kingFields, kingStage, emptyKingBalance } from './challengeKing'
import { resolve, type Config } from './model'
import { run, type optimize } from './rotation'
export type ChosenPolicy = ReturnType<typeof optimize>
export type PreparedBatch = { policy: ChosenPolicy; rows: Float64Array }

const sums = [
  'kills',
  'taken',
  'healed',
  'direct',
  'breakDamage',
  'follow',
  'dot',
  'chain',
  'turbulence',
] as const
const TEAM = 2 + 4 * 3
const COMBAT = sums.length + 7
const WAVE = 5,
  TARGET = 4
export function width(c: Config) {
  const f = c.encounter
  return (
    TEAM +
    (kingStage(f?.challenge) ? kingFields.length : 0) +
    (f ? COMBAT + (f.waves?.length ?? 0) * WAVE + (f.enemies?.length ?? 0) * TARGET : 0)
  )
}
const nullable = (x: number) => (Number.isNaN(x) ? null : x)
export function sampleBlock(
  c: Config,
  policy: ChosenPolicy,
  start: number,
  count: number,
  options?: { speed?: boolean; guard?: () => void },
) {
  const t = c.team.map(resolve),
    stride = width(c),
    rows = new Float64Array(count * (stride + (options?.speed ? 4 : 0)))
  for (let j = 0; j < count; j++) {
    options?.guard?.()
    const r = run(
      c,
      t,
      policy,
      start + j,
      false,
      !!options?.speed && !c.encounter,
      undefined,
      options?.guard,
    )
    // 配速任务需逐样本比较先手。附在分块末尾，其他模式的行宽保持原样。
    if (options?.speed)
      for (let i = 0; i < 4; i++) rows[stride * count + 4 * j + i] = r.units[i].firstOrder
    let off = j * stride
    rows[off++] = r.total
    rows[off++] = r.damage300
    for (const u of r.units) {
      rows[off++] = u.turns
      rows[off++] = u.ults
      rows[off++] = u.damage
    }
    const f = r.combat
    if (!f) continue
    if (f.kingBalance) for (const k of kingFields) rows[off++] = f.kingBalance[k]
    for (const k of sums) rows[off++] = f[k]
    rows[off++] = f.stageScore ?? NaN
    rows[off++] = f.clearAV ?? NaN
    rows[off++] = f.breakAV ?? NaN
    rows[off++] = Number(f.alive)
    rows[off++] = Number(f.defeat)
    rows[off++] = f.spentCycles
    rows[off++] = c.encounter?.waves ? f.waves!.length : 0
    if (c.encounter?.waves) {
      for (const w of f.waves!) {
        rows[off++] = w.start
        rows[off++] = w.end ?? NaN
        rows[off++] = w.damage
        rows[off++] = w.kills
        rows[off++] = w.attacks
      }
    } else if (f.enemies) {
      for (const e of f.enemies) {
        rows[off++] = e.damage
        rows[off++] = e.turns
        rows[off++] = e.killAV ?? NaN
        rows[off++] = e.breakAV ?? NaN
      }
    }
  }
  return rows
}
export function unpack(c: Config, rows: Float64Array, index: number) {
  let off = width(c) * index
  const total = rows[off++]
  const damage300 = rows[off++]
  const units = Array.from({ length: 4 }, () => ({
    turns: rows[off++],
    ults: rows[off++],
    damage: rows[off++],
  }))
  if (!c.encounter) return { total, damage300, units, combat: null }
  const kingBalance = kingStage(c.encounter.challenge) ? emptyKingBalance() : undefined
  if (kingBalance) for (const k of kingFields) kingBalance[k] = rows[off++]
  const accumulated = {} as Record<(typeof sums)[number], number>
  for (const k of sums) accumulated[k] = rows[off++]
  const stageScore = nullable(rows[off++]) ?? undefined,
    clearAV = nullable(rows[off++]),
    breakAV = nullable(rows[off++]),
    alive = !!rows[off++],
    defeat = !!rows[off++],
    spentCycles = rows[off++]
  const reached = rows[off++]
  const waves = c.encounter.waves
    ? Array.from({ length: reached }, (_, j) => ({
        wave: j + 1,
        start: rows[off++],
        end: nullable(rows[off++]),
        damage: rows[off++],
        kills: rows[off++],
        attacks: rows[off++],
      }))
    : undefined
  const enemies = c.encounter.enemies?.some((e) => e.enemyId)
    ? undefined
    : c.encounter.enemies?.map(() => ({
        damage: rows[off++],
        turns: rows[off++],
        killAV: nullable(rows[off++]),
        breakAV: nullable(rows[off++]),
      }))
  return {
    total,
    damage300,
    units,
    combat: {
      ...accumulated,
      ...(kingBalance ? { kingBalance } : {}),
      stageScore,
      clearAV,
      breakAV,
      alive,
      defeat,
      spentCycles,
      waves,
      enemies,
    },
  }
}
