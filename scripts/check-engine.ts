// 用发布版与候选版分别跑同一输入。保留策略选择、逐次命中、战斗时钟以及无日志批量分支。
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

async function engine(root: string) {
  const at = (module: string) =>
    pathToFileURL(join(resolve(root), 'src', 'engine', module + '.ts')).href
  const model: typeof import('../src/engine/model') = await import(at('model'))
  const rotation: typeof import('../src/engine/rotation') = await import(at('rotation'))
  const { analysisConfigs }: typeof import('../src/engine/hall') = await import(at('hall'))
  return { model, rotation, configs: (q: unknown) => analysisConfigs(model.querySchema.parse(q)) }
}
const dir = process.argv[2]
if (!dir || resolve(dir) === resolve('.')) throw Error('请提供对照源码根目录（含依赖）')
const old = await engine(dir),
  current = await engine('.')
const inputs = readdirSync('examples')
  .filter((f) => f.endsWith('.json'))
  .sort()
let queries = 0,
  builds = 0,
  logged = 0,
  silent = 0,
  events = 0,
  hits = 0
for (const f of inputs) {
  const q = JSON.parse(readFileSync(join('examples', f), 'utf8'))
  if (!q.config?.team || q.report || q.sides) continue
  const a = old.configs(q),
    b = current.configs(q)
  assert.deepEqual(a, b, f)
  queries++
  for (let i = 0; i < a.length; i++) {
    const left = a[i],
      right = b[i]
    const t1 = left.team.map(old.model.resolve),
      t2 = right.team.map(current.model.resolve)
    const p1 = old.rotation.optimize(left, t1),
      p2 = current.rotation.optimize(right, t2)
    assert.deepEqual(p1, p2, f + ' 策略')
    for (const sample of [0, 7, 2026]) {
      const log = sample === 0
      const v = old.rotation.run(left, t1, p1, sample, log),
        w = current.rotation.run(right, t2, p2, sample, log)
      assert.deepEqual(w, v, f + ' 第 ' + (i + 1) + ' 队样本 ' + sample)
      if (log) {
        ++logged
        events += w.events.length
        for (const e of w.events) hits += e.segments?.length ?? 0
      } else ++silent
    }
    builds++
  }
  if (queries % 10 === 0) console.error('通过', queries, f)
}
console.log(
  JSON.stringify({
    base: old.model.version,
    current: current.model.version,
    queries,
    builds,
    logged,
    silent,
    events,
    hits,
  }),
)
