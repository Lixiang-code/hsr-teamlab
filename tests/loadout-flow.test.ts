import test from 'node:test'
import { pointLimit } from '../src/engine/capacity'
import assert from 'node:assert/strict'
import { run, type Event } from '../src/engine/rotation'
import { candidates } from '../src/engine/strategy'
import {
  defaultConfig,
  defaultEncounter,
  template,
  resolve,
  cones,
  sets,
  configSchema,
  type Member,
  type Config,
} from '../src/engine/model'

function unit(id: string, cone: string, overrides: Partial<Member> = {}): Member {
  return {
    ...template(id),
    mode: 'gear',
    cone,
    rank: 5,
    spd: 30,
    start: 0,
    crit: 0,
    cd: 0,
    bonus: 0,
    err: 0,
    atk: 0,
    hp: 0,
    def: 0,
    ...overrides,
  }
}
function arena(players: Member[], overrides: Partial<Config> = {}): Config {
  const team = [...players]
  for (const id of ['1110', '1105', '1211', '1104', '1001']) {
    if (team.length === 4) break
    if (!team.some((u) => u.id === id)) team.push({ ...template(id, 1), start: 0 })
  }
  return {
    ...defaultConfig(),
    strategy: 'auto',
    cycles: 2,
    samples: 1,
    sp: 0,
    enemyLevel: 80,
    enemySpd: 180,
    encounter: {
      ...defaultEncounter(),
      hp: 1000000,
      rawDamage: 800,
      toughness: 1000,
      weaknesses: [],
    },
    team,
    ...overrides,
  }
}
function execute(cfg: Config, sample = 0, trace = true) {
  const team = cfg.team.map(resolve)
  return run(cfg, team, candidates(team, false)[0], sample, trace)
}
function firstHit(cfg: Config) {
  const name = resolve(cfg.team[0]).c.name
  for (let n = 0; n < 100; n++) {
    const trace = execute(cfg, n)
    const e = trace.events[0]
    if (e.slot === 4 && e.target === name) return trace
  }
  throw Error('找不到首个敌方动作命中 ' + name + ' 的样本')
}
function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `实际 ${actual}，预期 ${expected}`)
}
const parts = (e: Event) => e.segments!.map((h) => h.bonus)
const inactive = { enemySpd: 1, cycles: 1 }

test('轮契在敌方回合受击、我方自然回合攻击分别触发，同回合插入的攻击型大招不重算', () => {
  const state = firstHit(arena([unit('1207', '20012', { start: 80 })]))
  const [hit, basic, ult] = state.events
  near(hit.energyTeam[0], 130 * 0.8 + 10 + 8)
  assert.equal(basic.action, '普攻')
  assert.equal(ult.action, '终结技')
  near(ult.av, basic.av)
  near(ult.energy, 5)
  const t = state.timeline.find((r) => r.owner === '驭空')!
  assert.equal(t.stages.filter((s) => s.label === '光锥回能').length, 1)
})

test('两把镜中故我只恢复一份开场能量。击破门槛命中时一次性返还战技点', () => {
  const make = (be: number) =>
    arena(
      [unit('1009', '23019', { start: 100, break: be }), unit('1202', '23019', { rank: 1 })],
      inactive,
    )
  const at = execute(make(50))
  const below = execute(make(49.99))
  const open = at.events[0]
  assert.equal(open.action, '终结技')
  near(open.av, 0)
  near(open.energyTeam[1], 20)
  assert.equal(open.sp, 1)
  assert.equal(below.events[0].sp, 0)
  assert.equal(
    at.timeline[0].stages.filter((s) => s.label === '镜中故我' && s.note.includes('开场')).length,
    1,
  )
})

test('实战临时失去春水初生速度，格拉默跨越 135 速门槛后仅修正差值', () => {
  const gear = unit('1002', '21024', { planar: '311', spd: 20 })
  const panel = resolve(gear)
  const trace = firstHit(arena([gear]))
  const hit = trace.events[0]
  const first = trace.events.find((e) => e.slot === 0)!
  near(panel.spd, 143.2)
  near(first.speed, 130)
  near(first.av, hit.av + (10000 - hit.av * panel.spd) / 130)
  near(first.segments![0].bonus, panel.bonus - 24 - 12)
  const second = trace.events.filter((e) => e.slot === 0 && e.action !== '终结技')[1]
  assert.ok(second.speed >= panel.spd)
  near(second.segments![0].bonus, panel.bonus + (second.speed >= 160 ? 6 : 0))
})

