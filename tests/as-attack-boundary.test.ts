import assert from 'node:assert/strict'
import test from 'node:test'
import { lineupById } from '../src/engine/lineups'
import { resolve } from '../src/engine/model'
import { scenarios } from '../src/engine/presets'
import { optimize, run, type Event } from '../src/engine/rotation'
import { stageSetup } from '../src/engine/stageSetup'
import { buildParty } from '../src/engine/teamBench'

const stage = 'as-3023-4-1'
function armor(e: Event) {
  const boss = e.frame?.enemies?.find((x) => x.number === 1)
  const label = boss?.status?.find((s) => s.includes('战甲'))
  assert.ok(label)
  return Number(label.split(' × ')[1])
}
function glory(e: Event) {
  const label = e.frame?.states?.[0].find((s) => s.startsWith('荣耀'))
  assert.ok(label)
  return Number(label.split(' × ')[1])
}

test('常胜军两阶段按荣耀扣甲，整串焰息和主动尾爆只算一次，尾爆未弹到首领也结算', () => {
  const team = { ...lineupById.get('cast-mem')!, roles: { '#1407': '2', '!1407': '23040' } }
  const c = stageSetup(buildParty(team, stage, '中'), stage, '3111080')
  const units = c.team.map(resolve)
  const policy = optimize(c, units)
  const { events, combat, total } = run(c, units, policy, 0, true)
  const silent = run(c, units, policy, 0, false)
  assert.equal(combat?.clearAV, silent.combat?.clearAV)
  assert.equal(total, silent.total)
  const verified = new Set<string>()
  for (const [i, hit] of events.entries()) {
    if (hit.action !== '死龙 · 焰息 1') continue
    const tail = events.findIndex((e, j) => j > i && e.action === '死龙 · 离场冲击')
    if (tail < 0 || !events[tail + 1]) continue
    const boss = hit.frame!.enemies![0]
    if (!armor(hit) || armor(hit) <= glory(hit)) continue
    const shots = events.slice(i, tail).filter((e) => e.action.includes('焰息'))
    assert.equal(shots.length, 6)
    assert.ok(
      shots.every(
        (e) => e.av === hit.av && e.damage > 0 && e.targets?.find((t) => t.index === 0)?.count === 10,
      ),
    )
    assert.ok(shots.every((e) => armor(e) === armor(hit)))
    assert.equal(events[tail].av, hit.av)
    assert.equal(events[tail].hits, 6)
    assert.equal(armor(events[tail]), armor(hit))
    // 回放在命中后、攻击结束结算前取快照。下一个事件看到扣甲结果。
    const spent = glory(events[tail])
    assert.equal(armor(events[tail + 1]), armor(hit) - spent)
    if (spent > 1) verified.add('多层荣耀')
    if (!events[tail].targets?.some((t) => t.index === 0 && t.count)) verified.add('尾爆未中首领')
    if (spent === 1) verified.add('阶段' + boss.phase)
  }
  assert.deepEqual(verified, new Set(['阶段1', '阶段2', '多层荣耀', '尾爆未中首领']))
})

test('姬子·启行的整套轨道脉冲只按一次荣耀扣甲，多段光束、弹射与最后一击不重复扣甲', () => {
  for (const eidolon of [0, 2, 6]) {
    const c = stageSetup(
      structuredClone(scenarios.find((x) => x.key === 'orbit6')!.config),
      stage,
      '3111080',
    )
    c.team[0].eidolon = eidolon
    c.strategy = 'auto'
    c.encounter!.techniques = []
    const units = c.team.map(resolve)
    const { events } = run(c, units, optimize(c, units), 0, true)
    const i = events.findIndex((e) => e.action === '拓星者 · 轨道脉冲')
    assert.ok(i > 0)
    const steps = events[i].segments!.map((s) => s.step)
    for (const step of ['光束', '脉冲', '最后一击'])
      assert.ok(steps.some((name) => name?.startsWith(step)))
    assert.equal(armor(events[i]), 12)
    assert.equal(glory(events[i]), 1)
    assert.equal(armor(events[i + 1]), 11)
  }
})
