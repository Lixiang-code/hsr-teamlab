import assert from 'node:assert/strict'
import test from 'node:test'
import { configSchema, defaultConfig, defaultEncounter, identity, template } from '../src/engine/model'
import { stageSetup } from '../src/engine/stageSetup'
import { stageConfig } from '../src/engine/hall'
import { pointLimit } from '../src/engine/capacity'
import { startingSkills } from '../src/engine/teamBench'
import { availableGoals, poolGroups, preparePool, type PoolRequest } from '../src/engine/poolTeams'
import { poolReport, searchPool } from '../src/engine/poolSearch'
import { studyBlock, type StudyPart, type StudySample } from '../src/engine/studyBudget'
import { analyze } from '../src/engine/analysis'

function request(): PoolRequest {
  const input = { ...defaultConfig(), strategy: 'auto' as const, encounter: defaultEncounter() }
  return {
    input,
    opening: 'auto',
    goal: 'progress',
    required: [],
    members: [...input.team, template('1003'), template('1013')],
  }
}

test('4 至 6 人不重不漏，必选和候选顺序直接约束每队四人的位置', () => {
  const q = request()
  const { members } = q
  assert.deepEqual(
    [4, 5, 6].map((n) => poolGroups(members.slice(0, n), []).length),
    [1, 5, 15],
  )
  const ids = members.map((m) => m.id)
  assert.deepEqual(
    [1, 2, 3, 4].map((n) => poolGroups(members, ids.slice(0, n)).length),
    [10, 6, 3, 1],
  )
  const groups = poolGroups(members, [])
  assert.equal(new Set(groups.map((g) => g.join(','))).size, 15)
  assert.ok(groups.every((g) => g.every((x, i) => !i || x > g[i - 1])))
  const inverted = preparePool({ ...q, members: members.slice().reverse(), required: [ids[0]] })
  assert.ok(inverted.configs.every((c) => c.team[3].id === ids[0]))
  const invalid = [...members, members[0]]
  assert.throws(() => preparePool({ ...q, members: invalid }), /4 至 6/)
  assert.throws(
    () => preparePool({ ...q, members: invalid.slice(1, 6).concat(members[1]) }),
    /只能选择一次/,
  )
})

test('不同形态可纳入同一候选池，不能在同一支队伍中出现', () => {
  const q = request()
  q.members = ['8005', '8007', '1001', '1224', '1308', '1218'].map((id) => template(id))
  const { configs } = preparePool(q)
  assert.equal(configs.length, 4)
  assert.ok(configs.every((c) => new Set(c.team.map((m) => identity(m.id))).size === 4))
  assert.throws(() => preparePool({ ...q, required: ['1001', '1224'] }), /同身份/)
  assert.throws(() => preparePool({ ...q, required: ['8007', '8005'] }), /同身份/)
  assert.throws(() => preparePool({ ...q, required: ['1506'] }), /不一致/)
})

test('独立限制开场战技点，秘技可保留停云重复、重新按站位选或全部关闭', () => {
  const q = request()
  q.members[0] = template('1306')
  q.input = {
    ...q.input,
    team: q.members.slice(0, 4),
    sp: 7,
    encounter: { ...defaultEncounter(), techniques: ['1202', '1202', '1202'] },
  }
  const original = structuredClone(q)
  for (const mode of ['auto', 'keep', 'none'] as const) {
    const { configs } = preparePool({ ...q, opening: mode })
    for (const c of configs) {
      const ids = c.team.map((x) => x.id)
      assert.equal(c.sp, Math.min(7, pointLimit(c.team)))
      assert.deepEqual(
        c.encounter!.techniques,
        mode === 'auto'
          ? startingSkills(ids)
          : mode === 'keep' && ids.includes('1202')
            ? ['1202', '1202', '1202']
            : [],
      )
      assert.equal(c.seed, q.input.seed)
      assert.ok(configSchema.safeParse(c).success)
    }
  }
  assert.deepEqual(q, original)
})

