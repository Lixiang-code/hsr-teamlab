import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
  type Member,
} from '../src/engine/model'
import { optimize, run } from '../src/engine/rotation'

function member(id: string, spd: number, extra: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    atk: 1000,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    cone: '',
    start: 0,
    ...extra,
  }
}

function simulate(team: Member[], config: Partial<Config>) {
  const c = configSchema.parse({
    ...defaultConfig(),
    team,
    cycles: 1,
    samples: 1,
    strategy: 'auto',
    seed: 11,
    sp: 5,
    enemySpd: 1,
    encounter: {
      ...defaultEncounter(),
      hp: 1e8,
      weaknesses: ['雷', '虚数'],
      toughness: 1000,
      rawDamage: 0,
    },
    ...config,
  })
  const units = c.team.map(resolve)
  return run(c, units, optimize(c, units), 0, true)
}

const target = { hp: 1e8, spd: 1, toughness: 1000, weaknesses: ['雷' as const], rawDamage: 0 }

test('火花一次战技反复耗点，饮月连续触发三次且不扣回已耗的战技点', () => {
  const r = simulate(
    [
      member('1213', 1, { exRank: true }),
      member('1501', 160, { start: 100 }),
      member('1306', 1, { start: 100, eidolon: 4 }),
      member('1104', 1),
    ],
    { seed: 15 },
  )
  const first = r.events.filter((e) => e.av === 62.5 && e.exRank === 'dragon')
  assert.equal(first.length, 2)
  assert.equal(first.at(-1)?.rankProgress, 4)

  const turn = r.timeline.find((x) => x.kind === 'turn' && x.av === 125)!
  assert.ok(turn.stages.some((x) => x.label === '互动陷阱' && x.note.includes('13 次')))
  assert.equal(turn.stages.filter((x) => x.label === '奇缘耗点').length, 13)
  const actions = r.events.slice(turn.start, turn.end)
  const skill = actions.find((e) => e.slot === 1 && e.action === '直播连线 · 互动 13 次')!
  const followUps = actions.filter((e) => e.exRank === 'dragon')
  assert.equal(followUps.length, 3)
  assert.equal(skill.rankProgress, 2)
  assert.deepEqual(
    followUps.map((e) => e.rankProgress),
    [2, 2, 2],
  )
  assert.deepEqual(
    followUps.map((e) => e.sp),
    [skill.sp, skill.sp, skill.sp],
  )
  const energyBefore = skill.energyTeam![0]
  assert.deepEqual(
    followUps.map((e) => e.energy),
    [energyBefore + 5, energyBefore + 10, energyBefore + 15],
  )
  const scaleNotes = turn.stages
    .filter((x) => x.label === '奇缘逆鳞')
    .map((x) => x.note.match(/逆鳞 \d+\/4/)?.[0])
  assert.deepEqual(scaleNotes, ['逆鳞 3/4', '逆鳞 4/4', '逆鳞 4/4'])
})

test('队友击杀攻击前已有集真赤的目标，黄泉仍追击并向存活目标补印', () => {
  const r = simulate(
    [
      member('1308', 1, { exRank: true }),
      member('1002', 200, { atk: 3000 }),
      member('1105', 1),
      member('1104', 1),
    ],
    {
      encounter: {
        ...defaultEncounter(),
        priority: 'low',
        enemies: [
          { ...target, hp: 200, rank: 'elite' },
          { ...target, rank: 'normal' },
        ],
      },
    },
  )
  const strike = r.events.find((e) => e.slot === 1)!
  assert.equal(strike.frame!.enemies![0].hp, 0)
  assert.ok(strike.frame!.enemies![1].status?.includes('集真赤 × 5'))
  const follow = r.events.find((e) => e.exRank === 'crimson')!
  assert.equal(follow.av, strike.av)
  assert.equal(follow.hits, 7)
  assert.equal(follow.energy, 6)
  assert.ok(follow.frame!.enemies![1].status?.includes('集真赤 × 6'))
})

test('不死途重新施加饲饵减防时只叠一层残梦，两类不挂负面的追击均不额外叠层', () => {
  const r = simulate(
    [
      member('1308', 1, { exRank: true }),
      member('1504', 200, { start: 100 }),
      member('1105', 1),
      member('1104', 1),
    ],
    {
      encounter: {
        ...defaultEncounter(),
        priority: 'low',
        enemies: [{ ...target, hp: 1e7, rank: 'elite' }, target, target],
      },
    },
  )
  const [ultimate, crimson, enhanced, regular] = r.events.filter((e) => e.av === 0)
  assert.equal(ultimate.slot, 1)
  assert.equal(ultimate.action, '终结技')
  assert.equal(ultimate.energyTeam?.[0], 6)
  assert.equal(crimson.exRank, 'crimson')
  assert.equal(crimson.hits, 9)
  assert.equal(crimson.energyTeam?.[0], 7)
  assert.deepEqual([enhanced.action, regular.action], ['饲饵 · 强化追击', '饲饵 · 追击'])
  assert.deepEqual([enhanced.energyTeam?.[0], regular.energyTeam?.[0]], [7, 7])
  const skill = r.events.find((e) => e.slot === 1 && e.av === 50)!
  assert.equal(skill.action, '饲饵 · 战技')
  assert.equal(skill.energyTeam?.[0], 8)
  assert.deepEqual(
    skill.frame!.enemies!.map((e) => e.status?.filter((s) => s === '饲饵')),
    [['饲饵'], [], []],
  )
})

test('萨尔索图只给同时算作追击与终结技伤害的奇缘黄泉加一次增伤', () => {
  function bonus(planar: string, crit: number) {
    const r = simulate(
      [
        member('1308', 0, { mode: 'gear', crit, exRank: true, planar, err: 0 }),
        member('1002', 200),
        member('1105', 1),
        member('1104', 1),
      ],
      {},
    )
    return r.events.find((e) => e.exRank === 'crimson')!.segments!.map((s) => s.bonus)
  }
  assert.deepEqual(
    bonus('306', 60),
    bonus('', 60).map((value) => value + 15),
  )
  assert.deepEqual(bonus('306', 20), bonus('', 20))
})

test('景元四魂按神君主命中段回能，邻位不重复计数，充能绳按比例结算', () => {
  for (const [eidolon, err] of [
    [0, 100],
    [4, 100],
    [4, 119.4],
  ]) {
    const r = simulate(
      [
        member('1204', 100, { exRank: true, eidolon, err, start: 100 }),
        member('1105', 1),
        member('1211', 1),
        member('1104', 1),
      ],
      {
        encounter: { ...defaultEncounter(), priority: 'center', enemies: [target, target, target] },
      },
    )
    const index = r.events.findIndex((e) => e.exRank === 'lord')
    const follow = r.events[index]
    assert.ok(follow.hits > 18)
    assert.equal(follow.segments?.filter((s) => s.before !== s.after).length, 18)
    const expected = eidolon >= 4 ? (36 * err) / 100 : 0
    assert.ok(Math.abs(follow.energy - r.events[index - 1].energy - expected) < 1e-6)
  }
})
