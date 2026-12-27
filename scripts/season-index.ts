// 由发布所用的节点文件生成轻量索引。换关只读该索引，不启用战斗工作线程。
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { version } from '../src/engine/model'
import { lineups } from '../src/engine/lineups'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { teamOutfits } from '../src/engine/benchKits'
import { seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'

const ids = lineups.map((l) => l.id)
const stamps: Record<string, string> = {}
const targets: Record<string, [number, string | null][][]> = {}
let runs = 0
for (const target of seasonTargets) {
  const data: SeasonSnapshot = JSON.parse(
    readFileSync(new URL('../public/season/' + target.id + '.json', import.meta.url), 'utf8'),
  )
  assert.equal(data.id, target.id)
  assert.equal(data.version, version)
  assert.equal(data.samples, benchSamples)
  assert.ok(data.stamp)
  stamps[target.id] = data.stamp
  runs += data.runs
  assert.equal(data.rows.length, benchGrades.length)
  targets[target.id] = data.rows.map((rows, g) => {
    assert.deepEqual(
      rows.map((x) => x.id),
      ids,
    )
    return rows.map((row, i) => {
      const line = lineups[i]
      const k = teamOutfits(line, benchGrades[g]).findIndex((roles) =>
        line.team.every((id) => (roles[id] ?? 'main') === (row.roles[id] ?? 'main')),
      )
      assert.ok(k >= 0)
      return [k, row.choice ?? null]
    })
  })
}
const path = new URL('../src/engine/seasonPicks.json', import.meta.url)
if (process.argv.includes('--check'))
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { ids, targets, stamps })
else writeFileSync(path, JSON.stringify({ ids, targets, stamps }) + '\n')
console.log('赛期统计', seasonTargets.length, '节点', runs, '场')
