// 本地 HTTP 服务的完整推演与快速预估对照。不向远端发送面板。
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { deepStrictEqual } from 'node:assert'
import type { Analysis } from '../src/engine/analysis'
import type { Estimate } from '../src/engine/estimate'
import { querySchema } from '../src/engine/model'

const [source = 'examples/hall.json', limit = '1000', repetitions = '3'] = process.argv.slice(2)
const port = Number(process.env.PORT ?? 8897)
const repeat = Number(repetitions)
if (
  !Number.isInteger(repeat) ||
  repeat < 1 ||
  repeat > 20 ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535
)
  throw Error('端口或计时轮数不正确')
const original = JSON.parse(readFileSync(source, 'utf-8'))
const input = querySchema.parse({ ...original, config: { ...original.config, samples: Number(limit) } })
if (input.scan || input.pair) throw Error('只接受单队、方案对照或双队关卡输入')
const body = JSON.stringify(input)
const run = async (quick: boolean) => {
  const start = performance.now()
  const response = await fetch(
    'http://127.0.0.1:' + port + '/api/analyze' + (quick ? '?estimate=2' : ''),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept-Encoding': 'identity' },
      body,
    },
  )
  if (!response.ok) throw Error('HTTP ' + response.status)
  const data = await response.json()
  return { ms: performance.now() - start, data }
}
async function bench(quick: boolean) {
  const warm = await run(quick)
  const times: number[] = []
  for (let k = 0; k < repeat; k++) {
    const r = await run(quick)
    deepStrictEqual(r.data, warm.data)
    times.push(r.ms)
  }
  const ordered = times.slice().sort((a, b) => a - b),
    i = repeat >> 1
  return {
    value: warm.data,
    measure: {
      warmMs: warm.ms,
      timesMs: times,
      medianMs: repeat % 2 ? ordered[i] : (ordered[i - 1] + ordered[i]) / 2,
    },
  }
}
const full = await bench(false),
  fast = await bench(true)
const a = full.value as Analysis,
  b = fast.value as Estimate
const sides = b.sides.map((s, j) => {
  const ref = j === 0 ? a.report : (a.hall?.lower ?? a.reference)!
  return {
    mode: s.mode,
    runs: s.runs,
    pilot: s.pilot,
    mean: s.mean,
    fullMean: ref.mean,
    estimatedHalfWidth: s.halfWidth,
    differencePct: ref.mean ? (s.mean / ref.mean - 1) * 100 : null,
  }
})
console.log(
  JSON.stringify(
    {
      samples: input.config.samples,
      seed: input.config.seed,
      full: full.measure,
      fast: fast.measure,
      sides,
    },
    null,
    2,
  ),
)
