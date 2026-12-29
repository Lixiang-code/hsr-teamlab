import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  buildLeaderboard,
  boardView,
  sortBoard,
  visiblePeers,
  boardTeam,
  compareHeroes,
  compareTeams,
  competitionRanks,
  rankHeroes,
  type BoardOptions,
  type BoardGroup,
  type BoardTeam,
} from '../src/engine/leaderboard'
import { boardOutfits, rankedEntries } from '../src/engine/boardVariants'
import { neutralStages } from '../src/engine/stages'
import { benchIndices, fitStages, kitIndex, winningLine, rankedParty } from '../src/engine/benchWinners'
import { teamOutfits, invested } from '../src/engine/benchKits'
import { lineupById, lineups, type Lineup } from '../src/engine/lineups'
import { bestRace, ranking, sprintProgress, styleOf } from '../src/engine/rush'
import {
  benchGrades,
  buildParty,
  benchModes,
  pressureStages,
  type BenchData,
} from '../src/engine/teamBench'

const data: BenchData = JSON.parse(
  readFileSync(new URL('../public/team-scores.json', import.meta.url), 'utf8'),
)

function checkBoard(options: BoardOptions) {
  const { tier, mode, kind, style } = options
  const eligible = lineups.filter((l) => style === 'all' || style === styleOf(l))
  const board = buildLeaderboard(data, options)
  assert.equal(board.count, eligible.length)
  assert.equal(board.absoluteRanks.size, lineups.length)
  assert.equal(board.ordered.length, eligible.length)
  assert.deepEqual(board.ordered.map((x) => x.line.id).sort(), eligible.map((l) => l.id).sort())

  function priority({ row, score, line }: BoardTeam) {
    assert.equal(row.id, line.id)
    const values = ranking(row.tiers[tier], mode, kind)
    if (kind === 'pressure') return values
    if (kind === 'sprint') {
      const { index, trial } = bestRace(row.tiers[tier], mode, kind)
      if (trial.clear || sprintProgress(trial, index) !== undefined) return values
    }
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
  ordered(board.ordered)
  if (style === 'all') {
    const overall = competitionRanks(board.ordered, compareTeams)
    board.ordered.forEach(({ line }, i) => assert.equal(board.absoluteRanks.get(line.id), overall[i]))
  }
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

test('原配随分金变体折叠，不占代表名次，仍参与绝对排名与搜索', () => {
  const candidates = [
    make('a~gold', '1234'),
    make('b~gold', '1256'),
    make('c', '789a'),
    make('b~base', '1256'),
    make('a~base', '1234'),
    make('d', 'bcde'),
    make('e', 'fghi'),
  ]
  const scores = fixture(candidates, [0, 1, 2, 3, 4, 4, 5])
  const board = buildLeaderboard(scores, options, candidates)
  const visible = visiblePeers(board.teams, compareTeams)
  const { groups, ranks } = visible
  assert.equal(visible.peerCount, 1)
  assert.deepEqual(
    groups.map(({ lead }) => lead.line.id),
    ['a~gold', 'c', 'd', 'e'],
  )
  assert.equal(groups[0].peer?.line.id, 'a~base')
  assert.deepEqual(
    groups[0].variants.map((v) => v.line.id),
    ['b~gold', 'b~base'],
  )
  assert.deepEqual(
    [...ranks],
    [
      ['a~gold', 1],
      ['c', 2],
      ['d', 3],
      ['e', 4],
    ],
  )
  assert.equal(board.absoluteRanks.get('a~base'), 5)
  assert.equal(board.absoluteRanks.get('d'), 5)
  assert.equal(board.absoluteRanks.get('e'), 7)
  assert.equal(board.teams[0].variants.length, 3)
  const hero = board.heroes.find(({ id }) => id === '1')!
  assert.equal(hero.groups.length, 1)
  assert.equal(hero.strong, 1)
  assert.equal(hero.groups[0].lead.line.id, 'a~gold')
  // 搜索时按成绩平铺，星魂筛选只剩同一阵容的原分配也能单独占位。
  const baseOnly = board.ordered.filter((v) => v.line.id.endsWith('~base'))
  const filtered = visiblePeers(
    baseOnly.map((lead) => ({ lead, variants: [] })),
    compareTeams,
  )
  assert.equal(filtered.peerCount, 0)
  assert.deepEqual(
    [...filtered.ranks],
    [
      ['b~base', 1],
      ['a~base', 2],
    ],
  )
})

test('分金与原分配对比使用榜单同样的未舍入输出与速通排序口径', () => {
  const lines = [make('a~gold', '1234'), make('a~base', '1234')]
  const scores = fixture(lines, [0, 1])
  for (const kind of ['output', 'sprint'] as const) {
    const filter = { ...options, kind, mode: 0 }
    const [gold, base] = lines.map((l, i) => boardTeam(scores, scores.rows[i], l, filter))
    assert.equal(Math.round(gold.score), Math.round(base.score))
    if (kind === 'output') assert.ok(compareTeams(gold, base) < 0)
    const board = buildLeaderboard(scores, filter, lines)
    assert.deepEqual(
      board.ordered.find((t) => t.line === lines[0]),
      gold,
    )
    assert.deepEqual(
      board.ordered.find((t) => t.line === lines[1]),
      base,
    )
  }
})

test('分金只在严格胜出时进入对应单靶或综合榜，每行按其十个环境的下标载入', (t) => {
  const line = lineupById.get('wolf-aha')!
  const pair = ['base', 'gold'] as const
  const keys = pair.map((side) => line.id + '~' + side)
  const before = keys.map((key) => lineupById.get(key))
  t.after(() =>
    keys.forEach((key, i) => {
      const old = before[i]
      if (old) lineupById.set(key, old)
      else lineupById.delete(key)
    }),
  )
  const scores = fixture([line], [0])
  const tier = 1
  const record = scores.rows[0].tiers[tier]
  const options = teamOutfits(line, benchGrades[tier])
  const asSide = (gold: boolean) => {
    const slots = options.flatMap((o, k) => (invested(o) === gold ? [k] : []))
    assert.ok(slots.length >= 2)
    const mark = structuredClone(record)
    const picks = fitStages.map((_, i) => slots[i % slots.length])
    for (const [i, m] of mark.modes.entries()) {
      const time = gold ? [70, 100, null, 140][i] : [80, 100, null, 120][i]
      m.sprint = { ...m.sprint, clear: time == null ? 0 : 1, bestAV: time }
      if (gold) m.front *= [1.001, 1, 1.2, 0.98][i]
    }
    return { mark, picks }
  }
  const variants = { base: asSide(false), gold: asSide(true) }
  record.variants = variants
  for (const kind of ['output', 'sprint'] as const) {
    for (const mode of [-1, 0, 1, 2, 3]) {
      const rows = rankedEntries(scores, tier, kind, mode)
      const wins = mode < 1 || (mode === 2 && kind === 'output')
      assert.deepEqual(
        rows.map((r) => r.variant),
        wins ? ['gold', 'base'] : ['base'],
        kind + ' / ' + mode,
      )
    }
  }
  // 同一靶都未过时，变体只靠完整实测的更高进度入围；均伤或缺测不能影响结论。
  const base = variants.base.mark.modes[2].sprint
  const gold = variants.gold.mark.modes[2].sprint
  const entries = () => rankedEntries(scores, tier, 'sprint', 2).map((r) => r.variant)
  Object.assign(gold, { limit: neutralStages[2].limit, progress: 0.57 })
  assert.deepEqual(entries(), ['base'])
  Object.assign(base, { limit: neutralStages[2].limit, progress: 0.57 })
  assert.deepEqual(entries(), ['base'])
  gold.progress = 0.56
  assert.deepEqual(entries(), ['base'])
  gold.progress = 0.58
  assert.deepEqual(entries(), ['gold', 'base'])
  for (const row of rankedEntries(scores, tier, 'output', 0)) {
    const chosen = lineupById.get(row.id)!
    assert.equal(boardOutfits(chosen, tier), boardOutfits(line, tier))
    const { picks } = variants[row.variant!]
    assert.deepEqual(benchIndices(chosen, tier), picks)
    for (const [i, target] of fitStages.entries()) {
      assert.equal(kitIndex(chosen.id, tier, target), picks[i])
      const selected = winningLine(chosen, tier, target)
      const roles = options[picks[i]]
      assert.deepEqual(selected.roles ?? {}, roles)
      const team = buildParty({ ...line, roles }, target, benchGrades[tier]).team
      assert.deepEqual(rankedParty(chosen, tier, target).team, team)
    }
  }
  assert.ok(!lineups.some((l) => keys.includes(l.id)))
  assert.equal(lineupById.get(line.id), line)

  // 同名新队多了一套防御装。旧详情可继续用原下标，不能被新目录覆盖。
  const old = lineupById.get(keys[0])!
  const snapshot = boardOutfits(old, tier)
  const updated: Lineup = {
    ...line,
    defense: [
      ...(line.defense ?? []),
      { id: line.id, grade: '高', roles: { $survival: 'test' }, afterBudget: true },
    ],
  }
  t.after(() => {
    lineupById.set(line.id, line)
  })
  lineupById.set(line.id, updated)
  rankedEntries(scores, tier, 'output', 0)
  const fresh = lineupById.get(keys[0])!
  assert.notEqual(fresh, old)
  assert.equal(boardOutfits(fresh, tier).length, snapshot.length + 1)
  assert.equal(boardOutfits(fresh, tier), boardOutfits(updated, tier))
  assert.equal(boardOutfits(old, tier), snapshot)
})

test('队型与待复查只过滤已有排序，局部代表和强队线重排，绝对排名不动', () => {
  const candidates = [
    make('a', '1234'),
    make('b', '1256'),
    make('c', '5678'),
    make('d', '91ab'),
    make('e', '92ab'),
  ]
  candidates[3].style = 'rush'
  const data = fixture(candidates, [0, 1, 2, 3, 4])
  const sorted = sortBoard(data, options, candidates)
  const visible = boardView(sorted, 'safe', ({ line }) => line.id !== 'a')
  assert.deepEqual(
    visible.ordered.map((v) => v.line.id),
    ['b', 'c', 'e'],
  )
  assert.deepEqual(
    visible.teams.map((g) => g.lead.line.id),
    ['b', 'e'],
  )
  assert.equal(visible.cutoff?.line.id, 'b')
  assert.equal(visible.absoluteRanks.get('b'), 2)
  assert.equal(visible.absoluteRanks.get('e'), 5)
  assert.equal(sorted.all.length, 5)
})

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
  const ranks = new Map(rankHeroes(heroes, false).map(({ hero, rank }) => [hero.id, rank]))
  assert.equal(ranks.get('5'), ranks.get('0'))
  const wide = [...heroes]
    .reverse()
    .sort((a, b) => compareHeroes(a, b, true))
    .map((h) => h.id)
  assert.equal(wide[0], '5')
  assert.ok(wide.indexOf('1') < wide.indexOf('6'))
})

