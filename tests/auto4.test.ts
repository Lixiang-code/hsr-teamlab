import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chars,
  configSchema,
  defaultConfig,
  defaultEncounter,
  resolve,
  template,
  type Config,
} from '../src/engine/model'
import { run } from '../src/engine/rotation'
import { candidates, type Policy } from '../src/engine/strategy'
import { scenarios } from '../src/engine/presets'
import {
  auto4Assist,
  auto4Recipient,
  auto4Reserve,
  auto4Skill,
  auto4Target,
  auto4Ult,
  protocol4,
} from '../src/engine/auto4'
import { autoCarry, autoUltOrder } from '../src/engine/auto'
import { EncounterState } from '../src/engine/encounter'
import { pointLimit } from '../src/engine/capacity'

const quiet = ['1105', '1110', '1211']
function scene(
  ids: string[],
  sp = 3,
  start: number[] = [],
  techniques: string[] = [],
  cycles = 2,
  n = 1,
): Config {
  const team = ids.map((id, i) => ({
    ...template(id, i === 0 ? 125 : 1),
    cone: '',
    atk: 2200,
    hp: 6400,
    def: 1800,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 100,
    start: start[i] ?? 0,
  }))
  const config: Config = {
    ...defaultConfig(),
    team,
    sp,
    seed: 322,
    samples: 1,
    cycles,
    strategy: 'auto',
    enemyLevel: 80,
    enemySpd: 1,
    encounter: {
      ...defaultEncounter(),
      hp: 1e7,
      rawDamage: 0,
      weaknesses: [],
      toughness: 800,
      techniques,
    },
  }
  if (n > 1)
    config.encounter!.enemies = Array.from({ length: n }, (_, idx) => ({
      hp: 1e7,
      toughness: 800,
      spd: 1,
      rawDamage: 0,
      weaknesses: [],
      rank: idx ? 'normal' : 'elite',
    }))
  return config
}
function trace(c: Config, policy?: Policy) {
  const cfg = configSchema.parse(c),
    team = cfg.team.map(resolve),
    p = policy ?? candidates(team, false)[0]
  const a = run(cfg, team, p, 0, true),
    b = run(cfg, team, p, 0, false)
  assert.deepEqual({ ...a, events: [], timeline: [] }, b)
  for (const x of a.events)
    assert.ok(x.sp >= 0 && x.sp <= pointLimit(team) && Number.isFinite(x.energy + x.av + x.damage))
  return a.events
}
const group = (...ids: string[]) =>
  ids.map((id) => resolve({ ...template(id, 100), atk: 2000, hp: 6000, cone: '' }))
