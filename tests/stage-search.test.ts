import assert from 'node:assert/strict'
import test from 'node:test'
import {
  allStages,
  getStage,
  neutralSources,
  neutralStages,
  ratingStages,
  sprintStages,
  stageList,
  battleLimit,
} from '../src/engine/stages'
import { stageSetup } from '../src/engine/stageSetup'
import { preselected, currentOptions, effectOptions, asConfig, demoBase } from '../src/engine/choices'
import { search } from '../src/engine/search'
import { analyze } from '../src/engine/analysis'
import { newLineup, newMember } from '../src/engine/relics'
import { resolve, configSchema } from '../src/engine/model'
import { sampleBlock, unpack } from '../src/engine/samples'
import { run, optimize } from '../src/engine/rotation'
const decisions = preselected()
const base = demoBase()
test('注册关卡、时间轴和实际阵容相符，导入拒绝偷换生命或截止点', () => {
  assert.equal(new Set(allStages.map((x) => x.id)).size, allStages.length)
  assert.deepEqual(
    ['pf', 'as', 'king'].map((m) => stageList.filter((s) => s.mode === m).length),
    [7, 26, 60],
  )
  for (const stage of allStages) {
    const c = stageSetup(newLineup(), stage.id)
    assert.ok(configSchema.safeParse(JSON.parse(JSON.stringify(c))).success, stage.id)
    assert.equal(battleLimit(c), stage.limit)
    if (stage.mode === 'moc' && !stage.neutral) continue
    const x = structuredClone(c)
    x.encounter!.waves![0][0].hp++
    assert.equal(configSchema.safeParse(x).success, false)
    assert.equal(configSchema.safeParse({ ...c, cycles: c.cycles + 1 }).success, false)
    assert.equal(
      configSchema.safeParse({ ...c, encounter: { ...c.encounter!, challengeChoice: 'unknown' } })
        .success,
      false,
    )
  }
})
test('通用基准用本模式平均面板，卡芙卡正常出招，无赛期增益或污染，保留连续计时', () => {
  assert.equal(neutralStages.length, 4)
  assert.equal(neutralSources('king').length, 12)
  for (const s of neutralStages) {
    assert.ok(s.waves.length >= 2)
    for (const v of [...s.waves.flat(), ...(s.reserves?.flat() ?? [])]) {
      assert.ok(['2004010', '8011010'].includes(v.enemyId!))
      assert.equal(v.weaknesses.length, 7)
      assert.ok(!v.pollution && v.toughness > 0 && v.spd > 0 && v.hp > 0 && v.rawDamage > 0)
    }
    if (s.mode === 'king' || s.mode === 'as') {
      const pool = neutralSources(s.mode)
      const expected =
        pool.reduce((n, s) => n + s.waves[0][0].phaseHP!.reduce((sum, h) => sum + h, 0), 0) /
        pool.length
      assert.ok(Math.abs(s.waves.flat().reduce((a, x) => x.hp + a, 0) - expected) <= 2)
    }
  }
})
test('常规榜输出与速通的四类靶子逐波、逐名敌人和后备完全一致', () => {
  for (const base of neutralStages) {
    const rating = ratingStages.find((s) => s.mode === base.mode)!
    const sprint = sprintStages.find((s) => s.mode === base.mode)!
    for (const target of [rating, sprint]) {
      assert.equal(target.limit, 300)
      assert.equal(target.level, base.level)
      assert.deepEqual(target.waves, base.waves)
      assert.deepEqual(target.reserves, base.reserves)
    }
    assert.ok(rating.ratingTarget && !sprint.ratingTarget && sprint.sprintTarget)
  }
})

test('预设取舍只改变声明的队员，无同队重复光锥，换遗器时光锥不变', () => {
  assert.equal(decisions.length, 25)
  for (const d of decisions) {
    assert.ok(d.options.length > 1)
    assert.match(d.source, /^https:\/\//)
    const first = d.options[0]
    for (const o of d.options) {
      const cfg = asConfig(base, o)
      assert.equal(new Set(cfg.team.map((m) => m.cone)).size, 4, d.key)
      for (const [j, m] of o.team.entries()) {
        if (j !== d.slot) assert.deepEqual(m, first.team[j])
        else if (d.axis === '同光锥换遗器') assert.equal(m.cone, first.team[j].cone)
      }
    }
  }
})
test('初筛只取后续独立的十二场作结论，完整重跑、两侧统计与交换基准一致', () => {
  const decision = decisions[0],
    payload = {
      decision,
      input: base,
      scenes: [{ stage: 'current' }],
      goal: 'damage300' as const,
      prune: true,
    }
  const first = search(payload).results[0]
  const baseline = first.rows.find((x) => x.index === 0)!
  const other = first.rows.find((x) => x.index !== 0)!
  assert.equal(first.simulations, decision.options.length * 3 + first.rows.length * 12)
  assert.equal(baseline.n, 12)
  assert.equal(first.rows.length + first.screened.length, decision.options.length)
  const result = analyze({ config: other.config, baseline: baseline.config })
  assert.equal(result.report.damage300.mean, other.damage300)
  assert.equal(result.delta300!.mean, other.diff!.mean)
  assert.equal(result.reference!.mean, baseline.total)
  assert.deepEqual(first, search(payload).results[0])
})
test('自有配置限制与关卡增益只换对应一项，固定单靶不返回虚假生存排名', () => {
  const c = newLineup()
  const team = c.team
  c.strategy = 'auto'
  assert.throws(() => currentOptions(c, 0, 'relic'))
  const pinned = structuredClone(c)
  pinned.team[0].conePinned = true
  assert.throws(() => currentOptions(pinned, 0, 'cone'))
  assert.equal(c.team[0].eidolon, 6)
  assert.throws(() => currentOptions(c, 0, 'spend'))
  c.team[0].eidolon = 0
  const pair = currentOptions(c, 0, 'spend')
  assert.equal(pair.options[1].team[0].eidolon, 1)
  assert.equal(pair.options[2].team[0].rank, 1)
  assert.equal(currentOptions(c, 1, 'position').options.length, 3)
  const payload = {
    decision: pair,
    input: { ...c, encounter: undefined },
    scenes: [{ stage: 'current' }],
    prune: true,
  }
  assert.throws(() => search({ ...payload, goal: 'survival' }))
  const options = effectOptions(c, 'king-48-normal', 'chortle')
  assert.equal(options.options[0].choice, 'chortle')
  assert.deepEqual(
    options.options.map((x) => x.team),
    [team, team, team],
  )
  assert.ok(effectOptions(c, 'as-3022-4-3').options.length >= 3)
})
test('虚构的后备位置、持续伤害、积分和分块在回放和无回放时一致', () => {
  const d = decisions.find((x) => x.key === 'kafka')!
  const c = stageSetup(asConfig(base, d.options[0]), 'pf-2002-4-lower', 'rumor')
  c.samples = 2
  const u = c.team.map(resolve),
    policy = optimize(c, u)
  const first = run(c, u, policy, 0, true),
    quiet = run(c, u, policy, 0)
  assert.ok(first.events.some((e) => e.action === '增援入场'))
  assert.deepEqual({ ...first, events: [], timeline: [] }, quiet)
  const rows = sampleBlock(c, policy, 0, 2)
  assert.equal(unpack(c, rows, 0).combat!.stageScore, first.combat!.stageScore)
  const report = analyze({ config: c })
  assert.ok(report.report.stageScore!.mean > 0)
  assert.deepEqual(report, analyze({ config: c }, [{ policy, rows }]))
})