test('只需等待游丝单独结算并联动持续伤害，速度叠层不重复计入格拉默', () => {
  const gear = unit('1005', '23006', { planar: '311' })
  const trace = firstHit(arena([gear]))
  const [a, b] = trace.events.filter((e) => e.slot === 0 && e.segments)
  near(a.speed, 130)
  near(b.speed, 138)
  near(parts(b)[0] - parts(a)[0], 12)
  const dots = trace.events.filter((e) => e.action === '持续伤害' && e.reason.includes('游丝'))
  assert.ok(dots.length >= 2)
  assert.equal(dots.filter((e) => e.av < b.av).length, 1)
  assert.ok(dots.some((e) => e.av === b.av))
  assert.ok(trace.combat!.dot > 0)
})

test('大公逐段增加神君攻击力，拂晓之前与追击套的增伤分别只加一次', () => {
  const gear = unit('1204', '23010', { set1: '115', set2: '115', start: 100 })
  const u = resolve(gear)
  const trace = execute(arena([gear], { enemySpd: 1 }))
  const summon = trace.events.find((e) => e.action === '追加攻击')!
  assert.ok(summon.segments!.length >= 6)
  for (const [i, h] of summon.segments!.entries()) {
    near(h.raw, (u.atk + u.baseAtk * Math.min(i + 1, 8) * 0.06) * 0.66)
    near(h.bonus, 20 + 96)
  }
  const after = trace.events.find((e) => e.av > summon.av && e.slot === 0 && e.action === '战技')!
  const attack = u.atk + u.baseAtk * Math.min(summon.segments!.length, 8) * 0.06
  const weights = [0.4, 0.3, 0.3]
  assert.equal(after.segments!.length, weights.length)
  for (const [i, h] of after.segments!.entries()) {
    near(h.raw, attack * weights[i])
    near(h.bonus, 30)
    near(h.mult, 100 * weights[i])
  }
  near(
    after.segments!.reduce((sum, h) => sum + h.raw, 0),
    attack,
  )
})

test('论剑每段都有独立叠层，插入终结技只从第 5 层起算', () => {
  const gear = unit('1002', '21010', { start: 70 })
  const trace = execute(arena([gear], { ...inactive, sp: 5 }))
  const [skill, ult] = trace.events
  assert.equal(skill.action, '战技')
  assert.equal(ult.action, '终结技')
  const panel = resolve(gear)
  parts(skill).forEach((n, i) => near(n, panel.bonus + 16 * (i + 1)))
  near(parts(ult)[0], panel.bonus + 80)
})

test('后会有期附伤按一次攻击单列，角色贡献、总伤害与分段对账', () => {
  const cfg = arena([unit('1106', '21029')], inactive)
  const r = execute(cfg)
  const first = r.events[0]
  const extra = first.additions?.filter((e) => e.name === '后会有期') ?? []
  assert.equal(extra.length, 1)
  near(first.damage, first.segments!.reduce((n, h) => n + h.damage, 0) + extra[0].damage)
  near(
    r.total,
    r.units.reduce((n, u) => n + u.damage, 0),
  )
  near(r.total, r.combat!.direct)
  near(r.total, execute(cfg, 0, false).total)
})

test('受击先触发无可取代的东西，插入反击获得增伤，穿戴者回合末到期', () => {
  const cfg = arena([unit('1107', '23002', { set1: '113', set2: '113' })])
  const r = firstHit(cfg)
  const [enemy, counter, normal] = r.events
  assert.ok(enemy.frame!.healing > 0)
  assert.equal(counter.action, '追加攻击')
  near(counter.av, enemy.av)
  const panel = resolve(cfg.team[0])
  near(parts(counter)[0], panel.bonus + 30 + 48)
  near(parts(normal)[0], panel.bonus + 48)
  const ownTurn = r.timeline.find((t) => t.owner === '克拉拉')!
  assert.ok(ownTurn.stages.some((s) => s.label === '装备到期' && s.note.includes('无可取代的东西')))
})

