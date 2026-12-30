import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Event } from '../src/engine/rotation'
import type { Unit } from '../src/engine/model'
import type { TurnRecord } from '../src/engine/turns'
import { direction, eventRows, replayStory, replayBoundaries, isFoeAction } from '../src/ui/replayStory'
import { playbackSteps, playbackFrame } from '../src/ui/replayPlayback'
import { groupPins } from '../src/ui/replayIndex'

const units = ['甲', '乙', '丙', '丁'].map((name) => ({ c: { name } })) as Unit[]
const event = (av: number, slot = 0) =>
  ({
    av,
    slot,
    name: units[slot]?.c.name ?? '敌方',
    target: '自身',
    reason: '',
    action: '普攻',
    frame: { wave: 1, hp: [200, 200, 200, 200], shield: [0, 0, 0, 0] },
  }) as Event
const turn = (start: number, end: number, id: number): TurnRecord => ({
  start,
  end,
  id,
  kind: 'turn',
  owner: '甲',
  av: 0,
  stages: [],
})

test('严格保留同刻跨回合及插队顺序，窄屏换行后可定位全部事件', () => {
  const events = Array.from({ length: 47 }, (_, i) =>
    event(i < 43 ? 226.073 : i === 43 ? 226.0731 : 300, i % 4),
  )
  events[0].action = '终结技'
  const story = replayStory(events, [turn(0, 20, 1), turn(20, 43, 2), turn(43, 47, 3)], {
    limit: 500,
    rule: 'king',
    waveStarts: [0],
  })
  assert.equal(story.rows[42].moment.start, 0)
  assert.equal(story.rows[42].group.start, 20)
  assert.equal(story.rows[43].moment.start, 43)
  assert.deepEqual(story.keys.get('300 行动值'), [44])
  assert.equal(story.rows[44].crossed.length, 1)
  for (const columns of [3, 4, 6, 13, 20]) {
    const { rows, byEvent } = eventRows(events, story, columns)
    assert.equal(rows[0].blocks[0].tiles[0].size, 2)
    assert.deepEqual(
      rows.flatMap((r) => r.blocks.flatMap((b) => b.tiles.map((t) => t.index))),
      events.map((_, i) => i),
    )
    for (const [i, r] of rows.entries()) {
      const ids = r.blocks.flatMap((b) => b.tiles.map((t) => t.index))
      assert.ok(ids.every((j) => byEvent[j] === i))
      assert.equal(new Set(ids.map((j) => events[j].av)).size, 1)
      assert.ok(r.size <= columns)
    }
  }
})
test('300 行动值取全场边界，王棋首轮与结算同刻，混沌按波重排', () => {
  const timing = { limit: 450, waveStarts: [0, 180] }
  const points = (rule: 'memory' | 'continuous' | 'king' | 'score') =>
    replayBoundaries({ ...timing, rule }).map((b) => b.av)
  assert.deepEqual(points('king'), [300, 400])
  assert.deepEqual(points('continuous'), [150, 250, 300, 350])
  assert.deepEqual(points('memory'), [150, 300, 330, 430])
  assert.deepEqual(points('score'), [300])
})
test('同一次弹射合并目标的护盾吸收量，治疗、拉条和护盾单独识别', () => {
  const before = event(0)
  const incoming = event(5, 4)
  incoming.frame!.targetNumber = 2
  incoming.frame!.victims = [40, 55].map((absorbed) => ({ target: 1, damage: 0, absorbed, energy: 5 }))
  assert.deepEqual(direction(incoming, before, units).links, [
    { from: 5, to: 1, kind: 'attack', value: 0, absorbed: 95 },
  ])
  const action = event(5)
  action.target = '乙'
  action.frame!.shield[1] = 150
  assert.equal(direction(action, before, units).kind, 'shield')
  action.frame!.shield[1] = 0
  action.reason = '战技拉条乙'
  assert.equal(direction(action, before, units).kind, 'advance')
  action.reason = ''
  action.frame!.hp[1] += 60
  action.frame!.healing = 60
  assert.equal(direction(action, before, units).kind, 'heal')
  before.frame!.states = [[], [], [], []]
  action.frame!.states = [[], [], ['新状态'], []]
  action.target = '丙'
  assert.deepEqual(
    direction(action, before, units).links.map((l) => [l.to, l.kind]),
    [
      [2, 'boost'],
      [1, 'heal'],
    ],
  )
  action.damage = 500
  action.target = '敌方 2、1'
  assert.deepEqual(
    direction(action, before, units).links.map((l) => [l.to, l.kind]),
    [
      [5, 'attack'],
      [4, 'attack'],
    ],
  )
  assert.ok(!isFoeAction({ ...event(6, 4), name: '阿哈时刻', action: '阿哈结算' }))
})
test('窄列不左右错开，近邻仍可逐条查看', () => {
  const grouped = groupPins(
    [0, 0.01, 0.15, 0.16].map((position, index) => ({ position, index, kind: 'skill' })),
    300,
    false,
  )
  assert.deepEqual(
    grouped.map((g) => [g.level, g.items.length]),
    [
      [0, 2],
      [0, 2],
    ],
  )
})

