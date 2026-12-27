import test from 'node:test'
import { readFileSync } from 'node:fs'
import { chooseStars } from '../src/engine/gearChoices'
import { poolGroups } from '../src/engine/poolTeams'
import assert from 'node:assert/strict'
import { defaultConfig, template, type Member } from '../src/engine/model'
import { newMember } from '../src/engine/relics'
import { jointGroups, searchJoint } from '../src/engine/joint'
import {
  jointConfig,
  jointRanks,
  jointWays,
  previewInterval,
  type JointPreview,
} from '../src/engine/jointRanking'
import {
  adaptInvestment,
  defaultPoolInvestment,
  poolGoldMenu,
  jointCount,
  type JointRequest,
} from '../src/engine/poolInvestment'
import type { StudyPart, StudySample } from '../src/engine/studyBudget'
import { JointTotals } from '../src/engine/jointTotals'

function input(): JointRequest {
  const cfg = defaultConfig()
  const members = [...cfg.team, template('1213'), template('1308')]
  return {
    input: cfg,
    members,
    required: [],
    goal: 'damage300',
    opening: 'none',
    investment: { ...defaultPoolInvestment(members), coins: 2, refit: false },
  }
}

// 人工固定响应检查组合枚举和样本调度。数字不作为任何角色的实战结论。
function benchmark(cost: number, damage: (team: Member[]) => number) {
  let ms = 0
  const ticks: { ms: number; value: JointPreview }[] = []
  const calls: StudyPart[] = []
  return {
    ticks,
    calls,
    now: () => ms,
    startTime: 0,
    preview: (value: JointPreview) => ticks.push({ ms, value }),
    async execute(part: StudyPart) {
      calls.push(part)
      ms += cost * part.count
      const total = damage(part.config.team)
      const sample: StudySample = {
        total,
        damage300: total,
        personal: total,
        score: null,
        clear: null,
        breakAV: null,
        kills: 0,
        sp: 3,
        alive: 1,
        turns: 3,
        ults: 1,
      }
      return {
        policy: { carry: 0, reserve: 0, secondary: false, savePull: false, count: 1, autoBase: false },
        rows: Array.from({ length: part.count }, () => ({ ...sample })),
      }
    },
  }
}

test('零金、第一金、第二金分别改变赢家，没有先定四人或锁定第一金', async () => {
  const q = input()
  const clock = benchmark(80, (team) => {
    const ids = team.map((m) => m.id)
    const level = (id: string) => team.find((m) => m.id === id)?.eidolon ?? 0
    if (level('1213') === 2 && ids.includes('1308') && ids.includes('1202') && ids.includes('1002'))
      return 400
    if (level('1308') === 1 && ids.includes('1101') && ids.includes('1105') && ids.includes('1202'))
      return 200
    if (!ids.includes('1213') && !ids.includes('1308')) return 100
    return 50
  })
  const report = await searchJoint(q, { seconds: 1 }, clock)
  const ranks = jointRanks(report, 'damage300')
  assert.equal(report.teams.length, 15)
  assert.equal(report.teams[0].paths.length, 0)
  assert.equal(ranks.start.roster, 0)
  assert.equal(ranks.zero.roster, 0)
  const one = jointConfig(report, ranks.boards[1][0])
  const best = jointConfig(report, ranks.winner)
  assert.deepEqual(
    one.team.map((m) => m.id),
    ['1101', '1202', '1105', '1308'],
  )
  assert.deepEqual(
    best.team.map((m) => m.id),
    ['1002', '1202', '1213', '1308'],
  )
  assert.equal(best.team[2].eidolon, 2)
  assert.equal(best.team[3].eidolon ?? 0, 0)
  assert.equal(ranks.pinned.roster, ranks.start.roster)
  assert.notEqual(ranks.winner.roster, ranks.start.roster)
  assert.equal(report.samples, 2)
  assert.ok(report.elapsedMs > 3000)
  assert.ok(report.teams.every((t) => t.states.every((s) => s.stats.n === 2)))
  assert.equal(report.simulations, report.configurations * 2)
  assert.ok(clock.ticks.length > 3)
  for (const [i, x] of clock.ticks.entries()) {
    assert.ok(x.value.leading)
    if (!i) continue
    assert.ok(x.ms - clock.ticks[i - 1].ms >= previewInterval)
    assert.ok(x.value.percent >= clock.ticks[i - 1].value.percent && x.value.percent < 100)
    if (i >= 3) assert.ok(x.ms - clock.ticks[i - 3].ms >= 1000)
  }
})

test('候选位置改变后，勾选的加金资格跟随角色。未入队不消费，锁人不等于锁定加金', () => {
  const q = input()
  const only = poolGoldMenu(q.members).find((x) => x.slot === 4 && x.kind === 'eidolon')!
  const prior = { ...q.investment, enabled: [only.key] }
  const moved = q.members.slice().reverse()
  const investment = adaptInvestment(prior, q.members, moved)
  const teams = jointGroups({ ...q, investment, members: moved, required: ['1002'] })
  assert.equal(teams.length, 10)
  for (const g of teams) {
    const team = g.matrix.input.team
    assert.ok(team.some((m) => m.id === '1002'))
    const slot = team.findIndex((m) => m.id === '1213')
    assert.equal(g.matrix.paths.length, slot === -1 ? 0 : 2)
    for (const path of g.matrix.paths) assert.equal(path.spend[0].item.slot, slot)
  }
})

