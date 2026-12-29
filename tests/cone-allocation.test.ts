import assert from 'node:assert/strict'
import test from 'node:test'
import { solveAssignment, solveAssignmentWithBudget } from '../src/engine/assignment'
import { teamOutfits } from '../src/engine/benchKits'
import {
  allocateCones,
  coneConflicts,
  coneOptions,
  coneSlot,
  midConeChoices,
  singleCopy,
  suggestedMidCones,
  updateMemberCones,
} from '../src/engine/coneAllocation'
import { hertaCones } from '../src/engine/coneTypes'
import { prepareGold } from '../src/engine/goldCandidates'
import { defaultGoldItems, goldMenu } from '../src/engine/goldMenu'
import { lineups } from '../src/engine/lineups'
import {
  chars,
  cones,
  defaultConfig,
  draftQuerySchema,
  querySchema,
  type Member,
} from '../src/engine/model'
import { poolGroups, preparePool } from '../src/engine/poolTeams'
import { rolePlans } from '../src/engine/relicPlans'
import { newMember } from '../src/engine/relics'
import { limitedCones, teamCones } from '../src/engine/stock'
import { benchGrades, buildParty } from '../src/engine/teamBench'
import { recoverConfig } from '../src/ui/manualChanges'

const mid = (id: string) => newMember(id, '中')
const lineup = () => ['1506', '1502', '1511', '1503'].map(mid)
const wear = (team: Member[]) => team.map(({ id, cone, rank }) => ({ id, cone, rank }))

test('低中配光锥候选与完整装备逐项同序，所有角色定位沿用原配装编号', () => {
  for (const line of lineups) {
    for (const grade of ['低', '中'] as const) {
      const slots = line.team.map((id) => coneSlot(id, grade, line.roles?.[id]))
      const full = line.team.map((id) => newMember(id, grade, line.roles?.[id]))
      assert.deepEqual(coneOptions(slots), coneOptions(full), line.id + ' ' + grade)
    }
  }
})

test('限一按本体计，活动复刻不额外增加一份。各定位的中配都有同命途普通备选', () => {
  assert.equal(cones.filter((c) => singleCopy(c.id)).length, 17)
  for (const id of [...hertaCones, '22006', '22008', '22009']) assert.ok(singleCopy(id), id)
  for (const id of ['21064', '21065', '23003', '']) assert.equal(singleCopy(id), false)
  const paths = new Map(cones.map((c) => [c.id, c.path]))
  for (const c of chars)
    for (const role of rolePlans[c.id]) {
      const choices = midConeChoices({ id: c.id, relicRole: role.key })
      assert.ok(choices.length >= 2 && choices.some((id) => !singleCopy(id)), c.name + role.key)
      assert.ok(
        choices.every((id) => paths.get(id) === c.path),
        c.name + role.key,
      )
      if (c.path === '欢愉') assert.ok(choices.includes('21064'), c.name + role.key)
    }
})

test('爻光和阿哈互让活动锥，菇菇同队可多份，完整分配可从默认配置重放', () => {
  const team = lineup()
  const defaults = allocateCones(team)
  assert.deepEqual(
    team.map((m) => m.cone),
    ['21065', '22007', '22007', '24006'],
  )
  assert.deepEqual(
    defaults.map((m) => m.cone),
    ['21065', '22007', '21064', '24006'],
  )
  assert.equal(allocateCones(defaults), defaults)
  const options = coneOptions(team)
  assert.ok(options.some((o) => o['1511'] === '22007'))
  assert.ok(options.some((o) => Object.values(o).every((x) => x === '21064')))
  assert.equal(new Set(options.map((x) => team.map((m) => x[m.id]).join('/'))).size, options.length)
  assert.deepEqual(wear(defaults), wear(allocateCones(team, options[0])))
  for (const choice of options) {
    const applied = allocateCones(defaults, choice)
    assert.deepEqual(wear(applied), wear(allocateCones(team, choice)))
    assert.deepEqual(coneConflicts(applied), [])
    assert.ok(applied.every((m) => m.rank === 5 && m.cone === choice[m.id]))
    const reopened = recoverConfig({ ...defaultConfig(), team: applied })
    assert.ok(reopened.team.every((m) => !m.manualFields?.includes('cone')))
  }
})

