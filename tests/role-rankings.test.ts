import assert from 'node:assert/strict'
import test from 'node:test'
import type { BoardTeam } from '../src/engine/leaderboard'
import type { Lineup } from '../src/engine/lineups'
import { roleRankings, type Role } from '../src/engine/roleRankings'
import type { RoleStat, TierMark } from '../src/engine/teamBench'

const output = { tier: 0, mode: 0, role: 'damage', kind: 'output' } as const
const squad: Lineup['team'] = ['1504', '1220', '1309', '1409']
const stat = (damage: number[], patch: Partial<RoleStat> = {}): RoleStat => ({
  damage,
  total: damage.reduce((a, b) => a + b, 0),
  protect: [0, 0, 0, 0],
  samples: 6,
  kit: ['2/main', '2/main', '2/main', '6/main'],
  ...patch,
})

// 直接构造已经排好序的证据，不启动战斗、不依赖本机榜单快照。
function entry(
  id: string,
  team: Lineup['team'],
  stats: RoleStat | (RoleStat | null)[],
  score = 90,
): BoardTeam {
  const mark: TierMark = {
    score,
    marks: Array(4).fill(score),
    roles: Array.isArray(stats) ? stats : [stats],
    modes: [150, 120, 60, 90].map((bestAV) => ({
      low: 0,
      high: 0,
      front: 0,
      kills: 0,
      alive: 0,
      sprint: { clear: 1, zero: 1, flawless: 1, meanAV: bestAV, bestAV, wipe: 0 },
    })),
    pressure: [],
  }
  return {
    line: { id, team, name: id, why: '' },
    row: { id, tiers: [mark], specialties: [] },
    score,
    priority: [score],
  }
}

function find(teams: BoardTeam[], id: string, role: Role = 'damage') {
  return roleRankings(teams, { ...output, role }).rows.find(({ hero }) => hero.id === id)?.hero
}

test('输出同时达到队伍四分之一与最高伤害的一半，两个边界都包含等号', () => {
  const proof = (hits: number[]) => find([entry('trial', squad, stat(hits))], '1504')?.proof
  assert.equal(proof([250, 500, 250, 0])?.share, 0.25)
  assert.equal(proof([250, 500, 251, 0]), undefined)
  assert.equal(proof([250, 501, 249, 0]), undefined)
  assert.equal(proof([0, 0, 0, 0]), undefined)
})

test('同靶前百主力中位数的一成是输出下限，极高伤害的单队不会独自抬高门槛', () => {
  const top = entry('top', ['1506', '1502', '1511', '1503'], stat([1000000, 0, 0, 0]))
  const mid = entry('mid', ['1407', '1413', '8007', '1409'], stat([2500, 0, 0, 0]))
  const board = (hit: number) => [top, mid, entry('third', squad, stat([hit, 0, 0, 0]))]
  assert.equal(roleRankings(board(250), output).limits[0].damage, 250)
  assert.equal(find(board(250), '1504')?.proof.amount, 250)
  assert.equal(find(board(249), '1504'), undefined)
})

test('盾奶按同靶保护中位数的 15% 定标，最低 600、最高 1800，另需四分之一贡献和主生存技能', () => {
  const board = (value: number, other: number, typical: number) => [
    entry(
      'a',
      ['1407', '1413', '8007', '1217'],
      stat([1000, 0, 0, 0], { protect: [0, 0, 0, typical] }),
    ),
    entry(
      'b',
      ['1004', '1102', '1202', '1414'],
      stat([0, 1000, 0, 0], { protect: [0, 0, 0, typical] }),
    ),
    entry('c', squad, stat([0, 1000, 0, 0], { protect: [other, 0, 0, value] })),
  ]
  for (const [typical, threshold] of [
    [2000, 600],
    [8000, 1200],
    [20000, 1800],
  ]) {
    const teams = board(threshold, threshold * 3, typical)
    assert.equal(roleRankings(teams, { ...output, role: 'sustain' }).limits[0].protect, threshold)
    assert.equal(find(teams, '1409', 'sustain')?.proof.protection, threshold)
    assert.equal(find(teams, '1504', 'sustain'), undefined)
    assert.equal(find(board(threshold - 1, 0, typical), '1409', 'sustain'), undefined)
    assert.equal(find(board(threshold, threshold * 3 + 1, typical), '1409', 'sustain'), undefined)
  }
})

