import test from 'node:test'
import assert from 'node:assert/strict'
import { AhaClock, Award, ahaSpeed, elationBase, billing } from '../src/engine/elation'
import { direct } from '../src/engine/math'
import { pointLimit } from '../src/engine/capacity'
import { candidates } from '../src/engine/strategy'
import {
  configSchema,
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  chars,
  cones,
  sets,
  type Config,
} from '../src/engine/model'
import { scenarios } from '../src/engine/presets'
import { newMember } from '../src/engine/relics'
import { mainStats } from '../src/engine/relicTypes'
import { stageSetup } from '../src/engine/stageSetup'
import { run } from '../src/engine/rotation'
import { skillParams, eidolonData } from '../src/engine/eidolonData'
const example = (key: string) => structuredClone(scenarios.find((x) => x.key === key)!.config)
const near = (a: number, b: number, margin = 1e-5) =>
  assert.ok(Math.abs(a - b) < margin, a + ' 与 ' + b + ' 不符')
function play(c: Config, k = 0) {
  const q = configSchema.parse(c),
    team = q.team.map(resolve),
    p = candidates(team, false)[0]
  const r = run(q, team, p, k, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(q, team, p, k, false))
  near(
    r.total,
    r.events.reduce((n, e) => n + e.damage, 0),
    1e-4,
  )
  for (const e of r.events) {
    assert.ok(e.sp >= 0 && e.sp <= pointLimit(team) && Number.isFinite(e.damage + e.av))
    if (e.frame?.elation) {
      assert.ok(e.frame.elation.punch >= 0)
      for (const x of e.frame.elation.actors)
        assert.ok(Number.isFinite(x.rating + x.award) && x.award >= 0)
    }
  }
  return r
}
function party(ids: string[]) {
  const c = {
    ...defaultConfig(),
    team: ids.map((id, i) => ({
      ...template(id, 150 - i * 4),
      crit: 0,
      cd: 0,
      start: 0,
      err: 100,
      bonus: 0,
      hp: 8000,
      def: 2500,
      atk: 2400,
      cone: '',
    })),
    strategy: 'auto' as const,
    enemySpd: 1,
    enemyRes: 0,
    enemyLevel: 80,
    cycles: 1,
    samples: 1,
    sp: 3,
    encounter: { ...defaultEncounter(), toughness: 500, hp: 90000000, weaknesses: [], rawDamage: 0 },
  }
  return c as Config
}
test('四批按首次发布版本开放，4.x 十六个形态与九十六阶星魂', () => {
  const teams = chars.filter((c) => c.release.startsWith('4.'))
  assert.deepEqual(
    [
      teams.length,
      cones.filter((c) => c.release.startsWith('4.')).length,
      sets.filter((c) => c.release.startsWith('4.')).length,
    ],
    [16, 24, 12],
  )
  for (const c of teams) assert.equal(eidolonData[c.id].length, 6)
  assert.equal(teams.filter((c) => c.path === '欢愉').length, 8)
  assert.equal(teams.filter((c) => c.path === '欢愉' && billing[c.id] != null).length, 8)
})
test('速度按本人实时速度降序加权，调速不重走已走路程', () => {
  near(ahaSpeed([136, 180]), 129.6)
  near(ahaSpeed([160, 150, 140, 130]), 137.25)
  const a = new AhaClock()
  assert.equal(a.time(100), Infinity)
  a.change(3)
  a.step(40, 100)
  near(a.time(150), 40)
  a.extra(20, '爻光')
  assert.equal(a.take()!.points, 20)
  assert.equal(a.finish(false), 0)
  near(a.time(150), 40)
  assert.equal(a.punch, 3)
  a.step(40, 150)
  a.natural()
  assert.equal(a.take()!.points, 3)
  a.change(2)
  assert.equal(a.finish(false), 5)
  assert.equal(a.punch, 0)
  assert.equal(a.time(180), Infinity)
})
test('欢愉伤害按固定等级基数、欢愉度与独立增笑结算，公开算例约 3633.83', () => {
  const ref = direct({
    raw: elationBase(20, 120, 2),
    bonus: 0,
    critExtra: 127.4,
    shred: 0,
    resistance: 20,
    vulnerability: 26,
    broken: false,
    level: 80,
    enemy: 76,
  })
  near(ref, 3633.8308, 0.005)
  near(elationBase(50, 30, 24, 25) / elationBase(50, 30, 24), 1.25)
  const a = party(['1502', '1104', '1105', '1110'])
  a.team[0].start = 100
  const first = (c: Config) => play(c).events.find((x) => x.action.includes('爻光 · 欢愉技'))!.damage
  const before = first(a)
  a.team[0].bonus = 200
  near(first(a), before)
  a.team[0].elation = 100
  assert.ok(first(a) > before)
})
test('好活当赏分批到期，行动中途新增不会在当前回合结束时扣一轮', () => {
  const x = new Award()
  x.add(20, 2)
  x.enter()
  x.add(10, 2)
  near(x.leave(), 0)
  x.enter()
  near(x.leave(), 20)
  near(x.total, 10)
  x.enter()
  near(x.leave(), 10)
  near(x.total, 0)
})
test('自然时刻首段按21点锁定，时刻内新增3点，收尾按24点转换并清零', () => {
  const r = play(example('aha'))
  const ends = r.events.filter((x) => x.action === '阿哈结算')
  const first = ends[0],
    next = ends[1]
  assert.equal(first.av, 0)
  assert.match(first.reason, /消耗 0 · 好活当赏 \+20/)
  near(first.frame!.elation!.punch, 15)
  near(next.av, 10000 / ahaSpeed([134, 176, 151, 139]))
  const acts = r.events.filter((x) => x.av === next.av && x.action.includes('欢愉技'))
  assert.deepEqual(
    acts.map((x) => x.slot),
    [3, 1, 2, 0],
  )
  assert.deepEqual(
    acts.map((x) => x.frame!.elation!.spent),
    [21, 21, 21, 21],
  )
  assert.match(next.reason, /消耗 24 · 好活当赏 \+24/)
  assert.equal(next.frame!.elation!.punch, 0)
  near(next.frame!.elation!.actors.at(-1)!.award, 64)
  assert.ok(!r.events.some((e) => e.av > 0 && e.av < r.timeline.find((x) => x.av > 0)!.av))
})
test('爻光一魂和四魂改变额外时刻，开拓者指定欢愉技不另触发全队结算', () => {
  const c = example('aha')
  c.team[1].eidolon = 4
  const r = play(c)
  const acts = r.events.filter((x) => x.av === 0 && x.action.includes('欢愉技'))
  assert.equal(acts.length, 4)
  assert.ok(acts.every((x) => x.frame!.elation!.spent === 40))
  const forced = r.events.find((x) => x.action.includes('欢愉技') && !x.frame?.elation?.source)
  assert.ok(forced)
})
test('绯英首次攒满480可以在同一时点各扣240开两次大招', () => {
  const c = party(['1505', '1104', '1105', '1110'])
  c.team[0].start = 100
  const casts = play(c).events.filter((x) => x.slot === 0 && x.action === '终结技')
  assert.ok(casts.length >= 2)
  assert.equal(casts[0].av, 0)
  near(casts[1].av, 0)
  near(casts[0].decision!.beforeEnergy, 480)
  near(casts[0].energy, 245)
})
test('绯英获得来自较小参演编号的好活，不再将同步能量反向重复折算', () => {
  const c = party(['1502', '8009', '1505', '1104'])
  c.team[0].start = 100
  const e = play(c).events.find((x) => x.action === '阿哈结算')!
  const meters = e.frame!.elation!.actors
  assert.equal(meters[0].award, 30)
  assert.equal(meters[1].award, 30)
  // 初始20，自身欢愉技基础回能5和额外好活5，爻光结算的20+10+10。
  near(meters[2].award, 70)
  near(e.energyTeam[2], 50)
})
test('火花自动不留点，爆点抵扣与互动上限按整招结算', () => {
  const c = example('spark4')
  const counts = new Set<number>()
  for (let k = 0; k < 7; k++) {
    const e = play(c, k).events.find((e) => e.action.startsWith('直播连线'))!
    const n = Number(e.action.match(/\d+/)![0])
    assert.ok(n > 0 && n <= 20)
    if (n < 20) assert.equal(e.sp, 1)
    counts.add(n)
  }
  assert.ok(counts.size > 1)
})
test('隐藏分强普在同一动作穿插三次补给与末击，欢愉技升级保留三魂中间档', () => {
  const r = play(example('silver999'))
  const e = r.events.find((x) => x.action.includes('百段弹射'))!
  // 大剑一次开盒内独立判定五段，核对开盒位置时仅计第一段。
  const steps = e.segments!.filter((s) => !s.step?.match(/大剑 [2-5]\/5/))
  assert.equal(steps.length, 104)
  assert.equal(e.hits, e.segments!.length)
  for (const [offset, index] of [33, 66, 100].entries()) {
    assert.equal(steps[index + offset - 1].step, '隐藏分 · 弹射 ' + index)
    assert.match(steps[index + offset].step!, /补给/)
  }
  assert.deepEqual(
    steps.slice(-3).map((s) => s.step?.split(' · ')[0]),
    ['隐藏分', '补给', '无敌玩家'],
  )
  assert.equal(steps.filter((s) => s.step?.includes('补给')).length, 3)
  assert.match(steps[103].step!, /最后一击/)
  near(skillParams('1501', 2, '20')[1], 0.5)
  near(skillParams('1501', 3, '20')[1], 0.525)
  near(skillParams('1501', 4, '20')[1], 0.525)
  near(skillParams('1501', 5, '20')[1], 0.55)
})
test('压轴与角色愿力分开，星神首次终结技后升格', () => {
  const r = play(example('stage4'))
  const list = r.events.filter((x) => x.av === 0 && x.action.includes('欢愉技'))
  assert.deepEqual(
    list.slice(0, 4).map((e) => e.slot),
    [1, 2, 0, 3],
  )
  const ult = r.events.find((x) => x.name === '星神★阿哈' && x.action === '终结技')!
  assert.ok(ult.frame!.elation!.up)
})
test('晴歌召唤只回一次能，补齐乐手和乐手合奏各自结算', () => {
  const c = party(['1512', '1104', '1105', '1110'])
  c.encounter!.techniques = ['1512']
  c.team.slice(1).forEach((m) => (m.spd = 50))
  c.sp = 5
  c.cycles = 2
  const [first, refresh, concert] = play(c).events
  assert.equal(first.frame!.memos![0].charge, 2)
  near(first.energyTeam[0], 30 + 20)
  assert.equal(refresh.action, '战技')
  assert.equal(refresh.frame!.memos![0].charge, 3)
  near(refresh.energyTeam[0], 50 + 30)
  assert.equal(concert.name, '晴空乐手')
  near(concert.energyTeam[0], 80 + 20)
})
test('兵锋仙客星启第三队，饮月秘技命中三人，晴歌首战技后两位辅助均未满能', () => {
  const team = [
    { ...newMember('1213', '高', 'active', 2), cone: '23015', exRank: true },
    { ...newMember('1306', '中', undefined, 0), cone: '21018', rank: 5 },
    { ...newMember('1512', '高', 'team-speed', 1), cone: '23063', rank: 1 },
    { ...newMember('1403', '中', 'eagle', 0), cone: '21018', rank: 5, planar: '317' },
  ]
  team.forEach((m, i) => (m.spd += [143, 165, 154, 155][i] - resolve(m).spd))
  const c = stageSetup(
    {
      ...defaultConfig(),
      strategy: 'auto',
      team,
      encounter: { ...defaultEncounter(), techniques: team.map((m) => m.id) },
    },
    'as-3023-4-3',
    '3111093',
  )
  const events = play(c, 4).events
  const hit = events.findIndex((e) => e.action === '网络对线！')
  assert.ok(hit > 0)
  const opening = events.slice(0, hit)
  assert.equal(opening.filter((e) => e.action === '秘技先攻').length, 3)
  assert.ok(!opening.some((e) => e.action === '终结技'))
  const skill = opening.find((e) => e.slot === 2 && e.action === '战技')!
  near(skill.av, 5000 / 185)
  assert.equal(skill.sp, 5)
  assert.ok(skill.frame?.states?.[2]?.includes('气氛 7 · 乐手 2'))
  near(skill.energyTeam[2], 70 + (50 * resolve(team[2]).err) / 100)
  near(skill.energyTeam[3], 60 + ((30 + 3 * 1.5) * resolve(team[3]).err) / 100)
  // 充能绳在这个样本受击后刚好开大。仅把主属性改成生命，受击后仍差 10 点。
  near(events[hit].energyTeam[2], 140)
  c.team[2].err -= mainStats.err
  c.team[2].hpPct += mainStats.hpPct
  const hp = play(c, 4).events
  const first = hp.find((e) => e.slot === 2 && e.action === '战技')!
  near(first.energyTeam[2], 120)
  const room = hp.findIndex((e) => e.action === '抬你上麦！')
  assert.ok(room > 0)
  assert.ok(!hp.slice(0, room).some((e) => e.action === '终结技'))
  near(hp[room].energyTeam[2], 130)
  assert.equal(hp[room].sp, 5)
  assert.ok(hp[room].frame?.states?.[2]?.includes('气氛 7 · 乐手 2'))
})
test('晴空乐手在Fever期间出手、队员面板仍为四个槽位', () => {
  const r = play(example('fever'))
  const act = r.events.find((x) => x.name === '晴空乐手')!
  assert.ok(act)
  assert.equal(act.frame!.hp.length, 4)
  assert.equal(act.frame!.memos!.find((m) => m.id === '1512')!.charge, 3)
})
test('连线、宝石、双王和助战通过额外事件排队，不多占一个自然回合', () => {
  for (const [key, label] of [
    ['zero', '零号连线'],
    ['gem', '宝石 · 连携追击'],
    ['kings', '王者 · 连携追击'],
    ['orbit', '拓星者 · 助战'],
  ]) {
    const r = play(example(key))
    const e = r.events.find((x) => x.action.includes(label))
    assert.ok(e, key)
    assert.ok(!e.decision)
  }
})
test('4.x 混合阵容七档逐个复核，带与不带回放的统计一致', () => {
  const roster = chars.filter((x) => x.release.startsWith('4.'))
  for (const [index, x] of roster.entries())
    for (let rank = 0; rank <= 6; rank++) {
      const c = party([x.id, ...[2, 5, 9].map((n) => roster[(index + n) % 16].id)])
      c.team.forEach((t) => {
        t.eidolon = rank
        t.start = 65
      })
      assert.ok(play(c, index).total >= 0)
    }
})