test('全队中配的菇菇建议只用于已对照的三种配队，保留固定光锥和手选项', () => {
  for (const [ids, expected] of [
    [
      ['1506', '1502', '1511', '1503'],
      ['1502', '1511', '1503'],
    ],
    [
      ['1505', '8009', '1511', '1503'],
      ['8009', '1511', '1503'],
    ],
    [
      ['1501', '1306', '1511', '1503'],
      ['1511', '1503'],
    ],
  ]) {
    const team = ids.map(mid)
    const overrides = suggestedMidCones(team)
    assert.deepEqual(overrides, Object.fromEntries(expected.map((id) => [id, '21064'])))
    const selected = allocateCones(team, overrides)
    assert.equal(selected[0].cone, '21065')
    assert.ok(expected.every((id) => selected.find((m) => m.id === id)?.cone === '21064'))
    assert.ok(coneOptions(team).some((o) => selected.every((m) => o[m.id] === m.cone)))
    team[2].conePinned = true
    team[3].manualFields = ['cone']
    const locked = allocateCones(team, suggestedMidCones(team))
    assert.equal(locked[2], team[2])
    assert.equal(locked[3], team[3])
    assert.equal(suggestedMidCones(ids.map((id) => newMember(id, '高'))), undefined)
  }
  assert.equal(suggestedMidCones(lineup().reverse()), undefined)
})

test('单人换档仅替换正在编辑的那件光锥', () => {
  const team = lineup()
  team[1] = newMember('1502', '高')
  const next = updateMemberCones(team, 1, mid('1502'))
  assert.equal(next[1].cone, '21064')
  assert.equal(next[2], team[2])
  assert.deepEqual(coneConflicts(next), [])
})

test('手动配置优先，双锁冲突可打开草稿但不能开打，跨次对照可各用一份', () => {
  const team = lineup()
  team[2] = { ...team[2], manualFields: ['cone'], rank: 1 }
  const offered = allocateCones(team, { '1502': '22007' })
  assert.equal(offered[2], team[2])
  assert.equal(offered[1].cone, '21064')
  const baseline = { ...defaultConfig(), team: offered }
  assert.ok(querySchema.safeParse({ config: baseline, baseline }).success)
  team[1] = { ...team[1], conePinned: true }
  const config = { ...defaultConfig(), team }
  assert.deepEqual(coneOptions(team), [])
  assert.match(coneConflicts(allocateCones(team))[0], /未来，有我们一起.*爻光.*阿哈/)
  assert.ok(draftQuerySchema.safeParse({ config }).success)
  assert.ok(!querySchema.safeParse({ config }).success)
  assert.ok(!querySchema.safeParse({ config: baseline, baseline: config }).success)
})

test('六选四仅过滤不能同时上场的锁定组合，零金和加金共用已解决冲突的起点', () => {
  const team = lineup()
  const input = { ...defaultConfig(), team }
  const req = {
    input,
    goal: 'damage300' as const,
    coins: 1 as const,
    enabled: defaultGoldItems(input),
    refit: false,
    allowRanks: true,
  }
  const matrix = prepareGold(req)
  assert.deepEqual(wear(matrix.input.team), wear(allocateCones(team)))
  assert.ok(matrix.configs.every((c) => !coneConflicts(c.team).length))
  assert.ok(goldMenu(input).every((o) => o.kind !== 'cone' || !singleCopy(o.cone!)))
  const members = [...team, mid('1501'), mid('1513')]
  const options = { input, members, required: [], opening: 'auto' as const, goal: 'damage300' as const }
  assert.equal(preparePool(options).configs.length, 15)
  team[1].conePinned = team[2].conePinned = true
  assert.equal(poolGroups(members, []).length, 9)
  assert.ok(preparePool(options).configs.every((c) => !coneConflicts(c.team).length))
  assert.throws(() => preparePool({ ...options, required: ['1502', '1511'] }), /未来，有我们一起/)
  assert.throws(() => prepareGold(req), /未来，有我们一起/)
})