test('同一角色能兼任多个职责，不死途按实装分支区分追击辅助与主攻，六魂风堇也可同时担任输出和盾奶', () => {
  const path = (role: string, damage: number[]) => [
    entry('path', squad, stat(damage, { kit: ['2/' + role, '2/main', '2/main', '6/main'] })),
  ]
  const support = path('support', [600, 400, 0, 0])
  assert.ok(find(support, '1504'))
  assert.match(find(support, '1504', 'support')!.proof.reason!, /饲饵/)
  // 多核队伍里，输出第一也可兼任辅助。同一支队伍可为两个榜单各贡献一次。
  const dual = path('main', [600, 400, 0, 0])
  assert.equal(find(dual, '1504')?.uses, 1)
  assert.equal(find(dual, '1504', 'support')?.uses, 1)
  assert.equal(find(path('main', [801, 199, 0, 0]), '1504', 'support'), undefined)
  assert.ok(find(path('main', [800, 200, 0, 0]), '1504', 'support'))
  assert.equal(find(path('support', [1000, 0, 0, 0]), '1504', 'support'), undefined)
  const healer = [entry('heal', squad, stat([150, 450, 0, 400], { protect: [0, 0, 0, 6000] }))]
  assert.equal(find(healer, '1409')?.proof.share, 0.4)
  assert.match(find(healer, '1409', 'sustain')!.proof.reason!, /治疗/)
  assert.ok(find(healer, '1409', 'support'))
  assert.equal(find(healer, '1220', 'support'), undefined)
})

test('前百按四人去重后截取，派生照常计票，星魂筛选不改变分母，也不按搜索结果补入第 101 队', () => {
  const first = ['1002', '1008', '1102', '1107', '1109', '1201', '1204', '1205', '1206', '1209']
  const second = ['1212', '1213', '1214', '1220', '1221', '1305', '1308', '1310', '1315', '1317']
  const pool = first.flatMap((a) =>
    second.map((b) => entry(a + b, ['1306', '1512', a, b], stat([0, 0, 1000, 0]))),
  )
  const base = pool[0]
  const gold = entry(
    base.line.id + '~gold',
    ['1512', '1306', '1002', '1212'],
    stat([0, 0, 1000, 0], { kit: ['2/main', '6/main', '6/main', '2/main'] }),
    99,
  )
  const extra = entry('extra', ['1202', '1512', '1002', '1212'], stat([0, 0, 1000, 0]), 70)
  const all = [gold, ...pool, extra]
  const options = { ...output, role: 'support' } as const
  const normal = roleRankings(all, options)
  assert.equal(normal.expected, 100)
  assert.equal(normal.ready, 100)
  const sparkle = normal.rows.find(({ hero }) => hero.id === '1306')!.hero
  assert.equal(sparkle.uses, 100)
  assert.equal(sparkle.groups.length, 1)
  assert.equal(sparkle.groups[0].variants.length, 99)
  assert.ok(sparkle.evidence.has(pool.at(-1)!.line.id))
  assert.ok(sparkle.evidence.has(gold.line.id))
  assert.ok(!sparkle.evidence.has(base.line.id))
  const selected = roleRankings(all, { ...options, member: { id: '1306', star: 6 } })
  assert.equal(selected.expected, normal.expected)
  assert.equal(selected.rows.find(({ hero }) => hero.id === '1306')?.hero.uses, 1)
  const outside = roleRankings(all, { ...options, member: { id: '1202' } })
  assert.equal(outside.expected, 100)
  const pending = roleRankings(
    [gold, ...pool.slice(0, -1), entry('pending', pool.at(-1)!.line.team, [null]), extra],
    options,
  )
  assert.deepEqual([pending.ready, pending.expected], [99, 100])
  assert.equal(
    pending.rows.some(({ hero }) => hero.id === '1202'),
    false,
  )
  assert.equal(
    outside.rows.some(({ hero }) => hero.id === '1202'),
    false,
  )
})