test('实际关卡保留增益和敌人面板，混沌对后来加入的成员也单独应用 50% 起始值', () => {
  const q = request()
  q.members[5].start = 87
  const node = stageSetup(q.input, 'king-48-plight', 'chortle')
  for (const x of preparePool({ ...q, input: node }).configs) {
    assert.equal(x.encounter!.challengeChoice, 'chortle')
    assert.deepEqual(x.encounter!.waves, node.encounter!.waves)
  }
  const hall = stageConfig(q.input, 'lower', { season: '1019', floor: 12, enabled: true, fixed: 25000 })
  for (const x of preparePool({ ...q, input: { ...hall, cycles: 5 } }).configs) {
    assert.ok(x.team.every((m) => m.start === 50))
    assert.equal(x.encounter!.moc!.fixed, 25000)
    assert.equal(x.sp, 3)
  }
  assert.equal(q.members[5].start, 87)
  assert.deepEqual(availableGoals(defaultConfig()), ['damage300'])
  assert.deepEqual(availableGoals(stageSetup(q.input, 'rating-king')), ['damage300', 'survival'])
})

const sample = (
  damage300: number,
  clear: number | null,
  alive: number,
  score: number,
): StudySample => ({
  damage300,
  clear,
  alive,
  score,
  total: damage300,
  personal: 100,
  turns: 1,
  ults: 1,
  kills: 1,
  breakAV: 80,
  sp: 4,
})

test('同一批样本可按积分、首轮、伤害、存活重排，300 AV 整不计 0T', () => {
  const q = request()
  const p = preparePool({ ...q, members: q.members.slice(0, 5) })
  const samples = [
    sample(300, 300, 1, 2),
    sample(100, 250, 0, 2),
    sample(500, null, 0, 0),
    sample(250, 340, 0, 3),
    sample(200, null, 0, 0),
  ]
  const rows = new Map(samples.map((x, i): [number, StudySample[]] => [i, [x, x]]))
  const r = poolReport(p, rows, 'progress')
  const first = (goal: string) => r.rankings.find((x) => x.goal === goal)!.order[0]
  assert.equal(first('damage300'), 2)
  assert.equal(first('zero'), 1)
  assert.equal(first('progress'), 3)
  assert.equal(first('survival'), 0)
  assert.equal(r.teams[0].stats.zero, 0)
  assert.equal(r.teams[0].stats.flawless, 1)
  assert.equal(r.teams[1].stats.zeroAlive, 0)
  rows.get(4)!.pop()
  assert.throws(() => poolReport(p, rows, 'progress'), /对齐/)
})

test('全部 15 队共享预算，每队同编号同样本，导出配置可单独复算', async () => {
  const q = request()
  let elapsed = 0
  const calls: StudyPart[] = []
  const result = await searchPool(
    q,
    { seconds: 1 },
    {
      startTime: 0,
      now: () => elapsed,
      execute: async (part) => {
        calls.push(part)
        const value = studyBlock(part, () => performance.timeOrigin + elapsed)
        elapsed += 97 * part.count
        return value
      },
    },
  )
  assert.equal(result.teams.length, 15)
  assert.equal(result.samples, 2)
  assert.equal(result.simulations, 30)
  assert.ok(calls.every((x) => x.start === 0 && x.count === 2 && x.collectTeam))
  for (const row of result.teams) {
    assert.equal(row.config.samples, result.samples)
    assert.deepEqual(
      row.config.team.map((m) => m.id),
      row.positions.map((i) => q.members[i].id),
    )
    const expected = analyze({ config: row.config }).report
    assert.equal(row.stats.damage300, expected.damage300.mean)
    assert.ok(row.units.some((u) => u.turns > 0))
  }
})

test('欢愉队默认应用新版计伤，旧口径只随配置传给适用的候选队', () => {
  const q = request()
  q.members = ['1505', '1003', '1013', '1109', '1208'].map((id) => template(id))
  q.input.team = q.members.slice(0, 4)
  const flags = {
    liveShowPunch: false,
    integerJoyAward: false,
    foxFollowStart: false,
    foxUltToughness: false,
  }
  for (const config of preparePool(q).configs) assert.equal(config.encounter?.rules, undefined)
  q.input.encounter!.rules = flags
  const { configs } = preparePool(q)
  assert.equal(configs.length, 5)
  for (const config of configs) {
    const hasElation = config.team.some((m) => m.id === '1505')
    assert.deepEqual(config.encounter?.rules, hasElation ? flags : undefined)
  }
})