test('趋势的灼烧在敌方攻击后施加，随后两个敌方回合各跳一次，不提前过期', () => {
  const gear = unit('1001', '21016')
  const r = firstHit(arena([gear]))
  const dots = r.events.filter((e) => e.action === '持续伤害' && e.reason.includes('灼烧'))
  assert.ok(dots.length >= 2)
  near(dots[0].av, (2 * 10000) / 180)
  near(dots[1].av, (3 * 10000) / 180)
  assert.ok(dots.every((e) => e.damage > 0 && e.name === '三月七'))
})

// 全目录连通性检查，不把“能跑”解释为全部机制经游戏验证。
test('174 张光锥五档与 64 套遗器件数在双模式逐一运行，正式样本与回放对账', () => {
  const actor: Record<string, string> = {
    同谐: '1009',
    记忆: '8007',
    欢愉: '1501',
    丰饶: '1105',
    虚无: '1005',
    毁灭: '1107',
    存护: '8003',
    智识: '1204',
    巡猎: '1002',
  }
  const items = cones.flatMap((c) => [1, 2, 3, 4, 5].map((rank) => unit(actor[c.path], c.id, { rank })))
  for (const s of sets) {
    if (s.kind === 'planar') items.push(unit('1002', '', { planar: s.id }))
    else for (const second of ['', s.id]) items.push(unit('1204', '', { set1: s.id, set2: second }))
  }
  assert.equal(items.length, 968)
  for (const member of items) {
    const cfg = arena([member], { cycles: 1, sp: 4 })
    if (member.cone) assert.equal(resolve(member).passive, member.cone)
    for (const live of [false, true]) {
      const setup = configSchema.parse({ ...cfg, encounter: live ? cfg.encounter : undefined })
      const show = execute(setup),
        headless = execute(setup, 0, false)
      near(show.total, headless.total)
      near(
        show.total,
        show.units.reduce((n, u) => n + u.damage, 0),
      )
      assert.ok(show.events.length > 0)
      for (const e of show.events) {
        assert.ok(Number.isFinite(e.av) && e.av >= 0 && e.av < 150)
        assert.ok(
          e.sp >= 0 &&
            e.sp <= pointLimit(cfg.team) &&
            e.energyTeam.every((n) => Number.isFinite(n) && n >= 0),
        )
      }
      if (live) {
        const c = show.combat!
        near(show.total, c.direct + c.dot + c.follow + c.breakDamage)
      } else assert.equal(show.combat, null)
    }
  }
})

function replacements(players: Member[], hp = 1000, targets = 4) {
  return arena(players, {
    cycles: 4,
    sp: 5,
    enemySpd: 1,
    encounter: {
      ...defaultEncounter(),
      targets,
      hp,
      rawDamage: 0,
      toughness: 1000,
      weaknesses: [],
    },
  })
}

test('连续补位触发离弦和星海巡航，后续同名增益只刷新，回放和纯推演一致', () => {
  for (const [id, rate] of [
    ['20007', 0.48],
    ['24001', 0.4],
  ] as const) {
    const actor = unit('1002', id, { spd: 60, atk: 10000 })
    const cfg = replacements([actor])
    const u = resolve(actor)
    const r = execute(cfg)
    const hits = r.events.filter((e) => e.slot === 0 && e.segments)
    assert.deepEqual(
      hits.map((e) => e.frame?.targetNumber),
      [1, 2, 3, 4],
    )
    assert.ok(hits.every((e) => e.hits === 1 && e.frame!.enemyHP === 0))
    for (const [i, event] of hits.entries()) {
      const h = event.segments![0]
      near(h.raw, ((u.atk + (i === 0 ? 0 : u.baseAtk * rate)) * h.mult) / 100)
    }
    near(r.total, 4000)
    near(execute(cfg, 0, false).total, 4000)
    near(r.combat!.clearAV!, hits.at(-1)!.av)
  }
})

test('相抗从击杀后的新路程加速，论剑更换敌人后从首段重新计层', () => {
  const fast = unit('1002', '20014', { spd: 60, atk: 10000 })
  const speed = execute(replacements([fast])).events.filter((e) => e.slot === 0 && e.segments)
  const u = resolve(fast)
  near(speed[1].speed, u.spd + u.c.spd * 0.18)
  near(speed[1].av - speed[0].av, 10000 / speed[1].speed)
  const sword = unit('1002', '21010', { spd: 60, atk: 10000 })
  const r = execute(replacements([sword]))
  const rows = r.events.filter((e) => e.slot === 0 && e.segments)
  assert.equal(rows.length, 4)
  for (const e of rows) near(e.segments![0].bonus, resolve(sword).bonus + 16)
})

