// 在追加的公开评分靶样本上核对初筛漏选。筛选和基准只读原始批次的前半段。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Batch } from './box-cone-trials'
import { rankCones } from './box-cone-ranking'

const [first, ...files] = process.argv.slice(2)
if (!first || !files.length) throw Error('请依次给出一个评分靶的原始 JSONL 和一个或多个追加 JSONL')
const read = (file: string): Batch[] =>
  readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
const hero = (b: Batch) => b.team[b.focus].id
const initial = read(first)
const more = files.flatMap(read)
const byId = new Map(initial.map((b) => [hero(b), b]))
assert.equal(byId.size, initial.length)
assert.equal(new Set(more.map(hero)).size, more.length)
const stats = () => ({ selected: 0, missed: 0 })
const counts = { primary: stats(), fixed: stats(), revisit: stats() }
let total = 0,
  worth = 0
for (const next of more) {
  const base = byId.get(hero(next))
  assert(base && base.lineup && base.rule === 'damage' && next.start >= base.start + base.n * 2)
  const meta = ({ n, start, tests, ...rest }: Batch) => rest
  assert.deepEqual(meta(base), meta(next))
  const rank = rankCones(base)
  const baseline = rank.options.find((t) => t.cone === rank.anchor)!
  const check = next.tests.find((t) => t.cone === rank.anchor && t.rank === 5)!
  const byKey = new Map(next.tests.map((t) => [t.cone + '/' + t.rank, t]))
  assert.equal(byKey.size, rank.options.length)
  for (const option of rank.options) {
    const other = byKey.get(option.cone + '/' + option.rank)!
    assert(2 * next.n === other.rows.length && check.rows.length === other.rows.length)
    let higher = 0,
      sum = 0,
      ref = 0
    for (const [i, t] of other.rows.entries()) {
      const score = check.rows[i].damage
      sum += t.damage
      ref += score
      if (t.damage > score) higher++
    }
    const good = sum > 1.03 * ref && higher > next.n
    total++
    if (good) worth++
    const picked = {
      primary: option.primary,
      fixed:
        option.current || option.cone === '21064' || option.screen.avg >= 0.97 * baseline.screen.avg,
      revisit: option.revisit,
    }
    for (const key of Object.keys(picked) as (keyof typeof picked)[]) {
      if (picked[key]) counts[key].selected++
      else if (good) counts[key].missed++
    }
  }
}
console.log(
  JSON.stringify({ stage: initial[0].stage, heroes: more.length, total, worth, counts }, null, 2),
)