function proc(n: number, reason = '光锥附伤', slot = 0, action = '附加伤害') {
  const e = event(45.239, slot)
  e.target = '敌方 ' + n
  e.frame!.targetNumber = n
  return {
    ...e,
    action,
    reason,
    damage: 100 * n,
    energyTeam: [70, 90, 20, 50],
    energy: slot === 4 ? 0 : 70,
    total: 100 * n,
  }
}
test('附伤跟随最近真实出手，多来源按敌位相加，穿插的战甲结算在事件轴独立成块', () => {
  const source = { ...proc(4, '本体', 1, '战技'), damage: 700 }
  const mechanism = proc(2, '战甲破坏', 4, '机制结算')
  const events = [
    source,
    mechanism,
    mechanism,
    proc(4),
    proc(2),
    proc(4, '另一触发', 3),
    { ...source, action: '追加攻击' },
    proc(1),
  ]
  events[0].frame!.breakDamage = 60
  events[3].frame!.breakDamage = 40
  events[5].frame!.hp[0] = 10
  const original = structuredClone(events)
  const story = replayStory(events, [turn(0, 8, 1)])
  for (const combine of [true, false]) {
    const { steps, byEvent } = playbackSteps(events, story, combine)
    assert.equal(steps.length, 2)
    assert.equal(byEvent[5], steps[0])
    assert.equal(byEvent[7], steps[1])
    assert.equal(steps[0].attached, 2)
    assert.equal(steps[0].collateral, 400)
    assert.equal(steps[0].bonus!.damage, 1000)
    const frame = playbackFrame(events, units, 0, steps[0])
    assert.equal(frame.event.damage, 700)
    assert.equal(frame.event.frame?.hp[0], 10)
    assert.equal(frame.event.frame?.targetNumber, 4)
    assert.equal(frame.event.frame?.breakDamage, 100)
    assert.equal(frame.action.from, 1)
    assert.deepEqual(
      frame.action.links.map((l) => [l.to, l.value, l.bonus]),
      [
        [7, 700, 800],
        [5, undefined, 200],
      ],
    )
    assert.deepEqual(
      [...frame.event.playbackBonus!],
      [
        [4, 800],
        [2, 200],
      ],
    )
  }
  const { tileOf, rows } = eventRows(events, story, 3)
  assert.equal(rows.flatMap((r) => r.blocks.flatMap((b) => b.tiles)).length, 3)
  assert.deepEqual(tileOf[5].indices, [0, 3, 4, 5])
  assert.deepEqual(tileOf[2].indices, [1, 2])
  assert.equal(tileOf[1].damage, 400)
  assert.equal(tileOf[7].index, 6)
  assert.deepEqual(events, original)
})
test('已计入伤害的星魂附伤和赐福只拆一次，场地效果不截断后续附伤的来源', () => {
  const source = {
    ...proc(1, '攻击', 1, '普攻'),
    damage: 145,
    extra: 15,
    additions: [{ name: '星魂 · 敌方 1', slot: 1, damage: 30 }],
  }
  for (const targets of [
    undefined,
    [{ index: 0, damage: 100, bonus: 30, instant: 0 }] as Event['targets'],
  ]) {
    const events = [{ ...source, targets }, proc(2, '场地', 4, '虚构叙事'), proc(1)]
    const story = replayStory(events, [turn(0, 3, 1)])
    const { steps } = playbackSteps(events, story)
    assert.equal(steps.length, 1)
    const { action, event } = playbackFrame(events, units, 0, steps[0])
    assert.equal(event.damage, 100)
    assert.deepEqual(
      action.links.map((x) => [x.value, x.bonus]),
      [[100, 145]],
    )
    assert.equal(steps[0].collateral, 200)
    assert.equal(eventRows(events, story, 6).tileOf[2].damage, 100)
  }
})
test('回合起始的冻结解除不回挂上一回合', () => {
  const events = [proc(1, '普攻', 1, '普攻'), proc(1, '冻结解除'), proc(1, '冻结解除', 4, '跳过行动')]
  const story = replayStory(events, [turn(0, 1, 1), turn(1, 3, 2)])
  const { steps } = playbackSteps(events, story)
  assert.deepEqual(
    steps.map((x) => x.main),
    [0, 2],
  )
  assert.equal(eventRows(events, story, 4).tileOf[1].index, 2)
})
test('跨回合、行动值、施放者、波次、技能来源、真实决策、敌方补位时不拼接出手', () => {
  const decision = { kind: 'skill' as const, beforeSP: 4, beforeEnergy: 70, method: 'auto' as const }
  const enemies = [
    {
      number: 1,
      instance: 1,
      enemyId: 'a',
      hp: 1,
      maxHP: 1,
      toughness: 1,
      maxToughness: 1,
      dots: 0,
      broken: false,
    },
  ]
  const a = proc(1, '秘技', 0, '秘技先攻')
  a.frame!.enemies = enemies
  for (const b of [
    { ...a, av: a.av + 0.00001 },
    { ...a, decision },
    { ...a, slot: 1 },
    { ...a, reason: '天赋' },
    { ...a, frame: { ...a.frame!, wave: 2 } },
    { ...a, frame: { ...a.frame!, enemies: [{ ...enemies[0], instance: 2 }] } },
  ]) {
    assert.equal(playbackSteps([a, b], replayStory([a, b], [turn(0, 2, 1)])).steps.length, 2)
  }
  assert.equal(
    playbackSteps([a, a], replayStory([a, a], [turn(0, 1, 1), turn(1, 2, 2)])).steps.length,
    2,
  )
  const hits = ['焰息 1', '焰息 2', '焰息 3'].map((action) => ({ ...a, action }))
  assert.equal(playbackSteps(hits, replayStory(hits, [turn(0, 3, 1)])).steps.length, 3)
})
test('场地多段分轮合播，不能虚构敌方出手或忽略首尾结算', () => {
  const events = [1, 2, 3, 1, 2].map((n) => proc(n, '场地伤害 ' + n + ' / 3', 4, '虚构叙事'))
  const { steps } = playbackSteps(events, replayStory(events, [turn(0, 5, 1)]))
  assert.deepEqual(
    steps.map((s) => [s.start, s.end, s.damage]),
    [
      [0, 3, 600],
      [3, 5, 300],
    ],
  )
  const { action } = playbackFrame(events, units, 0, steps[0])
  assert.equal(action.from, -1)
  assert.equal(action.links.length, 3)
})

