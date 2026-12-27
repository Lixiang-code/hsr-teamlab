import test from 'node:test'
import assert from 'node:assert/strict'
import {
  template,
  defaultConfig,
  defaultEncounter,
  configSchema,
  resolve,
  type Member,
  type EnemySpec,
  type Config,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { enemyIds, enemyPreset } from '../src/engine/enemyCatalog'
import { Survival } from '../src/engine/survival'
import { Afflictions } from '../src/engine/afflictions'

const actor = (id: string, extra: Partial<Member> = {}): Member => ({
  ...template(id, 1),
  atk: 1000,
  hp: 20000,
  def: 1000,
  crit: 0,
  cd: 0,
  bonus: 0,
  cone: '',
  start: 0,
  err: 100,
  res: 0,
  ...extra,
})
const foe = (enemyId: string, extra: Partial<EnemySpec> = {}): EnemySpec => ({
  enemyId,
  hp: 1000000,
  toughness: 300,
  spd: 100,
  weaknesses: [],
  rawDamage: 100,
  effectRes: 0,
  resistance: 0,
  ...extra,
})
// 用真实敌人行动脚本和固定数值构造可手算的输入。先清掉第一波再检验状态与能量。
const first = [foe('8001010', { hp: 1, spd: 1 })]
const dan = actor('1002', { start: 100 })
const team = [actor('1107'), actor('1001'), actor('1104', { start: 100 }), dan]
const plain = [actor('1105'), actor('1110'), actor('1003'), dan]
function play(
  waves: EnemySpec[][],
  roster: Member[] = team,
  opts: Partial<Config> = {},
  techniques: string[] = [],
  trace = true,
  sample = 0,
) {
  const cfg = configSchema.parse({
    ...defaultConfig(),
    strategy: 'auto',
    seed: 1,
    samples: 1,
    sp: 5,
    enemyLevel: 80,
    cycles: 1,
    team: roster,
    encounter: { ...defaultEncounter(), weaknesses: [], rawDamage: 0, hitEnergy: 9, waves, techniques },
    ...opts,
  })
  const allies = cfg.team.map(resolve)
  return run(cfg, allies, candidates(allies, false)[0], sample, trace)
}
function near(n: number, m: number) {
  assert.ok(Math.abs(n - m) < 1e-6, n + ' 与 ' + m + ' 不相等')
}

test('跨波保留护盾。灯昼龙鱼群攻给四个目标逐人回能，克拉拉和三月七各反击一次', () => {
  const v = play([first, [foe('2012010')]])
  const [hit, ...counter] = v.events.filter((e) => e.frame?.wave === 2)
  assert.equal(hit.action, '宵明')
  assert.equal(hit.frame!.victims!.length, 4)
  // 100 原始攻击 × 1.5 × 0.5，克拉拉另减 10%。同一次攻击施加的减防本次不吃。
  near(hit.frame!.absorbed, 75 * 3 + 67.5)
  near(hit.frame!.incoming, 0)
  assert.deepEqual(
    hit.frame!.victims!.map((t) => t.energy),
    [5, 5, 5, 5],
  )
  assert.deepEqual(hit.energyTeam, [5, 5, 10, 20])
  assert.deepEqual(counter.map((x) => x.name).sort(), ['三月七', '克拉拉'])
  assert.ok(counter.every((x) => x.action === '追加攻击' && x.av === hit.av))
  assert.deepEqual(counter.at(-1)!.energyTeam, [10, 15, 10, 20])
})

test('守护者之影的扩散只打临近槽位，主位 15、邻位 7.5 乘受击者各自回能效率', () => {
  const roster = plain.map((u, j) => ({ ...u, err: 100 + 5 * j }))
  const seen = new Set<number>()
  for (let k = 0; k < 12; k++) {
    const v = play([first, [foe('8003030', { spd: 150 })]], roster, {}, [], true, k)
    const pos = v.events.findIndex((e) => e.action === '谴罚闪电')
    const hit = v.events[pos],
      before = v.events[pos - 1]
    const victims = hit.frame!.victims!
    const primary = victims.find((x) => x.energy === 15)!.target
    seen.add(victims.length)
    const ids = roster.flatMap((_, j) => (Math.abs(j - primary) <= 1 ? [j] : []))
    assert.deepEqual(victims.map((x) => x.target).sort(), ids)
    for (const j of [0, 1, 2, 3]) {
      const touched = victims.find((x) => x.target === j)
      const main = j === primary
      near(
        hit.energyTeam[j] - before.energyTeam[j],
        touched ? ((main ? 15 : 7.5) * roster[j].err) / 100 : 0,
      )
      if (touched) near(touched.damage, main ? 100 : 75)
    }
  }
  assert.deepEqual(seen, new Set([2, 3]))
})

test('六次犀弩弹射可重复命中同一角色。没有单段回能资料时，同目标只取一次实验回能', () => {
  let touchedClara = false
  for (let k = 0; k < 10; k++) {
    const v = play([first, [foe('2022060')]], team, {}, [], true, k)
    const hit = v.events.find((e) => e.action === '犀弩')!
    const victims = hit.frame!.victims!
    const slots = new Set(victims.map((t) => t.target))
    assert.equal(victims.length, slots.size)
    near(
      victims.reduce((n, x) => n + x.absorbed / (x.target === 0 ? 45 : 50), 0),
      6,
    )
    for (const x of victims) near(x.energy, 9)
    const counters = v.events.filter((e) => e.action === '追加攻击')
    assert.equal(counters.filter((e) => e.name === '克拉拉').length, Number(slots.has(0)))
    assert.equal(counters.filter((e) => e.name === '三月七').length, 1)
    touchedClara ||= slots.has(0)
  }
  assert.equal(touchedClara, true)
})

test('永冬之雨可冻结克拉拉并阻止对应反击，冻结结算无受击回能，解冻后跳过本次行动', () => {
  const roster = [
    actor('1107', { spd: 75 }),
    actor('1105', { spd: 74 }),
    actor('1110', { spd: 73 }),
    dan,
  ]
  const branches = new Set<boolean>()
  for (let k = 0; k < 24; k++) {
    const v = play([first, [foe('8003010', { spd: 180 })]], roster, {}, [], true, k)
    const pos = v.events.findIndex((e) => e.action === '永冬之雨')
    const hit = v.events[pos],
      rest = v.events.slice(pos + 1)
    const frozen = hit.frame!.states![0].some((s) => s.includes('冻结'))
    branches.add(frozen)
    const counters = rest.filter(
      (e) => e.name === '克拉拉' && e.action === '追加攻击' && e.av === hit.av,
    )
    assert.equal(counters.length, frozen ? 0 : 1)
    if (frozen) {
      const skip = rest.find((e) => e.name === '克拉拉' && e.action === '跳过行动')!
      near(skip.av, 10000 / 75)
      const tick = rest.find((e) => e.action === '我方持续伤害' && Math.abs(e.av - skip.av) < 1e-7)!
      near(tick.frame!.incoming, 45)
      near(tick.energyTeam[0], hit.energyTeam[0])
    }
  }
  assert.deepEqual(branches, new Set([true, false]))
})

test('穷观阵第一次整招免控能覆盖所有受击者，保留正常群攻伤害与每人15点受击回能', () => {
  const roster = [actor('1208', { eidolon: 4 }), actor('1105'), actor('1110'), dan]
  const v = play([first, [foe('8003010', { spd: 160 })]], roster, {}, ['1208'])
  const pos = v.events.findIndex((e) => e.action === '永冬之雨')
  const hit = v.events[pos],
    before = v.events[pos - 1]
  assert.deepEqual(hit.frame!.states, [[], [], [], []])
  near(hit.frame!.incoming, 4 * 100 * 0.804)
  assert.deepEqual(
    hit.energyTeam.map((n, i) => n - before.energyTeam[i]),
    [30, 15, 15, 15],
  )
  assert.equal(v.timeline.flatMap((x) => x.stages).filter((x) => x.label === '穷观阵免控').length, 1)
})

test('群攻四名队员同时归零只使用一次穷观阵二魂。下一次全灭终止本波，未进入后续波次', () => {
  const roster = [actor('1208', { eidolon: 2 }), actor('1105'), actor('1110'), dan]
  const v = play([first, [foe('2012010', { rawDamage: 100000, spd: 150 })], first], roster, {}, [
    '1208',
  ])
  const hits = v.events.filter((e) => e.action === '宵明')
  assert.equal(hits.length, 2)
  for (const hp of hits[0].frame!.hp) near(hp, 21200 * 0.7)
  assert.deepEqual(hits[1].frame!.hp, [0, 0, 0, 0])
  assert.equal(v.combat!.defeat, true)
  assert.equal(v.combat!.clearAV, null)
  assert.equal(v.combat!.waves!.length, 2)
  near(v.combat!.taken, 4 * 21200 * 1.7)
  near(v.combat!.healed, 4 * 21200 * 0.7)
  assert.equal(v.timeline.flatMap((x) => x.stages).filter((x) => x.label === '复活生效').length, 4)
  assert.equal(v.timeline.flatMap((x) => x.stages).filter((x) => x.label === '确认倒下').length, 4)
})

test('反击击杀金人勾魂使会中断其第二招，剩余强化反击可带到下一波使用', () => {
  const roster = [actor('1107', { start: 100 }), actor('1105'), actor('1110'), actor('1211')]
  const v = play([[foe('2013020', { hp: 100 })], [foe('2012010', { hp: 100 })]], roster)
  assert.deepEqual(
    v.events.map((e) => e.action),
    ['终结技', '剖判', '追加攻击', '宵明', '追加攻击'],
  )
  assert.equal(v.events.filter((e) => e.reason === '强化反击').length, 2)
  assert.deepEqual(
    v.combat!.waves!.map((w) => [w.kills, w.attacks, w.damage]),
    [
      [1, 1, 100],
      [1, 1, 100],
    ],
  )
  near(v.combat!.clearAV!, 200)
  near(v.combat!.follow, 200)
})

test('召唤蜘蛛自毁可清波，不虚增我方伤害、击杀回能或对已消失目标的反击', () => {
  const roster = [actor('1107', { start: 100 }), actor('1105'), actor('1110'), actor('1211')]
  const v = play([[foe('1012021', { spd: 160 })], [foe('2012010', { hp: 100 })]], roster)
  assert.deepEqual(
    v.events.filter((e) => e.frame?.wave === 1).map((e) => e.action),
    ['终结技', '定时模块', '自爆模块'],
  )
  near(v.combat!.waves![0].damage, 0)
  near(v.combat!.waves![1].damage, 100)
  near(v.total, 100)
  near(v.combat!.clearAV!, 225)
})

test('专属控制抵抗与普通效果抵抗相乘，阿兰的持续伤害抵抗不适用于控制', () => {
  const roster = [
    actor('1107', { res: 20 }),
    actor('1203', { res: 20 }),
    actor('1008', { res: 20 }),
    actor('1013', { res: 20 }),
  ].map(resolve)
  const life = new Survival(roster, 29, 0)
  const effects = new Afflictions(roster, life, 29, 0, { delay: () => {}, res: (i) => roster[i].res })
  const count = [0, 0, 0, 0]
  let dot = 0
  for (let k = 0; k < 3000; k++) {
    for (const i of [0, 1, 2, 3]) {
      effects.apply(i, { type: 'freeze', chance: 100, turns: 1, value: 1 }, '单独控制', k, 100)
      count[i] += Number(effects.freeze(i))
      effects.clear(i)
    }
    effects.apply(2, { type: 'wind', chance: 100, turns: 2, value: 1 }, '单独风化', k, 100)
    dot += Number(effects.enter(2).length > 0)
    effects.clear(2)
  }
  for (const [i, p] of [0.8 * 0.65, 0.8 * 0.3, 0.8, 0.8 * 0.65].entries())
    assert.ok(Math.abs(count[i] / 3000 - p) < 0.04)
  assert.ok(Math.abs(dot / 3000 - 0.8 * 0.5) < 0.04)
})

test('全敌人模板在第二波分别运行，受伤、伤害和波次可对账，回放与静默一致', () => {
  const roster = [
    actor('1107', { spd: 90, eidolon: 6, start: 100 }),
    actor('1001', { spd: 99, eidolon: 6 }),
    actor('1104', { spd: 100, eidolon: 6, start: 100 }),
    actor('1208', { spd: 95, eidolon: 6, start: 100 }),
  ]
  for (const id of enemyIds) {
    const waves = [
      [foe('1002030', { hp: 1, spd: 1 })],
      [{ ...enemyPreset(id, 80), spd: 220, hp: 2000000 }],
    ]
    const trial = (trace: boolean) => play(waves, roster, { cycles: 3, seed: 559 }, ['1208'], trace)
    const v = trial(true)
    assert.deepEqual({ ...v, events: [], timeline: [] }, trial(false), id)
    assert.equal(v.combat!.waves!.length, 2, id)
    near(
      v.events.reduce((n, e) => n + (e.frame?.incoming ?? 0), 0),
      v.combat!.taken,
    )
    near(
      v.events.reduce((n, e) => n + e.damage, 0),
      v.total,
    )
    near(
      v.combat!.waves!.reduce((n, w) => n + w.damage, 0),
      v.total,
    )
  }
})

test('最后一名敌人自毁同时使我方团灭，保留阵亡记录但不记为通关', () => {
  const roster = [actor('1107', { start: 100 }), actor('1105'), actor('1110'), actor('1003')]
  // 首招击倒玲可，克拉拉反击清波。下一波蜘蛛自爆命中其余三人。
  const v = play(
    [[foe('2013020', { hp: 1, rawDamage: 100000 })], [foe('1012021', { spd: 160, rawDamage: 100000 })]],
    roster,
    { seed: 34 },
  )
  assert.equal(v.events.at(-1)!.action, '自爆模块')
  assert.deepEqual(v.events.at(-1)!.frame!.hp, [0, 0, 0, 0])
  assert.equal(v.combat!.defeat, true)
  assert.equal(v.combat!.clearAV, null)
  assert.equal(v.combat!.waves!.at(-1)!.end, null)
  near(v.combat!.taken, 80000)
  near(v.total, 1)
})

test('魔阴身士卒首次归零先复起，第二次归零才产生一次击杀回能与换波', () => {
  const roster = [actor('1002', { spd: 120 }), actor('1105'), actor('1110'), actor('1211')]
  const v = play(
    [[foe('2022010', { hp: 100, spd: 1 })], [foe('1002020', { hp: 100, spd: 1 })]],
    roster,
    { cycles: 2 },
  )
  const revived = v.events.filter((e) => e.action === '复起')
  assert.equal(revived.length, 1)
  const skills = v.events.filter((e) => e.action === '战技' && e.slot === 0)
  near(skills[0].damage, 100)
  near(skills[0].energy, 30)
  near(skills[1].damage, 50)
  near(skills[1].energy, 70)
  assert.equal(v.combat!.waves![0].kills, 1)
  near(v.combat!.waves![0].damage, 150)
})

test('实战开关独立改变强化普攻的邻位附伤和护盾读数，静默批量也使用同一套规则', () => {
  const roster = [actor('8003', { spd: 100, eidolon: 6 }), actor('1105'), actor('1110'), actor('1211')]
  const rows = Array.from({ length: 3 }, () => foe('1002020', { spd: 1 }))
  for (const fireSplash of [true, false])
    for (const shieldBeforeStack of [true, false]) {
      const opts = {
        encounter: { ...defaultEncounter(), waves: [rows], rules: { fireSplash, shieldBeforeStack } },
      }
      const full = play([rows], roster, opts)
      const basic = full.events[0]
      assert.equal(basic.action, '强化普攻')
      assert.equal(basic.additions!.length, fireSplash ? 3 : 1)
      near(basic.damage, (1462.5 + 2 * 585 + 500 * (fireSplash ? 3 : 1)) * 0.45)
      const expectedDef = 1000 + (shieldBeforeStack ? 0 : resolve(roster[0]).baseDef * 0.1)
      for (const shield of basic.frame!.shield) near(shield, expectedDef * 0.084 + 116)
      assert.deepEqual({ ...full, events: [], timeline: [] }, play([rows], roster, opts, [], false))
    }
})

test('娜塔莎共用暴击开关只共用首段判定，藿藿有效治疗开关只过滤满血增伤', () => {
  const rows = [foe('1002020', { spd: 1 })]
  const roster = [
    actor('1105', { hp: 5000, spd: 100, crit: 50, cd: 100, eidolon: 6 }),
    actor('1110'),
    actor('1211'),
    actor('1002'),
  ]
  const opts = {
    encounter: { ...defaultEncounter(), waves: [rows], rules: { natashaSharedCrit: true } },
  }
  const seen = new Set<number>()
  for (let k = 0; k < 16; k++) {
    const basic = play([rows], roster, opts, [], true, k).events[0]
    const mainCrit = Number(basic.crits > 0)
    near(basic.damage, (1100 + 2000) * 0.45 * (1 + mainCrit))
    near(basic.additions![0].damage, 900 * (1 + mainCrit))
    seen.add(mainCrit)
  }
  assert.equal(seen.size, 2)
  for (const effectiveHeal of [true, false]) {
    const allies = [
      actor('1217', { eidolon: 6 }),
      actor('1003', { spd: 100 }),
      actor('1110'),
      actor('1105'),
    ]
    const hit = play([rows], allies, {
      encounter: { ...defaultEncounter(), waves: [rows], rules: { effectiveHeal } },
    }).events[0]
    near(hit.damage, 2000 * 0.45 * (effectiveHeal ? 1 : 1.5))
  }
})
