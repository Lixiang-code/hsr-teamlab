import assert from 'node:assert/strict'
import test from 'node:test'
import { SimulationPool } from '../src/api/runner'
import { analyze, analyzeSummary } from '../src/engine/analysis'
import { damageTagKeys, emptyDamageTags, type DamageTags } from '../src/engine/damageTags'
import { inDamageWindow } from '../src/engine/math'
import {
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
  type EnemySpec,
} from '../src/engine/model'
import { optimize, run, type Event } from '../src/engine/rotation'
import { sampleBlock, unpack, width } from '../src/engine/samples'
import { TurnLog } from '../src/engine/turns'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, a + ' / ' + b)
const target = (hp = 1e8): EnemySpec => ({
  hp,
  spd: 1,
  rawDamage: 0,
  weaknesses: [],
  toughness: 1000,
})
function party(ids: string[], cycles = 1): Config {
  const team = [...ids, ...['1105', '1211', '1104'].filter((id) => !ids.includes(id))].slice(0, 4)
  return {
    ...defaultConfig(),
    strategy: 'auto',
    enemySpd: 1,
    enemyLevel: 80,
    samples: 1,
    seed: 11,
    sp: 5,
    cycles,
    team: team.map((id, i) => ({
      ...template(id, i ? 1 : 100),
      start: 0,
      cone: '',
      crit: 40,
      cd: 100,
      err: 100,
      atk: 2000,
      hp: 6500,
      bonus: 0,
    })),
    encounter: { ...defaultEncounter(), hp: 1e8, rawDamage: 0, toughness: 1000, weaknesses: [] },
  }
}
const sum = (events: Event[], when: (e: Event) => boolean) =>
  events.reduce((v, e) => v + (when(e) ? e.damage : 0), 0)
const windows = ['damageTags', 'damageTags300'] as const
function bounds(tags: DamageTags, total: number) {
  // 同一段可以命中多个标签。每项独立受实际结算伤害限制。
  for (const k of damageTagKeys) {
    assert.ok(Number.isFinite(tags[k]) && tags[k] >= 0, k)
    assert.ok(tags[k] <= total + 1e-5, k + ' ' + tags[k] + ' / ' + total)
  }
  assert.ok(tags.superBreak <= tags.break + 1e-5)
  assert.ok(tags.memoSkill <= tags.memo + 1e-5)
  assert.ok(tags.elationSkill <= tags.elation + 1e-5)
  assert.ok(tags.basicElation + tags.elationSkill <= tags.elation + 1e-5)
  assert.ok(tags.basicElation + tags.basicOrSkill <= total + 1e-5)
}
function single(cfg: Config) {
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  const r = run(cfg, team, policy, 0, true)
  const f = r.combat!
  const rows = sampleBlock(cfg, policy, 0, 1, { speed: true })
  const packed = unpack(cfg, rows, 0).combat!
  const summary = analyzeSummary({ config: cfg }, [{ policy, rows: rows.subarray(0, width(cfg)) }])
  assert.equal(rows.length, width(cfg) + 4)
  assert.deepEqual(
    Array.from(rows.slice(-4)),
    r.units.map((u) => u.firstOrder),
  )
  for (const k of windows) {
    assert.deepEqual(packed[k], f[k])
    assert.deepEqual(summary.report.combat![k], f[k])
  }
  bounds(f.damageTags, r.total)
  bounds(f.damageTags300, r.damage300)
  for (const k of damageTagKeys) assert.ok(f.damageTags300[k] <= f.damageTags[k] + 1e-5, k)
  if (inDamageWindow(f.endAV)) assert.deepEqual(f.damageTags300, f.damageTags)
  near(
    sum(r.events, () => true),
    r.total,
  )
  near(
    sum(r.events, (e) => inDamageWindow(e.av)),
    r.damage300,
  )
  return r
}