test('四档混沌最佳成绩榜同队并列第一，强队数不拆名次，未取整分不同仍分名次', () => {
  const wolf = lineups.find((line) => line.id === 'wolf-aha')!
  const candidates: Lineup[] = [
    wolf,
    { id: 'second', name: '爻光的另一组搭配', team: ['1502', '1505', '1501', '8009'], why: '' },
    make('third', 'abcd'),
    make('fourth', 'efgh'),
    make('fifth', 'ijkl'),
  ]
  const scores = fixture(candidates, [0, 1, 2, 3, 4])
  for (const tier of benchGrades.keys()) {
    const { heroes } = buildLeaderboard(scores, { ...options, tier, mode: 0 }, candidates)
    const best = rankHeroes([...heroes].reverse(), false)
    const top = best.slice(0, 4)
    assert.deepEqual(
      top.map((x) => x.hero.id),
      ['1511', '1503', '1506', '1502'],
    )
    assert.equal(top.find((x) => x.hero.id === '1502')?.hero.strong, 2)
    assert.ok(top.every((x) => x.hero.id === '1502' || x.hero.strong === 1))
    assert.deepEqual(
      best.slice(0, 5).map((x) => x.rank),
      [1, 1, 1, 1, 5],
    )
    const mark = (i: number) => best[i].hero.groups[0].lead.score.toFixed(1)
    assert.equal(mark(0), mark(4))
    const wide = rankHeroes(heroes, true)
    assert.deepEqual(
      wide.slice(0, 4).map((x) => x.hero.id),
      ['1502', '1511', '1503', '1506'],
    )
    assert.deepEqual(
      wide.slice(0, 5).map((x) => x.rank),
      [1, 2, 2, 2, 5],
    )
  }
})

