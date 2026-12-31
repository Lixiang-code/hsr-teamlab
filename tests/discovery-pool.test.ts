import assert from 'node:assert/strict'
import test from 'node:test'
import { identity } from '../src/engine/model'
import { profiles } from '../src/engine/profiles'
import { builtInLineups } from '../src/engine/lineups'
import { seasonTargets } from '../src/engine/seasonTargets'
import type { SeasonRow, SeasonSnapshot } from '../src/engine/seasonRanking'
import { discoveryPool } from '../scripts/discoveryPool'
import { scout } from '../scripts/scoutSearch'
import { enumerate, propose, rosterKey } from '../scripts/scoutGroups'

const target = seasonTargets.find((t) => t.id === 'hall-1037-upper')!
const main = propose(['1510', '1004', '1313', '1512'])
const alt = propose(['1510', '1004', '1512', '8007'])
const other = propose(['1408', '1412', '1415', '1313'])
const support = propose(['1512', '1313', '1306', '1202'])
const lines = [other, alt, main, support]
function row(id: string, bestAV: number): SeasonRow {
  return {
    id,
    bestAV,
    bestTurn: 0,
    score: null,
    sample: 0,
    damage300: 1000,
    clear: 6,
    zero: 6,
    flawless: 6,
    roles: {},
    candidates: 2,
  }
}
const high = [row(main.id, 80), row(alt.id, 90), row(other.id, 120), row(support.id, 50)]
const low = [row(other.id, 100), row(main.id, 150)]
const history: SeasonSnapshot = {
  id: target.id,
  version: 'fixture',
  samples: 6,
  rows: [low, high, high, low],
  runs: 72,
}
const input = { lines, history, target, tier: 1, cycle: 0, seen: [] }

test('以本关本档实际强队为种子，保留站位和姬子二魂的巡猎三月七机会', () => {
  const result = discoveryPool(input)
  assert.deepEqual(result.required, ['1510'])
  assert.deepEqual(result.pool.slice(0, 4), main.team)
  assert.ok(result.pool.includes('1224'))
  assert.ok(result.pool.includes('8007'))
  assert.match(result.why, /E2/)
  assert.deepEqual(discoveryPool({ ...input, tier: 0 }).required, ['1408'])
  assert.deepEqual(discoveryPool({ ...input, seen: ['1510'] }).required, ['1408'])
  assert.throws(() => discoveryPool({ ...input, target: { ...target, id: 'other' } }), /关卡/)
  assert.deepEqual(discoveryPool(input), result)
})

test('轮换覆盖冷门核心，名单不重复、不堆双生存且不锁纯辅助带队', () => {
  const seen: string[] = []
  for (let cycle = 0; cycle < 10; cycle++) {
    const { pool, required } = discoveryPool({ ...input, cycle, seen })
    assert.equal(pool.length, 8)
    assert.deepEqual(required, [pool[0]])
    assert.ok(!required.includes('1512'))
    assert.equal(new Set(pool.map(identity)).size, pool.length)
    assert.equal(pool.filter((id) => profiles[id].role === '生存').length, 1)
    seen.push(pool[0])
  }
  assert.ok(new Set(seen).size > 2)
  const blank = discoveryPool({ ...input, lines: [], history: { ...history, rows: [[], [], [], []] } })
  assert.equal(profiles[blank.pool[0]].role, '输出')
})