test('两波连续计时、混沌换波与分组开战都按全局 AV 截断标签，含首波溢出与恰好 300', () => {
  for (const separate of [false, true]) {
    for (const waveRule of ['memory', 'continuous'] as const) {
      const cfg = party(['1003'], 4)
      cfg.encounter = {
        ...defaultEncounter(),
        waves: [[target(1)], [target()]],
        waveRule,
        ...(separate
          ? {
              moc: {
                season: '110' as const,
                floor: 1,
                side: 'upper' as const,
                effect: 'weakMarks' as const,
                enabled: false,
                separate,
              },
            }
          : {}),
      }
      const r = single(cfg)
      const f = r.combat!
      assert.equal(f.waves![0].damage, 1)
      assert.equal(f.waves![1].start, 100)
      assert.ok(r.events.some((e) => Math.abs(e.av - 300) < 1e-8 && e.damage > 0))
      const skill = (e: Event) => e.action === '战技'
      near(f.damageTags.skill, sum(r.events, skill))
      near(
        f.damageTags300.skill,
        sum(r.events, (e) => skill(e) && inDamageWindow(e.av)),
      )
      assert.ok(f.damageTags300.skill > 1 && f.damageTags300.skill < f.damageTags.skill)
      if (separate && waveRule === 'memory') {
        // 第一组的首次行动已超过 300 AV。第二组的局部时钟回到 0 也不能重新计入。
        cfg.team[0].spd = 32
        cfg.cycles = 6
        const late = single(cfg).combat!
        assert.ok(late.waves![1].start > 300 && late.waves![1].damage > 0)
        assert.ok(late.damageTags.skill > 1)
        assert.deepEqual(late.damageTags300, emptyDamageTags())
      }
    }
  }
})

function dragon() {
  const cfg = party(['1213'], 2)
  Object.assign(cfg.team[0], { start: 100, exRank: true })
  cfg.encounter!.enemies = Array.from({ length: 3 }, () => target())
  return cfg
}
test('奇缘饮月群体追击同时计入普攻，多个敌人的实际扣血只统计一次', () => {
  const r = single(dragon())
  const f = r.combat!
  const extra = sum(r.events, (e) => e.exRank === 'dragon')
  const ult = sum(r.events, (e) => e.action === '终结技')
  assert.ok(extra > 0 && ult > 0)
  near(f.damageTags.follow, extra)
  near(f.damageTags.basic, r.total - ult)
  near(f.damageTags.ult, ult)
  assert.equal(f.enemies!.length, 3)
  near(
    f.enemies!.reduce((v, x) => v + x.damage, 0),
    r.total,
  )
  assert.deepEqual(analyze({ config: dragon() }).report.combat!.damageTags, f.damageTags)
})

test('奇缘黄泉追击也算终结技伤害，师父协同单列追击，不计普攻', () => {
  const q = party(['1308', '1002', '1103', '1104'], 2)
  q.team[0].exRank = true
  q.team[1].spd = 188
  q.team[2].spd = 180
  const crimson = single(q)
  const hits = sum(crimson.events, (e) => e.exRank === 'crimson')
  // 希露瓦每次终结技的触电附伤也在同一行。按原始伤害段核对，两种标签不应混算。
  const ult = crimson.events
    .filter((e) => e.decision?.kind === 'ult')
    .reduce((n, e) => n + (e.segments ?? []).reduce((v, x) => v + x.damage, 0), 0)
  const additions = crimson.events.flatMap((e) => e.additions ?? []).reduce((n, x) => n + x.damage, 0)
  assert.ok(additions > 0)
  near(crimson.combat!.damageTags.additional, additions)
  assert.ok(hits > 0)
  near(crimson.combat!.damageTags.follow, hits)
  near(crimson.combat!.damageTags.ult, hits + ult)

  const march = party(['1224', '1002'])
  march.team[0].eidolon = 2
  march.team[1].spd = 90
  const r = single(march)
  assert.ok(r.events.some((e) => e.reason.includes('师父协同') && e.damage > 0))
  assert.ok(r.combat!.damageTags.follow > 0)
  assert.equal(r.combat!.damageTags.basic, 0)
})

test('只让开场死龙和爻光触发的阿哈时刻行动，忆灵与纯欢愉技不丢标签', () => {
  const castorice = party(['1407'])
  castorice.team[0].spd = 1
  castorice.encounter!.techniques = ['1407']
  const r = single(castorice)
  const damage = sum(r.events, (e) => e.name === '死龙')
  const flames = sum(r.events, (e) => e.action.includes('焰息'))
  assert.ok(flames > 0 && flames < damage)
  near(r.combat!.damageTags.memo, damage)
  near(r.combat!.damageTags.memoSkill, flames)
  const aha = party(['1501', '1502'])
  aha.team[0].spd = 1
  aha.team[1].start = 100
  aha.encounter!.techniques = ['1502']
  const joy = single(aha)
  const spark = sum(joy.events, (e) => e.action === '火花 · 欢愉技')
  assert.ok(spark > 0 && joy.combat!.damageTags.elationSkill >= spark - 1e-5)
  assert.equal(joy.combat!.damageTags.basic, 0)
})