test('同版本按首发阶段排列，跨版本和联动都不能从编号推断，两种角色榜保留并列名次', () => {
  const candidates: Lineup[] = [
    { id: 'a', name: '双欢愉', team: ['1502', '1501', '1506', '1505'], why: '' },
    { id: 'b', name: '联动', team: ['1510', '1508', '1408', '1014'], why: '' },
  ]
  const scores = fixture(candidates, [0, 0])
  const { heroes } = buildLeaderboard(scores, options, candidates)
  const expected = ['1508', '1510', '1505', '1506', '1501', '1502', '1014', '1408']
  assert.deepEqual(
    heroes.map((h) => h.id),
    expected,
  )
  for (const breadth of [false, true]) {
    const sorted = rankHeroes([...heroes].reverse(), breadth)
    assert.deepEqual(
      sorted.map((x) => x.hero.id),
      expected,
    )
    assert.ok(sorted.every((x) => x.rank === 1))
  }
})

test('全体名次包括其他队伍类型和派生，筛选只改变本榜代表队及相对名次', () => {
  const candidates: Lineup[] = [
    { ...make('a', '1234'), style: 'rush' },
    make('b', '1256'),
    make('c', '1267'),
    make('d', '89ab'),
    { ...make('e', 'cdef'), style: 'duo' },
    make('f', 'ghij'),
  ]
  const scores = fixture(candidates, [0, 1, 1, 1, 2, 3])
  const board = buildLeaderboard(scores, { ...options, style: 'safe' }, [...candidates].reverse())
  assert.deepEqual(
    [...board.absoluteRanks],
    [
      ['a', 1],
      ['b', 2],
      ['c', 2],
      ['d', 2],
      ['e', 5],
      ['f', 6],
    ],
  )
  assert.deepEqual(
    board.ordered.map((x) => x.line.id),
    ['b', 'c', 'd', 'f'],
  )
  assert.deepEqual(competitionRanks(board.ordered, compareTeams), [1, 1, 1, 4])
  assert.deepEqual(
    board.teams.map((g) => g.lead.line.id),
    ['b', 'd', 'f'],
  )
  assert.deepEqual(
    board.teams[0].variants.map((v) => v.line.id),
    ['c'],
  )
  assert.deepEqual(board.ranks, [1, 1, 3])
  assert.equal(board.count, 4)
  assert.ok(!board.heroes.some((h) => h.id === '4' || h.id === 'e'))
  assert.deepEqual(buildLeaderboard(scores, options, candidates).absoluteRanks, board.absoluteRanks)
  assert.deepEqual(
    competitionRanks([], () => 0),
    [],
  )
  assert.deepEqual(
    competitionRanks([9, 9, 5, 4, 4, 1], (a, b) => b - a),
    [1, 1, 3, 4, 4, 6],
  )
})

