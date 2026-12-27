import { readFileSync } from 'node:fs'
import { querySchema } from './engine/model'
import { newLineup } from './engine/relics'
import { analyze } from './engine/analysis'
import { previewPair, previewScan } from './engine/speedGrid'
import { estimate } from './engine/estimate'
import { SimulationPool, defaultThreads } from './api/runner'

const args = process.argv.slice(2)
const path = args.find((x) => !x.startsWith('--'))
const query = querySchema.parse(path ? JSON.parse(readFileSync(path, 'utf8')) : { config: newLineup() })
const quick = args.find((x) => x === '--estimate' || x.startsWith('--estimate='))
async function calculate() {
  const precision = Number(quick?.split('=')[1] ?? 2)
  const threads = args.includes('--serial') ? 1 : defaultThreads()
  // 命令行每次启动都要加载工作线程。较小任务和静态解析仍然直接运行。
  const c = query.config
  const sweep = query.scan
    ? previewScan(c, query.scan).trials
    : query.pair
      ? previewPair(c, query.pair).trials
      : 0
  const jobs = c.samples * (query.hall?.third ? 3 : query.hall || query.baseline ? 2 : 1)
  const parallel = quick
    ? !!(c.encounter && !sweep && (query.baseline || query.hall))
    : sweep + jobs >= 256 || (sweep > 0 && c.strategy === 'smart')
  if (threads <= 1 || !parallel) return quick ? estimate(query, precision) : analyze(query)
  const pool = new SimulationPool(new URL('./api/worker-dev.mjs', import.meta.url), threads)
  try {
    return quick ? await pool.estimate(query, precision) : await pool.analyze(query)
  } finally {
    await pool.close()
  }
}
process.stdout.write(JSON.stringify(await calculate(), null, 2) + '\n')
