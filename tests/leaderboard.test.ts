import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  buildLeaderboard,
  compareHeroes,
  type BoardOptions,
  type BoardGroup,
  type BoardTeam,
} from '../src/engine/leaderboard'
import { lineups, type Lineup } from '../src/engine/lineups'
import { ranking, styleOf } from '../src/engine/rush'
import { benchGrades, benchModes, pressureStages, type BenchData } from '../src/engine/teamBench'

const data: BenchData = JSON.parse(
  readFileSync(new URL('../public/team-scores.json', import.meta.url), 'utf8'),
)

function checkBoard(options: BoardOptions) {
  const { tier, mode, kind, style } = options
  const eligible = lineups.filter((l) => style === 'all' || style === styleOf(l))
  const board = buildLeaderboard(data, options)
  assert.equal(board.count, eligible.length)

  function priority({ row, score, line }: BoardTeam) {
    assert.equal(row.id, line.id)
    const values = ranking(row.tiers[tier], mode, kind)
    assert.equal(Math.round(score), values.at(-1))
    return [...values.slice(0, -1), score]
  }
  function atLeast(a: number[], b: number[]) {
    const key = a.findIndex((v, j) => v !== b[j])
    return key < 0 || a[key] > b[key]
  }
  function ordered(list: BoardTeam[]) {
    const values = list.map(priority)
    for (let i = 1; i < values.length; i++)
      assert.ok(atLeast(values[i - 1], values[i]), list[i].line.id)
  }
  function checkGroups(groups: BoardGroup[], pool: Lineup[]) {
    const seen: string[] = []
    ordered(groups.map((g) => g.lead))
    for (const [i, { lead, variants }] of groups.entries()) {
      const overlap = (v: BoardTeam) => v.line.team.filter((id) => lead.line.team.includes(id)).length
      assert.ok(groups.slice(0, i).every((g) => overlap(g.lead) <= 1))
      assert.ok(variants.every((v) => overlap(v) >= 2))
      ordered([lead, ...variants])
      seen.push(lead.line.id, ...variants.map((v) => v.line.id))
    }
    assert.deepEqual(seen.sort(), pool.map((l) => l.id).sort())
  }
  checkGroups(board.teams, eligible)
  const ids = [...new Set(eligible.flatMap((l) => l.team))]
  assert.deepEqual(board.heroes.map((hero) => hero.id).sort(), ids.sort())
  ordered(board.heroes.map((hero) => hero.groups[0].lead))
  const cutoff = board.teams[Math.ceil(board.teams.length / 4) - 1].lead
  assert.equal(board.cutoff?.line.id, cutoff.line.id)
  const threshold = priority(cutoff)
  for (const hero of board.heroes) {
    checkGroups(
      hero.groups,
      eligible.filter((l) => l.team.includes(hero.id)),
    )
    const strong = hero.groups.filter(({ lead }) => atLeast(priority(lead), threshold))
    assert.equal(hero.strong, strong.length, hero.id)
  }
}

test('四档全玩法按各自指标排名。队伍和每名角色的派生都完整且只出现一次', () => {
  for (const tier of benchGrades.keys())
    for (const kind of ['output', 'sprint', 'pressure'] as const) {
      const modes = kind === 'pressure' ? pressureStages : benchModes
      for (let mode = -1; mode < modes.length; mode++) checkBoard({ tier, mode, kind, style: 'all' })
    }
})

test('三拐一、多核与生存队先各自筛选再归并，角色取实际参战者', () => {
  for (const style of ['rush', 'duo', 'safe'] as const)
    checkBoard({ tier: 1, mode: -1, kind: 'output', style })
})

const options = { tier: 1, mode: -1, kind: 'output', style: 'all' } as const
const make = (id: string, slots: string): Lineup => ({
  id,
  name: id,
  team: [...slots] as Lineup['team'],
  why: '',
})

// 全部舍入为 85 分，精确分由相对于参照伤害的千分差决定。
function fixture(candidates: Lineup[], gaps: number[]): BenchData {
  const rows = candidates.map(({ id }, i) => ({
    ...data.rows[0],
    id,
    tiers: data.rows[0].tiers.map((t) => ({
      ...t,
      score: 85,
      marks: t.marks.map(() => 85),
      modes: t.modes.map((m, j) => ({ ...m, front: data.anchors[j] * (1 - gaps[i] / 1000) })),
    })),
  }))
  return { ...data, rows }
}

test('派生只与代表比。重合三人优先，再看代表排名，派生之间的相似不传递', () => {
  const candidates = [
    make('z', '1234'),
    make('y', '1567'),
    make('x', '1852'), // 与 z 和 y 各重合两人
    make('w', '6153'), // 与 z 重合两人，与 y 重合三人
    make('v', '8290'), // 与 x 重合两人，与 z 和 y 最多重合一人
  ]
  const scores = fixture(candidates, [0, 1, 2, 3, 4])
  for (const order of [candidates, [...candidates].reverse()]) {
    const { teams } = buildLeaderboard(scores, options, order)
    assert.deepEqual(
      teams.map(({ lead, variants }) => [lead.line.id, ...variants.map((v) => v.line.id)]),
      [['z', 'x'], ['y', 'w'], ['v']],
    )
  }
})

test('强队线只数独立代表，临界同分全收。角色可按最佳表现或强队广度排序', () => {
  const candidates = [
    make('a', '1234'),
    make('b', '123z'), // 与 a 同分的派生，z 只在派生队参战
    make('c', '0567'),
    make('d', '5abc'), // 与 c 同分，角色 5 有两套独立强队
    make('e', 'defg'),
    make('f', 'hijk'),
  ]
  const scores = fixture(candidates, [0, 0, 1, 1, 2, 3])
  const { cutoff, heroes } = buildLeaderboard(scores, options, [...candidates].reverse())
  assert.equal(cutoff?.line.id, 'c')
  const strong = (id: string) => heroes.find((h) => h.id === id)?.strong
  assert.equal(strong('1'), 1)
  assert.equal(strong('z'), 1)
  assert.equal(strong('5'), 2)
  assert.equal(strong('c'), 1)
  assert.equal(strong('d'), 0)
  const best = heroes.map((h) => h.id)
  assert.ok(best.indexOf('1') < best.indexOf('5'))
  assert.ok(best.indexOf('5') < best.indexOf('0'))
  const wide = [...heroes]
    .reverse()
    .sort((a, b) => compareHeroes(a, b, true))
    .map((h) => h.id)
  assert.equal(wide[0], '5')
  assert.ok(wide.indexOf('1') < wide.indexOf('6'))
})

test('筛选后无队伍时两榜均为空，命中缺少评分的候选则显式报错', () => {
  const candidates = [make('missing', '1234')]
  const board = buildLeaderboard(data, { ...options, style: 'duo' }, candidates)
  assert.equal(board.count, 0)
  assert.equal(board.cutoff, undefined)
  assert.deepEqual(board.teams, [])
  assert.deepEqual(board.heroes, [])
  assert.throws(() => buildLeaderboard(data, options, candidates), /缺少队伍评分 missing/)
})
