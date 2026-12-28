import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { Evidence } from '../src/engine/evidence'
import { querySchema, version, resolve } from '../src/engine/model'
import { analyze } from '../src/engine/analysis'
import { getStage, matchesStage } from '../src/engine/stages'
const e: Evidence = JSON.parse(
  readFileSync(new URL('../public/evidence.json', import.meta.url), 'utf8'),
)
test('配装对照只改声明的比较位或双人配速，固定敌人、策略、窗口和样本', () => {
  assert.equal(e.version, version)
  assert.equal(e.rows.length, 167)
  assert.equal(e.rows.filter((x) => x.group === '奇缘星魂').length, 21)
  assert.equal(e.rows.filter((x) => x.axis === '关卡增益').length, 21)
  assert.equal(e.rows.filter((x) => !x.decision && x.axis !== '关卡增益').length, 70)
  assert.equal(new Set(e.rows.map((x) => x.key)).size, e.rows.length)
  for (const r of e.rows) {
    const stage = getStage(r.stageId)
    if (stage?.neutral) {
      // 页面直接展示快照，不能依赖导入时的旧档迁移掩盖未更新的某一侧。
      assert.equal(r.stage, stage.name)
      for (const c of [r.config, r.baseline]) {
        assert.equal(c.encounter?.challenge, stage.id, r.key)
        assert.ok(matchesStage(stage, c.enemyLevel, c.cycles, c.encounter?.waves), r.key)
      }
    }
    const { config, baseline } = querySchema.parse({ config: r.config, baseline: r.baseline })
    const field = r.axis === '关卡增益'
    if (field) {
      assert.deepEqual(config.team, baseline!.team)
      assert.notEqual(config.encounter!.challengeChoice, baseline!.encounter!.challengeChoice)
      assert.deepEqual(
        {
          ...config,
          encounter: { ...config.encounter!, challengeChoice: baseline!.encounter!.challengeChoice },
        },
        baseline,
      )
    } else assert.deepEqual({ ...config, team: [] }, { ...baseline, team: [] }, r.key)
    assert.equal(config.samples, 16)
    assert.equal(config.seed, 2026)
    assert.equal(config.strategy, 'auto')
    assert.equal(config.team[r.axis === '更换一名队友' ? 0 : r.subject].id, r.id)
    if (r.axis === '奇缘开关') {
      assert.ok(config.team[r.subject].exRank)
      assert.ok(!baseline!.team[r.subject].exRank)
      assert.deepEqual(
        { ...config.team[r.subject], exRank: false },
        { ...baseline!.team[r.subject], exRank: false },
      )
    }
    if (!field) assert.notDeepEqual(config.team[r.subject], baseline!.team[r.subject], r.key)
    for (const [i, m] of config.team.entries()) {
      if (r.axis === '更换一名队友' && i === r.subject)
        assert.notEqual(m.id, baseline!.team[i].id, r.key)
      else assert.equal(m.id, baseline!.team[i].id, r.key)
      if (
        i !== r.subject &&
        !(m.id === '1313' && ['saber', 'saber-shoes'].includes(r.key.replace(/-300$/, '')))
      )
        assert.deepEqual(m, baseline!.team[i], r.key)
    }
    assert.equal(r.a.spd, resolve(config.team[r.subject]).spd)
    assert.equal(r.b.spd, resolve(baseline!.team[r.subject]).spd)
    assert.ok(
      r.a.damage > 0 &&
        r.b.damage > 0 &&
        r.margin >= 0 &&
        Math.abs(r.delta - 100 * (r.a.damage / r.b.damage - 1)) < 1e-6,
    )
    assert.ok(r.a.damage300 <= r.a.damage + 1e-5 && r.b.damage300 <= r.b.damage + 1e-5)
    assert.ok(
      r.margin300 >= 0 && Math.abs(r.delta300 - 100 * (r.a.damage300 / r.b.damage300 - 1)) < 1e-6,
    )
    assert.match(r.source, /^https:\/\//)
    if (r.key.startsWith('cone-'))
      assert.deepEqual(
        { ...config.team[r.subject], cone: baseline!.team[r.subject].cone },
        baseline!.team[r.subject],
      )
  }
})
test('标准对照报告可复现黑天鹅配速证据的双方均值', () => {
  const r = e.rows.find((x) => x.key === 'swan-300')!
  const result = analyze({ config: r.config, baseline: r.baseline })
  assert.equal(result.report.mean, r.a.damage)
  assert.equal(result.reference!.mean, r.b.damage)
  assert.equal(result.environmentDiff, false)
  assert.equal(result.report.damage300.mean, r.a.damage300)
  assert.equal(result.reference!.damage300.mean, r.b.damage300)
})
