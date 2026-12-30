import { boxCones, boxHeroes, type PersonalBox } from '../engine/personalBox'
import type { BoxKind } from './boxSession'

type Filters = { path?: string; element?: string; rarity?: number }
type Item = { id: string; rank: number }

// 浏览只列已登记的库存。编辑页的录入顺序、普通四星和任务光锥的默认规则保持独立。
export function browseItems(
  box: PersonalBox,
  kind: BoxKind,
  { path, element, rarity }: Filters = {},
): Item[] {
  const rows: (Item & { major: number; minor: number; rarity: number })[] = []
  function add(c: { id: string; release: string; rarity: number }, rank: number) {
    // 4.10 排在 4.9 前面，不能把版本号当小数比较。
    const [major, minor = 0] = c.release.split('.').map(Number)
    rows.push({ id: c.id, rank, major, minor, rarity: c.rarity })
  }
  if (kind === 'hero') {
    for (const c of boxHeroes) {
      const owned = box.heroes[c.id]
      if (!owned || (path && c.path !== path) || (element && c.element !== element)) continue
      add(c, owned.eidolon)
    }
  } else {
    for (const c of boxCones) {
      const owned = box.cones[c.id]
      if (!owned || (path && c.path !== path) || (rarity && c.rarity !== rarity)) continue
      for (const [rank, count] of Object.entries(owned)) if (count > 0) add(c, Number(rank))
    }
  }
  return rows
    .sort(
      (a, b) =>
        b.major - a.major ||
        b.minor - a.minor ||
        b.rarity - a.rarity ||
        b.rank - a.rank ||
        Number(a.id) - Number(b.id),
    )
    .map(({ id, rank }) => ({ id, rank }))
}
