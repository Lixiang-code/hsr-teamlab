// 按站位依次保存四人伤害、四人给队友的保护量、团队总伤和通关行动值。
export type RoleSample = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number | null,
]

export function validRoleSample(row: unknown): row is RoleSample {
  if (!Array.isArray(row) || row.length !== 10) return false
  for (let i = 0; i < 9; i++) if (!Number.isSafeInteger(row[i]) || row[i] < 0) return false
  return row[9] === null || (Number.isFinite(row[9]) && row[9] >= 0)
}

// 仅完整时限的速通与对应评分靶合跑时启用。遇到评分锁血分歧就放弃这份快照。
export type RatingWindow = {
  diverged: boolean
  at300?: { intact: boolean; wipe: boolean; kills: number }
}

/** 按站位记录实际提供给队友的保护量。仅用于定位采样，不参与战斗判定。 */
export class RoleMeter {
  readonly protectedHp: number[] = [0, 0, 0, 0]
  private damage300?: number[]
  declare ratingWindow?: RatingWindow

  // 速通可能持续到 300 之后。先冻结四人的贡献，结算时仍使用整场的实际通关时间。
  capture300(units: readonly { damage: number }[]) {
    this.damage300 ??= units.map((u) => Math.round(u.damage))
  }

  add(source: number, target: number, amount: number) {
    if (
      !this.damage300 &&
      source !== target &&
      source >= 0 &&
      source < this.protectedHp.length &&
      amount > 0
    )
      this.protectedHp[source] += amount
  }

  sample(r: {
    units: { damage: number }[]
    total: number
    damage300: number
    combat?: { clearAV: number | null } | null
  }): RoleSample {
    if (!r.combat || (!this.damage300 && r.total !== r.damage300))
      throw Error('缺少前 300 行动值的个人贡献快照')
    const row = [
      ...(this.damage300 ?? r.units.map((u) => Math.round(u.damage))),
      ...this.protectedHp.map(Math.round),
      Math.round(r.damage300),
      r.combat.clearAV,
    ]
    if (!validRoleSample(row)) throw Error('贡献数据异常')
    return row
  }
}
