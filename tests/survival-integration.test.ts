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
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { analyze } from '../src/engine/analysis'
import { enemyPreset } from '../src/engine/enemyCatalog'

function near(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, '实际 ' + a + '，预期 ' + b)
}
function member(id: string, spd = 1, changes: Partial<Member> = {}): Member {
  return {
    ...template(id, spd),
    start: 0,
    hp: 4000,
    def: 1000,
    atk: 2000,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    cone: '',
    ...changes,
  }
}
function scene(team: Member[], rawDamage = 2000, enemySpd = 100, cycles = 1, seed = 19): Config {
  return configSchema.parse({
    ...defaultConfig(),
    enemyLevel: 80,
    cycles,
    strategy: 'auto',
    samples: 1,
    seed,
    sp: 5,
    enemySpd,
    team,
    encounter: { ...defaultEncounter(), hp: 1e6, weaknesses: [], rawDamage, hitEnergy: 10 },
  })
}
function solo(first: Member) {
  return [first, member('1003'), member('1002'), member('1109')]
}
function trial(cfg: Config, sample = 0, trace = true) {
  const team = cfg.team.map(resolve)
  return run(cfg, team, candidates(team, cfg.strategy === 'smart')[0], sample, trace)
}

test('实战中先启动穷观阵，再独立扣血，直接目标获得常规受击能量，符玄不获分摊能量', () => {
  const cfg = scene(solo(member('1208', 125)))
  const { events, combat } = trial(cfg)
  assert.deepEqual(
    events.map((e) => e.action),
    ['战技', '敌方攻击'],
  )
  const hit = events[1]
  assert.equal(hit.target, '丹恒')
  assert.deepEqual(hit.energyTeam, [30, 0, 10, 0])
  assert.deepEqual(hit.frame!.maxHP, [4240, 4240, 4240, 4240])
  near(hit.frame!.hp[0], 4240 - 2000 * 0.65 * 0.5 * 0.82)
  near(hit.frame!.hp[2], 4240 - 2000 * 0.35 * 0.5 * 0.82)
  near(hit.frame!.incoming, 820)
  near(combat!.taken, 820)
})

test('符玄战普普续阵，续阵回能和生命倍率在后续行动中同时生效', () => {
  const { events } = trial(scene(solo(member('1208', 120)), 0, 1, 4))
  assert.deepEqual(
    events.map((e) => e.action),
    ['战技', '普攻', '普攻', '战技', '普攻', '终结技'],
  )
  assert.deepEqual(
    events.map((e) => e.energy),
    [30, 50, 70, 120, 135, 5],
  )
  near(events[1].damage, 4240 * 0.5 * 0.45)
  near(events.at(-1)!.damage, 4240 * 0.45)
  for (const e of events) assert.deepEqual(e.frame!.maxHP, [4240, 4240, 4240, 4240])
  assert.equal(events.at(-1)!.target, '敌方')
})

test('罗刹受击窗口自动治疗使能量充满，原地插入终结技并展开结界，到下一位攻击才触发群疗', () => {
  const party = solo(member('1203', 1, { start: 70 }))
  party[1].spd = 100
  const { events, combat, timeline } = trial(scene(party, 4400, 125))
  assert.deepEqual(
    events.map((e) => [e.action, e.av, e.sp]),
    [
      ['敌方攻击', 80, 5],
      ['终结技', 80, 5],
      ['战技', 100, 4],
    ],
  )
  assert.equal(events[0].energyTeam[0], 100)
  assert.equal(events[1].target, '敌方')
  near(events[0].frame!.healing, 2000)
  near(events[1].frame!.healing, 0)
  near(events[2].frame!.healing, 200)
  near(combat!.healed, 2200)
  const enemy = timeline.find((x) => x.kind === 'enemy')!
  assert.deepEqual(
    events.slice(enemy.start, enemy.end).map((e) => e.name),
    ['敌方', '罗刹'],
  )
})

