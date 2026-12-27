// 从工程根目录运行。所有乘区已预先提供，计时不包含收集数据或推进战斗状态。
import { createRequire } from 'node:module'
import { performance } from 'node:perf_hooks'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const { direct } = await import(resolve('src/engine/math.ts'))
const native = createRequire(import.meta.url)(
  process.argv[2] ? resolve(process.argv[2]) : './direct.node',
)
const n = 8192,
  x = new Float64Array(n * 10),
  a = new Float64Array(n),
  b = new Float64Array(n)
for (let i = 0; i < n; i++) {
  x.set(
    [
      2300 + i * 1.17,
      i % 330,
      (i * 7) % 20,
      i % 10 ? i % 310 : 0,
      80,
      95 + (i % 26),
      i % 120,
      (i % 61) - 30,
      i % 43,
      i % 6 ? 1 : 0,
    ],
    i * 10,
  )
}
function js() {
  for (let i = 0, j = 0; i < n; i++, j += 10)
    a[i] = direct({
      raw: x[j],
      bonus: x[j + 1],
      weaken: x[j + 2],
      critExtra: x[j + 3],
      level: x[j + 4],
      enemy: x[j + 5],
      shred: x[j + 6],
      resistance: x[j + 7],
      vulnerability: x[j + 8],
      broken: !!x[j + 9],
    })
}
function call() {
  for (let i = 0; i < n; i++) native(x, b, i, 1)
}
function block() {
  native(x, b, 0, n)
}
js()
call()
assert.deepEqual(a, b)
b.fill(0)
block()
assert.deepEqual(a, b)
const methods = { js, call, block },
  times = { js: [], call: [], block: [] }
const reps = 128
for (let r = -1; r < 7; r++) {
  for (const k of r % 2 === 0 ? ['js', 'call', 'block'] : ['block', 'call', 'js']) {
    const now = performance.now()
    for (let j = 0; j < reps; j++) methods[k]()
    if (r >= 0) times[k].push(performance.now() - now)
  }
}
assert.deepEqual(a, b)
const median = Object.fromEntries(
  Object.entries(times).map(([k, t]) => [
    k,
    +t
      .slice()
      .sort((a, b) => a - b)[3]
      .toFixed(3),
  ]),
)
console.log(JSON.stringify({ n, reps, median, times }, null, 2))
