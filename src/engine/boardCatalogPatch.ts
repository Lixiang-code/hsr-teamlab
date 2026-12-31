import { applyBoardPatch, diffBoard, type BoardPatch } from './boardPatch'
import type { SeasonIndex } from './benchWinners'
import type { OrderPlan } from './lineups'

// 配速方案的下标引用依赖原始次序。新增一个方案不应为后面上万项都传送移动指令。
// 连续未变化的项只存起始下标和长度，新增或改动的项存原值。
type Run = [start: number, count: number] | OrderPlan
export type CatalogPatch = { patch: BoardPatch; orders?: Run[] }

export function catalogPatch(before: SeasonIndex, after: SeasonIndex): CatalogPatch {
  const { orders } = after
  if (!orders) return { patch: diffBoard(before, after, 80000) }
  const refs = new Map(before.orders?.map((o, i) => [JSON.stringify(o), i]))
  const runs: Run[] = []
  for (const plan of orders) {
    const i = refs.get(JSON.stringify(plan))
    const last = runs.at(-1)
    if (i == null) runs.push(plan)
    else if (Array.isArray(last) && last[0] + last[1] === i) last[1]++
    else runs.push([i, 1])
  }
  // 保留 orders 原有的键位置，回填后可以逐字节校验整份目录。
  return { patch: diffBoard(before, { ...after, orders: before.orders ?? [] }, 80000), orders: runs }
}

export function restoreCatalog(before: SeasonIndex, delta: CatalogPatch) {
  const data = applyBoardPatch(before, delta.patch) as SeasonIndex
  if (!delta.orders) return data
  const source = before.orders ?? []
  const orders: OrderPlan[] = []
  const used = new Set<number>()
  for (const part of delta.orders) {
    if (!Array.isArray(part)) orders.push(part)
    else {
      const [start, count] = part
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(count) ||
        start < 0 ||
        count < 1 ||
        start + count > source.length
      )
        throw Error('调速目录范围无效')
      for (let i = start; i < start + count; i++) {
        if (used.has(i)) throw Error('调速目录重复')
        used.add(i)
        orders.push(source[i])
      }
    }
  }
  return { ...data, orders }
}