test('早餐的仪式感在同一 AV 的连续追击中依每个实际击杀最多积攒三层', () => {
  const hero = unit('1013', '21027', { spd: 60, atk: 10000 })
  const u = resolve(hero)
  const r = execute(replacements([hero], 1000, 6))
  const actions = r.events.filter((e) => e.slot === 0 && e.segments)
  assert.equal(actions.length, 6)
  for (const [i, e] of actions.entries()) {
    const h = e.segments![0]
    near(h.raw, ((u.atk + u.baseAtk * 0.08 * Math.min(3, i)) * h.mult) / 100)
  }
  near(r.total, 6000)
})

test('孤独的疗愈在队友击杀带自身风化的敌人时回能，不会把持续伤害转移到补位目标', () => {
  const sampo = unit('1108', '24003', { spd: 60, atk: 0, ehr: 100 })
  const dan = unit('1002', '20007', { spd: 0, atk: 10000 })
  const r = execute(replacements([sampo, dan], 4000))
  const [first, kill, second] = r.events.filter((e) => e.segments)
  assert.equal(first.slot, 0)
  assert.equal(kill.slot, 1)
  assert.equal(kill.frame!.enemyHP, 0)
  assert.equal(second.slot, 0)
  assert.equal(second.frame!.targetNumber, 2)
  near(kill.energyTeam[0] - first.energy, 6)
  near(second.energy - first.energy, 30 + 6)
  assert.ok(r.timeline.some((t) => t.stages.some((s) => s.label === '孤独的疗愈')))
})

test('重返幽冥主攻击暴击后才驱散一次防御提升，首个动作不追溯受益', () => {
  const actor = unit('1002', '21031', { crit: 100 })
  const cfg = replacements([actor], 1000000, 1)
  cfg.cycles = 2
  cfg.encounter!.modifiers = { enemyDef: 60, slow: 0, slowChance: 0 }
  const outcome = Array.from({ length: 24 }, (_, i) => execute(cfg, i)).find((r) =>
    r.timeline.find((t) => t.owner === '丹恒')?.stages.some((s) => s.label === '驱散增益'),
  )
  assert.ok(outcome)
  const [a, b] = outcome.events.filter((e) => e.slot === 0 && e.action === '战技')
  assert.equal(a.crits, a.hits)
  assert.equal(
    outcome.timeline.flatMap((t) => t.stages).filter((s) => s.label === '驱散增益').length,
    1,
  )
  near(a.damage / b.damage, 2 / 2.6)
})

test('无处可逃击杀自疗只记一次，按攻击力与缺失生命取较小值', () => {
  const hero = unit('1109', '21033', { atk: 10000, spd: 60 })
  const cfg = replacements([hero], 1000, 1)
  cfg.enemySpd = 180
  cfg.encounter!.rawDamage = 1000
  const trace = firstHit(cfg)
  assert.ok(trace.combat!.taken > 0)
  near(trace.combat!.healed, trace.combat!.taken)
  const end = trace.events.at(-1)!.frame!
  near(end.hp[0], end.maxHP[0])
  near(end.healing, trace.combat!.healed)
})

test('时节不居记录治疗，紧接的队友攻击只追加一次光锥伤害，并计入治疗者贡献', () => {
  const cfg = arena([unit('1105', '23013', { spd: 40 }), unit('1002', '20007', { spd: 0 })], {
    sp: 5,
    cycles: 1,
  })
  cfg.encounter!.rawDamage = 4300
  const r = firstHit(cfg)
  const [, heal, hit, echo] = r.events
  assert.equal(heal.action, '战技')
  assert.ok(heal.frame!.healing > 0)
  assert.equal(hit.slot, 1)
  assert.equal(echo.reason, '时节不居')
  assert.equal(echo.slot, 0)
  near(echo.av, hit.av)
  near(echo.damage, heal.frame!.healing * 0.6)
  near(
    r.units[0].damage,
    r.events.filter((e) => e.slot === 0).reduce((v, e) => v + e.damage, 0),
  )
})

