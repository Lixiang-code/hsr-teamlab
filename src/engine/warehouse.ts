import type { Config } from './model'
import { z } from './schema'

// 只有整组六场选定的条件能随上榜方案传给客户端。0 表示持有阿哈、没有专锥。
export const warehouseSchema = z.strictObject({
  moon: z.boolean(),
  wall: z.boolean(),
  aha: z.union([z.literal(0), z.literal(1), z.literal(5)]).optional(),
})
export type WarehouseChoice = z.infer<typeof warehouseSchema>
export const topWarehouseSchema = warehouseSchema.refine((v) => v.moon && v.wall && v.aha !== 1)
export const extraWarehouseSchema = z
  .array(
    z.strictObject({
      choice: warehouseSchema.refine(
        (c) => c.aha !== 5 && Number(c.moon) + Number(c.wall) + Number(c.aha != null) === 1,
      ),
      bestAV: z.number().nonnegative().nullable(),
      bestTurn: z.number().int().nonnegative().nullable(),
      score: z.number().nonnegative().nullable(),
      sample: z.number().int().min(0).max(5),
      passed: z.number().int().min(1).max(6),
      runs: z.literal(6),
    }),
  )
  .max(4)
export type WarehouseResult = {
  choice: WarehouseChoice
  score: number | null
  bestTurn: number | null
  bestAV: number | null
  sample: number
  passed: number
  runs: number
}

// 触发记录只活一场。独立换波浅拷贝会带上同一对象，JSON 和 worker 不会带走试算状态。
const session = Symbol('warehouse')
type Session = WarehouseChoice & {
  moonUsed: boolean
  seen: Set<keyof WarehouseChoice>
}
type Probed = Config & { [session]?: Session }
export function warehouse(c?: Config) {
  return (c as Probed | undefined)?.[session]
}
export function warehouseConfig(c: Config, options: Partial<WarehouseChoice>): Config {
  const state: Session = {
    moon: false,
    wall: false,
    ...options,
    moonUsed: false,
    seen: new Set(),
  }
  const result: Probed = { ...c, [session]: state }
  return result
}
export function beginWarehouse(c: Config) {
  const state = warehouse(c)
  if (!state) return c.warehouse ? warehouseConfig(c, c.warehouse) : c
  state.moonUsed = false
  state.seen.clear()
  return c
}
export function markWarehouse(c: Config, key: keyof WarehouseChoice) {
  warehouse(c)?.seen.add(key)
}
