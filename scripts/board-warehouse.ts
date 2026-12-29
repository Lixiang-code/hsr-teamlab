import { pathToFileURL } from 'node:url'
import { optimizer } from './boardOptimizers'
import {
  warehouseVersion,
  warehousePlanFile,
  warehouseCacheFile,
  warehouseRunLimit,
  getWarehouseCache,
  evaluateWarehouse,
} from './boardWarehouse'

export const { runSlice: runWarehouseSlice, main } = optimizer({
  kind: 'warehouse',
  schema: warehouseVersion,
  planFile: warehousePlanFile,
  cacheFile: warehouseCacheFile,
  runLimit: warehouseRunLimit,
  cache: getWarehouseCache,
  solve: evaluateWarehouse,
})
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main()
