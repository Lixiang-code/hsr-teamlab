// 限本机回环地址。每一对请求使用相同输入，轮次之间更换种子和启动顺序，比较解压后的完整战报。
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'

const [left, right, count = '3', pick = '全部', start = '3026'] = process.argv.slice(2)
const ports = [left, right].map(Number)
if (ports[0] === ports[1] || ports.some((x) => !Number.isInteger(x) || x < 1 || x > 65535))
  throw Error('请给出两个不同的本地服务端口')
const runs = Number(count),
  seed = Number(start)
assert.ok(Number.isInteger(runs) && runs >= 1 && runs <= 20 && Number.isInteger(seed) && seed >= 0)
const rows = [
  ['王棋', 'king-silver-e2', 1000],
  ['混沌双队', 'hall-1000', 1000],
  ['黄泉', 'ratings-1', 1000],
  ['黄泉对照', 'rush-acheron', 64],
  ['虚构对照', 'study-pf', 6],
  ['饮月对照', 'rush-luna-lower', 6],
  ['单人配速', 'speed-silver', 1],
  ['双人配速', 'speed-duo', 1],
  ['王棋预估', 'king-silver-e2', 1000, 2],
  ['黄泉预估', 'ratings-1', 1000, 2],
  ['智能对照', 'rush-acheron', 6, 0, 'smart'],
].filter(([name]) => pick === '全部' || pick.split(',').includes(name))
assert.ok(rows.length > 0, '未选择实验')
const base = (i) => 'http://127.0.0.1:' + ports[i]
const versions = await Promise.all(
  ports.map(async (_, i) => (await (await fetch(base(i) + '/api/health')).json()).version),
)
async function run(i, body, estimate) {
  const start = performance.now()
  const r = await fetch(base(i) + '/api/analyze' + (estimate ? '?estimate=' + estimate : ''), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'accept-encoding': 'gzip' },
    body,
  })
  const response = await r.text()
  const ms = performance.now() - start
  if (!r.ok) throw Error('HTTP ' + r.status + ' ' + response.slice(0, 100))
  return {
    ms: Math.round(ms),
    data: response.replaceAll('"version":"' + versions[i] + '"', '"version":"相同口径"'),
  }
}
function median(xs) {
  const v = xs.slice().sort((a, b) => a - b)
  return (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2
}
for (const [label, name, n, estimate = 0, strategy] of rows) {
  const q = JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url)))
  const times = [[], []]
  for (let pass = -1; pass < runs; pass++) {
    for (const c of [q.config, q.baseline, q.hall?.lower, q.hall?.third].filter(Boolean)) {
      c.samples = n
      c.seed = seed + pass + 1
      if (strategy) c.strategy = strategy
    }
    const body = JSON.stringify(q)
    const pair = []
    for (const i of pass % 2 ? [0, 1] : [1, 0]) pair[i] = await run(i, body, estimate)
    assert.ok(pair[0].data === pair[1].data, label + ' 两份报告不相同，种子 ' + q.config.seed)
    const ms = pair.map((x) => x.ms)
    console.error(label, pass < 0 ? '预热' : '计时', q.config.seed, ...ms)
    if (pass >= 0) ms.forEach((t, i) => times[i].push(t))
  }
  const [before, after] = times.map(median)
  console.log(
    JSON.stringify({
      label,
      name,
      n,
      estimate,
      strategy,
      versions,
      times,
      before,
      after,
      speedup: before / after,
    }),
  )
}