test('流萤打穿虚韧性后产生的超击破仍包含在击破标签内，与分段实际结算一致', () => {
  const cfg = party(['1310', '1225'])
  Object.assign(cfg.team[0], { start: 100, break: 210 })
  cfg.encounter!.weaknesses = ['火']
  cfg.encounter!.toughness = 10
  const r = single(cfg)
  const dealt = r.events.flatMap((e) => e.segments ?? []).reduce((n, s) => n + (s.superDamage ?? 0), 0)
  const tags = r.combat!.damageTags
  assert.ok(dealt > 0 && tags.break > tags.superBreak)
  near(tags.superBreak, dealt)
})

test('分块乱序汇总、双工作线程和单场逐项均值一致，纯统计不创建回放', async (t) => {
  const config = { ...dragon(), samples: 17 }
  const baseline = { ...party(['1003'], 4), samples: config.samples }
  const query = { config, baseline }
  const spy = t.mock.method(TurnLog.prototype, 'open')
  const expected = analyzeSummary(query)
  assert.ok(expected.report.combat!.damageTags.follow > 0)
  assert.equal(expected.reference!.combat!.damageTags.follow, 0)
  const reference = expected.reference!.combat!
  assert.ok(reference.damageTags.skill > reference.damageTags300.skill)
  const prepared = [config, baseline].map((cfg, side) => {
    const team = cfg.team.map(resolve)
    const policy = optimize(cfg, team)
    const stride = width(cfg)
    const rows = new Float64Array(cfg.samples * stride)
    const report = side ? expected.reference! : expected.report
    rows.set(sampleBlock(cfg, policy, 5, cfg.samples - 5), 5 * stride)
    rows.set(sampleBlock(cfg, policy, 0, 5))
    const all = emptyDamageTags()
    const front = emptyDamageTags()
    for (let sample = 0; sample < cfg.samples; sample++) {
      const r = run(cfg, team, policy, sample, false)
      const f = r.combat!
      const decoded = unpack(cfg, rows, sample).combat!
      assert.equal(r.events.length + r.timeline.length, 0)
      assert.deepEqual(decoded.damageTags, f.damageTags)
      assert.deepEqual(decoded.damageTags300, f.damageTags300)
      assert.deepEqual(
        decoded.enemies?.map((e) => e.damage),
        f.enemies?.map((e) => e.damage),
      )
      for (const k of damageTagKeys) {
        all[k] += f.damageTags[k]
        front[k] += f.damageTags300[k]
      }
    }
    for (const k of damageTagKeys) {
      assert.equal(report.combat!.damageTags[k], all[k] / cfg.samples, k)
      assert.equal(report.combat!.damageTags300[k], front[k] / cfg.samples, k)
    }
    bounds(report.combat!.damageTags, report.mean)
    bounds(report.combat!.damageTags300, report.damage300.mean)
    return { policy, rows }
  })
  assert.deepEqual(analyzeSummary(query, prepared), expected)
  assert.equal(spy.mock.callCount(), 0)
  assert.ok(!('first' in expected.report))
  assert.ok(expected.report.typical.every((v) => !('trace' in v)))
  const pool = new SimulationPool(new URL('../src/api/worker-dev.mjs', import.meta.url), 2)
  try {
    assert.deepEqual(await pool.summary(query), expected)
  } finally {
    await pool.close()
  }
  const full = analyze(query, prepared)
  assert.ok(spy.mock.callCount() > 0)
  assert.deepEqual(full.report.combat, expected.report.combat)
  assert.deepEqual(full.reference!.combat, expected.reference!.combat)
})

test('无战场的固定靶不扩展行宽，不伪造战场标签', () => {
  const cfg = { ...party(['1002']), encounter: undefined }
  const team = cfg.team.map(resolve)
  const policy = optimize(cfg, team)
  const rows = sampleBlock(cfg, policy, 0, 1)
  assert.equal(rows.length, 2 + 4 * 3)
  assert.equal(unpack(cfg, rows, 0).combat, null)
  assert.equal(analyzeSummary({ config: cfg }, [{ policy, rows }]).report.combat, null)
})
