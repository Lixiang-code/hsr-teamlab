import test from 'node:test'
import assert from 'node:assert/strict'
import { observationHeader, parseObservations, compare } from '../src/engine/compare'
import { analyze } from '../src/engine/analysis'
import { defaultConfig, defaultEncounter } from '../src/engine/model'

const staticHead = '角色,动作,行动值,伤害,战技点,能量,目标'
const fullHead = staticHead + ',敌方生命,韧性,受击损血,治疗,击破伤害'
const head = {
  name: '敌方',
  action: '敌方攻击',
  av: 100,
  damage: 0,
  sp: 1,
  energy: 0,
  target: '丹恒',
}
const frame = { enemyHP: 98765, toughness: 20, incoming: 1234, healing: 432, breakDamage: 0 }
const first = { ...head, ...frame }

test('按固定顺序接受 12 列并兼容早期 7 列', () => {
  assert.equal(observationHeader(false), staticHead)
  assert.equal(observationHeader(true), fullHead)
  const line = '敌方,敌方攻击,100,0,1,0,丹恒,98765,20,1234,432,0'
  assert.deepEqual(parseObservations(fullHead + '\n' + line), [first])
  assert.deepEqual(parseObservations(line), [first])
  assert.deepEqual(parseObservations(staticHead + '\n' + line.split(',').slice(0, 7).join(',')), [head])
  assert.throws(() => parseObservations(line + ',0'), /12 列/)
})

test('英文大小写混合、中文子集、空列与 TSV 可对照嵌套事件', () => {
  const rows = parseObservations(
    'name\taction\tenemyHP\t受击损血\t治疗\tbreakDamage\t韧性\n敌方\t敌方攻击\t98765\t1234\t\t0\t20',
  )
  assert.deepEqual(rows, [
    {
      name: '敌方',
      action: '敌方攻击',
      enemyHP: 98765,
      incoming: 1234,
      breakDamage: 0,
      toughness: 20,
    },
  ])
  assert.equal(compare(rows, [{ ...head, frame }]).matched, 1)
  assert.equal(compare(rows, [first]).matched, 1)
  assert.equal(compare([head], [{ ...head, frame }]).matched, 1)
  const staticMismatch = compare(rows, [head])
  assert.equal(staticMismatch.first, 1)
  assert.match(staticMismatch.diffs[0].reason, /敌方生命.*缺失.*韧性.*受击损血.*击破伤害/)
  assert.doesNotMatch(staticMismatch.diffs[0].reason, /治疗/)
})

test('零值严格比对，正数容差独立适用，韧性不能把击破判成未破', () => {
  assert.deepEqual(parseObservations(JSON.stringify([first])), [first])
  const observed = { ...first, breakDamage: 123 }
  const atEdge = {
    ...head,
    frame: { enemyHP: 98766, toughness: 20.005, incoming: 1233, healing: 433, breakDamage: 124 },
  }
  assert.equal(compare([observed], [atEdge]).matched, 1)
  for (const [field, value] of Object.entries({
    enemyHP: 98766.1,
    toughness: 20.0051,
    incoming: 1235.1,
    healing: 433.1,
    breakDamage: 124.1,
  })) {
    assert.equal(
      compare([observed], [{ ...atEdge, frame: { ...atEdge.frame, [field]: value } }]).first,
      1,
    )
    assert.equal(compare([{ ...observed, [field]: 0 }], [{ ...observed, [field]: 0.001 }]).first, 1)
    assert.throws(() => parseObservations(JSON.stringify([{ ...observed, [field]: -1 }])), /非负/)
  }
  assert.throws(() => parseObservations('角色,动作,enemyHP,敌方生命\n丹恒,战技,1,1'), /重复/)
})

test('实际引擎输出的首条和三个分位样本可逐事件回读，敌方和队员按原顺序保留', () => {
  const config = { ...defaultConfig(), samples: 12, encounter: defaultEncounter() }
  const { report } = analyze({ config })
  assert.equal(report.typical.length, 3)
  const traces = [report.first, ...report.typical.map((x) => x.trace)]
  for (const trace of traces) {
    const events = trace.events
    assert.ok(events.some((e) => e.slot === 4 && e.action === '敌方攻击'))
    const csv =
      fullHead +
      '\n' +
      events
        .map((e) => {
          const f = e.frame!
          return [
            e.name,
            e.action,
            e.av,
            e.damage,
            e.sp,
            e.energy,
            e.target,
            f.enemyHP,
            f.toughness,
            f.incoming,
            f.healing,
            f.breakDamage,
          ].join(',')
        })
        .join('\n')
    const rows = parseObservations(csv)
    assert.equal(compare(rows, events).matched, events.length)
    const hit = events.findIndex((e) => e.frame!.incoming > 0)
    assert.ok(hit >= 0)
    rows[hit].incoming = 0
    assert.equal(compare(rows, events).first, hit + 1)
  }
})