test('两支不同阵容锁定同一单份光锥时，分队在试跑前拒绝', () => {
  const party = (ids: string[]) => ({
    ...defaultConfig(),
    team: ids.map((id) => ({ ...mid(id), conePinned: true })),
  })
  const teams = [party(['1502', '1002', '1101', '1202']), party(['1511', '1003', '1104', '1217'])]
  assert.throws(() => solveAssignment({ group: 'as-3022-4', teams }), /单份光锥.*未来，有我们一起/)
})

test('三队分配把单份光锥留给损失更大的队伍，并返回实际穿戴及原队序号', async () => {
  const party = (ids: string[]) => ({
    ...defaultConfig(),
    team: ids.map((id, index) => (index ? newMember(id, '高') : mid(id))),
  })
  const teams = [
    party(['1502', '1002', '1101', '1202']),
    party(['1511', '1003', '1104', '1217']),
    party(['1501', '1102', '1218', '1208']),
  ]
  let elapsed = 0
  const result = await solveAssignmentWithBudget(
    { group: 'as-3022-4-starward', teams },
    { seconds: 1 },
    {
      now: () => elapsed,
      execute: async ({ config, count }) => {
        elapsed += count * 5
        const first = config.team[0]
        const home = teams.findIndex((c) => c.team[0].id === first.id)
        const score =
          (config.encounter?.challenge === 'as-3022-4-' + (home + 1) ? 3000 : 1000) +
          (first.cone === '22007' ? [100, 500, 0][home] : 0)
        const rows = Array.from({ length: count }, () => ({
          score,
          total: 0,
          damage300: 0,
          personal: 0,
          turns: 1,
          ults: 0,
          clear: 100,
          alive: 1,
          kills: 0,
          sp: 0,
          breakAV: null,
        }))
        return {
          rows,
          policy: { carry: 0, reserve: 0, secondary: false, savePull: false, count: 1, autoBase: true },
        }
      },
    },
  )
  assert.equal(result.matrix.length, 3)
  assert.equal(result.matrix[0][0].meanScore, 3100)
  assert.equal(result.assignment[0].coneTrials?.find((c) => c.selected)?.meanScore, 3000)
  assert.ok(result.assignment[0].coneTrials?.some((c) => !c.selected && c.meanScore === 3100))
  assert.deepEqual(
    result.assignment.map((r) => r.teamIndex),
    [0, 1, 2],
  )
  assert.deepEqual(
    result.assignment.map((r) => r.config.team[0].cone),
    ['21064', '22007', '21065'],
  )
  assert.deepEqual(coneConflicts(result.assignment.flatMap((r) => r.config.team)), [])
  assert.equal(result.totals.mean, 9500)
})

test('所有榜单阵容与分支的轻量占用表逐人匹配实际穿戴和叠影', () => {
  for (const line of lineups)
    for (const [tier, grade] of benchGrades.entries()) {
      const kits = teamOutfits(line, grade)
      let portable = false
      for (const roles of kits) {
        const actual = buildParty({ ...line, roles }, undefined, grade).team
        const context = line.id + ' ' + grade + ' ' + JSON.stringify(roles)
        assert.deepEqual(teamCones(line, tier, roles), wear(actual), context)
        const ids = limitedCones(line, tier, roles)
        assert.deepEqual(
          ids,
          actual
            .map((m) => m.cone)
            .filter(singleCopy)
            .sort(),
          context,
        )
        assert.equal(ids.length, new Set(ids).size, context)
        if (!ids.length) portable = true
      }
      assert.ok(portable, line.id + ' ' + grade)
    }
})