const preset = (key: string) => structuredClone(scenarios.find((x) => x.key === key)!.config)
const smart: Policy = { carry: 0, reserve: 0, secondary: true, savePull: false }
const choices = (c: Config, p?: Policy) => trace(c, p).filter((x) => x.decision)
test('16 个形态分开检查零点与付费动作，免点战技不受预留影响', () => {
  const roster = chars.filter((c) => c.release.startsWith('4.'))
  assert.equal(roster.length, 16)
  for (const c of roster) {
    const [u] = group(c.id)
    assert.equal(auto4Skill(u, 0).skill, false, c.name)
    const e = choices(scene([u.id, ...quiet], 4))[0]
    assert.equal(e.decision!.method, 'auto', c.name)
    assert.ok(e.reason.length > 0)
  }
  for (const [id, ctx] of [
    ['1501', { sparks: 1 }],
    ['1507', { active: true }],
    ['1508', { enhanced: true }],
    ['1509', { active: true }],
  ] as const)
    assert.equal(auto4Skill(group(id)[0], 0, { ...ctx, reserveHeal: true }).skill, true, id)
})
test('爻光满战技点也先开大，有结界首动普攻，失效时再补技', () => {
  const c = scene(['1502', ...quiet], 5, [100], ['1502'], 3)
  const e = choices(c)
  assert.equal(e[0].action, '终结技')
  assert.equal(e[0].decision!.beforeSP, 5)
  assert.deepEqual(
    e
      .filter((x) => x.decision?.kind !== 'ult')
      .slice(0, 3)
      .map((x) => x.action),
    ['普攻', '普攻', '战技'],
  )
})
test('火花二魂先于同点新激活的银狼终结技，强化普攻保留 33、66、100 的三次补给', () => {
  const c = scene(['1501', '1502', '1506', '8009'], 3, [100, 100])
  c.team[0].eidolon = 2
  const e = trace(c)
  const show = e.findIndex((x) => x.action === '阿哈结算')
  const bonus = e.findIndex((x) => x.reason.includes('火花二魂'))
  const ultimate = e.findIndex((x) => x.name === '银狼LV.999' && x.action === '终结技')
  assert.ok(show >= 0 && bonus > show && ultimate > bonus)
  assert.equal(e[bonus].av, e[ultimate].av)
  assert.ok(e[bonus].sp === 1 || e[bonus].action.includes('20 次'))
  const volley = e.find((x) => x.action.includes('百段弹射'))!
  for (const [offset, hit] of [33, 66, 100].entries()) {
    assert.equal(volley.segments![hit + offset - 1].step, '隐藏分 · 弹射 ' + hit)
    assert.match(volley.segments![hit + offset].step!, /补给/)
  }
})
test('真珠在满血时能开大并优先选银狼 LV.999，临摹与低血治疗分别判断', () => {
  const c = scene(['1503', '1501', '1506', '1502'], 3, [100])
  c.team[1].atk = 6000
  const e = choices(c)
  assert.equal(e[0].action, '终结技')
  assert.equal(e[0].target, '银狼LV.999')
  assert.ok(e.some((x) => x.slot === 0 && x.action.includes('临摹')))
  const u = c.team.map(resolve)
  assert.equal(auto4Skill(u[0], 1, { lowHP: true, learning: 2 }).skill, true)
  assert.equal(auto4Skill(u[0], 4, { lowHP: false, learning: 2 }).skill, false)
  assert.equal(auto4Recipient(u, 0, [1, 3]), 1)
  assert.equal(auto4Ult('1503', { ally: false }), false)
})
test('银狼未进入无敌玩家才允许开大，绯英 240 即开，不等 480', () => {
  assert.equal(auto4Ult('1506', { energy: 59 }), false)
  assert.equal(auto4Ult('1506', { energy: 60 }), true)
  assert.equal(auto4Ult('1506', { energy: 68, transformed: true }), false)
  assert.equal(auto4Ult('1505', { energy: 239.99 }), false)
  assert.equal(auto4Ult('1505', { energy: 240 }), true)
  const e = choices(scene(['1505', ...quiet], 3, [50]))
  assert.deepEqual([e[0].action, e[0].av], ['终结技', 0])
  assert.ok(e[0].decision!.beforeEnergy < 480)
})
test('欢愉主单点拟合可与智能方案比较，自动胜出时整场含技能目标均可复现', () => {
  const c = scene(['8009', '1501', '1502', '1506'], 1)
  const e = choices(c)
  assert.equal(e[0].action, '普攻')
  const other = { ...c, strategy: 'smart' as const }
  assert.equal(choices(other, smart)[0].action, '战技')
  const p = candidates(c.team.map(resolve), false)[0]
  assert.deepEqual(choices(other, { ...p, autoBase: true }), e)
})
test('欢愉主首大选择未升格阿哈，其次银狼、火花，不以队伍站位和攻击力替代优先级', () => {
  const c = scene(['8009', '1501', '1506', '1511'], 3, [100])
  c.team[1].atk = 6800
  const u = c.team.map(resolve)
  assert.equal(auto4Recipient(u, 0, [1, 2, 3]), 3)
  assert.equal(auto4Recipient(u, 0, [1, 2]), 2)
  assert.equal(auto4Recipient(u, 0, [1]), 1)
  const cast = choices(c)[0]
  assert.equal(cast.action, '终结技')
  assert.equal(cast.target, '星神★阿哈')
  assert.equal(cast.frame!.elation!.up, false)
  c.team[3] = scene(['1505', ...quiet]).team[0]
  assert.equal(choices(c)[0].target, '银狼LV.999')
  c.team[2] = scene(['1502', ...quiet]).team[0]
  assert.equal(choices(c)[0].target, '火花')
})
test('千冶·刃常态普攻，处于无量忿怒且生命大于一才可零点施技，强化终结技优先级下降', () => {
  const team = group('1507', '1508', '1403', '1510'),
    u = team[0]
  assert.equal(auto4Skill(u, 5).skill, false)
  assert.equal(auto4Skill(u, 0, { active: true, canSpendHP: true }).skill, true)
  assert.equal(auto4Skill(u, 5, { active: true, canSpendHP: false }).skill, false)
  assert.deepEqual(autoUltOrder(team, false, false, false), [2, 0, 1, 3])
  assert.deepEqual(autoUltOrder(team, false, false, true), [2, 1, 0, 3])
  assert.deepEqual(autoUltOrder(team, true, false, true), autoUltOrder(team, true, false, false))
  const e = choices(scene(['1507', ...quiet], 0, [100]))
  assert.equal(e[0].action, '终结技')
  assert.equal(e[1].action, '战技')
  assert.equal(e[1].sp, 0)
})
test('远坂凛具备宝石时先打强化，花火随宝石改变拉条对象，吉尔伽美什按兴致强制出招', () => {
  const e = choices(scene(['1508', ...quiet], 0))
  assert.equal(e[0].action, '第二魔法实验')
  const u = group('1306', '1015', '1508', '1509')
  assert.equal(auto4Recipient(u, 0, [1, 2, 3], { boostedRin: true }), 2)
  assert.equal(auto4Recipient(u, 0, [1, 2, 3], { boostedRin: false }), 1)
  assert.equal(auto4Skill(u[3], 4).skill, false)
  assert.equal(auto4Skill(u[3], 0, { active: true }).skill, true)
  const cast = choices(preset('gem')).find((x) => x.name === '花火' && x.action === '战技')
  assert.equal(cast?.target, '远坂凛')
})
test('姬子优先歼破，其次裁决；同档按站位，不为下一次姬子出手之后的队友预留', () => {
  for (const id of ['1001', '1003', '1004', '1224', '1413']) assert.equal(protocol4(id), '歼破')
  for (const id of ['1002', '1213', '1313', '1414', '8001', '8003', '8005', '8007', '8009'])
    assert.equal(protocol4(id), '裁决')
  assert.equal(protocol4('1510'), undefined)
  const team = group('1510', '1414', '1004', '1413')
  const assist = (i: number) => auto4Assist(team, i, 0, { charges: 1, flag: true }).use
  assert.deepEqual([1, 2, 3].map(assist), [false, true, false])
  assert.equal(auto4Assist(team, 1, 0, { charges: 1, beforeNext: (k) => k === 1 }).use, true)
  assert.equal(auto4Assist(team, 1, 0, { charges: 1, available: (k) => k < 2 }).use, true)
  assert.equal(auto4Assist(team, 2, 0, { charges: 1, provided: new Set([2]) }).use, false)
  assert.equal(auto4Assist(team, 1, 0, { charges: 1, smart: true }).use, true)
})
test('姬子本人不消耗共享次数，未持有旗语且有点时优先普通战技，二魂允许非同行补用', () => {
  const team = group('1510', '1306', '1414', '1105')
  assert.equal(auto4Assist(team, 0, 0, { charges: 0, flag: true }).use, true)
  assert.equal(auto4Assist(team, 0, 0, { charges: 0, flag: false, sp: 1 }).use, false)
  assert.equal(auto4Assist(team, 0, 0, { charges: 0, flag: false, sp: 0 }).use, true)
  assert.equal(auto4Assist(team, 1, 0, { charges: 1, beforeNext: () => false }).use, false)
  team[0].eidolon = 2
  assert.equal(auto4Assist(team, 1, 0, { charges: 1 }).use, false)
  assert.equal(auto4Assist(team, 1, 0, { charges: 2 }).use, true)
  assert.equal(auto4Assist(team, 1, 0, { charges: 0 }).use, false)
})
test('姬子队自动按可用行动顺序预约瓦尔特，消耗的是使用者回合，额外回合留在原行动值', () => {
  const events = trace(preset('orbit'))
  const idx = events.findIndex((e) => e.decision?.kind === 'assist')
  assert.ok(idx >= 0)
  const request = events[idx]
  assert.equal(request.name, '瓦尔特')
  const assist = events.findIndex((e, k) => k > idx && e.action.startsWith('拓星者 · 助战'))
  const next = events.findIndex(
    (e, k) => k > idx && !!e.decision && e.slot === request.slot && e.decision.kind !== 'ult',
  )
  assert.ok(assist > idx && next > assist)
  assert.equal(events[assist].slot, 0)
  assert.equal(events[assist].av, request.av)
  assert.equal(events[next].av, request.av)
})
test('知更鸟·晴歌偏向较慢的常规能量目标，风堇与长夜月可相互替换，黄泉队优先千冶·刃', () => {
  const c = scene(['1512', '1413', '1409', '1407'], 3, [100])
  c.team[1].spd = 110
  c.team[2].spd = 180
  c.team[3].spd = 90
  assert.equal(choices(c)[0].target, '长夜月')
  c.team[1].spd = 191
  assert.equal(choices(c)[0].target, '风堇')
  const e = choices(scene(['1507', '1308', '1512', '1105'], 3, [0, 0, 100]))
  assert.equal(e[0].target, '千冶·刃')
  assert.equal(auto4Ult('1512', { ally: false }), false)
})
test('星神令使优先友方欢愉输出，愿力和隐藏分不可作为停云充能目标', () => {
  const u = group('1511', '1501', '1502', '1401')
  u[3].atk = 5200
  assert.equal(auto4Recipient(u, 0, [1, 2, 3]), 1)
  assert.equal(auto4Skill(u[0], 1, { target: '火花' }).skill, true)
  assert.equal(auto4Skill(u[0], 1, {}).skill, false)
  assert.equal(auto4Ult('1511', { energy: 7 }), false)
  assert.equal(auto4Ult('1511', { energy: 8 }), true)
  assert.equal(
    autoCarry(group('1202', '1506', '1511', '1408'), 0, () => true, 1, 'ult'),
    -1,
  )
})
test('不死途沿用饲饵，火花与艾莲优先扩散覆盖，显式集火仍优先', () => {
  const c = scene(['1504', '1501', '1514', '1509'], 3, [], [], 1, 3)
  const f = new EncounterState(c, c.team.map(resolve), 0)
  assert.equal(auto4Target(f, '1504', 'skill', { bait: 2 }), 2)
  assert.equal(auto4Target(f, '1501', 'skill'), 1)
  assert.equal(auto4Target(f, '1514', 'basic', { scar: 2, enhanced: true }), 1)
  assert.equal(auto4Target(f, '1514', 'basic', { scar: 2 }), 2)
  f.target.priority = 'high'
  assert.equal(auto4Target(f, '1501', 'skill'), undefined)
})
test('艾莲三点用强化普攻，耀嘉音乐章期间不重复战技，砂金在有点时用战技', () => {
  const u = group('1514', '1515', '1513')
  assert.equal(auto4Skill(u[0], 2, { enhanced: true }).skill, false)
  assert.equal(auto4Skill(u[0], 1).skill, true)
  assert.equal(auto4Skill(u[1], 5, { active: true }).skill, false)
  assert.equal(auto4Skill(u[1], 5).skill, true)
  assert.equal(auto4Skill(u[2], 1).skill, true)
  assert.equal(auto4Skill(u[2], 1, { reserveHeal: true }).skill, false)
  const e = choices(scene(['1515', ...quiet]))
  assert.deepEqual(
    e.slice(0, 2).map((x) => x.action),
    ['战技', '高歌 · 强化普攻'],
  )
})
test('姬子二魂在下一次出手前预留助战，花火拉条可能导致尚有一次未用', () => {
  const c = scene(['1510', '1306', '1313', '1414'], 3, [], ['1510'])
  c.team.forEach((u, i) => (u.spd = [130, 200, 175, 135][i]))
  c.team[0].eidolon = 2
  const e = choices(c)
  assert.deepEqual(
    e.slice(0, 5).map((x) => [x.slot, x.decision!.kind]),
    [
      [3, 'assist'],
      [3, 'skill'],
      [1, 'skill'],
      [0, 'assist'],
      [2, 'assist'],
    ],
  )
  // 去掉后续的同行后，花火能先使用共享助战，在获得的额外回合拉条。
  const changed = scene(['1510', '1306', '1403', '1105'], 3, [], ['1510'])
  changed.team.forEach((u, i) => (u.spd = c.team[i].spd))
  changed.team[0].eidolon = 2
  const used = choices(changed)
  assert.deepEqual(
    used.slice(0, 2).map((x) => [x.slot, x.decision!.kind]),
    [
      [1, 'assist'],
      [1, 'skill'],
    ],
  )
  assert.equal(used[0].av, used[1].av)
  changed.team[0].eidolon = 1
  assert.equal(choices(changed)[0].decision!.kind, 'skill')
})

