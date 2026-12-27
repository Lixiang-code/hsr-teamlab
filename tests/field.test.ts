import test from 'node:test'
import assert from 'node:assert/strict'
import { autoCarry } from '../src/engine/auto'
import { scenarios } from '../src/engine/presets'
import { fieldChecks, compareField } from '../src/engine/field'
import { configSchema, template, resolve } from '../src/engine/model'
import { openingPlans } from '../src/engine/techniques'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'

const example = (key: string) =>
  structuredClone(scenarios.find((x) => x.key === 'field-' + key)!.config)
function play(key: string, casts?: number) {
  const q = example(key)
  if (casts != null) {
    q.encounter!.techniques = q.encounter!.techniques!.filter((x) => x !== '1202')
    q.encounter!.techniques.push(...Array<string>(casts).fill('1202'))
  }
  const cfg = configSchema.parse(q),
    t = cfg.team.map(resolve),
    p = candidates(t, false)[0]
  const r = run(cfg, t, p, 0, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(cfg, t, p, 0, false))
  return compareField(fieldChecks['field-' + key], r.events)
}
test('停云可重复使用回能秘技，次数和选择关系均受校验。第三次不会溢出', () => {
  const c = example('ratio'),
    t = c.team.map(resolve)
  assert.equal(openingPlans(t, c.encounter!.techniques!).filter((v) => v.id === '1202').length, 2)
  assert.throws(() => openingPlans(t, ['1202', '1202', '1202', '1202']))
  for (const ids of [
    ['1202', '1202', '1202', '1202'],
    ['1217', '1217'],
    ['1003', '1202'],
  ]) {
    c.encounter!.techniques = ids
    assert.equal(configSchema.safeParse(c).success, false)
  }
  assert.ok(play('ratio', 1)[0].ev!.av > 0)
  assert.equal(play('ratio', 2)[0].ev!.decision!.beforeEnergy, 130)
  assert.equal(play('ratio', 3)[0].ev!.decision!.beforeEnergy, 130)
})
test('未知组合中的停云优先星级、首发限定与较新版本，保留已知充能顺序和不可选过滤', () => {
  const member = (id: string, atk: number) => resolve({ ...template(id), atk })
  function pick(a: string, b: string, action: 'skill' | 'ult' = 'skill', skip = -1) {
    return autoCarry(
      [member(a, 5200), member(b, 1700), member('1202', 3900), member('1105', 4300)],
      2,
      (i) => i !== skip,
      -1,
      action,
    )
  }
  assert.equal(pick('1002', '1003'), 1)
  assert.equal(pick('1107', '1305'), 1)
  assert.equal(pick('1107', '1305', 'ult'), 1)
  assert.equal(pick('1102', '1305', 'skill'), 1)
  assert.equal(pick('1204', '1102', 'skill'), 0)
  assert.equal(pick('1204', '1102', 'ult'), 1)
  assert.equal(pick('1107', '1305', 'ult', 1), 0)
  assert.equal(pick('1107', '1305', 'skill', 1), 0)
})
test('上半保留旧版镜流差异，佩拉先攻在个位显示精度内', () => {
  const r = play('light')
  assert.ok(Math.abs(r[0].calculated! - 1364) < 1)
  assert.equal(r[1].ev!.target, '敌方 1')
  assert.ok(r[1].conflicts.includes('选人不同'))
  assert.deepEqual(
    r[2]
      .ev!.segments?.filter((s) => s.target === 1)
      .map((x) => Math.round((100 * x.damage) / r[2].ev!.targets![0].damage)),
    [10, 10, 10, 20, 50],
  )
  assert.equal(r[3].aligned, false)
})
test('真理医生 1.6 录像首段决策和战技点复现，选敌差异保留，不按数值倒推随机种子', () => {
  const rows = play('ratio')
  assert.deepEqual(
    rows.slice(0, 5).map((x) => x.conflicts),
    [[], [], [], [], []],
  )
  assert.equal(rows[0].ev!.av, 0)
  assert.equal(rows[0].ev!.target, '真理医生')
  assert.equal(rows[2].ev!.target, '真理医生')
  assert.equal(rows[3].ev!.av, rows[4].ev!.av)
  assert.equal(rows[3].parts[1].sim, rows[3].ev!.extra)
  assert.notEqual(rows[3].calculated, rows[3].row.damage)
  assert.equal(rows[5].ev!.action, '终结技')
})
test('饮月三个秘技跳字合计只取本次攻击，花火多插一次终结技不导致藿藿配到后来的普攻', () => {
  const rows = play('luna')
  assert.equal(rows[0].parts.length, 3)
  assert.equal(
    rows[0].calculated,
    rows[0].parts.reduce((v, p) => v + p.sim!, 0),
  )
  assert.equal(rows[4].aligned, false)
  assert.ok(rows[4].conflicts.some((v) => v.includes('花火')))
  assert.equal(rows[7].ev!.action, '战技')
  assert.equal(rows[7].calculated, undefined)
})
test('双王录像的前十一项主动动作逐条核对，两次战技分开看主邻目标，随机未匹配仍展示', () => {
  const rows = play('saber')
  assert.equal(rows.length, 11)
  assert.ok(rows.every((v) => v.conflicts.length === 0))
  for (const j of [2, 5]) {
    assert.equal(rows[j].parts.length, 4)
    assert.ok(rows[j].parts.every((v) => Math.abs(v.sim! / v.value - 1) < 0.001))
    assert.ok(Math.abs(rows[j].delta!) < 0.1)
  }
  assert.ok(Math.abs(rows[7].delta!) > 1)
})
test('实际动作缺失时不可用下一招的伤害代填', () => {
  const rows = compareField(fieldChecks['field-saber'], [])
  assert.ok(
    rows.every((x) => x.calculated == null && x.at === -1 && !x.aligned && x.conflicts.length > 0),
  )
})