test('桑博多段攻击攻陷中途成功，减防按开始生效的段数核对', () => {
  const cfg = arena([unit('1108', '21015', { rank: 1 })], { ...inactive, sp: 5 })
  // 固定敌方抗性为零，选定一个首段失败、后续段尝试成功的可复现场次。
  for (let sample = 0; sample < 50; sample++) {
    const r = execute(cfg, sample)
    const log = r.timeline.find((t) => t.owner === '桑博')!.stages.find((s) => s.label === '攻陷')
    const first = Number(log?.note.match(/第 (\d+) 段/)?.[1])
    if (!(first > 1)) continue
    const segments = r.events[0].segments!
    assert.equal(segments.length, 5)
    for (const [k, h] of segments.entries()) {
      const expected =
        (h.raw * (1 + h.bonus / 100) * (h.crit ? 1 + h.critBonus / 100 : 1) * 0.9) /
        (k + 1 <= first ? 2 : 1.88)
      near(h.damage, expected)
    }
    return
  }
  assert.fail('没有找到段内攻陷成功的回放')
})

test('格拉默 130 速面板获得团队加速至 180 速，只加入高档 18% 增伤', () => {
  const actor = unit('1002', '', { spd: 20, planar: '311' })
  const cfg = arena([actor, unit('1009', '', { start: 100 })], { ...inactive, sp: 5 })
  const first = execute(cfg).events.find((e) => e.slot === 0)!
  near(first.speed, 180)
  near(parts(first)[0], resolve(actor).bonus + 18)
})

test('虚数套的条件暴击不能代替面板暴击跨越繁星竞技场门槛', () => {
  function first(crit: number) {
    const actor = unit('1002', '', { crit, set1: '112', set2: '112', planar: '309' })
    const support = { ...template('1106', 1), start: 100 }
    const cfg = arena([actor, support], { ...inactive, sp: 5 })
    const u = resolve(actor)
    const hit = execute(cfg).events.find((e) => e.slot === 0)!
    return { panel: u.crit, added: hit.segments![0].bonus - u.bonus }
  }
  const below = first(52),
    at = first(57)
  near(below.panel, 65)
  near(below.added, 0)
  near(at.panel, 70)
  near(at.added, 20)
})

test('以世界之名的战技额外命中会改变桑博对同一敌人的风化层数', () => {
  function count(rank: number) {
    const cfg = arena([unit('1108', '23004', { rank })], {
      cycles: 1,
      enemySpd: 110,
      sp: 5,
      enemyRes: 40,
    })
    const u = resolve(cfg.team[0])
    let stacks = 0
    for (let n = 0; n < 32; n++) {
      const r = execute(cfg, n)
      const tick = r.events.find((e) => e.action === '持续伤害' && e.reason.includes('风化'))
      // 命中时战技攻击加成已经结束。未暴击风化单层为攻击的 52%，同级、防御、韧性合乘 0.45。
      if (tick)
        stacks += Math.round(
          tick.damage / (u.atk * 0.52 * 0.45 * (1 + (u.bonus + 20 + 4 * rank) / 100)),
        )
    }
    return stacks
  }
  assert.ok(count(5) > count(1))
})

test('跨属性持续伤害按实际伤害属性读取遗器，趋势用火伤，游丝用雷伤', () => {
  function applied(id: string, cone: string, set1: string) {
    const wearer = unit(id, cone, { set1 })
    const cfg = arena([wearer], { cycles: 1, sp: 5, enemySpd: id === '1001' ? 180 : 110 })
    const r = id === '1001' ? firstHit(cfg) : execute(cfg)
    const tick = r.events.find(
      (e) => e.action === '持续伤害' && e.reason.includes(id === '1001' ? '灼烧' : '游丝'),
    )!
    assert.ok(tick && tick.damage > 0)
    return tick.damage
  }
  for (const [id, cone, desired, other] of [
    ['1001', '21016', '107', '104'],
    ['1108', '23006', '109', '110'],
  ]) {
    const baseline = applied(id, cone, '')
    near(applied(id, cone, desired), baseline * (cone === '23006' ? 1.5 / 1.4 : 1.1))
    near(applied(id, cone, other), baseline)
  }
})
