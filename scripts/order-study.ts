// 只读提名。输入为已发布的胜出配装和增益，隔离复测结果不写回榜单或发现队列。
import { parseArgs } from 'node:util'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  installIndexes,
  fitStages,
  rankedParty,
  type BenchIndex,
  type SeasonIndex,
} from '../src/engine/benchWinners'
import { lineupById } from '../src/engine/lineups'
import { benchGrades, benchSamples } from '../src/engine/teamBench'
import { version } from '../src/engine/model'
import { searchOrder } from '../src/engine/orderStudy'
import { getStage } from '../src/engine/stages'

const { values: v } = parseArgs({
  options: {
    teams: { type: 'string' },
    stage: { type: 'string' },
    grade: { type: 'string' },
    snapshot: { type: 'string' },
    scope: { type: 'string', default: 'all' },
  },
})
const stage = v.stage
const ids = [...new Set(v.teams?.split(',').filter(Boolean))]
const grade = v.grade === '顶' ? '极高' : v.grade
const g = benchGrades.findIndex((x) => x === grade)
const scope = v.scope
if (
  !stage ||
  !getStage(stage) ||
  !ids.length ||
  g < 0 ||
  (scope !== 'all' && scope !== 'enemy' && scope !== 'ally')
)
  throw Error(
    '请指定 --teams 队伍编号（逗号分隔） --stage 关卡编号 --grade 低/中/高/顶，可附 --scope all/ally/enemy',
  )
const read = (name: string) => JSON.parse(readFileSync(join(v.snapshot!, name + '.json'), 'utf8'))
if (v.snapshot) {
  const bench: BenchIndex = read('benchPicks')
  const season: SeasonIndex = read('seasonPicks')
  const scores = read('team-scores')
  if (
    !bench.stamp ||
    bench.stamp !== scores.stamp ||
    scores.samples !== benchSamples ||
    bench.version !== version ||
    scores.version !== version
  )
    throw Error('配装下标与榜单版本不一致')
  if (!fitStages.includes(stage)) {
    const node = read('season/' + stage)
    if (
      !node.stamp ||
      node.id !== stage ||
      node.stamp !== season.stamps?.[stage] ||
      node.version !== version ||
      node.samples !== benchSamples
    )
      throw Error('本期节点快照不匹配')
  }
  installIndexes(bench, season)
}
for (const id of ids) {
  const line = lineupById.get(id)
  if (!line) throw Error('没有找到队伍 ' + id)
  const config = rankedParty(line, g, stage)
  const report = await searchOrder({ config, scope }, { samples: 1000 }, { maxSamples: benchSamples })
  console.log(JSON.stringify({ id, grade, stage, config, report }))
}
