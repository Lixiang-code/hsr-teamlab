import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultConfig, defaultEncounter, template, resolve, type Config } from '../src/engine/model'
import { run, optimize } from '../src/engine/rotation'
import { nextPoint, TurnDurations, TurnCounter, TurnLog } from '../src/engine/turns'

function replay(c: Config) {
  const team = c.team.map(resolve)
  return run(c, team, optimize(c, team), 0, true)
}
const sample = (): Config => ({ ...defaultConfig(), samples: 1, encounter: defaultEncounter() })
test('点位间直接跨过空白时间，不在中间开插入窗口', () => {
  const c = sample()
  c.enemySpd = 1
  c.cycles = 1
  c.team = ['1105', '1211', '1104', '1110'].map((id, i) => ({
    ...template(id, i === 0 ? 125 : i === 1 ? 100 : 1),
    start: 0,
  }))
  const r = replay(c)
  assert.deepEqual(
    r.timeline.map((x) => x.av),
    [0, 80, 100, 150, 150],
  )
  assert.deepEqual(
    r.timeline.map((x) => x.kind),
    ['start', 'turn', 'turn', 'beforeEnd', 'end'],
  )
  assert.deepEqual(
    r.events.map((x) => x.av),
    [80, 100],
  )
})
test('同一时刻可以有多个不同回合，不允许在离场前开启下一回合', () => {
  const t = new TurnLog([])
  t.open('turn', '甲', 80)
  assert.throws(() => t.open('turn', '乙', 80))
  t.close()
  t.open('turn', '乙', 80)
  t.close()
  assert.notEqual(t.records[0].id, t.records[1].id)
  assert.throws(() => t.open('turn', '乙', 70))
})
test('入场时点可触发插入，首个自然行动的路程不受影响', () => {
  const c = sample()
  c.team[0].start = 100
  const r = replay(c)
  assert.equal(r.timeline[0].kind, 'start')
  assert.equal(r.events[0].av, 0)
  assert.equal(r.events[0].action, '终结技')
  assert.equal(r.timeline.at(-2)?.kind, 'beforeEnd')
  assert.equal(r.timeline.at(-1)?.kind, 'end')
  assert.equal(r.timeline.at(-1)?.av, r.combat!.clearAV ?? 350)
})
test('增益必须通过登记和结算。新获得和同回合刷新同名普通增益不扣', () => {
  type K = '新' | '原' | '刷新' | '出手前' | '出手后'
  const active: Partial<Record<K, { turns: number }>> = { 原: { turns: 1 }, 刷新: { turns: 1 } }
  const ledger = new TurnDurations(active, ['出手前', '出手后'])
  active.新 = { turns: 1 }
  active.刷新 = { turns: 1 }
  active.出手前 = { turns: 2 }
  ledger.beforeAction()
  active.出手后 = { turns: 2 }
  ledger.leave((k) => delete active[k])
  assert.deepEqual(active, {
    新: { turns: 1 },
    刷新: { turns: 1 },
    出手前: { turns: 1 },
    出手后: { turns: 2 },
  })
  const l = new TurnDurations(active)
  l.leave((k) => delete active[k])
  assert.deepEqual(active, { 出手后: { turns: 1 } })
})
test('敌方回合内施加和刷新的负面状态不在当次离场误扣', () => {
  const timer = new TurnCounter()
  timer.enter()
  timer.set(2)
  timer.leave()
  assert.equal(timer.turns, 2)
  timer.enter()
  timer.set(2)
  timer.leave()
  assert.equal(timer.turns, 2)
  timer.enter()
  timer.leave()
  assert.equal(timer.turns, 1)
})
test('布洛妮娅拉条后必须处理完终结技，再离场再让丹恒在同 AV 入场', () => {
  const c = sample()
  c.team[1].start = 90
  const r = replay(c)
  const i = r.timeline.findIndex((t) => t.owner === '布洛妮娅')
  const now = r.timeline[i],
    next = r.timeline[i + 1]
  assert.equal(now.av, next.av)
  assert.equal(next.owner, '丹恒')
  assert.ok(now.stages.some((s) => s.label === '插入终结技'))
  assert.equal(now.stages.at(-1)?.label, '离开行动')
  assert.equal(next.stages[0].label, '进入行动')
  assert.equal(next.start, now.end)
  assert.ok(
    next.stages.some(
      (s) => s.label === '增益计时' && s.note.includes('布洛妮娅战技') && s.note.includes('移除'),
    ),
  )
  const same = nextPoint([0, 0, 0, 20], 0, 10, 2)
  assert.equal(same.slot, 2)
})
test('与行动者不同的追击和大招同属原回合，全部排空才离场', () => {
  const c = sample()
  c.cycles = 1
  c.enemySpd = 1
  c.team = ['1003', '1005', '1105', '1104'].map((id, i) => ({
    ...template(id, i ? 1 : 150),
    start: i === 1 ? 95 : 0,
    err: 100,
  }))
  const t = replay(c).timeline[1]
  assert.equal(t.owner, '姬子')
  const cuts = t.stages.filter((x) => x.event != null)
  assert.deepEqual(
    cuts.map((x) => x.label),
    ['普通出手', '追加攻击', '插入终结技', '持续伤害', '持续伤害'],
  )
  assert.ok(cuts[2].note.includes('卡芙卡'))
  assert.equal(t.stages.at(-1)?.label, '离开行动')
})
test('同一时点内第二次充满不推迟到下一个自然行动', () => {
  const c = sample()
  c.cycles = 1
  c.encounter = { ...defaultEncounter(), rawDamage: 0, weaknesses: ['火'], toughness: 20, hp: 1000000 }
  c.team = ['1005', '1217', '1202', '1003'].map((id, i) => ({
    ...template(id, i ? 80 : 150),
    start: 100,
    err: i ? 100 : 200,
  }))
  const r = replay(c)
  assert.equal(
    r.events.filter((e) => e.name === '卡芙卡' && e.action === '终结技' && e.av === 0).length,
    2,
  )
})
test('致命攻击先判定是否复活，复活后仍有后续行动，团灭后不再开新回合', () => {
  const c = sample()
  c.cycles = 1
  c.strategy = 'auto'
  c.enemySpd = 500
  c.encounter = { ...defaultEncounter(), rawDamage: 100000 }
  c.team = ['1104', '1003', '1202', '1002'].map((id) => ({ ...template(id, 1), start: 0 }))
  const r = replay(c),
    first = r.timeline[1].stages
  const labels = first.map((s) => s.label)
  const death = labels.indexOf('濒死判定')
  const saved = labels.indexOf('复活生效')
  assert.ok(labels.includes('敌方攻击') && death > labels.indexOf('敌方攻击'))
  assert.ok(saved > death)
  assert.ok(
    first.slice(death + 1, saved).some((s) => s.label === '免死生效' && s.note.includes('杰帕德')),
  )
  assert.equal(labels.filter((label) => label === '复活生效').length, 1)
  assert.equal(r.combat?.defeat, true)
  assert.equal(r.timeline.at(-3)?.kind, 'enemy')
  assert.equal(r.timeline.at(-1)?.av, 100)
})
test('攻击终结技不触发对友方施放时才生效的信使加速', () => {
  const c = sample()
  c.enemySpd = 1
  c.cycles = 1
  c.team = ['1003', '1105', '1211', '1104'].map((id, i) => ({
    ...template(id, i === 1 ? 100 : 1),
    start: 0,
  }))
  Object.assign(c.team[0], { mode: 'gear', set1: '114', set2: '114', start: 100 })
  const r = replay(c)
  assert.ok(Math.abs(r.events.find((x) => x.name === '娜塔莎')!.av - 100) < 1e-8)
})
test('锋镝在第三个自然回合完成时移除，第四动前的追加攻击也不再受益', () => {
  const c = sample()
  c.seed = 7
  c.cycles = 2
  c.strategy = 'auto'
  c.enemySpd = 1
  c.encounter = { ...defaultEncounter(), hp: 1e6, weaknesses: [], rawDamage: 0 }
  c.team = ['1305', '1105', '1211', '1104'].map((id, i) => ({
    ...template(id, [130, 125, 120, 115][i]),
    start: 0,
  }))
  Object.assign(c.team[0], {
    mode: 'gear',
    cone: '20000',
    rank: 5,
    spd: 27,
    crit: 0,
    err: 0,
    start: 36.5,
  })
  const r = replay(c)
  const t = r.timeline.filter((x) => x.owner === '真理医生')
  assert.equal(t.length, 3)
  assert.ok(t[2].stages.some((s) => s.note.includes('锋镝') && s.note.includes('移除')))
  const late = r.events.find((e) => e.name === '真理医生' && e.av === 240 && e.action === '追加攻击')
  assert.equal(late?.crits, 0)
})