test('筛选后没有同类队伍仍有全体名次，传入缺失评分的候选显式报错', () => {
  const candidates = [make('missing', '1234')]
  const board = buildLeaderboard(fixture(candidates, [0]), { ...options, style: 'duo' }, candidates)
  assert.equal(board.absoluteRanks.get('missing'), 1)
  assert.deepEqual(board.ordered, [])
  assert.equal(board.count, 0)
  assert.equal(board.cutoff, undefined)
  assert.deepEqual(board.teams, [])
  assert.deepEqual(board.heroes, [])
  assert.throws(() => buildLeaderboard(data, options, candidates), /缺少队伍评分 missing/)
})

test('速通已过按实际最快时间，未过同进度并列，旧版无进度按原输出分排末尾', () => {
  const candidates = [
    make('pending1', '1234'),
    make('pending2', '5678'),
    make('zero', '9abc'),
    make('ahead', 'defg'),
    make('same', 'hijk'),
    make('slow', 'lmno'),
    make('fast', 'pqrs'),
  ]
  const scores = fixture(candidates, [0, 1, 2, 3, 4, 5, 6])
  const mode = 2
  for (const [i, row] of scores.rows.entries()) {
    const time = i === 5 ? 680 : i === 6 ? 420 : null
    row.tiers[1].modes[mode].sprint = {
      clear: time == null ? 0 : 1,
      bestAV: time,
      meanAV: time,
      zero: 0,
      wipe: 0,
      flawless: 0,
      ...(i >= 2
        ? { limit: neutralStages[mode].limit, progress: time != null ? 1 : i === 2 ? 0 : 0.85 }
        : {}),
    }
  }
  const board = buildLeaderboard(scores, { ...options, mode, kind: 'sprint' }, candidates)
  assert.deepEqual(
    board.ordered.map((t) => t.line.id),
    ['fast', 'slow', 'ahead', 'same', 'zero', 'pending1', 'pending2'],
  )
  assert.deepEqual(board.ranks, [1, 2, 3, 3, 5, 6, 7])
})
