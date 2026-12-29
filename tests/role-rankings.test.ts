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
  assert.equal(find(healer, '1409', 'support'), undefined)
  const low = [entry('low', squad, stat([150, 450, 0, 400], { protect: [0, 0, 0, 599] }))]
  assert.ok(find(low, '1409', 'support'))
  assert.equal(find(low, '1409', 'sustain'), undefined)
  assert.equal(find(healer, '1220', 'support'), undefined)
})

test('综合榜同队两靶辅助、两靶保护时只投盾奶，个人输出独立，另一套队伍仍可计辅助', () => {
  const heal = stat([0, 600, 0, 400], { protect: [0, 0, 0, 600] })
  const boost = stat([0, 600, 0, 400], { kit: ['2/main', '2/main', '2/main', '2/main'] })
  const split = entry('split', squad, [heal, boost, heal, boost])
  const other = entry('other', ['1504', '1220', '1101', '1409'], [boost, heal, boost, boost])
  const roles = (role: Role, star?: number) =>
    roleRankings([split, other], { ...output, mode: -1, role, member: { id: '1409', star } }).rows.find(
      ({ hero }) => hero.id === '1409',
    )!.hero
  const shields = roles('sustain')
  assert.deepEqual([...shields.evidence.keys()], ['split'])
  assert.equal(shields.proof.matches, 2)
  const support = roles('support')
  assert.deepEqual([...support.evidence.keys()], ['other'])
  assert.equal(support.proof.matches, 3)
  assert.deepEqual([...roles('support', 2).evidence.keys()], ['other'])
  assert.equal(roles('damage').uses, 2)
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

test('选用次数或个人伤害相同时并列，新角色靠前，跳号不受队伍名次和搭配数量影响', () => {
  const all = [
    entry('old', ['1102', '1101', '1512', '1202'], stat([1000, 0, 0, 0]), 99),
    entry('new', ['1506', '1101', '1512', '1201'], stat([1000, 0, 0, 0]), 95),
    entry('more', ['1102', '1001', '1105', '1104'], stat([1000, 0, 0, 0]), 80),
    entry('third', ['1209', '1001', '1105', '1104'], stat([999, 0, 0, 0]), 79),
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
    ['1209', 3],
  ])
})

test('每人的最佳搭配、分金变体和换人派生均按本人均伤排序，排序不修改原队伍榜', () => {
  const all = [
    entry('same~gold', squad, stat([600, 700, 0, 0]), 99),
    entry('side', ['1504', '1220', '1101', '1104'], stat([700, 400, 0, 0]), 98),
    entry('same~base', squad, stat([900, 150, 0, 0]), 97),
    entry('another', ['1504', '1101', '1403', '1217'], stat([850, 0, 0, 0]), 95),
    entry('third', ['1504', '1220', '1202', '1104'], stat([800, 0, 0, 0]), 90),
  ]
  const board = roleRankings(all, output)
  const [first, second] = board.rows.map(({ hero }) => hero)
  assert.deepEqual(
    [first.id, first.proof.amount, second.id, second.proof.amount],
    ['1504', 900, '1220', 700],
  )
  assert.deepEqual(
    first.groups.map((g) => g.lead.line.id),
    ['same~base', 'another'],
  )
  assert.deepEqual(
    first.groups[0].variants.map((t) => t.line.id),
    ['third', 'side', 'same~gold'],
  )
  assert.equal(first.evidence.get('same~gold')?.amount, 600)
  assert.equal(second.groups[0].lead.line.id, 'same~gold')
  assert.deepEqual(
    all.map((t) => t.score),
    [99, 98, 97, 95, 90],
  )
})

test('四靶均伤给每个靶相同权重，包含未达门槛的靶，不混用其他队伍的单靶最佳场', () => {
  const peak = stat([600, 400, 0, 0])
  const low = stat([0, 400, 0, 0], { samples: 1 })
  const stable = stat([310, 0, 0, 0])
  const teams = [
    entry('peak', squad, [peak, peak, low, low], 99),
    entry('stable', ['1504', '1101', '1403', '1217'], [stable, stable, stable, stable], 85),
  ]
  const findBest = (mode: number) =>
    roleRankings(teams, { ...output, mode }).rows.find(({ hero }) => hero.id === '1504')!.hero
  const combined = findBest(-1)
  assert.equal(combined.groups[0].lead.line.id, 'stable')
  assert.equal(combined.proof.amount, 310)
  assert.equal(combined.evidence.get('peak')?.amount, 300)
  assert.equal(findBest(0).proof.amount, 600)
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
    { ...hit, samples: 1.5 },
    { ...hit, samples: NaN },
    { ...hit, samples: 7 },
    { ...hit, protect: [0, 0, NaN, 0] },
    { ...hit, damage: [1, -1, 1, 1] },
  ]) {
    const pending = roleRankings([entry('invalid', squad, [hit, hit, hit, bad])], options)
    assert.deepEqual([pending.ready, pending.expected, pending.rows.length], [0, 1, 0])
  }
})

