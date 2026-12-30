// 供个人 BOX 按需查询。调用方传入静态表，模块不发起请求，也不导入评分或战斗引擎。
export type BoxConeScore = {
  cone: string
  rank: number
  relative: number | null
  current: boolean
  primary: boolean
  revisit: boolean
  baseOnly: boolean
  atk?: number
  shield?: number
}

type PackedScore = [
  cone: string,
  rank: number,
  hundredths: number | null,
  flags: number,
  atk?: number,
  shield?: number,
]
export type BoxConeTable = {
  schema: 1
  version: string
  complete: boolean
  groups: Record<
    string,
    [
      lineup: string,
      seed: number,
      start: number,
      samples: number,
      anchor: string,
      options: PackedScore[],
    ]
  >
}

export const coneScoreKey = (id: string, role: string, stage: string) => [id, role, stage].join('/')
const current = 1,
  primary = 2,
  revisit = 4,
  baseOnly = 8

// 先按未取整的试验结果排序，再存到 0.01 分。不同光锥即使基础属性相同也各占一条。
export function packConeScore(option: BoxConeScore): PackedScore {
  const flags =
    (option.current ? current : 0) |
    (option.primary ? primary : 0) |
    (option.revisit ? revisit : 0) |
    (option.baseOnly ? baseOnly : 0)
  const value = option.relative === null ? null : Math.round(option.relative * 100)
  const row: PackedScore = [option.cone, option.rank, value, flags]
  if (option.atk !== undefined && option.shield !== undefined) row.push(option.atk, option.shield)
  return row
}

// 不跨定位或跨靶借分。current 指参考队原配，baseOnly 指异命途只取基础面板。
export function boxConeScores(table: BoxConeTable, id: string, role: string, stage: string) {
  if (table.schema !== 1) return
  const group = table.groups[coneScoreKey(id, role, stage)]
  if (!group) return
  const [lineup, seed, start, samples, anchor, rows] = group
  const options = rows.map(([cone, rank, value, flags, atk, shield]): BoxConeScore => ({
    cone,
    rank,
    relative: value === null ? null : value / 100,
    current: !!(flags & current),
    primary: !!(flags & primary),
    revisit: !!(flags & revisit),
    baseOnly: !!(flags & baseOnly),
    ...(atk === undefined ? {} : { atk, shield }),
  }))
  return { lineup, seed, start, samples, anchor, options }
}