test('按人数补点仅是显式的对照选项，默认不加，指定额外时刻不扣实际笑点', () => {
  const c = example('aha')
  const first = () => play(c).events.find((x) => x.action === '阿哈结算')!.frame!.elation!
  const original = first()
  c.encounter!.rules = { ahaRefill: true }
  const alternate = first()
  assert.equal(alternate.punch - original.punch, 4)
  assert.deepEqual(
    alternate.actors.map((x) => x.award),
    original.actors.map((x) => x.award),
  )
  c.encounter!.rules = { ahaRefill: false }
  assert.deepEqual(first(), original)
})

test('银狼三个目标时也按原始弹射计数，33、66、100段后开盒，最后一盒后直接收尾', () => {
  const c = example('silver999')
  c.encounter!.enemies = Array.from({ length: 3 }, () => ({
    hp: 20000000,
    toughness: 600,
    rawDamage: 0,
    spd: 100,
    weaknesses: ['虚数'],
  }))
  const event = play(c).events.find((e) => e.action.includes('百段弹射'))!
  let n = 0
  const boxes: number[] = []
  for (const s of event.segments!) {
    if (s.step?.startsWith('隐藏分')) n++
    if (s.step?.startsWith('补给') && !s.step.match(/大剑 [2-5]\/5/)) boxes.push(n)
  }
  assert.equal(n, 100)
  assert.deepEqual(boxes, [33, 33, 33, 66, 66, 66, 100, 100, 100])
  assert.ok(event.segments!.slice(-3).every((x) => x.step?.includes('最后一击')))
})