test('首领转阶段前先写入新血条的附伤，挂到新阶段，旧阶段不串伤', () => {
  const strike = proc(1, '开始', 1, '普攻')
  const first = proc(1)
  const phase = proc(1, '进入下一阶段', 4, '首领转阶段')
  strike.frame!.phase = 1
  first.frame!.phase = phase.frame!.phase = 2
  const events = [strike, first, phase]
  const story = replayStory(events, [turn(0, 3, 1)])
  assert.deepEqual(
    playbackSteps(events, story).steps.map((x) => x.main),
    [0, 2],
  )
  assert.deepEqual(eventRows(events, story, 3).tileOf[1].indices, [1, 2])
})
test('纯被动时点只供定位，不单独起播，也不跨回合虚构触发方', () => {
  const a = proc(1, '普攻', 1, '普攻')
  const events = [a, proc(1), a]
  const story = replayStory(events, [turn(0, 1, 1), turn(1, 2, 2), turn(2, 3, 3)])
  const playback = playbackSteps(events, story)
  assert.equal(playback.nextAction(1), 2)
  assert.equal(playback.byEvent[0].bonus, undefined)
  assert.equal(playback.byEvent[2].bonus, undefined)
})
test('只有引擎明确记录操作选择的事件进入抉择点，追击、强制动作和附伤不进入', () => {
  const a = proc(1, '普攻', 1, '普攻')
  const events = [
    a,
    ...(['basic', 'skill', 'ult'] as const).map((kind) => ({
      ...a,
      decision: { kind, beforeSP: 1, beforeEnergy: 0, method: 'auto' as const },
    })),
    proc(1),
    { ...a, action: '追加攻击' },
  ]
  const story = replayStory(events, [turn(0, events.length, 1)])
  assert.deepEqual(story.keys.get('抉择点'), [1, 2, 3])
  assert.equal(story.sources[4].index, 3)
})