test('同选用次数按新角色在前并列，下一名跳号。输出比较最佳队而非选用次数', () => {
  const all = [
    entry('old', ['1102', '1101', '1512', '1202'], stat([1000, 0, 0, 0]), 99),
    entry('new', ['1506', '1101', '1512', '1201'], stat([1000, 0, 0, 0]), 99),
    entry('more', ['1102', '1001', '1105', '1104'], stat([1000, 0, 0, 0]), 80),
  ]
  const order = (role: Role) =>
    roleRankings(all, { ...output, role }).rows.map(({ hero, rank }) => [hero.id, rank])
  assert.deepEqual(order('support'), [
    ['1512', 1],
    ['1101', 1],
    ['1202', 3],
  ])
  assert.deepEqual(order('damage'), [
    ['1506', 1],
    ['1102', 1],
  ])
  const broad = roleRankings(all, { ...output, breadth: true }, all[2])
  assert.equal(broad.rows[0].hero.id, '1102')
  assert.equal(broad.rows[0].hero.strong, 2)
})

test('四靶中至少两项达标，按靶分别定标与核对星魂，缺靶和坏数据不计入已测', () => {
  const hit = stat([400, 600, 0, 0])
  const miss = stat([0, 500000, 0, 0])
  const partial = { ...hit, samples: 2, kit: ['6/support', '2/main', '2/main', '6/main'] }
  const options = { ...output, mode: -1 }
  const teams = [entry('two', squad, [hit, partial, miss, miss])]
  const r = roleRankings(teams, options)
  assert.deepEqual(
    r.limits.map((x) => x.damage),
    [60, 60, 50000, 50000],
  )
  const proof = r.rows.find(({ hero }) => hero.id === '1504')!.hero.proof
  assert.deepEqual(
    [proof.matches, proof.targets, proof.samples, proof.partial, r.partial],
    [2, 4, 20, true, 1],
  )
  const filtered = roleRankings(teams, { ...options, member: { id: '1504', star: 6 } })
  assert.equal(
    filtered.rows.some(({ hero }) => hero.id === '1504'),
    false,
  )
  const one = roleRankings([entry('one', squad, [hit, miss, miss, miss])], options)
  assert.equal(
    one.rows.some(({ hero }) => hero.id === '1504'),
    false,
  )
  for (const bad of [
    null,
    { ...hit, kit: ['2/main'] },
    { ...hit, samples: 0 },
    { ...hit, protect: [0, 0, NaN, 0] },
    { ...hit, damage: [1, -1, 1, 1] },
  ]) {
    const pending = roleRankings([entry('invalid', squad, [hit, hit, hit, bad])], options)
    assert.deepEqual([pending.ready, pending.expected, pending.rows.length], [0, 1, 0])
  }
})

test('综合速通用最快关的速通记录与配装，指定关卡取对应列，缺失或非最佳记录保留进度提示', () => {
  const big = stat([1000000, 0, 0, 0])
  const another = stat([0, 1000, 0, 0])
  const fast = stat([0, 0, 0, 800], { samples: 1, best: true })
  const board = [entry('race', squad, [big, big, big, big, null, another, fast, null])]
  const options = { ...output, kind: 'sprint', mode: -1 } as const
  const overall = roleRankings(board, options)
  assert.deepEqual(
    overall.rows.map(({ hero }) => hero.id),
    ['1409'],
  )
  assert.deepEqual(
    overall.limits.map((x) => x.damage),
    [0, 0, 80, 0],
  )
  assert.equal(overall.partial, 0)
  assert.equal(overall.rows[0].hero.proof.targets, 1)
  const specified = roleRankings(board, { ...options, mode: 1 })
  assert.deepEqual(
    specified.rows.map(({ hero }) => hero.id),
    ['1220'],
  )
  assert.equal(specified.partial, 1)
  assert.equal(roleRankings(board, { ...options, mode: 0 }).ready, 0)
})