test('综合速通用最快关的速通记录与配装，指定关卡取对应列，缺失或非最佳记录保留进度提示', () => {
  const big = stat([1000000, 0, 0, 0])
  const another = stat([0, 1000, 0, 0], { samples: 1, best: true })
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
  assert.equal(specified.partial, 0)
  assert.equal(roleRankings(board, { ...options, mode: 0 }).ready, 0)
})

test('速通输出榜优先选用时最少的达标搭配，未过关不参赛，缺最快场时不拿均值代替', () => {
  const race = (id: string, amount: number, time: number | null, best = true) => {
    const t = entry(id, squad, [
      null,
      null,
      null,
      null,
      stat([amount, 0, 0, 0], { samples: best ? 1 : 6, best }),
    ])
    const trial = t.row.tiers[0].modes[0].sprint
    trial.bestAV = time
    trial.clear = time == null ? 0 : 1
    return t
  }
  const all = [
    race('missing', 3000, 10, false),
    race('hard', 900, 90),
    race('fast', 600, 30),
    race('fail', 9000, null, false),
  ]
  const result = roleRankings(all, { ...output, kind: 'sprint' })
  assert.deepEqual([result.expected, result.ready, result.partial], [3, 2, 0])
  const hero = result.rows[0].hero
  assert.equal(hero.groups[0].lead.line.id, 'fast')
  assert.equal(hero.groups[0].variants[0].line.id, 'hard')
  assert.equal(hero.proof.amount, 600)
  assert.equal(hero.uses, 2)
  const auxiliary = roleRankings(all, { ...output, kind: 'sprint', role: 'support' })
  assert.equal(auxiliary.partial, 1)
})

test('速通按未取整的行动值升序，零行动值有效，同场双核并列，角色不能借未达标的更快场次上榜', () => {
  const race = (id: string, time: number, hits: number[]) => {
    const t = entry(id, squad, [null, null, null, null, stat(hits, { samples: 1, best: true })])
    t.row.tiers[0].modes[0].sprint.bestAV = time
    return t
  }
  const rows = roleRankings(
    [
      race('slower', 145.84, [0, 0, 0, 1200]),
      race('faster', 145.81, [0, 0, 900, 100]),
      race('instant', 0, [400, 550, 50, 0]),
    ],
    { ...output, kind: 'sprint' },
  ).rows
  assert.deepEqual(
    rows.map(({ hero, rank }) => [rank, hero.id, hero.groups[0].lead.line.id]),
    [
      [1, '1504', 'instant'],
      [1, '1220', 'instant'],
      [3, '1309', 'faster'],
      [4, '1409', 'slower'],
    ],
  )
})

test('盾丹靠同袍加攻也不会把已计盾奶的队伍再投给辅助，搜索星魂或切换速通时同样互斥', () => {
  const shield = stat([800, 100, 80, 20], { protect: [0, 0, 0, 23350], best: true })
  const team = entry('shield', ['1506', '1502', '1511', '1414'], Array(8).fill(shield))
  for (const kind of ['output', 'sprint'] as const) {
    for (const mode of [2, -1]) {
      const tally = (role: Role) =>
        roleRankings([team], {
          ...output,
          kind,
          mode,
          role,
          member: { id: '1414', star: 6 },
        }).rows.find(({ hero }) => hero.id === '1414')?.hero.uses ?? 0
      assert.equal(tally('sustain'), 1)
      assert.equal(tally('support'), 0)
    }
  }
})
