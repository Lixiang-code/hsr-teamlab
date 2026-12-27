import {
  pairSchema,
  resolve,
  scanSchema,
  type Config,
  type Member,
  type Pair,
  type Scan,
} from './model'

// 预览和推演共用同一套档位。这里不训练策略、不执行战斗。
export function speedBounds(m: Member) {
  const current = resolve(m).spd
  if (m.mode === 'panel') return { min: 1, max: 400, current }
  // 只调整固定速度，基础速度、光锥、行迹和百分比词条保留。
  const min = resolve({ ...m, spd: 0 }).spd
  return { min, max: min + 400, current }
}

function samplesPerSpeed(c: Config, pair: boolean) {
  if (pair || c.encounter) return c.encounter?.challenge ? 4 : 32
  return c.team.some((u) => u.id === '1002' || u.id === '1201' || (u.id === '1106' && c.enemyRes > 0))
    ? 16
    : 1
}

// 原速保留小数尾数，避免改变同速先后与刚好跨线的装备效果。
export function adjustedSpeed(m: Member, delta: number) {
  const raw = delta === 0 ? m.spd : Math.round((m.spd + delta) * 1e9) / 1e9
  if (raw < (m.mode === 'panel' ? 1 : 0) || raw > 400) return null
  return raw
}

export function previewScan(cfg: Config, scan: Scan) {
  const valid = scanSchema.safeParse(scan).success
  const member = cfg.team[scan.slot] ?? cfg.team[0]
  const bounds = speedBounds(member)
  const speeds: number[] = []
  const rawSpeeds: number[] = []
  let skipped = 0
  if (valid) {
    for (let i = 0; i <= 250; i++) {
      const value = scan.min + i * scan.step
      if (value > scan.max + 1e-8) break
      // 先判断边界再量化。非整数的装备下界或原速若直接舍入，可能落在区间之外。
      const precise = [bounds.current, bounds.min, bounds.max].find((v) => Math.abs(value - v) < 1e-6)
      // 非中心档与双人扫描使用相同精度，避免两人本应同速却因舍入颠倒。
      const spd = precise ?? Math.round(value * 1e9) / 1e9
      const raw = adjustedSpeed(member, spd - bounds.current)
      if (raw == null) {
        skipped++
        continue
      }
      speeds.push(spd)
      rawSpeeds.push(raw)
    }
  }
  const includesCurrent = speeds.includes(bounds.current)
  const samples = samplesPerSpeed(cfg, false)
  const count = speeds.length
  return {
    ...bounds,
    speeds,
    rawSpeeds,
    count,
    skipped,
    includesCurrent,
    samples,
    // 仅统计扫描本身。网格没有命中原速时，另做一次同样本对照。
    trials: valid ? (count + Number(!includesCurrent)) * samples : 0,
  }
}

export function previewPair(cfg: Config, p: Pair) {
  const samples = samplesPerSpeed(cfg, true)
  if (!pairSchema.safeParse(p).success)
    return { count: 0, skipped: 0, samples, trials: 0, xCount: 0, yCount: 0 }
  function axisCount(m: Member) {
    let n = 0
    for (let i = -p.radius; i <= p.radius; i++) if (adjustedSpeed(m, i * p.step) != null) n++
    return n
  }
  const xCount = axisCount(cfg.team[p.x])
  const yCount = axisCount(cfg.team[p.y])
  const count = xCount * yCount
  return {
    count,
    skipped: (2 * p.radius + 1) ** 2 - count,
    samples,
    trials: count * samples,
    xCount,
    yCount,
  }
}