test('真珠治疗与预留共用血线。50% 和 60% 均含边界，暂离、阵亡和治疗者受控会重算', () => {
  const c = scene(['1503', '1401', '1202', '1101'])
  for (const pearl60 of [false, true]) {
    c.encounter!.rules = { pearl60 }
    const f = new EncounterState(c, c.team.map(resolve), 0)
    f.life.hp[2] = f.life.max[2] * (pearl60 ? 0.6 : 0.5) + 1
    assert.equal(auto4Reserve(f, 0), false)
    f.life.hp[2]--
    assert.equal(auto4Reserve(f, 0), true)
    assert.equal(auto4Reserve(f, 1), false)
    f.life.hooks.absent = (j) => j === 2
    assert.equal(auto4Reserve(f, 0), false)
    f.life.hooks.absent = () => false
    f.life.hooks.canAct = (j) => j !== 0
    assert.equal(auto4Reserve(f, 0), false)
    f.life.hooks.canAct = () => true
    f.life.hp[2] = 0
    assert.equal(auto4Reserve(f, 0), false)
  }
})
test('敌方先打至五成和六成之间时，切换真珠血线会改变前一名输出的用点和真珠的治疗', () => {
  const c = scene(['1503', '1401', '1211', '1110'], 1, [], [], 1)
  c.team[1].spd = 130
  c.enemySpd = 140
  c.encounter!.rawDamage = 19000
  const base = choices(c)
  const fraction = base[0].frame!.hp[0] / base[0].frame!.maxHP[0]
  assert.ok(fraction > 0.5 && fraction < 0.6)
  assert.deepEqual(
    base.slice(0, 2).map((e) => [e.slot, e.decision!.kind, e.sp]),
    [
      [1, 'skill', 0],
      [0, 'basic', 1],
    ],
  )
  c.encounter!.rules = { pearl60: true }
  const alternate = choices(c)
  assert.deepEqual(
    alternate.slice(0, 2).map((e) => [e.slot, e.decision!.kind, e.sp]),
    [
      [1, 'basic', 2],
      [0, 'skill', 1],
    ],
  )
  assert.match(alternate[0].reason, /预留/)
})
