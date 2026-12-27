import test from 'node:test'
import assert from 'node:assert/strict'
import { auditDecisions, decisionCsv, decisionHeader, parseObservations } from '../src/engine/compare'
import { analyze } from '../src/engine/analysis'
import { scenarios } from '../src/engine/presets'
import { configSchema } from '../src/engine/model'
function first(key: string) {
  const config = configSchema.parse(scenarios.find((x) => x.key === key)!.config)
  return analyze({ config }).report.first.events
}
test('只看决策可导出并重新比对主动出手，排除召唤、受控强制普攻与追击，不改完整事件', () => {
  for (const key of ['support', 'reserve', 'swarm', 'resurgence', 'chains', 'core', 'tiles', 'wave']) {
    const t = first(key),
      count = t.length
    const csv = decisionCsv(t)
    assert.ok(csv.startsWith(decisionHeader + '\n'))
    const list = parseObservations(csv, true)
    const d = auditDecisions(list, t)
    assert.ok(d.total > 0)
    assert.equal(d.matched, d.total)
    assert.equal(d.first, null)
    assert.equal(d.prefix, d.total)
    assert.equal(t.length, count)
    assert.ok(
      list.every(
        (x) =>
          x.beforeSP != null &&
          x.beforeEnergy != null &&
          !['自动战技', '追加攻击', '跳过行动', '首领机制', '秘技先攻'].includes(x.action),
      ),
    )
    assert.ok(t.filter((e) => e.decision).every((e) => e.slot < 4 && e.decision?.method === 'auto'))
  }
})
test('只比较有实测值的字段，不将缺省值当成零；保留首个分歧的原因与决策前状态', () => {
  const t = first('support')
  const text =
    '角色,动作,目标,出手前战技点,战技点\n停云,终结技,丹恒·饮月,3,3\n丹恒·饮月,终结技,,0,3\n停云,战技,,,2'
  const d = auditDecisions(parseObservations(text, true), t)
  assert.equal(d.matched, 2)
  assert.equal(d.first, 2)
  assert.equal(d.prefix, 1)
  assert.equal(d.divergence?.predicted?.beforeSP, 3)
  assert.equal(d.divergence?.actual.beforeSP, 0)
  assert.equal(d.breakdown.find((x) => x.field === 'target')?.observed, 1)
  assert.equal(d.breakdown.find((x) => x.field === 'beforeSP')?.matched, 1)
  assert.throws(() => parseObservations('角色,动作,出手前战技点\n停云,战技,0.1', true))
})
test('仅一点战技点时，符玄是否需要开阵改变景元首动；预留本身不消耗战技点', () => {
  const config = configSchema.parse(scenarios.find((x) => x.key === 'reserve')!.config)
  const a = analyze({ config }).report.first.events.find((e) => e.decision)!
  config.encounter!.techniques = ['1208']
  const b = analyze({ config }).report.first.events.find((e) => e.decision)!
  assert.equal(a.name, '景元')
  assert.equal(a.action, '普攻')
  assert.equal(a.sp, 2)
  assert.equal(b.name, '景元')
  assert.equal(b.action, '战技')
  assert.equal(b.sp, 0)
  assert.equal(a.decision!.beforeSP, 1)
  assert.equal(b.decision!.beforeSP, 1)
})

import { chooseTarget } from '../src/engine/targets'
import { EncounterState } from '../src/engine/encounter'
import { resolve } from '../src/engine/model'
test('镜流自动扩散最大化覆盖。单体战技沿用常规规则，明确选敌设置优先', () => {
  const config = configSchema.parse(scenarios.find((x) => x.key === 'jingliu-auto')!.config)
  const r = analyze({ config }).report.first
  for (const action of ['终结技', '强化战技']) {
    const e = r.events.find((e) => e.action === action && e.name === '镜流')!
    assert.ok(e)
    assert.equal(e.targets?.[0]?.index, 1)
    assert.equal(e.targets?.length, 3)
    assert.match(e.reason, /扩散覆盖 3 名/)
  }
  const t = config.team.map(resolve)
  const f = new EncounterState(config, t, 0)
  const aim = { debuffs: () => 0 }
  assert.notEqual(chooseTarget(f, t[0], 'skill', aim), 1)
  assert.equal(chooseTarget(f, t[0], 'ult', aim), 1)
  assert.equal(chooseTarget(f, t[0], 'skill', { ...aim, enhancedBlast: true }), 1)
  config.encounter!.priority = 'low'
  assert.notEqual(chooseTarget(new EncounterState(config, t, 0), t[0], 'ult', aim), 1)
})
test('镜流四敌同场和中间出现空位时按现有邻位比较，多个位置均能覆盖时沿用原有排序', () => {
  const config = configSchema.parse(scenarios.find((x) => x.key === 'jingliu-auto')!.config)
  const line = config.encounter!.waves![0]
  line.unshift({ ...line[2], hp: 50 })
  const t = config.team.map(resolve)
  const f = new EncounterState(config, t, 0),
    aim = { debuffs: () => 0 }
  assert.equal(chooseTarget(f, t[0], 'ult', aim), 1)
  f.foes[1].hp = 0
  assert.equal(chooseTarget(f, t[0], 'ult', aim), 2)
})
