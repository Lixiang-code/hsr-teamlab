// 只读本地备份和同批攻略文件。输出聚合计数，不输出玩家持有清单，不调用战斗引擎。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readBox, countBox } from '../src/ui/boxSession'
import { matchBoxLoadout } from '../src/engine/boxMatch'
import { boxConeCount, coneCategory } from '../src/engine/personalBox'
import { cones, version, identity } from '../src/engine/model'
import { type BenchIndex, type SeasonIndex, installIndexes } from '../src/engine/benchWinners'
import { type SeasonSnapshot } from '../src/engine/seasonRanking'
import { seasonTargets } from '../src/engine/seasonTargets'
import { appendFindings } from '../src/engine/discoveries'
import { isRetired, lifeKey, outfits } from '../src/engine/seasonLife'
import { lineupById } from '../src/engine/lineups'
import { teamCones } from '../src/engine/stock'
import { outfitStars } from '../src/engine/teamBudget'
import { benchGrades, boardTiers, benchSamples } from '../src/engine/teamBench'

const [file, dir] = process.argv.slice(2)
if (!file) throw Error('用法：node --import tsx scripts/box-coverage.ts <BOX 备份> [同批榜单目录]')
const session = readBox(readFileSync(file, 'utf8'))
if (!session) throw Error('BOX 备份格式或默认规则不匹配')
const { box } = session
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))
const indexes = dir ?? 'src/engine'
const season = read<SeasonIndex>(join(indexes, 'seasonPicks.json'))
const bench = read<BenchIndex>(join(indexes, 'benchPicks.json'))
if (bench.version !== version) throw Error('榜单与引擎版本不一致')
installIndexes(bench, season)
const retired = new Set(
  (season.lifecycle ?? []).filter(isRetired).map((x) => lifeKey(x.id, x.tier, x.mode)),
)
function group() {
  return {
    rows: 0,
    teams: new Set<string>(),
    heroes: new Set<string>(),
    stars: new Set<string>(),
    covered: new Set<string>(),
    exact: new Set<string>(),
    withoutOrdinary: new Set<string>(),
  }
}
const overall = group()
const tiers = Object.fromEntries(boardTiers.map((t) => [benchGrades[t], group()]))
const stages = Object.fromEntries(seasonTargets.map((t) => [t.id, group()]))
for (const target of seasonTargets) {
  const raw = read<SeasonSnapshot>(join(dir ?? 'public', 'season', target.id + '.json'))
  if (
    raw.version !== version ||
    raw.id !== target.id ||
    !raw.stamp ||
    raw.stamp !== season.stamps?.[target.id]
  )
    throw Error('节点成绩与配装索引不匹配 ' + target.id)
  const data = appendFindings(raw, season.findings ?? { items: [], checked: 0, verified: 0, runs: 0 })
  for (const tier of boardTiers)
    for (const main of data.rows[tier]) {
      if (retired.has(lifeKey(main.id, tier, target.mode))) continue
      const line = lineupById.get(main.id)
      if (!line) throw Error('找不到阵容 ' + main.id)
      const key = [...line.team].sort().join('/')
      const grade = benchGrades[tier]
      for (const row of outfits(main)) {
        if (
          main.pending ||
          row.pending ||
          !Number.isFinite(row.sample) ||
          row.budgetPending ||
          row.screened ||
          row.tested != null ||
          row.optimisticSample != null ||
          (row.samples ?? data.samples) !== benchSamples ||
          row.trials?.length !== benchSamples
        )
          continue
        const need = teamCones(line, tier, row.roles).map((slot) => ({
          ...slot,
          eidolon: outfitStars(slot.id, grade, row.roles),
          exRank: line.ex?.includes(slot.id),
        }))
        const fit = matchBoxLoadout(box, need)
        const usesOrdinary = need.some((m) => coneCategory(m.cone) === '普通四星')
        for (const g of [overall, tiers[grade], stages[target.id]]) {
          g.rows++
          g.teams.add(key)
          if (fit.heroesReady) g.heroes.add(key)
          if (fit.starsReady) g.stars.add(key)
          if (fit.covered) g.covered.add(key)
          if (fit.exact) g.exact.add(key)
          if (fit.covered && !usesOrdinary) g.withoutOrdinary.add(key)
        }
      }
    }
}
const summary = {
  ...countBox(box),
  identities: new Set(Object.keys(box.heroes).map(identity)).size,
  usableKinds: cones.filter((c) => boxConeCount(box, c.id) > 0).length,
}
console.log(
  JSON.stringify(
    { version, summary, overall, tiers, stages },
    (_, v) => (v instanceof Set ? v.size : v),
    2,
  ),
)
