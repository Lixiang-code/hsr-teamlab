import { readFileSync, renameSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { builtInLineups } from '../src/engine/lineups'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'
import type { SearchMethod } from './scoutGroups'
import { getTarget, scout, type ScoutRequest } from './scoutSearch'
import { compareSearch, hiddenBenchmark } from './scoutBenchmark'

export { scout, type ScoutRequest }
export { compareSearch, hiddenBenchmark }

function cli() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      node: { type: 'string' },
      tier: { type: 'string' },
      pool: { type: 'string' },
      required: { type: 'string' },
      avoid: { type: 'string' },
      budget: { type: 'string' },
      top: { type: 'string' },
      seed: { type: 'string' },
      method: { type: 'string' },
      snapshot: { type: 'string' },
      hide: { type: 'string' },
      'no-refine': { type: 'boolean' },
      'built-in': { type: 'boolean' },
      rescue: { type: 'boolean' },
      gate: { type: 'boolean' },
      out: { type: 'string' },
    },
  })
  const action = positionals[0]
  if (positionals.length !== 1 || !['discover', 'hide', 'compare'].includes(action))
    throw Error(
      '用法：scout.ts discover|hide|compare --node 节点 --tier 档位编号 [--budget 场次] [--out 文件]',
    )
  const node = getTarget(v.node ?? '').id
  const method = v.method ?? 'directed'
  if (v.rescue && (action !== 'discover' || method !== 'directed'))
    throw Error('--rescue 仅用于定向探索 discover')
  if (v.gate && (action !== 'discover' || method !== 'directed'))
    throw Error('--gate 仅用于定向探索 discover')
  if (!['directed', 'five', 'full', 'random', 'enumerate'].includes(method)) throw Error('未知搜索方法')
  const input: ScoutRequest = {
    node,
    tier: Number(v.tier),
    budget: Number(v.budget ?? 500),
    top: Number(v.top ?? 2),
    seed: Number(v.seed ?? 0),
    pool: v.pool?.split(','),
    required: v.required?.split(','),
    avoid: v.avoid?.split(','),
    method: method as SearchMethod,
    refine: !v['no-refine'],
    rescue: v.rescue,
    gate: v.gate,
    source: v['built-in'] ? builtInLineups : undefined,
  }
  let history: SeasonSnapshot | undefined
  if (action === 'hide' || v.snapshot) {
    const path = v.snapshot ?? join('public', 'season', node + '.json')
    if (v.out && resolve(v.out) === resolve(path)) throw Error('报告路径须与历史快照路径分开')
    history = JSON.parse(readFileSync(path, 'utf8'))
    input.history = history
  }
  const result =
    action === 'hide'
      ? hiddenBenchmark({ ...input, history: history! }, Number(v.hide ?? 4))
      : action === 'compare'
        ? compareSearch(input)
        : scout(input)
  const payload = JSON.stringify(result, null, 2) + '\n'
  if (v.out) {
    mkdirSync(dirname(v.out), { recursive: true })
    const temp = v.out + '.' + process.pid + '.tmp'
    writeFileSync(temp, payload)
    renameSync(temp, v.out)
  } else process.stdout.write(payload)
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) cli()
