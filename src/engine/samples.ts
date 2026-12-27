// 只传递汇总用数值，不复制战斗内的目标、状态和时间线。
// 每个样本占一行。跨线程后按全局样本号还原，避免改变浮点加法顺序。
import { kingFields, kingStage, emptyKingBalance } from './challengeKing'
import { damageTagKeys, emptyDamageTags } from './damageTags'
import { resolve, type Config } from './model'
import { getStage } from './stages'
import type { BossProgress } from './battleProgress'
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
// 整场、前 300 AV 各占一组同序列，独立于各波和各目标的可变长字段。
const COMBAT = sums.length + 9 + 2 * damageTagKeys.length
const WAVE = 5,
  TARGET = 4
// 无主位时以 phases=0 标识空记录。phase=0 是末波尚未入场的有效记录。
const HEALTH = 4
function healthColumns(c: Config) {
  const f = c.encounter
  if (!f?.waves && !f?.enemies) return 0
  const stage = getStage(f.challenge)
  if (stage?.peak) return HEALTH * 2
  return stage?.neutral || stage?.mode === 'pf' ? 0 : HEALTH
}
function writeHealth(rows: Float64Array, off: number, value: BossProgress) {
  rows[off] = value.remaining
  rows[off + 1] = value.total
  rows[off + 2] = value.phase
  rows[off + 3] = value.phases
}
function readHealth(rows: Float64Array, off: number): BossProgress | undefined {
  const phases = rows[off + 3]
  if (!phases) return
  return { remaining: rows[off], total: rows[off + 1], phase: rows[off + 2], phases }
}
function strideFor(c: Config, health: number) {
  const f = c.encounter
  return (
    TEAM +
    (kingStage(f?.challenge) ? kingFields.length : 0) +
    (f ? COMBAT + health + (f.waves?.length ?? 0) * WAVE + (f.enemies?.length ?? 0) * TARGET : 0)
  )
}
export function width(c: Config) {
  return strideFor(c, healthColumns(c))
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
    health = healthColumns(c),
    stride = strideFor(c, health),
    withKing = !!kingStage(c.encounter?.challenge),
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
    if (withKing) for (const k of kingFields) rows[off++] = f.kingBalance?.[k] ?? 0
    for (const k of sums) rows[off++] = f[k]
    for (const k of damageTagKeys) rows[off++] = f.damageTags[k]
    for (const k of damageTagKeys) rows[off++] = f.damageTags300[k]
    rows[off++] = f.stageScore ?? NaN
    rows[off++] = f.clearAV ?? NaN
    rows[off++] = f.breakAV ?? NaN
    rows[off++] = Number(f.alive)
    rows[off++] = f.mechanicLoss ? 2 : Number(f.defeat)
    rows[off++] = f.spentCycles
    rows[off++] = f.endAV
    rows[off++] = f.remainingHP
    if (health && f.bossProgress) writeHealth(rows, off, f.bossProgress)
    if (health > HEALTH && f.bossAtZero) writeHealth(rows, off + HEALTH, f.bossAtZero)
    off += health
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
  const health = healthColumns(c)
  let off = strideFor(c, health) * index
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
  const damageTags = emptyDamageTags()
  const damageTags300 = emptyDamageTags()
  for (const k of damageTagKeys) damageTags[k] = rows[off++]
  for (const k of damageTagKeys) damageTags300[k] = rows[off++]
  const stageScore = nullable(rows[off++]) ?? undefined,
    clearAV = nullable(rows[off++]),
    breakAV = nullable(rows[off++]),
    alive = !!rows[off++],
    loss = rows[off++],
    spentCycles = rows[off++],
    endAV = rows[off++],
    remainingHP = rows[off++]
  const bossProgress = health ? readHealth(rows, off) : undefined
  const bossAtZero = health > HEALTH ? readHealth(rows, off + HEALTH) : undefined
  off += health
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
      damageTags,
      damageTags300,
      ...(kingBalance ? { kingBalance } : {}),
      stageScore,
      clearAV,
      breakAV,
      alive,
      defeat: !!loss,
      ...(loss === 2 ? { mechanicLoss: true } : {}),
      spentCycles,
      endAV,
      remainingHP,
      ...(bossProgress ? { bossProgress } : {}),
      ...(bossAtZero ? { bossAtZero } : {}),
      waves,
      enemies,
    },
  }
}