test('强化藿藿开局充满能量，银枝得到 20% 能量和额外攻击，最低血量队友在银枝入场受疗', () => {
  const cfg = scene(
    [member('1217', 1, { start: 80 }), member('1302', 100), member('1002'), member('1109')],
    1000,
    120,
  )
  const { events } = trial(cfg)
  const [opening, enemy, heal, attack] = events
  assert.equal(opening.av, 0)
  assert.equal(opening.name, '藿藿')
  assert.equal(opening.action, '终结技')
  assert.equal(opening.target, '全队')
  near(opening.energyTeam[1], 38) // 银枝自身首次入场的 2 点加 180 × 0.2。
  near(opening.energyTeam[2], 20)
  near(opening.energyTeam[3], 24)
  assert.equal(enemy.target, '丹恒')
  near(heal.frame!.healing, 300)
  near(heal.frame!.hp[2], 3800)
  near(heal.av, attack.av)
  near(attack.damage, (2000 + resolve(cfg.team[1]).baseAtk * 0.64) * 1.2 * 0.45)
})

test('火主战技与敌方单体攻击交替两次后触发强普，自疗并在终结技后再次免费强普', () => {
  const { events } = trial(scene(solo(member('8003', 140)), 1000, 125, 3))
  const actions = events.filter((e) => e.slot === 0)
  assert.deepEqual(
    actions.map((e) => e.action),
    ['战技', '战技', '强化普攻', '终结技', '强化普攻'],
  )
  assert.deepEqual(
    actions.map((e) => e.energy),
    [30, 70, 110, 5, 40],
  )
  assert.deepEqual(
    actions.map((e) => e.sp),
    [4, 3, 4, 4, 5],
  )
  near(actions[2].frame!.healing, 145)
  near(actions[2].damage, 2000 * 1.35 * 0.45)
  near(actions[3].damage, (2000 + 1.5 * 1000) * 0.45)
  near(actions[4].frame!.healing, 200)
  assert.equal(actions[3].target, '敌方')
})

test('火主嘲讽并完全吸收攻击时仍能回能、三月七在同一敌方时点反击，护盾保留到下一回合', () => {
  const cfg = scene([member('8003', 140), member('1001'), member('1003'), member('1002')], 500, 125)
  const { events, combat, timeline } = trial(cfg)
  const [skill, hit, counter, next] = events
  assert.deepEqual(skill.frame!.shield, [140, 140, 140, 140])
  assert.equal(hit.target, '开拓者·存护')
  near(hit.frame!.absorbed, 106.25)
  near(hit.frame!.incoming, 0)
  assert.equal(hit.energyTeam[0], 40)
  assert.equal(counter.action, '追加攻击')
  near(counter.av, hit.av)
  near(combat!.taken, 0)
  near(next.energy, 75) // 40 + 带盾进入 5 + 战技 30
  const point = timeline.find((x) => x.kind === 'enemy')!
  assert.deepEqual(
    events.slice(point.start, point.end).map((e) => e.name),
    ['敌方', '三月七'],
  )
})

test('杰帕德第一次濒死后回满能量，在原敌方行动内开盾', () => {
  const { events, timeline } = trial(scene(solo(member('1104')), 100000))
  assert.deepEqual(
    events.map((e) => [e.av, e.action]),
    [
      [100, '敌方攻击'],
      [100, '终结技'],
    ],
  )
  assert.equal(events[0].energyTeam[0], 100)
  near(events[0].frame!.hp[0], 2000)
  assert.deepEqual(events[1].frame!.shield, [1050, 1050, 1050, 1050])
  const stages = timeline.find((x) => x.kind === 'enemy')!.stages.map((x) => x.label)
  const chain = ['敌方攻击', '濒死判定', '复活生效', '插入终结技', '离开行动']
  assert.deepEqual(
    stages.filter((x) => chain.includes(x)),
    chain,
  )
})

