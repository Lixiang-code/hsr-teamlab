import { test } from 'node:test'
import assert from 'node:assert/strict'
import { configSchema, resolve, defaultConfig, defaultEncounter } from '../src/engine/model'
import { scenarios } from '../src/engine/presets'
import { run } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { EncounterState } from '../src/engine/encounter'
import { creditTags, emptyDamageTags, hitTags, tag } from '../src/engine/damageTags'

function play(key: string) {
  const cfg = configSchema.parse(scenarios.find((s) => s.key === key)!.config)
  const team = cfg.team.map(resolve)
  return run(cfg, team, candidates(team, false)[0], 0, true)
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, a + ' / ' + b)

test('同一笔扣血允许多个标签，任一组合只计一次，不计过量和重复标签', () => {
  const c = { ...defaultConfig(), encounter: { ...defaultEncounter(), hp: 6200 } }
  const f = new EncounterState(c, c.team.map(resolve), 0)
  f.deal('direct', 1200, 10, false, tag.basic | tag.ult)
  f.deal('follow', 1450, 50, false, tag.ult | tag.follow)
  f.deal('direct', 123456, 90, false, tag.skill | tag.ult)
  const d = f.result().damageTags
  assert.equal(d.basic, 1200)
  assert.equal(d.ult, 6200)
  assert.equal(d.skill, 3550)
  assert.equal(d.follow, 1450)
  assert.equal(d.basicOrSkill, 4750)
  assert.equal(d.skillOrUlt, 6200)
  assert.equal(d.ultOrFollow, 6200)
  assert.equal(f.dealt, 6200)
})
test('按真实类型区分助战、召唤物、忆灵连携和纯欢愉，忽略借用的队列指令', () => {
  const flags = (
    action: Parameters<typeof hitTags>[0],
    move: Parameters<typeof hitTags>[1],
    follow = false,
  ) => hitTags(action, move, follow, false, false, false)
  assert.equal(flags('skill', { assist: true }), tag.assist | tag.skill)
  assert.equal(flags('follow', { tag: '鲨牙布' }, true), tag.follow | tag.summon)
  assert.equal(flags('follow', { tag: '万淬心' }, true), tag.follow | tag.skill)
  assert.equal(flags('skill', { memo: {}, kind: 'joint', basic: true }), tag.memo | tag.basic)
  assert.equal(flags('skill', { memo: {}, kind: 'joint', basic: false }), tag.memo | tag.skill)
  assert.equal(flags('skill', { memo: {}, kind: 'talent' }), tag.memo)
  assert.equal(flags('basic', { joy: 0 }), tag.elation)
  assert.equal(flags('skill', { joy: 20, show: true }), tag.elation | tag.elationSkill)
  const amounts = emptyDamageTags()
  creditTags(amounts, flags('skill', { joy: 0, show: true }), 100)
  assert.equal(amounts.skillOrUlt, 0)
})

test('姬子·启行主动及额外助战全段均计助战技和战技，独立附伤与击破不计入', () => {
  const r = play('decimation')
  const assist = r.events.filter((e) => e.action.startsWith('拓星者 · 助战'))
  assert.ok(assist.some((e) => e.action.includes('歼破')))
  const sum = (events: typeof r.events) =>
    events.flatMap((e) => e.segments ?? []).reduce((n, s) => n + s.damage, 0)
  const direct = sum(assist)
  assert.ok(direct > 0)
  const tags = r.combat!.damageTags
  near(tags.assist, direct)
  near(tags.skill, direct + sum(r.events.filter((e) => e.action === '战技')))
  near(tags.skillOrUlt, tags.skill + tags.ult)
})

test('赛飞儿清账插段与后续均摊真伤合计，独立附伤不当作真伤，也不重复记为终结技', () => {
  const r = play('cipher')
  const direct = r.events.filter((e) => e.decision?.kind === 'ult').flatMap((e) => e.segments ?? [])
  const cash = direct.filter((s) => s.modifiers?.includes('真实伤害'))
  const installments = r.events.filter((e) => e.action === '附加伤害' && e.reason.includes('清账'))
  assert.ok(cash.length >= 5 && installments.length >= 3)
  const paid = cash.reduce((n, s) => n + s.damage, 0)
  const tags = r.combat!.damageTags
  near(tags.trueDamage, paid + installments.reduce((n, e) => n + e.damage, 0))
  near(tags.ult, direct.reduce((n, s) => n + s.damage, 0) - paid)
  assert.ok(tags.additional > 0)
})

test('开场互动与衣匠连携均可归属，来源合计不能重复包含重叠标签', () => {
  const spark = play('spark4').combat!
  assert.ok(spark.damageTags.technique > 0)
  assert.ok(spark.damageTags.elation > spark.damageTags.elationSkill)
  const r = play('garment')
  const joint = r.events
    .filter((e) => e.action === '衣匠 · 连携')
    .flatMap((e) => e.segments ?? [])
    .reduce((v, s) => v + s.damage, 0)
  const d = r.combat!.damageTags
  assert.ok(joint > 0 && d.basic >= joint && d.memo >= joint)
  assert.ok(d.memo > d.memoSkill)
  const c = r.combat!
  near(c.direct + c.dot + c.breakDamage + c.follow + c.chain + c.turbulence, r.total)
})
