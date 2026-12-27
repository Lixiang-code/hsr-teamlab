import assert from 'node:assert/strict'
import test from 'node:test'
import {
  configSchema,
  querySchema,
  template,
  defaultEncounter,
  resolve,
  type Config,
  type EnemySpec,
} from '../src/engine/model'
import { hallExample, stageConfig, scoreHall } from '../src/engine/hall'
import { mocSeasons } from '../src/engine/moc'
import { analyze } from '../src/engine/analysis'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { Turbulence } from '../src/engine/turbulence'
import { EncounterState } from '../src/engine/encounter'
function setup() {
  const { upper, lower } = hallExample()
  upper.samples = 1
  return { config: upper, hall: { season: '1009' as const, floor: 12, lower } }
}
function trial(cfg: Config, sample = 0, trace = true) {
  const c = configSchema.parse(cfg),
    u = c.team.map(resolve)
  return run(c, u, candidates(u, false)[0], sample, trace)
}
const foe = (hp: number): EnemySpec => ({ hp, spd: 1, toughness: 10, rawDamage: 0, weaknesses: ['火'] })
function local() {
  const q = setup()
  const c = stageConfig(q.config, 'upper', q.hall)
  c.cycles = 2
  c.team = ['1009', '1105', '1110', '1211'].map((id, j) => ({
    ...template(id, j === 0 ? 100 : 1),
    atk: 1000,
    bonus: 0,
    crit: 0,
    cd: 0,
    err: 100,
    start: 0,
  }))
  c.encounter = { ...defaultEncounter(), waves: [[foe(500)], [foe(1000000)]], moc: c.encounter!.moc }
  return c
}
test('第18期首波0T清场保留紊流，第二波开头不释放，经过150 AV才结算', () => {
  const cfg = local()
  const r = trial(cfg)
  const boundary = r.timeline.find((x) => x.kind === 'wave')!
  assert.equal(boundary.av, 100)
  assert.ok(boundary.stages.some((s) => s.label === '跨波保留'))
  assert.ok(!r.events.some((x) => x.action === '记忆紊流' && x.av === 100))
  const events = r.events.filter((x) => x.action === '记忆紊流')
  assert.ok(events.length >= 2)
  assert.ok(events.every((x) => x.frame?.wave === 2 && x.av === 250))
  assert.equal(
    r.combat!.turbulence,
    events.reduce((n, e) => n + e.damage, 0),
  )
  assert.deepEqual({ ...r, events: [], timeline: [] }, trial(cfg, 0, false))
  cfg.encounter!.moc!.enabled = false
  assert.equal(trial(cfg).combat!.turbulence, 0)
})
test('同一轮可跨波，紊流计数上限十次，释放后近战与环境分别归属', () => {
  const c = local()
  const f = new EncounterState(c, c.team.map(resolve), 0),
    w = new Turbulence(f)
  const struck = [{ count: 5, gauge: 0, delay: 0 }]
  for (let i = 0; i < 21; i++) w.register('skill', struck)
  assert.equal(w.stacks, 10)
})
test('第19期入场选择符合条件的队员提前，初始行动和记忆紊流保留独立时点', () => {
  const q = setup(),
    cfg = stageConfig(q.config, 'upper', { ...q.hall, season: '1010' })
  cfg.encounter!.techniques = []
  const r = trial(cfg)
  assert.ok(r.timeline[0].stages.some((s) => s.label === '立即行动'))
  assert.equal(r.events.find((e) => e.action.includes('普攻'))?.av, 0)
  assert.equal(r.combat!.turbulence, 0)
})
test('两队各自过关但合计超时不通关，在用时门槛上恰好达标可以得星', () => {
  const ok = (cycles: number, alive = true) => ({ cycles, alive, won: true })
  const r = scoreHall(
    [ok(5), ok(6), ok(10, false), ok(16), ok(3, false), { ...ok(0), won: false }],
    [ok(5), ok(5), ok(10), ok(14), ok(4), ok(0)],
    '1009',
    12,
  )
  assert.equal(r.timeout, 1)
  assert.equal(r.failedUpper, 1)
  assert.deepEqual(r.counts, [2, 1, 2, 1])
  assert.equal(r.clears, 4)
  assert.equal(r.threeRate, 1 / 6)
  assert.equal(r.mean, (10 + 11 + 20 + 7) / 4)
})
test('同一开拓者不同命途不能分两侧上场；不得把较早版本配置成不存在的12层', () => {
  const q = setup()
  assert.ok(querySchema.safeParse(q).success)
  assert.equal(querySchema.safeParse({ ...q, hall: { ...q.hall, season: '1007' } }).success, false)
  q.config.team[0] = template('8001')
  q.hall.lower.team[0] = template('8003')
  assert.equal(querySchema.safeParse(q).success, false)
})
test('上下半自动恢复真实关卡面板，不能把实验靶低血或高额外减防带入正式比较', () => {
  const q = setup()
  q.config.shred = 90
  q.config.team[0].start = 90
  q.config.enemyLevel = 1
  const c = stageConfig(q.config, 'lower', q.hall)
  assert.equal(c.enemyLevel, 95)
  assert.equal(c.shred, 0)
  assert.equal(c.team[0].start, 50)
  assert.equal(c.encounter!.waves?.[1][0].hp, 583862)
  assert.equal(c.encounter!.waves?.[1][0].phases, 2)
})
test('每期末层完整配对，能量、波次耗轮与累计伤害守恒', () => {
  for (const s of mocSeasons) {
    const q = setup()
    const x = analyze({ ...q, hall: { ...q.hall, season: s.id, floor: s.floors.length } })
    const top = x.report.first,
      bottom = x.hall!.lower.first,
      status = x.hall!.summary.firstRun
    assert.equal(status.used, top.combat!.spentCycles + bottom.combat!.spentCycles)
    for (const side of [top, bottom]) {
      const c = side.combat!
      assert.ok(
        Math.abs(side.total - c.follow - c.direct - c.dot - c.breakDamage - c.chain - c.turbulence) <
          1e-4,
        s.id + '分账',
      )
      assert.ok(
        Math.abs(side.total - side.units.reduce((n, u) => n + u.damage, 0) - c.chain - c.turbulence) <
          1e-4,
        s.id + '归属',
      )
      const order = side.timeline.flatMap((t) =>
        t.stages.flatMap((e) => (e.event == null ? [] : [e.event])),
      )
      assert.deepEqual(
        order,
        side.events.map((_, k) => k),
        s.id + '时间线',
      )
      assert.ok(
        side.events.every((v, i, a) => Number.isFinite(v.total) && (!i || v.av >= a[i - 1].av - 1e-7)),
      )
    }
  }
})
test('早期分别开怪重置开战状态，保留上一场生命和能量，完整日志与静默一致', () => {
  const q = setup()
  const cfg = stageConfig(q.config, 'upper', { ...q.hall, season: '117', floor: 1, separate: true })
  const a = trial(cfg)
  assert.deepEqual({ ...a, events: [], timeline: [] }, trial(cfg, 0, false))
  assert.equal(a.combat!.waves!.length, 2)
  assert.ok(a.timeline.some((t) => t.stages.some((s) => s.label === '分组开战')))
  assert.ok(a.events.some((e) => e.frame?.wave === 2))
  assert.ok(a.events.every((v, i, x) => i === 0 || v.total >= x[i - 1].total - 1e-7))
  const indices = a.timeline.flatMap((t) => t.stages.flatMap((e) => (e.event == null ? [] : [e.event])))
  assert.deepEqual(
    indices,
    a.events.map((_, k) => k),
  )
})
import { enemyPreset } from '../src/engine/enemyCatalog'
import { enemySchema } from '../src/engine/model'
import { hallSeed } from '../src/engine/hall'
test('只允许为首领配有效的阶段数量，各条血量与实际阶段数一致', () => {
  const boss = enemyPreset('2024010', 80)
  assert.ok(enemySchema.safeParse({ ...boss, phaseHP: [1, 100] }).success)
  assert.ok(!enemySchema.safeParse({ ...boss, phases: 2, phaseHP: [1] }).success)
  assert.ok(!enemySchema.safeParse({ ...boss, phases: 3 }).success)
  assert.ok(!enemySchema.safeParse({ ...foe(500), phaseHP: [123] }).success)
})
test('从混沌回忆单独分析下半时，保留本组种子、策略和首条完整日志', () => {
  const q = setup()
  q.config.seed = 1
  const paired = analyze(q).hall!.lower
  const cfg = stageConfig(
    {
      ...q.hall.lower,
      samples: 1,
      seed: hallSeed(q.config.seed, 'lower'),
      strategy: q.config.strategy,
    },
    'lower',
    q.hall,
  )
  assert.deepEqual(analyze({ config: cfg }).report, paired)
})
