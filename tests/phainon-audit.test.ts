import assert from 'node:assert/strict'
import test from 'node:test'
import {
  character,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
} from '../src/engine/model'
import { lineups } from '../src/engine/lineups'
import { run, optimize } from '../src/engine/rotation'
import { buildParty } from '../src/engine/teamBench'

function duel(rank: number, foes = 1): Config {
  const c = defaultConfig()
  c.team = ['1408', '1105', '1110', '1211'].map((id, i) => ({
    ...template(id, i ? 104 : 154),
    cone: '',
    eidolon: i ? 0 : rank,
    start: 0,
    crit: 0,
    cd: 0,
    bonus: 0,
    atk: 2200,
  }))
  c.cycles = 8
  c.strategy = 'auto'
  c.samples = 1
  c.sp = 5
  c.enemySpd = 1
  c.encounter = {
    ...defaultEncounter(),
    hp: 1e7,
    rawDamage: 0,
    toughness: 800,
    weaknesses: [],
    techniques: [],
  }
  if (foes > 1)
    c.encounter.enemies = Array.from({ length: foes }, () => ({
      hp: 1e7,
      toughness: 800,
      spd: 1,
      rawDamage: 0,
      weaknesses: [],
      rank: 'elite',
    }))
  return c
}
function replay(input: Config) {
  const c = configSchema.parse(input)
  const t = c.team.map(resolve)
  const p = optimize(c, t)
  const report = run(c, t, p, 0, true)
  assert.deepEqual({ ...report, events: [], timeline: [] }, run(c, t, p, 0, false))
  return report
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' / ' + b)
const flame = '卡厄斯兰那'
const finisher = '卡厄斯兰那 · 最后一击'
const pillar = '支柱 · 死星天裁'

test('白厄八个倒计时只走一条行动距离，首动与终结技同刻，满程最后一击不衰减', () => {
  for (const e of [0, 1, 2, 6]) {
    const r = replay(duel(e))
    const start = r.events.find((v) => v.slot === 0 && v.action === '终结技')!
    const end = r.events.find((v) => v.action === finisher)!
    const body = r.timeline.filter((v) => v.owner === flame && v.av <= end.av)
    const regular = body.filter((t) => !t.stages.some((s) => s.label === '白厄 · 二魂'))
    const distance = 10000 / (character('1408').spd * (e ? 0.66 : 0.6))
    assert.equal(regular.length, 8)
    regular.forEach((t, i) => near(t.av - start.av, (distance * i) / 7))
    near(end.av - start.av, distance)
    near(end.segments![0].mult, e >= 3 ? 1056 : 960)
    const pillars = r.events.filter((v) => v.action === pillar && v.av < end.av)
    assert.ok(pillars.length > 0)
    assert.equal(body.length - 8, e >= 2 ? pillars.length : 0)
    if (e >= 2) {
      const additional = body.filter((t) => t.stages.some((s) => s.label === '白厄 · 二魂'))
      additional.forEach((t, i) => near(t.av, pillars[i].av))
    }
  }
})

test('白厄支柱先弹射十六次，再把固定总倍率分给存活目标', () => {
  for (const count of [1, 2, 3]) {
    const r = replay(duel(6, count))
    const first = r.events.find((v) => v.action === pillar)!
    const hits = first.segments!
    assert.equal(hits.length, 16 + count)
    for (const hit of hits.slice(0, 16)) near(hit.mult, 49.5)
    for (const hit of hits.slice(16)) near(hit.mult, 495 / count)
    near(
      hits.reduce((s, hit) => s + hit.mult, 0),
      1287,
    )
  }
})

test('一魂刻律德菈的战技点名并回能，给白厄两点火种，零魂只给一点', () => {
  for (const rank of [0, 1]) {
    const c = duel(0)
    c.team[1] = { ...template('1412', 180), start: 0, eidolon: rank }
    const r = replay(c)
    const first = r.events.find((e) => e.slot === 1 && e.action === '战技')!
    assert.equal(first.target, '白厄')
    assert.equal(first.energyTeam[0], 2 + rank)
  }
})

test('顶配军功赠诗的支柱复制跨波重新均分，奇袭只消耗一次毁伤，诗篇刷新倒计时', () => {
  const l = lineups.find((v) => v.id === 'phainon-poem')!
  const c = buildParty(l, 'rating-moc', '极高')
  const r = replay(c)
  const first = r.events.filter((v) => v.action === pillar)
  assert.ok(first.length >= 3)
  near(first[0].av, first[1].av)
  assert.equal(first[0].frame!.wave, 1)
  assert.equal(first[1].frame!.wave, 2)
  const enemies = c.encounter!.waves![1].length
  const finalHits = first[1].segments!.slice(-enemies)
  assert.equal(finalHits.length, enemies)
  for (const hit of finalHits) near(hit.mult, 495 / enemies)
  const point = r.timeline.filter((v) => v.av === first[0].av).flatMap((v) => v.stages)
  assert.equal(point.filter((s) => s.label === '毁伤结算').length, 1)
  assert.equal(point.filter((s) => s.label === '白厄 · 二魂').length, 1)
  assert.ok(r.timeline.some((v) => v.stages.some((s) => s.label === '永续的燃烧')))
  const last = r.events.find((e) => e.action === finisher)!
  near(last.segments![0].mult, 1056)
  const next = first.find((e) => e.av >= last.av)!
  near(last.av, next.av)
  assert.ok(r.events.indexOf(last) < r.events.indexOf(next))
  assert.deepEqual(next.frame!.away, [1, 2, 3])
})

test('支柱弹射中途击杀一人，尾段重新均分，一魂重算剩余行动距离', () => {
  const c = duel(6, 2)
  const first = replay(c).events.find((e) => e.action === pillar)!
  // 保持主目标不变，令另一个目标在第一发打到它的弹射时倒下。
  const hpBefore = first.targets!.find((t) => t.index === 1)!.before
  const other = c.encounter!.enemies![1]
  other.hp = Math.ceil(other.hp - hpBefore) + 1
  const r = replay(c)
  const hit = r.events.find((e) => e.action === pillar)!
  assert.equal(hit.hits, 17)
  near(hit.segments!.at(-1)!.mult, 495)
  const next = r.timeline.find((v) => v.owner === flame && v.av > hit.av)!
  near(next.av - hit.av, 10000 / (7 * character('1408').spd * 0.675))
})

test('白厄六魂支柱按整招结算一次 36% 真伤，五魂不触发', () => {
  for (const rank of [5, 6]) {
    const r = replay(duel(rank))
    const first = r.events.find((e) => e.action === pillar)!
    const extra = r.events.filter((e) => e.av === first.av && e.reason === '白厄 · 真实伤害')
    assert.equal(extra.length, rank === 6 ? 1 : 0)
    if (rank === 6) near(extra[0].damage, first.damage * 0.36)
  }
})
