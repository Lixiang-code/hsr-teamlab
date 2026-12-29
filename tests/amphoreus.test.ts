import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultConfig,
  defaultEncounter,
  configSchema,
  chars,
  cones,
  sets,
  template,
  resolve,
  type Config,
} from '../src/engine/model'
import { skillParams } from '../src/engine/eidolonData'
import { candidates } from '../src/engine/strategy'
import { run } from '../src/engine/rotation'
import { scenarios } from '../src/engine/presets'
import { entryPanel } from '../src/engine/entry'
import { resourceLimit, pointLimit } from '../src/engine/capacity'
import { MemoField } from '../src/engine/memosprite'
import { Loadout } from '../src/engine/loadout'
import { Survival } from '../src/engine/survival'

function party(ids: string[], n = 1): Config {
  const names = [...ids, ...['1105', '1104', '1110', '1211'].filter((id) => !ids.includes(id))].slice(
    0,
    4,
  )
  const weaknesses: NonNullable<Config['encounter']>['weaknesses'] = [
    '风',
    '雷',
    '冰',
    '火',
    '量子',
    '物理',
    '虚数',
  ]
  const c: Config = {
    ...defaultConfig(),
    team: names.map((id, i) => ({
      ...template(id, i ? 1 : 145),
      start: 0,
      cone: '',
      hp: 6500,
      atk: 2400,
      crit: 0,
      cd: 0,
      err: 100,
      bonus: 0,
    })),
    cycles: 1,
    strategy: 'auto',
    samples: 1,
    sp: 5,
    enemySpd: 1,
    enemyRes: 0,
    enemyLevel: 80,
    encounter: { ...defaultEncounter(), hp: 1e7, toughness: 800, rawDamage: 0, weaknesses },
  }
  if (n > 1)
    c.encounter!.enemies = Array.from({ length: n }, () => ({
      hp: 1e7,
      toughness: 800,
      spd: 1,
      rawDamage: 0,
      weaknesses,
    }))
  return c
}
const preset = (key: string) => structuredClone(scenarios.find((x) => x.key === key)!.config)
function play(c: Config, seed = 0) {
  const cfg = configSchema.parse(c),
    team = cfg.team.map(resolve),
    p = candidates(team, false)[0]
  const r = run(cfg, team, p, seed, true)
  assert.deepEqual({ ...r, events: [], timeline: [] }, run(cfg, team, p, seed, false))
  near(
    r.total,
    r.events.reduce((n, e) => n + e.damage, 0),
  )
  for (const e of r.events) {
    assert.ok(Number.isFinite(e.damage + e.av + e.sp) && e.sp >= 0 && e.sp <= pointLimit(team))
    assert.equal(e.energyTeam.length, 4)
    for (const m of e.frame?.memos ?? [])
      assert.ok(m.hp >= 0 && m.hp <= m.max + 1e-5 && (m.wait == null || m.wait >= 0))
  }
  return r
}
function near(x: number, y: number) {
  assert.ok(Math.abs(x - y) < 1e-5, '计算值 ' + x + '，预期 ' + y)
}
function units() {
  const team = party(['1402', '8007', '1413', '1409']).team.map(resolve),
    life = new Survival(team, 44, 0)
  const energy = team.map(() => 0)
  const load = new Loadout(team, 44, 0, {
    fight: null,
    charge: () => {},
    energy: (i) => energy[i],
    regenerate: () => 100,
    skillPoint: () => {},
  })
  const field = new MemoField(
    team,
    load,
    {
      alive: (i) => life.alive(i),
      hpMax: (i) => life.max[i],
      speed: (i) => team[i].spd,
      hpRatio: (i) => life.fraction(i),
      gain: (i, n) => {
        energy[i] += n
      },
      loss: () => {},
      heal: () => {},
      retire: () => {},
    },
    44,
    0,
  )
  life.hooks.sprites = field
  return { field, life, energy, team }
}
test('3.x 编号、形态互斥和忆灵技能的星魂升级独立于主人的技能编号', () => {
  assert.deepEqual(
    [chars, cones, sets].map((group) => group.filter((v) => v.release.startsWith('3.')).length),
    [18, 35, 12],
  )
  assert.equal(configSchema.safeParse(party(['8007', '8005'])).success, false)
  assert.equal(skillParams('1402', 2, 'm03')[0], 55)
  near(skillParams('1402', 3, 'm03')[0], 57.2)
  assert.equal(skillParams('1402', 3, 'm01')[0], 1.1)
  near(skillParams('1402', 5, 'm01')[0], 1.21)
  near(skillParams('1015', 0, 'basic')[0], 1)
})
test('忆灵占据忆师右侧，扩散受击只经过相邻站位，受击回能返还忆师', () => {
  const { field, life, energy } = units()
  const m = field.spawn(0)
  assert.deepEqual(field.lineup([0, 1, 2, 3]), [0, 4, 1, 2, 3])
  const hit = life.strikeBatch(
    2,
    { target: 0, fixedTarget: true, raw: 1000, kind: 'blast', energy: 10, side: 0.5, sideEnergy: 5 },
    80,
  )
  assert.deepEqual(
    hit.hits.map((x) => x.target),
    [0],
  )
  assert.equal(hit.memoHits?.length, 1)
  near(energy[0], 5)
  near(m.max - m.hp, 250)
  near(life.hp[1], life.max[1])
  near(hit.damage, 750)
})
test('忆灵行动只消耗自己的增益，刷新不沿用已退场实例的盾与计时', () => {
  const { field, life } = units(),
    m = field.spawn(0)
  m.buff.set('拉条', 2, { spd: 30 })
  field.shield(0, 3, 600, 2)
  life.start(0)
  life.end(0)
  assert.equal(m.buff.duration('拉条'), 2)
  field.enter(m)
  m.buff.set('新增', 1)
  field.leave(m)
  assert.equal(m.buff.duration('拉条'), 1)
  assert.equal(m.buff.duration('新增'), 1)
  field.lose(0, m.max, true, 'hit')
  assert.equal(field.active(0), false)
  const next = field.spawn(0)
  assert.notEqual(next.instance, m.instance)
  near(next.shield, 0)
  assert.deepEqual(next.buff.labels(), [])
  life.hp[0] = 0
  field.removeDead()
  assert.equal(field.get(0), undefined)
})
test('星期日同时拉条，先阿格莱雅再衣匠；连携的两次攻击属于同一个行动点', () => {
  const r = play(preset('garment'))
  const k = r.timeline.findIndex((p) => p.owner === '星期日' && p.kind === 'turn')
  assert.deepEqual(
    r.timeline.slice(k, k + 3).map((p) => p.owner),
    ['星期日', '阿格莱雅', '衣匠'],
  )
  near(r.timeline[k].av, r.timeline[k + 2].av)
  const owner = r.timeline[k + 1],
    hits = r.events.slice(owner.start, owner.end)
  const body = hits.find((e) => e.action === '连携普攻')!,
    memo = hits.find((e) => e.action === '衣匠 · 连携')!
  assert.ok(body && memo)
  near(body.av, memo.av)
  near(body.sp, memo.sp)
  assert.equal(body.hits + memo.hits, 5)
  assert.ok(!memo.decision)
})
test('迷迷首次召唤获得90充能，累计回能到100后先声援再让主输出立即行动', () => {
  const c = party(['8007', '1402'])
  c.team[0].spd = 152
  c.team[1].spd = 110
  c.team[0].eidolon = 1
  const r = play(c),
    first = r.events.find((e) => e.slot === 0 && e.action === '战技')!
  const charge = first.frame!.memos!.find((x) => x.owner === 0)!.charge
  assert.ok(charge >= 90 && charge < 100)
  const idx = r.events.findIndex((e) => e.action === '迷迷 · 声援')
  assert.ok(idx >= 0)
  assert.equal(r.events[idx].target, '阿格莱雅')
  const next = r.events.slice(idx + 1).find((e) => e.decision)!
  assert.equal(next.slot, 1)
  near(next.av, r.events[idx].av)
  assert.ok(r.events.some((e) => e.reason === '迷迷的声援'))
})
test('死龙半血入场吸收全队耗血，末次焰息不漏伤，二魂增加两次免耗吐息，六魂尾击多三段', () => {
  for (const rank of [0, 2, 6]) {
    const c = party(['1407', '1106'])
    // 让佩拉先动，从她的事件读取群疗后、遐蝶下次战技耗血前的新蕊。
    c.team[1].spd = 225
    c.team[0].eidolon = rank
    c.encounter!.techniques = ['1407']
    const r = play(c),
      opening = r.events.find((e) => e.action === '秘技召唤')!
    const m = opening.frame!.memos![0]
    near(m.max, 34000)
    near(m.hp, 17000 + 4 * 6500 * 0.4)
    const first = r.events.filter((e) => e.av === 0 && e.name === '死龙')
    const fire = first.filter((e) => e.action.includes('焰息'))
    assert.equal(fire.length, rank >= 2 ? 6 : 4)
    assert.equal(first.at(-1)?.action, '死龙 · 离场冲击')
    assert.equal(first.at(-1)?.hits, rank === 6 ? 9 : 6)
    assert.ok(fire.every((e) => e.damage > 0 && e.hits === 10))
    near(fire.at(-1)!.frame!.memos!.find((x) => x.owner === 0)!.hp, 1)
    const tail = first.at(-1)!
    assert.ok(tail.frame!.memos!.some((x) => x.owner === 0))
    const after = r.events[r.events.indexOf(tail) + 1]
    assert.ok(after && !after.frame!.memos!.some((x) => x.owner === 0))
    assert.equal(after.slot, 1)
    // 无外来治疗时只有二魂强化战技的 30% 留存。尾爆群疗不能充给下一条龙。
    near(after.energyTeam[0], rank >= 2 ? 10200 : 0)
  }
})
test('风堇先扣能再召唤。小伊卡无排条，首次召唤回45，首个额外攻击再回5', () => {
  const c = party(['1409'])
  c.team[0].start = 100
  const r = play(c)
  assert.equal(r.events[0].action, '终结技')
  near(r.events[0].energy, 50)
  const m = r.events[0].frame!.memos![0]
  assert.equal(m.name, '小伊卡')
  assert.equal(m.wait, null)
  near(r.events[1].energy, 55)
  assert.equal(r.timeline.filter((x) => x.owner === '小伊卡').length, 0)
})
test('长夜月战技两次独立消耗与获得忆质，16点在同一AV排入消耗行动', () => {
  const r = play(preset('evernight'))
  const skill = r.events.findIndex((e) => e.action === '战技')
  assert.match(r.events[skill - 1].frame!.states![0].join(' '), /忆质 9 /)
  assert.match(r.events[skill].frame!.states![0].join(' '), /忆质 16 /)
  assert.equal(r.events[skill + 1].action, '长夜 · 消耗忆质')
  near(r.events[skill + 1].av, r.events[skill].av)
})
test('长夜消耗忆质前先计入自身施技和耗血，舍命所得的忆质留给下一轮', () => {
  for (const rank of [0, 2]) {
    const c = preset('evernight')
    c.team[0].eidolon = rank
    const { events } = play(c)
    const i = events.findIndex((e) => e.action === '长夜 · 消耗忆质')
    const stacks = (j: number) => Number(events[j].frame!.states![0].join(' ').match(/忆质 (\d+)/)?.[1])
    assert.ok(i > 0)
    assert.equal(stacks(i) - stacks(i - 1), rank ? 7 : 3)
    assert.equal(events[i + 1].action, '战技')
    // 舍命、战技的两次独立耗血、行迹与施放战技各加一次。
    assert.equal(stacks(i + 1), rank ? 19 : 9)
  }
})
test('昔涟首大门槛24实际消耗12，可同点再次施放，德谬歌在界外共享生命比例', () => {
  const r = play(preset('memoria'))
  const ults = r.events.filter((e) => e.name === '昔涟' && e.action === '终结技')
  assert.ok(ults.length >= 3)
  assert.ok(ults[0].decision!.beforeEnergy >= 24)
  near(ults[0].decision!.beforeEnergy - ults[0].energy, 12)
  near(ults[0].av, ults[1].av)
  near(ults[1].decision!.beforeEnergy - ults[1].energy, 12)
  // 一魂返还是随后真我之诗触发，不能提前到终结技扣费之前。
  const truth = r.events.find((e) => e.name === '德谬歌' && e.action.includes('真我'))!
  near(truth.av, ults[1].av)
  assert.ok(truth.energy >= 6)
  near(ults[2].decision!.beforeEnergy - ults[2].energy, 12)
  const first = ults[0].frame!,
    spirit = first.memos!.find((x) => x.id === '1415')!
  assert.ok(spirit.outside)
  near(spirit.hp / spirit.max, first.hp[2] / first.maxHP[2])
  near(spirit.max, first.maxHP[2])
  assert.ok(r.events.some((e) => e.frame?.memos?.length === 4))
})
test('大黑塔强化战技按三次外扩与收尾分摊，五个位置分别命中 2、3、4、3、2 次', () => {
  const r = play(preset('herta3')),
    event = r.events.find((e) => e.action === '强化战技')!
  const rows = [...event.targets!].sort((a, b) => a.index - b.index)
  assert.deepEqual(
    rows.map((x) => x.count),
    [2, 3, 4, 3, 2],
  )
  for (const h of event.segments!) near(h.before! - h.after!, 5)
})
test('那刻夏先弹射未命中过的五人，五个目标的添加弱点按实例保存', () => {
  const c = party(['1405'], 5)
  for (const x of c.encounter!.enemies!) x.weaknesses = ['风']
  const r = play(c)
  const e = r.events.find((e) => e.action === '战技')!
  assert.equal(new Set(e.segments!.map((x) => x.target)).size, 5)
  assert.ok(e.frame!.enemies!.every((m) => m.status?.some((s) => s.includes('弱点'))))
})
test('Archer每次战技实际扣2点，单回合最多5发，一魂在第三次返还2点', () => {
  const c = party(['1015'])
  c.team[0].eidolon = 1
  c.sp = 7
  const r = play(c),
    t = r.timeline.find((x) => x.kind === 'turn')!
  const casts = r.events.slice(t.start, t.end).filter((e) => e.decision?.kind === 'skill')
  assert.deepEqual(
    casts.map((e) => e.sp),
    [5, 3, 3, 1],
  )
  assert.equal(casts[0].av, casts.at(-1)!.av)
})
test('白厄开大后暂离队友，独立回合推进，普通回合与队友时钟暂停', () => {
  const c = preset('phainon')
  c.cycles = 10
  const r = play(c)
  const first = r.events.find((x) => x.name === '白厄' && x.action === '终结技')!
  assert.ok(first)
  assert.deepEqual(first.frame?.away, [1, 2, 3])
  assert.ok(r.timeline.some((x) => x.owner === '卡厄斯兰那'))
  assert.ok(r.events.some((x) => x.action.includes('死星天裁')))
})
test('大丽花允许未击破目标承受超击破，关闭结界前不会把直伤当成已击破', () => {
  const c = party(['1321', '1310'])
  c.team[0].spd = 170
  c.team[1].spd = 140
  const r = play(c)
  const e = r.events.find((e) => e.slot === 1 && e.action === '战技')!
  assert.ok(e.segments!.some((h) => h.superDamage! > 0 && h.after! > 0))
})
test('高伤敌人击倒忆师后同一时点移除忆灵，开关回放不改变结算', () => {
  const c = party(['1415', '1003', '1009', '1105'])
  c.team.forEach((m, i) => {
    m.eidolon = 6
    m.spd = 151 - i * 5
    m.start = 50
    m.atk = 2520
  })
  c.cycles = 6
  c.enemySpd = 78
  c.encounter!.rawDamage = 50000
  c.encounter!.weaknesses = []
  const r = play(c)
  assert.ok(
    r.timeline
      .flatMap((x) => x.stages)
      .some((s) => s.label === '忆灵离场' && s.note.includes('忆师退场')),
  )
})
test('三批的开场行动基线匹配无外力的首动', () => {
  for (const id of ['8007', '1414', '1407']) {
    const c = party([id])
    const u = c.team.map(resolve)
    const first = play(c).events.find((e) => e.slot === 0 && e.decision)!
    near(first.av, entryPanel(u, 0, true).first)
  }
})
test('18个新形态均能以七档星魂进入同一配置，开关日志的伤害、耗能与轮次一致', () => {
  for (const c of chars.filter((x) => x.release.startsWith('3.')))
    for (let rank = 0; rank <= 6; rank++) {
      const cfg = party([c.id, '1009', '1105', '1101'], 3)
      cfg.cycles = 2
      cfg.team.forEach((u, j) => {
        u.spd = 130 + j
        u.start = 75
        u.eidolon = rank
      })
      const r = play(cfg, rank)
      assert.ok(r.events.length > 0)
      for (const e of r.events)
        for (const [i, n] of e.energyTeam.entries())
          assert.ok(n >= 0 && n <= resourceLimit(resolve(cfg.team[i])) + 0.0001, c.id + ' ' + e.action)
    }
})

