import assert from 'node:assert/strict'
import test from 'node:test'
import { BossBrain } from '../src/engine/bossActions'
import { enemyPreset } from '../src/engine/enemyCatalog'
import { EncounterState } from '../src/engine/encounter'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  enemySchema,
  template,
  resolve,
  type EnemySpec,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'

function config(...foes: EnemySpec[]) {
  return configSchema.parse({
    ...defaultConfig(),
    cycles: 3,
    seed: 2026,
    strategy: 'auto',
    samples: 1,
    enemyLevel: 90,
    team: ['1109', '1105', '1110', '1211'].map((id, i) => ({
      ...template(id, i ? 1 : 100),
      hp: 30000,
      atk: 1000,
      def: 1000,
      res: 0,
      start: 0,
      crit: 0,
      cone: '',
      err: 100,
    })),
    // 直接选择残血首领，隔离转阶段与锁定，不依赖自动选敌版本。
    encounter: { ...defaultEncounter(), priority: 'low', waves: [foes] },
  })
}
function battle(enemy: EnemySpec) {
  const cfg = config(enemy),
    team = cfg.team.map(resolve),
    policy = candidates(team, false)[0]
  const result = run(cfg, team, policy, 0, true)
  assert.deepEqual({ ...result, events: [], timeline: [] }, run(cfg, team, policy, 0, false))
  return result.events
}

test('预兆锁定到下一次行动，普通与历战余响使用独立倍率、冻结和冰槊面板', () => {
  const c = { ...enemyPreset('1005010', 90), hp: 500000 }
  const normal = battle(c),
    echo = battle({ ...c, cocoliaVariant: '1005012' })
  assert.deepEqual(normal, battle({ ...c, cocoliaVariant: '1005010' }))
  for (const events of [normal, echo]) {
    const lock = events.find((e) => e.action === '灭世纪的预兆')!
    const strike = events.find((e) => e.action === '裂魂寒流')!
    assert.equal(lock.target, strike.target)
    assert.ok(Math.abs(strike.av - lock.av - 10000 / c.spd) < 1e-6)
    const spears = lock.frame!.enemies!.slice(1)
    assert.equal(spears.length, 2)
    assert.deepEqual(
      spears.map((x) => x.maxHP),
      events === echo ? [49495, 49495] : [35196, 35196],
    )
    assert.ok(spears.every((x) => x.maxToughness === (events === echo ? 40 : 30)))
    assert.equal(
      strike.frame!.states!.flat().some((x) => x.includes('冻结')),
      events === echo,
    )
    assert.ok(!events.some((e) => e.action === '冷酷追击'))
  }
  const damage = (events: typeof echo) => events.find((e) => e.action === '裂魂寒流')!.frame!.incoming
  assert.ok(Math.abs(damage(echo) / damage(normal) - 6.5 / 2.375) < 1e-6)
})

test('决意只在阶段切换时生效，清除先前锁定，后续面板速度控制第二阶段间距', () => {
  for (const speed of [undefined, 200]) {
    const c = { ...enemyPreset('1005010', 90), phaseHP: [1, 500000], phase2Speed: speed }
    const events = battle(c)
    const decision = events.filter((e) => e.action === '创世者的决意')
    assert.equal(decision.length, 1)
    assert.equal(decision[0].frame!.phase, 2)
    assert.equal(decision[0].av, events.find((e) => e.action === '首领转阶段')!.av)
    assert.ok(!events.some((e) => e.action === '裂魂寒流'))
    const chord = events.find((e) => e.action === '创世和弦')!
    const ultimate = events.find((e) => e.action === '创世绝响')!
    assert.match(chord.reason, /虚数/)
    assert.match(ultimate.reason, /虚数/)
    assert.ok(Math.abs(ultimate.av - chord.av - 10000 / (speed ?? c.spd)) < 1e-6)
    assert.equal(c.spd, 158.4)
  }
})

