// 由发布所用的节点文件生成轻量索引。换关只读该索引，不启用战斗工作线程。
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { isRetired } from '../src/engine/seasonLife'
import { version } from '../src/engine/model'
import { lineups, builtInLineups } from '../src/engine/lineups'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { teamOutfits, sameOutfit } from '../src/engine/benchKits'
import { seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonSnapshot } from '../src/engine/seasonRanking'

import { seasonLife } from '../src/engine/benchWinners'
const ids = lineups.map((l) => l.id)
const replays: Record<string, NonNullable<SeasonSnapshot['replay']>> = {}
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
  if (data.replay) replays[target.id] = data.replay
  runs += data.runs
  assert.equal(data.rows.length, benchGrades.length)
  targets[target.id] = data.rows.map((rows, g) => {
    const paused = new Set(
      (seasonLife() ?? [])
        .filter((e) => e.mode === target.mode && e.tier === g && isRetired(e))
        .map((e) => e.id),
    )
    assert.deepEqual(
      rows.map((x) => x.id),
      ids.filter((id) => !paused.has(id)),
    )
    const lookup = new Map(rows.map((r) => [r.id, r]))
    return ids.map((id, i) => {
      const row = lookup.get(id)
      if (!row) return [0, null]
      const line = lineups[i]
      const k = teamOutfits(line, benchGrades[g]).findIndex((roles) =>
        sameOutfit(line.team, roles, row.roles),
      )
      assert.ok(k >= 0)
      return [k, row.choice ?? null]
    })
  })
}
const discoveries = lineups.slice(builtInLineups.length).map(({ defense, ...line }) => line)
const path = new URL('../src/engine/seasonPicks.json', import.meta.url)
const previous = JSON.parse(readFileSync(path, 'utf8'))
const lifecycle = previous.lifecycle
// 离线重算不能沿用上一份配装、对照或赛期；动态发布器会从同批复核记录重新构建。
const findings =
  previous.findings && JSON.stringify(ids) === JSON.stringify(previous.ids)
    ? {
        ...previous.findings,
        items: previous.findings.items.filter(
          (d: { node: string }) =>
            !!stamps[d.node] && previous.stamps?.[d.node] === stamps[d.node] && !replays[d.node],
        ),
      }
    : undefined
const defense = lineups.flatMap((l) => l.defense ?? [])
const index = {
  ...(defense.length ? { defense } : {}),
  ids,
  targets,
  stamps,
  ...(Object.keys(replays).length ? { replays } : {}),
  ...(discoveries.length ? { discoveries } : {}),
  ...(findings ? { findings } : {}),
  ...(lifecycle ? { lifecycle } : {}),
}
if (process.argv.includes('--check')) assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), index)
else writeFileSync(path, JSON.stringify(index) + '\n')
console.log('赛期统计', seasonTargets.length, '节点', runs, '场')