test('大黑塔一魂将28层解读计为42层，少一次队友出手则不满足增伤门槛', () => {
  const c = preset('interpret')
  const attack = () => play(c).events.find((x) => x.action === '强化战技')!
  const high = attack()
  assert.ok(high.segments!.every((x) => x.modifiers!.some((v) => v.includes('42 层'))))
  c.team[2].spd = 1
  const low = attack()
  assert.ok(low.segments!.every((x) => x.modifiers!.some((v) => v.includes('40.5 层'))))
  near(high.segments![0].bonus - low.segments![0].bonus, 50)
  near(high.segments![0].mult, low.segments![0].mult)
  assert.ok(high.segments!.at(-1)!.mult > low.segments!.at(-1)!.mult)
  assert.ok(high.frame!.enemies![0].status!.some((s) => s === '解读 × 16'))
})

test('那刻夏出手前锁定额外战技资格，后续段实时读取新弱点，同一次攻击只退款一次', () => {
  const c = preset('disclosure'),
    r = play(c)
  const [first, second, extra] = r.events
  assert.equal(first.sp, c.sp)
  assert.equal(first.decision!.beforeSP, c.sp)
  assert.equal(second.sp, c.sp - 1)
  assert.equal(extra.sp, second.sp)
  assert.equal(extra.action, '质性揭露 · 额外战技')
  assert.ok(first.av < second.av)
  near(second.av, extra.av)
  const [a, b] = first.segments!
  assert.ok(a.modifiers!.includes('学者减防 16%'))
  assert.ok(!a.modifiers!.includes('质性揭露'))
  assert.ok(b.modifiers!.includes('质性揭露'))
  near(b.bonus - a.bonus, 30)
  const base = structuredClone(c)
  base.team[0].eidolon = 0
  assert.ok(a.damage > play(base).events[0].segments![0].damage)
})
test('弱点状态按敌人保存，1魂减防在弹射切换时既不漏算也不重复叠加', () => {
  const c = party(['1405'], 3)
  c.team[0].eidolon = 1
  const e = play(c).events[0]
  const d = e.segments!.map((s) => s.damage)
  assert.equal(new Set(e.segments!.map((s) => s.target)).size, 3)
  assert.equal(d.length, 5)
  for (const x of d) near(x, d[0])
})
test('刻律德菈爵位及那刻夏的两次质性揭露只支付一次，复制战技回能并复核充能', () => {
  const r = play(preset('peerage'))
  const acts = r.events.filter((x) => x.name === '那刻夏' && x.hits > 0)
  const j = acts.findIndex((x) => x.action === '爵位 · 奇袭')
  assert.ok(j > 0)
  const xs = acts.slice(j - 1, j + 3)
  assert.deepEqual(
    xs.map((e) => e.action),
    ['战技', '爵位 · 奇袭', '质性揭露 · 额外战技', '质性揭露 · 额外战技'],
  )
  assert.equal(new Set(xs.map((e) => e.av)).size, 1)
  assert.equal(new Set(xs.map((e) => e.sp)).size, 1)
  near(xs[1].energy - xs[0].energy, 30)
  assert.equal(xs.filter((e) => !!e.decision).length, 1)
  const count = (n: number) =>
    Number(xs[n].frame!.states![1].find((q) => q.startsWith('充能 '))!.split(' ')[1])
  near(count(0) - count(1), 6)
  near(count(3) - count(1), 2)
})
test('赛飞儿清账先单体五段真伤，随后量子扩散和均分真伤，二魂从首段即生效', () => {
  const c = preset('cipher'),
    r = play(c)
  const k = r.events.findIndex((x) => x.name === '赛飞儿' && x.action === '终结技')
  const hits = r.events[k].segments!
  assert.equal(r.events[k].hits, hits.length)
  for (const target of r.events[k].targets!)
    assert.equal(target.count, hits.filter((h) => h.target === target.index + 1).length)
  assert.deepEqual(
    hits.map((e) => e.target),
    [2, 2, 2, 2, 2, 2, 2, 1, 3],
  )
  assert.ok(hits[0].modifiers?.includes('怪盗易伤 30%'))
  const parts = hits.slice(1, 6)
  assert.ok(parts.every((x) => x.modifiers?.includes('真实伤害') && x.before === x.after && !x.crit))
  const payments = r.events.slice(k + 1, k + 5).filter((x) => x.reason.includes('清账'))
  assert.equal(payments.length, 3)
  for (const x of payments) near(x.damage, parts[0].damage * 5)
  const ledger = Number(
    r.events[k - 1].frame!.states![0].find((q) => q.startsWith('记录 '))!.split(' ')[1],
  )
  assert.equal(Math.round(parts[0].damage * 20), ledger)
})
test('昔涟主动和故事满触发的花与箭分开计数，天空被动不要求给风堇赠诗', () => {
  const r = play(preset('memoria'))
  const list = r.events.filter((e) => e.name === '德谬歌')
  assert.deepEqual(
    list.filter((e) => e.action.includes('赠诗')).map((e) => e.target),
    ['遐蝶', '长夜月'],
  )
  assert.ok(list[0].frame!.states![3].includes('天空 · 2 层'))
  const forced = list.filter((e) => e.action.includes('真我')),
    chosen = list.filter((e) => e.action.endsWith('花与箭'))
  assert.ok(forced.length > 0 && chosen.length > 0)
  assert.ok(forced.every((x) => x.hits >= 13))
  assert.ok(chosen.every((x) => x.hits === 1))
  const gifts = play(preset('verses')).events.filter((x) => x.action.includes('赠诗'))
  assert.equal(gifts[0].target, '大黑塔')
  assert.equal(gifts[1].target, '大黑塔')
  near(gifts[0].av, gifts[1].av)
})
test('万敌、遐蝶、长夜月在零战技点时可以使用耗生命战技，不借用下一个回合的点数', () => {
  for (const id of ['1404', '1407', '1413']) {
    const c = party([id])
    c.sp = 0
    const act = play(c).events.find((e) => e.slot === 0 && e.decision)!
    assert.equal(act.action, '战技', id)
    assert.equal(act.decision!.beforeSP, 0)
    assert.equal(act.sp, 0)
    assert.ok(act.frame!.hp[0] < act.frame!.maxHP[0])
  }
})