test('隐藏缇宝连追后，少见搭配轮从两支带生存队交叉出新队并送入初筛', () => {
  const source = builtInLineups.filter((l) => ['moze-ash', 'fei-ash-tribbie'].includes(l.id))
  const hidden = rosterKey(['1220', '1223', '1504', '1403'])
  const rows = source.map((l, i) => row(l.id, 80 + i))
  const seed = { ...input, lines: source, history: { ...history, rows: [[], rows, [], []] } }
  assert.equal(discoveryPool(seed).opening, undefined)
  const pool = discoveryPool({ ...seed, cycle: 2 })
  assert.equal(pool.pool.length, 8)
  assert.deepEqual(pool.required, ['1220'])
  const checked = new Set<string>()
  const result = scout(
    { ...pool, node: target.id, tier: 1, source, history: seed.history, budget: 60, skipKnown: true },
    (l, _g, _roles, _stage, sample) => {
      checked.add(rosterKey(l.team))
      return { ...row(l.id, 100), sample, intact: true, wipe: false, kills: 1 }
    },
  )
  assert.equal([...checked][0], hidden)
  assert.ok(result.stats.runs <= 60)
  const team = propose(pool.opening!)
  assert.equal(team.style, 'rush')
  assert.equal(propose(['1220', '1223', '1513', '1403']).style, 'duo')
  assert.equal(propose(['1223', '1220', '1504', '1403']).style, 'duo')
  assert.equal(propose(['1220', '1223', '1504', '1414']).style, undefined)
  assert.notEqual(
    discoveryPool({ ...seed, cycle: 2, lines: [...source, team] }).opening?.join('-'),
    team.team.join('-'),
  )
})

test('已登记的种子和历史换位组合不会消耗普通、预筛、救援或换装预算', () => {
  const pool = [...main.team, '1224', '8007']
  const required = ['1510']
  const keys = [...enumerate(pool, required)].map(rosterKey)
  const request = {
    node: target.id,
    tier: 1,
    pool,
    required,
    budget: 60,
    source: [main],
    skipKnown: true,
    excludeTeams: keys.filter((k) => k !== rosterKey(main.team)),
    rescue: true,
    gate: true,
  }
  const excluded = scout(request, () => {
    throw Error('不应发起重复推演')
  })
  assert.equal(excluded.stats.skippedKnown, 1)
  assert.equal(excluded.stats.skippedHistory, keys.length - 1)
  assert.equal(excluded.stats.runs, 0)
  assert.equal(excluded.stats.groups, 1)
  const key = rosterKey([...alt.team].reverse())
  const result = scout(
    { ...request, excludeTeams: request.excludeTeams.filter((k) => k !== key) },
    (l, _tier, _roles, _target, sample) => {
      assert.equal(rosterKey(l.team), key)
      return { ...row(l.id, 100), sample, intact: true, wipe: false, kills: 1 }
    },
  )
  assert.equal(result.stats.teams, 1)
  assert.equal(result.candidates.length, 1)
  assert.equal(rosterKey(result.candidates[0].team), key)
})

test('海洋之诗在交叉轮覆盖双持续伤害、双辅助和生存变体，已收录队不重复提名', () => {
  const source = [...lines, propose(['1005', '1307', '1410', '1217'])]
  const opened = new Set<string>()
  for (let i = 0; i < 16; i++) {
    const entry = discoveryPool({ ...input, lines: source, cycle: 3 + 20 * i })
    assert.deepEqual(entry.required, ['1410', '1415'])
    assert.equal(new Set(entry.pool.map(identity)).size, 8)
    assert.equal(entry.pool.filter((id) => profiles[id].role === '生存').length, 1)
    assert.ok(!entry.pool.includes('1222'), '灵砂不参与海洋之诗定向探索')
    assert.ok(entry.opening?.every((id) => entry.pool.includes(id)))
    opened.add(rosterKey(entry.opening!))
  }
  assert.equal(opened.size, 16)
  for (const pair of [
    ['1307', '1005'],
    ['1403', '1512'],
    ['1307', '1409'],
    ['1307', '1217'],
    ['1005', '1217'],
  ])
    assert.ok(opened.has(rosterKey(['1410', '1415', ...pair])))
  const pool = discoveryPool({ ...input, lines: source, cycle: 3 })
  const next = discoveryPool({ ...input, lines: [...source, propose(pool.opening!)], cycle: 3 })
  assert.notEqual(rosterKey(next.opening!), rosterKey(pool.opening!))
  const checked = new Set<string>()
  const result = scout(
    { ...pool, node: target.id, tier: 1, source, history, budget: 60, skipKnown: true },
    (l, _g, _roles, _stage, sample) => {
      checked.add(rosterKey(l.team))
      return { ...row(l.id, 100), sample, intact: true, wipe: false, kills: 1 }
    },
  )
  assert.equal([...checked][0], rosterKey(pool.opening!))
  assert.ok(result.stats.runs <= 60)
})
