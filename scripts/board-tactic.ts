import { pathToFileURL } from 'node:url'
import { optimizer } from './boardOptimizers'
import {
  tacticSchema,
  tacticPlanFile,
  tacticCacheFile,
  tacticRunLimit,
  getTacticCache,
  evaluateTactic,
} from './boardTactic'

export const { runSlice: runTacticSlice, main } = optimizer({
  kind: 'tactic',
  schema: tacticSchema,
  planFile: tacticPlanFile,
  cacheFile: tacticCacheFile,
  runLimit: tacticRunLimit,
  cache: getTacticCache,
  solve: evaluateTactic,
})
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main()