test('娜塔莎、白露和玲可不会在开场满血时空放群疗，在受击后同一时点施放', () => {
  for (const healer of ['1105', '1211', '1110']) {
    const cfg = scene(solo(member(healer, 90, { start: 100 })), 4500)
    const { events } = trial(cfg)
    assert.deepEqual(
      events.slice(0, 2).map((e) => [e.action, e.av]),
      [
        ['敌方攻击', 100],
        ['终结技', 100],
      ],
    )
    near(events[1].frame!.healing, healer === '1105' ? 1012 : 900)
    near(events[1].energy, 5)
    assert.equal(events[1].sp, 5)
  }
})

test('刃支付生命后触发罗刹自动治疗，受治疗增幅生效，最终生命和共享资源正确', () => {
  const cfg = scene(
    [member('1205', 90), member('1203'), member('1002'), member('1109')],
    2000,
    100,
    1,
    2,
  )
  const { events, combat } = trial(cfg)
  assert.equal(events[0].target, '刃')
  near(events[0].frame!.hp[0], 3000)
  near(combat!.healed, 2200)
  near(combat!.taken, 1000)
  const last = events.at(-1)!
  assert.equal(last.action, '强化普攻')
  near(last.frame!.hp[0], 3600)
  near(last.energyTeam[1], 30)
  assert.equal(last.sp, 4)
})

test('混合生存队实际回放、静默推演、批量统计共用同一结算，所有受击和分摊逐行守恒', () => {
  for (const ids of [
    ['1208', '1217', '1104', '1211'],
    ['8003', '1001', '1105', '1110'],
    ['1205', '1203', '1008', '1212'],
  ]) {
    const cfg = scene(
      ids.map((id, i) => member(id, 135 - 7 * i, { start: 25 * i })),
      6900,
      187,
      5,
    )
    const samples = 10
    const summary = analyze({ config: { ...cfg, samples } }).report
    let taken = 0,
      healed = 0
    for (let i = 0; i < samples; i++) {
      const v = trial(cfg, i)
      assert.deepEqual({ ...v, events: [], timeline: [] }, trial(cfg, i, false))
      const damage = v.events.reduce((sum, e) => sum + e.frame!.incoming, 0)
      near(damage, v.combat!.taken)
      for (const e of v.events) {
        const f = e.frame!
        for (let j = 0; j < 4; j++) {
          assert.ok(f.hp[j] >= 0 && f.hp[j] <= f.maxHP[j] + 1e-6)
          assert.ok(f.shield[j] >= 0)
        }
      }
      taken += v.combat!.taken
      healed += v.combat!.healed
    }
    near(summary.combat!.taken, taken / samples)
    near(summary.combat!.healed, healed / samples)
  }
})

test('蚕食者之影的弹射使变身白厄濒死时，白厄以四分之一生命发动最后一击，离场的符玄不分摊', () => {
  const cfg = scene(
    [
      member('1408', 145, { start: 100 }),
      member('1208', 120, { eidolon: 4 }),
      member('1313', 149, { start: 100 }),
      member('1101', 148, { start: 100 }),
    ],
    0,
    200,
    3,
  )
  cfg.encounter!.techniques = ['1208']
  cfg.encounter!.waves = [
    [{ ...enemyPreset('8003040', 80), hp: 1e7, toughness: 500, spd: 205, rawDamage: 1300 }],
  ]
  const r = trial(cfg)
  const j = r.events.findIndex((e) => e.action === '黄金年代的解放' && e.frame?.away?.includes(1))
  assert.ok(j > 0)
  const hit = r.events[j].frame!
  assert.deepEqual(hit.away, [1, 2, 3])
  assert.deepEqual(
    hit.victims!.map((v) => v.target),
    [0],
  )
  near(hit.hp[0], hit.maxHP[0] * 0.25)
  near(hit.hp[1], r.events[j - 1].frame!.hp[1])
  assert.equal(r.events[j + 1].action, '卡厄斯兰那 · 最后一击')
  near(r.events[j].av, r.events[j + 1].av)
  assert.deepEqual({ ...r, events: [], timeline: [] }, trial(cfg, 0, false))
})