function breakTarget(f: EncounterState) {
  const g = f.gauge
  const b = g.apply({
    id: '1002',
    action: 'basic',
    element: '风',
    slot: 0,
    baseLoss: g.max,
    breakEffect: 0,
    efficiency: 0,
    shred: 0,
    resistance: 0,
    vulnerability: 0,
    ignoreWeakness: true,
  })
  assert.equal(b.broke, true)
}
test('引擎狭缝仅消费实际击破恢复，保留植入和残余持续伤害，未录入时保留上一组', () => {
  const cfg = config(
    { ...enemyPreset('8013141', 90), engineRecoveryWeaknesses: [['冰', '风'], ['雷']] },
    enemyPreset('8013141', 90),
  )
  const f = new EncounterState(cfg, cfg.team.map(resolve), 0)
  f.gauge.implant('量子')
  breakTarget(f)
  assert.equal(f.gauge.turn(true).recovered, false)
  assert.ok(f.gauge.natural('物理'))
  assert.equal(f.gauge.turn().recovered, true)
  f.boss.recovered()
  assert.ok(f.gauge.natural('冰') && f.gauge.natural('风') && !f.gauge.natural('物理'))
  assert.ok(f.gauge.weak('量子') && !f.gauge.natural('量子'))
  assert.deepEqual(f.target.weaknesses, ['冰', '风'])
  breakTarget(f)
  assert.equal(f.gauge.turn().recovered, true)
  f.boss.recovered()
  assert.ok(f.gauge.has('风化'))
  assert.deepEqual(f.target.weaknesses, ['雷'])
  breakTarget(f)
  f.gauge.turn()
  f.boss.recovered()
  assert.deepEqual(f.target.weaknesses, ['雷'])
  assert.match(f.boss.status(0).join(' '), /第 3 次恢复.*待核/)
  f.select(1)
  breakTarget(f)
  f.gauge.turn()
  f.boss.recovered()
  assert.deepEqual(f.target.weaknesses, ['物理', '火'])
  assert.deepEqual(cfg.encounter!.waves![0][0].weaknesses, ['物理', '火'])
})

test('末日兽重建的引擎重新读取第一组，第一阶段不使用灾虐前兆与末日临空', () => {
  const cfg = config({ ...enemyPreset('8015010', 90), engineRecoveryWeaknesses: [['冰'], ['火']] })
  const f = new EncounterState(cfg, cfg.team.map(resolve), 0)
  const main = f.foe.brain as BossBrain
  let moves = main.opening()
  for (const phase of [1, 2]) {
    f.select(0)
    assert.equal(main.phase, phase)
    for (const id of moves[0].summon!) f.summonEnemy(enemyPreset(id, 90))
    const j = f.foes.findIndex((x) => x.hp > 0 && x.target.enemyId === '8013141')
    f.select(j)
    breakTarget(f)
    f.gauge.turn()
    f.boss.recovered()
    assert.deepEqual(f.target.weaknesses, ['冰'])
    const names = Array.from({ length: 5 }, () =>
      f.foe.brain!.next({ alliedIds: ['8012140', '8012142'] }),
    )
      .flat()
      .map((m) => m.name)
    assert.equal(names.includes('末日临空'), phase === 2)
    assert.equal(names.includes('灾虐前兆'), phase === 2)
    if (phase === 1) {
      f.select(0)
      f.hp = 0
      moves = f.advancePhase(0, 100)
    }
  }
})

test('变体与实测字段不允许错误模板、非法速度、空行或重复弱点', () => {
  const base = enemyPreset('1005010', 90)
  assert.ok(!enemySchema.safeParse({ ...base, phase2Speed: 0 }).success)
  assert.ok(!enemySchema.safeParse({ ...base, cocoliaVariant: '1005013' }).success)
  assert.ok(!enemySchema.safeParse({ ...base, engineRecoveryWeaknesses: [['冰']] }).success)
  const engine = enemyPreset('8013141', 90)
  for (const bad of [[], [[]], [['火', '火']], [['未知']]])
    assert.ok(!enemySchema.safeParse({ ...engine, engineRecoveryWeaknesses: bad }).success)
})

test('真实行动链触发引擎狭缝，恢复后的火属性攻击不再削减已改成冰弱点的韧性', () => {
  const base = { ...enemyPreset('8013141', 90), hp: 500000, toughness: 20, spd: 90 }
  const replay = battle({ ...base, engineRecoveryWeaknesses: [['冰'], ['雷']] })
  const skills = replay.filter((e) => e.slot === 0 && e.action === '战技')
  assert.equal(skills[0].frame!.toughness, 0)
  assert.equal(skills[1].frame!.toughness, 20)
  assert.ok(skills[1].frame!.enemies![0].status!.some((s) => s.includes('指定弱点 冰')))
  const fallback = battle(base).filter((e) => e.slot === 0 && e.action === '战技')
  assert.equal(fallback[1].frame!.toughness, 0)
  assert.ok(fallback[1].frame!.enemies![0].status!.some((s) => s.includes('待核')))
})