test('记忆开拓者独立获得史诗，无昔涟时也能施放连携并分两次削韧', () => {
  const c = party(['8007', '1002'])
  c.team[0].start = 100
  const r = play(c)
  const j = r.events.findIndex((x) => x.action === '连携普攻')
  assert.ok(j > 0)
  const [actor, memo] = [r.events[j], r.events.slice(j + 1).find((x) => x.action === '迷迷 · 连携')!]
  near(actor.av, memo.av)
  near(actor.sp, memo.sp)
  for (const x of [actor, memo]) near(x.segments![0].before! - x.segments![0].after!, 5)
  assert.ok(memo.frame!.states![0].some((x) => x === '史诗 0 / 2'))
})
test('海瑟音一魂使同源同类持续伤害并存及单独结算，零魂各类仅一份', () => {
  for (const e of [0, 1]) {
    const c = party(['1410', '1002', '1105', '1104'])
    c.team.forEach((v, j) => {
      v.spd = 151 - j
      v.ehr = 160
    })
    c.team[0].eidolon = e
    c.enemySpd = 100
    c.encounter!.techniques = ['1410']
    const r = play(c)
    const end = r.events.filter(
      (x) => x.action === '持续伤害' && x.reason.includes('回合开始') && x.name === '海瑟音',
    )
    const types = end.map((x) => x.reason.split(' · ')[0])
    assert.equal(new Set(types).size, 4)
    assert.equal(types.length, e ? 8 : 4)
  }
})
test('白厄变身时本人持有的龙灵正常行动，暂离队友仍无自然回合', () => {
  const c = preset('phainon')
  c.cycles = 10
  const r = play(c)
  const j = r.events.findIndex((x) => x.name === '白厄' && x.action === '终结技')
  assert.ok(j >= 0)
  const t = r.timeline.filter(
    (x) => x.start > j && x.start < r.events.length && r.events[x.start].frame?.away?.length,
  )
  assert.ok(t.some((x) => x.owner === '龙灵'))
  assert.ok(!t.some((x) => x.kind === 'turn' && x.owner === '丹恒·腾荒'))
})
