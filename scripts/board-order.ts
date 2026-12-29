import { pathToFileURL } from 'node:url'
import { optimizer } from './boardOptimizers'
import {
  orderSchema,
  orderPlanFile,
  orderCacheFile,
  orderRunLimit,
  getOrderCache,
  evaluateOrder,
} from './boardOrder'

export { optimizerCompatible as orderCompatible } from './boardOptimizers'
export const { runSlice: runOrderSlice, main } = optimizer({
  kind: 'order',
  schema: orderSchema,
  planFile: orderPlanFile,
  cacheFile: orderCacheFile,
  runLimit: orderRunLimit,
  cache: getOrderCache,
  solve: evaluateOrder,
})
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main()
