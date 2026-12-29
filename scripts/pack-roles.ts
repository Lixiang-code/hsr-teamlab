// 为随包静态榜附上与实测装配匹配的个人数据。只读成绩与复核缓存，拒绝覆盖原始分数。
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { teamOutfits } from '../src/engine/benchKits'
import { picks } from '../src/engine/benchWinners'
import { lineupById } from '../src/engine/lineups'
import { benchGrades, type BenchData } from '../src/engine/teamBench'
import { readRoleFeed } from './boardRoleFeed'
import { cacheDirectory } from './boardLock'
const dir = cacheDirectory()
const scores: BenchData = JSON.parse(
  readFileSync(new URL('../public/team-scores.json', import.meta.url), 'utf8'),
)
if (picks.version !== scores.version || picks.stamp !== scores.stamp)
  throw Error('静态成绩与选装编号版本不符')
const attach = readRoleFeed(dir)
let count = 0
for (const row of scores.rows) {
  const line = lineupById.get(row.id)!
  for (const [g, mark] of row.tiers.entries()) {
    attach(line, g, mark, teamOutfits(line, benchGrades[g]), picks.picks[line.id][g])
    count += mark.roles?.filter(Boolean).length ?? 0
  }
}
if (!count) throw Error('没有与该批次相符的角色复测数据')
writeFileSync(join(dir, 'team-scores.json'), JSON.stringify(scores) + '\n')
console.log('已匹配靶次', count)
