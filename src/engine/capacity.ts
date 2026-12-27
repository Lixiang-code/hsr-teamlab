import raw from './catalog.json'
const elationIds = new Set(raw.characters.filter((x) => x.path === '欢愉').map((x) => x.id))

/** 共享战技点上限同时用于输入校验、策略、预览和回放。 */
export function pointLimit(
  team: readonly { id: string; eidolon?: number; mode?: string; cone?: string }[],
) {
  const spark = team.find((m) => m.id === '1306')
  const parade = team.some((x) => x.mode === 'gear' && x.cone === '23053' && elationIds.has(x.id))
    ? Math.min(3, team.filter((x) => elationIds.has(x.id)).length)
    : 0
  return (
    (spark ? ((spark.eidolon ?? 0) >= 4 ? 8 : 7) : 5) +
    (team.some((x) => x.id === '1015') ? 2 : 0) +
    (team.some((x) => x.id === '1508') ? 2 : 0) +
    parade
  )
}

// 非标准资源的储存上限和施放门槛可能不同。查询上限时不修改角色实际可用能量。
export function resourceLimit(u: { id: string; cap: number; eidolon?: number }) {
  if (u.id === '1506') return 1059
  if (u.id === '1511') return 10
  if (u.id === '1507') return 240
  if (u.id === '1505') return 720
  if (u.id === '1512' && (u.eidolon ?? 0) >= 6) return 280
  if (u.id === '1014') return u.cap + ((u.eidolon ?? 0) >= 6 ? 200 : 120)
  if (u.id === '1407') return 68000
  if (u.id === '1415') return 27
  return u.cap
}
export function resourceName(id: string) {
  return (
    (
      {
        '1506': '隐藏分',
        '1511': '愿力',
        '1308': '残梦',
        '1220': '飞黄',
        '1407': '新蕊',
        '1408': '火种',
        '1415': '追忆',
      } as Record<string, string>
    )[id] ?? '能量'
  )
}
