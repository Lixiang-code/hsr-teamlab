import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { analyze } from '../src/engine/analysis'
import { querySchema, resolve } from '../src/engine/model'
import { kingStage, kingHealth, type KingBalance } from '../src/engine/challengeKing'
import { optimize, run } from '../src/engine/rotation'
import { sampleBlock, unpack } from '../src/engine/samples'
import { stageSetup } from '../src/engine/stageSetup'
import { preselected } from '../src/engine/choices'
const base = querySchema.parse(
  JSON.parse(readFileSync(new URL('../examples/king-silver-e2.json', import.meta.url), 'utf8')),
).config
const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 1e-4, x + ' / ' + y)
function balance(b: KingBalance, expected: number, initial: number) {
  near(
    initial + b.firstHeal + b.laterHeal - b.suppressed - b.debtLoss + b.hands - b.remaining,
    expected,
  )
  near(b.phase1 + b.phase2 + b.phase3 + b.hands, expected)
}
test('4.8 绝境的三段、首次名义回血及实际生命收支分别计算', () => {
  const hp = kingHealth(kingStage('king-48-plight')!)
  assert.deepEqual(hp, {
    one: 133425726,
    two: 133425726,
    three: 313550456,
    initial: 580401908,
    firstHeal: 133425726,
    nominal: 713827634,
  })
  const cfg = { ...base, samples: 2 }
  const t = cfg.team.map(resolve),
    policy = optimize(cfg, t)
  assert.ok(t.every((u) => u.eidolon === 2 && u.rank === 1))
  const trace = run(cfg, t, policy, 0, true)
  const b = trace.combat!.kingBalance!
  balance(b, trace.total, hp.initial)
  near(b.debtLoss, (hp.two + hp.three) * 0.1)
  near(b.phase1, hp.one)
  near(b.phase3, hp.three * 0.9)
  assert.ok(b.firstHeal > 0 && b.firstHeal < hp.firstHeal)
  assert.equal(b.laterHeal, 0)
  assert.ok(b.suppressed > 0 && b.hands > 0)
  const phases = trace.events.filter((e) => e.action === '首领转阶段')
  assert.equal(phases.length, 2)
  for (const [j, event] of phases.entries())
    near(event.frame!.enemies!.find((x) => x.enemyId === '5035012')!.hp, [hp.two, hp.three][j] * 0.9)
  assert.ok(trace.combat!.clearAV! > 300 && trace.combat!.clearAV! < 500)
  assert.ok(trace.damage300 < trace.total)
  assert.ok(!trace.events.some((e) => e.damage > 0 && e.reason.includes('上限占用')))
  const rows = sampleBlock(cfg, policy, 0, 2)
  assert.deepEqual(unpack(cfg, rows, 0).combat!.kingBalance, b)
  const batch = analyze({ config: cfg })
  assert.deepEqual(batch, analyze({ config: cfg }, [{ rows, policy }]))
  balance(batch.report.combat!.kingBalance!, batch.report.mean, hp.initial)
  assert.equal(batch.report.combat!.zeroClears, 0)
  assert.equal(base.team[0].id, '1506')
  const early = structuredClone(cfg)
  early.team[0].eidolon = 6
  const faster = early.team.map(resolve)
  const first = run(early, faster, optimize(early, faster), 0, true)
  assert.ok(first.combat!.clearAV !== null && first.combat!.clearAV < 300)
  assert.equal(first.damage300, first.total)
  assert.equal(analyze({ config: early }).report.combat!.zeroClears, 2)
})
test('不带星神时，二阶段实际第一次回满；战斗超时也可由剩余血条还原总伤', () => {
  const team = preselected().find((d) => d.key === 'luna')!.options[0].team
  const cfg = { ...base, encounter: { ...base.encounter!, techniques: [] }, team, samples: 1 }
  const r = analyze({ config: cfg }).report
  const b = r.combat!.kingBalance!
  assert.ok(!team.some((m) => m.id === '1511'))
  assert.equal(b.debtLoss, 0)
  assert.ok(b.remaining > 0)
  assert.equal(r.combat!.zeroClears, 0)
  balance(b, r.mean, 580401908)
  const normal = stageSetup(
    {
      ...base,
      encounter: { ...base.encounter!, techniques: [] },
      samples: 1,
      team: base.team.map((u, i) => (i === 2 ? team[1] : u)),
    },
    'king-48-normal',
    'chortle',
  )
  const trial = analyze({ config: normal }).report
  const q = trial.combat!.kingBalance!
  assert.equal(q.debtLoss, 0)
  assert.equal(q.firstHeal, 25851235)
  balance(q, trial.mean, kingHealth(kingStage('king-48-normal')!).initial)
})
test('普通、绝境和评分靶不会混用血量结算', () => {
  const s = stageSetup(base, 'rating-king')
  s.samples = 1
  const r = analyze({ config: s })
  assert.equal(r.report.combat!.kingBalance, undefined)
  assert.equal(r.report.combat!.zeroClears, undefined)
  assert.equal(r.report.first.combat!.kingBalance, undefined)
})
