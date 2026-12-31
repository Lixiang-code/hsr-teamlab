import type { Lineup } from '../src/engine/lineups'
import { rosterKey, validatePool } from './scoutGroups'
import type { SeasonTarget } from '../src/engine/seasonTargets'

// 海瑟音的定位是削弱，不能指望常规主输出轮询主动试到海洋之诗。
// 把海瑟音排在昔涟前，二人的场地秘技只取前者。无生存组也覆盖双辅助。
const sustain = ['1409', '1414', '1217'] // 风堇、丹恒·腾荒、藿藿，起点和补位共用名单
const partners = ['1307', '1005', '1403', '1512', ...sustain, '8007', '1412']
export const oceanTeams = partners.flatMap((a, i) =>
  partners
    .slice(i + 1)
    .filter((b) => i < 2 || (a === '1403' && b === '1512'))
    .map((b): Lineup['team'] => ['1410', '1415', a, b]),
)

// 只在部分交叉轮使用定向起点。候选仍须通过同档、同关的初筛和正式复验。
export function oceanOpening(lines: Lineup[], target: SeasonTarget, round: number) {
  if (!lines.some((l) => l.team.includes('1410')) || !lines.some((l) => l.team.includes('1415'))) return
  const registered = new Set(lines.map((l) => rosterKey(l.team)))
  const start = {
    moc: ['1403', '1512'],
    pf: target.id.endsWith('-upper') ? ['1005', '1512'] : ['1403', '1512'],
    as: ['1307', '1414'],
    king: ['1307', '1409'],
  }[target.mode]
  const offset = oceanTeams.findIndex((t) => t.includes(start[0]) && t.includes(start[1]))
  const opening = oceanTeams
    .map((_, i) => oceanTeams[(offset + round + i) % oceanTeams.length])
    .find((t) => !registered.has(rosterKey(t)))
  if (!opening) return
  const pool = [...new Set([...opening, '1307', '1005', '1403', '1512'])]
  if (!pool.some((id) => sustain.includes(id))) pool.push(sustain[round % sustain.length])
  for (const id of ['8007', '1412']) if (pool.length < 8 && !pool.includes(id)) pool.push(id)
  const required = ['1410', '1415']
  validatePool(pool, required)
  return {
    pool,
    required,
    opening,
    why: [target.season, target.label, '交叉配队', '海洋之诗 · 海瑟音与昔涟'].join(' · '),
  }
}