test('两金包含同人两份、不同队员各一份和星魂加专锥，关键金对照落在同一阵容', () => {
  const q = input()
  q.members[4] = newMember('1213', '低', 'main', 0)
  q.investment = { ...defaultPoolInvestment(q.members), refit: true, coins: 2 }
  const groups = jointGroups(q)
  const g = groups.find((x) => x.positions.join(',') === '0,1,4,5')!
  const { configs, paths } = g.matrix
  assert.ok(paths.some((p) => p.spend.length === 2 && p.spend[0].item.slot !== p.spend[1].item.slot))
  assert.ok(
    paths.some(
      (p) =>
        p.spend.length === 2 &&
        p.spend.every((s) => s.item.slot === 2) &&
        p.spend.some((s) => s.item.cone === '23015'),
    ),
  )
  const e2 = paths.find(
    (p) => p.spend[0].item.slot === 2 && p.spend[0].item.kind === 'eidolon' && p.spend[0].count === 2,
  )!
  assert.ok(e2.pairs.length > 1)
  for (const link of e2.pairs) {
    const free = configs[link.free].team,
      paid = configs[link.paid].team
    assert.deepEqual(
      free.map((x) => x.id),
      paid.map((x) => x.id),
    )
    assert.deepEqual({ ...free[2], eidolon: 2 }, paid[2])
  }
})

test('固定千场不重复首两场，成绩相同时推荐保留金数', async () => {
  const q = input()
  q.required = ['1002', '1101', '1213', '1308']
  const clock = benchmark(0, () => 100)
  const result = await searchJoint(q, { samples: 1000 }, clock)
  const ranks = jointRanks(result, 'damage300')
  assert.equal(result.teams.length, 1)
  assert.equal(result.samples, 1000)
  assert.equal(ranks.winner.cost, 0)
  assert.equal(ranks.boards[2][0].cost, 2)
  assert.equal(
    clock.calls.reduce((s, v) => s + v.count, 0),
    result.configurations * 1000,
  )
  assert.equal(clock.calls.filter((c) => c.start === 0).length, result.configurations)
})

test('联合汇总只累加完整分块，300 AV 临界点与成员累计量', () => {
  const sums = new JointTotals()
  const x: StudySample = {
    total: 90,
    damage300: 80,
    personal: 50,
    score: 3,
    clear: 300,
    alive: 1,
    turns: 2,
    ults: 1,
    kills: 3,
    breakAV: 120,
    sp: 1,
  }
  sums.add([
    { ...x, teamTotals: [{ turns: 4, ults: 2, damage: 90 }] },
    { ...x, clear: 299, alive: 0 },
  ])
  const state = sums.state(input().input.team)
  assert.equal(state.stats.zero, 0.5)
  assert.equal(state.stats.flawless, 0.5)
  assert.equal(state.stats.zeroAlive, 0)
  assert.equal(state.stats.clearAV, 299.5)
  assert.deepEqual(state.units[0], { turns: 2, ults: 1, damage: 45 })
})

test('六人手动 E1 前后都能默认补星魂，主动关掉的项目不受换档保护影响', () => {
  const q: JointRequest = JSON.parse(
    readFileSync(new URL('../examples/joint-e1.json', import.meta.url), 'utf8'),
  )
  const before = q.members.map((m) => ({ ...m, eidolon: 2, eidolonPinned: undefined }))
  const after = before.map((m) => chooseStars(m, 1))
  assert.ok(after.every((m) => m.eidolonPinned))
  const groups = poolGroups(after, [])
  const plan = { ...defaultPoolInvestment(after), coins: 2 as const }
  assert.deepEqual(plan.enabled, q.investment.enabled)
  assert.deepEqual(adaptInvestment({ ...defaultPoolInvestment(before), coins: 2 }, before, after), plan)
  const excluded = { ...plan, enabled: plan.enabled.filter((x) => x !== '1506/e') }
  assert.deepEqual(adaptInvestment(excluded, before, after), excluded)
  assert.deepEqual(adaptInvestment(excluded, after, before), excluded)
  assert.deepEqual(jointCount(after, groups, plan), {
    one: 120,
    two: 534,
    scope: { stars: 5, newCones: 1, ranks: 6 },
  })
  const old = { ...plan, enabled: plan.enabled.filter((x) => !x.endsWith('/e')) }
  assert.deepEqual(jointCount(after, groups, old), {
    one: 70,
    two: 190,
    scope: { stars: 0, newCones: 1, ranks: 6 },
  })
  const stars = jointCount(after, groups, { ...plan, allowRanks: false })
  assert.deepEqual(stars.scope, { stars: 5, newCones: 1, ranks: 0 })
  assert.equal(stars.one, 60)
})
test('六选四按真实成绩保留叠影胜出的可能性，同队同费用可回查星魂和混合投入', async () => {
  const q: JointRequest = JSON.parse(
    readFileSync(new URL('../examples/joint-e1.json', import.meta.url), 'utf8'),
  )
  q.members = q.members.slice(0, 4)
  q.investment = { ...defaultPoolInvestment(q.members), coins: 2, refit: false }
  const report = await searchJoint(
    q,
    { seconds: 1 },
    benchmark(100, (team) => team[0].rank * 100 + (team[0].eidolon ?? 0)),
  )
  const ranks = jointRanks(report, q.goal)
  assert.equal(report.allocations, 44)
  const ways = jointWays(report.teams[0], ranks.perTeam[0], 2)
  assert.deepEqual([...ways.keys()], ['只升叠影', '混合投入', '只补星魂'])
  assert.equal(ways.get('只升叠影'), ranks.winner)
  assert.equal(jointConfig(report, ways.get('只补星魂')!).team[0].eidolon, 3)
  assert.equal(jointConfig(report, ranks.winner).team[0].rank, 3)
})