test('逐时点检查事件归属，开场和收尾不额外生成角色动作', () => {
  for (const c of [sample(), defaultConfig()]) {
    const r = replay(c)
    const covered: number[] = []
    for (const [i, w] of r.timeline.entries()) {
      assert.equal(w.start, i ? r.timeline[i - 1].end : 0)
      assert.ok(!i || w.av >= r.timeline[i - 1].av)
      for (const stage of w.stages) {
        if (stage.event === undefined) continue
        assert.ok(stage.event >= w.start && stage.event < w.end)
        assert.equal(r.events[stage.event].av, w.av)
        covered.push(stage.event)
      }
    }
    assert.deepEqual(
      covered,
      r.events.map((_, i) => i),
    )
    assert.equal(r.timeline.at(-1)?.end, r.events.length)
  }
})
test('时间窗中没有任何行动时仍能核查开场和结束两个边界', () => {
  const c = sample()
  c.enemySpd = 1
  c.cycles = 1
  for (const x of c.team) {
    x.start = 0
    x.spd = 1
  }
  const r = replay(c)
  assert.equal(r.events.length, 0)
  assert.deepEqual(
    r.timeline.map((x) => x.kind),
    ['start', 'beforeEnd', 'end'],
  )
})
test('停云回合初充满且在出手前施放增伤按特例计时，战技后得到的加速保留', () => {
  const c = sample()
  c.strategy = 'smart'
  c.cycles = 1
  c.enemySpd = 1
  c.team = ['1202', '1105', '1211', '1104'].map((id, i) => ({
    ...template(id, i ? 80 : 150),
    start: i ? 0 : 99,
  }))
  // 本例只验证自身增益计时，固定停云为受益者，不由自动选人改变前提。
  const r = run(c, c.team.map(resolve), {carry:0,reserve:0,secondary:false,savePull:false}, 0, true)
  const a = r.timeline[1].stages
  assert.ok(a.findIndex((x) => x.label === '插入终结技') < a.findIndex((x) => x.label === '普通出手'))
  assert.ok(
    a.some((x) => x.label === '增益计时' && x.note.includes('停云终结技') && x.note.includes('2 → 1')),
  )
  assert.ok(!a.some((x) => x.label === '增益计时' && x.note.includes('自身加速')))
})
test('在回合末新释放的布洛妮娅终结技，首次离场时不扣持续时间', () => {
  const c = sample()
  c.team[1].start = 90
  const r = replay(c)
  const first = r.timeline.find((x) => x.owner === '布洛妮娅')!
  assert.ok(first.stages.some((x) => x.label === '获得增益' && x.note.includes('布洛妮娅终结技')))
  assert.ok(!first.stages.some((x) => x.label === '增益计时' && x.note.includes('布洛妮娅终结技')))
})

test('只剩杰帕德时，致命攻击触发结束前检查，自救成功取消结束', () => {
  const c = sample()
  c.enemySpd = 500
  c.cycles = 1
  c.strategy = 'auto'
  c.encounter = { ...defaultEncounter(), rawDamage: 100000 }
  c.team = ['1104', '1003', '1202', '1002'].map((id) => ({ ...template(id, 1), start: 0 }))
  const team = c.team.map(resolve)
  const policy = optimize(c, team)
  let seen = false
  for (let k = 0; k < 600 && !seen; k++) {
    const r = run(c, team, policy, k, true)
    const p = r.timeline.findIndex((x) => x.stages.some((s) => s.label === '取消结束'))
    if (p < 0) continue
    assert.ok(r.timeline[p].stages.some((x) => x.label === '结束前检查'))
    assert.equal(r.timeline[p + 1].kind, 'enemy')
    seen = true
  }
  assert.equal(seen, true)
})
