import { test } from 'node:test'
import assert from 'node:assert/strict'
import { configSchema, resolve, defaultConfig, defaultEncounter, template } from '../src/engine/model'
import { scenarios } from '../src/engine/presets'
import { run, optimize } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import { EncounterState } from '../src/engine/encounter'
import { lineupById } from '../src/engine/lineups'
import { prepareParty } from '../src/engine/teamBench'
import { sampleBlock, unpack } from '../src/engine/samples'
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
  assert.equal(flags('basic', { joy: 12, convertedBasic: true }), tag.elation | tag.basicElation)
  assert.equal(flags('skill', { joy: 20, show: true }), tag.elation | tag.elationSkill)
  const amounts = emptyDamageTags()
  creditTags(amounts, flags('skill', { joy: 0, show: true }), 100)
  assert.equal(amounts.skillOrUlt, 0)
})

// 末日 3023 星启第三队。以同号样本隔离普攻增伤，保留真实分段、敌人、击破和战场效果。
function silverStream(ahaSpeed?: number) {
  const line = lineupById.get('rush-wolf-stream')!
  const roles = { '#1506': '0', '!1506': '23057', '#1501': '2', '#1502': '0' }
  const cfg = prepareParty({ ...line, roles }, '中')('as-3023-4-3', '3111089')
  const team = cfg.team.map(resolve)
  if (ahaSpeed) team[2] = { ...team[2], spd: ahaSpeed }
  const policy = optimize(cfg, team)
  const play = (index: number, bonus = 0) => {
    const wolf = { ...team[0], basicBonus: team[0].basicBonus + bonus }
    return run(cfg, [wolf, ...team.slice(1)], policy, index, true)
  }
  return { cfg, policy, play }
}

test('银狼有好活时只把弹射和末击记作强普转欢愉，盲盒、附伤及真伤独立', () => {
  const { cfg, policy, play } = silverStream()
  const sample = 4
  const r = play(sample)
  const boosted = play(sample, 50)
  const attacks = r.events.filter((e) => e.action.includes('百段弹射'))
  assert.ok(attacks.some((e) => e.av >= 300))
  assert.deepEqual(
    boosted.events.filter((e) => e.action.includes('百段弹射')),
    attacks,
  )
  const packed = unpack(cfg, sampleBlock(cfg, policy, sample, 1), 0).combat!
  for (const key of ['damageTags', 'damageTags300'] as const) {
    const hits = attacks.filter((e) => key === 'damageTags' || e.av < 300).flatMap((e) => e.segments!)
    const sum = hits
      .filter((s) => s.step?.startsWith('隐藏分') || s.step?.includes('最后一击'))
      .reduce((v, s) => v + s.damage, 0)
    const tags = r.combat![key]
    assert.ok(sum > 0 && hits.some((s) => s.step?.startsWith('补给')))
    near(tags.basicElation, sum)
    assert.ok(tags.elation >= sum + tags.elationSkill)
    near(tags.basicOrSkill, tags.basic + tags.skill)
    assert.ok(tags.basicOrSkill < sum)
    assert.deepEqual(tags, packed[key])
  }
})

test('银狼失去好活时，普攻增伤只作用于弹射和末击，盲盒持续按欢愉结算', () => {
  // 固定阿哈速度使好活在一次完整弹射前用尽，直接核对状态而不依赖战斗时刻。
  const { play } = silverStream(140)
  const select = (bonus: number) =>
    play(16, bonus).events.find(
      (e) =>
        e.action.includes('百段弹射') &&
        e.frame?.elation?.actors.find((a) => a.slot === 0)?.award === 0,
    )!.segments!
  const before = select(0)
  const after = select(50)
  assert.equal(before.filter((s) => s.step?.startsWith('补给')).length, 9)
  assert.ok(before.some((s) => s.step?.includes('最后一击')))
  for (const [i, s] of before.entries()) {
    const box = s.step?.startsWith('补给')
    assert.ok(s.damage > 0)
    near(after[i].bonus, box ? 0 : 50)
    near(after[i].damage, s.damage * (box ? 1 : 1.5))
  }
})

test('艾莲咬痕只提高普攻类型的伤害，银狼转欢愉的弹射不受影响', () => {
  const first = (id: string) => {
    const cfg = configSchema.parse(scenarios.find((s) => s.key === 'silver999')!.config)
    cfg.team[2] = { ...template(id, 1), start: 0, cone: '' }
    cfg.enemySpd = 1
    cfg.encounter = { ...defaultEncounter(), hp: 1e8, toughness: 1000, weaknesses: [], rawDamage: 0 }
    const team = cfg.team.map(resolve)
    const r = run(cfg, team, optimize(cfg, team), 0, true)
    return (action: string) => r.events.find((e) => e.action.includes(action))!.segments![0].damage
  }
  const marked = first('1514')
  const plain = first('1105')
  near(marked('百段弹射'), plain('百段弹射'))
  assert.ok(marked('直播连线') > plain('直播连线'))
})

test('静态靶的大剑真伤按当次开盒实伤的 20% 结算', () => {
  const { cfg } = silverStream()
  const target = { ...cfg, encounter: undefined, cycles: 4 }
  const team = target.team.map(resolve)
  const r = run(target, team, optimize(target, team), 0, true)
  const first = r.events.find((e) => e.action.includes('百段弹射'))!
  const swords = r.events.filter((e) => e.av === first.av && e.reason.includes('大剑 · 真实伤害'))
  assert.ok(swords.length > 0)
  const boxes = [33, 67, 102].map((k) => first.segments![k].damage)
  for (const e of swords) assert.ok(boxes.some((n) => Math.abs(n * 0.2 - e.damage) < 1e-5))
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
