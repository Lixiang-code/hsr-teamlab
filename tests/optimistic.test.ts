import assert from 'node:assert/strict'
import test from 'node:test'
import { Afflictions } from '../src/engine/afflictions'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
} from '../src/engine/model'
import { favorableProc, optimisticConfig, outlook, screenCandidate } from '../src/engine/optimistic'
import { optimize, run } from '../src/engine/rotation'
import { stageSetup } from '../src/engine/stageSetup'
import { Survival } from '../src/engine/survival'

function setup(id = '1213'): Config {
  const config = defaultConfig()
  return {
    ...config,
    cycles: 1,
    sp: 5,
    strategy: 'auto',
    samples: 1,
    enemySpd: 1,
    encounter: { ...defaultEncounter(), hp: 1000000, weaknesses: [], rawDamage: 0 },
    team: [id, '1105', '1211', '1104'].map((member, i) => ({
      ...template(member, i === 0 ? 100 : 1),
      start: 0,
      cone: '',
      crit: 95,
    })),
  }
}

function trial(c: Config, sample: number, trace = true) {
  const team = c.team.map(resolve)
  return run(c, team, optimize(c, team), sample, trace)
}

test('乐观筛选只影响本次试算，正常配置、存档、导入和重新跑的样本均保留真实规则', () => {
  const c = setup()
  const before = structuredClone(c)
  const optimistic = optimisticConfig(c)
  assert.equal(outlook(optimistic)?.crit[0], 5)
  assert.equal(outlook(optimistic)?.crit[1], 0)
  assert.equal(outlook(optimisticConfig(optimistic))?.crit[0], 5)
  assert.equal(outlook({ ...optimistic })?.crit[0], 5)
  assert.equal(outlook(JSON.parse(JSON.stringify(optimistic))), undefined)
  assert.equal(outlook(configSchema.parse(optimistic)), undefined)
  assert.equal(outlook(c), undefined)
  const sample = Array.from({ length: 32 }, (_, i) => i).find((n) => {
    const event = trial(c, n).events[0]
    return event.crits < event.hits
  })
  assert.notEqual(sample, undefined)
  const real = trial(c, sample!)
  const forecast = trial(optimistic, sample!)
  assert.equal(forecast.events[0].hits, 7)
  assert.equal(forecast.events[0].crits, 7)
  assert.ok(forecast.events[0].damage > real.events[0].damage)
  assert.equal(forecast.total, trial(optimistic, sample!, false).total)
  assert.deepEqual(trial(c, sample!), real)
  assert.deepEqual(c, before)
})

test('乐观暴击按所选分支生效，低暴击率仅加五个百分点', () => {
  const c = setup('1003')
  c.team[0].crit = 5
  assert.equal(outlook(optimisticConfig(c))?.crit[0], 5)
  c.team[0].relicRole = 'superbreak'
  assert.equal(outlook(optimisticConfig(c))?.crit[0], 0)
})

test('真理医生的追击仍需先施放战技，其他角色和零概率事件不能借到加成', () => {
  const c = setup('1305')
  const optimistic = optimisticConfig(c)
  assert.ok(favorableProc(optimistic, 'ratioFollow', 0.4, 0.99))
  assert.ok(!favorableProc(optimistic, 'ratioFollow', 0, 0.99))
  assert.ok(!favorableProc(optimistic, 'marchExtra', 0.4, 0.99))
  assert.ok(!favorableProc(c, 'ratioFollow', 0.4, 0.99))
  assert.equal(trial(optimistic, 1).events.filter((e) => e.action === '追加攻击').length, 1)
  const noSP = optimisticConfig({ ...c, sp: 0 })
  assert.equal(trial(noSP, 1).events.filter((e) => e.action === '追加攻击').length, 0)
})

test('四种当期玩法登记独立的筛选规则，通用靶没有额外的关卡优待', () => {
  const stageRules = (id: string) => outlook(optimisticConfig(stageSetup(defaultConfig(), id)))!.stage
  assert.deepEqual(stageRules('hall-1037-upper'), ['resistFirstControl', 'focusFirstRain'])
  assert.deepEqual(stageRules('pf-2028-4-lower'), ['resistFirstControl'])
  assert.deepEqual(stageRules('as-3023-4-3'), ['resistFirstControl'])
  assert.deepEqual(stageRules('peak-12-1'), ['resistFirstControl'])
  assert.deepEqual(stageRules('king-48-plight'), ['resistFirstControl', 'roulette'])
  assert.deepEqual(stageRules('rating-pf'), [])
})

test('首个可抵抗控制逐人独立，必中攻击仍然命中', () => {
  // 饮月自带 35% 控制抵抗，改用没有额外免控的角色核对最终概率。
  const team = setup('1003').team.map(resolve)
  const effects = new Afflictions(team, new Survival(team, 1, 0), 1, 0, {
    delay: () => {},
    res: () => 0,
    resistFirstControl: true,
  })
  const apply = (i: number, chance: number) => {
    effects.apply(i, { type: 'stun', chance, turns: 1, value: 0 }, '控制', 1, 100)
    return effects.stunned(i)
  }
  assert.equal(apply(0, 100), true)
  effects.release(0)
  assert.equal(apply(0, 99.999), false)
  assert.equal(apply(0, 99.999), true)
  assert.equal(apply(1, 99.999), false)
})

test('低于门槛只能暂缓，硬淘汰需要明确的范围、依据、严格界限和全分支覆盖', () => {
  const base = { optimistic: 2600, target: 3300 }
  const upperBound = {
    value: 3200,
    scope: '同一节点与固定配装',
    evidence: '已过 800 AV，剩余满分 3200',
    coversAll: true,
  }
  assert.equal(screenCandidate(base).decision, 'defer')
  assert.equal(screenCandidate({ optimistic: -Infinity, target: -5 }).decision, 'defer')
  assert.equal(screenCandidate({ optimistic: 0 }).decision, 'keep')
  assert.equal(screenCandidate({ ...base, upperBound }).decision, 'eliminate')
  assert.equal(screenCandidate({ ...base, upperBound, pendingBranches: true }).decision, 'keep')
  for (const patch of [{ evidence: ' ' }, { scope: '' }, { coversAll: false }, { value: 3300 }])
    assert.equal(
      screenCandidate({ ...base, upperBound: { ...upperBound, ...patch } }).decision,
      'defer',
    )
  assert.equal(screenCandidate({ optimistic: 3300, incumbent: 3300 }).decision, 'keep')
  const time = screenCandidate({
    optimistic: -311,
    incumbent: -280,
    upperBound: { ...upperBound, value: -300 },
  })
  assert.equal(time.decision, 'eliminate')
  assert.ok(time.reason.includes(upperBound.scope))
})
