// 预先为每种默认配装与整套预算制表。计算独立于战斗随机流，线上只读最终的一阶矩。
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { planCatalog as rolePlans, gradedPlan, gradeAddress } from '../src/engine/relicPlanData'
import { solveBudgets } from '../src/engine/relicFarm'
import {
  subKeys,
  presets,
  type Packed,
  chances,
  mainKeyList,
  type RelicPlan,
} from '../src/engine/relicTypes'
import catalog from '../src/engine/catalog.json'

const output = new URL('../src/engine/relicExpected.json', import.meta.url)
const heroes = catalog.characters
  .filter((c) => /^[1234]\./.test(c.release))
  .map((x) => x.id)
  .sort()
assert.deepEqual(Object.keys(rolePlans).sort(), heroes)
const sets = new Map(catalog.sets.map((s) => [s.id, s.kind]))
const lookup: Record<string, number> = {}
const rows: Packed[][] = []
const cache = new Map<string, number>()
function store(id: string, mains: RelicPlan['mains'], weights: RelicPlan['weights']) {
  const signature = mains.join(',') + '/' + subKeys.map((k) => weights[k] ?? 0).join(',')
  if (!cache.has(signature)) {
    const calculated = solveBudgets(mains, weights, presets)
    assert.ok(
      calculated.every(
        (line) =>
          line.values.length === 72 && line.values.every((v) => Number.isSafeInteger(v) && v >= 0),
      ),
    )
    cache.set(signature, rows.length)
    rows.push(calculated)
  }
  lookup[id] = cache.get(signature)!
}
for (const id of heroes) {
  const roles = rolePlans[id]
  // 当前输入也占一个比较位。每个角色预设最多五项，保证手填面板可与全部候选一起比较。
  assert.ok(roles.length <= 5, id + ' 的配装超过单队比较容量')
  assert.equal(roles[0]?.key, 'main', id)
  assert.equal(new Set(roles.map((x) => x.key)).size, roles.length)
  for (const r of roles) {
    assert.ok(/^[a-z0-9-]+$/.test(r.key) && r.title.length > 0, id + ' ' + r.key)
    for (const grade of ['低', '中', '高', '极高', '作弊', '自定义'] as const) {
      const { mains, weights, source, sets: gear } = gradedPlan(r, grade)
      assert.ok(/^https:\/\//.test(source), id)
      for (const [j, main] of mainKeyList(mains).entries()) assert.ok(chances(j, main))
      for (const [j, set] of gear.entries()) assert.equal(sets.get(set), j === 2 ? 'planar' : 'cavern')
      for (const [key, w] of Object.entries(weights))
        assert.ok(
          (subKeys as readonly string[]).includes(key) && Number.isInteger(w) && w >= -10 && w <= 10,
          id + ' ' + key,
        )
      if (grade === '作弊' || grade === '自定义') continue
      const key = gradeAddress(id, r, grade)
      if (Object.hasOwn(lookup, key)) continue
      store(key, mains, weights)
      if (mains[0] === 'crit') store(key + ':cd', ['cd', mains[1], mains[2], mains[3]], weights)
    }
  }
}
const file = JSON.stringify({ presets, lookup, rows }) + '\n'
if (process.argv.includes('--check')) {
  assert.ok(readFileSync(output, 'utf8') === file, '期望表过期，请运行 npm run relics:update')
} else writeFileSync(output, file)
console.log('覆盖 ' + heroes.length + ' 个形态，' + rows.length + ' 种组合，字节 ' + file.length)
